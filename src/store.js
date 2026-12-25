// Reads and changes the progress file: { 的: { status, ts } }, keyed by the
// simplified character whichever script is on screen.

const fs = require('fs');

const good = e => !!e && (e.status === 'known' || e.status === 'learning') && Number.isFinite(e.ts);

// A file that can't be read is moved aside, never written over.
function read(file, known) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (err) { if (err.code === 'ENOENT') return {}; throw err; }
  try {
    const all = JSON.parse(text);
    if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Error('not a progress file');
    return Object.fromEntries(Object.entries(all).filter(([c, e]) => known.has(c) && good(e)).map(([c, { status, ts }]) => [c, { status, ts }]));
  } catch (err) {
    const aside = `${file.replace(/\.json$/, '')}-unreadable-${Date.now()}.json`;
    fs.renameSync(file, aside);
    console.error(`progress: ${err.message}; kept as ${aside}`);
    return {};
  }
}

// `changes` is { 的: entry } to set, or { 的: null } to clear.
function merge(progress, changes, known) {
  const next = { ...progress };
  for (const [c, e] of Object.entries(changes || {})) {
    if (!known.has(c)) continue;
    if (e === null) delete next[c];
    else if (good(e)) next[c] = { status: e.status, ts: e.ts };
  }
  return next;
}

module.exports = { read, merge };
