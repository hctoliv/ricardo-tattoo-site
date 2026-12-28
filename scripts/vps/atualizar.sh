#!/usr/bin/env bash
# Roda na VPS a cada 30 minutos (cron): busca os posts do Instagram e publica se mudou.
# Usa um clone só para isto: o que não estiver no GitHub é descartado a cada execução.
# Requisitos: node, python3 com Pillow, git com permissão de push, e dentro do clone:
#   npm install --no-save playwright@1 && npx playwright install --with-deps chromium
# Cron: */30 * * * * /CAMINHO/DO/CLONE/scripts/vps/atualizar.sh >> /CAMINHO/DO/LOG 2>&1
set -euo pipefail

main() {
  cd "$(dirname "$(readlink -f "$0")")/../.."
  exec 9>.git/atualizar.lock
  flock -n 9 || { echo "Outra execução em andamento."; exit 0; }
  echo "== $(TZ=America/Sao_Paulo date '+%Y-%m-%d %H:%M:%S')"

  git fetch -q origin main
  git checkout -q main
  git reset -q --hard origin/main
  git clean -fdq reels

  timeout 600 node scripts/atualizar_instagram.js

  if [ -n "$(git status --porcelain reels)" ]; then
    git add -A reels
    git -c user.name="Automacao VPS" -c user.email="41898283+github-actions[bot]@users.noreply.github.com" \
      commit -qm "Atualiza posts do Instagram"
    git push -q origin main
    echo "Publicado."
  fi
}
main "$@"; exit
