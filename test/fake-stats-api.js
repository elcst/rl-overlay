// Faux serveur Stats API Rocket League, pour tester l'overlay sans le jeu.
//   node test/fake-stats-api.js [pseudo] [mode] [résultats] [port]
//   ex. node test/fake-stats-api.js Joueur1 2v2 WLLW
// Résultats : W = victoire, L = défaite, O = victoire en prolongation, F = défaite par FF,
//             P = jeu libre (une seule équipe, ne doit rien enregistrer),
//             Q = partie quittée avant la fin (compte une défaite),
//             R = quittée puis rejoint et gagnée (la défaite devient une victoire),
//             C = victoire en casual, V = victoire en partie privée (ignorées si le log est simulé),
//             G = victoire en groupe dont un coéquipier est le chef (son MMR dans le log doit être ignoré).
//             D = rediffusion d'un match gagné (ne doit rien enregistrer si le log est simulé).
//             M = victoire en groupe, recherche lancée par un autre membre : pas de StartMatchmaking dans
//                 ton log, seulement StartJoin avec la playlist (doit être comptée, sans lire de MMR).
// Avec FAKE_LAUNCH_LOG=<fichier>, écrit aussi les lignes de matchmaking de Launch.log (MMR, playlist) ;
// lance alors l'overlay avec RL_LAUNCH_LOG=<même fichier>. MMR de départ : FAKE_MMR (défaut 1201).
// Port par défaut 49123 ; si le jeu tourne, prends-en un autre et lance l'overlay avec RL_STATS_PORT.
const net = require('net');

const [name = 'Joueur1', mode = '2v2', results = 'WL', port = process.env.RL_STATS_PORT || 49123] = process.argv.slice(2);
const n = +mode[0];
if (!/^[123]v[123]$/.test(mode) || mode[0] !== mode[2]) throw new Error(`mode invalide : ${mode}`);
if (!/^[WLOFPQRCVGDM]+$/.test(results)) throw new Error(`résultats invalides : ${results} (W, L, O, F, P, Q, R, C, V, G, D, M)`);

const LOG = process.env.FAKE_LAUNCH_LOG;
let mu = ((+process.env.FAKE_MMR || 1201) - 100) / 20;
const fs = require('fs');
if (LOG) fs.writeFileSync(LOG, `Log: Log file open, ${new Date().toLocaleString('fr-FR')}\r\n`
  + `[0010.00] Party: HandleLocalPlayerLoginStatusChanged PlayerName=${name} PlayerID=Epic|0|0 LoginStatus=LS_LoggedIn IsPrimary=True IsInParty=False\r\n`);
// Recherche de partie telle que le jeu l'écrit (heure en UTC). Pas de recherche pour P (jeu libre) ni V (privée).
function logQueue(r) {
  // Jeu libre : le jeu charge la carte avec « GameTags=Freeplay », sans recherche.
  if (LOG && r === 'P') fs.appendFileSync(LOG, `[0001.00] Log: LoadMap: EuroStadium_Dusk_P?Game=TAGame.GameInfo_Soccar_TA?GameTags=Freeplay?Name=${name}
`);
  if (!LOG || r === 'P' || r === 'V') return;
  // Carte chargée : rediffusion (D) ou partie normale. Une rediffusion ne lance pas de recherche.
  fs.appendFileSync(LOG, `[0001.00] Log: LoadMap: Stadium_P?Game=TAGame.GameInfo_${r === 'D' ? 'Replay' : 'Soccar'}_TA?Name=${name}
`);
  if (r === 'D') return;
  const playlist = r === 'C' ? 2 : { 1: 10, 2: 11, 3: 13 }[n];
  const utc = new Date().toISOString().slice(0, 19).replace('T', ' ');
  // G : un coéquipier (membre 0) mène le groupe, le log donne son MMR (2080) et son tier ; le groupe se dissout après.
  const join = `[0001.00] JoinGame: StartJoin Reservation=((ServerName="EU9-fake",Playlist=${playlist},Region="EU")) JoinSettings=((PlaylistId=${playlist}))\r\n`;
  if (r === 'M') { fs.appendFileSync(LOG, join); mu += 0.6; return; }   // ton MMR bouge, mais tu ne le vois pas dans le log
  const lead = r === 'G' ? 99 : mu;
  if (r === 'G') fs.appendFileSync(LOG, `[0001.00] Party: HandleLobbyMemberStatusUpdate LobbyUID=PsyNet-x Members=2 MemberIndex=0 MemberID=Epic|9|0\r\n`
    + `[0001.00] Party: HandleLobbyMemberStatusUpdate LobbyUID=PsyNet-x Members=2 MemberIndex=1 MemberID=Epic|0|0\r\n`);
  fs.appendFileSync(LOG, `[0001.00] Matchmaking: Pre-divide PartyLeaderMMR: ${lead.toFixed(4)}\r\n`
    + `[0001.00] Matchmaking: Post-divide PartyLeaderMMR: ${lead.toFixed(4)}\r\n`
    // Tier fixe (FAKE_TIER) ou Champion III à partir de 1215 MMR, Champion II en dessous (comme tes données).
    + `[0001.00] Matchmaking: PartyLeaderTier=(${r === 'G' ? 22 : process.env.FAKE_TIER || (mu * 20 + 100 >= 1215 ? 18 : 17)})\r\n`
    + `[0001.00] Matchmaking: StartMatchmaking at ${utc} in EU9,EU7 for playlists ${playlist} on game server \r\n` + join);
  if (r === 'G') fs.appendFileSync(LOG, `[0001.00] Party: Party Time out occurred and no one is in the party\r\n`);
  if (r !== 'C') mu += 'WORG'.includes(r) ? 0.6 : -0.6;   // ±12 MMR réels, différent des ±9 estimés
}

