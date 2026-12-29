#!/bin/bash
# Doppelklick im Finder startet den Spielserver.
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null; then echo "Node.js fehlt. Bitte von https://nodejs.org installieren."; read -r -p "Eingabetaste zum Schließen"; exit 1; fi
[ -d node_modules ] || npm install --no-fund --no-audit
(sleep 1.5; open "http://localhost:${PORT:-3000}") &
npm start --silent
read -r -p "Beendet. Eingabetaste zum Schließen"
