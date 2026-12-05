'use strict';
const $ = id => document.getElementById(id);
const api = async (rota, corpo) => {
  const r = await fetch('/api/' + rota, { headers: { 'x-neurodeck': '1' }, ...(corpo && { method: 'POST', body: JSON.stringify(corpo) }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).erro || 'Falha');
  return r.json();
};
const mmss = s => { s = Math.max(0, Math.floor(s || 0)); const h = s / 3600 | 0, m = (s % 3600) / 60 | 0, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
// Só mexe na página quando o valor muda: escrever o mesmo valor também custa um redesenho.
const escrito = new WeakMap();
function por(e, prop, v) {
  let m = escrito.get(e);
  if (!m) escrito.set(e, m = {});
  if (m[prop] === v) return;
  m[prop] = v;
  if (prop === 'texto') e.textContent = v; else e.style.setProperty(prop, v);
}

const S = { nome: 'Alex', fila: [], hist: [], favs: [], atual: null, listas: [], vol: 80, volAntes: 80, fade: 7, djFreq: 2, djVoz: 'judy', djVol: 80, djVolAntes: 80, visao: 'video' };
const D = [{ id: null, pronto: false }, { id: null, pronto: false }];
let ativo = 0;            // deck que está valendo
let trans = null;         // { p: 0..1, dur } enquanto os dois decks tocam
let pausado = true, abaixa = 1, alvoAbaixa = 1;
let desdeDJ = 9, erros = 0, aba = 'fila', arrastando = false, pedido = 0, preparo = 0, buscando = null;
let resultados = [], tipoBusca = 'musica', buscaN = 0;
const vistos = new Set(), proibidos = new Set();

/* ---------- avisos e gravação ---------- */
let relAviso;
function avisar(t) { $('aviso').textContent = t; $('aviso').classList.add('ver'); clearTimeout(relAviso); relAviso = setTimeout(() => $('aviso').classList.remove('ver'), 3800); }
let relGrava;
function gravar() {
  clearTimeout(relGrava);
  relGrava = setTimeout(() => api('estado', { versao: 5, nome: S.nome, fila: S.fila.slice(0, 500), favs: S.favs, listas: S.listas, atual: S.atual, vol: S.vol, volAntes: S.volAntes, fade: S.fade, djFreq: S.djFreq, djVoz: S.djVoz, djVol: S.djVol, djVolAntes: S.djVolAntes, visao: S.visao }).catch(() => {}), 400);
}

/* ---------- decks do YouTube ---------- */
const apiYT = new Promise((sim, nao) => {
  window.onYouTubeIframeAPIReady = sim;
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => nao(new Error('Sem conexão com o YouTube'));
  document.head.append(s);
});
const criarDeck = i => new Promise(ok => {
  D[i].yt = new YT.Player('yt' + i, {
    width: '100%', height: '100%',
    playerVars: { controls: 0, rel: 0, playsinline: 1, disablekb: 1, iv_load_policy: 3, origin: location.origin },
    events: {
      onReady: () => { D[i].pronto = true; ok(); },
      onStateChange: e => mudou(i, e.data),
      onError: e => falhou(i, e.data),
    },
  });
});
const decks = apiYT.then(() => Promise.all([criarDeck(0), criarDeck(1)]));
decks.catch(e => avisar(e.message + '. Confira a internet e abra o app de novo.'));

const estado = i => (D[i].pronto ? D[i].yt.getPlayerState() : -1);
const duracao = () => (D[ativo].pronto && D[ativo].id && D[ativo].yt.getDuration()) || S.atual?.dur || 0;
const posicao = () => (D[ativo].pronto && D[ativo].id && D[ativo].yt.getCurrentTime()) || 0;
// A transição nunca ocupa mais de um quarto da música.
const tempoFade = () => Math.min(S.fade, duracao() / 4);
// A faixa toca inteira: só sai pouco antes do silêncio final.
const saida = () => Math.max(0, duracao() - (S.fade ? 2.5 : 0));

function mudou(i, e) {
  if (i !== ativo) return;
  if (e === 1) { erros = 0; pausado = false; botaoPlay(); }
  if (e === 2 && posicao() < duracao() - 1) { pausado = true; botaoPlay(); }
  if (e === 0) { if (trans) fimTransicao(); passar(0); }
}

// Vídeo bloqueado ou removido: troca pelo próximo no mesmo deck, sem parar o que ainda toca no outro.
function falhou(i, cod) {
  const id = D[i].id;
  if (!id) return;
  proibidos.add(id);
  S.fila = S.fila.filter(f => f.id !== id);
  if (i !== ativo) { D[i].id = null; return preparar(); }
  erros++;
  DJ.calar(); silencio();
  if (desdeDJ === 0) desdeDJ = 99; // a locução era da faixa que falhou
  avisar(`"${S.atual?.titulo}" não pode tocar fora do YouTube. Pulei para a próxima.`);
  if (erros >= 5) { pausado = true; botaoPlay(); return avisar(`Cinco faixas seguidas falharam (código ${cod}). Tente outra música.`); }
  S.atual = null;
  passar(0, null, true);
}

/* ---------- transição ---------- */
function volumes() {
  const base = S.vol * abaixa;
  const p = trans ? trans.p : 1;
  // Curva de potência igual: a soma dos dois decks mantém o volume percebido.
  const s = p * p * (3 - 2 * p);
  const g = [Math.cos(s * Math.PI / 2), Math.sin(s * Math.PI / 2)];
  const outro = 1 - ativo;
  for (const [i, v] of [[outro, g[0]], [ativo, g[1]]]) {
    if (!D[i].pronto) continue;
    const n = Math.round(base * v);
    if (D[i].v !== n) D[i].yt.setVolume(D[i].v = n);
    por($('deck' + i), '--op', i === ativo ? 1 : trans ? 1 - p : 0);
    por($('deck' + i), 'z-index', document.fullscreenElement ? (i === ativo ? 2 : 3) : '');
  }
}
function fimTransicao() {
  if (!trans) return;
  const velho = 1 - ativo;
  trans = null;
  D[velho].id = null;
  D[velho].yt.stopVideo();
  $('deck' + velho).classList.add('vazio');
  volumes();
  preparar();
  soltarLocucao();
}

// Leva a próxima faixa (ou a indicada) ao ar. mesmoDeck: repõe uma faixa que falhou.
async function passar(dur, faixa, mesmoDeck) {
  const meu = ++pedido;
  try { await decks; } catch { return; }
  if (meu !== pedido) return;
  if (!faixa && !S.fila.length) {
    await completar();
    if (meu !== pedido) return;
    if (!S.fila.length) { pausado = true; botaoPlay(); return avisar('A fila acabou. Busque uma música ou crie uma playlist.'); }
  }
  faixa ??= S.fila.shift();
  const antes = S.atual;
  if (!DJ.onda()) DJ.calar(); // uma fala ainda não pronta seria sobre a música que saiu
  if (antes) S.hist = [...S.hist, antes].slice(-100);
  if (!mesmoDeck) {
    if (trans) {
      trans = null;
      D[1 - ativo].yt.stopVideo();
      D[1 - ativo].id = null;
    }
    const tocando = [1, 3].includes(estado(ativo));
    ativo = 1 - ativo;
    trans = { p: tocando && dur ? 0 : 1, dur: dur || 0.01 };
    acordar();
  }
  preparo++;
  const d = D[ativo];
  S.atual = faixa;
  vistos.add(faixa.id);
  pausado = false;
  volumes();
  if (d.id === faixa.id) d.yt.playVideo();
  else { d.id = faixa.id; d.yt.loadVideoById(faixa.id); }
  for (const i of [0, 1]) $('deck' + i).classList.toggle('ativo', i === ativo);
  $('deck' + ativo).classList.remove('vazio');
  $('convite').style.visibility = 'hidden';
  Muro.atualizar();
  pintar(); gravar();
  desdeDJ++;
  // A DJ espera a transição acabar para falar.
  pendente = S.djFreq && desdeDJ >= S.djFreq ? { faixa, antes: antes || S.hist.at(-1) } : null;
  if (!trans) preparar();
  if (S.fila.length < 4) completar().then(() => { if (!trans) preparar(); });
}

// Quando a fila encurta, puxa do YouTube músicas parecidas com a atual.
function completar() {
  return buscando ??= (async () => {
    const base = S.fila.at(-1) || S.atual || S.hist.at(-1);
    if (!base) return;
    try {
      const ja = new Set([...S.fila.map(f => f.id), S.atual?.id]);
      const novas = (await api('parecidas?id=' + base.id)).filter(f => !ja.has(f.id) && !proibidos.has(f.id) && f.dur < 900);
      const ineditas = novas.filter(f => !vistos.has(f.id));
      S.fila.push(...(ineditas.length ? ineditas : novas).slice(0, 20));
      listar(); gravar();
    } catch { avisar('Não consegui buscar músicas parecidas agora.'); }
  })().finally(() => { buscando = null; });
}

// Deixa a próxima faixa carregada no deck parado, já conferida.
async function preparar() {
  if (trans || !S.atual) return;
  const meu = ++preparo;
  while (S.fila.length) {
    const f = S.fila[0];
    const { pode } = await api('pode?id=' + f.id).catch(() => ({ pode: true }));
    if (meu !== preparo || trans) return;
    if (S.fila[0] !== f) continue;
    if (pode) break;
    proibidos.add(f.id); S.fila.shift(); listar();
  }
  const i = 1 - ativo, f = S.fila[0];
  if (!f || !D[i].pronto) return;
  if (D[i].id !== f.id) { D[i].id = f.id; D[i].yt.cueVideoById(f.id); }
  $('deck' + i).classList.remove('vazio');
}

// O relógio do app: rápido só enquanto o volume está mudando, lento no resto do tempo.
let ultimo = performance.now(), parado = 0, relTique;
function acordar() { clearTimeout(relTique); ultimo = performance.now(); relTique = setTimeout(tique, 40); }
function tique() {
  relTique = setTimeout(tique, trans || Math.abs(alvoAbaixa - abaixa) > 0.004 ? 40 : 250);
  const agora = performance.now(), dt = (agora - ultimo) / 1000;
  ultimo = agora;
  abaixa += (alvoAbaixa - abaixa) * (1 - Math.exp(-dt / (alvoAbaixa < abaixa ? 0.35 : 0.9)));
  // Só avança depois que a música nova realmente começou a soar.
  if (trans && !pausado && estado(ativo) === 1) { trans.p = Math.min(1, trans.p + dt / trans.dur); if (trans.p >= 1) fimTransicao(); }
  volumes();
  const d = duracao(), t = posicao();
  if (!trans && !pausado && d > 5 && saida() - t < 60 && estado(ativo) === 1) ensaiar(saida() - t);
  if (!trans && !pausado && S.atual && S.fila.length && d > 5 && S.fade && estado(ativo) === 1 && saida() - t <= tempoFade()) passar(tempoFade());
  // Dois comandos seguidos podem deixar o player do YouTube parado: insiste até a música certa tocar.
  if (S.atual && D[ativo].id && !pausado && [5, -1].includes(estado(ativo))) {
    if ((parado += dt) > 2) {
      parado = 0;
      const y = D[ativo].yt;
      if (y.getVideoData()?.video_id === D[ativo].id) y.playVideo(); else y.loadVideoById(S.atual.id);
    }
  } else parado = 0;
  if (!arrastando) { const v = d ? Math.round(t / d * 1000) : 0; if (+$('pos').value !== v) $('pos').value = v; por($('t0'), 'texto', mmss(t)); }
  por($('pos'), '--p', $('pos').value / 10 + '%');
  por($('t1'), 'texto', mmss(d));
  por($('zona'), 'width', d ? (tempoFade() / d * 100).toFixed(2) + '%' : '0');
  por($('zona'), 'right', d ? Math.max(0, (d - saida()) / d * 100).toFixed(2) + '%' : '0');
}
acordar();
document.addEventListener('fullscreenchange', volumes);

/* ---------- DJ ---------- */
let pendente = null;
let roteiro = null; // fala já escrita para a próxima música: { de, para, frase }
function soltarLocucao() {
  const p = pendente, r = roteiro;
  pendente = null; roteiro = null;
  if (p && p.faixa === S.atual && !pausado) locucao(r && r.para === p.faixa.id && r.de === p.antes?.id && r.nome === S.nome ? r.frase : DJ.escrever(p.faixa, p.antes));
}
// No último minuto da música, a Judy já prepara o que vai dizer na próxima.
function ensaiar(falta) {
  const f = S.fila[0];
  if (!f || !S.atual || !S.djFreq || !S.djVol || desdeDJ + 1 < S.djFreq || DJ.onda() || $('dj').classList.contains('gerando')) return;
  if (roteiro?.de === S.atual.id && roteiro.para === f.id && roteiro.nome === S.nome) return;
  roteiro = { de: S.atual.id, para: f.id, nome: S.nome, frase: DJ.escrever(f, S.atual, Date.now() + falta * 1000) };
  DJ.preparar(roteiro.frase, S.djVoz).som.catch(() => {});
}
let falaN = 0;
async function locucao(frase) {
  const texto = DJ.semMarcas(frase), minha = ++falaN;
  desdeDJ = 0;
  if (!S.djVol) return legenda(texto, 0);
  // A legenda só entra junto com a voz.
  const espera = setTimeout(() => $('dj').classList.add('gerando'), 600);
  const chegou = () => { clearTimeout(espera); if (minha === falaN) $('dj').classList.remove('gerando'); };
  try {
    const terminou = await DJ.falar(frase, S.djVoz, seg => { chegou(); legenda(texto, seg); alvoAbaixa = 0.6 - 0.35 * S.djVol / 100; acordar(); animarBoca(); $('dj').classList.add('noar'); });
    if (terminou) silencio();
  } catch { silencio(); legenda(texto, 0); avisar('A voz da Judy não respondeu. A música continua.'); }
  finally { chegou(); }
}
function silencio() { if (alvoAbaixa !== 1) { alvoAbaixa = 1; acordar(); } $('dj').classList.remove('noar'); }
// O texto aparece no ritmo da fala; para leitores de tela ele já está inteiro.
let relLegenda;
function legenda(frase, seg) {
  clearInterval(relLegenda);
  const dito = el('span', { textContent: seg ? '' : frase }), resto = el('i', { textContent: seg ? frase : '' });
  $('fala').replaceChildren(dito, resto);
  if (!seg) return;
  const inicio = performance.now();
  relLegenda = setInterval(() => {
    const n = Math.ceil((performance.now() - inicio) / 1000 / seg * frase.length);
    dito.textContent = frase.slice(0, n); resto.textContent = frase.slice(n);
    if (n >= frase.length) clearInterval(relLegenda);
  }, 40);
}
// Retrato da Judy: a boca acompanha a voz, e a onda corre embaixo. Só roda enquanto ela fala.
const visor = $('visor').getContext('2d');
let boca = 0, pulsando = false;
function animarBoca() { if (!pulsando) { pulsando = true; pulsar(); } }
function pulsar() {
  const { width: W, height: H } = visor.canvas, onda = DJ.onda();
  let nivel = 0;
  visor.clearRect(0, 0, W, H);
  if (onda) {
    for (const v of onda) nivel += v * v;
    nivel = Math.sqrt(nivel / onda.length);
    for (const [cor, dx] of [['#ff4fa3', -3], ['#5ef6ff', 2]]) {
      visor.strokeStyle = cor; visor.lineWidth = 3; visor.beginPath();
      for (let x = 0; x <= W; x += 3) visor.lineTo(x + dx, H / 2 + Math.max(-1, Math.min(1, onda[x / W * 1000 | 0] * 1.4)) * H * 0.46);
      visor.stroke();
    }
  }
  boca += (nivel - boca) * 0.35;
  $('bocaMeia').hidden = boca < 0.07 || boca >= 0.36;
  $('bocaAberta').hidden = boca < 0.36;
  if (onda || boca > 0.01) requestAnimationFrame(pulsar); else { pulsando = false; boca = 0; }
}
// Ela pisca de vez em quando.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const olhos = document.querySelector('.olhos');
  (function piscar() { setTimeout(() => { olhos.classList.add('fechados'); setTimeout(() => { olhos.classList.remove('fechados'); piscar(); }, 130); }, 3500 + Math.random() * 3500); })();
}

/* ---------- comandos ---------- */
function pausa() {
  if (!S.atual) return S.fila.length ? passar(0) : avisar('Busque uma música ou crie uma playlist para começar.');
  if (!D[ativo].pronto) return;
  if (!D[ativo].id) return retomar();
  pausado = !pausado;
  for (const i of trans ? [0, 1] : [ativo]) D[i].yt[pausado ? 'pauseVideo' : 'playVideo']();
  if (pausado) { DJ.calar(); silencio(); }
  botaoPlay();
}
// Depois de reabrir o app: a última música volta do começo.
function retomar() { const f = S.atual; S.atual = null; passar(0, f); }
const proxima = () => { if (S.atual || S.fila.length) passar(Math.min(S.fade, 6)); };
function anterior() {
  if (posicao() > 5 || !S.hist.length) return D[ativo].id && D[ativo].yt.seekTo(0, true);
  const f = S.hist.pop();
  if (S.atual) S.fila.unshift(S.atual);
  S.atual = null;
  passar(Math.min(S.fade, 3), f);
}
// Toca uma lista inteira a partir de uma faixa.
function embaralhar(l) { l = [...l]; for (let i = l.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [l[i], l[j]] = [l[j], l[i]]; } return l; }
function tocarLista(faixas, n = 0) { S.fila = faixas.slice(n + 1); return passar(Math.min(S.fade, 6), faixas[n]); }
function tocarJa(f) { S.fila = []; passar(Math.min(S.fade, 6), f); }
function enfileirar(f, logo) {
  S.fila = S.fila.filter(x => x.id !== f.id);
  S.fila[logo ? 'unshift' : 'push'](f);
  listar(); gravar();
  if (!S.atual) passar(0); else { preparar(); avisar(logo ? 'Toca em seguida.' : 'Foi para o fim da fila.'); }
}
const ehFav = f => S.favs.some(x => x.id === f?.id);
function favoritar(f) { if (!f) return; S.favs = ehFav(f) ? S.favs.filter(x => x.id !== f.id) : [f, ...S.favs]; pintar(); gravar(); }

/* ---------- desenho da interface ---------- */
function botaoPlay() {
  $('play').querySelector('use').setAttribute('href', pausado ? '#i-tocar' : '#i-pausar');
  $('play').setAttribute('aria-label', pausado ? 'Tocar' : 'Pausar');
}
function el(tag, props = {}, ...filhos) { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; }
function botaoIcone(ic, nome, fn) {
  const b = el('button', { className: 'icone', title: nome, ariaLabel: nome, onclick: fn });
  b.innerHTML = `<svg class="i"><use href="#i-${ic}"/></svg>`;
  return b;
}
function linha(f, tocar, acoes) {
  const b = el('button', { className: 'faixa', title: `${f.titulo}, ${f.artista}`, onclick: tocar },
    el('img', { referrerPolicy: 'no-referrer', loading: 'lazy', alt: '', src: f.capa }),
    el('div', {}, el('b', { textContent: f.titulo }), el('span', { textContent: f.artista })),
    el('time', { textContent: mmss(f.dur), title: 'Duração' }));
  return el('li', {}, b, ...acoes);
}
// Listas longas entram aos poucos, conforme a rolagem.
const LOTE = 120;
let longa = null;
function preencher(chave, topo, faixas, criar) {
  const ul = $('lista'), rol = ul.scrollTop;
  longa = { chave, faixas, criar, n: longa?.chave === chave ? longa.n : LOTE };
  ul.replaceChildren(...topo, ...faixas.slice(0, longa.n).map(criar));
  ul.scrollTop = rol;
}
$('lista').addEventListener('scroll', () => {
  const ul = $('lista'), l = longa;
  if (!l || l.n >= l.faixas.length || ul.scrollHeight - ul.scrollTop - ul.clientHeight > 900) return;
  const de = l.n;
  l.n += LOTE;
  ul.append(...l.faixas.slice(de, l.n).map((f, i) => l.criar(f, de + i)));
}, { passive: true });
const nota = t => el('li', { className: 'nota', textContent: t });
function listar() {
  $('mixar').disabled = !S.fila.length || !S.atual;
  if (aba === 'listas') return desenharAberta();
  const fila = aba === 'fila', faixas = fila ? S.fila : S.favs;
  preencher(aba, faixas.length ? [] : [nota(fila ? 'A fila está vazia. Ela se completa sozinha quando a música começar.' : 'Toque no coração ao lado da música para guardá-la aqui.')], faixas, fila
    ? f => linha(f, () => { S.fila = S.fila.slice(S.fila.indexOf(f) + 1); passar(Math.min(S.fade, 6), f); }, [
        botaoIcone('depois', 'Tocar em seguida', () => enfileirar(f, true)),
        botaoIcone('tirar', 'Tirar da fila', () => { S.fila = S.fila.filter(x => x !== f); listar(); gravar(); preparar(); })])
    : f => linha(f, () => { S.fila = S.favs.slice(S.favs.indexOf(f) + 1); passar(Math.min(S.fade, 6), f); }, [
        botaoIcone('fila', 'Pôr na fila', () => enfileirar(f)),
        botaoIcone('tirar', 'Tirar das favoritas', () => favoritar(f))]));
}
function pintar() {
  const f = S.atual;
  $('titulo').textContent = f?.titulo || 'Nada tocando';
  $('artista').textContent = f?.artista || 'Neurodeck';
  $('capa').hidden = !f; if (f) $('capa').src = f.capa;
  $('fav').disabled = !f; $('fav').setAttribute('aria-pressed', ehFav(f));
  botaoPlay(); listar();
}
async function buscar() {
  const q = $('q').value.trim();
  if (!q) return;
  const meu = ++buscaN;
  $('resultados').hidden = false;
  $('lista-busca').replaceChildren(nota('Procurando no YouTube...'));
  try { resultados = await api(`buscar?tipo=${tipoBusca}&q=${encodeURIComponent(q)}`); }
  catch { if (meu === buscaN) $('lista-busca').replaceChildren(nota('A busca falhou. Confira a internet e tente de novo.')); return; }
  if (meu !== buscaN) return;
  $('lista-busca').replaceChildren(...(resultados.length ? resultados.map(f => linha(f, () => { $('resultados').hidden = true; tocarJa(f); }, [
    botaoIcone('depois', 'Tocar em seguida', () => enfileirar(f, true)),
    botaoIcone('fila', 'Pôr no fim da fila', () => enfileirar(f)),
    botaoIcone('fav', 'Guardar nas favoritas', () => { if (!ehFav(f)) favoritar(f); avisar('Guardada nas favoritas.'); })])) : [nota(`Nada encontrado para "${q}".`)]));
  $('lista-busca').scrollTop = 0;
}

/* ---------- ligações ---------- */
$('busca').onsubmit = e => { e.preventDefault(); buscar(); };
$('q').onfocus = () => { if (resultados.length && $('q').value) $('resultados').hidden = false; };
$('fecharBusca').onclick = () => { $('resultados').hidden = true; };
document.addEventListener('pointerdown', e => { if (!e.target.closest('#resultados,#busca')) $('resultados').hidden = true; });
document.querySelectorAll('[data-tipo]').forEach(b => { b.onclick = () => { tipoBusca = b.dataset.tipo; document.querySelectorAll('[data-tipo]').forEach(x => x.setAttribute('aria-pressed', x === b)); buscar(); }; });
document.querySelectorAll('[data-aba]').forEach(b => { b.onclick = () => { aba = b.dataset.aba; document.querySelectorAll('[data-aba]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('lista').scrollTop = 0; listar(); }; });
$('play').onclick = pausa; $('prox').onclick = proxima; $('ant').onclick = anterior;
$('mixar').onclick = () => passar(S.fade || 4);
$('fav').onclick = () => favoritar(S.atual);
$('tela').onclick = () => { if (D[ativo].id) $('mesa').requestFullscreen(); else avisar('Coloque uma música para tocar primeiro.'); };
$('muro').ondblclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else $('tela').click(); };
$('pos').oninput = () => { arrastando = true; $('t0').textContent = mmss($('pos').value / 1000 * duracao()); };
$('pos').onchange = () => { if (D[ativo].id) D[ativo].yt.seekTo($('pos').value / 1000 * duracao(), true); arrastando = false; };
function ajustes() {
  $('vol').value = S.vol; $('volV').textContent = S.vol; $('vol').style.setProperty('--p', S.vol + '%');
  $('fade').value = S.fade; $('fadeV').textContent = S.fade ? S.fade + ' s' : 'sem'; $('fade').style.setProperty('--p', S.fade / 15 * 100 + '%');
  $('djNome').value = S.nome; $('djFreq').value = S.djFreq; $('djVoz').value = S.djVoz;
  $('djVol').value = S.djVol; $('djVolV').textContent = S.djVol; $('djVol').style.setProperty('--p', S.djVol + '%'); DJ.volume(S.djVol / 100);
  botaoSom('mudo', S.vol, 'a música'); botaoSom('djMudo', S.djVol, 'a Judy');
}
function botaoSom(id, v, quem) {
  const b = $(id), nome = (v ? 'Silenciar ' : 'Ativar o som: ') + quem;
  b.title = b.ariaLabel = nome; b.ariaPressed = !v;
  b.querySelector('use').setAttribute('href', v ? '#i-som' : '#i-mudo');
}
// O ícone silencia; outro clique volta ao volume de antes.
function alternarSom(chave) {
  if (S[chave]) { S[chave + 'Antes'] = S[chave]; S[chave] = 0; } else S[chave] = S[chave + 'Antes'] || 80;
  volumes(); ajustes(); gravar();
}
$('mudo').onclick = () => alternarSom('vol');
$('djMudo').onclick = () => alternarSom('djVol');
$('vol').oninput = () => { S.vol = +$('vol').value; volumes(); ajustes(); gravar(); };
$('fade').oninput = () => { S.fade = +$('fade').value; ajustes(); gravar(); };
$('djNome').onchange = () => {
  const novo = $('djNome').value.replace(/\s+/g, ' ').trim() || S.nome, mudou = novo !== S.nome;
  S.nome = novo; ajustes(); gravar();
  if (mudou) locucao(`Alright. ${S.nome} it is. I like it.`);
};
$('djNome').onkeydown = e => { if (e.key === 'Enter') $('djNome').blur(); };
$('djFreq').onchange = () => { S.djFreq = +$('djFreq').value; gravar(); };
const aquecer = () => { if (DJ.ehLocal(S.djVoz) && S.djFreq && S.djVol) api('voz/aquecer', {}).catch(() => {}); };
$('djVoz').onchange = () => { S.djVoz = $('djVoz').value; roteiro = null; gravar(); locucao(DJ.apresentar(S.djVoz)); };
$('djVol').oninput = () => { S.djVol = +$('djVol').value; ajustes(); gravar(); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') $('resultados').hidden = true;
  if (e.target.matches('input:not([type=range]),select,button')) return;
  if (document.querySelector('dialog[open]')) return;
  if (e.code === 'Space') { e.preventDefault(); pausa(); }
});

window.neurodeck = { pausa, proxima, anterior };
addEventListener('DOMContentLoaded', async () => {
  const salvo = await api('estado').catch(() => ({}));
  if (!DJ.VOZES[salvo.djVoz]) delete salvo.djVoz; // vozes de versões antigas
  for (const f of [salvo.atual, ...(salvo.fila || [])]) if (f) { delete f.mix; delete f.ini; delete f.taxa; } // sobras do antigo DJ set, que cortava as músicas
  delete salvo.set; delete salvo.analises;
  Object.assign(S, salvo);
  ajustes(); pintar(); Muro.atualizar();
  legenda(`Hey, ${S.nome}. Line's open. Pick a track and I'll take it from there.`, 0);
  if (S.atual) $('convite-txt').textContent = 'Aperte o play para voltar de onde parou.';
  for (const c of CONTAS) conferir(c);
  aquecer();
  if (!salvo.versao) boasVindas();
});
