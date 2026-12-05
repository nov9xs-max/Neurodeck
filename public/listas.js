'use strict';
// Lateral: conta do YouTube, playlists delas e as guardadas no app.
const CONTAS = [
  { id: 'google', nome: 'YouTube', dlg: 'dlgGoogle', fim: 'gFim', quem: s => s.canal, st: {}, listas: null, erro: '' },
];
const [cGoogle] = CONTAS;
let aberta = null;

function trocarAba(qual) {
  aba = qual;
  document.querySelectorAll('[data-aba]').forEach(x => x.setAttribute('aria-pressed', x.dataset.aba === qual));
  $('lista').scrollTop = 0;
  listar();
}
function abrirLista(l) { aberta = l; document.querySelector('[data-aba=listas]').hidden = false; trocarAba('listas'); desenharLateral(); }
const quantas = n => (n == null ? '' : n === 1 ? '1 música' : `${n} músicas`);

function desenharLateral() {
  $('contas').replaceChildren(...CONTAS.map(c => el('li', { className: c.st.conectado ? 'ligada' : '' },
    el('div', {}, el('b', { textContent: c.nome }), el('span', { textContent: c.st.conectado ? c.quem(c.st) : 'Desconectado' })),
    el('button', { textContent: c.st.conectado ? 'Sair' : 'Entrar', ariaLabel: `${c.st.conectado ? 'Sair do' : 'Entrar no'} ${c.nome}`, onclick: () => (c.st.conectado ? sair(c) : abrirLogin(c)) }))), itemDiscord(), ...itensExtras());
  const item = (l, info, abrir, acoes = []) => el('li', { className: aberta && aberta.id === l.id ? 'aberta' : '' }, el('button', { className: 'lista-item', title: l.nome, onclick: abrir }, el('b', { textContent: l.nome }), el('span', { textContent: info })), ...acoes);
  const itens = S.listas.map(l => item(l, quantas(l.faixas.length), () => abrirLista(l), [botaoIcone('tirar', `Apagar ${l.nome}`, () => {
    S.listas = S.listas.filter(x => x !== l);
    if (aberta === l) { aberta = null; document.querySelector('[data-aba=listas]').hidden = true; trocarAba('fila'); }
    desenharLateral(); gravar();
  })]));
  for (const c of CONTAS) {
    if (!c.st.conectado) continue;
    itens.push(el('li', { className: 'secao' }, el('b', { textContent: `No ${c.nome}` })));
    if (c.erro) itens.push(nota(c.erro));
    else if (!c.listas) itens.push(nota('Lendo playlists...'));
    else itens.push(...c.listas.map(l => item(l, l.total == null ? 'Clique para abrir' : quantas(l.total), () => abrirDoYoutube(l))));
  }
  if (!itens.length) itens.push(nota('Entre em uma conta ou importe por link para ver suas playlists aqui.'));
  $('playlists').replaceChildren(...itens);
}
function desenharAberta() {
  if (!aberta) return trocarAba('fila');
  const { nome, faixas } = aberta;
  const topo = el('li', { className: 'topo-lista' }, el('b', { textContent: nome, title: nome }),
    el('button', { textContent: 'Tocar', disabled: !faixas?.length, onclick: () => tocarLista(faixas) }),
    el('button', { textContent: 'Embaralhar', disabled: !faixas?.length, onclick: () => tocarLista(embaralhar(faixas)) }));
  const aviso = !faixas ? [nota(aberta.erro || 'Abrindo a playlist...')] : !faixas.length ? [nota('Nenhuma música desta playlist pode tocar fora do YouTube.')] : [];
  preencher('lista ' + aberta.id, [topo, ...aviso], faixas || [], (f, i) => linha(f, () => tocarLista(faixas, i), [botaoIcone('depois', 'Tocar em seguida', () => enfileirar(f, true)), botaoIcone('fila', 'Pôr na fila', () => enfileirar(f))]));
}
async function abrirDoYoutube(p) {
  const minha = { id: p.id, nome: p.nome, faixas: null };
  abrirLista(minha);
  try { minha.faixas = await api('google/itens?id=' + encodeURIComponent(p.id)); if (p.total == null) { p.total = minha.faixas.length; desenharLateral(); } } catch (e) { minha.erro = e.message; }
  if (aberta === minha && aba === 'listas') listar();
}

/* ---------- contas ---------- */
async function conferir(c) {
  c.st = await api(c.id + '/status').catch(() => c.st);
  desenharLateral();
  if (!c.st.conectado || c.listas) return;
  c.erro = '';
  try { c.listas = await api(c.id + '/playlists'); }
  catch (e) { c.erro = e.message; c.st = await api(c.id + '/status').catch(() => c.st); if (!c.st.conectado) avisar(e.message); }
  desenharLateral();
}
async function sair(c) { await api(c.id + '/sair', {}).catch(() => {}); c.listas = null; conferir(c); }
function abrirLogin(c) {
  $(c.fim).textContent = '';
  const pronto = !!c.st.configurado;
  $('gPassos').hidden = pronto; $('gEntrar').hidden = !pronto;
  $(c.dlg).showModal();
  // Com a credencial pronta, vai direto para o navegador.
  if (pronto) entrar(c, {});
}
async function entrar(c, corpo) {
  clearInterval(c.rel);
  try { await api(c.id + '/entrar', corpo); } catch (e) { $(c.fim).textContent = e.message; return; }
  $(c.fim).textContent = 'Termine o login no navegador. Estou esperando aqui.';
  const ate = Date.now() + 10 * 60e3;
  c.rel = setInterval(async () => {
    const s = await api(c.id + '/status').catch(() => null);
    if (!s || (s.esperando && Date.now() < ate)) return;
    clearInterval(c.rel);
    if (!s.conectado) { $(c.fim).textContent = s.falha || 'O login não foi concluído. Tente de novo.'; return; }
    $(c.dlg).close();
    avisar(`${c.nome} conectado: ${c.quem(s)}`);
    c.listas = null; conferir(c);
  }, 1500);
}
$('gJson').onchange = async () => {
  const f = $('gJson').files[0];
  $('gJson').value = '';
  if (!f) return;
  try {
    let j;
    try { j = JSON.parse(await f.text()); } catch { throw new Error('Esse arquivo não é um JSON válido.'); }
    await api('google/config', j);
    cGoogle.st = await api('google/status');
    $('gFim').textContent = ''; $('gPassos').hidden = true; $('gEntrar').hidden = false;
  } catch (e) { $('gFim').textContent = e.message; }
};
$('gTrocar').onclick = () => { $('gPassos').hidden = false; $('gEntrar').hidden = true; };
$('gLogin').onclick = () => entrar(cGoogle, {});

