#!/bin/bash
# ============================================================================
# Bateria oficial do Controle de Ponto
#
#   bash ferramentas/rodar-suites.sh
#
# O script e' dono do ciclo inteiro, de proposito:
#   base recem-semeada -> Supabase falso -> licenca apontada -> servidor ->
#   suites -> limpeza.
#
# POR QUE O SCRIPT SOBE O SERVIDOR
#   A licenca e' carregada no BOOT e guardada em memoria. Configurar o
#   licenca.ini com o servidor ja' rodando nao adianta: ele continua com o
#   estado antigo e as suites administrativas tomam 402. Ja' aconteceu duas
#   vezes; por isso a ordem agora e' imposta por codigo.
#
# POR QUE RESETAR A BASE
#   As suites consomem estado de proposito (marcacoes, decisoes de triagem).
#   Rodar duas vezes seguidas contra a mesma base da falha FALSA: a segunda
#   encontra o backlog ja' decidido. Banco recem-semeado, servidor recem-subido.
#
# AO FINAL
#   O pacote volta ao estado NAO ATIVADO (--finalizar). Nunca deixar uma URL
#   de laboratorio gravada: um pacote gerado depois a levaria para o cliente.
# ============================================================================
cd "$(dirname "$0")/.." || exit 1

PORTA=${PORTA:-3997}
PORTA_FAKE=${PORTA_FAKE:-3998}
CNPJ_TESTE=11.222.333/0001-81

encerrar() {
  [ -n "$PID_SRV" ]  && kill "$PID_SRV"  2>/dev/null
  [ -n "$PID_FAKE" ] && kill "$PID_FAKE" 2>/dev/null
  node app/scripts/configurar-licenca.js --finalizar > /dev/null 2>&1
  return 0
}
trap encerrar EXIT INT TERM

echo "== base =="
node app/scripts/migrar.js --reset --seed > /dev/null 2>&1 || { echo "falhou migrar"; exit 1; }
node app/scripts/re-seed.js > /dev/null 2>&1 || { echo "falhou re-seed"; exit 1; }
echo "   ok"

echo "== supabase falso =="
node ferramentas/supabase-falso.js --porta "$PORTA_FAKE" > /tmp/fake-supabase.log 2>&1 &
PID_FAKE=$!
sleep 1
echo "   ok (porta $PORTA_FAKE)"

echo "== licenca =="
node app/scripts/configurar-licenca.js --cnpj $CNPJ_TESTE \
  --url "http://127.0.0.1:$PORTA_FAKE" --chave sb_publishable_teste > /dev/null 2>&1 \
  || { echo "falhou configurar"; exit 1; }
echo "   ok"

echo "== servidor =="

# ---------------------------------------------------------------------------
# A PORTA PRECISA ESTAR LIVRE
#
# MEDIDO em 02/12/2026: um servidor de teste esquecido na 3997 fez o servidor
# real nao subir (EADDRINUSE) e as suites falaram com o processo ERRADO — 83
# falhas que pareciam regressao do produto e eram ambiente. O script nao
# percebia porque o /api/ponto/relogio respondia (no outro processo).
#
# Duas guardas:
#   1. se a porta estiver ocupada, escolhe a proxima livre;
#   2. se o servidor nao subir, ABORTA — nunca rodar suites contra um servidor
#      que nao e' o que este script subiu.
# ---------------------------------------------------------------------------
porta_livre() {
  node -e "const n=require('node:net');const s=n.createServer();s.once('error',()=>process.exit(1));s.once('listening',()=>s.close(()=>process.exit(0)));s.listen($1,'127.0.0.1');" 2>/dev/null
}

PORTA_ORIGINAL=$PORTA
tentativa=0
while ! porta_livre "$PORTA"; do
  echo "   porta $PORTA ocupada por outro processo; tentando $((PORTA+1))"
  PORTA=$((PORTA+1))
  tentativa=$((tentativa+1))
  if [ $tentativa -gt 20 ]; then
    echo "   ERRO: nenhuma porta livre entre $PORTA_ORIGINAL e $PORTA. Pare o que esta rodando." >&2
    exit 1
  fi