const player = (Name, TeamNum, i) => ({
  Name, TeamNum, Score: 100 + 37 * i, Goals: i % 3, Assists: i % 2, Saves: (i + 1) % 3,
  Shots: 2 + (i % 3), Touches: 20 + i, Demos: i % 2,
});
// Un nom accentué pour vérifier le découpage UTF-8 entre deux paquets.
const roster = () => [
  player(name, 0, 0),
  ...Array.from({ length: n - 1 }, (_, i) => player(i ? `Mate${i}` : 'Zoé', 0, i + 1)),
  ...Array.from({ length: n }, (_, i) => player(`Opp${i + 1}`, 1, i + 4)),
];

// Messages d'une partie. Data est tantôt un objet, tantôt une string JSON (comme le vrai jeu).
function gameMessages(r, k, guid = `FAKE-${Date.now()}-${k}`) {
  if ('CVGDM'.includes(r)) r = 'W';
  const msgs = [{ Event: 'MatchCreated', Data: { MatchGuid: guid } }];
  if (r === 'Q' || r === 'R') {
    msgs.push({ Event: 'UpdateState', Data: { MatchGuid: guid, Players: roster(), Game: { Teams: [{ TeamNum: 0, Score: 0 }, { TeamNum: 1, Score: 1 }], TimeSeconds: 200, Arena: 'Stadium_P' } } });
    msgs.push({ Event: 'MatchDestroyed', Data: { MatchGuid: guid } });
    return r === 'Q' ? msgs : [...msgs, ...gameMessages('W', k, guid)];
  }
  if (r === 'P') {
    msgs.push({ Event: 'UpdateState', Data: { MatchGuid: guid, Players: [player(name, 0, 0)], Game: { Teams: [{ TeamNum: 0, Score: 0 }], TimeSeconds: 300, Arena: 'Stadium_P' } } });
    msgs.push({ Event: 'MatchDestroyed', Data: { MatchGuid: guid } });
    return msgs;
  }
  const win = r === 'W' || r === 'O';
  const [us, them] = win ? [3, 1] : [1, 3];
  for (const [t, a, b] of [[300, 0, 0], [150, 1, 1], [r === 'F' ? 90 : 0, us, them]]) {
    msgs.push({ Event: 'UpdateState', Data: {
      MatchGuid: guid, Players: roster(),
      Game: { Teams: [{ TeamNum: 0, Score: a }, { TeamNum: 1, Score: b }], TimeSeconds: t, bOvertime: r === 'O' && t === 0, Arena: 'Stadium_P' },
    } });
  }
  msgs.push({ Event: 'MatchEnded', Data: { MatchGuid: guid, WinnerTeamNum: win ? 0 : 1 } });
  msgs.push({ Event: 'MatchDestroyed', Data: { MatchGuid: guid } });
  return msgs.map((m, i) => (i % 2 ? { ...m, Data: JSON.stringify(m.Data) } : m));
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
// Envoie le flux en morceaux de taille aléatoire, coupés n'importe où (même au milieu d'un caractère).
async function send(sock, msgs) {
  const bytes = Buffer.from(msgs.map(m => JSON.stringify(m)).join(''), 'utf8');
  for (let i = 0; i < bytes.length && !sock.destroyed;) {
    const len = 1 + Math.floor(Math.random() * 200);
    sock.write(bytes.subarray(i, i + len)); i += len;
    await sleep(5);
  }
}

net.createServer(async sock => {
  console.log('overlay connecté');
  sock.on('error', () => {});
  for (const [k, r] of [...results].entries()) {
    if (sock.destroyed) return;
    logQueue(r);
    await sleep(LOG ? 2500 : 0);   // aussi pour P : le temps que l'overlay lise le LoadMap   // laisse l'overlay lire le log (il le relit toutes les 2 s)
    await send(sock, gameMessages(r, k));
    console.log(`partie ${k + 1}/${results.length} : ${r}`);
    await sleep(800);
  }
  console.log('scénario terminé (Ctrl+C pour quitter)');
}).listen(+port, '127.0.0.1', () => console.log(`faux Stats API sur 127.0.0.1:${port} — ${name}, ${mode}, ${results}`));
