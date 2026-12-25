// RL Overlay : PnL de session Rocket League via la Stats API officielle du jeu.
const { app, BrowserWindow, ipcMain, Menu, screen, globalShortcut, dialog, shell, protocol, net: enet, Tray, nativeImage, crashReporter } = require('electron');
const { pathToFileURL } = require('url');
const os = require('os');
const path = require('path');
const fs = require('fs');
const net = require('net');
const { StringDecoder } = require('string_decoder');
const { execFile } = require('child_process');

const PORT = +process.env.RL_STATS_PORT || 49123;   // Port= dans TAGame\Config\DefaultStatsAPI.ini (RL_STATS_PORT : tests)
const ICON = path.join(__dirname, 'build', 'icon.png');   // icône de l'appli (fenêtres, barre des tâches)
// taille de fenêtre à 100 %, par thème : la carte Dither est plus haute (pastille d'état comprise)
const BASES = { classic: { full: [400, 150], compact: [210, 96] }, dither: { full: [400, 204], compact: [210, 104] } };
const base = () => (BASES[S.theme] || BASES.dither)[S.compact ? 'compact' : 'full'];
const THEMES = [['dither', 'Dither'], ['classic', 'Classique']];
const OPACITIES = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3];
const SCALES = [0.7, 0.85, 1, 1.25, 1.5];
const HIDE_KEY = 'CommandOrControl+Shift+O';

// RL_USER_DATA : dossier de données à part (tests), pour ne jamais toucher au vrai historique.
if (process.env.RL_USER_DATA) app.setPath('userData', path.resolve(process.env.RL_USER_DATA));
// Déjà lancé : on sort tout de suite, avant de lire ou réécrire session.json.
if (!app.requestSingleInstanceLock()) process.exit(0);
// Plantages : on les note dans events.log (et minidump local dans Crashpad) au lieu de disparaître sans trace.
crashReporter.start({ uploadToServer: false });
process.on('uncaughtException', e => trace(`erreur : ${e?.stack || e}`));
process.on('unhandledRejection', e => trace(`promesse rejetée : ${e?.stack || e}`));
app.on('render-process-gone', (_e, wc, d) => { trace(`affichage arrêté : ${d.reason} ${d.exitCode}`); if (win && !win.isDestroyed() && wc === win.webContents) win.reload(); });
app.on('child-process-gone', (_e, d) => trace(`processus ${d.type} arrêté : ${d.reason} ${d.exitCode}`));
app.on('before-quit', () => trace(`fermeture de l'overlay : ${new Error().stack.split('\n').slice(2, 5).map(s => s.trim()).join(' | ')}`));
// Une fenêtre couverte par le jeu doit quand même se dessiner (sinon l'historique reste invisible).
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
// Mémoire (mesuré) : service réseau dans le processus principal (~10 Mo) et tracé des pages par le processeur (~12 Mo).
// L'assemblage reste fait par la carte graphique : la transparence de la carte ne change pas.
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
app.commandLine.appendSwitch('disable-gpu-rasterization');

// ---------- état ----------
const MODES = ['1v1', '2v2', '3v3'];

// Une session en cours par mode : { start, games: ['W'|'L'], details: [...], fix, startedAt }
let S = {
  name: '', per: 9, opacity: 1, x: null, y: null, lastGuid: null,
  scale: 1, compact: false, theme: 'dither', onlyGame: true, side: 'left',   // side : bord de l'écran où la carte est ancrée (anchor)
  showRank: true, rank: {},  // rank : ancien tier lu dans Launch.log (plus utilisé)
  peak: {},                   // pic de vrai MMR par mode
  mode: '2v2',       // mode affiché (détecté automatiquement en début de match)
  cur: {},           // sessions en cours, par mode
  sessions: [],      // sessions terminées (avec leur mode)
};
const FILE = () => path.join(app.getPath('userData'), 'session.json');
const emptySession = () => ({ start: null, games: [], details: [], fix: 0, startedAt: Date.now() });
const sess = (m = S.mode) => (S.cur[m] ||= emptySession());

const BAK = () => FILE().replace(/\.json$/, '.bak.json');
const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
function load() {
  let raw = {};
  try { raw = readJson(FILE()); } catch (e) {
    if (e.code !== 'ENOENT') {
      // fichier illisible : on le met de côté (jamais écrasé) et on repart de la sauvegarde précédente
      try { fs.copyFileSync(FILE(), FILE().replace(/\.json$/, `.corrupt-${Date.now()}.json`)); } catch {}
      try { raw = readJson(BAK()); } catch {}
    }
  }
  // ancien format (une seule session) -> session 2v2
  if (Array.isArray(raw.games)) {
    raw.cur = raw.cur || {};
    raw.cur['2v2'] = { start: raw.start ?? null, games: raw.games, details: raw.details || [], fix: raw.fix || 0, startedAt: raw.startedAt || null };
    for (const k of ['start', 'games', 'details', 'fix', 'startedAt']) delete raw[k];
  }
  Object.assign(S, raw);
  for (const m of Object.keys(S.cur)) {
    const s = S.cur[m];
    s.details ||= []; s.games ||= []; s.fix ||= 0;
    while (s.details.length < s.games.length) s.details.push({ t: null, r: s.games[s.details.length], manual: true });
    if (!s.startedAt) s.startedAt = s.details.find(g => g.t)?.t || Date.now();
  }
  if (!MODES.includes(S.mode)) S.mode = '2v2';
}
// Une copie par jour, avant la première écriture du jour ; les 7 dernières sont gardées, à côté de session.json.
function dailyBackup() {
  try {
    const dir = path.join(path.dirname(FILE()), 'sauvegardes'), f = path.join(dir, `session-${new Date().toLocaleDateString('sv')}.json`);
    if (fs.existsSync(f) || !fs.existsSync(FILE())) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(FILE(), f);
    const old = fs.readdirSync(dir).filter(n => /^session-\d{4}-\d\d-\d\d\.json$/.test(n)).sort().slice(0, -7);
    for (const n of old) fs.unlinkSync(path.join(dir, n));
  } catch (e) { trace(`sauvegarde du jour impossible : ${e.message}`); }
}
// Écriture atomique : fichier temporaire synchronisé sur disque, puis renommage.
// Un plantage en cours d'écriture laisse donc toujours l'ancien session.json intact.
let saved = null;   // dernier contenu écrit : rien à réécrire s'il n'a pas changé
function save() {
  const json = JSON.stringify(S);
  if (json === saved) return;
  try {
    fs.mkdirSync(path.dirname(FILE()), { recursive: true });
    const tmp = FILE() + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, json); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.copyFileSync(FILE(), BAK()); } catch {}
    dailyBackup();
    fs.renameSync(tmp, FILE());
    saved = json;
  } catch (e) { console.error('save', e.message); }   // l'état reste en mémoire, le prochain save réessaie
}
const delta = (s = sess()) => s.games.reduce((a, g) => a + (g === 'W' ? S.per : -S.per), 0) + s.fix;
// Vrai MMR connu (saisi ou lu dans Launch.log) : départ si la session est vide, sinon correction de l'estimation.
function setRealMmr(s, v) {
  if (!s.games.length) { s.start = v; s.fix = 0; }
  else if (s.start == null) s.start = v - delta(s);   // départ inconnu (mode détecté en cours de route)
  else s.fix += v - (s.start + delta(s));
  s.real = s.games.length;   // nombre de parties couvertes par ce vrai MMR : au-delà, c'est une estimation
}


