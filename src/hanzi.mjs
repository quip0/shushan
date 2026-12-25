// Everything about the list that can be worked out without a window.

const MARKS = { '\u0304': 1, '\u0301': 2, '\u030c': 3, '\u0300': 4 };

// Which of the four tones a syllable has; 5 is the neutral one.
export function toneOf(pinyin) {
  for (const c of pinyin.normalize('NFD')) if (MARKS[c]) return MARKS[c];
  return 5;
}

// Without tone marks: lǜ becomes lv, which is how it is typed.
export const plain = s => s.normalize('NFD').replace(/u\u0308/g, 'v').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Finds a character in either script. A character that is on the list as itself
// wins over one that only shares its traditional form.
export function indexOf(chars) {
  const index = new Map(chars.map(c => [c.char, c]));
  for (const c of chars) for (const t of c.trad || []) if (!index.has(t)) index.set(t, c);
  return index;
}

// Sorts out pasted text: which listed characters are in it, and which hanzi aren't listed.
export function parse(text, index) {
  const found = new Set(), other = new Set();
  for (const ch of text) {
    if (index.has(ch)) found.add(index.get(ch));
    else if (/\p{Script=Han}/u.test(ch) && ch !== '々' && ch !== '〇') other.add(ch);
  }
  return { found: [...found], other: [...other] };
}

export function search(query, chars, index, limit = 7) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  if (/\p{Script=Han}/u.test(q)) return parse(q, index).found.slice(0, limit);
  if (/^\d+$/.test(q)) return chars[q - 1] ? [chars[q - 1]] : [];
  const m = q.normalize('NFC').match(/^([^\d\s]+)([1-5])$/);       // hao3
  const word = m ? m[1] : q, tone = m ? Number(m[2]) : 0;
  const bare = plain(word).replace(/ü/g, 'v'), marked = bare !== word.replace(/ü/g, 'v');
  const score = c => {
    const p = plain(c.pinyin);
    if (tone) return p === bare && toneOf(c.pinyin) === tone ? 0 : null;
    if (marked) return c.pinyin.normalize('NFC') === word.normalize('NFC') ? 0 : null;
    if (p === bare) return 0;
    const at = c.def.toLowerCase().split(/[^a-z]+/).indexOf(q);
    if (at >= 0) return 1 + Math.min(at, 9) / 10;
    if (q.length > 1 && c.def.toLowerCase().includes(q)) return 3;
    return p.startsWith(bare) ? 4 : null;
  };
  return chars.map(c => [score(c), c]).filter(([s]) => s !== null)
    .sort((a, b) => a[0] - b[0] || a[1].rank - b[1].rank).slice(0, limit).map(([, c]) => c);
}

export const learnt = (chars, progress) => chars.filter(c => progress[c.char]?.status === 'known');

// The share of everyday text, as a percentage, that these characters make up.
export const coverage = (some, total) => some.reduce((sum, c) => sum + c.n, 0) / total * 100;

// Never rounds up to a figure that hasn't been reached.
export const percent = v => (v > 0 && v < 1 ? '<1' : String(Math.floor(v)));

// How the count grew: [{ t, count }], one step for each moment something was learnt.
export function growth(chars, progress) {
  const times = learnt(chars, progress).map(c => progress[c.char].ts).sort((a, b) => a - b);
  const out = [];
  times.forEach((t, i) => { if (out.at(-1)?.t === t) out.at(-1).count = i + 1; else out.push({ t, count: i + 1 }); });
  return out;
}
