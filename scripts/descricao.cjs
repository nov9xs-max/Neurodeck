// O Gerenciador de Tarefas mostra a descrição do .exe. O nome do produto fica "Neurodeck", que define a pasta dos dados.
const path = require('node:path');
const { editWindowsResources } = require(path.join(__dirname, '../node_modules/app-builder-lib/out/util/resEdit.js'));
exports.default = async c => {
  // Compilador de shaders do WebGPU, que o app não usa (a Blackwall é WebGL).
  for (const f of ['dxcompiler.dll', 'dxil.dll']) require('node:fs').rmSync(path.join(c.appOutDir, f), { force: true });
  const i = c.packager.appInfo;
  await editWindowsResources({
    file: path.join(c.appOutDir, `${i.productFilename}.exe`),
    versionStrings: { FileDescription: 'Neurodeck By Aleksander', ProductName: i.productName, CompanyName: 'Aleksander', LegalCopyright: i.copyright, InternalName: i.productFilename, OriginalFilename: '' },
    fileVersion: i.shortVersion || i.buildVersion, productVersion: i.getVersionInWeirdWindowsForm(), iconPath: await c.packager.getIconPath(),
  });
};
