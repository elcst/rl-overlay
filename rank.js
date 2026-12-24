// Rang et division depuis le MMR, avec les seuils de ranks.json (le tier écrit dans le log du jeu est ton
// meilleur rang toutes playlists confondues, donc inutilisable playlist par playlist).
// Début de chaque division = son MMR le plus bas observé : c'est le vrai seuil de montée (à 1309 en 2v2 le jeu
// affiche encore Champion II : Champion III commence à 1315, alors que le plafond de Champion II Div IV est 1305).
// Valeur bruitée (pas plus haute que la précédente) : plafond de la division précédente + 1.
const TABLE = require('./ranks.json');
const RANK_STARTS = Object.fromEntries(Object.keys(TABLE).filter(m => Array.isArray(TABLE[m]?.lows)).map(m => {
  const { lows, caps } = TABLE[m], out = [];
  lows.forEach((v, i) => out.push(i === 0 || v > out[i - 1] ? v : caps[i - 1] + 1));
  return [m, out];
}));
// { t: 1 (Bronze I) … 22 (SSL), d: division 1–4 }, ou null sans table pour ce mode.
function rankOf(mode, mmr) {
  const st = RANK_STARTS[mode];
  if (!st || mmr == null) return null;
  const i = Math.max(0, st.findLastIndex(v => mmr >= v));
  return i >= 84 ? { t: 22, d: 1 } : { t: Math.floor(i / 4) + 1, d: (i % 4) + 1 };
}
// Prochain grand rang (Silver, Gold … GC, SSL) et MMR qui manque, ou null (SSL atteint, mode sans table, MMR inconnu).
const FAMILIES = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Champion', 'GC', 'SSL'];
function nextRank(mode, mmr) {
  const st = RANK_STARTS[mode];
  if (!st || mmr == null) return null;
  const f = FAMILIES.findIndex((_, i) => i > 0 && mmr < st[i * 12]);
  return f < 0 ? null : { name: FAMILIES[f], gap: st[f * 12] - mmr };
}
module.exports = { TABLE, RANK_STARTS, rankOf, nextRank };
