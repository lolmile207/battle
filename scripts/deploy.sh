#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "make deploy doit être lancé depuis un clone Git du projet." >&2
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Déploiement annulé : le dépôt contient des modifications locales." >&2
  echo "Sauvegarde-les ou restaure le dépôt avant make deploy." >&2
  exit 1
fi

echo "[deploy] Récupération des changements Git..."
git pull --ff-only

# Si un port personnalisé est fourni au premier déploiement, le conserver
# pour les appels ultérieurs à `git deploy pull`. Le fichier est ignoré par Git.
if [[ -n "${BATTLE_PORT:-}" ]]; then
  printf 'BATTLE_PORT=%s\n' "$BATTLE_PORT" > .env
fi

# Alias local au clone : git deploy pull
git config --local alias.deploy '!bash scripts/git-deploy.sh'

bash scripts/run-container-deploy.sh
