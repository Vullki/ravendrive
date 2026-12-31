// Draws RavenDrive's icon set from the app's own mark (markPng in app/js/ui.js), so the packages
// carry exactly the mark the app shows. Run once after the mark changes:
//
//   shell\.venv\Scripts\python.exe shell\main.py --debug-port 9333      (the app, from source)
//   node shell/packaging/export-assets.mjs 9333
//
// Writes shell/packaging/msix/Assets/*.png (the MSIX logo set) and shell/packaging/icon/
// (ravendrive.ico for the exe and the installer, and the PNGs it is made of).
// Needs Node 22 or newer.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.argv[2] || '9333';
const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, 'msix', 'Assets'), iconDir = join(here, 'icon');

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && /host=native/.test(t.url));
if (!page) { console.error('Start RavenDrive from source with --debug-port first.'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('Could not connect.')); });
const run = (expression) => new Promise((res, rej) => {
  ws.onmessage = (m) => { const o = JSON.parse(m.data); if (o.id === 1) (o.result?.exceptionDetails ? rej(new Error(o.result.exceptionDetails.text)) : res(o.result.result.value)); };
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
});

// In the page: the mark on its black tile at any size, alone or centred on a clear canvas.
const drawn = await run(`(async () => {
  const { markPng } = await import('/js/ui.js');
  const image = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
  const on = async (w, h, glyph) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(await image(markPng(glyph, true)), Math.round((w - glyph) / 2), Math.round((h - glyph) / 2));
    return c.toDataURL('image/png');
  };
  const out = {};
  for (const scale of [100, 125, 150, 200, 400]) {
    const k = scale / 100, r = (n) => Math.round(n * k);
    out['Square44x44Logo.scale-' + scale + '.png'] = markPng(r(44), true);
    out['Square150x150Logo.scale-' + scale + '.png'] = await on(r(150), r(150), r(96));
    out['Square71x71Logo.scale-' + scale + '.png'] = await on(r(71), r(71), r(48));
    out['Wide310x150Logo.scale-' + scale + '.png'] = await on(r(310), r(150), r(96));
    out['StoreLogo.scale-' + scale + '.png'] = markPng(r(50), true);
  }
  for (const px of [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256]) {
    const png = markPng(px, true);
    for (const form of ['', '_altform-unplated', '_altform-lightunplated']) out['Square44x44Logo.targetsize-' + px + form + '.png'] = png;
  }
  const icon = {};
  for (const px of [16, 20, 24, 32, 40, 48, 64, 256, 1024]) icon[px] = markPng(px, true);
  return { assets: out, icon };
})()`);
ws.close();

const bytes = (dataUrl) => Buffer.from(dataUrl.split(',')[1], 'base64');
mkdirSync(assets, { recursive: true });
for (const f of readdirSync(assets)) rmSync(join(assets, f));
for (const [name, url] of Object.entries(drawn.assets)) writeFileSync(join(assets, name), bytes(url));

mkdirSync(join(iconDir, 'png'), { recursive: true });
for (const [px, url] of Object.entries(drawn.icon)) writeFileSync(join(iconDir, 'png', `ravendrive-${px}.png`), bytes(url));

// An .ico is a small table followed by the pictures; Windows reads PNG pictures in it directly.
const sizes = [16, 20, 24, 32, 40, 48, 64, 256];
const pics = sizes.map((px) => bytes(drawn.icon[px]));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((px, i) => {
  const o = 6 + 16 * i;
  head.writeUInt8(px === 256 ? 0 : px, o); head.writeUInt8(px === 256 ? 0 : px, o + 1);
  head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(pics[i].length, o + 8); head.writeUInt32LE(at, o + 12);
  at += pics[i].length;
});
writeFileSync(join(iconDir, 'ravendrive.ico'), Buffer.concat([head, ...pics]));
console.log(`${Object.keys(drawn.assets).length} logo files, ravendrive.ico with ${sizes.length} sizes`);
