#!/usr/bin/env bash
set -euo pipefail

if command -v docker >/dev/null 2>&1; then
  exit 0
fi

if [[ ! -r /etc/os-release ]]; then
  echo "Docker n'est pas installé. Installe Docker Engine et le plugin Docker Compose v2, puis relance make deploy." >&2
  exit 1
fi

. /etc/os-release
if [[ "${ID:-}" != "ubuntu" && "${ID:-}" != "debian" && " ${ID_LIKE:-} " != *" debian "* ]]; then
  echo "Docker n'est pas installé. L'installation automatique est prévue pour Debian/Ubuntu uniquement." >&2
  echo "Installe Docker Engine avec le plugin Compose v2, puis relance make deploy." >&2
  exit 1
fi

if ! command -v sudo >/dev/null 2>&1; then
  echo "Docker doit être installé, mais sudo est introuvable. Installe Docker Engine et Compose v2 en tant qu'administrateur." >&2
  exit 1
fi

echo "[deploy] Docker absent : installation via le script officiel Docker (Debian/Ubuntu)..."
sudo apt-get update
sudo apt-get install -y ca-certificates curl
installer="$(mktemp)"
trap 'rm -f "$installer"' EXIT
curl -fsSL https://get.docker.com -o "$installer"
sudo sh "$installer"
