#!/bin/bash
# Bateria final: limpa tudo, roda a bateria oficial, grava so' o resumo.
cd "$(dirname "$0")/.." || exit 1
pkill -f "servidor.js" 2>/dev/null
pkill -f supabase-falso 2>/dev/null
sleep 1
node app/scripts/configurar-licenca.js --finalizar >/dev/null 2>&1
bash ferramentas/rodar-suites.sh > /tmp/final.log 2>&1
grep -E "^testar-|^TOTAL|SEM RESULTADO" /tmp/final.log
