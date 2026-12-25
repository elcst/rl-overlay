// Un cas par bug corrigé, joué dans le vrai main.js (voir sim.js) : npm test
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const boot = require('./sim');
const { nextRank } = require('../rank');
const page = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replaceAll('\r\n', '\n');
const ranked = opts => { const o = boot(opts); o.login(); o.search(1440); o.join(); return o; };

test('MMR pas encore mis à jour après une partie : lecture ignorée', () => {
  const o = ranked(); o.start('A'); o.leave('A');
  o.search(1440);
  assert.equal(o.mmr, 1431); assert.equal(o.state.est, true); assert.equal(o.games[0].gain, undefined);
  o.join(); o.play('B', true); o.search(1441);
  assert.equal(o.mmr, 1441); assert.deepEqual(o.games.map(g => g.gain), [undefined, undefined]);
  o.join(); o.play('C', true); o.search(1450);
  assert.equal(o.games[2].gain, 9);
});

test('dossier du jeu lu dans Launch.log', () => {
  const o = boot({ env: { RL_STATS_INI: '' } });
  const game = path.join(path.dirname(o.FILE), 'Jeux é', 'rocketleague'), ini = path.join(game, 'TAGame', 'Config', 'DefaultStatsAPI.ini');
  fs.mkdirSync(path.dirname(ini), { recursive: true }); fs.writeFileSync(ini, 'x');
  o.log(`Init: Base directory: ${game}\\Binaries\\Win64\\`);
  assert.equal(o.api.findStatsIni(), ini);
});

test('partie classée rejointe sans Stats API : avertissement, effacé au menu', () => {
  for (const ini of [undefined, 'PacketSendRate=30\r\nPort=49123\r\n']) {
    const o = boot({ ini }); o.login();
    const refuse = () => o.sockets[0].emit('error', new Error('ECONNREFUSED'));
    refuse(); assert.equal(o.state.warn, null);
    o.join(2); refuse(); assert.equal(o.state.warn, null);   // casual
    o.join(); refuse(); assert.equal(o.state.warn, 'Stats API injoignable');
    o.menu(); refuse(); assert.equal(o.state.warn, null);
  }
});

test('partie quittée comptée quand un ami a lancé la recherche, menu lu avant ou après', () => {
  for (const early of [true, false]) {
    const o = ranked(); o.play('Z', true); o.menu();
    o.join(); o.start('A'); if (early) o.menu(); o.leave('A'); if (!early) o.menu();
    assert.deepEqual(o.results, ['W', 'L quittée']);
    o.play('PRIVEE', true);   // la playlist de la partie quittée ne doit pas servir à la suivante
    assert.equal(o.games.length, 2);
  }
});

test('même partie quittée deux fois : une seule défaite, corrigée si elle est finalement gagnée', () => {
  for (const early of [true, false]) {
    const o = ranked(); o.start('A'); o.leave('A'); o.join();
    o.start('A'); if (early) o.menu(); o.leave('A'); if (!early) o.menu();
    assert.deepEqual(o.results, ['L quittée']);
    o.play('PRIVEE', true); assert.equal(o.games.length, 1);
    o.join(); o.play('A', true);
    assert.deepEqual(o.results, ['W']);
  }
});

test('historique fermé pendant le chargement du jeu', () => {
  const o = boot({ argv: ['--history'] });
  o.app.emit('second-instance', {}, ['x']); o.wins.at(-1).destroy();
  assert.equal(o.quits, 0);
  const seul = boot({ argv: ['--history'] }); seul.wins.at(-1).destroy();
  assert.equal(seul.quits, 1);
});

test('jeu planté en pleine partie : défaite, corrigée si la partie est rejointe', () => {
  const o = ranked(); o.sockets[0].emit('connect'); o.start('A');
  o.sockets[0].emit('close'); o.runTimers();
  assert.deepEqual(o.results, ['L quittée']); assert.equal(o.quits, 1);
  const o2 = boot({ session: JSON.parse(fs.readFileSync(o.FILE, 'utf8')) });   // overlay relancé avec le jeu
  o2.login(); o2.join(); o2.play('A', true);
  assert.deepEqual(o2.results, ['W']);
});

test('jeu fermé avec l’historique ouvert : partie comptée, puis tout se ferme avec l’historique', () => {
  const o = ranked(); o.sockets[0].emit('connect'); o.start('A'); o.api.openHistory();
  o.sockets[0].emit('close'); o.runTimers();
  assert.deepEqual(o.results, ['L quittée']); assert.equal(o.quits, 0);
  o.wins.at(-1).destroy(); o.runTimers();
  assert.equal(o.quits, 1);
});

test('« Pseudo absent du match » : après 5 s seulement, effacé à la fin', () => {
  const o = ranked(), autres = ['a', 'b', 'c', 'd'];
  o.ev('MatchCreated', {}); o.update('A', 0, 0, {}, autres);
  assert.equal(o.state.warn, null);
  o.tick(5000); o.update('A', 0, 0, {}, autres);
  assert.equal(o.state.warn, 'Pseudo absent du match');
  o.leave('A'); assert.equal(o.state.warn, null);
});

