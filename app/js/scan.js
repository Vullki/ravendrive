// The scan: runs scan.ps1, and draws the Scan view (dial, verdict, tiles, findings).
import { runPs, hasClaude } from './host.js';
import { S, on, emit, linkUpdates, saveScan, saveSettings, summary, verdict, className, problemText, addHistory } from './store.js';
import { h, btn, label, metal, icon, ago, adminTask, toast } from './ui.js';
import { claudeBtn } from './claude.js';
import { onSweep } from './sonar.js';

let live = null;      // the scan in flight
let go = () => {};    // set by main: navigate(view, filter)
export const setNavigate = (fn) => { go = fn; };

export async function startScan() {
  if (S.scanning) return null;
  S.scanning = true;
  live = { sys: null, total: 0, drivers: [], updates: [], ghosts: null, updatesError: null, phase: 'Reading every device...' };
  emit('scan:start');
  const t0 = performance.now();
  const r = await runPs('scan.ps1', [], {
    onLine(o) {
      if (o.t === 'sys') live.sys = o;
      else if (o.t === 'count') live.total = o.n;
      else if (o.t === 'drv') { const { t, ...d } = o; live.drivers.push(d); }
      else if (o.t === 'ghosts') live.ghosts = o.n;
      else if (o.t === 'phase') live.phase = 'Asking Windows Update...';
      else if (o.t === 'upd') { const { t, ...u } = o; live.updates.push(u); }
      else if (o.t === 'updates-error') live.updatesError = o.msg;
      emit('scan:tick', o);
    },
  }).done;
  S.scanning = false;
  if (!live.drivers.length) {
    emit('scan:error', (r.err || '').trim() || 'The scan returned nothing.');
    return null;
  }
  const scan = { at: new Date().toISOString(), ms: Math.round(performance.now() - t0), sys: live.sys, drivers: live.drivers,
    updates: live.updates, ghosts: live.ghosts, updatesError: live.updatesError };
  linkUpdates(scan);
  S.scan = scan; S.settings.lastScan = scan.at;
  saveScan(); saveSettings();
  emit('scan:done', scan);
  return scan;
}

/** Installs Windows Update driver offers: restore point, backup of the old driver, then the update. */
export async function installUpdates(updates) {
  if (!updates?.length || !S.scan) return;
  const byInf = new Map();
  for (const u of updates) for (const id of u.deviceIds || []) {
    const d = S.scan.drivers.find((x) => x.id === id);
    if (d?.inf && /^oem\d+\.inf$/i.test(d.inf)) byInf.set(d.inf.toLowerCase(), { inf: d.inf, deviceId: d.id, name: d.name, ver: d.ver });
  }
  const title = updates.length === 1 ? `Updating ${updates[0].model || updates[0].title}` : `Updating ${updates.length} drivers`;
  const r = await adminTask(title, 'install', { updates: updates.map((u) => u.id), restorePoint: true, backup: [...byInf.values()] },
    { eyebrow: 'Update', done: updates.length === 1 ? `${updates[0].model || 'The driver'} is updated` : `${updates.length} drivers are updated`, fail: 'The update did not finish' });
  if (r.cancelled || r.end?.stopped) return;         // stopped before anything was changed: nothing to record
  const done = r.lines.filter((l) => l.t === 'installed');
  addHistory({
    type: 'update', ok: r.ok, title: updates.length === 1 ? updates[0].title : `${updates.length} driver updates`, msg: r.msg,
    items: done.map((i) => ({ title: i.title, ok: i.code === 2 || i.code === 3, reboot: i.reboot })),
    backups: r.lines.filter((l) => l.t === 'backup' && l.ok).map((b) => ({ deviceId: b.deviceId, name: b.name, oldVer: b.ver, dir: b.dir })),
    restore: r.lines.find((l) => l.t === 'restore') || null,
    reboot: !!r.end?.reboot,
  });
  if (r.end?.reboot) toast('Windows needs a restart to finish this update.', 8000);
  startScan();
}

/* ── View ────────────────────────────────────────────────────────── */
const R = 150, CIRC = 2 * Math.PI * R;

