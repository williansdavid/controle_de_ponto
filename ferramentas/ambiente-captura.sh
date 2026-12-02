#!/bin/bash
# Sobe o ambiente completo para capturar o manual: base limpa, licenca
# liberada (Supabase falso) e servidor. Sem isso o login admin da 402 e a
# captura grava "LOGIN FALHOU" em todas as telas.
cd "$(dirname "$0")/.." || exit 1
PORTA=${PORTA:-4551}
PORTA_FAKE=${PORTA_FAKE:-3998}

pkill -f "servidor.js --porta $PORTA" 2>/dev/null
pkill -f supabase-falso 2>/dev/null
sleep 1

node app/scripts/migrar.js --reset --seed > /dev/null 2>&1 || { echo "falhou seed"; exit 1; }
node app/scripts/re-seed.js > /dev/null 2>&1 || { echo "falhou re-seed"; exit 1; }

node ferramentas/supabase-falso.js --porta "$PORTA_FAKE" > /tmp/fake-manual.log 2>&1 &
sleep 2

node app/scripts/configurar-licenca.js --cnpj 11.222.333/0001-81 \
  --url "http://127.0.0.1:$PORTA_FAKE" --chave sb_publishable_teste > /dev/null 2>&1

NODE_ENV=development node app/backend/src/servidor.js --porta "$PORTA" > /tmp/srv-manual.log 2>&1 &
SRV=$!

for i in $(seq 1 60); do
  sleep 0.5
  if curl -sf -o /dev/null "http://127.0.0.1:$PORTA/api/ponto/relogio"; then break; fi
done

echo "servidor: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$PORTA/api/ponto/relogio)"
echo "login: $(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:$PORTA/api/admin/login \
  -H 'Content-Type: application/json' -d '{"usuario":"administrador","senha":"ponto123"}')"

PONTO_URL="http://127.0.0.1:$PORTA" node "$1"
CODIGO=$?

kill $SRV 2>/dev/null
pkill -f supabase-falso 2>/dev/null
node app/scripts/configurar-licenca.js --finalizar > /dev/null 2>&1
exit $CODIGO
