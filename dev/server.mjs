// RavenDrive dev server: serves app/ and stands in for the desktop app's file and process API,
// so the page can be tested in a browser. Local only (127.0.0.1), and only for requests from its own page.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

// node dev/server.mjs [folder] [port]   folder: app (default). Files missing from it are served from app/.
const PORT = Number(process.argv[3] || process.env.PORT || 5199);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const appDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'app');
const rootDir = join(appDir, '..', process.argv[2] || 'app');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const children = new Map();
const expand = (p) => (p.startsWith('~/') || p.startsWith('~\\') ? join(homedir(), p.slice(2)) : p);

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
const send = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

async function fsOp(b) {
  const p = expand(b.path || '');
  switch (b.op) {
    case 'readFile': return { data: await fs.readFile(p, b.encoding === 'base64' ? 'base64' : 'utf8') };
    case 'writeFile': await fs.writeFile(p, b.data, b.encoding === 'base64' ? 'base64' : 'utf8'); return {};
    case 'appendFile': await fs.appendFile(p, b.data, 'utf8'); return {};
    case 'exists': try { await fs.access(p); return { data: true }; } catch { return { data: false }; }
    case 'mkdir': await fs.mkdir(p, { recursive: true }); return {};
    case 'rm': await fs.rm(p, { recursive: !!b.recursive, force: true }); return {};
    case 'readdir': return { data: (await fs.readdir(p, { withFileTypes: true })).map((d) => ({ name: d.name, isFile: d.isFile(), isDirectory: d.isDirectory() })) };
    default: throw new Error('EINVAL: unknown fs op');
  }
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, ORIGIN);
    if (url.pathname.startsWith('/__rd/')) {
      // Only the page this server serves may use the bridge.
      const own = req.headers.origin === ORIGIN || req.headers.origin === `http://localhost:${PORT}`;
      if (req.method !== 'POST' || !own || req.headers['x-rd-dev'] !== '1') return send(res, 403, { error: 'EPERM' });
      const b = await body(req);
      if (url.pathname === '/__rd/home') return send(res, 200, { data: homedir() });
      if (url.pathname === '/__rd/fs') {
        try { return send(res, 200, await fsOp(b)); } catch (e) { return send(res, 200, { error: `${e.code || 'EIO'}: ${e.message}` }); }
      }
      if (url.pathname === '/__rd/stdin') {
        const c = children.get(b.pid);
        if (c) { if (b.end) c.stdin.end(); else c.stdin.write(b.data); }
        return send(res, 200, {});
      }
      if (url.pathname === '/__rd/kill') {
        const c = children.get(b.pid);
        if (c) spawn('taskkill', ['/pid', String(b.pid), '/T', '/F']);
        return send(res, 200, {});
      }
      if (url.pathname === '/__rd/spawn') {
        res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
        const out = (o) => res.write(JSON.stringify(o) + '\n');
        let child;
        try { child = spawn(b.command, b.args || [], { cwd: b.cwd ? expand(b.cwd) : undefined, windowsHide: true }); }
        catch (e) { out({ error: e.message }); return res.end(); }
        children.set(child.pid, child);
        out({ pid: child.pid });
        child.stdout.on('data', (d) => out({ out: d.toString('utf8') }));
        child.stderr.on('data', (d) => out({ err: d.toString('utf8') }));
        child.on('error', (e) => { out({ error: e.message }); res.end(); });
        child.on('close', (code) => { children.delete(child.pid); out({ exit: code }); res.end(); });
        return;
      }
      return send(res, 404, { error: 'ENOENT' });
    }
    let rel = normalize(decodeURIComponent(url.pathname)).replace(/^[\\/]+/, '');
    if (!rel) rel = 'index.html';
    let file = join(rootDir, rel);
    if (!file.startsWith(rootDir)) return send(res, 403, {});
    let data;
    try { data = await fs.readFile(file); }
    catch { file = join(appDir, rel); if (!file.startsWith(appDir)) return send(res, 403, {}); data = await fs.readFile(file); }
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  } catch (e) {
    res.writeHead(404); res.end('not found');
  }
}).listen(PORT, 'localhost', () => console.log(`RavenDrive dev: ${ORIGIN}`));