function dial() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 360 360'); svg.setAttribute('aria-hidden', 'true');
  let ticks = '';
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2, major = i % 10 === 0;
    const r1 = major ? 161 : 167, r2 = 176;
    ticks += `<line class="${major ? 'major' : ''}" x1="${(180 + Math.sin(a) * r1).toFixed(2)}" y1="${(180 - Math.cos(a) * r1).toFixed(2)}" x2="${(180 + Math.sin(a) * r2).toFixed(2)}" y2="${(180 - Math.cos(a) * r2).toFixed(2)}"/>`;
  }
  svg.innerHTML =
    '<defs><linearGradient id="silverStroke" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F2F2F2"/><stop offset=".5" stop-color="#9a9a9a"/><stop offset="1" stop-color="#DCDCDC"/></linearGradient></defs>' +
    `<g class="dial__ticks">${ticks}</g><circle class="dial__track" cx="180" cy="180" r="${R}"/>` +
    `<circle class="dial__arc" cx="180" cy="180" r="${R}" stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="${CIRC.toFixed(1)}"/>`;
  const num = h('div.dial__num.metal', { text: '0' });
  const lab = h('div.label.dial__label', { text: 'Ready' });
  const phase = h('div.dial__phase');
  const sweep = h('div.dial__sweep');
  const el = h('div.dial', null, svg, sweep, h('div.dial__core', null, h('div', null, num, lab, phase)));
  onSweep((deg) => { if (el.classList.contains('is-scanning')) sweep.style.transform = `rotate(${deg.toFixed(1)}deg)`; });
  return {
    el,
    set(n, total, text, phaseText) {
      num.textContent = String(n);
      lab.textContent = text;
      phase.textContent = phaseText || '';
      const frac = total ? Math.min(1, n / total) : 0;
      svg.querySelector('.dial__arc').setAttribute('stroke-dashoffset', (CIRC * (1 - frac)).toFixed(1));
    },
    scanning(v) { el.classList.toggle('is-scanning', v); },
  };
}