let win = null, histWin = null, connected = false;
// Problèmes qui empêchent d'enregistrer les parties : affichés sur l'overlay.
let apiWarn = null, nameWarn = null;
const warning = () => (!connected && apiWarn) || nameWarn;
let sent = '';   // dernier état envoyé à la carte : pas de nouveau dessin s'il est identique
function push() {
  if (win && !win.isDestroyed()) {
    const s = sess(), mmr = curMmr(s);
    const state = {
      name: S.name, per: S.per, compact: S.compact, theme: S.theme, mode: S.mode, connected,
      start: s.start, games: s.games, fix: s.fix, warn: warning(), est: s.real !== s.games.length,
      rank: S.showRank ? rankOf(S.mode, mmr) : null,
      next: S.showRank ? withProgress(nextRank(S.mode, mmr), mmr) : null,
      peak: S.peak?.[S.mode] ?? null,
      streak: streak(s),
    };
    const json = JSON.stringify(state);
    if (json !== sent) { sent = json; win.webContents.send('state', state); }
  }
  if (histWin && !histWin.isDestroyed()) histWin.webContents.send('history-changed');
}
// Progression (0–1) depuis le début du grand rang actuel jusqu'au suivant : jauge du thème Dither.
function withProgress(n, mmr) {
  if (!n) return n;
  const st = RANK_STARTS[S.mode], to = mmr + n.gap;
  const from = [0, 12, 24, 36, 48, 60, 72].map(i => st[i]).filter(v => v <= mmr).pop() ?? st[0];
  return { ...n, p: to > from ? Math.min(1, Math.max(0, (mmr - from) / (to - from))) : 0 };
}
// Série en cours (« 3W », « 2L »), affichée à partir de 2 résultats identiques d'affilée.
function streak(s) {
  const last = s.games.at(-1);
  let k = 0;
  for (let i = s.games.length - 1; i >= 0 && s.games[i] === last; i--) k++;
  return k >= 2 ? `${k}${last}` : null;
}
const { rankOf, nextRank, RANK_STARTS, TABLE: RANK_TABLE } = require('./rank');   // seuils dans ranks.json
const curMmr = s => (s.start == null ? null : s.start + delta(s));
// Nouveau vrai MMR : met à jour le pic du mode ; renvoie le pic battu (pour l'animation) ou null.
function notePeak(mode, v) {
  S.peak ??= {};
  const old = S.peak[mode];
  // Pic inconnu (jamais saisi) : on ne le devine pas, sinon le premier MMR lu deviendrait un faux pic.
  if (old == null || v <= old) return null;
  S.peak[mode] = v;
  return old;
}
function setMode(m) { if (MODES.includes(m) && m !== S.mode) { S.mode = m; save(); push(); } }
function addGame(r, detail) {
  const m = MODES.includes(detail?.mode) ? detail.mode : S.mode;
  const s = sess(m);
  const before = rankOf(m, curMmr(s));
  s.games.push(r);
  s.details.push(detail || { t: Date.now(), r, mode: m, manual: true });
  S.mode = m;
  save(); push();
  if (win && !win.isDestroyed()) win.webContents.send('pop', { result: r });   // trait de lumière autour de la carte
  island('result', { result: r, text: `${r === 'W' ? '+' : '−'}${S.per}` });   // gain estimé, comme la carte
  // Rang franchi par l'estimation : logo et popup changent tout de suite (le vrai MMR corrigera si besoin).
  popRank(before, rankOf(m, curMmr(s)));
}
function popRank(a, b) {
  if (S.showRank && a && b && a.t !== b.t && win && !win.isDestroyed()) win.webContents.send('pop', { rank: { from: a, to: b } });
}
// Annuler retire le vrai gain de la partie s'il est connu (sinon ±per), pour que la correction du vrai MMR (fix) ne reste pas.
function undoGame() {
  const s = sess(), before = curMmr(s), g = s.details.at(-1), r = s.games.pop();
  s.details.pop();
  if (before != null && r) s.fix += before - (g?.gain ?? (r === 'W' ? S.per : -S.per)) - curMmr(s);
  if (g?.gain != null && s.real === s.games.length + 1) s.real = s.games.length;   // retiré avec son vrai gain : toujours exact
  delete lastReal[S.mode];
  save(); push();
}
function archive(m) {
  const s = S.cur[m];
  if (s && s.games.length) {
    S.sessions.push({ mode: m, startedAt: s.startedAt, startMmr: s.start, per: S.per, fix: s.fix, games: s.details });
  }
}
function newSession(mmr, m = S.mode, real = true) {
  archive(m);
  S.cur[m] = { ...emptySession(), start: mmr, ...(real && { real: 0 }) };
  delete lastReal[m];   // le gain réel se calcule dans la même session
  S.lastGuid = null;
  save(); push();
}
function historyData() {
  const live = MODES.filter(m => S.cur[m] && (S.cur[m].games.length || S.cur[m].start != null))
    .map(m => { const s = S.cur[m]; return { mode: m, startedAt: s.startedAt, startMmr: s.start, per: S.per, fix: s.fix, games: s.details, live: true }; });
  // Rang actuel et pic par mode, pour le bandeau de l'historique.
  const ranks = MODES.map(m => { const mmr = S.cur[m] ? curMmr(S.cur[m]) : null; return { mode: m, mmr, est: !!S.cur[m] && S.cur[m].real !== S.cur[m].games.length, rank: rankOf(m, mmr), peak: S.peak?.[m] ?? null }; })
    .filter(r => r.mmr != null || r.peak != null);
  return { name: S.name, ranks, starts: RANK_STARTS, season: RANK_TABLE.currentSeason || null, sessions: [...S.sessions, ...live].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0)) };
}
function setOpacity(o) {
  S.opacity = Math.min(1, Math.max(0.2, Math.round(o * 100) / 100));
  save();
  applyVisibility();
}
function applyLayout() {
  if (!win || win.isDestroyed()) return;
  const [w, h] = base();
  const sc = S.scale || 1;
  const b = win.getBounds(), nw = Math.ceil(w * sc);
  win.setResizable(true);
  win.setSize(nw, Math.ceil(h * sc));
  win.setResizable(false);
  if (S.side === 'right') win.setPosition(b.x + b.width - nw, b.y);   // carte ancrée à droite : son bord droit ne bouge pas
  win.webContents.setZoomFactor(sc);
  anchor(false);
  push();
}
function setScale(sc) { S.scale = sc; save(); applyLayout(); }
function toggleCompact() { S.compact = !S.compact; save(); applyLayout(); }
function setTheme(t) { if (THEMES.some(([k]) => k === t) && t !== S.theme) { S.theme = t; save(); applyLayout(); } }
// ---------- visibilité ----------
// Invisible = opacité 0 + clics qui passent au travers (hide() se fait réafficher par Windows).
let hidden = false;          // masqué à la main (Ctrl+Maj+O)
let gameFront = true;        // Rocket League est la fenêtre au premier plan
let shownNow = null;
function applyVisibility() {
  if (!win || win.isDestroyed()) return;
  const show = !hidden && (!S.onlyGame || gameFront);
  if (show) {
    win.setOpacity(S.opacity || 1);
    if (shownNow !== true) { win.setIgnoreMouseEvents(false); win.showInactive(); }
  } else if (shownNow !== false) {
    win.setOpacity(0); win.setIgnoreMouseEvents(true);
  }
  shownNow = show;
}
function setHidden(h) { hidden = h; applyVisibility(); }
function toggleHidden() { setHidden(!hidden); }
function toggleOnlyGame() { S.onlyGame = !S.onlyGame; save(); applyVisibility(); }

