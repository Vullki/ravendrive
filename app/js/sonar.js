// The Sonar: RavenDrive's own background. The whole window is the instrument the dial belongs to.
//
// What is real in it: every blip is one device from the last scan. Its ring is its layer of the PC
// (core in the middle, then storage, display and network, then USB and input, then sound and software).
// A device with an update waiting carries a ring; a device Windows flags pulses. Where a blip sits on
// its ring is only a stable spread, so the chart reads the same every time.
//
// An always-open app should cost almost nothing: plain 2D canvas, about 30 frames a second, nothing
// drawn while the window is hidden, and one still frame when motion is paused or reduced.
import { S, on, statusOf } from './store.js';

const TAU = Math.PI * 2;
const RING0 = 232, STEP = 72;            // the first ring sits just outside the dial
const BEZEL = 4;                         // the ring that carries the degree ticks
const TRAIL = (42 * Math.PI) / 180;      // how far the glow trails behind the sweep line
const REST = TAU / 14, SCAN = TAU / 3.4; // one turn in 14 s at rest, 3.4 s during a scan
const LAYERS = [
  /^(system|processor|computer|firmware|securitydevices)$/i,
  /^(display|monitor|hdc|scsiadapter|diskdrive|volume|volumesnapshot|net)$/i,
  /^(usb|hidclass|keyboard|mouse|bluetooth|ports|wpd|image|camera)$/i,
];                                       // everything else (sound, endpoints, software) is the outer layer

const subs = [];
/** Called every frame with the sweep's angle in degrees (0 = straight up, clockwise). */
export const onSweep = (fn) => subs.push(fn);

function hash(str, salt = 0) {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return (h % 100000) / 100000;
}
const layerOf = (cls) => { const i = LAYERS.findIndex((re) => re.test(cls || '')); return i < 0 ? 3 : i; };

function cloud() {                        // soft blotches the sweep lights up as it passes
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 150; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 10 + rnd() * 30, a = 0.10 + rnd() * 0.34;
    for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {   // wrap, so it tiles
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  return c;
}
function glowSprite() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.18, 'rgba(255,255,255,.42)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return c;
}

