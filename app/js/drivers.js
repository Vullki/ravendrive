// Drivers: every installed driver, filtered and grouped, with a detail drawer.
import { S, on, statusOf, notesOf, className, isAudio, addHistory } from './store.js';
import { h, btn, label, metal, icon, pill, openDrawer, closeDrawer, adminTask, toast } from './ui.js';
import { startScan, installUpdates } from './scan.js';
import { openClaude, claudeBtn } from './claude.js';
import { hasClaude } from './host.js';

// Every driver lands in exactly one type, so the type chips add up to "All".
const TYPES = [
  ['audio', 'Audio', null],
  ['display', 'Display', /^(display|monitor)$/i],
  ['network', 'Network', /^(net|bluetooth)$/i],
  ['usb', 'USB', /^usb$/i],
  ['input', 'Input', /^(hidclass|keyboard|mouse)$/i],
  ['storage', 'Storage', /^(diskdrive|hdc|scsiadapter|volume|volumesnapshot|cdrom|floppydisk|sdhost|scmdisk|scmvolume)$/i],
  ['system', 'System', /^(system|processor|computer|firmware|securitydevices|battery)$/i],
  ['other', 'Other', null],
];
export function typeOf(d) {
  if (isAudio(d)) return 'audio';
  const c = d.cls || '';
  for (const [key, , re] of TYPES) if (re && re.test(c)) return key;
  return 'other';
}
// These three cut across the types: a driver can be in one of them and in a type.
const SHOW = [
  ['all', 'All', () => true],
  ['updates', 'Updates', (d) => !!d.update],
  ['attention', 'Attention', (d) => d.err && d.err !== 22],
  ['third', 'Not Microsoft', (d) => d.prov && !/^microsoft/i.test(d.prov)],
];
const BY_TYPE = TYPES.map(([key, name]) => [key, name, (d) => typeOf(d) === key]);
const FILTERS = [...SHOW, ...BY_TYPE];
let filter = 'all', query = '', root = null;

export function setDriverFilter(f) { if (f) filter = f; if (root) draw(); }

function openDevice(d) {
  const st = statusOf(d);
  const rows = [
    ['Status', st.text + (d.err ? ` (code ${d.err})` : '')], ['Version', d.ver || 'none'], ['Driver date', d.date || 'none'],
    ['Provider', d.prov || 'none'], ['Maker', d.mfr || 'none'], ['Class', className(d.cls)], ['Driver file', d.inf || 'none'],
    ['Signed by', d.signer || (d.signed ? 'signed' : 'not signed')], ['Hardware id', (d.hw || [])[0] || 'none'], ['Device id', d.id],
  ];
  const kv = h('dl.kv', null, rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })]));
  const notes = notesOf(d).map((n) => h('p.small.muted', { style: { margin: 0 }, text: n }));
  const body = [h('div', null, pill(st.text, st.kind === 'update' ? 'update' : st.kind === 'problem' ? 'problem' : 'ok')), kv, ...notes];
  if (d.update) {
    body.push(h('div.panel', null, label('Windows Update offers'), h('p', { style: { margin: '10px 0 4px' }, text: d.update.title }),
      h('p.small.muted', { style: { margin: 0 }, text: `${d.update.date || ''} · ${d.update.mb} MB. Your current driver is backed up first, with a restore point.` })));
  }
  const canBackup = /^oem\d+\.inf$/i.test(d.inf || '');
  const actions = h('div.row', { style: { flexWrap: 'wrap' } },
    d.update && btn('Update now', { kind: 'metal', small: true, ic: 'down', onClick: () => { closeDrawer(); installUpdates([d.update]); } }),
    btn('Back up driver', { small: true, ic: 'shield', disabled: !canBackup, title: canBackup ? 'Copies this driver package to your RavenDrive backups' : "Windows' built-in drivers need no backup",
      onClick: async () => {
        const r = await adminTask(`Backing up ${d.name}`, 'backup', { backup: [{ inf: d.inf, deviceId: d.id, name: d.name, ver: d.ver }] }, { eyebrow: 'Backup', done: `${d.name} is backed up`, fail: 'The backup did not finish' });
        if (!r.cancelled) addHistory({ type: 'backup', ok: r.ok, title: `Backup: ${d.name}`, msg: r.msg, backups: r.lines.filter((l) => l.t === 'backup' && l.ok).map((b) => ({ deviceId: b.deviceId, name: b.name, oldVer: b.ver, dir: b.dir })) });
      } }),
    btn('Restart device', { small: true, ic: 'refresh', onClick: async () => {
      const r = await adminTask(`Restarting ${d.name}`, 'restart-device', { id: d.id }, { quiet: true });
      if (!r.cancelled) addHistory({ type: 'fix', ok: r.ok, title: `Restarted ${d.name}`, msg: r.msg });
    } }));
  const ask = (question, mode = 'ask') => () => openClaude({ focus: d, kind: 'driver', title: d.name, question, mode });
  openDrawer({
    eyebrow: className(d.cls), title: d.name, body: [...body, actions],
    foot: hasClaude() && [
      btn('Send to Claude Code', { kind: 'metal', ic: 'spark', onClick: ask('') }),
      h('div.row', null,
        btn("Check the maker's site", { small: true, onClick: ask(`Is there a newer driver for this device on the maker's own site than ${d.ver || 'what I have'} (${d.date || 'no date'})? Give me the version, date and the official link.`) }),
        btn('Inspect', { small: true, ic: 'term', onClick: ask('Look into this device and its driver on my PC and tell me if anything is wrong.', 'inspect') }),
        btn('Fix', { small: true, ic: 'term', onClick: ask(d.err ? `Windows flags this device with code ${d.err}. Fix it.` : 'Something is wrong with this device. Find the cause and fix it.', 'fix') })),
    ],
  });
}