// Titre de la fenêtre au premier plan (Windows), via koffi. Absent = on se rabat sur la connexion au jeu.
let foregroundTitle = null;
try {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()');
  const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(void *hWnd, _Out_ uint8_t *lpString, int nMaxCount)');
  foregroundTitle = () => {
    const h = GetForegroundWindow();
    if (!h) return '';
    const buf = Buffer.alloc(1024);
    const n = GetWindowTextW(h, buf, 512);
    return buf.toString('utf16le', 0, Math.max(0, n) * 2);
  };
} catch {}
const OWN_TITLE = 'RL Overlay';
function isGameTitle(t) { return /^Rocket League( \(|$)/.test(t); }
function pollForeground() {
  let front;
  if (foregroundTitle) {
    let t = '';
    try { t = foregroundTitle(); } catch {}
    front = isGameTitle(t) || t === OWN_TITLE;
  } else {
    front = connected;
  }
  if (front !== gameFront) { gameFront = front; applyVisibility(); if (front) dismissFound(); }
}
function ask(kind) {
  if (!win) return;
  if (S.compact) { S.compact = false; save(); applyLayout(); }   // la saisie a besoin de place
  hidden = false; gameFront = true; applyVisibility();
  win.focus();
  win.webContents.send('ask', kind, S.mode);
}

// ---------- fenêtre ----------
function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const [bw, bh] = base();
  win = new BrowserWindow({
    icon: ICON,
    width: Math.ceil(bw * (S.scale || 1)), height: Math.ceil(bh * (S.scale || 1)),
    x: S.x ?? wa.x + 8, y: S.y ?? wa.y + 8,
    frame: false, transparent: true, backgroundColor: '#00000000',
    resizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: false, alwaysOnTop: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setOpacity(S.opacity || 1);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(S.scale || 1));
  win.once('ready-to-show', () => {
    win.showInactive();
    pollForeground(); applyVisibility();
    push();
    const first = !S.sessions.length && !Object.values(S.cur).some(s => s.start != null || s.games.length);
    // Avec Launch.log, pseudo et MMR de départ arrivent tout seuls : pas de question.
    if (!launchedForHistory) { if (!S.name) ask('name'); else if (first && !fs.existsSync(launchLog())) ask('start'); }
  });
  // certains jeux repassent devant : on réaffirme régulièrement (inutile tant que la carte est masquée)
  setInterval(() => { if (shownNow && win && !win.isDestroyed()) win.moveTop(); }, 4000);
}

// ---------- messages de l'interface ----------
ipcMain.on('ready', () => { if (win && S.side) win.webContents.send('side', S.side); sent = ''; push(); });
// déplacement : on suit le curseur à l'écran (marche quelle que soit la taille choisie)
let dragFrom = null;
ipcMain.on('drag-start', () => {
  if (!win) return;
  dragFrom = { c: screen.getCursorScreenPoint(), w: win.getPosition() };
});
ipcMain.on('drag', () => {
  if (!win || !dragFrom) return;
  const c = screen.getCursorScreenPoint();
  win.setPosition(dragFrom.w[0] + c.x - dragFrom.c.x, dragFrom.w[1] + c.y - dragFrom.c.y);
});
ipcMain.on('drag-end', () => { dragFrom = null; if (!win) return; [S.x, S.y] = win.getPosition(); anchor(); save(); });

// Côté d'ancrage : la fenêtre est plus large que la carte. Près du bord droit, la carte s'aligne à droite de sa fenêtre
// et s'élargit vers la gauche (saisie du pseudo, avertissement, vrai gain), sinon elle sortirait de l'écran.
// C'est la carte qui est gardée dans l'écran, pas la fenêtre : ses marges transparentes peuvent dépasser, la carte touche le bord.
// flip=false : on ne change pas de côté (la carte a juste changé de taille).
let card = { w: 0, h: 0 };
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
function anchor(flip = true) {
  if (!win || win.isDestroyed() || !card.w) return;
  const sc = S.scale || 1, mx = 16 * sc, my = 12 * sc, cw = card.w * sc, ch = card.h * sc;
  const b = win.getBounds();
  let left = S.side === 'right' ? b.x + b.width - mx - cw : b.x + mx;   // bord gauche de la carte à l'écran
  const wa = screen.getDisplayMatching({ x: left, y: b.y + my, width: cw, height: ch }).workArea;
  left = clamp(left, wa.x, wa.x + wa.width - cw);
  const side = flip ? (left + cw / 2 > wa.x + wa.width / 2 ? 'right' : 'left') : S.side;
  const x = Math.round(side === 'right' ? left + cw + mx - b.width : left - mx);   // même place pour la carte après le changement de côté
  const y = Math.round(clamp(b.y + my, wa.y, wa.y + wa.height - ch) - my);
  if (x !== b.x || y !== b.y) win.setPosition(x, y);
  S.side = side;
  win.webContents.send('side', S.side);
  [S.x, S.y] = win.getPosition(); save();
}
ipcMain.on('card-size', (_e, w, h) => {
  const first = !card.w;
  card = { w: +w || 0, h: +h || 0 };
  anchor(first);   // le côté ne change qu'au démarrage ou en déplaçant la carte
});
ipcMain.on('toggle-compact', toggleCompact);
ipcMain.on('opacity-step', (_e, d) => setOpacity((S.opacity || 1) + d));
ipcMain.on('answer', (_e, kind, raw) => {
  const v = String(raw ?? '').trim();
  const s = sess();
  if (kind === 'name' && v) {
    S.name = v; nameWarn = null; save(); push();
    if (s.start == null && !s.games.length) return ask('start');
  } else if (kind === 'start' && /^\d+$/.test(v)) {
    newSession(+v);
  } else if (kind === 'fix' && /^\d+$/.test(v)) {
    setRealMmr(s, +v); notePeak(S.mode, +v); save(); push();
  } else if (kind === 'peak' && /^\d+$/.test(v)) {
    S.peak ??= {}; S.peak[S.mode] = +v; save(); push();
  }
});
ipcMain.on('menu', () => {
  const s = sess();
  Menu.buildFromTemplate([
    // Avec Launch.log, pas de question : on part du MMR affiché, recalé sur le vrai à la prochaine recherche.
    { label: `Nouvelle session ${S.mode}`, click: () => (fs.existsSync(launchLog()) && s.start != null ? newSession(s.start + delta(s), S.mode, false) : ask('start')) },
    { label: s.start == null ? `Entrer mon MMR ${S.mode}…` : 'Corriger le MMR…', click: () => ask(s.start == null && !s.games.length ? 'start' : 'fix') },
    { label: `Corriger mon pic ${S.mode}… (${S.peak?.[S.mode] ?? 'aucun'})`, click: () => ask('peak') },
    { type: 'separator' },
    { label: '+ Win', click: () => addGame('W') },
    { label: '+ Lose', click: () => addGame('L') },
    { label: 'Annuler la dernière game', enabled: s.games.length > 0, click: undoGame },
    { type: 'separator' },
    {
      label: 'Mode', submenu: MODES.map(m => ({
        label: m, type: 'radio', checked: S.mode === m, click: () => setMode(m),
      })),
    },
    { label: 'Afficher le rang', type: 'checkbox', checked: !!S.showRank, click: () => { S.showRank = !S.showRank; save(); push(); } },
    { label: 'Historique…', click: openHistory },
    // Tracker bloque les programmes (403) : on ouvre ton profil dans ton navigateur, puis « Corriger le MMR » si besoin.
    { label: 'Mon profil Tracker', enabled: !!S.name, click: () => shell.openExternal(`https://rocketleague.tracker.network/rocket-league/profile/epic/${encodeURIComponent(S.name)}/overview`) },
    { type: 'separator' },
    { label: 'Mode réduit', type: 'checkbox', checked: !!S.compact, click: toggleCompact },
    {
      label: 'Thème', submenu: THEMES.map(([k, label]) => ({
        label, type: 'radio', checked: (S.theme || 'dither') === k, click: () => setTheme(k),
      })),
    },
    {
      label: 'Taille', submenu: SCALES.map(sc => ({
        label: `${Math.round(sc * 100)} %`, type: 'radio',
        checked: Math.abs((S.scale || 1) - sc) < 0.01,
        click: () => setScale(sc),
      })),
    },
    {
      label: 'Opacité', submenu: OPACITIES.map(o => ({
        label: `${Math.round(o * 100)} %`, type: 'radio',
        checked: Math.abs((S.opacity || 1) - o) < 0.025,
        click: () => setOpacity(o),
      })),
    },
    { label: 'Afficher seulement en jeu', type: 'checkbox', checked: !!S.onlyGame, click: toggleOnlyGame },
    { label: 'Masquer   (Ctrl+Maj+O)', click: toggleHidden },
    { label: 'Changer de pseudo…', click: () => ask('name') },
    { type: 'separator' },
    { label: 'Fermer', click: () => app.quit() },
  ]).popup({ window: win });
});

// ---------- Stats API (TCP) ----------
let myTeam = null, matchDone = false;

// Journal des événements de partie et des décisions (comptée ou non, et pourquoi) : %APPDATA%\rl-overlay\events.log.
// Au-delà de 1 Mo, l'ancien passe en events.old.log.
function trace(msg) {
  try {
    const f = path.join(app.getPath('userData'), 'events.log');
    try { if (fs.statSync(f).size > 1e6) fs.renameSync(f, f.replace(/\.log$/, '.old.log')); } catch {}
    fs.appendFileSync(f, `${new Date().toISOString()} ${msg}\n`);
  } catch {}
}

// Le jeu envoie des objets JSON à la suite : on les découpe à la main.
function splitObjects(s) {
  const out = []; let depth = 0, inStr = false, esc = false, start = -1, used = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; continue; }
    if (c === '{') { if (depth === 0) start = i; depth++; }
    else if (c === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) { out.push(s.slice(start, i + 1)); used = i + 1; start = -1; }
    }
  }
  return [out, s.slice(used)];
}

