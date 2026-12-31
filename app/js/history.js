// History: everything RavenDrive changed on this PC, with a way back where there is one.
import { host, P } from './host.js';
import { S, on, patchHistory } from './store.js';
import { h, btn, label, metal, icon, pill, when, adminTask, toast } from './ui.js';
import { startScan } from './scan.js';

let root = null;
const ICON = { update: 'down', backup: 'shield', fix: 'refresh', cleanup: 'trash', test: 'headset', rollback: 'undo' };

async function rollBack(entry, b) {
  const r = await adminTask(`Rolling back ${b.name}`, 'rollback', { deviceId: b.deviceId, backupDir: b.dir, oldVer: b.oldVer }, { eyebrow: 'Roll back', done: `${b.name} is back on ${b.oldVer}`, fail: 'The roll back did not finish' });
  if (r.cancelled) return;
  patchHistory(entry.id, { rolledBack: r.ok ? [...(entry.rolledBack || []), b.deviceId] : entry.rolledBack, rollbackMsg: r.msg });
  if (r.ok) startScan();
}

function draw() {
  const head = h('div.view__head.on-live', null,
    h('div', null, label('History'), metal('h1', 'Every change, and the way back.', 'view__title'),
      h('p.view__lede', { text: 'RavenDrive writes down what it changed. Before a driver is replaced, the old one is copied to your backups so you can return to it.' })),
    h('div.view__actions', null, btn('Open backups folder', { ic: 'box', onClick: () => host.d.shell.openPath(P(host.base, 'backups')).catch((e) => toast(`Could not open it: ${e.message}`)) })));
  if (!S.history.length) { root.replaceChildren(head, h('div.panel.empty', { text: 'Nothing changed yet. A scan changes nothing, so it is not listed.' })); return; }
  root.replaceChildren(head, h('div.findings', { style: { marginTop: 0 } }, S.history.map((e, i) => h('div.finding', { 'data-in': '', vars: { '--d': Math.min(i, 8) }, style: { alignItems: 'flex-start' } },
    h('div.finding__icon', null, icon(ICON[e.type] || 'check')),
    h('div.grow', { style: { minWidth: 0 } },
      h('div.finding__title', { text: e.title }),
      h('div.finding__text.selectable', { text: `${when(e.at)} · ${e.msg || ''}${e.reboot ? ' Windows wanted a restart.' : ''}` }),
      e.restore && h('div.finding__text', { text: e.restore.ok ? (e.restore.reused ? "Restore point: Windows kept the one it made in the last 24 hours." : 'Restore point created first.') : `No restore point (${e.restore.msg || 'System Restore may be off'}).${e.restore.accepted ? ' You chose to go on without one.' : ''}` }),
      (e.items || []).map((it) => h('div.finding__text', { text: `${it.ok ? 'Installed' : 'Failed'}: ${it.title}` })),
      e.rollbackMsg && h('div.finding__text', { text: `Roll back: ${e.rollbackMsg}` }),
      (e.backups || []).length ? h('div.row', { style: { marginTop: '10px', flexWrap: 'wrap' } }, e.backups.map((b) =>
        (e.rolledBack || []).includes(b.deviceId) ? pill(`${b.name}: back on ${b.oldVer}`) : e.type === 'update'
          ? btn(`Roll back ${b.name} to ${b.oldVer}`, { small: true, ic: 'undo', onClick: () => rollBack(e, b) })
          : btn('Show backup', { small: true, ic: 'box', onClick: () => host.d.shell.showItemInFolder(b.dir).catch(() => {}) }))) : null),
    pill(e.ok ? 'Done' : 'Problem', e.ok ? 'ok' : 'problem')))));
}

export function mountHistory(view) { root = view; on('history', draw); draw(); }