test('nouvelle session après une heure de pause, sans relancer le jeu', () => {
  const o = ranked(); o.play('A', true);
  o.tick(30 * 60e3); o.search(1449); assert.equal(o.games.length, 1);   // pause courte
  o.join(); o.play('B', true);
  o.tick(3 * 3600e3); o.search(1460);
  assert.equal(o.api.S.sessions.length, 1);
  assert.deepEqual(o.api.S.sessions[0].games.map(g => g.gain), [9, 11]);
  assert.equal(o.games.length, 0); assert.equal(o.mmr, 1460); assert.equal(o.state.est, false);
  assert.equal(o.api.sess('2v2').startedAt, Math.floor(o.now / 1000) * 1000 + 1);
  o.join(); o.play('C', true); o.search(1470);
  assert.equal(o.games[0].gain, 10);
});

test('but en or ajouté au score, seulement en prolongation à égalité', () => {
  const score = (a, b, game, win) => { const o = ranked(); o.start('A'); o.update('A', a, b, game); o.end('A', win); return [o.games[0].us, o.games[0].them]; };
  assert.deepEqual(score(1, 1, { bOvertime: true }, false), [1, 2]);
  assert.deepEqual(score(2, 1, { bOvertime: true }, true), [2, 1]);
  assert.deepEqual(score(1, 1, {}, true), [1, 1]);
});

test('recherche classée annulée, puis partie locale : non comptée', () => {
  const o = boot(); o.login(); o.search(1440); o.cancel(); o.play('LOCALE', true);
  assert.equal(o.games.length, 0);
});

test('état identique : ni renvoyé à la carte, ni réécrit sur le disque', () => {
  const o = boot(); o.login(); o.search(1440);
  const n = o.sent.filter(a => a[0] === 'state').length; o.api.push();
  assert.equal(o.sent.filter(a => a[0] === 'state').length, n);
  fs.writeFileSync(o.FILE, 'témoin'); o.api.save();
  assert.equal(fs.readFileSync(o.FILE, 'utf8'), 'témoin');
  o.api.S.opacity = .5; o.api.save();
  assert.equal(JSON.parse(fs.readFileSync(o.FILE, 'utf8')).opacity, .5);
});

test('prochain grand rang', () => {
  assert.deepEqual(nextRank('2v2', 1369), { name: 'GC', gap: 66 });
  assert.deepEqual(nextRank('2v2', 1435), { name: 'SSL', gap: 426 });
  assert.equal(nextRank('2v2', 1861), null); assert.equal(nextRank('3v3', 1000), null); assert.equal(nextRank('2v2', null), null);
});

test('historique : ancien gain de 0 et partie suivante affichés comme inconnus, total inchangé', () => {
  const html = page('history.html'), code = html.slice(html.indexOf('function gamesOf('), html.indexOf('function daysOf('));
  const games = [['W', 9], ['L', 0], ['W', -1], ['W', 8]].map(([r, gain], i) => ({ t: i + 1, r, gain }));
  const data = { sessions: [{ mode: '2v2', startMmr: 1000, per: 9, fix: -2, games }] }, copie = structuredClone(data);
  const out = new Function('data', 'seasonStart', code + ';return gamesOf')(data, () => -Infinity)('2v2');
  assert.deepEqual(out.map(g => g.real), [true, false, false, true]);
  assert.equal(out.at(-1).after, 1016); assert.deepEqual(data, copie);
});

test('libellé du pic : toutes saisons', () => assert.match(page('index.html'), /Ton pic de MMR \$\{m\}, toutes saisons/));

test('thème : Dither par défaut (fenêtre plus haute), Classique gardé ; progression vers le rang suivant', () => {
  const o = boot(); o.login(); o.search(1369);
  assert.equal(o.state.theme, 'dither'); assert.deepEqual([o.wins[0].b.width, o.wins[0].b.height], [400, 204]);
  const { name, gap, p } = o.state.next;
  assert.deepEqual([name, gap], ['GC', 66]); assert.ok(p > 0.5 && p < 1, `p=${p}`);
  const c = boot({ session: { name: 'Moi', mode: '2v2', theme: 'classic' } });
  assert.equal(c.state.theme, 'classic'); assert.deepEqual([c.wins[0].b.width, c.wins[0].b.height], [400, 150]);
});

test('pastille de recherche : gardée en jeu libre, fermée par une vraie partie, « Partie trouvée » pas coupée', () => {
  const o = boot(); o.login();
  const pill = () => o.sent.findLast(a => a[0] === 'island')?.[1].state;
  o.search(1440); o.ev('MatchCreated'); o.ev('MatchInitialized');   // jeu libre pendant la file
  assert.equal(pill(), 'searching');
  o.start('A'); assert.equal(pill(), 'none');   // « serveur rejoint » pas encore écrit par le jeu
  o.end('A', true); o.leave('A');
  o.search(1449); o.join(); o.start('B');
  assert.equal(pill(), 'joined');
});

test('sauvegarde : une copie par jour, avant la première écriture, 7 gardées', () => {
  const o = boot(), dir = path.join(path.dirname(o.FILE), 'sauvegardes'), files = () => fs.readdirSync(dir).sort();
  const write = v => { o.api.S.per = v; o.api.save(); };
  const before = fs.readFileSync(o.FILE, 'utf8');
  write(10); write(11);
  assert.equal(files().length, 1); assert.equal(fs.readFileSync(path.join(dir, files()[0]), 'utf8'), before);
  const first = files()[0]; fs.writeFileSync(path.join(dir, 'note.txt'), 'x');
  for (let i = 0; i < 8; i++) { o.tick(864e5); write(20 + i); }
  assert.equal(files().filter(f => f.startsWith('session-')).length, 7);
  assert.ok(!files().includes(first)); assert.ok(files().includes('note.txt'));
});
