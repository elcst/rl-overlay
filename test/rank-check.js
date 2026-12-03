// Vérifie les seuils de ranks.json et le calcul de rank.js : node test/rank-check.js
const assert = require('assert');
const { TABLE, RANK_STARTS, rankOf } = require('../rank');
const RANK_CAPS = Object.fromEntries(Object.entries(TABLE).filter(([, t]) => t?.caps).map(([m, t]) => [m, t.caps]));

for (const m of ['1v1', '2v2']) {
  assert.equal(RANK_CAPS[m].length, 84, `${m} : 21 rangs × 4 divisions`);
  assert(RANK_CAPS[m].every((c, i, x) => !i || c > x[i - 1]), `${m} : plafonds croissants`);
  assert(RANK_STARTS[m].length === 85 && RANK_STARTS[m].every((c, i, x) => !i || c > x[i - 1]), `${m} : débuts croissants`);
}
const r = (m, v) => JSON.stringify(rankOf(m, v));
assert.equal(r('2v2', 1202), '{"t":17,"d":1}');   // Champion II Div I (Tracker)
assert.equal(r('1v1', 857), '{"t":13,"d":4}');    // Diamond I Div IV (Tracker)
assert.equal(r('1v1', 768), '{"t":12,"d":2}');    // Platinum III Div II
assert.equal(r('2v2', 1213), '{"t":17,"d":1}');   // plafond inclus
assert.equal(r('2v2', 1214), '{"t":17,"d":2}');
assert.equal(r('2v2', 1309), '{"t":17,"d":4}');   // Champion II en jeu à 1309 (capture du 18/11)
assert.equal(r('2v2', 1315), '{"t":18,"d":1}');   // Champion III à partir de 1315
assert.equal(r('2v2', 1900), '{"t":22,"d":1}');   // SSL
assert.equal(rankOf('3v3', 800), null);           // pas de table
console.log('rangs ok');
