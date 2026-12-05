// Servidor local: entrega a interface, busca no YouTube, gera a voz do DJ e guarda as preferências.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Innertube, Log } from 'youtubei.js';
import { criarGoogle } from './google.js';
import { lerSpotify, melhor } from './spotify.js';
import { criarDiscord } from './discord.js';
import { criarVozLocal } from './voz-local.js';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

Log.setLevel(Log.Level.NONE);
const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg' };
const CSP = "default-src 'self'; script-src 'self' https://www.youtube.com https://s.ytimg.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

let cliente;
const yt = () => (cliente ??= Innertube.create({ lang: 'pt', location: 'BR' }).catch(e => { cliente = null; throw e; }));

const ID = /^[\w-]{11}$/;
const texto = v => (v == null ? '' : v.toString());
const seg = v => texto(v).split(':').reduce((a, p) => a * 60 + (+p || 0), 0);
const mini = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
const faixa = (id, titulo, artista, dur, capa, tipo) => ({ id, titulo: texto(titulo), artista: texto(artista), dur: dur || 0, capa: capa || mini(id), tipo });

async function buscar(q, tipo) {
  const c = await yt();
  if (tipo === 'video') {
    const r = await c.search(q, { type: 'video' });
    return (r.videos || []).map(v => {
      const id = v.video_id || v.id;
      return faixa(id, v.title, v.author?.name, v.duration?.seconds || seg(v.length_text), mini(id), 'video');
    }).filter(f => ID.test(f.id) && f.titulo && f.dur);
  }
  const r = await c.music.search(q, { type: 'song' });
  return (r.contents || []).flatMap(s => s.contents || []).filter(x => ID.test(x.id || ''))
    .map(x => faixa(x.id, x.title, (x.artists || []).map(a => a.name).join(', '), x.duration?.seconds, x.thumbnails?.[0]?.url, 'musica'));
}

async function parecidas(id) {
  const r = await (await yt()).music.getUpNext(id, true);
  return (r.contents || []).map(x => x.primary || x).filter(x => ID.test(x.video_id || ''))
    .map(x => faixa(x.video_id, x.title, (x.artists || []).map(a => a.name).join(', ') || x.author, x.duration?.seconds, x.thumbnail?.[0]?.url, 'musica'));
}

// Playlist pública ou não listada do YouTube, só pelo link.
async function listaYoutube(id) {
  let r = await (await yt()).music.getPlaylist(id);
  const nome = texto(r.header?.title) || 'Playlist do YouTube', prontas = [];
  for (;;) {
    prontas.push(...(r.items || r.contents || []).filter(x => ID.test(x.id || '')).map(x => faixa(x.id, x.title, (x.artists || x.authors || []).map(a => a.name).join(', '), x.duration?.seconds, mini(x.id), x.item_type === 'song' ? 'musica' : 'video')));
    if (!r.has_continuation || prontas.length >= 1000) break;
    r = await r.getContinuation();
  }
  if (!prontas.length) throw new Error('Não consegui abrir essa playlist do YouTube. Confira se ela é pública ou não listada.');
  return { nome, prontas };
}

// O YouTube responde 401/403 quando o dono do vídeo não permite tocar fora do site.
async function podeTocar(id) {
  try {
    const u = 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id);
    const r = await fetch(u, { signal: AbortSignal.timeout(6000) });
    return ![400, 401, 403, 404].includes(r.status);
  } catch { return true; }
}

