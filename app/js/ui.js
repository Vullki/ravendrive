// Small DOM helpers. Everything that comes from the machine is set as text, never as markup.
import { runAdmin } from './host.js';

export const $ = (sel, root = document) => root.querySelector(sel);

/** h('div.panel', {on:{click}}, child, 'text') */
export function h(tag, attrs, ...kids) {
  const [name, ...cls] = tag.split('.');
  const e = document.createElement(name || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className += (e.className ? ' ' : '') + v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'text') e.textContent = v;
    else if (k === 'style') Object.assign(e.style, v);
    else if (k === 'vars') for (const [n, val] of Object.entries(v)) e.style.setProperty(n, val);
    else if (k.startsWith('aria-') || k.startsWith('data-') || k === 'role' || k === 'for') e.setAttribute(k, v === true ? '' : v);
    else { try { e[k] = v; } catch { e.setAttribute(k, v); } }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return e;
}

const PATHS = {
  scan: 'M12 3a9 9 0 1 0 9 9M12 7.5a4.5 4.5 0 1 0 4.5 4.5M12 12l6.5-6.5',
  clip: 'M20.5 11.2l-8.4 8.4a5.4 5.4 0 0 1-7.7-7.7l8.5-8.5a3.6 3.6 0 0 1 5.1 5.1l-8.5 8.5a1.8 1.8 0 0 1-2.5-2.5l7.7-7.7',
  chip: 'M8 8h8v8H8zM4 10h4M4 14h4M16 10h4M16 14h4M10 4v4M14 4v4M10 16v4M14 16v4',
  wave: 'M3 12h2.5l2-6 3 12 3-9 2 5 1.5-2H21',
  link: 'M12 21v-8.5M8.6 9a5 5 0 0 1 6.8 0M5.6 6a9.2 9.2 0 0 1 12.8 0M12 12.3v.01',
  ghost: 'M6 20V10a6 6 0 0 1 12 0v10l-3-2-3 2-3-2zM10 10.5v.01M14 10.5v.01',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  spark: 'M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9zM18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
  refresh: 'M20 11a8 8 0 0 0-14.6-4.4L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.4L20 16M20 20v-4h-4',
  down: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  shield: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.500-7-10V6z',
  x: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 9v4.500M12 16.5v.01M10.3 4.300L3 17a2 2 0 0 0 1.700 3h14.600a2 2 0 0 0 1.700-3L13.700 4.300a2 2 0 0 0-3.400 0z',
  power: 'M12 3v9M6.3 6.300a8 8 0 1 0 11.400 0',
  chev: 'M9 6l6 6-6 6',
  term: 'M4 5h16v14H4zM7.5 9.500l3 2.500-3 2.500M12.5 15h4',
  play: 'M8 5l11 7-11 7z',
  stop: 'M7 7h10v10H7z',
  pause: 'M8 5v14M16 5v14',
  usb: 'M12 4v13M12 4l-2.500 3h5zM8 10v3l4 2M16 9v3l-4 2M12 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  wifi: 'M3 9a14 14 0 0 1 18 0M6 12.500a9.500 9.500 0 0 1 12 0M9 16a5 5 0 0 1 6 0M12 19.500v.01',
  bt: 'M7 7l10 10-5 4V3l5 4L7 17',
  mouse: 'M12 3a5 5 0 0 1 5 5v8a5 5 0 0 1-10 0V8a5 5 0 0 1 5-5zM12 7v3',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  undo: 'M8 5L3 10l5 5M3 10h11a6 6 0 0 1 0 12h-3',
  headset: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  speaker: 'M4 10v4h3l5 4V6L7 10zM16 9a4 4 0 0 1 0 6M18.5 6.500a8 8 0 0 1 0 11',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  pc: 'M4 5h16v11H4zM9 20h6M12 16v4',
  chat: 'M5 5h14v10h-8l-4 4v-4H5z',
  min: 'M6 12h12',
  max: 'M6.5 6.500h11v11h-11z',
  dot: 'M12 12v.01',
};

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', PATHS[name] || PATHS.dot);
  svg.append(p);
  return svg;
}

/** The RavenDrive mark: a machined ring, a sweep, a centre point. */
export function mark() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 64 64'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML =
    '<defs><linearGradient id="mk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#DCDCDC"/><stop offset=".55" stop-color="#8a8a8a"/><stop offset="1" stop-color="#464646"/></linearGradient></defs>' +
    '<circle cx="32" cy="32" r="27" fill="none" stroke="url(#mk)" stroke-width="2.4"/>' +
    '<path d="M32 32 L32 9 A23 23 0 0 1 53.6 24 Z" fill="url(#mk)" opacity=".9"/>' +
    '<circle cx="32" cy="32" r="14" fill="#050505" stroke="url(#mk)" stroke-width="1.2"/>' +
    '<circle cx="32" cy="32" r="3.2" fill="#DCDCDC"/>';
  return svg;
}