done

NODE_ENV=development node app/backend/src/servidor.js --porta "$PORTA" > /tmp/srv-suites.log 2>&1 &
PID_SRV=$!

SUBIU=0
for i in $(seq 1 60); do
  sleep 0.5
  if node -e "fetch('http://127.0.0.1:$PORTA/api/ponto/relogio').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then SUBIU=1; break; fi
  # se o processo morreu, nao adianta esperar
  if ! kill -0 "$PID_SRV" 2>/dev/null; then break; fi
done

if [ "$SUBIU" -ne 1 ]; then
  echo "" >&2
  echo "   ERRO: o servidor nao subiu na porta $PORTA. Nada foi testado." >&2
  tail -5 /tmp/srv-suites.log >&2
  exit 1
fi

if ! grep -q "Licenca: LIBERADA" /tmp/srv-suites.log; then
  echo "   ATENCAO: a licenca nao ficou LIBERADA."
  grep -i "licenca" /tmp/srv-suites.log | tail -3
  echo "   As suites administrativas vao falhar por 402. Corrija antes de ler o resultado."
fi
echo "   ok (porta $PORTA)"

TOTAL_OK=0; TOTAL_FALHA=0; FALHAS=""
DOMINIO="testar-calculo testar-triagem testar-fechamento testar-relatorio testar-ciencia testar-ajuste-horario testar-cadeia-ajustes testar-admin testar-migracao"
SEGURANCA="testar-admin-login testar-admin-escrita testar-senha testar-sessao"
LICENCA="testar-cnpj testar-configuracao testar-licenca testar-licenca-middleware testar-configurar-licenca-cli testar-regras-pacote testar-listas-pacote testar-licenca-ui testar-contador-licenca medir-contraste-tema varrer-defeitos-ui"

somar() {
  local L="$1" S="$2"
  [ -z "$L" ] && { L="SEM RESULTADO"; FALHAS="$FALHAS $S"; }
  echo "$S -> $L$3"
  local N F
  N=$(echo "$L" | grep -oE "^[0-9]+")
  F=$(echo "$L" | grep -oE "[0-9]+ falharam" | grep -oE "[0-9]+")
  [ -n "$N" ] && TOTAL_OK=$((TOTAL_OK+N))
  [ -n "$F" ] && TOTAL_FALHA=$((TOTAL_FALHA+F))
}

echo
echo "== suites de licenca (sem servidor) =="
for s in $LICENCA; do
  timeout 120 node app/scripts/$s.js > /tmp/suite.log 2>&1
  somar "$(grep -oE "[0-9]+ OK, [0-9]+ falha" /tmp/suite.log | tail -1 | sed 's/ falha/ falharam/')" "$s"
done

echo
echo "== suites de dominio (com token) =="
for s in $DOMINIO; do
  PONTO_URL=http://127.0.0.1:$PORTA timeout 220 node -r ./app/scripts/patch-fetch.js app/scripts/$s.js > /tmp/suite.log 2>&1
  somar "$(grep -oiE "[0-9]+ passaram, [0-9]+ falharam" /tmp/suite.log | tail -1)" "$s"
done

echo
echo "== suites de seguranca (SEM token) =="
for s in $SEGURANCA; do
  PONTO_URL=http://127.0.0.1:$PORTA timeout 220 node app/scripts/$s.js > /tmp/suite.log 2>&1
  somar "$(grep -oiE "[0-9]+ passaram, [0-9]+ falharam" /tmp/suite.log | tail -1)" "$s" " (sem preload)"
done

echo
echo "==================================="
echo "TOTAL: $TOTAL_OK assercoes, $TOTAL_FALHA falhas"
[ -n "$FALHAS" ] && echo "SEM RESULTADO:$FALHAS"
