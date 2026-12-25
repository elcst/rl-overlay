# RL Overlay

[English](README.md) · **Français**

Overlay pour **Rocket League** sur Windows qui suit tes parties classées pendant que tu joues : rang, MMR, gain de la session, victoires/défaites, et un historique jour par jour.

> Portions of the materials used are trademarks and/or copyrighted works of Epic Games, Inc. All rights reserved by Epic. This material is not official and is not endorsed by Epic.
>
> Des parties des supports utilisés sont des marques déposées et/ou des travaux soumis aux droits d’auteur d’Epic Games, Inc. Tous droits réservés par Epic. Ce produit n’est pas officiel et n’a pas l'approbation d'Epic.
>
> Projet de fan gratuit et non commercial (pas de vente, pas de pub, pas de dons), conformément à la [politique de contenu de fans d'Epic Games](https://legal.epicgames.com/epicgames/fan-art-policy). Les logos de rang sont inclus à ce titre et seront retirés si Epic le demande.

<p align="center"><img src="docs/card.gif" alt="Card"> <img src="docs/banner.png" alt="Match found" width="360"></p>

<p align="center"><img src="docs/history.png" alt="History" width="760"></p>

## Ce que ça fait

- **Carte en jeu**, discrète et toujours au premier plan : logo du rang, MMR actuel, gain de la session, victoires/défaites, mode (1v1, 2v2…).
- **Vrai MMR** lu dans le journal du jeu à chaque recherche de partie ; entre deux recherches, estimation affichée avec « ≈ ».
- **Rang calculé depuis le MMR** pour chaque playlist (seuils dans `ranks.json`).
- **Prochain grand rang et série en cours** sur la carte : « GC dans ≈ 66 MMR · 3 W » (la série à partir de 2).
- **Deux thèmes** : Dither (par défaut) et Classique (celui des images ci-dessus), dans le menu du clic droit.
- **Pastille d'état** sous la carte : recherche classée, partie trouvée, résultat. Le jeu écrit son journal avec du retard : elle peut apparaître ou se fermer un peu tard.
- Animations quand tu montes/descends de rang ou bats ton record de MMR.
- **« Partie trouvée »** : bandeau et son si une partie se lance pendant que tu es sur une autre fenêtre.
- **Historique** : récap par jour, détail de chaque partie, courbe de MMR sur tout l'historique (survolable), export CSV.
- Automatique : pseudo reconnu, casual / privées / jeu libre / rediffusions ignorés, partie quittée (ou jeu planté en pleine partie) comptée en défaite, nouvelle session après une heure de pause même sans relancer le jeu, fermeture avec le jeu.

**Rien n'est injecté dans le jeu** et rien ne passe par un serveur ou un compte : l'overlay écoute la Stats API officielle du jeu (en local) et lit le fichier journal qu'il écrit sur le disque. Toutes les données restent sur le PC ; une copie de l'historique est gardée pour les 7 derniers jours joués, dans `%APPDATA%\rl-overlay\sauvegardes`.

**Léger.** Mesuré avec un faux serveur qui envoie 30 états par seconde (processeur 16 threads) : environ 0,02 % de processeur et environ 135 Mo de mémoire propre. Le Gestionnaire des tâches peut afficher plus, car certaines de ses colonnes comptent aussi la mémoire partagée avec Windows (Electron, basé sur Chromium).

## Installation

Prérequis : Windows 10/11 et Rocket League (Epic Games ou Steam).

1. Active la **Stats API** du jeu : dans `rocketleague\TAGame\Config\DefaultStatsAPI.ini`, mets `PacketSendRate=30` (et laisse `Port=49123`), puis relance le jeu. L'overlay le fait tout seul quand il le peut (les mises à jour du jeu la remettent souvent à 0) ; si le fichier est protégé, fais-le à la main.
2. Installe l'overlay avec `RL Overlay Setup x.y.z.exe` (page Releases). L'exe n'est pas signé : Windows affiche « Windows a protégé votre ordinateur », clique sur **Informations complémentaires → Exécuter quand même**.
3. Lance **RL Overlay** (raccourci sur le Bureau), puis le jeu. L'overlay se ferme tout seul avec le jeu.

### Depuis les sources

Avec [Node.js](https://nodejs.org) (LTS) : lance `Lancer.bat` (installe les dépendances et démarre l'overlay), puis `Creer le raccourci.bat` pour les raccourcis **Rocket League + Overlay** (overlay puis jeu) et **Historique RL**. **Rocket League + Overlay** (`Jouer.vbs`) lance l'overlay installé (`%LOCALAPPDATA%\Programs\RL Overlay`) s'il existe, sinon celui de ce dossier. Pour fabriquer l'installeur : `npm run dist` (résultat dans `dist/`).

### Son

Le son du bandeau « Partie trouvée » est [New Notification 07](https://pixabay.com/sound-effects/new-notification-07-210334/) par Universfield (licence Pixabay). Pour mettre le tien, place un `found.wav` dans `%APPDATA%\rl-overlay\` (depuis les sources, à la racine du projet).

## Utilisation

- **Icône dans la zone de notification** (en bas à droite) : clic gauche pour l'historique ; clic droit pour afficher/masquer l'overlay ou fermer.
- **Clic droit** sur la carte : nouvelle session, corriger le MMR ou le pic, mode, historique, taille…
- **Glisser** pour la déplacer, **molette** pour l'opacité, **double-clic** pour le mode réduit.
- L'overlay ne s'affiche que quand le jeu est au premier plan (jeu en **plein écran fenêtré** ou fenêtré).
- « Stats API injoignable » : une partie classée est lancée mais l'overlay ne reçoit rien du jeu, elle ne sera pas enregistrée. Vérifie la Stats API (étape 1 de l'installation), puis relance le jeu.
- Une partie manque dans l'historique ? `%APPDATA%\rl-overlay\events.log` liste les événements reçus et pourquoi chaque partie a été comptée ou non.

## Seuils de rang par saison

Les seuils changent légèrement selon les saisons. Ils sont dans [`ranks.json`](ranks.json) : pour chaque mode, `lows` (MMR le plus bas observé dans chaque division, de Bronze I Div I à Grand Champion III Div IV, puis SSL) et `caps` (le plus haut). Un mode absent du fichier n'affiche simplement pas de rang : le 3v3 et les modes extras sont à ajouter. `currentSeason` contient le début de la saison en cours (UTC), utilisé par le filtre Saison de l'historique : à changer à chaque saison.

**Les contributions pour mettre à jour ou compléter ces seuils sont les bienvenues.** Vérifie ensuite avec :

```
node test/rank-check.js
```

## Tester sans le jeu

Un faux serveur rejoue des parties (victoires, défaites, jeu libre, rediffusion, groupe…) :

```
node test/fake-stats-api.js [pseudo] [mode] [résultats] [port]
```

Les options sont détaillées en tête de `test/fake-stats-api.js`. Tests automatiques : `npm test`.

## Limites

- Le MMR exact d'une partie n'est connu qu'à la recherche suivante (le jeu ne l'écrit qu'à ce moment-là). S'il n'a pas encore bougé juste après une partie, l'estimation « ≈ » est gardée.
- Seuils de rang fournis pour le 1v1 et le 2v2 uniquement.
- Le lancement via Steam n'a pas été testé.
- L'installeur pèse environ 115 Mo (Electron) et n'est pas signé.

## Licence

Code sous licence [MIT](LICENSE). Les logos de rang (`ranks/`) appartiennent à Epic Games et ne sont pas couverts par cette licence.