export function startSonar(canvas, { isPaused = () => false } = {}) {
  const g = canvas.getContext('2d');
  const layer = document.createElement('canvas'), lg = layer.getContext('2d');
  const glow = glowSprite();
  let pattern = null;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  let W = 0, H = 0, dpr = 1;
  let view = 'scan', scanning = false, dirty = true;
  let cx = 0, cy = 0, placed = false;        // the centre, eased toward its target
  let K = 1;                                 // the rings shrink with the dial in a small window
  let angle = -0.9, speed = REST, show = 1;  // the sweep; `show` fades the blips out away from Scan
  let blips = [], layoutKey = '';
  let last = 0, t = 0;

  function resize() {
    dpr = Math.min(1.5, devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    for (const c of [canvas, layer]) { c.width = Math.max(2, Math.round(W * dpr)); c.height = Math.max(2, Math.round(H * dpr)); }
    pattern = lg.createPattern(cloud.cache || (cloud.cache = cloud()), 'repeat');
    pattern.setTransform(new DOMMatrix().scale(2.6));
    dirty = true;
  }

  /** Where the centre should be: on the dial in Scan, off toward the lower right corner elsewhere. */
  function target() {
    if (view === 'scan') {
      const d = document.querySelector('#view-scan .dial');
      const r = d?.getBoundingClientRect();
      if (r && r.width) {
        const k = Math.min(1, Math.max(0.6, r.width / 360));
        if (k !== K) { K = k; dirty = true; }
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
    }
    return { x: W * 0.94, y: H * 1.02 };
  }

  /** The block of text beside the dial. Blips keep out of it, so nothing ever sits under a headline. */
  function keepOut() {
    const el = document.querySelector('#view-scan .scan > .on-live');
    const d = document.querySelector('#view-scan .dial');
    if (!el || !d) return null;
    const r = el.getBoundingClientRect(), dr = d.getBoundingClientRect();
    if (!r.width || !dr.width) return null;
    const ox = dr.left + dr.width / 2, oy = dr.top + dr.height / 2;
    return { x0: r.left - ox - 26, y0: r.top - oy - 20, x1: r.right - ox + 26, y1: r.bottom - oy + 20 };   // relative to the centre
  }

  function place(id, cls, zone) {
    const lo = RING0 + layerOf(cls) * STEP + 15, hi = lo + STEP - 30;
    let a = 0, r = 0;
    for (let k = 0; k < 14; k++) {
      a = hash(id, k * 31 + 1) * TAU; r = lo + hash(id, k * 31 + 2) * (hi - lo);
      const x = Math.sin(a) * r * K, y = -Math.cos(a) * r * K;
      if (!zone || x < zone.x0 || x > zone.x1 || y < zone.y0 || y > zone.y1) break;
    }
    return { a, r };
  }

  function chart(devices, keep = true) {
    const old = keep ? new Map(blips.map((b) => [b.id, b.b])) : new Map();
    const zone = keepOut();
    blips = devices.map((d) => {
      const st = statusOf(d).kind;
      return { id: d.id, ...place(d.id, d.cls, zone), kind: st === 'update' || st === 'problem' || st === 'off' ? st : 'ok', b: old.get(d.id) ?? 0.25 };
    });
    dirty = true;
  }
  function relayout() {
    const z = keepOut();
    const key = z ? [z.x0, z.y0, z.x1, z.y1].map(Math.round).join() : '';
    if (key !== layoutKey) { layoutKey = key; if (S.scan && !scanning) chart(S.scan.drivers); }
  }

  /* ── Drawing ───────────────────────────────────────────────────── */
  function draw() {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const far = Math.max(Math.hypot(cx, cy), Math.hypot(W - cx, cy), Math.hypot(cx, H - cy), Math.hypot(W - cx, H - cy));

    // Axes, then the rings.
    g.lineWidth = 1;
    g.strokeStyle = 'rgba(255,255,255,.05)';
    g.beginPath(); g.moveTo(0, cy); g.lineTo(W, cy); g.moveTo(cx, 0); g.lineTo(cx, H); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,.022)';
    g.beginPath();
    for (const s of [1, -1]) { g.moveTo(cx - far, cy - far * s); g.lineTo(cx + far, cy + far * s); }
    g.stroke();
    for (let i = 0, r = RING0 * K; r < far; i++, r += STEP * K) {
      g.strokeStyle = i === BEZEL ? 'rgba(255,255,255,.15)' : `rgba(255,255,255,${i < BEZEL ? 0.075 : 0.045})`;
      g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
    }
    const rb = (RING0 + BEZEL * STEP) * K;                       // degree ticks on the bezel ring, like the dial's own
    g.strokeStyle = 'rgba(255,255,255,.20)';
    g.beginPath();
    for (let d = 0; d < 360; d += 5) {
      const a = (d * Math.PI) / 180, len = d % 30 === 0 ? 10 : 4, sx = Math.sin(a), sy = -Math.cos(a);
      g.moveTo(cx + sx * rb, cy + sy * rb); g.lineTo(cx + sx * (rb + len), cy + sy * (rb + len));
    }
    g.stroke();

    // The sweep: a wedge of light trailing the line, with cloud lit up only inside it.
    const edge = angle - Math.PI / 2;                      // canvas angles start at 3 o'clock
    const f = TRAIL / TAU;
    const wedge = (ctx, peak) => {
      const c = ctx.createConicGradient(edge - TRAIL, cx, cy);
      c.addColorStop(0, 'rgba(255,255,255,0)'); c.addColorStop(f * 0.55, `rgba(255,255,255,${peak * 0.22})`);
      c.addColorStop(f, `rgba(255,255,255,${peak})`); c.addColorStop(Math.min(1, f + 0.0006), 'rgba(255,255,255,0)'); c.addColorStop(1, 'rgba(255,255,255,0)');
      return c;
    };
    const calm = 0.3 + 0.7 * show;                         // away from Scan the sweep is quieter: lists are for reading
    g.fillStyle = wedge(g, 0.085 * calm); g.fillRect(0, 0, W, H);
    lg.setTransform(dpr, 0, 0, dpr, 0, 0);
    lg.globalCompositeOperation = 'source-over'; lg.clearRect(0, 0, W, H);
    lg.fillStyle = pattern; lg.fillRect(0, 0, W, H);
    lg.globalCompositeOperation = 'destination-in';
    lg.fillStyle = wedge(lg, 1); lg.fillRect(0, 0, W, H);
    g.globalAlpha = 0.5 * calm; g.drawImage(layer, 0, 0, W, H); g.globalAlpha = 1;

    const ex = Math.cos(edge), ey = Math.sin(edge);
    const line = g.createLinearGradient(cx, cy, cx + ex * far, cy + ey * far);
    line.addColorStop(0, `rgba(255,255,255,${0.62 * calm})`); line.addColorStop(0.55, `rgba(255,255,255,${0.3 * calm})`); line.addColorStop(1, 'rgba(255,255,255,.04)');
    g.strokeStyle = line; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + ex * far, cy + ey * far); g.stroke();

    // The devices.
    if (show > 0.01) {
      for (const b of blips) {
        const x = cx + Math.sin(b.a) * b.r * K, y = cy - Math.cos(b.a) * b.r * K;
        if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
        const lit = b.b;
        if (b.kind === 'ok') {
          const s = 6 + lit * 13;
          g.globalAlpha = show * (0.05 + lit * 0.5); g.drawImage(glow, x - s / 2, y - s / 2, s, s);
          g.globalAlpha = show * (0.22 + lit * 0.7); g.fillStyle = '#DCDCDC'; g.beginPath(); g.arc(x, y, 1.1, 0, TAU); g.fill();
        } else {
          const pulse = b.kind === 'problem' ? 0.5 + 0.5 * Math.sin(t * 3.2) : 0;
          const s = 22 + lit * 34 + pulse * 10;
          g.globalAlpha = show * (b.kind === 'off' ? 0.1 : 0.3 + lit * 0.6); g.drawImage(glow, x - s / 2, y - s / 2, s, s);
          g.globalAlpha = show * (b.kind === 'off' ? 0.28 : 0.45 + lit * 0.5); g.strokeStyle = '#DCDCDC'; g.lineWidth = 1;
          g.beginPath(); g.arc(x, y, 9 + pulse * 5, 0, TAU); g.stroke();
          if (b.kind !== 'off') { g.globalAlpha = show * (0.7 + lit * 0.3); g.fillStyle = '#F2F2F2'; g.beginPath(); g.arc(x, y, 2, 0, TAU); g.fill(); }
        }
      }
      g.globalAlpha = 1;
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || now - last < 32) return;
    const dt = Math.min(0.1, (now - last) / 1000 || 0.033);
    last = now;
    if (!W || canvas.clientWidth !== W || canvas.clientHeight !== H) resize();
    const still = isPaused() || reduced.matches;

    const to = target();
    if (!placed) { cx = to.x; cy = to.y; placed = true; }
    const ease = 1 - Math.exp(-dt * 3.4);
    const moved = Math.abs(to.x - cx) + Math.abs(to.y - cy) > 0.4;
    if (moved) { cx += (to.x - cx) * (still ? 1 : ease); cy += (to.y - cy) * (still ? 1 : ease); dirty = true; }
    const wantShow = view === 'scan' ? 1 : 0;
    if (Math.abs(wantShow - show) > 0.005) { show += (wantShow - show) * (still ? 1 : 1 - Math.exp(-dt * 4)); dirty = true; }
    if (view === 'scan') relayout();

    if (still) {
      if (!dirty) return;
      for (const b of blips) b.b = b.kind === 'ok' ? 0.3 : 0.8;         // a composed still, not a frozen accident
      draw(); dirty = false;
      return;
    }
    t += dt;
    speed += ((scanning ? SCAN : REST) - speed) * (1 - Math.exp(-dt * 2));
    const before = angle;
    angle = (angle + speed * dt) % TAU;
    const step = speed * dt, fade = Math.exp(-dt / 2.4);
    for (const b of blips) {
      const rel = (((b.a - before) % TAU) + TAU) % TAU;                 // has the line just crossed it?
      b.b = rel <= step ? 1 : Math.max(0.08, b.b * fade);
    }
    draw(); dirty = false;
    const deg = (angle * 180) / Math.PI;
    for (const fn of subs) fn(deg, scanning);
  }

  on('scan:start', () => { scanning = true; blips = []; dirty = true; });
  on('scan:shown', (d) => {                                              // a driver was just read: it appears, lit
    const st = d.err && d.err !== 22 ? 'problem' : d.err === 22 ? 'off' : 'ok';
    blips.push({ id: d.id, ...place(d.id, d.cls, keepOut()), kind: st, b: 1 });
  });
  on('scan:done', (scan) => { scanning = false; chart(scan.drivers); });
  on('scan:error', () => { scanning = false; if (S.scan) chart(S.scan.drivers); });

  addEventListener('resize', () => { resize(); layoutKey = ''; if (placed) draw(); });
  resize();
  if (S.scan) chart(S.scan.drivers, false);
  canvas.classList.add('is-on');
  requestAnimationFrame(frame);

  // While motion is paused nothing waits for the next frame: the still is drawn at once.
  const now = () => {
    if (!W || !(isPaused() || reduced.matches)) return;
    const to = target(); cx = to.x; cy = to.y; placed = true; show = view === 'scan' ? 1 : 0;
    draw(); dirty = false;
  };
  return {
    setView(id) { view = id; dirty = true; now(); },
    refresh() { layoutKey = ''; if (S.scan && !scanning) chart(S.scan.drivers); dirty = true; now(); },
    /** Puts the sweep at an angle as if it had just turned there (for stills and for checking the look). */
    jump(deg) {
      angle = (((deg * Math.PI) / 180) % TAU + TAU) % TAU;
      for (const b of blips) { const behind = (((angle - b.a) % TAU) + TAU) % TAU; b.b = Math.max(0.08, Math.exp(-(behind / REST) / 2.4)); }
      dirty = true; now();
    },
  };
}