export function mountScan(view) {
  const d = dial();
  const side = h('div.on-live');
  const below = h('div');
  view.replaceChildren(h('div.scan', null, d.el, side), below);

  let queue = [], shown = 0, draining = false, tickerEl = null, pendingDone = false;

  // Paced by a timer, not by animation frames: a hidden or minimised window must still finish.
  function drain() {
    if (!queue.length) { draining = false; if (pendingDone) { pendingDone = false; result(); } return; }
    const n = document.hidden ? queue.length : Math.max(1, Math.ceil(queue.length / 28));
    for (let i = 0; i < n && queue.length; i++) {
      const x = queue.shift(); shown++;
      emit('scan:shown', x);
      if (tickerEl && (i === n - 1)) {
        tickerEl.append(h('div.ticker__row', null, h('span.label.label--dim.ticker__cls.ellipsis', { text: className(x.cls) }), h('span.ticker__name.ellipsis', { text: x.name })));
        while (tickerEl.children.length > 7) tickerEl.firstChild.remove();
      }
    }
    d.set(shown, live?.total || shown, 'Drivers read', live?.phase);
    setTimeout(drain, 16);
  }

  function scanningUI() {
    queue = []; shown = 0; pendingDone = false;
    d.scanning(true); d.set(0, 0, 'Scanning', 'Reading every device...');
    tickerEl = h('div.ticker', { 'aria-hidden': 'true' });
    side.replaceChildren(label('Scanning'), metal('h1', 'Reading this machine.', 'verdict'),
      h('p.verdict-sub', { text: 'Every installed driver, every device Windows knows, then what Windows Update has for them. Nothing is changed by a scan.' }), tickerEl);
    below.replaceChildren();
  }

  function idle() {
    d.scanning(false); d.set(0, 0, 'Ready', '');
    side.replaceChildren(label('RavenDrive'), metal('h1', 'Know every driver on this machine.', 'verdict'),
      h('p.verdict-sub', { text: 'One scan reads every installed driver, checks Windows Update for newer ones, and counts what is broken or left over. Nothing is changed until you say so.' }),
      h('div.row', null, btn('Scan now', { kind: 'metal', ic: 'scan', onClick: startScan })));
    below.replaceChildren();
  }

  function result() {
    const scan = S.scan;
    if (!scan) return idle();
    const sum = summary(scan);
    d.scanning(false);
    d.set(sum.total, sum.total, 'Drivers read', `${(scan.ms / 1000).toFixed(1)} s · ${ago(scan.at)}`);
    const actions = [btn(sum.updates ? `Update ${sum.updates === 1 ? 'it' : 'all ' + sum.updates}` : 'Scan again', sum.updates
      ? { kind: 'metal', ic: 'down', onClick: () => installUpdates(scan.updates) }
      : { kind: 'metal', ic: 'scan', onClick: startScan })];
    if (sum.updates) actions.push(btn('Scan again', { ic: 'refresh', onClick: startScan }));
    actions.push(claudeBtn({ kind: 'general', title: scan.sys?.board || 'This PC', question: 'Read the last scan and tell me what stands out.' }, 'Ask Claude Code'));
    side.replaceChildren(label(`Last scan · ${ago(scan.at)}`), metal('h1', verdict(sum), 'verdict'),
      h('p.verdict-sub', { text: scan.updatesError
        ? `Windows Update did not answer this time (${scan.updatesError}), so updates are unknown. The rest of the scan is complete.`
        : `"Current" means Windows Update has nothing newer for that device. A maker can still be ahead of it: ${hasClaude() ? 'ask Claude Code on any driver to check the maker\'s own site' : 'the maker\'s own site has the last word'}.` }),
      h('div.row', { style: { flexWrap: 'wrap' } }, actions));

    const tile = (n, name, hint, target, filter, i) => h('button.tile', { type: 'button', 'data-in': '', vars: { '--d': i }, on: { click: () => go(target, filter) } },
      h('span.tile__num.metal', { text: String(n) }), label(name), h('span.tile__hint', { text: hint }));
    const tiles = h('div.tiles', null,
      tile(sum.total, 'Drivers', 'installed and read', 'drivers', 'all', 0),
      tile(sum.updates, 'Updates', sum.updates ? 'waiting in Windows Update' : 'nothing newer offered', 'drivers', 'updates', 1),
      tile(sum.problems, 'Problems', sum.problems ? 'devices Windows flags' : 'no device is flagged', 'drivers', 'attention', 2),
      tile(sum.ghosts, 'Ghosts', 'remembered, not connected', 'ghosts', null, 3));

    const findings = [];
    const add = (ic, title, text, ...acts) => findings.push(h('div.finding', { 'data-in': '', vars: { '--d': findings.length + 4 } },
      h('div.finding__icon', null, icon(ic)), h('div.grow', null, h('div.finding__title', { text: title }), h('div.finding__text', { text })), acts));
    for (const u of scan.updates) {
      add('down', u.model || u.title, `${u.title} · ${u.date || ''} · ${u.mb} MB${u.reboot === 1 ? ' · needs a restart' : ''}`,
        claudeBtn({ focus: u, kind: 'update', title: u.title, question: 'Is this update safe to install, and what does it change?' }),
        btn('Update', { kind: 'metal', small: true, onClick: () => installUpdates([u]) }));
    }
    for (const p of sum.problemList) {
      add('alert', p.name, `${problemText(p.err)} (code ${p.err})`,
        claudeBtn({ focus: p, kind: 'driver', title: p.name, mode: 'inspect', question: `Windows flags this device: ${problemText(p.err)} (code ${p.err}). Find out why.` }, 'Inspect'));
    }
    if (sum.ghosts) add('ghost', `${sum.ghosts} devices Windows remembers that are not connected`, 'Old headsets, phones, USB sticks. Harmless, and safe to clear out.', btn('Review', { small: true, onClick: () => go('ghosts') }));
    for (const o of sum.off) add('power', `${o.name} is switched off`, 'Switched off on purpose is not a problem. It is listed so nothing is hidden.');
    if (sum.placeholders) add('check', `${sum.placeholders} Intel chipset drivers carry a 1968 date`, 'Intel stamps them that way on purpose so they never outrank a real driver. They are not old, and RavenDrive does not flag them.');
    below.replaceChildren(tiles, h('div.findings', null, findings));
  }

  on('scan:start', scanningUI);
  on('scan:tick', (o) => {
    if (o.t === 'drv') { queue.push(o); if (!draining) { draining = true; setTimeout(drain, 16); } }
    else if (o.t === 'phase' || o.t === 'ghosts') d.set(shown, live?.total || shown, 'Drivers read', o.t === 'phase' ? 'Asking Windows Update...' : 'Counting leftovers...');
  });
  on('scan:done', () => { if (draining || queue.length) pendingDone = true; else result(); });
  on('scan:error', (msg) => {
    d.scanning(false);
    side.replaceChildren(label('Scan'), metal('h1', 'The scan did not finish.', 'verdict'), h('p.verdict-sub.selectable', { text: msg }),
      h('div.row', null, btn('Try again', { kind: 'metal', ic: 'scan', onClick: startScan })));
  });

  if (S.scanning) scanningUI(); else if (S.scan) result(); else idle();
}
