import { Mountain, TONES } from './mountain.js';
import { brush } from './brush.js';
import { lens } from './lens.js';
import { morph } from './morph.js';
import { coverage, growth, indexOf, learnt, parse, percent, search, toneOf } from './hanzi.mjs';

const $ = id => document.getElementById(id);
const api = window.shushan;
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') for (const [p, x] of Object.entries(v)) e.style.setProperty(p, x);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  e.append(...kids.filter(x => x != null));
  return e;
};
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const num = n => n.toLocaleString('en');
const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const tone = c => ({ '--c': TONES[toneOf(c.pinyin)] });

const { chars, total, progress: saved, prefs } = await api.load();
let progress = saved, script = prefs.script;
const index = indexOf(chars), byChar = new Map(chars.map(c => [c.char, c]));
const status = c => progress[c.char]?.status || '';
const show = c => (script === 'traditional' ? c.trad?.[0] : null) || c.char;

const map = new Mountain($('map'), chars, { onSelect: id => (id ? openChar(byChar.get(id)) : close()) });
map.heights = Object.fromEntries([500, 1000, 1500, 2000, 2500, 3000].map(n => [n, { text: `${percent(coverage(chars.slice(0, n), total))}% of text` }]));

// ---------- marking ----------

let undo = null, saving = Promise.resolve();
// Changes are saved one after another, and only shown once they are on disk.
function apply(changes) {
  const run = saving.then(async () => { progress = await api.mark(changes); refresh(); });
  saving = run.catch(() => {});
  return run;
}

async function mark(list, to, { say = list.length > 1 } = {}) {
  const ts = Date.now(), before = {}, changes = {};
  for (const c of list) {
    if (status(c) === to) continue;
    before[c.char] = progress[c.char] || null;
    changes[c.char] = to ? { status: to, ts } : null;
  }
  const n = Object.keys(changes).length;
  if (!n) return;
  try { await apply(changes); } catch (err) { console.error(err); return tell('That couldn’t be saved. Nothing was changed.'); }
  undo = before;
  if (say) tell(`${num(n)} ${n === 1 ? 'character' : 'characters'} added. `, el('button', { onclick: takeBack }, 'Undo'));
  else tell();
}

async function takeBack() {
  if (!undo) return;
  const back = undo; undo = null;
  try { await apply(back); tell('Undone.'); } catch (err) { console.error(err); undo = back; tell('That couldn’t be undone. Try again.'); }
}

let quiet;
function tell(...what) {
  clearTimeout(quiet);
  $('status').replaceChildren(...what);
  if (what.length) quiet = setTimeout(() => $('status').replaceChildren(), 12000);
}

// ---------- the count ----------

let shown = 0, counting;
function countTo(n) {
  cancelAnimationFrame(counting);
  if (calm.matches || document.hidden) { shown = n; $('number').textContent = num(n); return; }
  const from = shown, t0 = performance.now(), ms = Math.min(1400, 250 + Math.abs(n - from) * 14);
  const step = t => {
    const k = Math.min(1, Math.max(0, (t - t0) / ms));
    shown = Math.round(from + (n - from) * (1 - (1 - k) ** 3));
    $('number').textContent = num(shown);
    if (k < 1) counting = requestAnimationFrame(step);
  };
  counting = requestAnimationFrame(step);
}

const covers = list => (list.length ? `About ${percent(coverage(list, total))}% of everyday text` : 'Open a character to begin');

const SHAPES = [null, 'M2 5h12', 'M3 13L13 3', 'M2 4l6 9 6-9', 'M3 3l10 10'];
const NAMES = [null, 'first tone', 'second tone', 'third tone', 'fourth tone', 'neutral tone'];
const NS = 'http://www.w3.org/2000/svg';
const toneButtons = [1, 2, 3, 4, 5].map(t => {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(NS, t === 5 ? 'circle' : 'path');
  if (t === 5) { shape.setAttribute('cx', 8); shape.setAttribute('cy', 8); shape.setAttribute('r', 2.2); } else shape.setAttribute('d', SHAPES[t]);
  svg.append(shape);
  const n = el('span');
  // Pointing shows a tone on the mountain; a click keeps it there.
  const b = el('button', {
    style: { '--c': TONES[t] }, 'aria-pressed': 'false',
    onpointerenter: () => map.showTone(t), onpointerleave: () => map.showTone(held), onfocus: () => map.showTone(t), onblur: () => map.showTone(held),
    onclick: () => hold(held === t ? 0 : t),
  }, svg, n);
  $('tones').append(b);
  return { t, b, n };
});
let held = 0;
function hold(t) {
  held = t; map.showTone(t);
  for (const x of toneButtons) { x.b.classList.toggle('on', x.t === t); x.b.setAttribute('aria-pressed', x.t === t); }
}

