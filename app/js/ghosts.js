// Ghosts: devices Windows remembers that are not connected, and driver packages nothing connected uses.
import { psJson } from './host.js';
import { S, addHistory, className, emit } from './store.js';
import { h, btn, label, metal, pill, icon, adminTask } from './ui.js';
import { claudeBtn } from './claude.js';

let root = null, loading = false, tab = 'devices', find = '';
const picked = { devices: new Set(), packages: new Set() };
// Packages Windows layers on top of another driver. They never show as "the" driver of a device, so "unused" cannot be told for them.
const KEEP = /^(extension|softwarecomponent|firmware)$/i;
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;     // "1 ghost device", "2 ghost devices"

async function load() {
  if (loading) return;
  loading = true; draw();
  try { S.ghosts = await psJson('ghosts.ps1'); S.ghostsError = null; picked.devices.clear(); picked.packages.clear(); } catch (e) { S.ghostsError = e.message; }
  loading = false; draw();
}

async function removeDevices() {
  const ids = [...picked.devices];
  const r = await adminTask(`Removing ${count(ids.length, 'ghost device')}`, 'remove-ghosts', { ids }, { eyebrow: 'Clean up', done: (x) => `${count(x.end?.removed ?? 0, 'ghost device')} removed`, fail: 'The ghosts were not removed' });
  if (r.cancelled) return;
  addHistory({ type: 'cleanup', ok: r.ok, title: `Removed ${count(r.end?.removed ?? 0, 'ghost device')}`, msg: r.msg });
  emit('ghosts:changed'); load();
}
async function removePackages() {
  const infs = [...picked.packages];
  const r = await adminTask(`Removing ${count(infs.length, 'driver package')}`, 'delete-packages', { infs }, { eyebrow: 'Clean up', done: (x) => `${count(x.end?.removed ?? 0, 'driver package')} removed`, fail: 'The packages were not removed' });
  if (r.cancelled) return;
  addHistory({ type: 'cleanup', ok: r.ok, title: `Removed ${count(r.end?.removed ?? 0, 'driver package')}`, msg: `${r.msg} Each was backed up first.`, backupDir: r.end?.dir });
  load();
}

