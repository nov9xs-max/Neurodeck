'use strict';
// Discord Rich Presence: liga e desliga, e avisa ao servidor o que está tocando.
let dc = { id: '', ligado: false };
function itemDiscord() {
  const info = !dc.ligado ? dc.falha || 'Desligado' : dc.pronto ? dc.falha || 'No seu perfil' : dc.falha || 'Conectando...';
  return el('li', { className: dc.ligado && dc.pronto ? 'ligada' : '' },
    el('div', {}, el('b', { textContent: 'Discord' }), el('span', { textContent: info, title: info })),
    el('button', { textContent: dc.ligado ? 'Desligar' : 'Ligar', ariaLabel: `${dc.ligado ? 'Desligar' : 'Ligar'} o Discord Rich Presence`, onclick: () => (dc.ligado ? mudarDiscord({ ligado: false }) : dc.id && !dc.falha ? mudarDiscord({ ligado: true }) : abrirDiscord()) }));
}
function abrirDiscord() { $('dcId').value = dc.id; $('dcFim').textContent = dc.falha || ''; $('dlgDiscord').showModal(); }
async function conferirDiscord() {
  const antes = JSON.stringify(dc);
  dc = await api('discord/status').catch(() => dc);
  if (JSON.stringify(dc) !== antes) desenharLateral();
}
async function mudarDiscord(c) { await api('discord/config', c); enviado = ''; await conferirDiscord(); }
$('dcForm').onsubmit = async e => {
  e.preventDefault();
  try {
    await mudarDiscord({ id: $('dcId').value.trim(), ligado: true });
    $('dcFim').textContent = 'Conectando ao Discord...';
    for (let i = 0; i < 20 && dc.ligado && !dc.pronto && !dc.falha; i++) { await new Promise(r => setTimeout(r, 400)); await conferirDiscord(); }
    if (dc.pronto) { $('dlgDiscord').close(); avisar('Discord ligado. Sua música aparece no seu perfil.'); }
    else $('dcFim').textContent = dc.falha ? dc.falha + (dc.ligado ? '. Vou continuar tentando.' : '. Confira o número no painel do Discord.') : 'O Discord não respondeu. Vou continuar tentando.';
  } catch (er) { $('dcFim').textContent = er.message; }
};

// Só avisa quando algo muda: música, pausa ou um salto na posição.
let enviado = '', inicioEnviado = 0;
setInterval(() => {
  if (!dc.ligado) return;
  const f = S.atual, toca = f && !pausado && estado(ativo) === 1, d = Math.round(duracao());
  if (f && !pausado && !toca) return; // carregando
  const inicio = toca ? Date.now() - posicao() * 1000 : 0, chave = toca ? f.id + d : 'nada';
  if (chave === enviado && Math.abs(inicio - inicioEnviado) < 3000) return;
  enviado = chave; inicioEnviado = inicio;
  api('discord/tocando', toca ? { id: f.id, titulo: f.titulo, artista: f.artista, capa: f.capa, dur: d, inicio } : {}).catch(() => { enviado = ''; });
}, 1500);
setInterval(() => { if (dc.ligado) conferirDiscord(); }, 5000);
conferirDiscord();