// Suivi du match en cours : on garde les dernières stats de chaque joueur
// (même ceux qui quittent avant la fin) pour construire le détail à la fin.
let match = null, playMode = null;   // playMode : mode de la playlist de la partie qui se termine (fromRankedQueue)
const newMatch = () => ({ players: new Map(), teams: {}, time: null, ot: false, arena: '', perTeam: 0, guid: null, absent: null });
const num = v => (typeof v === 'number' && isFinite(v) ? v : 0);

function trackState(d) {
  if (!match) match = newMatch();
  const counts = {};
  for (const p of d.Players || []) {
    if (!p || !p.Name) continue;
    match.players.set(p.Name, {
      name: String(p.Name), team: p.TeamNum,
      score: num(p.Score), goals: num(p.Goals), assists: num(p.Assists), saves: num(p.Saves),
      shots: num(p.Shots), touches: num(p.Touches), demos: num(p.Demos),
    });
    counts[p.TeamNum] = (counts[p.TeamNum] || 0) + 1;
  }
  // On ne compte que quand les deux équipes ont des joueurs : en jeu libre ou en entraînement
  // il n'y a que toi. Le mode ne change pas ici (au chargement il manque des joueurs : un 2v2 passait par 1v1) :
  // il vient de la recherche (Launch.log), sinon de la partie terminée (addGame).
  const full = Object.keys(counts).length >= 2;
  if (full) {
    match.perTeam = Math.max(match.perTeam, ...Object.values(counts));
  }
  const g = d.Game || {};
  for (const t of g.Teams || []) if (t && t.TeamNum != null) match.teams[t.TeamNum] = num(t.Score);
  if (g.TimeSeconds != null) match.time = num(g.TimeSeconds);
  if (g.bOvertime) match.ot = true;
  if (g.Arena) match.arena = String(g.Arena);
  return full;
}

// Le journal du jeu coupe parfois le dernier caractère accentué du pseudo (un octet sur deux) : on compare aussi
// sans les caractères hors ASCII, si un seul joueur correspond, puis on reprend le pseudo exact donné par la partie.
const nameKey = n => String(n || '').trim().toLowerCase();
const nameLoose = n => nameKey(n).replace(/[^ -~]/g, '').trim();
function findMe(players, get = p => p.Name) {
  const all = players || [], key = nameKey(S.name), loose = nameLoose(S.name);
  const exact = all.find(p => nameKey(get(p)) === key);
  if (exact || !loose) return exact || null;
  const near = all.filter(p => nameLoose(get(p)) === loose);
  return near.length === 1 ? near[0] : null;
}