function refresh() {
  const have = learnt(chars, progress);
  map.setProgress(progress);
  countTo(have.length);
  $('cover').textContent = covers(have);
  for (const [n, h] of Object.entries(map.heights)) h.done = chars.slice(0, n).every(c => status(c) === 'known');
  for (const { t, b, n } of toneButtons) {
    const k = have.filter(c => toneOf(c.pinyin) === t).length;
    n.textContent = num(k); b.setAttribute('aria-label', `${NAMES[t]}, ${k} learnt`); b.title = NAMES[t];
  }
  panel?.update?.();
}

// ---------- panel ----------

let panel = null;        // { kind, char?, update }
function open(what, ...kids) {
  map.showAt(null);
  panel = what;
  const p = $('panel');
  p.replaceChildren(...kids.filter(Boolean));
  [...p.children].forEach((k, i) => k.style.setProperty('--i', i));
  p.classList.remove('enter'); void p.offsetWidth; p.classList.add('enter');
  p.scrollTop = 0; p.hidden = false;
  document.body.classList.add('reading-panel');
  inset();
  map.select(what.char?.char || null);
}
function close() {
  panel = null; $('panel').hidden = true;
  document.body.classList.remove('reading-panel');
  map.showAt(null); map.select(null); inset();
}
function inset() {
  const on = !$('panel').hidden, small = innerWidth <= 760;
  map.setInset({ right: on && !small ? 344 : 0, bottom: on && small ? innerHeight * .52 + 14 : 60 });
}
addEventListener('resize', inset);

