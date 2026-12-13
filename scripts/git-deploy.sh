#!/usr/bin/env bash
set -euo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

if [[ "${1:-}" != "pull" || "$#" -ne 1 ]]; then
  echo "Usage : git deploy pull" >&2
  exit 2
fi

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Déploiement annulé : le dépôt contient des modifications locales." >&2
  echo "Sauvegarde-les ou restaure le dépôt avant git deploy pull." >&2
  exit 1
fi

echo "[deploy] Récupération des changements Git..."
git pull --ff-only

bash scripts/run-container-deploy.sh
