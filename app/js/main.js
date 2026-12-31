// RavenDrive: boot, the install and permission gate, navigation, tray, and the weekly check.
import { host, connect, prepare, run, findClaude, hasClaude } from './host.js';
import { S, on, loadAll, summary, verdict, VERSION, CHANNEL, FEEDBACK_URL } from './store.js';
import { h, $, icon, mark, markPng, metal, label, btn, toast } from './ui.js';
import { startSonar } from './sonar.js';
import { mountScan, startScan, setNavigate } from './scan.js';
import { mountDrivers, setDriverFilter } from './drivers.js';
import { mountAudio, enterAudio, leaveAudio } from './audio.js';
import { mountLink, enterLink, leaveLink } from './link.js';
import { mountGhosts, enterGhosts } from './ghosts.js';
import { mountHistory } from './history.js';
import { openClaude } from './claude.js';

const VIEWS = [
  { id: 'scan', name: 'Scan', ic: 'scan', mount: mountScan },
  { id: 'drivers', name: 'Drivers', ic: 'chip', mount: mountDrivers },
  { id: 'audio', name: 'Audio Lab', ic: 'wave', mount: mountAudio, enter: enterAudio, leave: leaveAudio },
  { id: 'link', name: 'Link Check', ic: 'link', mount: mountLink, enter: enterLink, leave: leaveLink },
  { id: 'ghosts', name: 'Ghosts', ic: 'ghost', mount: mountGhosts, enter: enterGhosts },
  { id: 'history', name: 'History', ic: 'clock', mount: mountHistory },
];
const WEEK = 7 * 86400e3;
// The same options every time: a different set rebuilds the window and reloads the page.
const FRAMED = { width: 1280, height: 820, minWidth: 760, minHeight: 520, backgroundColor: '#000000' };
const FRAMELESS = { ...FRAMED, frame: false, dragHeight: 0 };
let current = null, paused = false, sonar = null, frameNextOpen = false;

/** Drops the Windows frame when the floating-window permission allows it, and shows our own instead. */
async function fitWindow() {
  const d = host.d;
  let overlay = 'unavailable';
  try { overlay = await d.permissions.state('overlay'); } catch { /* older app */ }
  const want = overlay === 'granted' ? FRAMELESS : FRAMED;
  let applied = null;
  try { const r = await d.window.setOptions(want); if (r.reloading) return; applied = r.applied; } catch (e) { console.warn('window options', e); }
  let frameless = /[?&]frameless/.test(location.search);              // dev preview of the look
  try { frameless = (await d.window.getOptions()).applied?.frame === false || frameless; } catch { /* not there */ }
  document.documentElement.classList.toggle('frameless', frameless);
  frameNextOpen = want.frame === false && !frameless && applied === 'next_open';
}

function wireFrame() {
  if (wireFrame.done) return;
  wireFrame.done = true;
  const d = host.d;
  let restore = null;
  $('#winMin').append(icon('min')); $('#winMax').append(icon('max')); $('#winClose').append(icon('x'));
  $('#winMin').addEventListener('click', () => d.window.hide().catch(() => {}));
  $('#winMax').addEventListener('click', async () => {
    try {
      if (restore) { await d.window.setBounds(restore); restore = null; return; }
      const b = await d.window.getBounds();
      const screens = await d.screen.getAllDisplays();
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const on = screens.find((s) => cx >= s.bounds.x && cx < s.bounds.x + s.bounds.width && cy >= s.bounds.y && cy < s.bounds.y + s.bounds.height) || screens[0];
      restore = b;
      await d.window.setBounds(on.workArea);
    } catch (e) { toast(`The window could not be resized: ${e.message}`); }
  });
  // Tries a real close first. If the app does not allow that, it goes to the tray, where Exit lives.
  $('#winClose').addEventListener('click', () => { try { window.close(); } catch { /* not allowed */ } setTimeout(() => d.window.hide().catch(() => {}), 250); });
}

