# Déployer Battle sur une VM avec Docker

Le serveur tourne dans un conteneur Docker géré par Docker Compose. Il redémarre automatiquement après un redémarrage de la VM. Aucun Node.js n'est nécessaire sur la VM : Node et les dépendances sont dans l'image.

## Prérequis

- Une VM Linux Debian ou Ubuntu (l'installation automatique de Docker est prévue pour ces distributions).
- `git` et `make` installés.
- Un compte autorisé à utiliser `sudo` lors de l'installation initiale de Docker.
- Un dépôt Git distant accessible depuis la VM.

Si Docker est absent, `make deploy` lance le script officiel d'installation Docker. Si Docker est déjà installé, le script réutilise cette installation. Le plugin Docker Compose v2 est requis.

## Premier déploiement sur la VM

```bash
git clone <URL_DU_DEPOT>
cd battle
make deploy
```

La commande construit l'image, exécute les tests dans un conteneur temporaire, démarre le serveur et configure l'alias Git local `deploy`.

Par défaut, le jeu écoute sur le port `3000`. Pour choisir un autre port côté VM :

```bash
BATTLE_PORT=8080 make deploy
```

Pour accéder au jeu : `http://IP_DE_LA_VM:3000` (ou le port choisi). Il faut autoriser ce port dans le pare-feu de la VM et celui du fournisseur cloud. Pour une exposition publique, il est recommandé de placer un reverse proxy HTTPS (Caddy ou Nginx) devant le port du jeu.

## Déploiements suivants

Sur la machine de développement :

```bash
git add .
git commit -m "Ma modification"
git push
```

Sur la VM, depuis le répertoire du clone :

```bash
git deploy pull
```

Cette commande vérifie que le dépôt est propre, fait `git pull --ff-only`, reconstruit l'image, lance les tests dans Docker puis remplace le conteneur. Si le pull, le build ou les tests échouent, elle s'arrête sans redémarrer le service avec la nouvelle version.

## Commandes utiles

```bash
make status          # état du conteneur
make logs            # logs en direct
make stop            # arrêter et supprimer le conteneur
bash scripts/docker-compose.sh restart
curl http://127.0.0.1:3000/health
```

Les parties et sessions sont conservées en mémoire, comme dans la version actuelle : un redémarrage ou un redéploiement du conteneur interrompt les parties en cours.
