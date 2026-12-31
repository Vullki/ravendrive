// Dev only: talks to a RavenDrive window started with --debug-port, to test it without clicking by hand.
//
//   node shell/dev/cdp.mjs <port> eval "<javascript>"     runs it in the page, prints the result as JSON
//   node shell/dev/cdp.mjs <port> shot <file.png>         saves a picture of the page
//
// Needs Node 22 or newer (its built-in WebSocket).
const [port, cmd, ...rest] = process.argv.slice(2);
const arg = rest.join(' ');

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && /host=native/.test(t.url)) || targets.find((t) => t.type === 'page');
if (!page) { console.error('No page on that port.'); process.exit(2); }

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('Could not connect to the page.')); });
let seq = 0;
const waiting = new Map();
ws.onmessage = (m) => { const o = JSON.parse(m.data); const w = waiting.get(o.id); if (w) { waiting.delete(o.id); w(o); } };
const send = (method, params = {}) => new Promise((res) => { const id = ++seq; waiting.set(id, res); ws.send(JSON.stringify({ id, method, params })); });

if (cmd === 'eval') {
  const r = await send('Runtime.evaluate', { expression: `(async () => { ${arg} })()`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) { console.error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); process.exitCode = 1; }
  else console.log(JSON.stringify(r.result?.result?.value ?? null, null, 1));
} else if (cmd === 'shot') {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(arg, Buffer.from(r.result.data, 'base64'));
  console.log(`saved ${arg}`);
} else {
  console.error('Use: eval "<js>" or shot <file.png>');
  process.exitCode = 2;
}
ws.close();
