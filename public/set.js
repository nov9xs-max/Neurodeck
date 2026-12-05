'use strict';
// Criador de playlists: a Judy escolhe músicas do gênero pedido, que tocam inteiras.
const ESTILOS = [
  { id: 'techno', nome: 'Techno', semente: ['Charlotte de Witte', 'Amelie Lens', 'Adam Beyer', 'Reinier Zonneveld', 'Enrico Sangiuliano', 'Gesaffelstein', 'Boris Brejcha', 'I Hate Models'] },
  { id: 'house', nome: 'House', semente: ['Fisher', 'Vintage Culture', 'Chris Lake', 'John Summit', 'Alok', 'Dom Dolla', 'Mochakk', 'Duke Dumont'] },
  { id: 'hardstyle', nome: 'Hardstyle', semente: ['Sub Zero Project', 'Headhunterz', 'D-Block & S-te-Fan', 'Brennan Heart', 'Da Tweekaz', 'Wildstylez', 'Ran-D', 'Phuture Noize'] },
  { id: 'trance', nome: 'Trance', semente: ['Armin van Buuren', 'Above & Beyond', 'Vini Vici', 'Paul van Dyk', 'Ferry Corsten', 'Aly & Fila', 'Astrix', 'Infected Mushroom'] },
  { id: 'dnb', nome: 'Drum and bass', semente: ['Sub Focus', 'Chase & Status', 'Pendulum', 'Andy C', 'Dimension', 'Noisia', 'Wilkinson', 'DJ Marky'] },
  { id: 'synth', nome: 'Synthwave', semente: ['Perturbator', 'Carpenter Brut', 'Kavinsky', 'Gunship', 'The Midnight', 'Dance With the Dead', 'Magic Sword', 'Lazerhawk'] },
  { id: 'meu', nome: 'Minhas músicas' },
  { id: 'artistas', nome: 'Escolher artistas' },
];

// A busca mistura homônimos e covers: só vale se o nome do artista for exatamente esse.
const simples = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/&|\band\b/g, 'e').replace(/[^\p{L}\p{N}]/gu, '');
const mesmoArtista = (f, a) => simples(f.artista) === simples(a) || f.artista.split(/, | e /).some(x => simples(x) === simples(a)) || (/&/.test(a) && simples(f.artista).includes(simples(a)));
async function candidatas(estilo) {
  if (estilo.id === 'meu') {
    const curtidas = cGoogle.st.conectado ? await api('google/itens?id=LM').catch(() => []) : [];
    return [...S.favs, ...S.listas.flatMap(l => l.faixas), ...curtidas];
  }
  const artistas = estilo.semente || $('setArt').value.split(',').map(a => a.trim()).filter(Boolean).slice(0, 10);
  const r = await Promise.all(artistas.map(a => api('buscar?tipo=musica&q=' + encodeURIComponent(a)).then(l => l.filter(f => mesmoArtista(f, a)).slice(0, 18)).catch(() => [])));
  const base = r.flat();
  if (artistas.length < 4 && base.length) for (const f of embaralhar(base).slice(0, 2)) base.push(...(await api('parecidas?id=' + f.id).catch(() => [])));
  return base;
}

let montando = 0;
async function criarPlaylist(estilo, minutos) {
  const meu = ++montando, dizer = t => { if (meu === montando) $('setFim').textContent = t; };
  const barra = $('setBarra');
  barra.hidden = false; barra.value = 0; $('setIr').disabled = true;
  try {
    dizer('Escolhendo as músicas...');
    const vistas = new Set(), chave = f => simples(f.titulo.replace(/\s*[([].*$/, '') + f.artista.split(',')[0]) || f.id;
    const resto = embaralhar(await candidatas(estilo)).filter(f => f.dur > 90 && f.dur < 660 && !proibidos.has(f.id) && !vistas.has(chave(f)) && vistas.add(chave(f)));
    const faixas = [], quem = f => simples(f.artista.split(',')[0]);
    let total = 0;
    while (resto.length && total < minutos * 60 && meu === montando) {
      // Evita repetir um dos dois últimos artistas.
      const recentes = faixas.slice(-2).map(quem), i = Math.max(0, resto.findIndex(f => !recentes.includes(quem(f))));
      const [f] = resto.splice(i, 1);
      const { pode } = await api('pode?id=' + f.id).catch(() => ({ pode: false }));
      if (!pode) continue;
      faixas.push(f); total += f.dur;
      barra.value = Math.min(1, total / (minutos * 60));
      dizer(`${quantas(faixas.length)} na playlist`);
    }
    if (meu !== montando) return;
    if (!faixas.length) throw new Error(estilo.id === 'meu' ? 'Ainda não há músicas suas. Entre no YouTube, importe uma playlist ou marque favoritas.' : 'Não encontrei músicas. Confira a internet ou tente outros artistas.');
    const base = { meu: 'Minhas músicas', artistas: 'Artistas escolhidos' }[estilo.id] || estilo.nome;
    let nome = `${base} da Judy`;
    for (let n = 2; S.listas.some(l => l.nome === nome); n++) nome = `${base} da Judy ${n}`;
    guardar(nome, faixas);
    dizer(''); $('dlgSet').close();
    abrirLista(S.listas[0]);
    await tocarLista(faixas);
    pendente = null; // a abertura já apresenta a primeira música
    locucao(`Hey, ${S.nome}. It's Judy. I made you a playlist. ${faixas.length} ${faixas.length === 1 ? 'track' : 'tracks'}, start to finish. I hope you like it.`);
  } catch (e) { dizer(e.message); }
  finally { if (meu === montando) { barra.hidden = true; $('setIr').disabled = false; } }
}

$('setEstilos').append(...ESTILOS.map((e, i) => el('label', {}, el('input', { type: 'radio', name: 'estilo', value: e.id, checked: !i }), el('span', { textContent: e.nome }))));
const estiloEscolhido = () => ESTILOS.find(e => e.id === $('setForm').elements.estilo.value);
$('setForm').onchange = () => { $('setArtLinha').hidden = estiloEscolhido().id !== 'artistas'; };
$('setForm').onsubmit = e => {
  e.preventDefault();
  if (estiloEscolhido().id === 'artistas' && !$('setArt').value.trim()) { $('setFim').textContent = 'Escreva pelo menos um artista.'; return; }
  criarPlaylist(estiloEscolhido(), +$('setMin').value);
};
$('dlgSet').onclose = () => { if ($('setIr').disabled) { montando++; $('setIr').disabled = false; $('setBarra').hidden = true; $('setFim').textContent = ''; } };
$('abrirSet').onclick = $('convite-set').onclick = () => $('dlgSet').showModal();
