/**
 * testar-licenca-middleware.js — bloqueio das rotas administrativas
 *
 * O TESTE QUE MAIS IMPORTA AQUI e' o ultimo: a marcacao de ponto NAO pode ser
 * bloqueada por licenca. Portaria MTP 671/2021, art. 74, I e IV.
 *
 * Roda contra o servidor real? Nao: aqui o middleware e' exercitado direto,
 * com o estado injetado. Assim o teste nao depende de rede, de base semeada
 * nem de ordem de execucao.
 */
'use strict';

const lic = require('../backend/src/licenca/cliente-supabase.js');
const mw = require('../backend/src/licenca/middleware.js');

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

/** Resposta falsa, so para verificar o que o middleware escreveu. */
function resFalsa() {
  return {
    statusCode: null,
    headers: {},
    corpo: null,
    headersSent: false,
    setHeader(k, v) { this.headers[k] = v; },
    end(t) { this.corpo = t; this.headersSent = true; },
  };
}

async function chama(estado, req = {}) {
  mw.definirEstadoParaTeste(estado);
  const res = resFalsa();
  let passou = false;
  const exigir = mw.exigirLicenca(() => null, '/tmp');
  await exigir(req, res, () => { passou = true; });
  return { passou, res, json: res.corpo ? JSON.parse(res.corpo) : null };
}

(async () => {
  /* ---------------------------------------------------------------------- */
  /* 1. Bloqueado bloqueia a administracao                                  */
  /* ---------------------------------------------------------------------- */
  const bloq = await chama({ estado: 'bloqueado', motivo: 'Mensalidade em aberto' });
  checa('licenca bloqueada NAO chama next()', bloq.passou === false);
  checa('licenca bloqueada responde 402', bloq.res.statusCode === 402, String(bloq.res.statusCode));
  checa('erro e LICENCA_BLOQUEADA', bloq.json.erro === 'LICENCA_BLOQUEADA', JSON.stringify(bloq.json));
  checa('mensagem mostra o motivo ao cliente',
    /Mensalidade em aberto/.test(bloq.json.mensagem), bloq.json.mensagem);
  checa('mensagem avisa que a marcacao continua funcionando',
    /ponto continua funcionando/i.test(bloq.json.mensagem), bloq.json.mensagem);

  /* ---------------------------------------------------------------------- */
  /* 2. Liberado passa                                                   */
  /* ---------------------------------------------------------------------- */
  const livre = await chama({ estado: 'ok' });
  checa('licenca ok chama next()', livre.passou === true);
  checa('licenca ok nao escreve resposta', livre.res.headersSent === false);

  /* ---------------------------------------------------------------------- */
  /* 3. Servidor fora do ar NAO bloqueia (nao e' divida do cliente)         */
  /* ---------------------------------------------------------------------- */
  const fora = await chama({ estado: 'offline' });
  checa('servidor fora do ar NAO bloqueia administracao', fora.passou === true);

  /* ---------------------------------------------------------------------- */
  /* 4. Demais estados bloqueiam                                          */
  /* ---------------------------------------------------------------------- */
  for (const e of ['sem_chave', 'desconhecido']) {
    const r = await chama({ estado: e });
    checa('estado ' + e + ' bloqueia', r.passou === false && r.res.statusCode === 402);
  }

  const invalido = await chama({ estado: 'estado_que_nao_existe' });
  checa('estado invalido bloqueia (falha fechada)', invalido.passou === false);

  /* ---------------------------------------------------------------------- */
  /* 5. Sem estado carregado, tenta carregar e nao explode                 */
  /* ---------------------------------------------------------------------- */
  mw.definirEstadoParaTeste(null);
  const res = resFalsa();
  let passo = false;
  // obterBanco devolve null e a configuracao aponta para arquivo inexistente:
  // atualizar() precisa degradar para offline, nao lancar.
  process.env.PONTO_LICENCA_INI = '/tmp/nao-existe-licenca.ini';
  await mw.exigirLicenca(() => null, '/tmp')({}, res, () => { passo = true; });
  checa('sem estado e sem config: nao explode e libera (offline)',
    passo === true, 'status=' + res.statusCode);

  /* ---------------------------------------------------------------------- */
  /* 6. A REGRA INVIOLAVEL: marcacao de ponto nunca passa por aqui          */
  /* ---------------------------------------------------------------------- */
  // Verifica nos arquivos-fonte: nenhuma rota de ponto pode importar o
  // middleware de licenca. E' teste estatico de proposito — pega o erro no
  // momento em que alguem (inclusive eu) ligar o middleware na rota errada.
  const fs = require('node:fs');
  const path = require('node:path');

  const pastaRotas = path.resolve(__dirname, '..', 'backend', 'src', 'rotas');
  const arquivos = fs.readdirSync(pastaRotas).filter((f) => f.endsWith('.js'));

  const culpados = arquivos.filter((f) => {
    const texto = fs.readFileSync(path.join(pastaRotas, f), 'utf8');
    // rotas-licenca.js e' o ARQUIVO DA PROPRIA LICENCA: ele precisa do
    // middleware para ler e reconsultar o estado. O que importa e' que nenhuma
    // rota de PONTO ou de outro dominio o importe.
    const permitidos = ['rotas-admin.js', 'rotas-licenca.js'];
    return /licenca\/middleware/.test(texto) && !permitidos.includes(f);
  });

  checa('somente rotas-admin.js e rotas-licenca.js importam o middleware',
    culpados.length === 0,
    'arquivos com import indevido: ' + culpados.join(', '));

  // E as rotas de marcacao, especificamente, nao podem nem citar licenca.
  const rotaPonto = fs.readFileSync(path.join(pastaRotas, 'rotas-ponto.js'), 'utf8');
  checa('rotas-ponto.js nao menciona licenca',
    !/licenca/i.test(rotaPonto),
    'rotas-ponto.js contem a palavra licenca');

  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('erro fatal:', e); process.exit(1); });
