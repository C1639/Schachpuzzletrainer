#!/usr/bin/env bash
# Puzzletrainer - Linux/macOS
set -e
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  PY=$(command -v python3 || command -v python || true)
  [ -z "$PY" ] && { echo "Python 3.8+ fehlt - bitte installieren."; exit 1; }
  echo "Ersteinrichtung (einmalig) ..."
  "$PY" -m venv .venv
fi
if [ ! -f .venv/.ok ]; then
  .venv/bin/python -m pip install --disable-pip-version-check -q -r requirements.txt zstandard requests
  touch .venv/.ok
fi
if [ ! -f puzzles.db ] && [ ! -f trainer.db ]; then
  echo "Start-Puzzles werden eingelesen ..."
  .venv/bin/python -c "import sqlite3; sqlite3.connect('puzzles.db').close()"
  .venv/bin/python tools/import_tool.py csv starter_puzzles.csv
fi
echo "Laeuft auf http://127.0.0.1:8000 - beenden mit Strg+C"
.venv/bin/python tools/open_when_ready.py &
exec .venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8000
