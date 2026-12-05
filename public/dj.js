'use strict';
// Judy: escreve a locução, pede a voz ao servidor e dá o acabamento de microfone.
const DJ = (() => {
  // toca: velocidade de reprodução (perto de 1 soa mais natural). corpo: reforço leve do grave, em dB.
  const VOZES = {
    // As três primeiras são geradas neste PC; rate e pitch só valem se a voz da internet precisar assumir.
    judy: { nome: 'p299', pitch: '+0Hz', rate: '-5%', toca: 1, corpo: 0, ganho: 1.8, local: true },
    nyx: { nome: 'p300', pitch: '+0Hz', rate: '-5%', toca: 1, corpo: 0.5, ganho: 1.8, local: true },
    dusk: { nome: 'p306', pitch: '+0Hz', rate: '-5%', toca: 1, corpo: 0.5, ganho: 1.8, local: true },
    antiga: { nome: 'en-US-EmmaMultilingualNeural', pitch: '+0Hz', rate: '-5%', toca: 1, corpo: 0.5 },
  };
  let ctx, nivelVoz = 0.8, controle, entrada, corpo, analisador, dados, fonte = null, vez = 0, recentes = [], guardada = null;

  // Só o que um bom microfone faria: corpo, brilho e nível constante.
  function montar() {
    ctx = new AudioContext();
    const filtro = (type, frequency, gain = 0, Q = 0.8) => new BiquadFilterNode(ctx, { type, frequency, gain, Q });
    entrada = filtro('highpass', 70);
    corpo = filtro('lowshelf', 190);
    const saida = new GainNode(ctx, { gain: 1.25 });
    controle = new GainNode(ctx, { gain: nivelVoz });
    analisador = new AnalyserNode(ctx, { fftSize: 1024 });
    dados = new Float32Array(1024);
    entrada.connect(corpo).connect(filtro('peaking', 3600, 1, 0.8))
      .connect(new DynamicsCompressorNode(ctx, { threshold: -22, knee: 18, ratio: 3, attack: 0.008, release: 0.22 })).connect(saida)
      .connect(new DynamicsCompressorNode(ctx, { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.08 }))
      .connect(analisador).connect(controle).connect(ctx.destination);
  }

  const limpar = s => s.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s*[|•].*$/, '').replace(/\s+/g, ' ').trim() || s;
  const pessoa = f => f.artista.replace(/ - Topic$/, '').replace(/VEVO$/i, '').split(', ').slice(0, 2).join(' and ');
  const nome = f => (f.tipo === 'video' ? limpar(f.titulo) : `${limpar(f.titulo)}, by ${pessoa(f)}`);

  // quando: momento em que a fala deve ir ao ar.
  function escrever(atual, antes, quando = Date.now()) {
    const d = new Date(quando), h = d.getHours(), m = d.getMinutes();
    const hora = `${h % 12 || 12}${m ? (m < 10 ? ' oh ' : ' ') + m : " o'clock"} ${h < 12 ? 'A M' : 'P M'}`;
    const a = nome(atual);
    if (!antes) return `Hey, ${S.nome}. It's Judy. Get comfy, I've got the music tonight. We're starting with ${a}.`;
    const l = [
      `Okay, ${S.nome}, this one's a favorite of mine. [sigh] ${a}.`,
      h < 5 ? `It's ${hora}. You should probably get some sleep, ${S.nome}. But you won't, will you? [chuckle] Here's ${a}.` : `It's ${hora}, ${S.nome}. Feels like a good time for this one. ${a}.`,
      `I almost forgot I had this one. Glad I found it again. ${a}.`,
      `Don't skip this one, alright? I think you'll like it. ${a}.`,
      `It's raining over Night City again. So stay in a while, ${S.nome}. ${a}.`,
      `That was ${nome(antes)}. Pretty preem, right? Okay, next up, ${a}.`,
      `You still there, ${S.nome}? Good. I was just about to play ${a}.`,
      `I had a whole speech ready for you. [chuckle] Yeah, never mind. ${a}.`,
      `I don't know what kind of day you had, but maybe this helps. ${a}.`,
      `Alright, ${S.nome}. Take a breath. This is ${a}.`,
      `My ripperdoc says I need more rest. I told him I need more music. [chuckle] ${a}.`,
      `I tried to pick something calm. Then I got a little carried away. [chuckle] ${a}.`,
      `That was a good one. Let's keep it going with ${a}.`,
      `Long day? Yeah, me too. Here's something nice. ${a}.`,
    ];
    const livres = l.map((_, i) => i).filter(i => !recentes.includes(i));
    const i = livres[Math.random() * livres.length | 0];
    recentes = [i, ...recentes].slice(0, 10);
    return l[i];
  }

  function calar() { vez++; const f = fonte; fonte = null; f?.encerrar(); }

  // Gera a fala antes da hora. Só uma fica guardada; pedir outra descarta a anterior.
  function preparar(frase, qual) {
    if (guardada?.frase === frase && guardada.qual === qual) return guardada;
    guardada?.desistir.abort();
    const v = VOZES[qual] || VOZES.judy, desistir = new AbortController();
    const g = guardada = { frase, qual, desistir };
    g.som = (async () => {
      const r = await fetch('/api/voz', { method: 'POST', signal: desistir.signal, headers: { 'x-neurodeck': '1' }, body: JSON.stringify({ frase, nome: v.nome, pitch: v.pitch, rate: v.rate }) });
      if (!r.ok) throw new Error('voz');
      g.internet = r.headers.get('content-type') === 'audio/mpeg';
      return r.arrayBuffer();
    })();
    g.som.catch(() => { if (guardada === g) guardada = null; });
    return g;
  }
  const semMarcas = t => t.replace(/\[[a-z ]+\]\s*/g, '');
  const ehLocal = qual => !!(VOZES[qual] || VOZES.judy).local;

  // Devolve só quando a locução termina. aoComecar recebe a duração, em segundos, quando a voz entra.
  async function falar(frase, qual, aoComecar) {
    calar();
    const minha = vez;
    if (!ctx) montar();
    await ctx.resume();
    const g = preparar(frase, qual);
    let dados;
    try { dados = await g.som; } catch (e) { if (g.desistir.signal.aborted || minha !== vez) return false; throw e; }
    if (guardada === g) guardada = null;
    if (minha !== vez) return false;
    const buffer = await ctx.decodeAudioData(dados);
    if (minha !== vez) return false;
    const v = g.internet ? VOZES.antiga : VOZES[qual] || VOZES.judy;
    corpo.gain.value = v.corpo;
    const s = new AudioBufferSourceNode(ctx, { buffer, playbackRate: v.toca });
    s.connect(new GainNode(ctx, { gain: v.ganho || 1 })).connect(entrada);
    const fim = new Promise(ok => { s.onended = ok; fonte = { encerrar() { s.stop(); ok(); } }; });
    const minhaFonte = fonte;
    s.start(ctx.currentTime + 0.3);
    aoComecar?.(buffer.duration / v.toca);
    await fim;
    if (fonte === minhaFonte) fonte = null;
    return minha === vez;
  }

  // Forma de onda do que o DJ está dizendo, ou null quando está calado.
  function onda() {
    if (!fonte) return null;
    analisador.getFloatTimeDomainData(dados);
    return dados;
  }
  const volume = v => { nivelVoz = v; controle?.gain.setTargetAtTime(v, ctx.currentTime, 0.03); };
  const apresentar = () => `Hey, ${S.nome}. It's me, Judy. Pick something you like, and I'll stick around.`;
  return { preparar, semMarcas, ehLocal, escrever, apresentar, falar, calar, onda, volume, VOZES };
})();
