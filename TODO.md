# À faire

Noté le 16/11/2026. Rien de tout ça n'est encore commencé.

1. ~~Nouvelle session automatique au lancement du jeu~~ Fait le 18/11/2026.
   Simple : le jeu écrit une ligne de connexion à chaque démarrage, l'overlay la lit déjà.
2. **Saisie qui ne déborde plus de l'écran** quand la carte est collée au bord droit.
   Simple : ouvrir la zone de saisie vers la gauche, ou décaler la fenêtre le temps de la saisie.
3. ~~Vrai gain de chaque partie dans l'historique.~~ Fait le 16/11/2026 (champ `gain` sur la partie).
   Moyen : enregistrer le gain réel sur la partie quand la recherche suivante le donne
   (champ optionnel, pas de migration), puis l'utiliser dans les totaux et les courbes à la place de ±9.
   Limite : pas de vrai gain pour les parties jouées avant, ni quand deux parties s'enchaînent sans recherche lue.
4. ~~Courbe de MMR sur tout l'historique, par mode~~ Fait le 18/11/2026 (axes et survol).
   Moyen : les données existent déjà (MMR de départ et parties de chaque session).
   Plus précise une fois le point 3 fait.

## Décisions

- Le pic est le pic **global** (toutes saisons), pas celui de la saison : pas de remise à zéro par saison.
  Pics connus : 1461 en 2v2, 895 en 1v1.
- Les seuils de rangs (1v1, 2v2) restent à mettre à jour à la main quand une saison les change.
