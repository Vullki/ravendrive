// App state, what is kept on disk, and the words for what the scan finds.
import { host, P, readJson, writeJson } from './host.js';

export const S = {
  scan: null,        // last finished scan: { at, ms, sys, drivers, updates, ghosts, updatesError }
  scanning: false,
  settings: { lastScan: null, autoScanDays: 7, claudeModel: '', claudeEffort: '' },   // '' = Claude Code's own setting
  history: [],
  audio: null, link: null, ghosts: null,
};

const subs = {};
export const on = (evt, fn) => { (subs[evt] ||= []).push(fn); };
export const emit = (evt, data) => { (subs[evt] || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); };

const file = (name) => P(host.base, name);

export async function loadAll() {
  S.settings = { ...S.settings, ...(await readJson(file('state.json'), {})) };
  S.history = await readJson(file('history.json'), []);
  S.scan = await readJson(P(host.base, 'data', 'last-scan.json'), null);
}
export const saveSettings = () => writeJson(file('state.json'), S.settings).catch(() => {});
export const saveScan = () => writeJson(P(host.base, 'data', 'last-scan.json'), S.scan).catch(() => {});
export function addHistory(entry) {
  S.history.unshift({ id: 'h' + Date.now().toString(36), at: new Date().toISOString(), ...entry });
  S.history = S.history.slice(0, 200);
  writeJson(file('history.json'), S.history).catch(() => {});
  emit('history');
}
export function patchHistory(id, patch) {
  const e = S.history.find((x) => x.id === id);
  if (e) { Object.assign(e, patch); writeJson(file('history.json'), S.history).catch(() => {}); emit('history'); }
}

/* ── Words ───────────────────────────────────────────────────────── */
const CLASS_NAMES = {
  MEDIA: 'Sound', AUDIOENDPOINT: 'Audio endpoints', DISPLAY: 'Display', NET: 'Network', SYSTEM: 'System', USB: 'USB',
  HIDCLASS: 'Input (HID)', BLUETOOTH: 'Bluetooth', SOFTWARECOMPONENT: 'Software components', SOFTWAREDEVICE: 'Software devices',
  MONITOR: 'Monitors', KEYBOARD: 'Keyboards', MOUSE: 'Mice', PROCESSOR: 'Processors', DISKDRIVE: 'Disks', HDC: 'Storage controllers',
  SCSIADAPTER: 'Storage controllers', VOLUME: 'Volumes', COMPUTER: 'Computer', PRINTER: 'Printers', PRINTQUEUE: 'Print queues',
  PORTS: 'Ports', EXTENSION: 'Extensions', FIRMWARE: 'Firmware', SECURITYDEVICES: 'Security', MIDIENDPOINT: 'MIDI',
  AUDIOPROCESSINGOBJECT: 'Audio effects', ANDROIDUSBDEVICECLASS: 'Android USB',
  WPD: 'Portable devices', IMAGE: 'Imaging', CAMERA: 'Cameras', VOLUMESNAPSHOT: 'Volume snapshots', OTHERHARDWARE: 'Other hardware',
};
export const VERSION = '0.4.0';
// The release channel: 'beta' while the app is a public test version, '' for a normal release.
// The app shows it beside the version, the build names its files after it, and feedback carries it.
export const CHANNEL = 'beta';
// The studio's feedback page. RavenDrive joins its tool list when it is released; until then "general".
export const FEEDBACK_URL = `https://vullki.com/feedback/?tool=general&v=${VERSION}${CHANNEL ? '-' + CHANNEL : ''}`;
export const className =(c) => (c ? CLASS_NAMES[String(c).toUpperCase()] || c : 'Other');

// Windows' device problem codes, in plain words.
const PROBLEMS = {
  1: 'Not set up correctly', 3: 'Its driver may be damaged', 10: 'It cannot start', 12: 'Not enough free resources',
  14: 'Needs a restart to work', 18: 'Its driver needs reinstalling', 19: 'Its settings in Windows are damaged',
  21: 'Windows is removing it', 22: 'Switched off', 24: 'Not present or not working', 28: 'No driver installed',
  31: 'Not working properly', 32: 'Its driver is switched off', 37: 'Its driver failed to start',
  39: 'Its driver is missing or damaged', 43: 'It stopped after reporting a problem', 45: 'Not connected', 52: 'Windows blocked an unsigned driver',
};
export const problemText = (code) => PROBLEMS[code] || `Windows problem code ${code}`;

const AUDIO_NAME = /audio|sound|realtek|voice|apo\b|nahimic|fxsound|hyperx|headset|speaker|microphone|a2dp|hands-free/i;
export const isAudio = (d) => {
  const c = String(d.cls || '').toUpperCase();
  return c === 'MEDIA' || c === 'AUDIOENDPOINT' || c === 'MIDIENDPOINT' || c === 'AUDIOPROCESSINGOBJECT' || ((c === 'SOFTWARECOMPONENT' || c === 'EXTENSION') && AUDIO_NAME.test(d.name || ''));
};

/** What a driver row should say. */
export function statusOf(d) {
  if (d.err && d.err !== 22) return { kind: 'problem', text: problemText(d.err) };
  if (d.err === 22) return { kind: 'off', text: 'Switched off' };
  if (d.update) return { kind: 'update', text: `Update ${d.update.ver || 'available'}` };
  return { kind: 'ok', text: 'Current' };
}

/** Things worth a line under a driver, that are not problems. */
export function notesOf(d) {
  const notes = [];
  if (d.date && /^19(6|7)\d/.test(d.date) && /intel/i.test(`${d.prov} ${d.mfr}`)) notes.push("Intel stamps its chipset files with a 1968 date on purpose. It is not an old driver.");
  if (d.inf && !d.signed) notes.push('This driver is not signed.');
  return notes;
}

/** Ties each Windows Update offer to the device(s) it is for, by hardware id. */
export function linkUpdates(scan) {
  for (const d of scan.drivers) delete d.update;
  for (const u of scan.updates) {
    const want = String(u.hwid || '').toLowerCase();
    u.deviceIds = [];
    if (!want) continue;
    for (const d of scan.drivers) {
      if ((d.hw || []).some((x) => String(x).toLowerCase() === want)) { d.update = u; u.deviceIds.push(d.id); }
    }
  }
}

export function summary(scan) {
  const problems = scan.drivers.filter((d) => d.err && d.err !== 22);
  return {
    total: scan.drivers.length,
    updates: scan.updates.length,
    problems: problems.length,
    problemList: problems,
    off: scan.drivers.filter((d) => d.err === 22),
    ghosts: scan.ghosts ?? 0,
    placeholders: scan.drivers.filter((d) => notesOf(d).some((n) => n.startsWith('Intel'))).length,
    audioUpdates: scan.updates.filter((u) => /audio|sound|voice/i.test(`${u.title} ${u.model}`)).length,
  };
}

export function verdict(sum) {
  const parts = [];
  if (sum.updates) parts.push(`${sum.updates} update${sum.updates > 1 ? 's' : ''} waiting.`);
  else parts.push('Every driver is current.');
  if (sum.problems) parts.push(`${sum.problems} device${sum.problems > 1 ? 's need' : ' needs'} attention.`);
  else parts.push('Nothing broken.');
  return parts.join(' ');
}