function buildDetail(r) {
  const m = match || newMatch();
  const all = [...m.players.values()];
  const me = findMe(all, p => p.name);
  const strip = ({ team, ...p }) => p;
  const winners = all.filter(p => p.team === (r === 'W' ? myTeam : 1 - myTeam));
  const mvp = r === 'W' && me && winners.every(p => p.score <= me.score);
  return {
    t: Date.now(), r, guid: m.guid,
    // playlist de la recherche/du serveur d'abord : quitter au chargement, il manque des joueurs (2v2 vu comme 1v1)
    mode: playMode || (m.perTeam ? `${m.perTeam}v${m.perTeam}` : null),
    us: m.teams[myTeam] ?? null, them: m.teams[1 - myTeam] ?? null,
    ot: m.ot, ff: !m.ot && m.time != null && m.time > 0,
    arena: m.arena, mvp: !!mvp,
    me: me ? strip(me) : null,
    mates: all.filter(p => p.team === myTeam && p !== me).map(strip),
    opps: all.filter(p => p.team !== myTeam).map(strip),
  };
}

// ---------- Launch.log : vrai MMR et playlist à chaque recherche de partie ----------
// Le jeu y écrit « Pre-divide PartyLeaderMMR: 55.0508 » puis « StartMatchmaking at <UTC> ... for playlists 11 ».
// MMR affiché = mu × 20 + 100 (vérifié sur tes sessions). Une partie par recherche : la suivante la consomme.
// En groupe, c'est le MMR du chef (membre 0) : ignoré si ce n'est pas toi.
const RANKED_PLAYLISTS = { 10: '1v1', 11: '2v2', 13: '3v3' };
const launchLog = () => process.env.RL_LAUNCH_LOG || path.join(app.getPath('documents'), 'My Games', 'Rocket League', 'TAGame', 'Logs', 'Launch.log');
let log = { pos: 0, rest: '', mu: null, seen: false };   // seen : le log de cette session de jeu contient des recherches
let queue = null;                                        // dernière recherche pas encore consommée par une partie
// Pastille d'état sous la carte (recherche ranked, partie trouvée, résultat). Pas pendant la première lecture
// du log au démarrage : ces lignes-là sont anciennes.
let logPrimed = false;
let pill = null;   // dernier état envoyé
function island(state, o = {}) { pill = state; if (win && !win.isDestroyed()) win.webContents.send('island', { state, ...o }); }