/** The same mark as a PNG, for the app icon and the tray. */
export function markPng(size = 256, tile = true) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); const s = size / 64;
  if (tile) {
    const r = size * 0.22;
    g.beginPath(); g.roundRect(0, 0, size, size, r); g.fillStyle = '#000'; g.fill();
    const sheen = g.createRadialGradient(size * 0.3, size * 0.1, 0, size * 0.3, size * 0.1, size * 0.9);
    sheen.addColorStop(0, 'rgba(255,255,255,.16)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sheen; g.fill();
    g.lineWidth = Math.max(1, size / 128); g.strokeStyle = 'rgba(255,255,255,.22)'; g.stroke();
  }
  const pad = tile ? 0.72 : 1;
  g.translate(size / 2, size / 2); g.scale(s * pad, s * pad); g.translate(-32, -32);
  const grad = g.createLinearGradient(0, 4, 0, 60);
  grad.addColorStop(0, '#E6E6E6'); grad.addColorStop(0.55, '#9a9a9a'); grad.addColorStop(1, '#555');
  g.strokeStyle = grad; g.fillStyle = grad;
  g.lineWidth = 2.6; g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.moveTo(32, 32); g.lineTo(32, 9); g.arc(32, 32, 23, -Math.PI / 2, -0.36); g.closePath(); g.fill();
  g.beginPath(); g.arc(32, 32, 14, 0, Math.PI * 2); g.fillStyle = '#050505'; g.fill(); g.lineWidth = 1.3; g.stroke();
  g.beginPath(); g.arc(32, 32, 3.4, 0, Math.PI * 2); g.fillStyle = '#E6E6E6'; g.fill();
  return c.toDataURL('image/png');
}

/** A metal headline, split by word so each word carries the full gradient. */
export function metal(tag, text, cls = '') {
  const el = h(`${tag}.metal.is-split${cls ? '.' + cls : ''}`);
  // Headlines carry no full stops: a sentence break becomes a line break.
  const lines = String(text).trim().replace(/\.$/, '').split(/\.\s+/);
  let i = 0;
  for (const line of lines) {
    const row = lines.length > 1 ? h('span.line') : el;
    line.trim().split(/\s+/).forEach((w, n, all) => {
      row.append(h('span.word', { vars: { '--i': i++ }, text: w }), n < all.length - 1 ? ' ' : '');
    });
    if (row !== el) el.append(row);
  }
  return el;
}

export const label = (text, dim) => h(`span.label${dim ? '.label--dim' : ''}`, { text });

export function btn(text, { kind = 'btn', ic, onClick, small, title, disabled } = {}) {
  const cls = kind === 'metal' ? `button.btn-metal${small ? '.btn-metal--sm' : ''}` : `button.btn${small ? '.btn--sm' : ''}`;
  return h(cls, { type: 'button', title, disabled, on: { click: onClick } }, ic && icon(ic), text);
}

export function pill(text, kind = '') {
  return h(`span.pill${kind ? '.pill--' + kind : ''}`, null, h('span.dot'), text);
}

export function toggle(checked, onChange, labelText) {
  const b = h('button.switch', { type: 'button', role: 'switch', 'aria-checked': String(!!checked), 'aria-label': labelText,
    on: { click: async () => {
      const next = b.getAttribute('aria-checked') !== 'true';
      b.dataset.busy = '1';
      try { const ok = await onChange(next); if (ok !== false) b.setAttribute('aria-checked', String(next)); }
      finally { delete b.dataset.busy; }
    } } });
  return b;
}

export function toast(text, ms = 4200) {
  const host = $('#toasts');
  const t = h('div.toast', { role: 'status', text });
  host.append(t);
  setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 450); }, ms);
}

