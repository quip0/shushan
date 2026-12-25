// Writes a character stroke by stroke. Each stroke's outline is used as a mask,
// and a thick line is drawn along its middle, so it fills in the way a brush would.

const NS = 'http://www.w3.org/2000/svg';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let count = 0;

function make(name, attrs, parent) {
  const el = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.append(el);
  return el;
}

// Fills `svg` with the character and returns a function that writes it again.
export function brush(svg, { strokes, medians }) {
  svg.replaceChildren();
  svg.setAttribute('viewBox', '0 0 1024 1024');
  const defs = make('defs', {}, svg), all = make('g', { transform: 'translate(0 900) scale(1 -1)' }, svg), id = `brush-${count++}`;
  for (const d of strokes) make('path', { d, class: 'under' }, all);
  const lines = strokes.map((d, i) => {
    make('path', { d }, make('clipPath', { id: `${id}-${i}` }, defs));
    const points = medians[i].map(p => p.join(' '));
    return make('path', { d: `M${points.join('L')}`, class: 'stroke', 'clip-path': `url(#${id}-${i})` }, all);
  });
  const write = () => {
    if (calm.matches) return;
    let wait = 120;
    for (const l of lines) {
      for (const a of l.getAnimations()) a.cancel();
      const long = l.getTotalLength() + 130, ms = 130 + long * .42;
      l.style.strokeDasharray = `${long} ${long + 200}`;
      l.animate([{ strokeDashoffset: long + 100 }, { strokeDashoffset: 0 }], { duration: ms, delay: wait, easing: 'cubic-bezier(.4, .1, .4, 1)', fill: 'backwards' });
      wait += ms + 70;
    }
  };
  write();
  return write;
}
