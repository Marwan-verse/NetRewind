import { readFile, writeFile, readdir, copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { zipSync } from 'fflate';
const assets = JSON.parse(await readFile('desktop/obj/project.assets.json', 'utf8'));
const base = Object.keys(assets.packageFolders)[0];
const runtime = Object.keys(assets.libraries)
  .find((k) => k.startsWith('Microsoft.NET.ILLink.Tasks/'))
  .split('/')[1];
const names = [
  ...Object.keys(assets.libraries).filter((k) => !k.startsWith('Microsoft.NET.ILLink.Tasks/')),
  'Microsoft.NETCore.App.Runtime.win-x64/' + runtime,
  'Microsoft.WindowsDesktop.App.Runtime.win-x64/' + runtime,
];
const notices = [
  'NetRewind third-party software notices',
  await readFile('ui-build/UI-NOTICES.txt', 'utf8'),
];
for (const id of names) {
  const dir = path.join(base, id.toLowerCase());
  const files = await readdir(dir);
  const spec = await readFile(
    path.join(
      dir,
      files.find((f) => f.endsWith('.nuspec')),
    ),
    'utf8',
  );
  notices.push(
    id +
      '  https://www.nuget.org/packages/' +
      id +
      '\n' +
      [...spec.matchAll(/<(?:authors|license|copyright|licenseUrl)(?: [^>]*)?>([^<]+)<\//gi)]
        .map((m) => m[1])
        .join('\n'),
  );
  for (const f of files.filter((f) =>
    /^(license|third-party-notices|notice|thirdpartynotices)(\.txt|\.md)?$/i.test(f),
  )) {
    notices.push(await readFile(path.join(dir, f), 'utf8'));
  }
}
notices.push(
  'The MIT license above applies to the Microsoft packages marked MIT. The Apache 2.0 text included with ECharts also applies to the SQLitePCLRaw components.',
);
const dest = 'dist/portable/';
await writeFile(dest + 'Notices.txt', notices.join('\n\n'));
await copyFile('installer/Getting-started.txt', dest + 'Getting-started.txt');
const files = {};
for (const name of ['NetRewind.exe', 'Notices.txt', 'Getting-started.txt'])
  files[name] = await readFile(dest + name);
await writeFile('dist/NetRewind-Windows-x64.zip', zipSync(files, { level: 1 }));
await copyFile('ui-build/NetRewind-Demo.html', 'dist/NetRewind-Demo.html');
