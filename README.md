# Shushan 书山

The 3,000 most common Chinese characters as a mountain, most used at the foot.
Each one you learn is written onto it. Named after 书山有路勤为径: the mountain
of books has a path, and it is diligence. Styled after Commonplace.

Open it with `:shushan` in qcommand, or `npm start`. `npm run app` rebuilds
`/Applications/Shushan.app`; run it again if this folder moves.

- **Written out**: learnt. **Ringed**: learning. **Dust**: not yet. A slow ring marks the next one.
- White at rest. Colour always means tone.
- **Next up** (`n`): click the ones you know. **+**: paste text you can read, in either script.
- **Progress** (`p`): move along the curve to see the mountain as it stood that day.
- `/` finds by character, pinyin (`hao`, `hao3`, `hǎo`), meaning or rank.
- With a character open: `1` learnt, `2` learning, `3` not yet, `s` hear it, arrows to walk the path. ⌘Z undoes the last change.

Progress is in `~/Library/Application Support/Shushan/progress.json`, keyed by the
simplified character. "% of everyday text" is the share of Jun Da's 193.5-million-character
modern Chinese corpus; it counts characters, so it is not the share of words understood.

Data: Jun Da's frequency list, hanziDB, CC-CEDICT (CC BY-SA 4.0), OpenCC (Apache-2.0),
and stroke shapes from Make Me a Hanzi (Arphic Public License).
