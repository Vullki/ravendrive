// Audio Lab: what Windows is playing through, a live watch of the two counters that starve audio,
// Windows' own glitch log, one-click fixes, and a test tone.
import { psJson, runPs } from './host.js';
import { S, addHistory } from './store.js';
import { h, btn, label, metal, icon, pill, toggle, adminTask, toast } from './ui.js';
import { claudeBtn } from './claude.js';

let root = null, watcher = null, samples = [], tone = null, loading = false;

const fmt = (e) => e.rate ? `${(e.rate / 1000).toFixed(e.rate % 1000 ? 1 : 0)} kHz · ${e.bits}-bit · ${e.channels === 1 ? 'mono' : e.channels === 2 ? 'stereo' : e.channels + ' ch'}` : 'format unknown';

async function load() {
  if (loading) return;
  loading = true; draw();
  try { S.audio = await psJson('audio.ps1'); S.audioError = null; } catch (e) { S.audioError = e.message; }
  loading = false; draw();
}

/** Flips USB power saving: tries as a normal user first, asks for admin only if Windows refuses. */
export async function setUsbSuspend(onState) {
  const v = onState ? '1' : '0';
  let ok = false;
  try { ok = (await psJson('tweak.ps1', ['-UsbSuspend', v])).ok; } catch { ok = false; }
  if (!ok) { const r = await adminTask('USB power saving', 'usb-suspend', { on: onState }, { quiet: true }); if (r.cancelled) return false; ok = r.ok; }
  else toast(`USB power saving is ${onState ? 'on' : 'off'}.`);
  if (ok) addHistory({ type: 'fix', ok: true, title: `USB power saving turned ${onState ? 'on' : 'off'}`, msg: 'Power plan setting "USB selective suspend".' });
  return ok;
}
export async function setGlitchLog(onState) {
  const r = await adminTask('Windows glitch log', 'glitch-log', { on: onState }, { quiet: true });
  if (r.ok) addHistory({ type: 'fix', ok: true, title: `Windows glitch log turned ${onState ? 'on' : 'off'}`, msg: 'Event log "Microsoft-Windows-Audio/GlitchDetection".' });
  return r.ok;
}

/* ── Live watch ──────────────────────────────────────────────────── */
function drawMeter(canvas) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = canvas.clientWidth, hgt = canvas.clientHeight;
  if (canvas.width !== w * dpr) { canvas.width = w * dpr; canvas.height = hgt * dpr; }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt);
  const max = Math.max(2, ...samples.map((s) => Math.max(s.dpc, s.intr))) * 1.15;
  g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1; g.font = '10px "JetBrains Mono", monospace'; g.fillStyle = 'rgba(230,228,223,.38)';
  for (let i = 1; i <= 3; i++) { const y = hgt - (hgt - 16) * (i / 3) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.fillText(`${((max * i) / 3).toFixed(1)}%`, 8, y - 4); }
  const N = 120, step = w / (N - 1);
  const line = (key, style, width) => {
    if (samples.length < 2) return;
    g.beginPath();
    samples.forEach((s, i) => { const x = w - (samples.length - 1 - i) * step, y = hgt - (hgt - 16) * (s[key] / max); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.strokeStyle = style; g.lineWidth = width; g.lineJoin = 'round'; g.stroke();
  };
  line('intr', 'rgba(128,128,128,.9)', 1.2);
  line('dpc', '#DCDCDC', 1.8);
}

function startWatch(ui) {
  stopWatch();
  samples = [];
  watcher = runPs('watch.ps1', [], { onLine(o) {
    if (o.t === 'error') { ui.state.textContent = `Windows would not give the counters: ${o.msg}`; return; }
    if (o.t !== 'w') return;
    samples.push(o); if (samples.length > 120) samples.shift();
    const peak = Math.max(...samples.map((s) => s.dpc));
    ui.dpc.textContent = `${o.dpc.toFixed(2)}%`; ui.intr.textContent = `${o.intr.toFixed(2)}%`; ui.peak.textContent = `${peak.toFixed(2)}%`;
    ui.state.textContent = peak >= 3 ? 'DPC load has spiked. Sustained spikes like this are what make audio crackle on the PC side.'
      : samples.length < 10 ? 'Watching... play something and use the PC as you normally do.' : 'Calm so far. A PC-side crackle would show as spikes here.';
    drawMeter(ui.canvas);
  } });
  watcher.done.then(() => { if (ui.btn.isConnected) ui.btn.lastChild.textContent = 'Start watching'; });
}
function stopWatch() { watcher?.kill(); watcher = null; }

/* ── Test tone ───────────────────────────────────────────────────── */
function playTone(kind) {
  stopTone();
  const ctx = new AudioContext();
  const gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination);
  gain.gain.linearRampToValueAtTime(0.09, ctx.currentTime + 0.25);
  let src;
  if (kind === 'noise') {
    const buf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;                      // pink-ish noise
    for (let i = 0; i < d.length; i++) { const wn = Math.random() * 2 - 1; b0 = 0.99765 * b0 + wn * 0.099046; b1 = 0.963 * b1 + wn * 0.2965164; b2 = 0.57 * b2 + wn * 1.0526913; d[i] = (b0 + b1 + b2 + wn * 0.1848) * 0.18; }
    src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  } else {
    src = ctx.createOscillator(); src.type = 'sine'; src.frequency.value = 1000;
    if (kind === 'sweep') { src.frequency.setValueAtTime(40, ctx.currentTime); src.frequency.exponentialRampToValueAtTime(16000, ctx.currentTime + 20); }
  }
  src.connect(gain); src.start();
  tone = { ctx, kind, timer: setTimeout(stopTone, kind === 'sweep' ? 20500 : 60000) };
}
function stopTone() { if (!tone) return; clearTimeout(tone.timer); tone.ctx.close().catch(() => {}); tone = null; if (root?.isConnected) root.querySelectorAll('[data-tone]').forEach((b) => b.setAttribute('aria-pressed', 'false')); }

