// Link Check: for headsets that talk to a USB dongle over 2.4 GHz radio. Shows the path the sound takes,
// what else is transmitting next to the dongle, the switches that can help, and a guided listening test.
import { psJson } from './host.js';
import { S, addHistory } from './store.js';
import { h, btn, label, metal, icon, pill, toggle, adminTask } from './ui.js';
import { claudeBtn } from './claude.js';
import { setUsbSuspend, setGlitchLog } from './audio.js';

let root = null, loading = false, pickId = null, test = null, testEl = null, raf = 0, active = false, timer = null;

async function load() {
  if (loading) return;
  loading = true; draw();
  try { S.link = await psJson('link.ps1'); S.linkError = null; } catch (e) { S.linkError = e.message; }
  loading = false; draw();
}

const RADIO = {
  bluetooth: { ic: 'bt', what: 'Bluetooth radio', note: 'Bluetooth hops across the whole 2.4 GHz band, the same air the headset uses.' },
  wifi: { ic: 'wifi', what: 'Wi-Fi adapter', note: 'Wi-Fi on 2.4 GHz is the loudest neighbour a headset dongle can have, even when it is only scanning.' },
  receiver: { ic: 'mouse', what: 'Wireless receiver', note: 'Another 2.4 GHz dongle. It cannot be switched off from here: unplug it for a minute to test it.' },
};

async function setRadio(r, onState) {
  const res = await adminTask(r.name, onState ? 'enable-device' : 'disable-device', { id: r.id }, { quiet: true });
  if (res.cancelled) return false;
  if (res.ok) addHistory({ type: 'fix', ok: true, title: `${r.name} turned ${onState ? 'on' : 'off'}`, msg: 'Link Check.' });
  return res.ok;
}

/* ── The air between headset and dongle ──────────────────────────── */
function air(canvas, noisy) {
  cancelAnimationFrame(raf);
  const g = canvas.getContext('2d');
  let t = 0, last = 0, still = false;
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (!active || document.hidden) return;
    const paused = document.documentElement.classList.contains('paused') || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (paused && still) return;                    // one composed still is enough
    still = paused;
    if (!paused) t += Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, hgt = canvas.clientHeight;
    if (!w) return;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, hgt);
    const mid = hgt / 2;
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      for (let x = 0; x <= w; x += 2) {
        const env = Math.sin((x / w) * Math.PI);                              // quiet at both ends
        let y = Math.sin(x * 0.085 - t * 4.2 + pass * 1.7) * 13 * env;
        // Each neighbouring radio roughens the wave.
        y += noisy * env * 3.2 * Math.sin(x * 0.61 + t * 13 + pass) * Math.sin(x * 0.047 - t * 2.3);
        x ? g.lineTo(x, mid + y) : g.moveTo(x, mid + y);
      }
      g.strokeStyle = pass ? 'rgba(220,220,220,.9)' : 'rgba(128,128,128,.45)';
      g.lineWidth = pass ? 1.5 : 1; g.stroke();
    }
  };
  raf = requestAnimationFrame(frame);
}

/* ── Listening test ──────────────────────────────────────────────── */
const RATE = ['Clean', 'A few cracks', 'Many cracks'];
const glitchCount = async (since) => { try { const r = await psJson('glitch.ps1', ['-Since', since]); return r.enabled ? r.count : null; } catch { return null; } };

function changes(l) {
  const list = [];
  for (const r of l.radios) if (r.state !== 'off' && r.kind !== 'receiver') {
    list.push({ key: r.id, text: `Turn off: ${r.name}`, done: `${r.name} off`, apply: () => setRadio(r, false), undo: () => setRadio(r, true) });
  }
  if (l.usbSuspend === 1) list.push({ key: 'suspend', text: 'Turn off USB power saving', done: 'USB power saving off', apply: () => setUsbSuspend(false), undo: () => setUsbSuspend(true) });
  list.push({ key: 'manual', text: 'Something I change by hand (move the dongle, unplug a receiver)', done: 'your change by hand', apply: async () => true, undo: async () => true, manual: true });
  return list;
}