const escapar = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
const VOZES = ['en-US-EmmaMultilingualNeural', 'en-US-AvaNeural', 'en-US-MichelleNeural', 'en-US-BrianMultilingualNeural'];
async function sintetizar(frase, nome, pitch, rate) {
  const t = new MsEdgeTTS();
  let relogio;
  const limite = new Promise((_, nao) => { relogio = setTimeout(() => nao(new Error('A voz demorou demais')), 9000); });
  const gerar = async () => {
    await t.setMetadata(nome, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = t.toStream(escapar(frase), { pitch, rate });
    const partes = [];
    for await (const p of audioStream) partes.push(p);
    if (!partes.length) throw new Error('A voz veio vazia');
    return Buffer.concat(partes);
  };
  try { return await Promise.race([gerar(), limite]); }
  finally { clearTimeout(relogio); t.close(); }
}
// O serviço de voz às vezes corta a conexão: tenta de novo e, por fim, usa a voz padrão.
// Há versão mais nova publicada no GitHub?
const CASA = 'nov9xs-max/Neurodeck';
async function versao() {
  const atual = JSON.parse(await fs.readFile(path.join(PUB, '..', 'package.json'), 'utf8')).version;
  const r = await fetch(`https://api.github.com/repos/${CASA}/releases/latest`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Neurodeck' }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  const ultima = r?.ok ? /^v?(\d+\.\d+\.\d+)$/.exec((await r.json()).tag_name)?.[1] : null;
  return { atual, nova: ultima && ultima.localeCompare(atual, 'en', { numeric: true }) > 0 ? ultima : null, link: `https://github.com/${CASA}/releases/latest` };
}

const LOCAIS = ['p299', 'p300', 'p306'];
async function voz({ frase, nome, pitch, rate }, sinal) {
  frase = String(frase).slice(0, 600);
  // Voz gerada neste PC; se ela falhar, a da Microsoft assume.
  if (LOCAIS.includes(nome)) {
    try { return await vozLocal.falar(frase, nome, sinal); } catch (e) { if (sinal?.aborted) throw e; console.error('voz local', e.message); }
  }
  frase = frase.replace(/\[[a-z ]+\]\s*/g, '');
  nome = VOZES.includes(nome) ? nome : VOZES[0];
  pitch = /^[+-]\d{1,2}Hz$/.test(pitch) ? pitch : '+0Hz';
  rate = /^[+-]\d{1,2}%$/.test(rate) ? rate : '+0%';
  let erro;
  for (const n of [nome, nome, VOZES[0]]) {
    try { return await sintetizar(frase, n, pitch, rate); } catch (e) { erro = e; console.error('voz', n, e?.message || e); }
  }
  throw erro instanceof Error ? erro : new Error(String(erro));
}

async function corpo(req) {
  let s = '';
  for await (const p of req) { s += p; if (s.length > 30e6) throw new Error('Pedido grande demais'); }
  return JSON.parse(s);
}

let vozLocal, discord; // um só, mesmo se o servidor tentar outra porta
export function iniciar({ pasta, cofre, abrir, porta = 47831 }) {
  const google = criarGoogle({ pasta, cofre, abrir });
  discord ??= criarDiscord({ pasta });
  vozLocal ??= criarVozLocal({ pasta });
  const arquivo = path.join(pasta, 'neurodeck.json');
  let gravacao = Promise.resolve();
  const srv = http.createServer(async (req, res) => {
    const json = (o, s = 200) => { res.writeHead(s, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); };
    try {
      const p = srv.address().port;
      if (req.headers.host !== `localhost:${p}`) return json({ erro: 'Acesso negado' }, 403);
      const u = new URL(req.url, `http://localhost:${p}`);
      if (u.pathname === '/oauth') {
        const recado = await google.voltar(u.searchParams);
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'referrer-policy': 'no-referrer' });
        return res.end(`<!DOCTYPE html><html lang="pt-BR"><title>Neurodeck</title><body style="background:#fcee0a;color:#0a0508;font:600 24px system-ui;display:grid;place-items:center;min-height:90vh"><p>${escapar(recado)}</p>`);
      }
      if (u.pathname.startsWith('/api/')) {
        // Cabeçalho próprio: impede que outros sites abertos no navegador usem esta API.
        if (req.headers['x-neurodeck'] !== '1') return json({ erro: 'Acesso negado' }, 403);
        const id = u.searchParams.get('id') || '';
        switch (`${req.method} ${u.pathname}`) {
          case 'GET /api/buscar': return json(await buscar((u.searchParams.get('q') || '').slice(0, 200), u.searchParams.get('tipo')));
          case 'GET /api/parecidas': return json(ID.test(id) ? await parecidas(id) : []);
          case 'GET /api/pode': return json({ pode: ID.test(id) && await podeTocar(id) });
          case 'POST /api/voz': {
            const pedido = await corpo(req), desistiu = new AbortController();
            res.on('close', () => { if (!res.writableEnded) desistiu.abort(); });
            const b = await voz(pedido, desistiu.signal);
            res.writeHead(200, { 'content-type': b.toString('latin1', 0, 4) === 'RIFF' ? 'audio/wav' : 'audio/mpeg' });
            return res.end(b);
          }
          case 'POST /api/voz/aquecer': vozLocal.aquecer(); return json({ ok: true });
          case 'GET /api/voz/status': return json(vozLocal.arquivos.status());
          case 'POST /api/voz/baixar': if ((await corpo(req)).baixar) vozLocal.arquivos.baixar(); else vozLocal.arquivos.parar(); return json({ ok: true });
          case 'GET /api/versao': return json(await versao());
          case 'GET /api/link': {
            const link = u.searchParams.get('link') || '';
            const lista = /(?:youtube\.com|youtu\.be)\/.*[?&]list=([\w-]{10,60})/.exec(link)?.[1];
            return json(lista ? await listaYoutube(lista) : await lerSpotify(link));
          }
          case 'POST /api/casar': {
            const a = await corpo(req), alvo = { titulo: String(a.titulo).slice(0, 200), artista: String(a.artista || '').slice(0, 200), dur: +a.dur || 0 };
            return json({ faixa: melhor(alvo, await buscar(`${alvo.titulo} ${alvo.artista}`, 'musica')) });
          }
          case 'GET /api/google/status': return json(await google.status());
          case 'POST /api/google/config': await google.configurar(await corpo(req)); return json({ ok: true });
          case 'POST /api/google/entrar': await google.entrar(`http://localhost:${p}`); return json({ ok: true });
          case 'POST /api/google/sair': await google.sair(); return json({ ok: true });
          case 'GET /api/google/playlists': return json(await google.playlists());
          case 'GET /api/google/itens': return json(await google.itens(id));
          case 'GET /api/discord/status': return json(await discord.status());
          case 'POST /api/discord/config': await discord.configurar(await corpo(req)); return json({ ok: true });
          case 'POST /api/discord/tocando': discord.tocar(await corpo(req)); return json({ ok: true });
          case 'GET /api/estado': return json(await fs.readFile(arquivo, 'utf8').then(JSON.parse).catch(() => ({})));
          case 'POST /api/estado': {
            const dados = JSON.stringify(await corpo(req));
            gravacao = gravacao.catch(() => {}).then(async () => { await fs.writeFile(arquivo + '.tmp', dados); await fs.rename(arquivo + '.tmp', arquivo); });
            await gravacao;
            return json({ ok: true });
          }
        }
        return json({ erro: 'Não existe' }, 404);
      }
      const alvo = path.join(PUB, path.normalize(u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname)));
      if (!alvo.startsWith(PUB + path.sep)) return json({ erro: 'Não existe' }, 404);
      const dados = await fs.readFile(alvo).catch(() => null);
      if (!dados) return json({ erro: 'Não existe' }, 404);
      res.writeHead(200, { 'content-type': TIPOS[path.extname(alvo)] || 'application/octet-stream', 'content-security-policy': CSP, 'referrer-policy': 'strict-origin-when-cross-origin', 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
      res.end(dados);
    } catch (e) {
      console.error(req.method, req.url.split('?')[0], e.message); // sem a consulta: pode trazer links e códigos
      if (!res.headersSent) json({ erro: e.message }, 502); else res.end();
    }
  });
  return new Promise((sim, nao) => {
    srv.once('error', e => (e.code === 'EADDRINUSE' && porta ? iniciar({ pasta, cofre, abrir, porta: 0 }).then(sim, nao) : nao(e)));
    srv.listen(porta, '127.0.0.1', () => sim(`http://localhost:${srv.address().port}`));
  });
}