/* ── View ────────────────────────────────────────────────────────── */
function draw() {
  const a = S.audio;
  const head = h('div.view__head.on-live', null,
    h('div', null, label('Audio Lab'), metal('h1', 'Hear it clean.', 'view__title'),
      h('p.view__lede', { text: 'What Windows plays through, what could starve it, and the fixes that are one click away. RavenDrive cannot hear your speakers: it measures the causes.' })),
    h('div.view__actions', null, claudeBtn({ focus: a, kind: 'audio', title: 'My audio setup' }, 'Ask Claude Code'), btn(loading ? 'Reading...' : 'Refresh', { ic: 'refresh', disabled: loading, onClick: load })));
  if (!a) {
    root.replaceChildren(head, h('div.panel.empty.selectable', { text: S.audioError ? `Could not read the audio setup: ${S.audioError}` : 'Reading your audio setup...' }));
    return;
  }

  const ep = (e) => h(`div.endpoint${e.isDefault ? '.is-default' : ''}`, null,
    h('div.endpoint__icon', null, icon(e.flow === 'render' ? (/(head|hyperx|buds|ear)/i.test(`${e.name} ${e.device}`) ? 'headset' : 'speaker') : 'mic')),
    h('div.grow', { style: { minWidth: 0 } }, h('div.item__name.ellipsis', { text: `${e.name} · ${e.device}` }), h('div.item__meta', { text: fmt(e) })),
    e.isDefault && pill('Default', 'update'), !e.isDefault && e.isDefaultComm && pill('Calls'));
  const outs = a.endpoints.filter((e) => e.flow === 'render'), ins = a.endpoints.filter((e) => e.flow === 'capture');
  const devices = h('div.grid.grid--2', { 'data-in': '' },
    h('div.panel', null, h('div.panel__head', null, h('h2.panel__title', { text: 'Playback' }), label(`${outs.length} active`, true)), h('div.stack', { style: { gap: '10px' } }, outs.map(ep))),
    h('div.panel', null, h('div.panel__head', null, h('h2.panel__title', { text: 'Recording' }), label(`${ins.length} active`, true)), h('div.stack', { style: { gap: '10px' } }, ins.length ? ins.map(ep) : h('p.muted.small', { text: 'No active microphone.' }))));

  // Live watch
  const ui = { canvas: h('canvas.meter', { 'aria-label': 'DPC and interrupt load over the last two minutes' }), dpc: h('b', { text: '0.00%' }), intr: h('b', { text: '0.00%' }), peak: h('b', { text: '0.00%' }), state: h('p.panel__note', { text: 'Not watching. Start it, then play music and use the PC as usual.' }) };
  ui.btn = btn(watcher ? 'Stop watching' : 'Start watching', { small: true, ic: 'wave', onClick: () => {
    if (watcher) { stopWatch(); ui.btn.lastChild.textContent = 'Start watching'; ui.state.textContent = 'Stopped.'; }
    else { startWatch(ui); ui.btn.lastChild.textContent = 'Stop watching'; }
  } });
  const watch = h('div.panel', { 'data-in': '', vars: { '--d': 1 } },
    h('div.panel__head', null, h('h2.panel__title', { text: 'Live load' }), ui.btn), ui.canvas,
    h('div.readouts', null, h('div.readout', null, ui.dpc, label('DPC time')), h('div.readout', null, ui.intr, label('Interrupt time', true)), h('div.readout', null, ui.peak, label('DPC peak', true))),
    ui.state,
    h('p.small.dim', { style: { margin: '8px 0 0' }, text: "These are Windows' own counters: the share of processor time taken by drivers' deferred work. It is a guide, not a latency trace in microseconds. As a rule of thumb, under 1% is calm and sustained time above 3% is trouble." }));
  if (watcher) setTimeout(() => drawMeter(ui.canvas), 0);

  // Glitch log
  const gl = a.glitch;
  const glitch = h('div.panel', { 'data-in': '', vars: { '--d': 2 } },
    h('div.panel__head', null, h('h2.panel__title', { text: "Windows' glitch log" }),
      toggle(gl.enabled, async (v) => { const ok = await setGlitchLog(v); if (ok) load(); return ok; }, "Windows' glitch log")),
    gl.enabled
      ? h('div.readouts', null, h('div.readout', null, h('b', { text: String(gl.lastHour) }), label('Last hour')), h('div.readout', null, h('b', { text: String(gl.last24h) }), label('Last 24 h', true)), h('div.readout', null, h('b', { text: gl.latest ? gl.latest.slice(11, 16) : 'none' }), label('Latest', true)))
      : h('p.panel__note', { text: 'Off. Windows can record each time its audio engine misses a beat. Turn it on and the counts appear here.' }),
    h('p.small.dim', { style: { margin: '12px 0 0' }, text: 'It records glitches inside the PC only. If you hear cracks and this stays at zero, the break is after the PC: the cable, or the air between a wireless dongle and the headset.' }));

  // Fixes
  const hw = a.hardware.filter((x) => !/^(BTHENUM|BTHHFENUM)/i.test(x.id));
  const pick = h('select.field', { style: { width: '100%', paddingLeft: '14px' }, 'aria-label': 'Device to re-seat' }, hw.map((x) => h('option', { value: x.id, text: x.name })));
  const fix = (title, text, control) => h('div.fix', null, h('div.grow', null, h('div.item__name', { text: title }), h('div.item__meta', { text })), control);
  const fixes = h('div.panel', { 'data-in': '', vars: { '--d': 3 } },
    h('div.panel__head', null, h('h2.panel__title', { text: 'One-click fixes' })),
    fix('Restart the audio engine', 'Stops and starts Windows Audio. Sound cuts for a second, then every app reconnects.',
      btn('Restart', { small: true, ic: 'refresh', onClick: async () => {
        const r = await adminTask('Restarting the audio engine', 'restart-audio', {}, { eyebrow: 'Fix', done: 'The audio engine is running again', fail: 'The audio engine did not come back' });
        if (!r.cancelled) { addHistory({ type: 'fix', ok: r.ok, title: 'Restarted the audio engine', msg: r.msg }); load(); }
      } })),
    fix('Re-seat a sound device', 'The same as unplugging it and plugging it back, without touching the cable.',
      h('div.row', { style: { width: '300px' } }, pick, btn('Re-seat', { small: true, onClick: async () => {
        const dev = hw.find((x) => x.id === pick.value);
        const r = await adminTask(`Re-seating ${dev.name}`, 'restart-device', { id: dev.id }, { quiet: true });
        if (!r.cancelled) { addHistory({ type: 'fix', ok: r.ok, title: `Re-seated ${dev.name}`, msg: r.msg }); load(); }
      } }))),
    fix('USB power saving', a.usbSuspend === 1 ? 'On. Windows may put a USB sound device or dongle to sleep between sounds.' : 'Off. Windows keeps USB sound devices awake.',
      toggle(a.usbSuspend === 1, async (v) => { const ok = await setUsbSuspend(v); if (ok) load(); return ok; }, 'USB power saving')));

  // Tone
  const toneBtn = (kind, text) => h('button.chip', { type: 'button', 'data-tone': kind, 'aria-pressed': String(tone?.kind === kind), text,
    on: { click: (e) => { const was = tone?.kind === kind; stopTone(); if (!was) { playTone(kind); e.currentTarget.setAttribute('aria-pressed', 'true'); } } } });
  const tones = h('div.panel', { 'data-in': '', vars: { '--d': 4 } },
    h('div.panel__head', null, h('h2.panel__title', { text: 'Test tone' })),
    h('div.chips', null, toneBtn('tone', 'Steady 1 kHz'), toneBtn('noise', 'Pink noise'), toneBtn('sweep', 'Sweep 40 Hz to 16 kHz')),
    h('p.panel__note', { text: 'Quiet on purpose. A steady tone makes a dropout or a crackle easy to hear: any break in it is not in your music.' }));

  // Errors
  const errors = h('div.panel', { 'data-in': '', vars: { '--d': 5 } },
    h('div.panel__head', null, h('h2.panel__title', { text: 'Audio errors, last 7 days' }), label(String(a.eventTotal), true)),
    a.events.length
      ? h('div.stack', { style: { gap: '10px' } }, a.events.map((e) => h('div', null, h('div.item__name', { text: `${e.provider} · event ${e.id} · ${e.count}×` }), h('div.item__meta.selectable', { text: `${e.last} · ${e.message}` }))))
      : h('p.muted.small', { style: { margin: 0 }, text: 'Windows logged no audio errors or warnings in the last 7 days.' }));

  root.replaceChildren(head, h('div.stack', null, devices, h('div.grid.grid--2', null, watch, h('div.stack', null, glitch, tones)), fixes, errors));
}

export function mountAudio(view) { root = view; draw(); }
export function enterAudio() { if (!S.audio && !loading) load(); else draw(); }
export function leaveAudio() { stopWatch(); stopTone(); }