function pollLog() {
  let size;
  const live = logPrimed; logPrimed = true;
  try { size = fs.statSync(launchLog()).size; } catch { return; }
  if (size < log.pos) log = { pos: 0, rest: '', mu: null, seen: false };   // jeu relancé : nouveau fichier
  if (size === log.pos) return;
  const buf = Buffer.alloc(size - log.pos);
  try {
    const fd = fs.openSync(launchLog(), 'r');
    try { fs.readSync(fd, buf, 0, buf.length, log.pos); } finally { fs.closeSync(fd); }
  } catch { return; }
  log.pos = size;
  const lines = (log.rest + buf.toString('latin1')).split(/\r?\n/);
  log.rest = lines.pop();
  for (const l of lines) {
    let m;
    if ((m = l.match(/Pre-divide PartyLeaderMMR: ([\d.]+)/))) log.mu = +m[1];
    else if ((m = l.match(/HandleLocalPlayerLoginStatusChanged PlayerName=(.+?) PlayerID=(\S+) .*LoginStatus=LS_LoggedIn IsPrimary=True/))) {
      log.me = log.leader = m[2]; onLogin(m[1]); newSessionAfterBreak();
    }
    else if ((m = l.match(/HandleLobbyMemberStatusUpdate .*MemberIndex=0 MemberID=(\S+)/))) log.leader = m[1];
    else if (l.includes('Party Time out occurred')) log.leader = log.me;
    // Recherche annulée (une partie trouvée passe, elle, par « Searching -> Joining ») : plus rien en attente.
    else if (/OnlineGameMatchmaking_X_\d+ (Searching|PingRegions) -> None/.test(l)) { queue = null; if (!match?.full) log.join = null; if (live) island('none'); }
    else if ((m = l.match(/Init: Base directory: (.+?)[\\/]+Binaries[\\/]/))) { gameBase = fromLog(m[1]); statsIni = null; }
    // Dernière carte chargée : une rediffusion (GameInfo_Replay_TA) rejoue un match, elle ne doit pas être comptée.
    // Retour au menu ou au jeu libre (hors transition vers un serveur) : la partie rejointe est finie.
    else if (l.includes('LoadMap: ')) {
      log.replay = l.includes('GameInfo_Replay_TA');
      if (/MENU_|GameTags=Freeplay/.test(l) && !l.includes('JoinGameTransition')) {
        // Menu lu avant le MatchDestroyed d'une partie quittée : il a encore besoin de la playlist, il l'effacera.
        if (match?.full && !matchDone) log.left = log.join; else log.join = null;
      }
    }
    // Serveur rejoint, avec sa playlist : écrit pour chaque membre du groupe, alors que StartMatchmaking
    // n'apparaît que chez celui qui lance la recherche.
    else if ((m = l.match(/JoinGame: StartJoin Reservation=\(\(.*?Playlist=(\d+)/))) {
      log.join = { id: +m[1], ranked: !!RANKED_PLAYLISTS[+m[1]] };
      trace(`log : serveur rejoint, playlist ${m[1]}${log.join.ranked ? ' (ranked)' : ''}`);
      if (live) island(log.join.ranked ? 'joined' : 'none', { mode: RANKED_PLAYLISTS[+m[1]] });
    }
    else if ((m = l.match(/Matchmaking: StartMatchmaking at (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d) .* for playlists ([\d,]+)/))) {
      const ids = m[2].split(',').map(Number);
      const one = ids.length === 1 ? RANKED_PLAYLISTS[ids[0]] : null;
      const mine = !log.me || log.leader === log.me;   // sinon MMR d'un coéquipier chef de groupe
      trace(`log : recherche playlists ${m[2]}${mine ? '' : ' (lancée par le chef du groupe)'}`);
      onQueue({
        t: Date.parse(m[1].replace(' ', 'T') + 'Z'),
        ranked: ids.every(i => RANKED_PLAYLISTS[i]),
        mode: one, mmr: mine && one && log.mu != null ? Math.round(log.mu * 20 + 100) : null,
      });
      log.mu = null; log.seen = true;
      if (live) island(ids.every(i => RANKED_PLAYLISTS[i]) ? 'searching' : 'none', { mode: one });
    }
  }
}
// Pseudo du compte connecté, écrit par le jeu à chaque connexion : il remplace le pseudo saisi.
// Lancement du jeu (ligne de connexion du log) ou recherche classée : après plus d'une heure sans partie, nouvelle
// session dans chaque mode, partie du MMR affiché (recalé sur le vrai à la prochaine recherche). at : heure de la recherche.
const BREAK = 3600e3;
function newSessionAfterBreak(at) {
  for (const m of MODES) {
    const s = S.cur[m];
    if (!s?.games.length) continue;
    const last = Math.max(...s.details.map(g => g.t || 0));
    if ((at ?? Date.now()) - last <= BREAK) continue;
    newSession(curMmr(s), m, s.real === s.games.length);
    if (at) { S.cur[m].startedAt = at + MODES.indexOf(m); save(); }   // + 0 à 2 ms : l'heure de début identifie la session
  }
}
// Le log est lu en latin1, mais un pseudo ou un chemin peut être en UTF-8.
function fromLog(raw) {
  const utf8 = Buffer.from(raw, 'latin1').toString('utf8');
  return utf8.includes('�') ? raw : utf8;
}
function onLogin(raw) {
  const name = fromLog(raw).trim();
  if (!name || name === S.name) return;
  // même pseudo, mais le log en a abîmé un caractère : on garde celui, exact, déjà repris d'une partie
  if (nameLoose(name) === nameLoose(S.name) && name.length <= S.name.length && /[^ -~]/.test(S.name)) return;
  S.name = name; nameWarn = null;
  save(); push();
}
let lastReal = {};   // dernier vrai MMR lu par mode, et le nombre de parties de la session à ce moment
function onQueue(q) {
  // Même une recherche déjà consommée donne un vrai MMR : bon pour le pic.
  if (q.mode && q.mmr != null) q.peakBeaten = notePeak(q.mode, q.mmr);
  // Recherche antérieure à la dernière partie enregistrée : déjà consommée (ex. relecture du log au démarrage).
  const lastGame = Math.max(0, ...Object.values(S.cur).flatMap(s => s.details.map(g => g.t || 0)));
  if (!(q.t + 1000 > lastGame)) { queue = null; save(); push(); return; }   // l'heure du log est à la seconde près
  queue = q;
  if (!q.mode) { if (q.ranked) newSessionAfterBreak(q.t); return; }
  S.mode = q.mode;
  const s = sess(q.mode);
  const pop = {};
  const prev = lastReal[q.mode], one = !!prev && s.games.length === prev.n + 1;   // exactement une partie depuis la dernière lecture
  // MMR identique après une partie : le serveur ne l'a pas encore mis à jour, on garde l'estimation.
  const fresh = q.mmr != null && !(one && q.mmr === prev.mmr);
  if (fresh) {
    if (one) pop.gain = q.mmr - prev.mmr;
    // Enregistré sur la partie (champ optionnel) : l'historique affiche le vrai gain au lieu de ±per.
    if (pop.gain != null && s.details.length) s.details.at(-1).gain = pop.gain;
    lastReal[q.mode] = { mmr: q.mmr, n: s.games.length };
    // Rang du vrai MMR précédent (l'estimation a pu franchir le seuil avant lui).
    const before = rankOf(q.mode, curMmr(s));   // rang affiché (estimation comprise)
    // MMR saisi à la main après cette recherche : il prime.
    if (s.start == null || q.t > (s.startedAt || 0)) setRealMmr(s, q.mmr);
    const after = rankOf(q.mode, q.mmr);
    // Le vrai MMR ne déclenche un popup que s'il contredit le rang déjà affiché par l'estimation.
    if (S.showRank && before && after && before.t !== after.t) pop.rank = { from: before, to: after };
    // notePeak a déjà enregistré ce MMR : le pic battu, c'est l'ancien s'il était plus bas.
    if (q.peakBeaten != null) pop.peak = { mmr: q.mmr, old: q.peakBeaten, rank: after };
  }
  // Après le vrai MMR : la dernière partie d'avant la pause garde son vrai gain, la nouvelle session part du bon MMR.
  newSessionAfterBreak(q.t);
  if (fresh) lastReal[q.mode] ??= { mmr: q.mmr, n: 0 };
  save(); push();
  if ((pop.gain != null || pop.rank || pop.peak) && win && !win.isDestroyed()) win.webContents.send('pop', pop);
}
// La partie qui se termine vient-elle d'une recherche ranked 1v1/2v2/3v3 ?
// Sans recherche dans le log (log absent, format changé) on compte comme avant.
// La playlist du serveur rejoint prime : elle est connue même quand un autre membre du groupe a lancé la recherche.
function fromRankedQueue() {
  pollLog();
  if (log.replay) { trace('partie ignorée : rediffusion'); return false; }   // la recherche reste en attente
  const q = queue, j = log.join; queue = null; log.join = null;
  const ok = j ? j.ranked : !log.seen || !!q?.ranked;
  playMode = ok ? (j ? RANKED_PLAYLISTS[j.id] : q?.mode) || null : null;
  trace(`playlist ${j ? `rejointe ${j.id}` : q ? `recherchée ${q.mode || 'non ranked'}` : log.seen ? 'inconnue' : 'sans log'} : ${ok ? 'comptée' : 'ignorée'}`);
  return ok;
}

// Partie trouvée alors que tu es sur une autre fenêtre : bandeau par-dessus tout avec la sirène,
// jusqu'à ce que Rocket League repasse au premier plan (le son baisse alors à 0 en 1 s) ou la fin du son.
// Pas pour une rediffusion ni un jeu libre.
let foundWin = null;
function matchFound() {
  pollLog();
  if (gameFront || log.replay) return;
  if (foundWin && !foundWin.isDestroyed()) foundWin.destroy();
  const { workArea: wa } = screen.getPrimaryDisplay();
  foundWin = new BrowserWindow({
    width: 460, height: 140, x: Math.round(wa.x + (wa.width - 460) / 2), y: wa.y + 30,
    frame: false, transparent: true, resizable: false, skipTaskbar: true, focusable: false, show: false,
    alwaysOnTop: true, webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  foundWin.setAlwaysOnTop(true, 'screen-saver');
  foundWin.loadFile(path.join(__dirname, 'found.html'), { query: { mode: S.mode, t: String(rankOf(S.mode, curMmr(sess()))?.t || '') } });
  // Clic sur le bandeau : on remet Rocket League au premier plan (le bandeau part alors tout seul).
  foundWin.webContents.on('will-navigate', (e, url) => { e.preventDefault(); if (url.startsWith('rl-overlay://focus')) focusGame(); });
  const shown = foundWin;   // pas foundWin : dismissFound() peut l'avoir remis à null entre-temps
  shown.once('ready-to-show', () => { if (!shown.isDestroyed()) shown.showInactive(); });
  const w = foundWin;
  setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 40000);   // la sirène dure 36 s
}
function focusGame() {
  execFile('powershell', ['-NoProfile', '-Command',
    "$p = Get-Process RocketLeague -ErrorAction SilentlyContinue | Select-Object -First 1; if ($p) { (New-Object -ComObject WScript.Shell).AppActivate($p.Id) | Out-Null }"],
    { windowsHide: true }, () => {});
}
function dismissFound() {
  const w = foundWin; foundWin = null;
  if (!w || w.isDestroyed()) return;
  w.webContents.executeJavaScript('fadeOut()').catch(() => {});
  setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 1100);   // le temps de la sortie et du fondu du son
}
function handle(raw) {
  let m; try { m = JSON.parse(raw); } catch { return; }
  let d = m.Data || {};
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } }
  const ev = m.Event;
  if (ev !== 'UpdateState') trace(`api : ${ev}${d.MatchGuid ? ` ${d.MatchGuid}` : ''}${d.WinnerTeamNum != null ? ` gagnant ${d.WinnerTeamNum}` : ''}`);
  if (ev === 'MatchCreated' || ev === 'MatchInitialized') {
    if (ev === 'MatchCreated' || !match) match = newMatch();
    myTeam = null; matchDone = false;
  }
  if (match && d.MatchGuid) match.guid = String(d.MatchGuid);
  if (ev === 'UpdateState') {
    // Bandeau au premier état où les deux équipes sont là : une vraie partie, jamais un jeu libre (une seule équipe).
    if (trackState(d) && !match.full) { match.full = true; trace(`api : partie à ${match.perTeam}v${match.perTeam}, ${match.players.size} joueurs`); matchFound(); if (pill === 'searching') island('none'); }   // Launch.log en retard ; le jeu libre, lui, n'arrête pas la recherche
    if (S.name && match.full) {
      const me = findMe(d.Players);
      if (me && me.TeamNum != null && myTeam !== me.TeamNum) trace(`api : mon équipe ${me.TeamNum}`);
      if (me && me.TeamNum != null) myTeam = me.TeamNum;
      if (me && String(me.Name) !== S.name) { S.name = String(me.Name); save(); push(); }   // pseudo exact du jeu
      // Absent quelques secondes au chargement ou en quittant : normal. Une rediffusion peut se passer de toi.
      match.absent = me ? null : match.absent ?? Date.now();
      const w = match.absent != null && !log.replay && Date.now() - match.absent >= 5000 ? `Pseudo absent du match` : null;
      if (w !== nameWarn) { nameWarn = w; if (w) trace(`api : pseudo introuvable parmi ${(d.Players || []).length} joueurs`); push(); }
    }
  } else if (ev === 'MatchEnded' && (matchDone || myTeam == null || d.WinnerTeamNum == null)) {
    trace(`partie ignorée : ${matchDone ? 'déjà comptée' : myTeam == null ? 'mon équipe inconnue' : 'pas de gagnant'}`);
  } else if (ev === 'MatchEnded') {
    const guid = d.MatchGuid || null;
    const r = d.WinnerTeamNum === myTeam ? 'W' : 'L';
    // But en or : le jeu annonce la fin sans renvoyer le score, on ajoute le dernier but.
    const sc = match?.teams;
    if (match?.ot && sc[0] != null && sc[0] === sc[1]) sc[d.WinnerTeamNum]++;
    if (guid && guid === S.lastGuid) {
      // revenu dans une partie comptée « quittée » (déconnexion puis rejoin) : on remplace par le vrai résultat
      if (replaceLeft(guid, r)) matchDone = true;
      trace(`guid déjà vu : ${matchDone ? `partie quittée remplacée par ${r}` : 'ignorée'}`);
      return;
    }
    matchDone = true;
    if (!fromRankedQueue()) return;   // casual, privée, tournoi… : non comptée
    S.lastGuid = guid;
    addGame(r, buildDetail(r));
    trace(`partie enregistrée : ${r}`);
  } else if (ev === 'MatchDestroyed') {
    // Sortie avant la fin (pas de MatchEnded) avec deux équipes en jeu : en ranked, c'est une défaite.
    // Déjà enregistrée (quittée, rejointe, quittée à nouveau) : une seule défaite.
    const again = !!match?.guid && match.guid === S.lastGuid;
    if (match && match.full && !matchDone && myTeam != null && !again && fromRankedQueue()) {
      matchDone = true; S.lastGuid = match.guid;
      addGame('L', { ...buildDetail('L'), ff: false, left: true });
      trace('partie quittée avant la fin : enregistrée L');
    }
    match = null;
    if (log.left && log.left === log.join) log.join = null;   // retour au menu déjà lu
    log.left = null;
    if (nameWarn) { nameWarn = null; push(); }
  }
}
function replaceLeft(guid, r) {
  for (const s of Object.values(S.cur)) {
    const i = s.details.findIndex(g => g.guid === guid && g.left);
    if (i < 0) continue;
    s.games[i] = r; s.details[i] = { ...buildDetail(r), t: s.details[i].t, rejoined: true };
    save(); push();
    return true;
  }
  return false;
}