const voices = () => speechSynthesis.getVoices().filter(v => v.lang.startsWith('zh'));
speechSynthesis.getVoices();                             // the list loads on first asking
function say(c) {
  const want = script === 'traditional' ? 'zh-TW' : 'zh-CN', all = voices(), local = all.filter(v => v.lang.replace('_', '-') === want);
  const u = new SpeechSynthesisUtterance(show(c));
  u.lang = want; u.rate = .85;
  u.voice = local.find(v => /tingting|meijia/i.test(v.name)) || local[0] || all[0] || null;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

function tile(c, onclick, extra = {}) {
  const b = el('button', { style: tone(c), lang: 'zh', 'aria-label': `${show(c)} ${c.pinyin}, ${c.def}`, onclick, ...extra }, show(c));
  b.paint = () => { b.className = status(c); };
  b.paint();
  return b;
}

function openChar(c) {
  const square = el('button', { id: 'square', style: tone(c), 'aria-label': `Write ${show(c)} again` });
  const other = c.trad && (script === 'traditional' ? [c.char] : c.trad);
  const acts = [['known', 'Learnt'], ['learning', 'Learning'], ['', 'Not yet']].map(([to, text]) => {
    const b = el('button', { onclick: () => mark([c], to) }, text);
    b.to = to; return b;
  });
  const kin = chars.filter(x => x.radical === c.radical && x !== c), few = 18;
  const tiles = kin.map(x => tile(x, () => openChar(x)));
  const grid = el('div', { class: 'tiles' }, ...tiles.slice(0, few));
  const more = kin.length > few && el('button', { class: 'more', onclick: () => { grid.append(...tiles.slice(few)); more.remove(); } }, `Show all ${kin.length}`);
  const tally = el('p', { class: 'soft small' });
  const update = () => {
    for (const b of acts) b.setAttribute('aria-pressed', b.to === status(c));
    for (const t of tiles) t.paint();
    tally.textContent = `${num(kin.filter(x => status(x) === 'known').length)} of ${num(kin.length)} others learnt`;
  };
  update();
  const facts = el('p', { class: 'facts' }, `No. ${num(c.rank)} · ${c.strokes} ${c.strokes === 1 ? 'stroke' : 'strokes'}${c.hsk ? ` · HSK ${c.hsk}` : ''}`);
  if (other) facts.append(script === 'traditional' ? ' · simplified ' : ' · traditional ', el('b', { lang: 'zh' }, other.join(' ')));
  open({ kind: 'char', char: c, update },
    square,
    el('div', { class: 'sound', style: tone(c) }, el('button', { onclick: () => say(c), 'aria-label': `Hear ${c.pinyin}` }, c.pinyin)),
    el('p', { class: 'gist' }, c.def), facts,
    el('div', { class: 'acts' }, ...acts),
    kin.length ? el('section', {}, el('h2', {}, `Same radical, ${c.radical}`), tally, grid, more || null) : null);
  api.strokes(show(c)).then(s => {
    if (panel?.char !== c) return;
    if (!s) { square.append(el('b', { lang: 'zh' }, show(c))); return; }
    const svg = document.createElementNS(NS, 'svg');
    square.append(svg);
    const write = brush(svg, s);
    square.addEventListener('click', write);
  });
}

// The next stretch of the path. A click marks a character learnt, another takes it back.
function openNext() {
  const list = chars.filter(c => status(c) !== 'known').slice(0, 36);
  const read = el('p', { class: 'read soft' });
  const idle = () => read.replaceChildren('Click each one you know.');
  const tell = c => { read.style.setProperty('--c', TONES[toneOf(c.pinyin)]); read.replaceChildren(el('em', {}, c.pinyin), ` ${c.def}`); };
  const tiles = list.map(c => {
    let was = status(c);
    const b = tile(c, () => { if (status(c) === 'known') mark([c], was); else { was = status(c); mark([c], 'known'); } },
      { onpointerenter: () => tell(c), onfocus: () => tell(c), oncontextmenu: () => openChar(c) });
    return b;
  });
  const goal = el('p', { class: 'soft small', style: { 'margin-top': '4px' } });
  const more = el('button', { class: 'more', onclick: openNext }, 'Show the next ones');
  const update = () => {
    for (const t of tiles) t.paint();
    const have = learnt(chars, progress), camp = (Math.floor(have.length / 500) + 1) * 500;
    goal.textContent = have.length >= 3000 ? 'You have reached the top.' : `${num(camp - have.length)} more to reach ${num(camp)}`;
    more.hidden = !list.some(c => status(c) === 'known');
  };
  update(); idle();
  open({ kind: 'next', update }, el('h1', {}, 'Next up'), goal, read,
    list.length ? el('div', { class: 'tiles', onpointerleave: idle }, ...tiles) : null, more,
    list.length ? el('p', { class: 'soft small', style: { 'margin-top': '14px' } }, 'Right-click one to open it.') : null);
}

function curve() {
  const steps = growth(chars, progress);
  if (steps.length < 2) return null;
  const svg = document.createElementNS(NS, 'svg'), W = 282, H = 120;
  svg.id = 'curve'; svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', `Characters learnt over time, now ${steps.at(-1).count}`);
  const t0 = steps[0].t, t1 = Math.max(Date.now(), t0 + 1), most = steps.at(-1).count;
  const x = t => (t - t0) / (t1 - t0) * W, y = n => H - n / most * (H - 6);
  let d = `M0 ${H}`;
  for (const s of steps) d += `H${x(s.t).toFixed(2)}V${y(s.count).toFixed(2)}`;
  d += `H${W}`;
  const shape = (name, attrs) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svg.append(e); return e; };
  shape('path', { d: `${d}V${H}Z`, class: 'area' }); shape('line', { x1: 0, x2: W, y1: H, y2: H, class: 'base' }); shape('path', { d, class: 'line' });
  const now = shape('line', { y1: 0, y2: H, class: 'now', visibility: 'hidden' });
  const left = el('span', {}, day(t0)), right = el('span', {}, `Today, ${num(most)}`);
  // Moving along the curve shows the mountain as it stood on that day.
  svg.addEventListener('pointermove', e => {
    const box = svg.getBoundingClientRect(), k = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)), t = t0 + k * (t1 - t0);
    now.setAttribute('x1', k * W); now.setAttribute('x2', k * W); now.setAttribute('visibility', 'visible');
    left.textContent = day(t); right.textContent = `${num(steps.findLast(s => s.t <= t)?.count || 0)} learnt`;
    map.showAt(t);
  });
  svg.addEventListener('pointerleave', () => { now.setAttribute('visibility', 'hidden'); left.textContent = day(t0); right.textContent = `Today, ${num(most)}`; map.showAt(null); });
  return [svg, el('div', { class: 'ends' }, left, right)];
}