/* ── Gate ────────────────────────────────────────────────────────── */
function gate(kind, detail) {
  const el = $('#gate');
  if (!kind) { el.hidden = true; el.replaceChildren(); return; }
  el.hidden = false;
  const box = (title, text, ...actions) => {
    const m = mark(); m.classList.add('gate__mark');
    el.replaceChildren(h('div.gate__box.on-live', null, m, label('RavenDrive'), metal('h1', title, 'gate__title'), h('p.gate__text', { text }), h('div.row', null, actions)));
  };
  if (kind === 'connecting') box('Starting up.', 'Connecting to this computer...');
  else if (kind === 'none') box('Scan Update Fix', 'RavenDrive is a desktop app: it reads the drivers on your own PC, so it only works installed. Get it from the Microsoft Store or from the releases page of this project.');
  else if (kind === 'install') {
    const install = host.d.install;
    const offer = (state) => {
      if (state === 'available') box('Scan Update Fix', 'A driver tool that reads your own PC and tells you only what it measured. Install it as a desktop app to begin.',
        btn('Install as app', { kind: 'metal', ic: 'down', onClick: () => install.request().then((r) => { if (r === 'installed') offer('installed'); }, console.error) }));
      else if (state === 'installed') box('Already installed.', 'RavenDrive is on this computer. Open it from your apps, or from here.',
        install.open && btn('Open RavenDrive', { kind: 'metal', onClick: () => install.open().catch(console.error) }));
      else box('Scan Update Fix', 'RavenDrive works only as its desktop app. Get it from the Microsoft Store or from the releases page of this project.');
    };
    install.state().then(offer, () => offer('unavailable'));
  } else if (kind === 'grant') box('One permission.', 'To read your drivers and fix them, RavenDrive runs commands on this PC. Scans change nothing; anything that changes your PC waits for your click.',
    btn('Allow and start', { kind: 'metal', ic: 'shield', onClick: async () => {
      try {
        const r = await host.d.permissions.request(['full-access', 'overlay', 'notifications', 'menu-bar']);
        if (r['full-access'] === 'granted') { await fitWindow(); start(); } else gate(r['full-access'] === 'denied' ? 'denied' : 'unavailable');
      } catch (e) { gate('error', e.message); }
    } }));
  else if (kind === 'denied') box('Access is off.', 'RavenDrive cannot read drivers without it. You can turn it back on in the app\'s permissions.',
    btn('Open permissions', { kind: 'metal', onClick: () => host.d.permissions.manage().then(boot, console.error) }));
  else if (kind === 'unavailable') box('Not ready yet.', 'Full access is not available in this window right now. If you just opened the app, give it a moment.', btn('Try again', { kind: 'metal', ic: 'refresh', onClick: boot }));
  else box('Something stopped it.', detail || 'Unknown error.', btn('Try again', { kind: 'metal', ic: 'refresh', onClick: boot }));
}

/* ── Navigation ──────────────────────────────────────────────────── */
function navigate(id, filter) {
  if (id === 'drivers' && filter) setDriverFilter(filter);
  if (current === id) return;
  VIEWS.find((v) => v.id === current)?.leave?.();
  current = id;
  for (const v of VIEWS) {
    $(`#view-${v.id}`).hidden = v.id !== id;
    $(`#nav-${v.id}`).toggleAttribute('aria-current', v.id === id);
    if (v.id === id) $(`#nav-${v.id}`).setAttribute('aria-current', 'page');
  }
  $(`#view-${id}`).scrollTop = 0;
  sonar?.setView(id);
  VIEWS.find((v) => v.id === id)?.enter?.();
}

function badges() {
  const sum = S.scan ? summary(S.scan) : null;
  const set = (id, n, quiet) => {
    const b = $(`#nav-${id} .nav__badge`);
    b.hidden = !n; b.textContent = n ? String(n) : '';
    b.classList.toggle('nav__badge--quiet', !!quiet);
  };
  set('drivers', sum ? sum.updates + sum.problems : 0);
  set('ghosts', S.ghosts ? S.ghosts.ghosts.length : sum?.ghosts, true);
  const sys = S.scan?.sys;
  $('#sysline').textContent = sys ? `${sys.board.replace(/Micro-Star International Co\., Ltd\.?/i, 'MSI')} · ${sys.gpu?.[0] || ''}` : '';
}

function setPaused(v) {
  paused = v;
  document.documentElement.classList.toggle('paused', v);
  sonar?.refresh();
  const b = $('#motionBtn');
  b.replaceChildren(icon(v ? 'play' : 'pause'));
  b.setAttribute('aria-label', v ? 'Resume motion' : 'Pause motion');
  b.title = v ? 'Resume motion' : 'Pause motion';
}

/** Opens the studio's feedback page in the person's own browser. */
async function openFeedback() {
  try {
    if (host.d.native) await host.d.shell.openExternal(FEEDBACK_URL);     // RavenDrive's own window asks Windows directly
    else {
      const r = await run('rundll32.exe', ['url.dll,FileProtocolHandler', FEEDBACK_URL]).done;
      if (r && r.code) throw new Error(`exit ${r.code}`);
    }
  } catch (e) {
    toast(`Could not open the browser. The page is vullki.com/feedback`);
  }
}

