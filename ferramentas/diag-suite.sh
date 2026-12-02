#!/bin/bash
# Diagnostico de uma unica suite, com base limpa e servidor proprio.
cd "$(dirname "$0")/.." || exit 1
SUITE=${1:-testar-fechamento}
PORTA=${PORTA:-3971}

pkill -f "servidor.js --porta $PORTA" 2>/dev/null
sleep 1

node app/scripts/migrar.js --reset --seed > /dev/null 2>&1 || echo "falhou migrar"
node app/scripts/re-seed.js > /dev/null 2>&1 || echo "falhou re-seed"
node app/scripts/configurar-licenca.js --cnpj 11.222.333/0001-81 \
  --url http://127.0.0.1:3998 --chave sb_publishable_teste > /dev/null 2>&1

NODE_ENV=development node app/backend/src/servidor.js --porta "$PORTA" > /tmp/diag-srv.log 2>&1 &
SRV=$!
for i in $(seq 1 60); do
  sleep 0.4
  if curl -sf -o /dev/null "http://127.0.0.1:$PORTA/api/ponto/relogio"; then break; fi
done

echo "== servidor: $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$PORTA/api/ponto/relogio) =="
PONTO_URL=http://127.0.0.1:$PORTA timeout 240 node -r ./app/scripts/patch-fetch.js "app/scripts/$SUITE.js" 2>&1
CODIGO=$?
kill $SRV 2>/dev/null
echo "== codigo $CODIGO =="
