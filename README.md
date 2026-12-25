# RL Overlay

**English** · [Français](README.fr.md)

A **Rocket League** overlay for Windows that tracks your ranked games while you play: rank, MMR, session gain, wins/losses, and a day-by-day history.

> Portions of the materials used are trademarks and/or copyrighted works of Epic Games, Inc. All rights reserved by Epic. This material is not official and is not endorsed by Epic.
>
> Free, non-commercial fan project (no sales, no ads, no donations), in line with the [Epic Games Fan Content Policy](https://legal.epicgames.com/epicgames/fan-art-policy). The rank icons are included on that basis and will be removed if Epic asks.

The app's interface is in French for now.

<p align="center"><img src="docs/card.gif" alt="Card"> <img src="docs/banner.png" alt="Match found" width="360"></p>

<p align="center"><img src="docs/history.png" alt="History" width="760"></p>

## What it does

- **In-game card**, small and always on top: rank icon, current MMR, session gain, wins/losses, mode (1v1, 2v2…).
- **Real MMR** read from the game's log each time you queue; between queues, an estimate shown with "≈".
- **Rank computed from MMR** for each playlist (thresholds in `ranks.json`).
- **Next major rank and current streak** on the card: “GC dans ≈ 66 MMR · 3 W” (66 MMR to GC, 3 wins in a row; streak shown from 2).
- **Two themes**: Dither (default) and Classique (the one in the pictures above), in the right-click menu.
- **Status pill** under the card: ranked search, match found, result. The game writes its log with a delay, so it can appear or close a little late.
- Animations when you rank up/down or beat your MMR peak.
- **"Match found"**: a banner and a sound when a match starts while you're on another window.
- **History**: daily recap, details of every game, MMR curve over your whole history (hover for details), CSV export.
- Automatic: player name detected; casual, private matches, free play and replays ignored; a game you leave (or a game crash mid-match) counts as a loss; new session after a one-hour break, even without restarting the game; closes with the game.

**Nothing is injected into the game** and nothing goes through a server or an account: the overlay listens to the game's official Stats API (locally) and reads the log file the game writes to disk. All data stays on your PC; a daily copy of your history is kept for the last 7 days you played, in `%APPDATA%\rl-overlay\sauvegardes`.

**Light on resources.** Measured with a fake server sending 30 updates per second (16-thread CPU): about 0.02% CPU and around 135 MB of its own memory. Task Manager may show more because some of its columns also count memory shared with Windows (Electron, which is Chromium-based).

## Installation

Requirements: Windows 10/11 and Rocket League (Epic Games or Steam).

1. Enable the game's **Stats API**: in `rocketleague\TAGame\Config\DefaultStatsAPI.ini`, set `PacketSendRate=30` (keep `Port=49123`), then restart the game. The overlay does this by itself when it can (game updates often reset it); if the file is protected, do it by hand.
2. Install the overlay with `RL Overlay Setup x.y.z.exe` (Releases page). The exe is not signed: Windows shows "Windows protected your PC", click **More info → Run anyway**.
3. Start **RL Overlay** (desktop shortcut), then the game. The overlay closes on its own when the game closes.

### From source

With [Node.js](https://nodejs.org) (LTS): run `Lancer.bat` (installs dependencies and starts the overlay), then `Creer le raccourci.bat` for the **Rocket League + Overlay** (overlay then game) and **Historique RL** shortcuts. **Rocket League + Overlay** (`Jouer.vbs`) starts the installed overlay (`%LOCALAPPDATA%\Programs\RL Overlay`) when there is one, otherwise the one in this folder. To build the installer: `npm run dist` (output in `dist/`).

### Sound

The "Match found" sound is [New Notification 07](https://pixabay.com/sound-effects/new-notification-07-210334/) by Universfield (Pixabay Content License). To use your own, put a `found.wav` in `%APPDATA%\rl-overlay\` (from source: at the project root).

## Usage

- **Tray icon** (bottom right): left-click opens the history; right-click to show/hide the overlay or quit.
- **Right-click** the card: new session, fix MMR or peak, mode, history, size…
- **Drag** to move it, **mouse wheel** for opacity, **double-click** for compact mode.
- The overlay only shows when the game is in front (play in **borderless windowed** or windowed mode).
- “Stats API injoignable” (unreachable): a ranked match started but the overlay gets nothing from the game, so it won't be recorded. Check the Stats API (installation step 1), then restart the game.
- A game missing from the history? `%APPDATA%\rl-overlay\events.log` lists the game events received and why each game was counted or skipped.

## Rank thresholds per season

Thresholds shift slightly between seasons. They live in [`ranks.json`](ranks.json): for each mode, `lows` (lowest MMR seen in each division, from Bronze I Div I to Grand Champion III Div IV, then SSL) and `caps` (highest). A mode missing from the file simply shows no rank: 3v3 and extra modes still need to be added. `currentSeason` holds the start of the current season (UTC), used by the history's season filter: update it each season.

**Contributions to update or complete these thresholds are welcome.** Then check with:

```
node test/rank-check.js
```

## Testing without the game

A fake server replays games (wins, losses, free play, replay, party…):

```
node test/fake-stats-api.js [name] [mode] [results] [port]
```

Options are described at the top of `test/fake-stats-api.js`. Automated tests: `npm test`.

## Limitations

- The exact MMR change of a game is only known at your next queue (the game only writes it then). If it hasn't changed yet right after a game, the "≈" estimate is kept.
- Rank thresholds are provided for 1v1 and 2v2 only.
- Launching through Steam has not been tested.
- The installer is about 115 MB (Electron) and is not signed.

## License

Code under the [MIT](LICENSE) license. The rank icons (`ranks/`) belong to Epic Games and are not covered by this license.
