// Dev only: the same shape as the desktop app's API, backed by dev/server.mjs on 127.0.0.1.
// The published page never loads this (main.js imports it only on a local address).
const post = async (path, body) => {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-rd-dev': '1' }, body: JSON.stringify(body || {}) });
  return r;
};
const call = async (path, body) => {
  const j = await (await post(path, body)).json();
  if (j.error) throw new Error(j.error);
  return j.data;
};

function spawn(command, args = [], options = {}) {
  const on = { out: [], err: [], exit: [], close: [], error: [] };
  let pidResolve; const pid = new Promise((r) => (pidResolve = r));
  (async () => {
    try {
      const res = await post('/__rd/spawn', { command, args, cwd: options.cwd });
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const o = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
          if ('pid' in o) pidResolve(o.pid);
          if (o.out) on.out.forEach((f) => f(o.out));
          if (o.err) on.err.forEach((f) => f(o.err));
          if (o.error) on.error.forEach((f) => f(new Error(o.error)));
          if ('exit' in o) { on.exit.forEach((f) => f(o.exit, null)); on.close.forEach((f) => f(o.exit, null)); }
        }
      }
    } catch (e) { pidResolve(null); on.error.forEach((f) => f(e)); }
  })();
  return {
    pid,
    stdout: { on: (_e, f) => on.out.push(f) },
    stderr: { on: (_e, f) => on.err.push(f) },
    stdin: { write: async (data) => call('/__rd/stdin', { pid: await pid, data }), end: async () => call('/__rd/stdin', { pid: await pid, end: true }) },
    on: (e, f) => on[e]?.push(f),
    kill: async () => { const p = await pid; if (p) await call('/__rd/kill', { pid: p }); },
  };
}

export async function createDevHost() {
  const home = await call('/__rd/home');
  const f = (op) => (path, a, b) => call('/__rd/fs', { op, path, data: typeof a === 'string' && op !== 'readFile' ? a : undefined, encoding: op === 'readFile' ? a : b, recursive: a?.recursive });
  return {
    dev: true,
    install: { state: async () => 'installed' },
    permissions: { state: async (n) => (n ? 'granted' : { 'full-access': 'granted', notifications: 'granted', 'menu-bar': 'granted' }), request: async () => ({ 'full-access': 'granted' }), manage: async () => {} },
    window: { setOptions: async () => ({ applied: 'now', reloading: false, options: {} }), show: async () => {}, hide: async () => {} },
    app: { dock: { setIcon: async () => ({ written: false }), setBadge: async () => false } },
    fs: { readFile: f('readFile'), writeFile: f('writeFile'), appendFile: f('appendFile'), exists: f('exists'), mkdir: f('mkdir'), rm: f('rm'), readdir: f('readdir') },
    childProcess: { spawn },
    os: { homedir: async () => home, platform: async () => 'win32' },
    shell: { openPath: async () => {}, showItemInFolder: async () => {} },
    notification: { show: async (o) => console.info('[notification]', o.body) },
    tray: { set: async () => true, remove: async () => {} },
  };
}
