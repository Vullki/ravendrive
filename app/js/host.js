// The one place that talks to the machine: files, PowerShell scripts, the admin worker, Claude Code.
import { PS, PS_VERSION } from './ps.js';

export const host = { mode: 'none', d: null, home: '', base: '', bin: '', claude: null };
export const P = (...parts) => parts.join('\\');

/** Finds what this page is running in: RavenDrive's own window, the Claude desktop app, the dev bridge, or a plain web view. */
export async function connect() {
  if (/[?&]host=native(&|$)/.test(location.search)) {      // shell/ opens the page with this
    try {
      const m = await import('./nativehost.js');
      host.d = await m.createNativeHost();
      host.mode = 'desktop';
    } catch (e) { console.error(e); host.d = null; host.mode = 'none'; }
    return host.mode;
  }
  if (location.hostname === '127.0.0.1' || location.hostname === 'localhost') {
    const m = await import('./devhost.js');
    host.d = await m.createDevHost();
    host.mode = 'dev';
    return host.mode;
  }
  let d = null;
  try { d = await window.claude?.use?.('desktop'); } catch { d = null; }
  host.d = d;
  host.mode = d?.fs ? 'desktop' : d?.install ? 'web' : 'none';
  return host.mode;
}

/** Folders and scripts under ~/.ravendrive. Called once full access is granted. */
export async function prepare() {
  const { fs, os } = host.d;
  host.home = await os.homedir();
  host.base = P(host.home, '.ravendrive');
  host.bin = P(host.base, 'bin');
  for (const dir of ['', 'bin', 'run', 'data', 'workspace', 'backups']) {
    await fs.mkdir(dir ? P(host.base, dir) : host.base, { recursive: true }).catch(() => {});
  }
  const mark = P(host.bin, '.version');
  const have = await fs.readFile(mark, 'utf8').catch(() => '');
  if (have.trim() !== PS_VERSION) {
    for (const [name, text] of Object.entries(PS)) await fs.writeFile(P(host.bin, name), text.replace(/\n/g, '\r\n'), 'utf8');
    await fs.writeFile(mark, PS_VERSION, 'utf8');
  }
}

/** Starts a process and hands its stdout over line by line. JSON lines go to onLine, the rest to onRaw. */
export function run(command, args = [], { onLine, onRaw, cwd } = {}) {
  let child;
  const lines = [];
  let buf = '', err = '';
  const feed = (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      if (line.trimStart()[0] === '{') {
        try { const o = JSON.parse(line); lines.push(o); onLine?.(o); continue; } catch { /* not JSON after all */ }
      }
      onRaw?.(line);
    }
  };
  const done = new Promise((resolve) => {
    let settled = false, exitTimer = null;
    const finish = (code) => {
      if (settled) return;
      settled = true; clearTimeout(exitTimer);
      if (buf.trim()) feed('\n');
      resolve({ code, lines, err });
    };
    try {
      child = host.d.childProcess.spawn(command, args, cwd ? { cwd } : {});
      child.stdout.on('data', feed);
      child.stderr.on('data', (c) => { err += c; });
      child.on('close', (code) => finish(code));
      // 'exit' can arrive before the last output; give the pipe a moment.
      child.on('exit', (code) => { exitTimer = setTimeout(() => finish(code), 400); });
      child.on('error', (e) => { err += e?.message || String(e); finish(-1); });
    } catch (e) {
      err += e?.message || String(e); finish(-1);
    }
  });
  return {
    done,
    kill: () => Promise.resolve(child?.kill?.()).catch(() => {}),
    write: (text) => Promise.resolve(child?.stdin?.write(text)).catch(() => {}),
    end: () => Promise.resolve(child?.stdin?.end()).catch(() => {}),
  };
}

export const runPs = (script, args = [], opts = {}) =>
  run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', P(host.bin, script), ...args], opts);