function draw() {
  const g = S.ghosts;
  const head = h('div.view__head.on-live', null,
    h('div', null, label('Ghosts'), metal('h1', 'Clear what was left behind.', 'view__title'),
      h('p.view__lede', { text: 'Windows keeps a record of every device that was ever plugged in, and every driver it came with. Clearing them is tidiness, not speed: nothing here is slowing your PC.' })),
    h('div.view__actions', null, claudeBtn(() => ({
      kind: 'ghost', title: 'Leftover devices and driver packages',
      question: picked[tab].size ? `Is it safe to remove the ${picked[tab].size} I selected?` : '',
      // Read when Claude Code is asked, so it always sees the tab and the ticks that are on screen then.
      focus: () => S.ghosts && {
        tab_on_screen: tab === 'devices' ? 'Ghost devices' : 'Driver packages',
        selected_ghost_devices: S.ghosts.ghosts.filter((d) => picked.devices.has(d.id)).map((d) => ({ name: d.name, class: className(d.cls), last_connected: d.last })),
        selected_driver_packages: S.ghosts.packages.filter((p) => picked.packages.has(p.inf)),
        all_ghost_devices: S.ghosts.ghosts.map((d) => ({ name: d.name, class: className(d.cls), last_connected: d.last })),
        driver_packages_not_in_use: S.ghosts.packages.filter((p) => !p.inUse),
      },
    }), 'Ask Claude Code'),
      btn(loading ? 'Reading...' : 'Refresh', { ic: 'refresh', disabled: loading, onClick: load })));
  if (!g) { root.replaceChildren(head, h('div.panel.empty.selectable', { text: S.ghostsError ? `Could not read the leftovers: ${S.ghostsError}` : 'Reading what Windows remembers...' })); return; }

  const unused = g.packages.filter((p) => !p.inUse);
  const seg = h('div.seg', null,
    h('button', { type: 'button', 'aria-pressed': String(tab === 'devices'), text: `Ghost devices · ${g.ghosts.length}`, on: { click: () => { tab = 'devices'; draw(); } } }),
    h('button', { type: 'button', 'aria-pressed': String(tab === 'packages'), text: `Driver packages · ${unused.length}`, on: { click: () => { tab = 'packages'; draw(); } } }));
  const set = picked[tab];
  const q = find.trim().toLowerCase();
  const hit = (text) => !q || String(text).toLowerCase().includes(q);
  const bar = h('div.bar', { hidden: true });
  const body = h('div');
  const refreshBar = () => {
    bar.hidden = set.size === 0;
    bar.replaceChildren(h('span.grow', { text: tab === 'devices'
      ? `${set.size} selected. They are removed from Windows' memory. Plug one back in and it simply installs again.`
      : `${set.size} selected. Each package is copied to your RavenDrive backups first, then removed. Windows refuses any that is in use.` }),
      btn('Clear', { small: true, onClick: () => { set.clear(); draw(); } }),
      btn(`Remove ${set.size}`, { kind: 'metal', small: true, ic: 'trash', onClick: tab === 'devices' ? removeDevices : removePackages }));
  };
  const box = (key, disabled) => h('input.check', { type: 'checkbox', checked: set.has(key), disabled, 'aria-label': 'Select', on: { change: (e) => { e.target.checked ? set.add(key) : set.delete(key); refreshBar(); } } });

  let tools;
  if (tab === 'devices') {
    const groups = new Map();
    for (const d of g.ghosts.filter((x) => hit(`${x.name} ${className(x.cls)}`))) { const c = className(d.cls); if (!groups.has(c)) groups.set(c, []); groups.get(c).push(d); }
    body.replaceChildren(...[...groups.keys()].sort().map((c) => h('div.group', null,
      h('div.group__head', null, label(c), h('span.dim.small', { text: String(groups.get(c).length) }), h('span.grow'),
        h('button.linkbtn.small', { type: 'button', text: 'select these', on: { click: () => { groups.get(c).forEach((d) => set.add(d.id)); draw(); } } })),
      h('div.list', null, groups.get(c).map((d) => h('label.item.item--check', null, box(d.id),
        h('div', { style: { minWidth: 0 } }, h('div.item__name.ellipsis', { text: d.name }), h('div.item__meta.ellipsis', { text: d.last ? `last connected ${d.last}` : 'never seen connected' })), h('span')))))));
    tools = h('div.row', null, h('span.small.dim', { text: 'Removing a Bluetooth device here can unpair it.' }),
      btn('Select all except Bluetooth', { small: true, onClick: () => { g.ghosts.filter((d) => !/^bluetooth$/i.test(d.cls)).forEach((d) => set.add(d.id)); draw(); } }));
    if (!g.ghosts.length) body.replaceChildren(h('div.panel.empty', { text: 'No ghosts. Windows remembers nothing that is not connected.' }));
    else if (!groups.size) body.replaceChildren(h('div.panel.empty', { text: 'Nothing here matches that.' }));
  } else {
    const mb = unused.reduce((a, p) => a + (p.mb || 0), 0);
    body.replaceChildren(
      h('p.muted.small', { style: { margin: '0 0 12px' }, text: `${unused.length} packages are not the driver of anything connected right now (${mb.toFixed(1)} MB in all). ${g.packages.length - unused.length} more are in use and not shown. A phone or a printer uses its package only while it is plugged in, so keep the ones you still own.` }),
      unused.length ? h('div.list', null, unused.filter((p) => hit(`${p.prov} ${p.orig} ${p.inf} ${className(p.cls)}`)).sort((a, b) => (b.mb || 0) - (a.mb || 0)).map((p) => {
        const keep = KEEP.test(p.cls || '');
        return h('label.item.item--check', null, box(p.inf, keep),
          h('div', { style: { minWidth: 0 } }, h('div.item__name.ellipsis', { text: `${p.prov} · ${p.orig}` }),
            h('div.item__meta.ellipsis', { text: `${className(p.cls)} · ${p.ver || ''} · ${p.date || ''} · ${p.inf}${p.mb != null ? ' · ' + p.mb + ' MB' : ''}` })),
          keep ? pill('Keep: Windows layers it on a driver') : h('span'));
      })) : h('div.panel.empty', { text: 'Every driver package is in use.' }));
    tools = h('span');
  }
  refreshBar();
  const search = h('input.field', { type: 'search', placeholder: 'Find by name', value: find, spellcheck: false, 'aria-label': 'Find by name' });
  search.addEventListener('input', () => { find = search.value; const at = search.selectionStart; draw(); const again = root.querySelector('.field'); again.focus(); again.setSelectionRange(at, at); });
  root.replaceChildren(head, h('div.toolbar', null, seg, h('div.row', null, h('div.field-wrap', null, icon('search'), search), tools)), body, bar);
}

export function mountGhosts(view) { root = view; draw(); }
export function enterGhosts() { if (!S.ghosts && !loading) load(); else draw(); }