// ---------- fenêtre Historique ----------
function openHistory() {
  // Passe devant le jeu : sinon Windows l'ouvre derrière et rien ne semble se passer.
  const front = () => { if (histWin.isMinimized()) histWin.restore(); histWin.show(); histWin.setAlwaysOnTop(true); histWin.focus(); histWin.setAlwaysOnTop(false); };
  if (histWin && !histWin.isDestroyed()) return front();
  histWin = new BrowserWindow({
    icon: ICON,
    width: 1220, height: 760, minWidth: 820, minHeight: 500,
    title: 'Historique RL', backgroundColor: '#0e0e11', autoHideMenuBar: true, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload-history.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  histWin.removeMenu();
  histWin.loadFile(path.join(__dirname, 'history.html'));
  // Le premier affichage reste parfois derrière le jeu (un 2e clic marchait) : on insiste une fois la page chargée.
  front();
  histWin.webContents.once('did-finish-load', () => { if (histWin && !histWin.isDestroyed()) front(); });
  setTimeout(() => { if (histWin && !histWin.isDestroyed()) front(); }, 600);
  histWin.on('closed', () => {
    histWin = null;
    // ouvert sans le jeu : on ferme tout en fermant l'historique
    if (launchedForHistory && !connected) app.quit();
    else if (gameSeen && !connected) quitIfGameClosed();   // jeu fermé pendant que l'historique était ouvert
  });
}
ipcMain.handle('get-history', () => historyData());
ipcMain.handle('export-csv', async (_e, csv) => {
  const { canceled, filePath } = await dialog.showSaveDialog(histWin, {
    defaultPath: path.join(app.getPath('documents'), 'historique-rl.csv'),
    filters: [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (canceled || !filePath) return false;
  fs.writeFileSync(filePath, '﻿' + String(csv));   // BOM : accents corrects dans Excel
  return true;
});
ipcMain.handle('delete-session',(_e, startedAt) => {
  S.sessions = S.sessions.filter(s => s.startedAt !== startedAt);
  save(); push();
  return true;
});

// Les mises à jour du jeu remettent parfois la Stats API à 0 : on le signale au lieu d'attendre en silence.
// Dossier du jeu : celui écrit par le jeu dans Launch.log, sinon Epic (manifeste du launcher ou dossier par défaut) ou Steam (bibliothèques de libraryfolders.vdf).
// Le journal Launch.log, lui, est dans Documents quelle que soit la plateforme.
function gameDirs() {
  const dirs = gameBase ? [gameBase] : [];   // le plus sûr : le dossier d'où le jeu a été lancé
  try {   // Epic : un manifeste .item par jeu installé ; Rocket League = AppName « Sugar »
    const man = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';
    for (const f of fs.readdirSync(man).filter(f => f.endsWith('.item'))) {
      const j = JSON.parse(fs.readFileSync(path.join(man, f), 'utf8'));
      if (j.AppName === 'Sugar' && j.InstallLocation) dirs.push(j.InstallLocation);
    }
  } catch {}
  dirs.push('C:\\Program Files\\Epic Games\\rocketleague');
  dirs.push(path.join(os.homedir(), 'Epic Games', 'rocketleague'));   // installation Epic dans le profil
  const steam = 'C:\\Program Files (x86)\\Steam', libs = [steam];
  try {
    const vdf = fs.readFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8');
    for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.push(m[1].replaceAll('\\\\', '\\'));
  } catch {}
  for (const l of libs) dirs.push(path.join(l, 'steamapps', 'common', 'rocketleague'));
  return dirs;
}
let gameBase = null;   // « Init: Base directory » de Launch.log
let statsIni = null;   // recalculé quand Launch.log donne le dossier du jeu
const findStatsIni = () => process.env.RL_STATS_INI
  || gameDirs().map(d => path.join(d, 'TAGame', 'Config', 'DefaultStatsAPI.ini')).find(f => fs.existsSync(f))
  || 'C:\\Program Files\\Epic Games\\rocketleague\\TAGame\\Config\\DefaultStatsAPI.ini';
// Désactivée (souvent par une mise à jour du jeu) : on la réactive dans le fichier. Le jeu ne relit ce fichier
// qu'à son lancement : s'il tourne déjà, il faut le relancer.
let statsFixed = false;
function statsApiProblem() {
  let t;
  statsIni ||= findStatsIni();
  try { t = fs.readFileSync(statsIni, 'utf8'); } catch { return null; }   // autre installation : on ne sait pas
  const on = s => ['PacketSendRate', 'Port'].every(k => Number(s.match(new RegExp(`^[ \\t]*${k}[ \\t]*=[ \\t]*(\\d+)`, 'm'))?.[1]) > 0);
  if (on(t)) return statsFixed ? 'Stats API réactivée : relance le jeu' : null;
  // [ \t] et non \s : \s mangerait le \r\n de fin de ligne
  const fixed = t.replace(/^([ \t]*PacketSendRate[ \t]*=[ \t]*)0+(?=[ \t]*\r?$)/m, '$130').replace(/^([ \t]*Port[ \t]*=[ \t]*)0+(?=[ \t]*\r?$)/m, `$1${PORT}`);
  if (!on(fixed)) return 'Stats API désactivée';   // forme inattendue : à corriger à la main
  try { fs.writeFileSync(statsIni, fixed); } catch { return 'Stats API désactivée'; }   // fichier protégé : à la main
  statsFixed = true;
  return 'Stats API réactivée : relance le jeu';
}
// Le jeu était connecté puis la Stats API se coupe : si RocketLeague.exe n'existe plus, on ferme l'overlay.
// Jeu planté ou fermé en pleine partie : elle compte comme quittée (corrigée par replaceLeft si tu la rejoins ensuite).
let gameSeen = false;
function quitIfGameClosed() {
  setTimeout(() => {
    if (connected) return;
    execFile('tasklist', ['/FI', 'IMAGENAME eq RocketLeague.exe', '/NH'], { windowsHide: true }, (err, out) => {
      if (err || /RocketLeague\.exe/i.test(out) || connected) return;
      if (match) handle('{"Event":"MatchDestroyed"}');
      if (!launchedForHistory && !(histWin && !histWin.isDestroyed())) app.quit();   // historique ouvert : on le laisse
    });
  }, 5000);
}
function connect() {
  const sock = net.createConnection({ host: '127.0.0.1', port: PORT });
  const dec = new StringDecoder('utf8');
  let buf = '';
  sock.on('connect', () => { connected = gameSeen = true; push(); });
  sock.on('error', () => {
    // Partie classée rejointe sans Stats API : elle ne sera pas enregistrée, on le dit.
    const w = statsApiProblem() || (log.join?.ranked ? 'Stats API injoignable' : null);
    if (w !== apiWarn) { apiWarn = w; push(); }
  });
  sock.on('data', chunk => {
    buf += dec.write(chunk);
    const [objs, rest] = splitObjects(buf);
    buf = rest.length > 2_000_000 ? '' : rest;
    objs.forEach(handle);
  });
  sock.on('close', () => {
    if (connected) { connected = false; push(); quitIfGameClosed(); }
    setTimeout(connect, 3000);
  });
}

// Lancé avec --history (raccourci « Historique RL ») : on ouvre directement l'historique.
let launchedForHistory = process.argv.includes('--history');

// Fichiers fournis par l'utilisateur (logos de rang, texture, son), jamais inclus dans l'appli :
// rl://assets/<chemin> cherche d'abord dans le dossier des données (%APPDATA%/rl-overlay), puis à côté de l'appli.
protocol.registerSchemesAsPrivileged([{ scheme: 'rl', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
function serveAssets() {
  protocol.handle('rl', req => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '');
    // Seulement les fichiers prévus (l'URL est déjà normalisée, « .. » compris) : rien d'autre de l'appli ni du disque.
    if (!/^(ranks\/[\w.-]+\.(webp|png)|found\.(wav|mp3))$/.test(rel)) return new Response(null, { status: 403 });
    for (const dir of [app.getPath('userData'), __dirname]) {
      const f = path.join(dir, rel);
      if (fs.existsSync(f)) return enet.fetch(pathToFileURL(f).toString());
    }
    return new Response(null, { status: 404 });
  });
}
// Icône dans la zone de notification (en bas à droite) : on voit que l'appli tourne, avec un petit menu.
let tray = null;
function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('RL Overlay');
  const menu = () => Menu.buildFromTemplate([
    { label: 'RL Overlay', enabled: false },
    { type: 'separator' },
    { label: hidden ? "Afficher l'overlay" : "Masquer l'overlay", click: toggleHidden },
    { label: 'Historique…', click: openHistory },
    { type: 'separator' },
    { label: 'Fermer', click: () => app.quit() },
  ]);
  tray.on('click', openHistory);   // clic gauche : l'historique
  tray.on('right-click', () => tray.popUpContextMenu(menu()));   // menu reconstruit pour le bon libellé Afficher/Masquer
}
app.whenReady().then(() => {
  serveAssets();
  createTray();
  load(); createWindow(); connect();
  if (launchedForHistory) openHistory();
  setInterval(pollForeground, 400);
  pollLog(); setInterval(pollLog, 2000);
  try { globalShortcut.register(HIDE_KEY, toggleHidden); } catch {}
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('second-instance', (_e, argv) => {
  if (argv.includes('--history')) openHistory();
  else {
    launchedForHistory = false;   // le jeu vient d'être lancé : fermer l'historique ne doit plus fermer l'overlay
    if (hidden) setHidden(false);
  }
});
app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { if (histWin && !histWin.isDestroyed()) histWin.destroy(); });
