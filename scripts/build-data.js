// Rebuilds the files in data/, which the app reads and never downloads.
//
//   node scripts/build-data.js <junda.txt> <hanzi-writer-data folder>
//
// characters.json already holds rank, pinyin, meaning, radical, strokes, HSK level
// and traditional forms (hanziDB, CC-CEDICT and OpenCC). This adds `n`, how many
// times each character occurs in Jun Da's corpus, so that coverage is measured
// rather than guessed, and writes strokes.json from hanzi-writer-data.
//
// junda.txt is his "Modern Chinese" list saved as UTF-8:
// lingua.mtsu.edu/chinese-computing/statistics/char/list.php?Which=MO

const fs = require('fs');
const path = require('path');

const [list, strokes] = process.argv.slice(2);
if (!list || !strokes) throw new Error('usage: build-data.js <junda.txt> <hanzi-writer-data folder>');
const DATA = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA, 'characters.json');
const chars = JSON.parse(fs.readFileSync(FILE, 'utf8'));

// rank, character, count, cumulative percentage, …
const counts = new Map();
let total = 0;
for (const m of fs.readFileSync(list, 'utf8').matchAll(/(\d+)\t(\S)\t(\d+)\t([\d.]+)/gu)) {
  counts.set(m[2], Number(m[3])); total += Number(m[3]);
}
if (counts.size < 9000) throw new Error(`the frequency list looks cut short (${counts.size} rows)`);
const missing = chars.filter(c => !counts.has(c.char));
if (missing.length) throw new Error(`no count for ${missing.map(c => c.char).join('')}`);
for (const c of chars) c.n = counts.get(c.char);
fs.writeFileSync(FILE, JSON.stringify(chars));
fs.writeFileSync(path.join(DATA, 'corpus.json'), JSON.stringify({ total }));

const out = {}, without = [];
for (const ch of new Set(chars.flatMap(c => [c.char, ...(c.trad || [])]))) {
  try {
    const { strokes: shapes, medians } = JSON.parse(fs.readFileSync(path.join(strokes, `${ch}.json`), 'utf8'));
    out[ch] = { strokes: shapes, medians };
  } catch { without.push(ch); }
}
fs.writeFileSync(path.join(DATA, 'strokes.json'), JSON.stringify(out));
console.log(`${chars.length} characters, ${total} in the corpus, strokes for ${Object.keys(out).length}, none for ${without.join('') || 'none'}`);
