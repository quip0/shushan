const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { read, merge } = require('../src/store');
const chars = require('../data/characters.json');
const { total } = require('../data/corpus.json');
const lib = import('../src/hanzi.mjs');
const known = new Set(chars.map(c => c.char));
const names = list => list.map(c => c.char).join('');

test('the list is 3,000 characters, most used first', () => {
  assert.equal(chars.length, 3000);
  assert.equal(known.size, 3000);
  chars.forEach((c, i) => { assert.equal(c.rank, i + 1); if (i) assert.ok(c.n <= chars[i - 1].n); });
});

test('coverage matches the figures Jun Da published', async () => {
  const { coverage } = await lib;
  assert.equal(coverage(chars.slice(0, 1), total).toFixed(2), '4.09');
  assert.equal(coverage(chars.slice(0, 5), total).toFixed(2), '9.28');
  assert.equal(coverage([], total), 0);
});

test('tones', async () => {
  const { toneOf, plain } = await lib;
  assert.deepEqual(['mā', 'má', 'mǎ', 'mà', 'ma', 'lǜ', 'nǚ', 'lüè'].map(toneOf), [1, 2, 3, 4, 5, 4, 3, 4]);
  assert.deepEqual(['lǜ', 'hǎo', 'lüè'].map(plain), ['lv', 'hao', 'lve']);
});

test('pasted text is matched in either script, once each', async () => {
  const { parse, indexOf } = await lib;
  const index = indexOf(chars);
  const { found, other } = parse('我们我們, hello! 國 龘', index);
  assert.equal(names(found), '我们国');
  assert.deepEqual(other, ['龘']);
  assert.equal(index.get('后').char, '后');
});

test('search by character, pinyin, tone, meaning and rank', async () => {
  const { search, indexOf } = await lib;
  const index = indexOf(chars), find = q => names(search(q, chars, index));
  assert.equal(find('國'), '国');
  assert.equal(find('3'), '是');
  assert.equal(find('3001'), '');
  assert.equal(find('0'), '');
  assert.ok(find('hao').startsWith('好'));
  assert.ok(find('hǎo').startsWith('好'));
  assert.ok(find('hao3').startsWith('好'));
  assert.ok(!find('hao4').startsWith('好好'));
  assert.ok(find('nü').startsWith('女'));
  assert.ok(find('nv').startsWith('女'));
  assert.ok(find('water').startsWith('水'));
  assert.equal(find('   '), '');
});

test('percentages never claim more than was reached', async () => {
  const { percent } = await lib;
  assert.deepEqual([0, .4, 30.96, 99.99, 100].map(percent), ['0', '<1', '30', '99', '100']);
});

test('growth counts only what is learnt, in order', async () => {
  const { growth } = await lib;
  const p = { 一: { status: 'known', ts: 5 }, 的: { status: 'known', ts: 9 }, 是: { status: 'learning', ts: 1 }, 不: { status: 'known', ts: 9 } };
  assert.deepEqual(growth(chars, p), [{ t: 5, count: 1 }, { t: 9, count: 3 }]);
});

test('changes are checked, and leave the old progress alone', () => {
  const was = { 的: { status: 'known', ts: 1 } };
  const now = merge(was, { 的: null, 一: { status: 'learning', ts: 2 }, 是: { status: 'nonsense', ts: 2 }, X: { status: 'known', ts: 2 } }, known);
  assert.deepEqual(now, { 一: { status: 'learning', ts: 2 } });
  assert.deepEqual(was, { 的: { status: 'known', ts: 1 } });
});

test('an unreadable file is set aside, not lost', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shushan-')), file = path.join(dir, 'progress.json');
  assert.deepEqual(read(file, known), {});
  fs.writeFileSync(file, '{"的":');
  assert.deepEqual(read(file, known), {});
  const [aside] = fs.readdirSync(dir);
  assert.match(aside, /unreadable/);
  assert.equal(fs.readFileSync(path.join(dir, aside), 'utf8'), '{"的":');
  fs.rmSync(dir, { recursive: true });
});
