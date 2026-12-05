'use strict';
// Primeira abertura, download da voz natural e aviso de versão nova.
let vozSt = { instalada: true }, versao = null;

function itensExtras() {
  const l = [];
  if (versao?.nova) l.push(el('li', { className: 'ligada' },
    el('div', {}, el('b', { textContent: 'Atualização' }), el('span', { textContent: 'Versão ' + versao.nova })),
    el('button', { textContent: 'Baixar', ariaLabel: 'Abrir a página da versão nova', onclick: () => window.open(versao.link) })));
  if (!vozSt.instalada) {
    const info = vozSt.baixando ? `Baixando ${Math.floor(vozSt.feito / vozSt.total * 100)}%` : vozSt.falha || 'Grátis, 700 MB';
    l.push(el('li', {}, el('div', {}, el('b', { textContent: 'Voz natural' }), el('span', { textContent: info, title: info })),
      el('button', { textContent: vozSt.baixando ? 'Parar' : 'Baixar', ariaLabel: vozSt.baixando ? 'Parar o download da voz' : 'Baixar a voz natural da Judy', onclick: () => mudarVoz(!vozSt.baixando) })));
  }
  return l;
}
let relVoz;
async function conferirVoz() {
  clearTimeout(relVoz);
  const antes = vozSt;
  vozSt = await api('voz/status').catch(() => antes);
  if (JSON.stringify(vozSt) !== JSON.stringify(antes)) desenharLateral();
  if (antes.baixando && vozSt.instalada) { avisar('Voz natural instalada.'); locucao(DJ.apresentar()); }
  if (vozSt.baixando) relVoz = setTimeout(conferirVoz, 1000);
}
async function mudarVoz(baixar) { await api('voz/baixar', { baixar }).catch(() => {}); conferirVoz(); }

// Só aparece quando ainda não há nada salvo.
function boasVindas() {
  S.nome = 'choom';
  ajustes();
  legenda(`Hey, ${S.nome}. Line's open. Pick a track and I'll take it from there.`, 0);
  $('bvVozLinha').hidden = vozSt.instalada;
  $('dlgOi').showModal();
  $('dlgOi').onclose = () => {
    S.nome = $('bvNome').value.replace(/\s+/g, ' ').trim() || 'choom';
    ajustes(); gravar();
    if (!vozSt.instalada && $('bvVoz').checked) mudarVoz(true);
    locucao(DJ.apresentar());
  };
}
conferirVoz();
api('versao').then(v => { versao = v; if (v.nova) desenharLateral(); }).catch(() => {});
