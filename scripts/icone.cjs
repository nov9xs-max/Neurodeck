// Gera public/icone.png (512x512) a partir do SVG.
const { app, BrowserWindow } = require('electron'); const fs = require('fs'); const path = require('path');
const pub = path.join(__dirname, '..', 'public');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const j = new BrowserWindow({ width: 600, height: 600, show: false });
  await j.loadURL('about:blank');
  const svg = fs.readFileSync(path.join(pub, 'icone.svg'), 'base64');
  const d = await j.webContents.executeJavaScript(`new Promise((s,n)=>{const i=new Image;i.onerror=n;i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=512;c.getContext('2d').drawImage(i,0,0,512,512);s(c.toDataURL())};i.src='data:image/svg+xml;base64,${svg}'})`);
  fs.writeFileSync(path.join(pub, 'icone.png'), Buffer.from(d.split(',')[1], 'base64')); app.quit();
});