export function ago(iso) {
  if (!iso) return 'never';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
export const when = (iso) => new Date(iso).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/* ── Drawer ──────────────────────────────────────────────────────── */
let drawerClose = null;
export function openDrawer({ eyebrow, title, body, foot }) {
  const veil = $('#veil'), d = $('#drawer');
  d.replaceChildren(
    h('div.drawer__head', null,
      h('div.grow', null, label(eyebrow), h('h2.drawer__title.selectable', { text: title })),
      h('button.btn.btn--icon', { type: 'button', 'aria-label': 'Close', on: { click: closeDrawer } }, icon('x'))),
    h('div.drawer__body', null, body),
    // No foot, no node: replaceChildren would print a bare false or undefined as a word.
    ...(foot ? [h('div.drawer__foot', null, foot)] : []));
  veil.classList.add('is-open'); d.classList.add('is-open'); d.setAttribute('aria-hidden', 'false');
  veil.onclick = closeDrawer;
  return d;
}
export function closeDrawer() {
  $('#veil').classList.remove('is-open'); $('#drawer').classList.remove('is-open'); $('#drawer').setAttribute('aria-hidden', 'true');
  drawerClose?.(); drawerClose = null;
}
export const onDrawerClose = (fn) => { drawerClose = fn; };
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#drawer')?.classList.contains('is-open') && !$('#sheet').classList.contains('is-open')) closeDrawer(); });

/* ── Admin task with a progress sheet ────────────────────────────── */
/** The questions the admin worker may ask, by id. The safe answer is always the first, silver button. */
const ASKS = {
  'no-restore': {
    title: 'Windows could not make a restore point',
    body: (q) => `${String(q.msg || '').trim().replace(/\.?$/, '.')} ${q.last ? `The newest restore point on this PC is from ${when(q.last)}.` : 'This PC has no restore point at all.'} `
      + 'RavenDrive still backs up the current driver first, and that backup would be the only way back.',
    no: 'Stop here', yes: 'Update anyway',
  },
};

/**
 * Runs an admin job and shows its progress. Resolves the runAdmin result.
 * quiet: no sheet, only a toast (for one-step switches).
 */
export async function adminTask(title, action, payload = {}, { quiet = false, eyebrow = 'Working', done = 'Done', fail = 'It did not finish' } = {}) {
  if (quiet) {
    const r = await runAdmin(action, payload);
    toast(r.ok ? r.msg : `Not done: ${r.msg}`);
    return r;
  }
  const veil = $('#sheetVeil'), sheet = $('#sheet');
  const logEl = h('div.sheet__log');
  const bar = h('div.shimmer');
  const status = h('span.muted.small', { text: 'Windows will ask for permission once.' });
  const close = btn('Close', { onClick: () => { veil.classList.remove('is-open'); sheet.classList.remove('is-open'); }, disabled: true });
  const head = h('div.sheet__head', null, label(eyebrow), h('h2.sheet__title', { text: title }));
  sheet.replaceChildren(head, bar, logEl, h('div.sheet__foot', null, status, close));
  veil.classList.add('is-open'); sheet.classList.add('is-open');
  const line = (msg, kind = 'info', at = new Date().toTimeString().slice(0, 8)) => {
    logEl.append(h('div.sheet__line', { 'data-kind': kind }, h('span.mono.dim', { text: at }), h('span', { text: msg })));
    logEl.scrollTop = logEl.scrollHeight;
  };
  line('Waiting for the Windows permission prompt...');
  // A question from the admin worker: it waits, and nothing goes further until the person has answered here.
  let asking = null;
  const ask = (q) => new Promise((resolve) => {
    const text = ASKS[q.id];
    if (!text) return resolve(false);                  // a question this version does not know: the safe answer is no
    const answer = (yes) => { asking?.remove(); asking = null; status.textContent = ''; resolve(yes); };
    const stop = btn(text.no, { kind: 'metal', small: true, onClick: () => answer(false) });
    asking = h('div.sheet__ask', { role: 'alertdialog', 'aria-label': text.title },
      h('div.sheet__askhead', null, icon('alert'), h('strong', { text: text.title })),
      h('p.selectable', { text: text.body(q) }),
      h('div.sheet__askrow', null, stop, btn(text.yes, { small: true, onClick: () => answer(true) })));
    logEl.after(asking);
    status.textContent = 'Waiting for your answer.';
    stop.focus();
  });
  const r = await runAdmin(action, payload, (o) => { if (o.t === 'log') line(o.msg, o.kind, o.at); }, ask);
  asking?.remove();                                    // the worker gave up waiting: the question is gone with it
  bar.classList.add('is-done');
  line(r.msg, r.ok ? 'ok' : 'error');
  // The sheet now says how it ended, in its headline, not only in the log.
  const pick = (v) => (typeof v === 'function' ? v(r) : v);
  const ended = r.cancelled ? { tag: 'Stopped', ic: 'x', text: 'Stopped at the Windows prompt' }
    : r.end?.stopped ? { tag: 'Stopped', ic: 'x', text: 'Stopped before anything was changed' }
    : r.ok ? { tag: 'Done', ic: 'check', text: pick(done) } : { tag: 'Not done', ic: 'alert', text: pick(fail) };
  head.replaceChildren(h('div.sheet__result', { 'data-ok': String(r.ok) }, h('div.sheet__badge', null, icon(ended.ic)),
    h('div.grow', null, label(ended.tag), h('h2.sheet__title', { text: ended.text }), h('p.sheet__sum.selectable', { text: r.cancelled ? 'Nothing was changed.' : r.msg }))));
  status.textContent = r.end?.reboot ? 'Windows needs a restart to finish.' : '';
  close.disabled = false;
  close.focus();
  return r;
}
