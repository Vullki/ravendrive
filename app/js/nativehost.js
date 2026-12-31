// RavenDrive's own window (shell/): the same shape as the Claude desktop app's API, backed by the
// Python bridge in shell/bridge.py. Loaded only when the address says "?host=native".
// Everything that differs between the two hosts lives here, so the views stay the same.

const whenReady = () => new Promise((resolve, reject) => {
  if (window.pywebview?.api?.fs) return resolve(window.pywebview.api);
  const t = setTimeout(() => reject(new Error('The window did not answer.')), 10000);
  window.addEventListener('pywebviewready', () => { clearTimeout(t); resolve(window.pywebview.api); }, { once: true });
});

export async function createNativeHost() {
  const api = await whenReady();
  const call = async (name, ...args) => {
    const r = await api[name](...args);
    if (r && r.error) throw new Error(r.error);
    return r ? r.data : undefined;
  };

  /* ── Processes: output arrives in batches from the bridge, in order ── */
  const procs = new Map();
  let seq = 0;
  let trayMenu = [];                                 // the tray's menu lines; the bridge sends back which one was chosen
  window.__rdNative = {
    emit(batch) {
      for (const [id, kind, payload] of batch) {
        if (id === 0) { if (kind === 'tray') { try { trayMenu[payload]?.click?.(); } catch (e) { console.error(e); } } }
        else procs.get(id)?.(kind, payload);
      }
    },
  };

  function spawn(command, args = [], options = {}) {
    const id = ++seq;
    const on = { out: [], err: [], exit: [], close: [], error: [] };
    const fire = (kind, ...a) => on[kind].forEach((f) => { try { f(...a); } catch (e) { console.error(e); } });
    procs.set(id, (kind, payload) => {
      if (kind === 'out' || kind === 'err') fire(kind, payload);
      else if (kind === 'exit') fire('exit', payload, null);
      else if (kind === 'close') { procs.delete(id); fire('close', payload, null); }
    });
    const pid = call('spawn', id, command, args, options.cwd || null)
      .catch((e) => { procs.delete(id); fire('error', e); return null; });
    return {
      pid,
      stdout: { on: (_e, f) => on.out.push(f) },
      stderr: { on: (_e, f) => on.err.push(f) },
      stdin: {
        write: async (data) => { await pid; return call('stdin', id, data, false); },
        end: async () => { await pid; return call('stdin', id, '', true); },
      },
      on: (e, f) => on[e]?.push(f),
      kill: async () => { await pid; return call('kill', id); },
    };
  }

  /* ── Files ── */
  const fs = {
    readFile: (path, encoding) => call('fs', 'readFile', path, null, encoding || 'utf8'),
    writeFile: (path, data, encoding) => call('fs', 'writeFile', path, data, encoding || 'utf8'),
    appendFile: (path, data, encoding) => call('fs', 'appendFile', path, data, encoding || 'utf8'),
    exists: (path) => call('fs', 'exists', path),
    mkdir: (path) => call('fs', 'mkdir', path),
    rm: (path, opts) => call('fs', 'rm', path, null, null, !!opts?.recursive),
    readdir: (path) => call('fs', 'readdir', path),
  };

  /* ── The window: it is frameless from the start, and it is ours to move ── */
  const options = { frame: false, dragHeight: 0 };
  const win = {
    setOptions: async (want) => { Object.assign(options, want, { frame: false }); return { applied: 'now', reloading: false, options }; },
    getOptions: async () => ({ applied: options }),
    getBounds: () => call('win', 'bounds'),
    setBounds: (b) => call('win', 'setBounds', b),
    show: () => call('win', 'show'),
    hide: () => call('win', 'minimize'),            // the minimize button; Close goes through window.close below
  };
  wireChrome(api);
  // The bridge sizes the window in real pixels; only the page knows how many of them one page pixel takes.
  let dpr = 0;
  const reportScale = () => { if (devicePixelRatio !== dpr) { dpr = devicePixelRatio; call('win', 'scale', dpr).catch(() => {}); } };
  reportScale();
  window.addEventListener('resize', reportScale);

  const home = await call('home');
  const granted = { 'full-access': 'granted', overlay: 'granted', notifications: 'granted', 'menu-bar': 'granted', shortcuts: 'unavailable' };
  return {
    native: true,
    install: { state: async () => 'installed' },
    permissions: { state: async (name) => (name ? granted[name] || 'unavailable' : { ...granted }), request: async () => ({ ...granted }), manage: async () => {} },
    window: win,
    screen: { getAllDisplays: () => call('win', 'displays') },
    app: { dock: { setIcon: (png) => call('win', 'icon', png).then((written) => ({ written })), setBadge: async () => false } },
    fs,
    childProcess: { spawn },
    os: { homedir: async () => home, platform: async () => 'win32' },
    shell: { openPath: (p) => call('open_path', p), showItemInFolder: (p) => call('show_item', p), openExternal: (url) => call('open_external', url) },
    notification: { show: (o) => call('notify', o?.title || 'RavenDrive', o?.body || '') },
    // The tray is an extra way in while the app is open. The shell adds "Quit RavenDrive" under these lines.
    tray: {
      set: async (o) => { trayMenu = o?.menu || []; return call('tray_set', o?.icon || null, o?.toolTip || '', trayMenu.map((m) => String(m.label))); },
      remove: async () => { trayMenu = []; return call('tray_remove'); },
    },
  };
}

/** The title strip drags the window, its edges resize it, and Close really closes. */
function wireChrome(api) {
  const bar = document.getElementById('titlebar');
  bar?.addEventListener('mousedown', (e) => { if (e.button === 0 && !e.target.closest('button')) api.begin_move(); });
  bar?.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) document.getElementById('winMax')?.click(); });

  const css = document.createElement('style');
  css.textContent = `
    .rd-grip { position: fixed; z-index: 90; }
    .rd-grip--n, .rd-grip--s { left: 12px; right: 12px; height: 5px; cursor: ns-resize; }
    .rd-grip--e, .rd-grip--w { top: 12px; bottom: 12px; width: 5px; cursor: ew-resize; }
    .rd-grip--n { top: 0; } .rd-grip--s { bottom: 0; } .rd-grip--e { right: 0; } .rd-grip--w { left: 0; }
    .rd-grip--ne, .rd-grip--nw, .rd-grip--se, .rd-grip--sw { width: 12px; height: 12px; }
    .rd-grip--ne { top: 0; right: 0; cursor: nesw-resize; } .rd-grip--sw { bottom: 0; left: 0; cursor: nesw-resize; }
    .rd-grip--nw { top: 0; left: 0; cursor: nwse-resize; } .rd-grip--se { bottom: 0; right: 0; cursor: nwse-resize; }`;
  document.head.append(css);
  for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
    const grip = document.createElement('div');
    grip.className = `rd-grip rd-grip--${edge}`;
    grip.addEventListener('mousedown', (e) => { if (e.button === 0) { e.preventDefault(); api.begin_resize(edge); } });
    document.body.append(grip);
  }
  window.close = () => { api.win('close'); };
}