function countdown(seconds, onDone) {
  clearInterval(timer);
  let left = seconds;
  const el = h('div.timer.metal', { text: `0:${String(left).padStart(2, '0')}` });
  timer = setInterval(() => {
    left--; el.textContent = `0:${String(Math.max(0, left)).padStart(2, '0')}`;
    if (left <= 0) { clearInterval(timer); onDone(); }
  }, 1000);
  return el;
}

function drawTest() {
  if (!testEl || !S.link) return;
  const l = S.link;
  const step = (n, text) => h(`div.step${test && test.step === n ? '.is-now' : test && test.step > n ? '.is-done' : ''}`, null, h('div', { text }));
  const stepsEl = h('div.steps', null, step(1, 'Listen as you normally do, for a minute'), step(2, 'RavenDrive makes one change'), step(3, 'Listen again, the same way'), step(4, 'Compare'));
  let body;
  if (!test) {
    const opts = changes(l);
    const sel = h('select.field', { style: { width: '100%', paddingLeft: '14px' }, 'aria-label': 'What to change' }, opts.map((o) => h('option', { value: o.key, text: o.text })));
    body = [h('p.panel__note', { style: { marginTop: 0 }, text: 'Your ears are the instrument here: the break happens in the air, where the PC cannot hear it. Change one thing at a time and the cause shows itself.' }),
      h('div.row', null, h('div.grow', null, sel), btn('Start the test', { kind: 'metal', small: true, ic: 'play', onClick: () => { test = { step: 1, change: opts.find((o) => o.key === sel.value), t0: new Date().toISOString() }; drawTest(); } }))];
  } else if (test.step === 1 || test.step === 3) {
    const rated = async (v) => {
      clearInterval(timer);
      const g = await glitchCount(test.t0);
      if (test.step === 1) {
        test.base = v; test.baseGlitch = g; test.step = 2; drawTest();
        const ok = await test.change.apply();
        if (!ok) { test = null; drawTest(); return; }
        try { S.link = await psJson('link.ps1'); } catch { /* keep the last reading */ }
        test.step = 3; test.t0 = new Date().toISOString();
        draw();                                     // the radios list changed too
        return;
      }
      test.after = v; test.afterGlitch = g; test.step = 4; finish();
      drawTest();
    };
    const ask = h('div.row', { hidden: true, style: { flexWrap: 'wrap' } }, h('span.muted', { text: 'How was it?' }), RATE.map((r, i) => btn(r, { small: true, onClick: () => rated(i) })));
    const clock = countdown(60, () => { ask.hidden = false; skip.hidden = true; });
    const skip = btn("I've heard enough", { small: true, onClick: () => { clearInterval(timer); ask.hidden = false; skip.hidden = true; } });
    body = [h('div.row', { style: { gap: '24px' } }, clock, h('div.grow', null,
      h('div.item__name', { text: test.step === 1 ? 'Round one: as things are' : `Round two: with ${test.change.done}` }),
      h('div.item__meta', { text: test.change.manual && test.step === 3 ? 'Make your change now, then listen.' : 'Play your music, sit and move the way you usually do.' }))),
      h('div.row', null, skip), ask];
  } else if (test.step === 2) {
    body = [h('p.muted', { text: `Applying: ${test.change.done}...` })];
  } else {
    const better = test.after < test.base, same = test.after === test.base;
    const head = better ? `Better. ${test.change.done[0].toUpperCase() + test.change.done.slice(1)} is part of the cause.` : same ? 'No difference. That was not the cause.' : 'Worse this round, which is most likely chance.';
    const pc = test.baseGlitch == null ? 'Windows\' glitch log is off, so the PC side was not counted. Turn it on above for the next test.'
      : (test.baseGlitch + test.afterGlitch === 0 && test.base + test.after > 0) ? 'Windows logged no glitch inside the PC in either round while you heard cracks. The break is in the air, not in the PC.'
      : `Windows logged ${test.baseGlitch} glitch(es) inside the PC in round one and ${test.afterGlitch} in round two.`;
    body = [metal('h3', head, 'panel__title'), h('p.panel__note', { text: `Round one: ${RATE[test.base].toLowerCase()}. Round two: ${RATE[test.after].toLowerCase()}. ${pc}` }),
      h('div.row', { style: { marginTop: '14px' } },
        btn(better ? 'Keep it' : 'Keep it anyway', { small: true, kind: better ? 'metal' : 'btn', onClick: () => { test = null; drawTest(); } }),
        !test.change.manual && btn('Put it back', { small: true, ic: 'undo', onClick: async () => { await test.change.undo(); test = null; load(); } }),
        btn('Test something else', { small: true, onClick: () => { test = null; drawTest(); } }))];
  }
  testEl.replaceChildren(h('div.panel__head', null, h('h2.panel__title', { text: 'Listening test' }), test && test.step < 4 && btn('Cancel', { small: true, onClick: () => { clearInterval(timer); test = null; drawTest(); } })),
    h('div.grid', { style: { gridTemplateColumns: '300px minmax(0,1fr)', gap: '28px', alignItems: 'start' } }, stepsEl, h('div.stack', { style: { gap: '14px' } }, body)));
}

