#!/bin/bash
# Roda as 12 suites do backend em sequencia.
# As de DOMINIO usam patch-fetch (token automatico); as de SEGURANCA NAO,
# porque elas provam justamente a ausencia de sessao.
cd /home/ethos/.assistant/workspace/work/ponto || exit 1

TOTAL_OK=0; TOTAL_FALHA=0; FALHAS=""
DOMINIO="testar-calculo testar-triagem testar-fechamento testar-relatorio testar-ciencia testar-ajuste-horario testar-cadeia-ajustes testar-admin testar-migracao"
SEGURANCA="testar-admin-login testar-admin-escrita testar-senha testar-sessao"

for s in $DOMINIO; do
  PONTO_URL=http://127.0.0.1:3997 timeout 220 node -r ./app/scripts/patch-fetch.js app/scripts/$s.js > /tmp/suite.log 2>&1
  L=$(grep -oiE "[0-9]+ passaram, [0-9]+ falharam" /tmp/suite.log | tail -1)
  [ -z "$L" ] && { L="SEM RESULTADO"; FALHAS="$FALHAS $s"; }
  echo "$s -> $L"
  N=$(echo "$L" | grep -oE "^[0-9]+"); F=$(echo "$L" | grep -oE "[0-9]+ falharam" | grep -oE "[0-9]+")
  [ -n "$N" ] && TOTAL_OK=$((TOTAL_OK+N)); [ -n "$F" ] && TOTAL_FALHA=$((TOTAL_FALHA+F))
done

for s in $SEGURANCA; do
  PONTO_URL=http://127.0.0.1:3997 timeout 220 node app/scripts/$s.js > /tmp/suite.log 2>&1
  L=$(grep -oiE "[0-9]+ passaram, [0-9]+ falharam" /tmp/suite.log | tail -1)
  [ -z "$L" ] && { L="SEM RESULTADO"; FALHAS="$FALHAS $s"; }
  echo "$s -> $L (sem preload)"
  N=$(echo "$L" | grep -oE "^[0-9]+"); F=$(echo "$L" | grep -oE "[0-9]+ falharam" | grep -oE "[0-9]+")
  [ -n "$N" ] && TOTAL_OK=$((TOTAL_OK+N)); [ -n "$F" ] && TOTAL_FALHA=$((TOTAL_FALHA+F))
done

echo "==================================="
echo "TOTAL: $TOTAL_OK assercoes, $TOTAL_FALHA falhas"
[ -n "$FALHAS" ] && echo "SEM RESULTADO:$FALHAS"
