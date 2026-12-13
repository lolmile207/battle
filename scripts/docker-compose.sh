#!/usr/bin/env bash
set -euo pipefail

if docker info >/dev/null 2>&1; then
  exec docker compose "$@"
fi
if command -v sudo >/dev/null 2>&1 && sudo docker info >/dev/null 2>&1; then
  exec sudo docker compose "$@"
fi

echo "Impossible d'accéder au daemon Docker. Vérifie que Docker tourne et que ton utilisateur a les droits (ou utilise sudo)." >&2
exit 1