function finish() {
  const better = test.after < test.base;
  addHistory({ type: 'test', ok: true, title: `Listening test: ${test.change.done}`,
    msg: `Round one: ${RATE[test.base].toLowerCase()}. Round two: ${RATE[test.after].toLowerCase()}. ${better ? 'Better.' : test.after === test.base ? 'No difference.' : 'Worse.'}` });
}

/* ── View ────────────────────────────────────────────────────────── */
function draw() {
  const l = S.link;
  const head = h('div.view__head.on-live', null,
    h('div', null, label('Link Check'), metal('h1', 'Find the break in the air.', 'view__title'),
      h('p.view__lede', { text: 'A dongle headset sends your music over 2.4 GHz radio. Cracks that change when you move are that link dropping, not a driver. This shows what stands in its way.' })),
    h('div.view__actions', null, claudeBtn({ focus: l, kind: 'link', title: 'My wireless headset link' }, 'Ask Claude Code'), btn(loading ? 'Reading...' : 'Refresh', { ic: 'refresh', disabled: loading, onClick: load })));
  if (!l) { root.replaceChildren(head, h('div.panel.empty.selectable', { text: S.linkError ? `Could not read the USB layout: ${S.linkError}` : 'Reading where your dongles sit...' })); return; }
  if (!l.audio.length) { root.replaceChildren(head, h('div.panel.empty', { text: 'No USB sound device is plugged in. Plug the headset dongle in and refresh.' })); return; }

  const wireless = l.audio.filter((a) => a.wireless);
  const dev = l.audio.find((a) => a.id === pickId) || wireless[0] || l.audio[0];
  pickId = dev.id;
  const others = l.radios.filter((r) => r.id.toLowerCase() !== dev.id.toLowerCase());
  const onAir = others.filter((r) => r.state !== 'off').length;
  const hub = dev.chain.find((c) => c.kind === 'hub');
  const port = /Port_#0*(\d+)/.exec(dev.location || '')?.[1];

  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const node = (ic, name, sub) => h('div.node', null, h('div.node__disc', null, icon(ic)), h('div', null, h('div.node__name', { text: name }), h('div.item__meta', { text: sub })));
  const path = h('div.panel', { 'data-in': '' },
    h('div.panel__head', null, h('h2.panel__title', { text: 'The path your music takes' }),
      l.audio.length > 1 && h('div.seg', null, l.audio.map((a) => h('button', { type: 'button', 'aria-pressed': String(a.id === dev.id), text: a.name.replace(/^HyperX /, ''), on: { click: () => { pickId = a.id; draw(); } } })))),
    h('div.path', null,
      node('headset', dev.name, dev.wireless ? 'on your head' : 'wired device'),
      h('div.air', null, canvas, h('div.air__label', null, label(dev.wireless ? `2.4 GHz · ${onAir} other radio${onAir === 1 ? '' : 's'} on` : 'cable', true))),
      node('usb', dev.wireless ? 'Dongle' : 'USB plug', hub ? `on ${hub.name}` : `straight into the PC${port ? ', port ' + port : ''}`),
      h('div.wire'),
      node('pc', 'This PC', 'USB controller')),
    h('div', { style: { height: '22px' } }));
  setTimeout(() => air(canvas, dev.wireless ? onAir : 0), 0);

  // What we can say about where the dongle sits.
  const finds = [];
  const say = (ic, title, text, control) => finds.push(h('div.finding', null, h('div.finding__icon', null, icon(ic)), h('div.grow', null, h('div.finding__title', { text: title }), h('div.finding__text', { text })), control));
  if (dev.wireless) {
    if (dev.onRootHub) say('usb', 'The dongle is plugged straight into the PC', 'The metal case sits between it and your head, and USB 3 ports next to it leak noise at exactly 2.4 GHz. A short USB 2.0 extension cable that puts the dongle on the desk, in sight of the headset, is the fix that usually ends this. RavenDrive cannot see which physical port it is.');
    else if (hub) say('usb', `The dongle is on a hub: ${hub.name}`, 'A hub on the desk is a good place for it, as long as the hub is in sight of the headset and away from other dongles.');
    const near = dev.siblings.filter((s) => others.some((r) => r.name.trim() === s.trim()));
    if (near.length) say('alert', `${dev.onRootHub ? "Also in the PC's own ports" : 'On the same hub'}: ${near.join(', ')}`,
      dev.onRootHub ? 'Another 2.4 GHz transmitter is plugged straight into the PC too. RavenDrive cannot see how far apart the two ports are. If they sit close together they talk over each other: put them on opposite sides of the PC.'
        : 'Another 2.4 GHz transmitter shares the hub with the dongle. Side by side they talk over each other: move one of them away.');
  }
  say('power', 'USB power saving', l.usbSuspend === 1 ? 'On. Windows may put the dongle to sleep in a silence and wake it late.' : 'Off. Windows keeps the dongle awake.',
    toggle(l.usbSuspend === 1, async (v) => { const ok = await setUsbSuspend(v); if (ok) load(); return ok; }, 'USB power saving'));
  say('wave', "Windows' glitch log", l.glitchLog ? 'On. The listening test will tell you whether a crack came from inside the PC or from the air.' : 'Off. Turn it on and the listening test can tell a PC-side glitch from a radio dropout.',
    toggle(l.glitchLog, async (v) => { const ok = await setGlitchLog(v); if (ok) load(); return ok; }, "Windows' glitch log"));

  const radios = h('div.panel', { 'data-in': '', vars: { '--d': 1 } },
    h('div.panel__head', null, h('h2.panel__title', { text: 'What shares the air' }), label(`${onAir} transmitting`, true)),
    others.length ? h('div.stack', { style: { gap: '10px' } }, others.map((r) => {
      const k = RADIO[r.kind];
      return h(`div.radio${r.state === 'off' ? '.is-off' : ''}`, null, h('div.endpoint__icon', null, icon(k.ic)),
        h('div.grow', { style: { minWidth: 0 } }, h('div.item__name.ellipsis', { text: r.name }),
          h('div.item__meta', { text: `${k.what}${r.parent ? ' · on ' + r.parent : ''}${r.state === 'off' ? ' · switched off' : r.state === 'connected' ? ` · connected${r.band ? ' on ' + r.band : ''}` : r.kind === 'wifi' ? ' · on, not connected (still scanning)' : ''}. ${k.note}` })),
        r.kind === 'receiver' ? pill('Unplug to test') : toggle(r.state !== 'off', async (v) => { const ok = await setRadio(r, v); if (ok) load(); return ok; }, r.name));
    })) : h('p.muted.small', { text: 'No other 2.4 GHz radio was found on this PC.' }),
    h('p.small.dim', { style: { margin: '12px 0 0' }, text: 'Only radios plugged into this PC are listed. A Wi-Fi router, a phone or a neighbour on 2.4 GHz also shares this air.' }));

  testEl = h('div.panel', { 'data-in': '', vars: { '--d': 2 } });
  root.replaceChildren(head, h('div.stack', null, path, h('div.grid.grid--2', null, radios, h('div.findings', { style: { marginTop: 0 }, 'data-in': '', vars: { '--d': 1 } }, finds)), testEl));
  drawTest();
}

export function mountLink(view) { root = view; draw(); }
export function enterLink() { active = true; if (!S.link && !loading) load(); else draw(); }
export function leaveLink() { active = false; cancelAnimationFrame(raf); }
