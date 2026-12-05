// Lê uma playlist ou álbum público do Spotify pela página de incorporação, sem login.
export async function lerSpotify(link) {
  const m = /(?:open\.spotify\.com\/(?:intl-[\w-]+\/)?(?:embed\/)?|spotify:)(playlist|album)[/:]([A-Za-z0-9]{22})/.exec(link);
  if (!m) throw new Error('Esse não parece um link de playlist do Spotify.');
  const r = await fetch(`https://open.spotify.com/embed/${m[1]}/${m[2]}`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
  const dados = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(await r.text());
  const e = dados && JSON.parse(dados[1]).props?.pageProps?.state?.data?.entity;
  if (!e?.trackList?.length) throw new Error('Não consegui abrir essa playlist. Confira se ela está pública no Spotify.');
  return { nome: e.name || e.title, faixas: e.trackList.filter(t => t.title).map(t => ({ titulo: t.title, artista: (t.subtitle || '').replace(/ /g, ' '), dur: Math.round(t.duration / 1000) })) };
}

const palavras = s => new Set(s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
export const comum = (a, b) => { const A = palavras(a), B = palavras(b); return A.size ? [...A].filter(x => B.has(x)).length / A.size : 0; };
export const limparTitulo = t => t.replace(/\s*[([].*$/, '').replace(/\s+-\s+.*$/, '') || t;
// Escolhe, entre os resultados do YouTube, o mais parecido em título, artista e duração.
export function melhor(alvo, achadas) {
  const base = limparTitulo(alvo.titulo);
  const notas = achadas.slice(0, 10).map((f, i) => {
    const t = comum(base, f.titulo), a = comum(alvo.artista.split(',')[0], f.artista), d = alvo.dur ? Math.min(1, Math.abs(f.dur - alvo.dur) / 40) : 0;
    return { f, t, a, n: t * 2 + a * 2 - d - i * 0.05 };
  }).filter(x => x.t >= 0.5 && x.a >= 0.5).sort((x, y) => y.n - x.n);
  return notas[0]?.f || null;
}
