import { build } from 'esbuild';
import { Resvg } from '@resvg/resvg-js';
import { readFile, mkdir, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
await mkdir('ui-build', { recursive: true });
const logo = await readFile('logo.svg');
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pictures = sizes.map((width) =>
  new Resvg(logo, { fitTo: { mode: 'width', value: width } }).render().asPng(),
);
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let offset = head.length;
pictures.forEach((pic, i) => {
  const at = 6 + i * 16;
  head[at] = head[at + 1] = sizes[i] % 256;
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(pic.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += pic.length;
});
await writeFile('ui-build/NetRewind.ico', Buffer.concat([head, ...pictures]));
const { outputFiles } = await build({
  entryPoints: ['ui/main.tsx'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  write: false,
  outdir: 'ui-build',
  target: 'chrome120',
  minify: true,
  charset: 'utf8',
  legalComments: 'inline',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff2': 'dataurl', '.svg': 'dataurl' },
});
const get = (suffix) => outputFiles.find((f) => f.path.endsWith(suffix)).text.replace(/\r\n?/g, '\n');
const css = get('.css');
const js = get('.js').replace(/<\/script/gi, '<\\/script');
const hash = createHash('sha256').update(js).digest('base64');
const licenses = [];
for (const name of [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'echarts',
  'zrender',
  'tslib',
  '@fontsource-variable/inter',
  '@fontsource/ibm-plex-mono',
]) {
  const dir = 'node_modules/' + name + '/';
  for (const file of (await readdir(dir)).filter((f) =>
    /^(license|notice|copyrightnotice)(\.txt|\.md)?$/i.test(f),
  ))
    licenses.push(name + '\n' + (await readFile(dir + file, 'utf8')));
}
await writeFile('ui-build/UI-NOTICES.txt', licenses.join('\n\n'));
const content = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src data:; form-action 'none'; base-uri 'none'; connect-src 'none'">
<meta name="color-scheme" content="dark"><link rel="icon" href="data:image/png;base64,${pictures[3].toString('base64')}"><title>NetRewind</title>
<style>${css}</style></head><body><div id="root">Opening NetRewind…</div><script>${js}</script></body></html>`;
if (Buffer.byteLength(content) > 1950000) throw Error('Dashboard exceeds WebView2 string limit.');
await writeFile('ui-build/index.html', content);
await writeFile(
  'ui-build/NetRewind-Demo.html',
  content + '\n<!--\n' + licenses.join('\n').replaceAll('--', '- -') + '\n-->\n',
);
console.log('Bundled dashboard', Buffer.byteLength(content), 'bytes');
