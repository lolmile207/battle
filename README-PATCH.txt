PATCH — ÉDITEUR VISUEL D’ARÈNE

Contenu à fusionner à la racine du projet :
- public/arena-editor.html
- public/js/arena-editor.js
- public/index.html (lien vers l’éditeur dans le lobby)
- server/Game.js (prise en charge des symboles D et T + validation des spawns)

Installation :
1. Fais une sauvegarde de public/index.html et server/Game.js.
2. Décompresse ce ZIP à la racine du dépôt en autorisant la fusion des dossiers.
3. Depuis le lobby, clique sur « Ouvrir l’éditeur d’arène ».
4. Choisis une taille impaire de 5 à 31, puis clique sur les cases pour placer les éléments.
5. Donne un nom à la carte et clique sur « Copier le bloc ».
6. Ouvre server/arenas.js et colle le bloc dans l’objet ARENA_TEMPLATES, avec une virgule entre les entrées.
7. Redémarre le serveur.

Symboles exportés :
. = vide ; # = mur ; C = coussin ; S = spawn ; D = porte fermée orientée nord ; T = TNT.
Les spawns deviennent des coussins appartenant aux joueurs au lancement, conformément au comportement existant.
Les joueurs supplémentaires réutilisent les spawns en boucle si le groupe compte plus de joueurs que la carte n’a de spawns.

Limite volontaire de ce patch :
L’éditeur exporte une entrée de template prête à coller dans server/arenas.js ; il ne sauvegarde pas les cartes côté serveur et ne les ajoute pas automatiquement au sélecteur du lobby. Pour la lancer, il faut aussi ajouter une option correspondante au select #map-select dans public/index.html (value = nom de la clé).