/** Runs a read-only script that prints one JSON object. */
export async function psJson(script, args = []) {
  const { lines, err, code } = await runPs(script, args).done;
  if (!lines.length) throw new Error(err.trim() || `The ${script} step returned nothing (exit ${code}).`);
  return lines[lines.length - 1];
}

/**
 * Runs one admin job. Windows shows its permission prompt; the worker's progress arrives through onLine.
 * When the worker has a yes or no question for the person, onAsk(question) is called and its answer
 * (true or false, or a promise of one) is written back to the worker. Without onAsk the answer is no.
 * Resolves { ok, cancelled, msg, end, lines }.
 */
export async function runAdmin(action, payload = {}, onLine, onAsk) {
  const { fs } = host.d;
  const id = 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const jobPath = P(host.base, 'run', `${id}.json`);
  const logPath = P(host.base, 'run', `${id}.log`);
  const answerPath = P(host.base, 'run', `${id}.answer`);
  await fs.writeFile(jobPath, JSON.stringify({ action, ...payload }), 'utf8');
  const lines = [];
  let seen = 0, pumping = false, over = false;
  const answer = async (q) => {
    let yes = false;
    try { yes = (await onAsk?.(q)) === true; } catch { /* no answer is a no */ }
    if (over) return;                                  // the worker has already ended: nobody is waiting
    if (/^[a-z0-9-]{1,40}$/.test(String(q.id))) await fs.writeFile(answerPath, `${q.id}=${yes ? 'yes' : 'no'}`, 'utf8').catch(() => {});
  };
  const pump = async () => {
    if (pumping) return;
    pumping = true;
    try {
      const text = await fs.readFile(logPath, 'utf8');
      const parts = text.split('\n');
      if (!text.endsWith('\n')) parts.pop();           // a line still being written
      const all = parts.filter(Boolean);
      for (; seen < all.length; seen++) {
        try {
          const o = JSON.parse(all[seen]); lines.push(o); onLine?.(o);
          if (o.t === 'ask') answer(o);                 // not awaited: the log keeps flowing while the person decides
        } catch { /* skip */ }
      }
    } catch { /* no log yet */ }
    pumping = false;
  };
  const timer = setInterval(pump, 450);
  const r = await runPs('elevate.ps1', ['-Job', id]).done;
  clearInterval(timer);
  over = true;
  pumping = false;
  await pump();
  fs.rm(jobPath).catch(() => {});
  fs.rm(logPath).catch(() => {});
  fs.rm(answerPath).catch(() => {});
  const end = lines.find((l) => l.t === 'end');
  const cancelled = r.code === 1223;
  return {
    cancelled, end, lines,
    ok: !!end?.ok,
    msg: end?.msg || (cancelled ? 'The Windows prompt was not accepted (declined, or it timed out). Nothing was changed.' : 'The admin step did not report back.'),
  };
}

/** Claude Code is an extra: without it, its buttons and its panel are simply not there. True once findClaude() found it. */
export const hasClaude = () => !!host.claude;

export async function readJson(path, fallback = null) {
  try { return JSON.parse(await host.d.fs.readFile(path, 'utf8')); } catch { return fallback; }
}
export const writeJson = (path, value) => host.d.fs.writeFile(path, JSON.stringify(value), 'utf8');

/** Where Claude Code lives on this PC, or '' when it is not installed. Asked once, at start. */
export async function findClaude() {
  if (host.claude !== null) return host.claude;
  if (/[?&]claude=off(&|$)/.test(location.search)) return (host.claude = '');   // test switch: as if it were not installed
  let found = '';
  const r = await run('where.exe', ['claude'], { onRaw: (l) => { if (!found && /claude(\.exe)?$/i.test(l.trim())) found = l.trim(); } }).done.catch(() => null);
  if (!found || r?.code !== 0) {
    const guess = P(host.home, '.local', 'bin', 'claude.exe');
    if (await host.d.fs.exists(guess).catch(() => false)) found = guess;
  }
  host.claude = found || '';
  return host.claude;
}