function row(d) {
  const st = statusOf(d);
  const meta = [d.prov, d.ver, d.date].filter(Boolean).join(' · ') || 'No driver file';
  return h('button.item', { type: 'button', on: { click: () => openDevice(d) } },
    h('div', { style: { minWidth: 0 } }, h('div.item__name.ellipsis', { text: d.name }), h('div.item__meta.ellipsis', { text: meta })),
    h('div.item__side', null,
      st.kind === 'update' && pill(st.text, 'update'),
      st.kind === 'problem' && pill(st.text, 'problem'),
      st.kind === 'off' && pill('Switched off'),
      st.kind === 'ok' && d.inf && pill('Current', 'ok'),
      h('span.dim', { style: { display: 'grid' } }, Object.assign(icon('chev'), { style: 'width:16px;height:16px' }))));
}

function draw() {
  const scan = S.scan;
  const head = h('div.view__head.on-live', null,
    h('div', null, label('Drivers'), metal('h1', 'Every driver, as it is.', 'view__title'),
      h('p.view__lede', { text: scan ? `${scan.drivers.length} read from this PC. Pick one to see its details${hasClaude() ? ', update it, or send it to Claude Code' : ' or update it'}.` : 'Run a scan to list them.' })),
    h('div.view__actions', null, btn(S.scanning ? 'Scanning...' : 'Scan again', { ic: 'refresh', disabled: S.scanning, onClick: startScan })));
  if (!scan) { root.replaceChildren(head, h('div.panel.empty', null, 'No scan yet. ', h('button.linkbtn', { type: 'button', text: 'Scan now', on: { click: startScan } }))); return; }

  const count = (fn) => scan.drivers.filter(fn).length;
  const chip = ([key, name, fn]) =>
    h('button.chip', { type: 'button', 'aria-pressed': String(filter === key), on: { click: () => { filter = key; draw(); } } }, name, h('b', { text: String(count(fn)) }));
  const chips = h('div.chipset', null,
    h('div.chiprow', { role: 'group', 'aria-label': 'Show' }, h('span.chips__cap', { text: 'Show' }), h('div.chips', null, SHOW.map(chip))),
    h('div.chiprow', { role: 'group', 'aria-label': 'By type' }, h('span.chips__cap', { text: 'Type' }), h('div.chips', null, BY_TYPE.map(chip))));
  const search = h('input.field', { type: 'search', placeholder: 'Find a device or maker', value: query, spellcheck: false, 'aria-label': 'Find a device or maker' });
  search.addEventListener('input', () => { query = search.value; body.replaceChildren(...lists()); });
  const body = h('div');

  function lists() {
    const fn = FILTERS.find((f) => f[0] === filter)[2];
    const q = query.trim().toLowerCase();
    const items = scan.drivers.filter(fn).filter((d) => !q || `${d.name} ${d.prov} ${d.mfr} ${d.cls}`.toLowerCase().includes(q));
    const out = [];
    const loose = scan.updates.filter((u) => !(u.deviceIds || []).length);
    if ((filter === 'updates' || filter === 'all') && !q && scan.updates.length) {
      out.push(h('div.group', null,
        h('div.group__head', null, label('Waiting in Windows Update'), h('span.grow'),
          scan.updates.length > 1 && btn(`Update all ${scan.updates.length}`, { kind: 'metal', small: true, ic: 'down', onClick: () => installUpdates(scan.updates) })),
        h('div.list', null, scan.updates.map((u) => h('div.item', null,
          h('div', { style: { minWidth: 0 } }, h('div.item__name.ellipsis', { text: u.model || u.title }),
            h('div.item__meta.ellipsis', { text: `${u.title} · ${u.date || ''} · ${u.mb} MB${loose.includes(u) ? ' · a new component, not tied to one device' : ''}` })),
          h('div.item__side', null, claudeBtn({ focus: u, kind: 'update', title: u.title, question: 'Is this update safe to install, and what does it change?' }),
            btn('Update', { kind: 'metal', small: true, onClick: () => installUpdates([u]) })))))));
    }
    const groups = new Map();
    for (const d of items) { const g = className(d.cls); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(d); }
    const order = [...groups.keys()].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b));
    for (const g of order) {
      out.push(h('div.group', null, h('div.group__head', null, label(g), h('span.dim.small', { text: String(groups.get(g).length) })), h('div.list', null, groups.get(g).map(row))));
    }
    if (!items.length && !out.length) out.push(h('div.panel.empty', { text: filter === 'updates' ? 'Windows Update has nothing newer for this PC.' : filter === 'attention' ? 'No device is flagged by Windows.' : 'Nothing matches.' }));
    return out;
  }
  body.replaceChildren(...lists());
  root.replaceChildren(head, h('div.toolbar', null, chips, h('div.field-wrap', null, icon('search'), search)), body);
}

export function mountDrivers(view) {
  root = view;
  on('scan:done', draw); on('scan:start', draw);
  draw();
}
