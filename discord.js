// Discord Rich Presence: mostra no perfil a música que está tocando, pelo Discord aberto neste PC.
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';

const CANO = process.env.NEURODECK_CANO || '\\\\?\\pipe\\discord-ipc-';
const curto = t => { const s = [...String(t || '')].slice(0, 120).join('').trim(); return s.length < 2 ? s + '  ' : s; };

const capaGrande = c => { const g = String(c || '').replace(/=w\d+-h\d+/, '=w512-h512'); return /^https:\/\/.{1,245}$/.test(g) ? g : undefined; };

export function criarDiscord({ pasta }) {
  const arquivo = path.join(pasta, 'discord.json');
  let cfg = { id: '1578243328317591562', ligado: false }, sock = null, pronto = false, falha = '', nome = '', tocando = null, relogio = null, envio = null, ultimo = 0, vez = 0, basico = false;

  const mandar = (op, o) => {
    const b = Buffer.from(JSON.stringify(o)), t = Buffer.alloc(8);
    t.writeUInt32LE(op, 0); t.writeUInt32LE(b.length, 4);
    sock?.write(Buffer.concat([t, b]));
  };
  // O Discord aceita poucas trocas por minuto: junta as que vêm muito seguidas.
  function publicar() {
    if (!pronto || envio) return;
    envio = setTimeout(() => {
      envio = null; ultimo = Date.now();
      if (!pronto) return;
      const m = tocando;
      mandar(1, {
        cmd: 'SET_ACTIVITY', nonce: crypto.randomUUID(),
        args: { pid: process.pid, activity: m && {
          type: 2, details: curto(m.titulo), state: curto(m.artista),
          // Como no Spotify: a lista de amigos mostra o nome da música, e o título abre a faixa.
          ...(!basico && { status_display_type: 2, ...(m.link && { details_url: m.link }) }),
          timestamps: { start: m.inicio, ...(m.dur && { end: m.inicio + m.dur * 1000 }) },
          assets: { large_image: m.capa, large_text: 'Neurodeck By Aleksander' },
        } },
      });
    }, Math.max(0, ultimo + 4000 - Date.now()));
  }
  function desligar() {
    vez++;
    clearTimeout(relogio); clearTimeout(envio); envio = null; pronto = false;
    sock?.destroy(); sock = null;
  }
  const conectarNo = n => new Promise((sim, nao) => { const s = net.connect(CANO + n, () => { s.off('error', nao); sim(s); }); s.once('error', nao); });
  async function ligar() {
    desligar();
    if (!cfg.ligado || !cfg.id) return;
    const minha = vez, depois = () => { if (minha === vez) { desligar(); relogio = setTimeout(ligar, 15000); } };
    let s = null;
    for (let n = 0; n < 10 && !s; n++) s = await conectarNo(n).catch(() => null);
    if (minha !== vez) return s?.destroy();
    if (!s) { falha = 'Discord fechado'; return depois(); }
    sock = s;
    let resto = Buffer.alloc(0);
    s.on('error', () => {});
    s.on('close', depois);
    s.on('data', d => {
      resto = Buffer.concat([resto, d]);
      while (minha === vez && resto.length >= 8 && resto.length >= 8 + resto.readUInt32LE(4)) {
        const op = resto.readUInt32LE(0), fim = 8 + resto.readUInt32LE(4);
        let m = {};
        try { m = JSON.parse(resto.subarray(8, fim)); } catch { /* quadro ilegível: ignora */ }
        resto = resto.subarray(fim);
        if (op === 3) mandar(4, m);
        else if (op === 2) {
          if (m.code === 4000) { falha = 'ID inválido'; cfg.ligado = false; desligar(); salvar(); }
          else { falha = m.message || 'O Discord fechou a conexão'; depois(); }
        } else if (m.evt === 'READY') { pronto = true; falha = ''; nome = m.data?.user?.global_name || m.data?.user?.username || ''; publicar(); }
        else if (m.evt === 'ERROR' && !basico) { basico = true; console.error('discord', m.data?.message); publicar(); } // Discord antigo: só o essencial
        else if (m.evt === 'ERROR') { falha = 'Não atualizou'; console.error('discord', m.data?.message); }
        else if (m.cmd === 'SET_ACTIVITY') falha = '';
      }
    });
    mandar(0, { v: 1, client_id: cfg.id });
  }
  const salvar = () => fs.writeFile(arquivo, JSON.stringify(cfg)).catch(() => {});
  const lido = fs.readFile(arquivo, 'utf8').then(t => { cfg = { ...cfg, ...JSON.parse(t) }; }).catch(() => {}).then(() => { ligar(); });

  return {
    async status() { await lido; return { id: cfg.id, ligado: cfg.ligado, pronto, falha, nome }; },
    async configurar({ id, ligado }) {
      await lido;
      if (id !== undefined && !/^\d{17,20}$/.test(id)) throw new Error('O Application ID tem só números, de 17 a 20 dígitos.');
      if (id) cfg.id = id;
      cfg.ligado = !!ligado && !!cfg.id; falha = '';
      await salvar(); ligar();
    },
    tocar(m) {
      const ok = m && m.titulo && +m.inicio > 0;
      tocando = ok ? { titulo: m.titulo, artista: m.artista, inicio: Math.round(+m.inicio), dur: Math.round(+m.dur) || 0, capa: capaGrande(m.capa), link: /^[\w-]{11}$/.test(m.id) ? `https://music.youtube.com/watch?v=${m.id}` : '' } : null;
      publicar();
    },
  };
}