function buildApp() {
  const app = $('#app');
  const nav = h('nav.nav', { 'aria-label': 'Sections' }, VIEWS.map((v) =>
    h('button.nav__item', { type: 'button', id: `nav-${v.id}`, title: v.name, on: { click: () => navigate(v.id) } }, icon(v.ic), h('span.nav__label', { text: v.name }), h('span.nav__badge', { hidden: true }))));
  const rail = h('aside.rail', null,
    h('div.brand', null, mark(), h('div', null, h('span.brand__name', { text: 'RAVENDRIVE' }), h('span.brand__sub', { text: 'drivers, measured' }))),
    nav,
    h('div.rail__foot', null,
      hasClaude() && h('button.btn-metal.btn-metal--wide', { type: 'button', title: 'Claude Code', on: { click: () => openClaude({ kind: 'general', title: S.scan?.sys?.board || 'This PC' }) } }, icon('spark'), h('span', { text: 'Claude Code' })),
      h('div.sysline', { id: 'sysline' }),
      h('div.rail__row', null, h('span.rail__lbl', { text: 'Motion' }), h('button.btn.btn--icon', { type: 'button', id: 'motionBtn' })),
      h('div.rail__row.rail__row--last', null,
        h('button.rail__link', { type: 'button', id: 'feedbackBtn', title: 'Report a bug or suggest an idea (opens vullki.com in your browser)', on: { click: openFeedback } }, icon('chat'), h('span', { text: 'Send feedback' })),
        h('span.rail__ver', { title: CHANNEL === 'beta' ? `RavenDrive ${VERSION} beta: a public test version. If something breaks or looks wrong, Send feedback tells us.` : `RavenDrive ${VERSION}` },
          VERSION, CHANNEL && h('span.rail__chan', { text: CHANNEL })))));
  const main = h('main.main', null, VIEWS.map((v) => h('section.view', { id: `view-${v.id}`, hidden: true, 'aria-label': v.name })));
  app.replaceChildren(rail, main);
  for (const v of VIEWS) v.mount($(`#view-${v.id}`));
  $('#motionBtn').addEventListener('click', () => setPaused(!paused));
  setPaused(matchMedia('(prefers-reduced-motion: reduce)').matches);
  setNavigate(navigate);
  on('scan:done', badges); on('ghosts:changed', () => { S.ghosts = null; badges(); });
  badges();
  app.hidden = false;
}

/* ── Tray, notifications, the weekly check ───────────────────────── */
async function tray() {
  const d = host.d;
  try {
    if ((await d.permissions.state('menu-bar')) !== 'granted') return;
    await d.tray.set({
      icon: markPng(64, false), iconIsTemplate: false, toolTip: S.scan ? verdict(summary(S.scan)) : 'No scan yet',
      menu: [
        { label: 'Scan now', click: () => { d.window.show().catch(() => {}); navigate('scan'); startScan(); } },
        { label: 'Open RavenDrive', click: () => d.window.show().catch(() => {}) },
      ],
    });
  } catch { /* no tray on this system */ }
}
const due = () => !S.settings.lastScan || Date.now() - new Date(S.settings.lastScan).getTime() > WEEK;

async function start() {
  gate('connecting');
  try { await prepare(); await loadAll(); } catch (e) { return gate('error', `RavenDrive could not set up its folder: ${e.message}`); }
  await findClaude().catch(() => '');                        // before the views are built: they leave its buttons out when it is missing
  gate(null);
  buildApp();
  const saved = await new Promise((res) => {
    const hot = window.claude?.hot;
    if (!hot?.ready) return res(hot?.data ?? {});
    setTimeout(() => res({}), 1200);
    try { hot.ready((d) => res(d || {})); } catch { res({}); }
  });
  window.claude?.hot?.snapshot?.(() => ({ view: current }));
  navigate(VIEWS.some((v) => v.id === saved.view) ? saved.view : 'scan');
  sonar?.refresh();                                          // the last scan is loaded now: chart its devices
  tray();
  on('scan:done', (scan) => {
    tray();
    if (document.hidden || !document.hasFocus()) {
      const sum = summary(scan);
      if (sum.updates || sum.problems) host.d.notification.show({ body: `RavenDrive: ${verdict(sum)}` }).catch(() => {});
    }
  });
  on('scan:error', (msg) => toast(`Scan failed: ${String(msg).slice(0, 160)}`));
  if (frameNextOpen) toast('Close RavenDrive and open it again: it comes back without the Windows frame.', 12000);
  if (due()) startScan();                                   // a scan only reads
  setInterval(() => { if (due() && !S.scanning) startScan(); }, 3600e3);
}

async function boot() {
  gate('connecting');
  const mode = await connect();
  if (mode === 'none') return gate('none');
  if (mode === 'web') return gate('install');
  const d = host.d;
  d.app.dock.setIcon(markPng(256)).catch(() => {});
  wireFrame();
  await fitWindow();
  let state = 'prompt';
  try { state = await d.permissions.state('full-access'); } catch { state = 'unavailable'; }
  if (state === 'granted') return start();
  gate(state === 'denied' ? 'denied' : state === 'unavailable' ? 'unavailable' : 'grant');
}

// A file dropped on the window must never replace the app with that file. The Claude Code panel takes drops itself.
for (const type of ['dragover', 'drop']) addEventListener(type, (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); if (type === 'dragover') e.dataTransfer.dropEffect = 'none'; } });
document.documentElement.classList.add('js-motion');
sonar = startSonar($('#sonar'), { isPaused: () => paused });
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.sonar = sonar;   // dev only: lets a test place the sweep
boot();