function openProgress() {
  const have = learnt(chars, progress), doing = chars.filter(c => status(c) === 'learning').length;
  const since = Date.now() - 7 * 864e5, week = have.filter(c => progress[c.char].ts >= since).length;
  const bar = (name, list) => {
    const n = list.filter(c => status(c) === 'known').length;
    const light = on => () => map.highlight(on ? list.map(c => c.char) : null);
    return el('button', { class: 'bar', style: { '--v': `${n / list.length * 100}%` }, onpointerenter: light(true), onpointerleave: light(false), onfocus: light(true), onblur: light(false) },
      el('span', {}, name), el('i'), el('span', {}, `${num(n)} / ${num(list.length)}`));
  };
  const bands = [0, 1, 2, 3, 4, 5].map(i => bar(`${num(i * 500 + 1)}–${num((i + 1) * 500)}`, chars.slice(i * 500, (i + 1) * 500)));
  const hsk = [1, 2, 3, 4, 5, 6].map(l => bar(`HSK ${l}`, chars.filter(c => c.hsk === l)));
  const drawn = curve();
  open({ kind: 'progress', update: () => { if (panel?.kind === 'progress') { const at = $('panel').scrollTop; openProgress(); $('panel').classList.remove('enter'); $('panel').scrollTop = at; } } },
    el('p', { class: 'big' }, `${num(have.length)} learnt`),
    el('p', { class: 'soft', style: { 'margin-top': '4px' } }, [have.length ? covers(have) : null, doing ? `${num(doing)} being learnt` : null, `${num(week)} new in the last 7 days`].filter(Boolean).join(' · ')),
    ...(drawn || []),
    el('section', {}, el('h2', { style: { 'margin-bottom': '6px' } }, 'By how common they are'), ...bands),
    el('section', {}, el('h2', { style: { 'margin-bottom': '6px' } }, 'By HSK level'), ...hsk));
}

const toggle = (kind, fn) => () => (panel?.kind === kind ? close() : fn());
$('next-open').onclick = toggle('next', openNext);
$('progress-open').onclick = $('tally').onclick = toggle('progress', openProgress);

// ---------- dock ----------

let mode = null, hits = [], pick = 0;
function dock(to) {
  mode = to;
  $('dock').classList.toggle('open', !!to);
  $('buttons').hidden = !!to; $('find').hidden = to !== 'find'; $('add').hidden = to !== 'add';
  if (to !== 'find') { $('find').value = ''; results([]); }
  if (to === 'find') $('find').focus();
  if (to === 'add') $('text').focus();
  hint(null);
}
$('find-open').onclick = () => dock('find');
$('add-open').onclick = () => dock('add');

function results(list) {
  hits = list; pick = 0;
  $('results').replaceChildren(...list.map((c, i) => el('button', { role: 'option', style: tone(c), tabindex: -1, onpointerenter: () => choose(i), onpointerdown: e => e.preventDefault(), onclick: () => take(c) },
    el('b', { lang: 'zh' }, show(c)), el('em', {}, c.pinyin), el('span', {}, c.def), el('i', {}, num(c.rank)))));
  $('results').hidden = !list.length;
  choose(0);
}
function choose(i) {
  pick = i;
  [...$('results').children].forEach((b, k) => b.setAttribute('aria-selected', k === i));
  map.highlight(hits.length ? hits.map(c => c.char) : null);
}
function take(c) { dock(null); openChar(c); }
$('find').oninput = () => results(search($('find').value, chars, index));
$('find').onkeydown = e => {
  if (e.isComposing) return;                             // still choosing in a Chinese input method
  if (e.key === 'Enter' && hits[pick]) take(hits[pick]);
  else if (e.key === 'ArrowDown' && hits.length) { choose((pick + 1) % hits.length); e.preventDefault(); }
  else if (e.key === 'ArrowUp' && hits.length) { choose((pick + hits.length - 1) % hits.length); e.preventDefault(); }
};