/* ---------- importação ---------- */
let importando = false;
const dizerLk = t => { $('lkFim').textContent = t; };
function guardar(nome, faixas) {
  S.listas = [{ id: 'l' + Date.now() + Math.random().toString(36).slice(2, 6), nome, faixas }, ...S.listas];
  gravar(); desenharLateral();
}
// Acha cada música no YouTube. Devolve o resumo em texto.
async function casar(nome, pedidas) {
  const achadas = Array(pedidas.length).fill(null), barra = $('lkBarra');
  let feitas = 0, n = 0;
  barra.hidden = false; barra.value = 0;
  await Promise.all([1, 2, 3, 4].map(async () => {
    while (n < pedidas.length) {
      const i = n++;
      for (let k = 0; k < 2; k++) {
        try { achadas[i] = (await api('casar', pedidas[i])).faixa; break; } catch { await new Promise(r => setTimeout(r, 1500)); }
      }
      barra.value = ++feitas / pedidas.length;
      dizerLk(`${nome}: ${feitas} de ${pedidas.length}. Pode fechar esta janela, a importação continua.`);
    }
  }));
  barra.hidden = true;
  const vistas = new Set(), faixas = achadas.filter(f => f && !vistas.has(f.id) && vistas.add(f.id));
  const faltou = pedidas.filter((_, i) => !achadas[i]).map(p => p.titulo);
  if (!faixas.length) return `${nome}: nenhuma música encontrada no YouTube.`;
  guardar(nome, faixas);
  return `${nome}: ${faixas.length} músicas.` + (faltou.length ? ` Não achei ${faltou.length}: ${faltou.slice(0, 5).join(', ')}${faltou.length > 5 ? '...' : ''}` : '');
}
// tarefas: funções que devolvem { nome, faixas } (a procurar) ou { nome, prontas } (já do YouTube).
async function importar(tarefas) {
  if (importando) return avisar('Já há uma importação em andamento.');
  importando = true; desenharLateral();
  const resumo = [];
  for (const t of tarefas) {
    dizerLk('Lendo a playlist...');
    try {
      const p = await t();
      if (p.prontas) { guardar(p.nome, p.prontas); resumo.push(`${p.nome}: ${p.prontas.length} músicas.`); }
      else if (!p.faixas.length) resumo.push(`${p.nome}: está vazia.`);
      else resumo.push(await casar(p.nome, p.faixas));
    } catch (e) { resumo.push(e.message); }
  }
  importando = false; desenharLateral();
  dizerLk(resumo.join('\n'));
  avisar(resumo.length === 1 ? resumo[0] : `Importação concluída: ${resumo.length} playlists.`);
}
$('abrirLink').onclick = () => { if (!importando) dizerLk(''); $('dlgLink').showModal(); };
$('lkForm').onsubmit = e => {
  e.preventDefault();
  if (importando) return;
  const links = $('lkLinks').value.split(/\s+/).filter(Boolean);
  $('lkLinks').value = '';
  importar(links.map(l => () => api('link?link=' + encodeURIComponent(l))));
};
function lerCsv(t) {
  const linhas = [[]];
  let campo = '', aspas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) { if (c !== '"') campo += c; else if (t[i + 1] === '"') { campo += c; i++; } else aspas = false; }
    else if (c === '"') aspas = true;
    else if (c === ',') { linhas.at(-1).push(campo); campo = ''; }
    else if (c === '\n') { linhas.at(-1).push(campo.replace(/\r$/, '')); campo = ''; linhas.push([]); }
    else campo += c;
  }
  linhas.at(-1).push(campo);
  return linhas.filter(l => l.length > 1);
}
$('lkCsv').onchange = () => {
  const arquivos = [...$('lkCsv').files];
  $('lkCsv').value = '';
  if (arquivos.length) return importar(arquivos.map(f => async () => {
    const [topo = [], ...linhas] = lerCsv((await f.text()).replace(/^﻿/, ''));
    const col = re => topo.findIndex(c => re.test(c.trim()));
    const t = col(/^(track name|t[ií]tulo|title|nome da faixa)$/i), a = col(/^(artist name|artist|artista)/i), d = col(/duration.*ms/i);
    if (t < 0 || a < 0) throw new Error(`${f.name}: faltam as colunas de música e artista. Use o arquivo do Exportify.`);
    return { nome: f.name.replace(/\.csv$/i, '').replace(/_/g, ' '), faixas: linhas.filter(l => l[t]).map(l => ({ titulo: l[t], artista: (l[a] || '').replace(/;/g, ', '), dur: Math.round((+l[d] || 0) / 1000) })) };
  }));
};
