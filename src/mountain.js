// The mountain: 3,000 characters along one path that winds up from the foot,
// most used first, so that learning them in order is a climb. A learnt character
// is written out, one being learnt is a ring, and the rest are dust until you
// come close enough to read them.
// At rest everything is white. What you touch takes the colour of its tone.

import { toneOf } from './hanzi.mjs';
import { Stamps } from './stamps.js';

const TAU = Math.PI * 2, WHITE = { rgb: [246, 246, 248], tint: 0 };
const SANS = 'system-ui, "PingFang SC", sans-serif';
const FONT = { simplified: '"Songti SC", STSong, serif', traditional: '"Songti TC", "Songti SC", serif' };
export const TONES = [null, '#27dafe', '#02f48e', '#febc23', '#fe54a1', '#b9a2ff'];       // by tone; 5 is neutral
const RGB = TONES.map(h => h && [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)));
const TURNS = 37, WIDE = 300, HIGH = 250;       // the path keeps about one gap between characters both ways
const CAMPS = [500, 1000, 1500, 2000, 2500, 3000];
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const glide = k => 1 - (1 - clamp(k, 0, 1)) ** 3;
const smooth = (v, a, b) => { const x = clamp((v - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const paint = (n, alpha) => `rgba(${[246, 246, 248].map((w, i) => Math.round(w + (n.rgb[i] - w) * n.tint))},${alpha})`;

// Where the path is at height h (0 to 1). Ridges run down the sides.
function at(h) {
  const a = h * TURNS * TAU, low = 1 - h;
  const ridge = 1 + low ** .5 * (.10 * Math.sin(3 * a + .6) + .07 * Math.sin(5 * a + 2 + h * 3) + .03 * Math.sin(11 * a + h * 9));
  const r = WIDE * (.012 + .988 * low ** 1.35) * ridge;
  return { x: r * Math.cos(a), y: HIGH * (.42 - h) , z: r * Math.sin(a), a };
}

// Evenly spaced along the path, however wide the turn.
function path(count) {
  const N = 60000, run = new Float64Array(N + 1);
  let last = at(0);
  for (let i = 1; i <= N; i++) { const p = at(i / N); run[i] = run[i - 1] + Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z); last = p; }
  const out = [], gap = run[N] / (count - 1);
  for (let i = 0, k = 0; k < count; k++) { while (i < N && run[i] < k * gap - 1e-6) i++; out.push(at(i / N)); }
  return { points: out, gap };
}

export class Mountain {
  constructor(canvas, chars, { onSelect }) {
    this.canvas = canvas; this.stamps = new Stamps(canvas, () => this.wake());
    // Lines and words go on plain canvases below and above the characters.
    [this.under, this.over] = ['before', 'after'].map(side => {
      const c = document.createElement('canvas');
      c.className = 'sheet'; c.setAttribute('aria-hidden', 'true'); canvas[side](c);
      return c.getContext('2d');
    });
    this.onSelect = onSelect;
    const { points, gap } = path(chars.length);
    this.gap = gap;
    this.nodes = chars.map((c, i) => {
      const tone = toneOf(c.pinyin);
      return { ...points[i], i, ref: c, id: c.char, text: c.char, tone, rgb: RGB[tone], status: '', on: 0, ring: 0, alpha: 0, tint: 0, halo: 0, pulse: 0, wait: 0, sx: 0, sy: 0, s: 1, depth: 0 };
    });
    this.order = [...this.nodes];                  // far to near, kept from frame to frame
    this.byId = new Map(this.nodes.map(n => [n.id, n]));
    this.kin = Map.groupBy(this.nodes, n => n.ref.radical);
    this.cam = { yaw: 1.2, pitch: .30, x: 0, y: 0, z: 0, zoom: 0, cx: 0, cy: 0 };
    this.goal = { x: 0, y: 0, z: 0, zoom: 1, cx: 0, cy: 0 };
    this.speed = {}; this.pan = { x: 0, y: 0, z: 0 };
    this.scale = 1; this.spin = 0; this.last = 0; this.near = 1; this.campAlpha = 0;
    this.inset = { right: 0, bottom: 60 };
    this.selected = this.hover = this.next = null;
    this.tone = 0; this.matches = null;
    this.until = null;                             // a past moment being looked at
    this.script = 'simplified';
    this.sheets();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.listen();
    document.addEventListener('visibilitychange', () => this.wake());
    this.wake();
  }

  sheets() { this.stamps.write(this.nodes.map(n => n.text), FONT[this.script]); }

  setScript(script) {
    if (script === this.script) return;
    this.script = script;
    for (const n of this.nodes) n.text = script === 'traditional' ? n.ref.trad?.[0] || n.id : n.id;
    this.sheets(); this.wake();
  }

  // Newly learnt characters light up one after another, from the foot upwards.
  setProgress(progress) {
    const first = !this.progress, fresh = [];
    this.progress = progress;
    this.next = null;
    for (const n of this.nodes) {
      const e = progress[n.id], was = n.status;
      n.status = e?.status || ''; n.ts = e?.ts;
      if (!first && n.status === 'known' && was !== 'known') fresh.push(n);
      if (!n.status && !this.next) this.next = n;
    }
    if (!calm.matches) { const step = Math.min(70, 1800 / fresh.length); fresh.forEach((n, i) => { n.pulse = 1; n.wait = i * step; }); }
    this.wake();
  }

  showAt(t) { this.until = t; this.wake(); }
  highlight(ids) { this.matches = ids && new Set(ids); this.wake(); }
  showTone(tone) { this.tone = tone; this.wake(); }

  // ---------- focus and camera ----------

  select(id) {
    const n = this.byId.get(id) || null;
    if (n === this.selected) return;
    if (n) {
      if (!this.selected) this.before = { scale: this.scale, pan: this.pan };
      const face = n.a + Math.PI / 2;                    // turns its side of the mountain towards you
      this.turn = this.cam.yaw + Math.atan2(Math.sin(face - this.cam.yaw), Math.cos(face - this.cam.yaw));
      this.pan = { x: 0, y: 0, z: 0 };
      this.scale = Math.max(this.scale, 4.4);
    } else if (this.before) {                            // closing goes back to the view you came from
      this.scale = this.before.scale; this.pan = this.before.pan; this.before = this.turn = null;
    }
    this.selected = n; this.spin = 0;
    this.frame(); this.wake();
  }

  fit() { this.scale = 1; this.pan = { x: 0, y: 0, z: 0 }; this.frame(); this.wake(); }

  // Zooms about a point on screen, so what is under the pointer stays there.
  zoomAt(x, y, by) {
    const { goal } = this, was = goal.zoom, now = performance.now();
    if (!(now - this.zoomed < 400)) this.near = this.hover?.s || 1.25;
    this.zoomed = now; this.spin = 0;
    this.scale = clamp(this.scale * by, 1, 40);
    this.frame();
    if (this.scale === 1 && !this.selected) this.pan = { x: 0, y: 0, z: 0 };
    else {
      const k = (1 / was - 1 / goal.zoom) / this.near, dx = (x - goal.cx) * k, dy = (y - goal.cy) * k;
      this.pan = { x: this.pan.x + dx * this.cosY + dy * this.sinP * this.sinY, y: this.pan.y + dy * this.cosP, z: this.pan.z + dx * this.sinY - dy * this.sinP * this.cosY };
    }
    this.frame(); this.wake();
  }

  setInset(inset) { Object.assign(this.inset, inset); this.frame(); this.wake(); }

  frame() {
    const w = this.w - this.inset.right, h = this.h - this.inset.bottom, s = this.selected, { pan } = this;
    const all = Math.max(.2, Math.min((w - 110) / (2 * WIDE * 1.18), (h - 70) / (HIGH + WIDE * .72)));
    Object.assign(this.goal, { x: (s?.x || 0) + pan.x, y: (s?.y || 0) + pan.y, z: (s?.z || 0) + pan.z, zoom: all * this.scale, cx: w / 2, cy: h * (s ? .5 : .455) });
  }

  project(p) {
    const { cam } = this, x = p.x - cam.x, y = p.y - cam.y, z = p.z - cam.z;
    const x1 = x * this.cosY + z * this.sinY, z1 = z * this.cosY - x * this.sinY;
    const y2 = y * this.cosP - z1 * this.sinP, z2 = z1 * this.cosP + y * this.sinP;
    const far = WIDE * 3.4, s = far / Math.max(far + z2, far * .25);
    p.sx = cam.cx + x1 * s * cam.zoom; p.sy = cam.cy + y2 * s * cam.zoom; p.s = s;
    // How far round the back it is, about the mountain's own axis: 0 facing you, 1 behind.
    p.depth = clamp((p.z * this.cosY - p.x * this.sinY) / WIDE * .9 + .5, 0, 1);
  }

  resize() {
    this.w = this.canvas.clientWidth; this.h = this.canvas.clientHeight; this.dpr = devicePixelRatio || 1;
    for (const c of [this.canvas, this.under.canvas, this.over.canvas]) { c.width = Math.round(this.w * this.dpr); c.height = Math.round(this.h * this.dpr); }
    this.frame();
    if (!this.cam.zoom) Object.assign(this.cam, this.goal, { zoom: this.goal.zoom * .82 });
    this.wake();
  }

  // ---------- input ----------

  hit(x, y) {
    let best = null, near = Infinity;
    for (const n of this.nodes) {
      if (n.alpha < .1) continue;
      const d = Math.hypot(n.sx - x, n.sy - y);
      if (d > Math.max(9, n.size * .6)) continue;
      const score = d + n.depth * 14 - (n.status ? 3 : 0);    // the near side wins, then what is learnt
      if (score < near) { near = score; best = n; }
    }
    return best;
  }

  listen() {
    const c = this.canvas;
    let down = null;
    c.addEventListener('pointerdown', e => {
      if (e.button) return;
      c.setPointerCapture(e.pointerId);
      down = { x: e.clientX, y: e.clientY, hit: this.hit(e.clientX, e.clientY), moved: false };
      this.spin = 0; this.wake();
    });
    c.addEventListener('pointermove', e => {
      this.pointer = { x: e.clientX, y: e.clientY }; this.wake();
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (!down.moved && Math.hypot(dx, dy) < 4) return;
      down.moved = this.dragging = true; this.hover = this.turn = null;
      const slow = 1 / Math.max(1, this.scale * .45);
      this.cam.yaw -= dx * .006 * slow;
      this.cam.pitch = clamp(this.cam.pitch + dy * .005 * slow, -.15, 1.45);
      this.spin = -dx * .36 * slow;                          // carries on when let go
      down.x = e.clientX; down.y = e.clientY;
    });
    c.addEventListener('pointerup', () => { if (down && !down.moved) this.onSelect(down.hit?.id || null); down = null; this.dragging = false; });
    c.addEventListener('pointercancel', () => { down = null; this.dragging = false; });
    c.addEventListener('pointerleave', () => { this.pointer = null; this.wake(); });
    c.addEventListener('dblclick', e => { if (!this.hit(e.clientX, e.clientY)) this.fit(); });
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? .012 : .003))); }, { passive: false });
  }

  // ---------- drawing ----------

  wake() {
    this.stir = performance.now() + 1500;                // full rate until things have settled
    cancelAnimationFrame(this.raf);
    if (document.hidden) return;
    const step = t => {
      this.raf = requestAnimationFrame(step);
      const busy = t < this.stir || this.dragging || Math.abs(this.spin) > .2;
      if (!busy && !document.hasFocus() && t - this.last < 30) return;       // half rate while it only turns behind other windows
      this.draw(t);
    };
    this.raf = requestAnimationFrame(step);
  }

  draw(t) {
    const { cam, goal, nodes, order, stamps, selected: s } = this;
    const dt = Math.min(60, t - this.last || 16); this.last = t; this.begun ??= t;
    const still = calm.matches, ease = still ? 1 : 1 - Math.exp(-dt / 150);

    if (still || t - this.zoomed < 500) for (const k in goal) { cam[k] += (goal[k] - cam[k]) * ease; this.speed[k] = 0; }
    else {                                               // a damped spring: eases away as well as in
      const w = 2 / 260, x = w * dt, fade = 1 / (1 + x + .48 * x * x + .235 * x * x * x);
      for (const k in goal) {
        const off = cam[k] - goal[k], push = ((this.speed[k] || 0) + w * off) * dt;
        this.speed[k] = ((this.speed[k] || 0) - w * push) * fade;
        cam[k] = goal[k] + (off + push) * fade;
      }
    }
    if (this.turn != null) { cam.yaw += (this.turn - cam.yaw) * (still ? 1 : ease * .6); if (Math.abs(this.turn - cam.yaw) < .002) this.turn = null; }
    const rest = still || s || this.hover || this.matches || this.tone || this.scale > 1.5 ? 0 : .05;
    if (!this.dragging) { this.spin += (rest - this.spin) * (1 - Math.exp(-dt / 500)); cam.yaw += this.spin * dt / 1000; }
    this.cosY = Math.cos(cam.yaw); this.sinY = Math.sin(cam.yaw); this.cosP = Math.cos(cam.pitch); this.sinP = Math.sin(cam.pitch);

    this.hover = this.pointer && !this.dragging ? this.hit(this.pointer.x, this.pointer.y) : null;
    const cursor = this.hover ? 'pointer' : '';
    if (cursor !== this.cursor) this.canvas.style.cursor = this.cursor = cursor;

    const kin = s && this.kin.get(s.ref.radical);
    const cell = this.gap * cam.zoom * .86, age = t - this.begun;
    let moving = false;
    for (const n of nodes) {
      this.project(n);
      const known = n.status === 'known' && !(n.wait > 0) && (this.until === null || n.ts <= this.until);
      const ring = n.status === 'learning' && this.until === null;
      if (n.wait > 0) { n.wait -= dt; moving = true; } else if (n.pulse > 0) { n.pulse = Math.max(0, n.pulse - dt / 1500); moving = true; }

      const called = n === s || n === this.hover || this.matches?.has(n.id) || (this.tone && n.tone === this.tone) || (kin && n.ref.radical === s.ref.radical);
      const focus = this.matches || this.tone || s;
      const back = 1 - .86 * smooth(n.depth, .25, .9);
      let want = (known ? 1 : ring ? .9 : .42) * back;
      if (focus) want = called ? Math.max(known ? 1 : .6, .3) * (.35 + .65 * back) : want * (s ? .5 : .28);
      if (n === s || n === this.hover) want = 1;
      if (this.inset.right && n.sx > this.w - this.inset.right - 8) want *= .12;    // keeps the panel's words clear
      const up = still ? 1 : glide((age - 150 - n.i * .45) / 700);    // builds from the foot when the window opens
      n.alpha += (want * up - n.alpha) * ease;
      n.on += ((known ? 1 : 0) - n.on) * ease;
      n.ring += ((ring ? 1 : 0) - n.ring) * ease;
      const lit = called || (n.pulse > 0 && !(n.wait > 0));
      n.tint += ((lit ? 1 : 0) - n.tint) * (1 - Math.exp(-dt / (lit ? 110 : 1100)));
      n.halo += ((n === s || n === this.hover ? 1 : 0) - n.halo) * ease;
      // Learnt ones stay readable from afar; the rest are only as big as their place on the path.
      const own = cell * n.s;
      n.size = (own + Math.max(0, 12.5 - own) * n.on) * (1 + .35 * n.halo + .5 * (n.wait > 0 ? 0 : n.pulse ** 2));
      if (n === this.hover && n.size < 20) n.size = 20;
      n.lift = still ? 0 : (1 - up) * 30;
    }
    if (moving) this.stir = Math.max(this.stir, t + 300);

    this.clean(this.under); this.clean(this.over);
    this.camps(ease, age);
    if (kin) this.threads(s, kin);

    stamps.begin(this.w, this.h, this.dpr);
    order.sort((a, b) => b.depth - a.depth);
    const top = this.hover !== s && this.hover;
    if (s) this.ready(s);
    if (top) this.ready(top);
    for (let i = order.length - 1; i >= 0; i--) this.ready(order[i]);      // the nearest get their large copies first
    for (const n of order) if (n !== s && n !== top) this.mark(n);
    this.beacon(t);
    if (s) this.mark(s);
    if (top) { this.mark(top); this.label(top); }
    stamps.end();
    if (stamps.waiting) this.stir = Math.max(this.stir, t + 300);
  }

  // Only wiped, and only there at all, when something was drawn on it.
  clean(ctx) {
    if (ctx.used) { ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, this.w, this.h); }
    const show = ctx.used ? '' : 'hidden';
    if (show !== ctx.shown) ctx.canvas.style.visibility = ctx.shown = show;
    ctx.used = false;
  }
  use(ctx) {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.used = true;
    if (ctx.shown) ctx.canvas.style.visibility = ctx.shown = '';
    return ctx;
  }

  ready(n) {
    const { size, alpha } = n, y = n.sy + n.lift;
    n.seen = !(alpha < .015 || n.sx < -size || y < -size || n.sx > this.w + size || y > this.h + size);
    n.large = n.seen ? this.stamps.prepare(n.i, size * 1.07 * this.dpr) : null;
  }

  mark(n) {
    if (!n.seen) return;
    const { stamps } = this, { sx: x, size, alpha } = n, y = n.sy + n.lift;
    // Dust turns into a readable character as you come closer.
    const read = Math.max(n.on, smooth(size, 11, 18)), dust = 1 - read;
    if (dust > .02 && n.ring < .9) stamps.dust(x, y, clamp(size * .085, .65, 1.8), n, alpha * dust * (1 - n.ring));
    if (n.ring > .02) stamps.ring(x, y, Math.max(3, size * .62), 1.1, n, alpha * n.ring * .9);
    if (n.pulse > 0 && !(n.wait > 0)) {
      stamps.bloom(x, y, size + 22, n, n.pulse * .5 * alpha);
      stamps.ring(x, y, size * .7 + 34 * glide(1 - n.pulse), 1.3, n, n.pulse * .7 * alpha);
    }
    if (read < .02) return;
    const ink = alpha * read * (n.on + (1 - n.on) * .5);     // unlearnt ones stay paler even up close
    stamps.glyph(x, y, size * 1.07, n, ink + (alpha - ink) * n.tint * .6, n.large);
  }

  // Threads from the open character to the learnt ones that share its radical.
  threads(s, kin) {
    const ctx = this.use(this.under);
    ctx.lineWidth = 1;
    for (const n of kin) {
      if (n === s || n.on < .5) continue;
      const g = ctx.createLinearGradient(s.sx, s.sy, n.sx, n.sy);
      g.addColorStop(0, paint(s, .5 * s.tint)); g.addColorStop(1, paint(n, .28 * n.alpha));
      ctx.strokeStyle = g; ctx.beginPath(); ctx.moveTo(s.sx, s.sy);
      ctx.quadraticCurveTo((s.sx + n.sx) / 2, Math.min(s.sy, n.sy) - Math.abs(s.sx - n.sx) * .12, n.sx, n.sy); ctx.stroke();
    }
  }

  // A slow ring on the first character not learnt yet: the next step up.
  beacon(t) {
    const n = this.next;
    if (!n || this.until !== null || this.selected || this.matches || this.tone || n.alpha < .05) return;
    const k = calm.matches ? .4 : t / 2600 % 1;
    this.stamps.ring(n.sx, n.sy, n.size * .6 + 2 + 12 * glide(k), 1.2, WHITE, (1 - k) * .8 * (1 - .8 * n.depth));
  }

  // Heights beside the mountain: how many characters lie below, and what they cover.
  camps(ease, age) {
    const show = this.scale < 1.35 && this.goal.zoom > .85 && !this.selected && this.w - this.inset.right > 640 && age > 1300;
    this.campAlpha += ((show ? 1 : 0) - this.campAlpha) * ease;
    if (this.campAlpha < .02 || !this.heights) return;
    const ctx = this.use(this.under);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `12px ${SANS}`;
    for (const c of CAMPS) {
      const n = this.nodes[c - 1], low = 1 - (HIGH * .42 - n.y) / HIGH, r = WIDE * low ** 1.35;
      // The point of that level furthest to the right on screen.
      const p = { x: r * this.cosY, y: n.y, z: r * this.sinY };
      this.project(p);
      const x = p.sx + 26, y = p.sy, a = this.campAlpha, h = this.heights[c];
      ctx.strokeStyle = `rgba(246,246,248,${.3 * a})`; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 20, y); ctx.stroke();
      ctx.fillStyle = `rgba(246,246,248,${(h.done ? .95 : .72) * a})`;
      ctx.fillText(c.toLocaleString('en'), x + 28, y);
      ctx.fillStyle = `rgba(236,236,240,${.55 * a})`;
      if (x + 150 < this.w - this.inset.right) ctx.fillText(h.text, x + 66, y);
    }
  }

  label(n) {
    const ctx = this.use(this.over), gist = n.ref.def.split(/[;,]/)[0].trim(), text = `${n.ref.pinyin}  ${gist.length > 34 ? gist.slice(0, 32) + '…' : gist}`;
    ctx.font = `500 13px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const half = ctx.measureText(text).width / 2 + 10;
    const x = clamp(n.sx, half + 8, this.w - this.inset.right - half - 8), y = n.sy + n.size * .5 + 17;
    ctx.fillStyle = 'rgba(28,28,31,.72)';
    ctx.beginPath(); ctx.roundRect(x - half, y - 12, 2 * half, 24, 12); ctx.fill();
    ctx.fillStyle = 'rgba(246,246,248,.95)'; ctx.fillText(text, x, y);
  }
}
