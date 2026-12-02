#!/bin/bash
# Roda a conferencia do manual com base recem-semeada e sem sobra de processo.
cd "$(dirname "$0")/.." || exit 1
pkill -f "servidor.js --porta 4541" 2>/dev/null
sleep 1
rm -f /tmp/man.db /tmp/man.db-wal /tmp/man.db-shm
node app/scripts/migrar.js --reset --seed > /dev/null 2>&1 || { echo "falhou seed"; exit 1; }
node app/scripts/re-seed.js > /dev/null 2>&1 || { echo "falhou re-seed"; exit 1; }
node ferramentas/conferir-manual-batidas.js