const submit = $('add').querySelector('button');
function preview() {
  const { found, other } = parse($('text').value, index), fresh = found.filter(c => status(c) !== 'known');
  submit.disabled = !fresh.length; submit.textContent = fresh.length ? `Add ${num(fresh.length)}` : 'Add';
  map.highlight(fresh.length ? fresh.map(c => c.char) : null);
  if (!$('text').value.trim()) return tell();
  const parts = [`${num(fresh.length)} new`, `${num(found.length - fresh.length)} already learnt`];
  if (other.length) parts.push(`${num(other.length)} outside the 3,000 (${other.slice(0, 6).join('')}${other.length > 6 ? '…' : ''})`);
  tell(parts.join(', '));
}
$('text').oninput = preview;
$('text').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('add').requestSubmit(); } };
$('add').onsubmit = e => {
  e.preventDefault();
  const fresh = parse($('text').value, index).found.filter(c => status(c) !== 'known');
  if (!fresh.length) return;
  $('text').value = ''; submit.disabled = true; submit.textContent = 'Add';
  map.highlight(null); dock(null); close();
  mark(fresh, 'known', { say: true });
};
function leave() { if (mode === 'add') { map.highlight(null); tell(); } dock(null); }
document.addEventListener('pointerdown', e => { if (mode && !$('dock').contains(e.target) && !(mode === 'add' && $('text').value.trim())) leave(); });

function setScript(to) {
  script = to; map.setScript(to);
  document.documentElement.classList.toggle('traditional', to === 'traditional');
  const b = $('script'), other = to === 'traditional' ? 'simplified' : 'traditional';
  b.textContent = to === 'traditional' ? '繁' : '简';
  b.dataset.tip = `Switch to ${other}`; b.setAttribute('aria-label', `Show ${other} characters`);
  if (panel?.kind === 'char') openChar(panel.char); else if (panel?.kind === 'next') openNext();
}
$('script').onclick = () => { setScript(script === 'traditional' ? 'simplified' : 'traditional'); hint($('script')); api.script(script).catch(console.error); };

function hint(b) {
  const t = $('tip');
  t.classList.toggle('on', !!b);
  if (!b) return;
  t.textContent = b.dataset.tip;
  const r = b.getBoundingClientRect(), d = $('dock').getBoundingClientRect();
  t.style.left = `${Math.min(innerWidth - t.offsetWidth - 8, Math.max(8, r.left + r.width / 2 - t.offsetWidth / 2))}px`; t.style.top = `${d.top - t.offsetHeight - 8}px`;
}
for (const b of $('buttons').children) { b.onpointerenter = b.onfocus = () => hint(b); b.onpointerleave = b.onblur = () => hint(null); }

// ---------- keys ----------

addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (mode) leave(); else if (panel) close(); else if (held) hold(0); else map.fit();
    return;
  }
  if (e.target.matches('input, textarea')) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey) { e.preventDefault(); takeBack(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const c = panel?.char;
  if (e.key === '/') { e.preventDefault(); dock('find'); }
  else if (e.key === 'n') openNext();
  else if (e.key === 'p') openProgress();
  else if (c && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); const to = chars[c.rank - 1 + (e.key === 'ArrowRight' ? 1 : -1)]; if (to) openChar(to); }
  else if (c && e.key === '1') mark([c], 'known');
  else if (c && e.key === '2') mark([c], 'learning');
  else if (c && e.key === '3') mark([c], '');
  else if (c && e.key === 's') say(c);
});

// The light on the window's rim follows the pointer.
addEventListener('pointermove', e => {
  const a = Math.atan2(e.clientY - innerHeight / 2, e.clientX - innerWidth / 2) * 180 / Math.PI + 90, r = $('rim');
  const was = r.angle ?? 225; r.angle = was + ((a - was) % 360 + 540) % 360 - 180;
  r.style.setProperty('--light', `${r.angle}deg`);
});

morph($('dock'), { watch: $('results'), done: lens($('dock'), { bezel: 16, scale: 40 }) });
lens($('panel'));

if (script === 'traditional') setScript(script);
refresh();
