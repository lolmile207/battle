#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

bash scripts/ensure-docker.sh

if ! docker compose version >/dev/null 2>&1; then
  if ! command -v sudo >/dev/null 2>&1 || ! sudo docker compose version >/dev/null 2>&1; then
    echo "Le plugin Docker Compose v2 est requis. Installe docker-compose-plugin puis relance." >&2
    exit 1
  fi
fi

COMPOSE=(bash scripts/docker-compose.sh)
echo "[deploy] Construction de l'image Docker..."
"${COMPOSE[@]}" build --pull

echo "[deploy] Tests dans le conteneur..."
"${COMPOSE[@]}" run --rm --no-deps battle npm test

echo "[deploy] Démarrage / mise à jour du service..."
"${COMPOSE[@]}" up -d --remove-orphans
"${COMPOSE[@]}" ps

echo
echo "Déploiement terminé."
PORT_TO_SHOW="${BATTLE_PORT:-$(sed -n 's/^BATTLE_PORT=//p' .env 2>/dev/null | tail -n 1)}"
echo "URL : http://<IP_DE_LA_VM>:${PORT_TO_SHOW:-3000}"
echo "Logs : make logs"
