# Rapport rapide — équilibrage d'ARENE

## État du jeu observé

Le jeu repose sur trois actions par tour et trois points de vie. Le déplacement, la pose et la destruction d'objets utilisent une portée de 3 cases ; le tir est à portée non limitée, mais dépend de la ligne de vue. Le premier tour interdit les tirs. Les joueurs commencent avec 2 coussins, 1 porte et 2 flèches. Les actions de craft consomment une action mais n'ont pas de coût matériel ni de plafond.

La victoire s'obtient par élimination ou par contrôle intégral des neuf cases centrales. Les coussins servent à se déplacer et à construire le contrôle du centre ; les portes modifient les lignes de passage et de tir.

## Points de vigilance

- **Le craft est potentiellement dominant.** Comme les ressources sont renouvelables à volonté pour une action, l'inventaire n'est jamais une contrainte durable. Cela peut être intéressant dans un jeu chaotique, mais réduit l'intérêt de la gestion des stocks. Avant d'ajouter d'autres ressources, je testerais une limite de stock (par exemple 4 coussins, 2 portes, 4 flèches) ou un coût de craft en ressources.
- **Le tir à portée illimitée est une règle très forte.** Le premier tour sans tir donne un temps d'installation, mais les lignes dégagées peuvent ensuite rendre l'arène très létale. Les portes et les coussins deviennent donc une défense importante. Je garderais cette règle pour l'instant, car elle est simple à comprendre et donne une vraie valeur aux obstacles.
- **Les portes doivent être testées avant d'ajouter davantage de contenu.** Elles peuvent désormais réellement masquer les cases situées derrière leur battant pour les actions de portée. Les cases sont reconnues accessibles lorsqu'au moins un point de leur zone d'interaction reste atteignable par un rayon ; cela évite qu'un simple contact partiel avec un obstacle condamne toute une case.
- **Le contrôle du centre peut être long à obtenir.** Il faut neuf coussins du même propriétaire, ce qui donne un objectif alternatif intéressant, mais potentiellement difficile à poursuivre face aux tirs. Le Think devrait aider à voir si cette condition apparaît dans des parties réelles.

## TNT : version intégrée

Chaque joueur commence avec **une TNT**. La poser consomme une action et exige une case vide à portée 3, sans obstacle sur la trajectoire d'interaction. Une flèche qui atteint la case de TNT la déclenche. L'explosion affecte les cases dont le centre est à une distance euclidienne de 1 ou moins : elle détruit les coussins, les portes et les TNT dans cette zone, mais pas les murs, et inflige **2 dégâts** aux joueurs présents dans le rayon. Le poseur peut lui aussi être touché. N'importe quel joueur peut déclencher une TNT visible avec une flèche ; cela crée du contre-jeu au lieu d'en faire une bombe privée garantie. Les TNT détruites par une explosion ne déclenchent pas de réaction en chaîne.

C'est un outil puissant, mais sa fréquence est limitée à une unité de départ par joueur et son déclenchement consomme une flèche. Les 2 dégâts sont volontairement élevés : la menace est lisible et force à respecter la zone, mais une explosion ne tue pas à elle seule un joueur à 3 PV. Si les tests montrent que la TNT décide trop souvent les duels, le premier ajustement à tenter serait de passer à **1 dégât**, plutôt que de réduire son rayon et sa lisibilité en même temps.

## Recommandation de contenu

Je n'ajouterais pas d'autre arme ou ressource tout de suite. Le jeu a déjà quatre leviers tactiques assez distincts : mobilité par coussins, contrôle d'espace par portes, tir à distance et explosion de zone. La prochaine priorité devrait être de tester plusieurs parties avec les nouvelles collisions et la TNT, puis d'ajuster les chiffres (stocks, dégâts, rayon, portée) à partir des situations réellement observées. Le mode Think sert précisément à explorer ces interactions sans fausser la partie en cours.

## Notes d'implémentation

- Les actions qui ciblent une case (déplacement, pose, interaction, destruction, TNT) utilisent la même validation de portée et d'obstacle.
- Le tir conserve sa portée illimitée et sa vérification de ligne de vue ; les hitbox de joueur utilisées pour le tir ont été réduites à 0,36 case.
- Les actions de craft n'ont pas de case cible ; elles ne peuvent donc pas être bloquées spatialement par une porte.
- Le mode Think travaille sur une copie privée de l'instance serveur. Ses actions, annulations et réinitialisations ne touchent jamais l'état réel.
