#!/usr/bin/env node
// ============================================================================
// supabase-falso.js — imita o PostgREST do Supabase, para teste local
//
// Responde a POST /rest/v1/rpc/licenca_ponto com o estado definido por
// PONTO_FAKE_ESTADO (ok | bloqueado | vazio), e registra cada consulta no
// stdout — serve para provar que o cache de 24h esta poupando rede.
//
// NAO faz parte do pacote distribuido. Vive em ferramentas/.
//
//   node ferramentas/supabase-falso.js --porta 3998
//   PONTO_FAKE_ESTADO=bloqueado node ferramentas/supabase-falso.js
// ============================================================================
'use strict';

const http = require('node:http');

const iPorta = process.argv.indexOf('--porta');
const PORTA = iPorta !== -1 && process.argv[iPorta + 1] ? Number(process.argv[iPorta + 1]) : 3998;
const ESTADO = process.env.PONTO_FAKE_ESTADO || 'ok';

const servidor = http.createServer((req, res) => {
  let corpo = '';
  req.on('data', (c) => { corpo += c; });
  req.on('end', () => {
    // A chave publicavel chega no header apikey — nunca em Authorization.
    const temChave = Boolean(req.headers.apikey);

    if (!temChave) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ message: 'No API key found in request' }));
      console.log('[falso] 401 sem header apikey');
      return;
    }

    let cnpj = '';
    try { cnpj = JSON.parse(corpo).p_cnpj || ''; } catch (_) { /* corpo vazio */ }

    let linhas;
    if (ESTADO === 'vazio') linhas = [];
    else if (ESTADO === 'bloqueado') {
      linhas = [{ cnpj, estado: 'bloqueado', razao_social: 'CLIENTE DE TESTE', motivo: 'Mensalidade em aberto' }];
    } else {
      linhas = [{ cnpj, estado: 'ok', razao_social: 'CLIENTE DE TESTE', motivo: null }];
    }

    console.log('[falso] consulta cnpj=' + cnpj + ' estado=' + ESTADO);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(linhas));
  });
});

servidor.listen(PORTA, '127.0.0.1', () => {
  console.log('[falso] PostgREST de teste em http://127.0.0.1:' + PORTA + ' (estado ' + ESTADO + ')');
});
