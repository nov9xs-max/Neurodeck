// Login oficial do Google (OAuth com PKCE no navegador) e leitura das playlists do YouTube.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

// Credencial do próprio Neurodeck, que vai no instalador e fica fora do git. Em app de computador o Google não a trata como segredo.
const DO_APP = new URL('./client_secret_neurodeck.json', import.meta.url);
const credencialDoApp = fs.readFile(DO_APP, 'utf8').then(t => { const c = JSON.parse(t).installed; return { id: c.client_id, segredo: c.client_secret }; }).catch(() => null);

const YT = 'https://www.googleapis.com/youtube/v3/';
const TOKEN = 'https://oauth2.googleapis.com/token';

export function criarGoogle({ pasta, cofre, abrir }) {
  const arquivo = path.join(pasta, 'google.bin');
  let dados = null, acesso = null, pendente = null, falha = '';
  const ler = async () => (dados ??= await fs.readFile(arquivo).then(b => JSON.parse(cofre.decifrar(b))).catch(() => ({})));
  const salvar = () => fs.writeFile(arquivo, cofre.cifrar(JSON.stringify(dados)));
  // A credencial escolhida pela pessoa vale mais que a do app.
  const credencial = async () => ((await ler()).id ? dados : credencialDoApp);
  const pedirToken = async campos => {
    const c = await credencial();
    const r = await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ client_id: c.id, client_secret: c.segredo, ...campos }), signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.error_description || j.error || 'O Google recusou o login'), { codigo: j.error });
    acesso = { token: j.access_token, ate: Date.now() + (j.expires_in - 60) * 1000 };
    return j;
  };
  async function token() {
    await ler();
    if (!dados.renovar) throw new Error('Entre na sua conta do YouTube primeiro.');
    if (!acesso || Date.now() > acesso.ate) {
      try { await pedirToken({ grant_type: 'refresh_token', refresh_token: dados.renovar }); }
      catch (e) {
        if (e.codigo !== 'invalid_grant') throw e;
        delete dados.renovar; await salvar();
        throw new Error('Sua sessão do Google expirou. Entre de novo.');
      }
    }
    return acesso.token;
  }
  async function yt(rota, q) {
    const r = await fetch(YT + rota + '?' + new URLSearchParams(q), { headers: { authorization: 'Bearer ' + await token() }, signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error?.errors?.[0]?.reason === 'accessNotConfigured' ? 'Ative a YouTube Data API v3 no seu projeto do Google e tente de novo.' : j.error?.message || 'O YouTube não respondeu');
    return j;
  }
  async function paginas(rota, q, max) {
    const itens = [];
    let pageToken;
    do {
      const j = await yt(rota, { ...q, maxResults: 50, ...(pageToken && { pageToken }) });
      itens.push(...j.items); pageToken = j.nextPageToken;
    } while (pageToken && itens.length < max);
    return itens;
  }
  const segundos = iso => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '') || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };

  return {
    async status() { await ler(); return { configurado: !!(await credencial()), conectado: !!dados.renovar, canal: dados.canal || '', esperando: !!pendente, falha }; },
    async configurar(json) {
      const c = json?.installed;
      if (!c?.client_id?.endsWith('.apps.googleusercontent.com') || !c.client_secret) throw new Error(json?.web ? 'Essa credencial é do tipo "Aplicativo da Web". Crie uma do tipo "App para computador".' : 'Esse arquivo não é a credencial do Google. Baixe o JSON do cliente OAuth.');
      dados = { id: c.client_id, segredo: c.client_secret }; acesso = null;
      await salvar();
    },
    async entrar(base) {
      const c = await credencial();
      if (!c) throw new Error('Escolha primeiro o arquivo de credencial.');
      const verificador = crypto.randomBytes(48).toString('base64url');
      pendente = { estado: crypto.randomBytes(24).toString('base64url'), verificador, volta: base + '/oauth', ate: Date.now() + 10 * 60e3 };
      falha = '';
      await abrir('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: c.id, redirect_uri: pendente.volta, response_type: 'code', scope: 'https://www.googleapis.com/auth/youtube.readonly',
        access_type: 'offline', prompt: 'consent', state: pendente.estado, code_challenge_method: 'S256',
        code_challenge: crypto.createHash('sha256').update(verificador).digest('base64url'),
      }));
    },
    // O navegador volta para cá depois do login. Só vale uma vez e só com o estado que este app criou.
    async voltar(q) {
      const p = pendente;
      if (!p || q.get('state') !== p.estado || Date.now() > p.ate) return 'Este link de login não vale mais. Volte ao Neurodeck e tente de novo.';
      pendente = null;
      try {
        if (!q.get('code')) throw new Error('O login foi cancelado.');
        const j = await pedirToken({ grant_type: 'authorization_code', code: q.get('code'), code_verifier: p.verificador, redirect_uri: p.volta });
        dados.renovar = j.refresh_token;
        dados.canal = (await yt('channels', { part: 'snippet', mine: true })).items?.[0]?.snippet.title || 'sua conta';
        await salvar();
        return 'Conectado. Pode fechar esta aba e voltar ao Neurodeck.';
      } catch (e) { delete dados.renovar; falha = e.message; return 'O login não deu certo: ' + e.message; }
    },
    async sair() {
      await ler();
      if (dados.renovar) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: dados.renovar }), signal: AbortSignal.timeout(8000) }).catch(() => {});
      delete dados.renovar; delete dados.canal; acesso = null;
      await salvar();
    },
    // LM são as músicas curtidas do YouTube Music; LL junta essas músicas com os vídeos curtidos.
    async playlists() {
      const [musicas, l] = await Promise.all([
        yt('playlistItems', { part: 'id', playlistId: 'LM', maxResults: 1 }).then(j => j.pageInfo.totalResults, () => 0),
        paginas('playlists', { part: 'snippet,contentDetails', mine: true }, 200)]);
      return [...(musicas ? [{ id: 'LM', nome: 'Músicas curtidas', total: musicas }] : []), { id: 'LL', nome: musicas ? 'Vídeos curtidos' : 'Curtidos', total: null },
        ...l.map(p => ({ id: p.id, nome: p.snippet.title, total: p.contentDetails.itemCount }))];
    },
    async itens(id) {
      const ler = p => paginas('playlistItems', { part: 'contentDetails', playlistId: p }, 5000).then(l => l.map(i => i.contentDetails.videoId));
      const [todos, musicas] = await Promise.all([ler(id), id === 'LL' ? ler('LM').catch(() => []) : []]);
      const fora = new Set(musicas), ids = todos.filter(v => !fora.has(v));
      const faixas = [];
      for (let i = 0; i < ids.length; i += 50) {
        const j = await yt('videos', { part: 'snippet,contentDetails,status', id: ids.slice(i, i + 50).join(','), maxResults: 50 });
        for (const v of j.items) if (v.status.embeddable) {
          const topico = / - Topic$/.test(v.snippet.channelTitle);
          faixas.push({ id: v.id, titulo: v.snippet.title, artista: v.snippet.channelTitle.replace(/ - Topic$/, ''), dur: segundos(v.contentDetails.duration), capa: `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`, tipo: topico ? 'musica' : 'video' });
        }
      }
      return faixas;
    },
  };
}
