// Exécute le vrai main.js avec un faux Electron : aucune fenêtre, aucun réseau, données fictives dans un dossier temporaire.
const fs = require('fs'), os = require('os'), path = require('path'), EventEmitter = require('events');
const { createRequire } = require('module');
const SRC = path.join(__dirname, '..', 'main.js');
const dirs = [];
process.on('exit', () => dirs.forEach(d => fs.rmSync(d, { recursive: true, force: true })));

module.exports = function boot({ session = { name: 'Moi', mode: '2v2', peak: { '2v2': 1500 } }, ini, log = '', argv = [], env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-overlay-test-'));
  dirs.push(dir);
  const LOG = path.join(dir, 'Launch.log'), INI = path.join(dir, 'api.ini'), FILE = path.join(dir, 'session.json');
  fs.writeFileSync(LOG, log);
  if (ini) fs.writeFileSync(INI, ini);
  fs.writeFileSync(FILE, JSON.stringify(session));

  let quits = 0, T = Date.now(), timers = [];
  const sent = [], wins = [], sockets = [];
  const app = Object.assign(new EventEmitter(), {
    commandLine: { appendSwitch() {} }, setPath() {}, getPath: () => dir, requestSingleInstanceLock: () => true,
    whenReady: () => ({ then: f => { app.ready = f; } }), quit() { quits++; },
  });
  class BrowserWindow extends EventEmitter {
    constructor(o) {
      super(); wins.push(this); this.b = { x: o.x || 0, y: o.y || 0, width: o.width, height: o.height };
      this.webContents = Object.assign(new EventEmitter(), { send: (...a) => sent.push(a), setZoomFactor() {}, executeJavaScript: async () => {} });
    }
    isDestroyed() { return !!this.dead; }
    destroy() { this.dead = true; this.emit('closed'); }
    getBounds() { return this.b; }
    getPosition() { return [this.b.x, this.b.y]; }
    isMinimized() { return false; }
  }
  for (const k of ['setAlwaysOnTop', 'setOpacity', 'setIgnoreMouseEvents', 'showInactive', 'show', 'focus', 'removeMenu', 'moveTop', 'loadFile', 'setPosition']) BrowserWindow.prototype[k] = () => {};
  const display = () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } });
  const fakes = {
    electron: {
      app, BrowserWindow, ipcMain: Object.assign(new EventEmitter(), { handle() {} }), Menu: {}, dialog: {}, shell: {}, net: {},
      screen: { getPrimaryDisplay: display, getDisplayMatching: display }, globalShortcut: { register() {}, unregisterAll() {} },
      protocol: { registerSchemesAsPrivileged() {}, handle() {} }, Tray: class extends EventEmitter { setToolTip() {} },
      nativeImage: { createFromPath: () => ({ resize: () => ({}) }) }, crashReporter: { start() {} },
    },
    net: { createConnection: () => { const s = new EventEmitter(); sockets.push(s); return s; } },
    child_process: { execFile: (_c, _a, _o, cb) => cb?.(null, '') },   // tasklist : le jeu ne tourne pas
  };
  const real = createRequire(SRC);
  const req = n => { if (n === 'koffi') throw new Error('absent'); return fakes[n] || real(n); };
  class Clock extends Date { constructor(...a) { a.length ? super(...a) : super(T); } static now() { return T; } }
  const proc = Object.create(process, {
    argv: { value: ['electron', ...argv] },
    env: { value: { RL_USER_DATA: dir, RL_LAUNCH_LOG: LOG, RL_STATS_INI: INI, RL_STATS_PORT: '1', ...env } },
  });
  const api = new Function('require', '__dirname', 'process', 'Date', 'setInterval', 'setTimeout',
    fs.readFileSync(SRC, 'utf8') + ';return { handle, pollLog, push, save, sess, curMmr, openHistory, findStatsIni, get S() { return S; } }')(
    req, path.dirname(SRC), proc, Clock, () => 0, (f, ms) => { timers.push([ms, f]); return 0; });
  app.ready();
  wins[0].emit('ready-to-show');

  const o = {
    api, app, sent, wins, sockets, FILE,
    get quits() { return quits; },
    get now() { return T; },
    tick(ms) { T += ms; },
    runTimers() { const t = timers; timers = []; t.forEach(([, f]) => f()); },
    log(l) { fs.appendFileSync(LOG, l + '\r\n'); api.pollLog(); },
    ev(Event, Data = {}) { api.handle(JSON.stringify({ Event, Data })); },
    get state() { return sent.findLast(a => a[0] === 'state')[1]; },
    get mmr() { return api.curMmr(api.sess('2v2')); },
    get games() { return api.sess('2v2').details; },
    get results() { return o.games.map(g => g.r + (g.left ? ' quittée' : '')); },
    // lignes telles que le jeu les écrit
    login: () => o.log('[1.0] Party: HandleLocalPlayerLoginStatusChanged PlayerName=Moi PlayerID=Epic|0|0 LoginStatus=LS_LoggedIn IsPrimary=True IsInParty=False'),
    search(mmr, playlist = 11) {
      o.log(`[1.0] Matchmaking: Pre-divide PartyLeaderMMR: ${((mmr - 100) / 20).toFixed(4)}`);
      o.log(`[1.0] Matchmaking: StartMatchmaking at ${new Date(T).toISOString().slice(0, 19).replace('T', ' ')} in EU9 for playlists ${playlist} on game server `);
    },
    cancel: () => o.log('[1.0] Matchmaking: OnlineGameMatchmaking_X_0 Searching -> None'),
    join: (playlist = 11) => o.log(`[1.0] JoinGame: StartJoin Reservation=((ServerName="x",Playlist=${playlist},Region="EU"))`),
    menu: () => o.log('[1.0] Log: LoadMap: MENU_Main_p?closed?Name=Moi'),
    // événements de la Stats API
    update(guid, a = 0, b = 0, game = {}, names = ['Moi', 'M1', 'O1', 'O2']) {
      o.ev('UpdateState', {
        MatchGuid: guid, Players: names.map((Name, i) => ({ Name, TeamNum: i < 2 ? 0 : 1, Score: 100 })),
        Game: { Teams: [{ TeamNum: 0, Score: a }, { TeamNum: 1, Score: b }], TimeSeconds: 100, Arena: 'A', ...game },
      });
    },
    start(guid) { o.ev('MatchCreated', { MatchGuid: guid }); o.update(guid); T += 2e5; },
    end(guid, win) { o.ev('MatchEnded', { MatchGuid: guid, WinnerTeamNum: win ? 0 : 1 }); },
    leave(guid) { o.ev('MatchDestroyed', { MatchGuid: guid }); T += 2e4; },
    play(guid, win) { o.start(guid); o.update(guid, win ? 2 : 0, win ? 0 : 2, { TimeSeconds: 0 }); o.end(guid, win); o.leave(guid); },
  };
  return o;
};
