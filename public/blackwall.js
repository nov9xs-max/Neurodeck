'use strict';
// Blackwall: visualizador em WebGL que reage ao som do app. Fica no lugar do vídeo quando escolhido,
// e também é o fundo enquanto nada está tocando.
const Muro = (() => {
  const caixa = $('muro'), tela = $('muroTela');
  const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const BANDAS = 96;

  /* ---------- ouvido ---------- */
  // O som vem dos players do YouTube, de outra origem: só dá para ouvir capturando o áudio da própria janela.
  let analisador = null, freq = null, hz = 0, pedindo = false, falhou = false;
  async function ouvir() {
    if (analisador || pedindo || falhou) return;
    pedindo = true;
    try {
      const fluxo = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false } });
      for (const t of fluxo.getVideoTracks()) { t.stop(); fluxo.removeTrack(t); }
      const som = fluxo.getAudioTracks()[0];
      if (!som) throw new Error('sem trilha de áudio');
      const ctx = new AudioContext();
      analisador = new AnalyserNode(ctx, { fftSize: 4096, smoothingTimeConstant: 0.55, minDecibels: -100, maxDecibels: -20 });
      // Só analisa: nada vai para a saída, senão o som dobraria.
      ctx.createMediaStreamSource(fluxo).connect(analisador);
      freq = new Uint8Array(analisador.frequencyBinCount);
      hz = ctx.sampleRate / analisador.fftSize;
      await ctx.resume();
      som.onended = () => { analisador = null; ctx.close(); };
    } catch (e) {
      // Sem clique do usuário o pedido é recusado; o próximo clique tenta de novo.
      if (e.name !== 'InvalidStateError') { falhou = true; console.error('blackwall', e.message); avisar('Não consegui ouvir o som. A Blackwall vai se mover sozinha.'); }
    } finally { pedindo = false; }
  }

  const espectro = new Uint8Array(BANDAS), nivel = new Float32Array(BANDAS);
  const som = { grave: 0, medio: 0, agudo: 0, batida: 0, queda: 0 };
  let teto = 0.35, mediaGrave = 0, ultimaBatida = 0, ultimaQueda = 0;
  const trecho = (a, b) => { let s = 0; const i = Math.max(1, a / hz | 0), f = Math.min(freq.length - 1, Math.ceil(b / hz)); for (let k = i; k <= f; k++) s += freq[k]; return s / (f - i + 1) / 255; };
  const seguir = (v, alvo, dt, sobe = 0.04, desce = 0.22) => v + (alvo - v) * (1 - Math.exp(-dt / (alvo > v ? sobe : desce)));
  function escutar(t, dt) {
    let g, m, a;
    if (analisador && !pausado && S.atual) {
      analisador.getByteFrequencyData(freq);
      let pico = 0;
      for (let i = 0; i < BANDAS; i++) {
        const de = 35 * Math.pow(400, i / BANDAS), ate = 35 * Math.pow(400, (i + 1) / BANDAS);
        const v = trecho(de, ate) * (0.8 + 0.5 * i / BANDAS);
        nivel[i] = v; pico = Math.max(pico, v);
      }
      // Ganho automático: música baixa e música alta enchem a muralha do mesmo jeito.
      teto = Math.max(0.12, pico > teto ? pico : teto - dt * 0.05);
      g = Math.pow(trecho(35, 140) / teto, 2.2); m = Math.pow(trecho(250, 2000) / teto, 1.6); a = Math.pow(trecho(3000, 11000) / teto * 1.4, 1.6);
      for (let i = 0; i < BANDAS; i++) espectro[i] = seguir(espectro[i], 255 * Math.min(1, Math.pow(nivel[i] / teto, 2)), dt, 0.02, 0.14);
    } else {
      // Em silêncio a muralha só respira.
      const vivo = !analisador && !pausado && S.atual ? 1 : 0.35;
      g = vivo * (0.25 + 0.2 * Math.max(0, Math.sin(t * 2.1)) ** 6); m = vivo * (0.3 + 0.1 * Math.sin(t * 0.7)); a = vivo * 0.2;
      for (let i = 0; i < BANDAS; i++) espectro[i] = seguir(espectro[i], 255 * vivo * Math.max(0, 0.28 + 0.2 * Math.sin(i * 0.31 + t * 1.3) * Math.sin(i * 0.11 - t * 0.8)), dt, 0.2, 0.4);
    }
    g = Math.min(1, g); m = Math.min(1, m); a = Math.min(1, a);
    som.batida *= Math.exp(-dt / 0.16); som.queda *= Math.exp(-dt / 0.55);
    if (analisador && g > 0.42 && g > mediaGrave * 1.22 && t - ultimaBatida > 0.24) {
      // Um grave forte depois de um trecho calmo é a queda: aí o vulto aparece.
      if (t - ultimaQueda > 7 && (mediaGrave < g * 0.62 || t - ultimaQueda > 24)) { ultimaQueda = t; som.queda = 1; }
      ultimaBatida = t; som.batida = 1;
    }
    mediaGrave = seguir(mediaGrave, g, dt, 0.5, 0.5);
    som.grave = seguir(som.grave, g, dt, 0.03, 0.18); som.medio = seguir(som.medio, m, dt, 0.06, 0.25); som.agudo = seguir(som.agudo, a, dt, 0.03, 0.15);
  }

  /* ---------- fantasmas ---------- */
  const fantasmas = new Float32Array(12);
  let vivos = [], proximo = 3;
  // Sorteia um, dois ou três, cada um num canto diferente.
  function invocar(t, n) {
    const sorte = Math.random();
    n ||= sorte < 0.45 ? 1 : sorte < 0.78 ? 2 : 3;
    const lugares = [-0.74, -0.38, 0, 0.38, 0.74].sort(() => Math.random() - 0.5);
    vivos = lugares.slice(0, n).map(x => ({
      x: x + (Math.random() - 0.5) * 0.14, y: (Math.random() - 0.5) * 0.34,
      alto: (n === 3 ? 0.34 + Math.random() * 0.3 : 0.45 + Math.random() * 0.4) * (Math.random() < 0.5 ? -1 : 1),
      nasce: t + Math.random() * 0.35, dura: 1.1 + Math.random() * 1.5, forca: 0.55 + Math.random() * 0.45,
    }));
    proximo = t + 3.5 + Math.random() * 5.5;
  }
  function assombrar(t) {
    // Aparecem nas quedas e, de tempos em tempos, junto de uma batida.
    const caiu = som.queda > 0.97, hora = t > proximo && (som.batida > 0.9 || t > proximo + 4);
    if (!calmo && (hora || (caiu && t > proximo - 2.5))) invocar(t);
    fantasmas.fill(0);
    vivos.forEach((f, i) => {
      const idade = t - f.nasce;
      if (idade < 0 || idade > f.dura) return;
      const luz = Math.min(1, idade / 0.12) * Math.min(1, (f.dura - idade) / (f.dura * 0.55));
      fantasmas.set([f.x, f.y, f.alto, luz * f.forca * (Math.random() < 0.07 ? 0.35 : 1)], i * 4);
    });
  }

  /* ---------- desenho ---------- */
  const VERTICE = 'attribute vec2 p; varying vec2 uv; void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }';
  const FRAGMENTO = `
precision highp float;
varying vec2 uv;
uniform sampler2D uSom, uMuro, uVulto;
uniform vec2 uTam;
uniform vec4 uF[3]; // fantasmas: posição x e y, altura (negativa = espelhado) e força
uniform float t, grave, medio, agudo, batida, queda;

float h(float n){ return fract(sin(n * 127.1) * 43758.5453); }
float h2(vec2 v){ return fract(sin(dot(v, vec2(127.1, 311.7))) * 43758.5453); }
float banda(float x){ return texture2D(uSom, vec2(clamp(x, .005, .995), .5)).r; }
vec3 tela(vec3 a, vec3 b){ return 1. - (1. - a) * (1. - clamp(b, 0., 1.)); }
vec3 tinta(float l){ vec3 c = mix(vec3(.09, 0., .025), vec3(.86, .03, .17), smoothstep(0., .42, l)); c = mix(c, vec3(1., .32, .55), smoothstep(.38, .72, l)); return mix(c, vec3(1., .9, .93), smoothstep(.72, 1., l)); }

float n1(float x){ return mix(h(floor(x)), h(floor(x) + 1.), fract(x)); }

// Arco elétrico que sai de um ponto numa direção.
float arco(vec2 d, float ang, float comp, float semente){
  vec2 q = vec2(d.x * cos(ang) + d.y * sin(ang), d.y * cos(ang) - d.x * sin(ang));
  if (q.x < 0. || q.x > comp) return 0.;
  float solta = smoothstep(0., .12, q.x);
  float zig = ((n1(q.x * 17. + semente) - .5) * .085 + (n1(q.x * 61. + semente * 3.) - .5) * .028) * solta;
  float ramo = zig + (n1(q.x * 29. + semente * 7.) - .35) * .16 * smoothstep(.25, .7, q.x / comp);
  float fim = 1. - q.x / comp;
  return (.003 / (abs(q.y - zig) + .0017) * fim + .0013 / (abs(q.y - ramo) + .0014) * fim * smoothstep(.25, .45, q.x / comp)) * smoothstep(.02, .1, q.x);
}

// Faíscas pequenas: a muralha é dividida em casas, e de vez em quando uma delas estala.
vec3 faiscas(vec2 p, float carga){
  vec3 c = vec3(0.);
  for (int i = 0; i < 2; i++) {
    float k = float(i), lado = .13 + k * .075;
    vec2 q = p + vec2(k * .37, k * .21), casa = floor(q / lado);
    float relogio = t * (6. + k * 3.) + h2(casa + k * 13.) * 20.;
    float passo = floor(relogio), s = h2(casa + vec2(passo * .17, passo * .31));
    if (s > .045 + carga * .11) continue;
    vec2 d = q - (casa + .5) * lado - (vec2(h(s * 91.), h(s * 53.)) - .5) * lado * .3;
    float ang = h(s * 37.) * 6.2832, comp = lado * (.22 + .25 * h(s * 17.));
    vec2 r = vec2(d.x * cos(ang) + d.y * sin(ang), d.y * cos(ang) - d.x * sin(ang));
    float apaga = 1. - fract(relogio) * .75;
    if (abs(r.x) < comp) {
      float zig = (n1(r.x * 150. + s * 400.) - .5) * .022;
      float ramo = zig + (n1(r.x * 90. + s * 900.) - .5) * .05 * smoothstep(0., comp, r.x);
      float fim = 1. - abs(r.x) / comp;
      float luz = (.00085 / (abs(r.y - zig) + .0008) + .0003 / (abs(r.y - ramo) + .0007) * step(0., r.x)) * fim;
      c += (vec3(1., .03, .14) * luz + vec3(.7, .45, .45) * smoothstep(.75, 1.4, luz)) * apaga;
    }
    c += vec3(1., .2, .28) * exp(-dot(d, d) * 26000.) * apaga;
  }
  return c;
}

// Trama de dados em três profundidades, subindo e descendo devagar.
vec3 trama(vec2 p){
  vec3 c = vec3(0.);
  for (int i = 0; i < 3; i++) {
    float z = float(i), esc = 26. + z * 23.;
    vec2 q = p * esc * (1. - grave * .018 * (3. - z));
    q.x += z * 7.3 + sin(t * .05 + z) * 2.;
    float col = floor(q.x), lin = floor(q.y);
    float viva = step(.42, h(col + z * 91.));
    float fio = smoothstep(.13, .0, abs(fract(q.x) - .5)) * viva;
    float corre = fract(q.y * .06 + t * (.04 + h(col) * .16) * (h(col + 3.) > .5 ? 1. : -1.) + h(col + 7.));
    float v = fio * (.14 + pow(corre, 7.) * (.7 + medio));
    float trav = smoothstep(.12, .0, abs(fract(q.y) - .5)) * step(.8, h2(vec2(floor(q.x * .34 + h(lin) * 9.), lin + z * 17.)));
    v += trav * (.12 + .3 * step(.97, h2(vec2(col, lin + floor(t * 7.)))) * (.4 + agudo * 2.));
    c += vec3(.62, .015, .07) * v * (.75 - z * .18);
  }
  return c;
}

void main(){
  float razao = uTam.x / uTam.y;
  vec2 st = uv;
  // Rasgos horizontais na batida.
  float fatia = floor(st.y * 38.), sorte = h(fatia + floor(t * 18.) * 7.);
  st.x += (h(sorte) - .5) * .09 * batida * step(.86, sorte) + (h(fatia * 3. + floor(t * 30.)) - .5) * .12 * queda * step(.7, sorte);
  vec2 p = vec2((st.x - .5) * razao, st.y - .5);
  float x = abs(st.x - .5) * 2.;

  vec3 cor = vec3(.022, .002, .008);
  cor += trama(p) * (.55 + medio * .8) * (1. - smoothstep(.2, .72, abs(p.y)) * .7);

  // A textura da muralha, espelhada para os lados.
  vec2 m = vec2(abs(fract(p.x * .9 + .5) * 2. - 1.), .485 - p.y * (.8 - grave * .12));
  cor = tela(cor, texture2D(uMuro, m).rgb * (.18 + grave * .5 + batida * .22) * (1. - smoothstep(.3, .55, abs(p.y))));

  // Horizonte: cada coluna é uma faixa de frequência, graves no centro.
  float col = floor(st.x * uTam.x / 5.);
  float f = banda(pow(x, 1.15) * .92 + (h(col) - .5) * .025);
  float alto = .01 + pow(f, 1.7) * .52 * (.3 + 1.1 * h(col + floor(t * 11.) * .13)) + batida * .03;
  float dy = p.y;
  float risco = .55 + .45 * step(.32, fract(st.y * uTam.y / 4. + h(col)));
  float barra = exp(-abs(dy) / (alto * (dy > 0. ? .55 : .34))) * risco * (dy > 0. ? 1. : .62);
  cor += tinta(barra * (.55 + f * .75)) * barra * (.5 + h(col * 1.7) * .75);
  float fio = exp(-abs(dy) * (170. - grave * 90.));
  cor += vec3(1., .74, .78) * fio * (.55 + f * .7 + batida * .45);
  cor += vec3(.7, .02, .12) * exp(-abs(dy) * 7.5) * (.12 + grave * .42 + batida * .22) * (1. - x * .5);

  // Feixes vermelhos descendo pelo centro.
  float fx = floor(p.x * 190.), forte = pow(h(fx + 31.), 5.);
  float queda_fio = fract(p.y * (.5 + h(fx) * .8) + t * (.35 + h(fx + 2.) * .9) + h(fx + 5.));
  float cone = exp(-pow(abs(p.x) / (.13 + .05 * grave), 2.)) * smoothstep(-.28, .42, p.y);
  cor += vec3(1., .02, .13) * cone * forte * (.3 + .9 * pow(queda_fio, 3.)) * (.55 + agudo * 1.4 + batida * .7);

  // Raios que abrem do centro.
  vec2 d = p - vec2(0., -.05);
  float ang = atan(d.y, d.x), r = length(d);
  float leque = pow(n1(ang * 21. + t * .5), 7.) + pow(n1(ang * 47. - t * .8), 11.);
  cor += vec3(.95, .015, .12) * leque * exp(-r * 2.6) * smoothstep(.05, .3, r) * (.1 + grave * .45 + batida * .3);

  // Eletricidade: arcos que estalam nas batidas e nos agudos.
  float carga = clamp(batida * .75 + queda * .8 + agudo * .2, 0., 1.);
  float choque = 0.;
  for (int i = 0; i < 3; i++) {
    float k = float(i), passo = floor(t * 8. + k * .37), sorte2 = h(passo * 1.31 + k * 17.);
    if (sorte2 < carga * .4) {
      float lado = mod(k, 2.) < .5 ? 0. : 3.14159;
      float dir = lado + (h(passo + k * 5.) - .38) * 1.9;
      choque += arco(p - vec2((h(k + passo * .7) - .5) * .16, -.1 + (h(k * 3. + passo) - .5) * .22), dir, .18 + h(passo * 2.3 + k) * razao * .2, passo * 3.7 + k * 11.);
    }
  }
  cor += (vec3(1., .03, .15) * choque + vec3(.5, .34, .34) * smoothstep(.75, 1.8, choque)) * (.3 + carga * .3);
  cor += vec3(1., .12, .24) * smoothstep(.6, 1.7, choque) * (.14 + carga * .16);

  cor += faiscas(p, clamp(agudo * .8 + batida * .7 + queda, 0., 1.3)) * (.75 + agudo * .5 + batida * .35);

  // Fantasmas do outro lado da muralha.
  for (int i = 0; i < 3; i++) {
    vec4 q = uF[i];
    if (q.w < .01) continue;
    float alto = abs(q.z);
    vec2 g = vec2((p.x - q.x * razao * .5) / (alto * .7) * sign(q.z) + .5, .5 - (p.y - q.y) / alto);
    g.y += (h(floor(g.x * 90.) + float(i)) - .5) * (.03 + .1 * (1. - q.w));
    g.x += (h(floor(g.y * 60.) + floor(t * 16.)) - .5) * (.02 + .12 * batida) * step(.8, h(floor(g.y * 60.) * 3.));
    if (g.x > 0. && g.x < 1. && g.y > 0. && g.y < 1.) {
      vec3 v = texture2D(uVulto, g).rgb;
      float borda = smoothstep(0., .18, g.x) * (1. - smoothstep(.82, 1., g.x)) * smoothstep(0., .08, g.y) * (1. - smoothstep(.8, 1., g.y));
      cor *= 1. - .55 * borda * q.w;
      cor = tela(cor, max(v - .07, 0.) * 2.1 * borda * q.w * (.9 + .1 * sin(g.y * 380. - t * 30.)));
    }
  }

  // Faíscas soltas nos agudos.
  vec2 grao = floor(st * uTam / vec2(3., 11.));
  cor += vec3(1., .35, .45) * step(.9975 - agudo * .004, h2(grao + floor(t * 14.))) * (.25 + agudo * .6);

  cor *= .88 + .12 * step(.5, fract(uv.y * uTam.y / 3.));
  cor *= 1. - dot(uv - .5, uv - .5) * 1.05;
  cor += vec3(.12, .0, .025) * batida * .45;
  gl_FragColor = vec4(cor, 1.);
}`;

  let gl, loc = {}, texturas = [];
  function textura(unidade, nome) {
    const x = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unidade); gl.bindTexture(gl.TEXTURE_2D, x);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3));
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.uniform1i(gl.getUniformLocation(loc.prog, nome), unidade);
    return x;
  }
  function imagem(unidade, endereco) {
    const i = new Image();
    i.onload = () => { gl.activeTexture(gl.TEXTURE0 + unidade); gl.bindTexture(gl.TEXTURE_2D, texturas[unidade]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, i); };
    i.src = endereco;
  }
  function montar() {
    gl = tela.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) return false;
    const prog = loc.prog = gl.createProgram();
    for (const [tipo, fonte] of [[gl.VERTEX_SHADER, VERTICE], [gl.FRAGMENT_SHADER, FRAGMENTO]]) {
      const s = gl.createShader(tipo); gl.shaderSource(s, fonte); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error('blackwall', gl.getShaderInfoLog(s)); return false; }
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (const n of ['uTam', 't', 'grave', 'medio', 'agudo', 'batida', 'queda', 'uF']) loc[n] = gl.getUniformLocation(prog, n);
    texturas = ['uSom', 'uMuro', 'uVulto'].map((n, i) => textura(i, n));
    imagem(1, 'blackwall/muro.jpg'); imagem(2, 'blackwall/vulto.jpg');
    return true;
  }

  let t = 0, antes = 0, rodando = false;
  function medir() {
    const q = caixa.getBoundingClientRect();
    // Teto de resolução: o efeito é granulado de propósito e a placa de vídeo agradece.
    const e = Math.min(1, 1280 / Math.max(1, q.width)), w = Math.round(q.width * e), h = Math.round(q.height * e);
    if (tela.width !== w || tela.height !== h) { tela.width = w; tela.height = h; gl.viewport(0, 0, w, h); }
  }
  function desenhar(dt) {
    medir();
    escutar(t, dt);
    assombrar(t);
    gl.uniform4fv(loc.uF, fantasmas);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texturas[0]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, BANDAS, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, espectro);
    gl.uniform2f(loc.uTam, tela.width, tela.height);
    gl.uniform1f(loc.t, t % 600);
    for (const k of ['grave', 'medio', 'agudo', 'batida', 'queda']) gl.uniform1f(loc[k], calmo && (k === 'batida' || k === 'queda') ? 0 : som[k]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function rodar(agora) {
    if (caixa.hidden || gl.isContextLost()) { rodando = false; return; }
    requestAnimationFrame(rodar);
    if (agora - antes < 22) return; // perto de 40 quadros/s
    const dt = Math.min(0.1, (agora - antes) / 1000);
    antes = agora; t += dt;
    desenhar(dt);
  }

  function atualizar() {
    const parado = $('convite').style.visibility !== 'hidden', escolhido = S.visao === 'muro';
    caixa.hidden = !parado && !escolhido;
    caixa.classList.toggle('frente', !parado && escolhido);
    for (const b of document.querySelectorAll('[data-visao]')) b.setAttribute('aria-pressed', b.dataset.visao === S.visao);
    if (caixa.hidden || rodando) return;
    if (!gl && !montar()) { gl = null; caixa.hidden = true; return; }
    rodando = true; antes = performance.now();
    requestAnimationFrame(rodar);
  }

  function escolher(v) { S.visao = v; if (v === 'muro') { falhou = false; ouvir(); } atualizar(); gravar(); }

  tela.addEventListener('webglcontextlost', e => e.preventDefault());
  tela.addEventListener('webglcontextrestored', () => { gl = null; rodando = false; atualizar(); });
  for (const b of document.querySelectorAll('[data-visao]')) b.onclick = () => escolher(b.dataset.visao);
  // A captura precisa de um gesto: qualquer clique ou tecla serve enquanto a Blackwall for a escolhida.
  for (const ev of ['click', 'keydown']) document.addEventListener(ev, () => { if (S.visao === 'muro') ouvir(); }, true);
  document.addEventListener('keydown', e => {
    if (e.code !== 'KeyV' || e.ctrlKey || e.altKey || e.metaKey || e.target.matches('input:not([type=range]),textarea,select') || document.querySelector('dialog[open]')) return;
    escolher(S.visao === 'muro' ? 'video' : 'muro');
  });

  return { atualizar, ouvindo: () => !!analisador, som, invocar: n => invocar(t, n) };
})();
