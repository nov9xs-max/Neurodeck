import { app, BrowserWindow, globalShortcut, safeStorage, shell, dialog } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { iniciar } from './servidor.js';

const aqui = path.dirname(fileURLToPath(import.meta.url));
app.setAppUserModelId('br.neurodeck.app');
// O DJ e a troca de música precisam soar sem um clique antes.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// As teclas de mídia são tratadas pelo app, não por cada vídeo.
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');

let janela;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (janela?.isMinimized()) janela.restore(); janela?.focus(); });
  app.whenReady().then(abrir).catch(e => { dialog.showErrorBox('O Neurodeck não abriu', e.message); app.quit(); });
  app.on('window-all-closed', () => app.quit());
}

// O app se chamava Trovoa: na primeira abertura, traz as favoritas e os volumes de lá.
function trazerFavoritas(pasta) {
  const novo = path.join(pasta, 'neurodeck.json');
  if (fs.existsSync(novo)) return;
  try {
    const { favs, vol, fade } = JSON.parse(fs.readFileSync(path.join(app.getPath('appData'), 'Trovoa', 'trovoa.json'), 'utf8'));
    fs.writeFileSync(novo, JSON.stringify({ favs, vol, fade }));
  } catch { /* não havia versão anterior */ }
}

async function abrir() {
  const pasta = app.getPath('userData');
  trazerFavoritas(pasta);
  const url = await iniciar({
    pasta,
    abrir: u => shell.openExternal(u),
    // O login fica cifrado com a conta do Windows.
    cofre: { cifrar: t => safeStorage.encryptString(t), decifrar: b => safeStorage.decryptString(b) },
  });
  janela = new BrowserWindow({
    width: 1360, height: 860, minWidth: 1180, minHeight: 740, backgroundColor: '#0a0508', title: 'Neurodeck By Aleksander',
    icon: path.join(aqui, 'public', 'icone.png'), titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#fcee0a', symbolColor: '#0a0508', height: 62 },
    webPreferences: { backgroundThrottling: false, contextIsolation: true, sandbox: true, spellcheck: false }
  });
  // Só o que o app usa: tela cheia (dele e do player) e a captura do próprio som. O resto é negado.
  const daCasa = endereco => { try { return new URL(endereco).origin === url; } catch { return false; } };
  const pode = (permissao, endereco) => permissao === 'fullscreen' || (permissao === 'display-capture' && daCasa(endereco));
  janela.webContents.session.setPermissionRequestHandler((conteudo, permissao, responder, detalhes) => {
    const sim = pode(permissao, detalhes.requestingUrl);
    if (!sim) console.log('permissão negada:', permissao);
    responder(sim);
  });
  janela.webContents.session.setPermissionCheckHandler((conteudo, permissao, origem) => pode(permissao, origem));
  // A Blackwall reage ao som: a janela pode capturar o próprio áudio, e só ela. enableLocalEcho mantém a música saindo nos alto-falantes.
  janela.webContents.session.setDisplayMediaRequestHandler((pedido, responder) => {
    const quadro = janela?.webContents.mainFrame;
    if (!quadro || !pedido.securityOrigin.startsWith(url)) return responder({});
    responder({ video: quadro, audio: quadro, enableLocalEcho: true });
  });
  const externo = u => { if (/^https:\/\//.test(u)) shell.openExternal(u); };
  janela.webContents.setWindowOpenHandler(({ url: u }) => { externo(u); return { action: 'deny' }; });
  janela.webContents.on('will-navigate', (e, u) => { if (!u.startsWith(url + '/')) { e.preventDefault(); externo(u); } });
  for (const [tecla, acao] of [['MediaPlayPause', 'pausa'], ['MediaNextTrack', 'proxima'], ['MediaPreviousTrack', 'anterior']])
    globalShortcut.register(tecla, () => janela?.webContents.executeJavaScript(`window.neurodeck?.${acao}()`).catch(() => {}));
  janela.on('closed', () => { janela = null; });
  await janela.loadURL(url);
}
