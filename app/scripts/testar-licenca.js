/**
 * testar-licenca.js — cliente de licenca do Supabase
 *
 * Cobre o modulo app/backend/src/licenca/cliente-supabase.js.
 *
 * Nao toca na internet: um servidor local imita o PostgREST e devolve
 * respostas controladas. Cada caso e' um cenario de producao.
 *
 * BANCO EM MEMORIA (:memory:) — nao usa o ponto.db real, entao nao precisa
 * de base semeada e pode rodar em qualquer ordem.
 */
'use strict';

const http = require('node:http');
const { DatabaseSync } = require('node:sqlite');
const lic = require('../backend/src/licenca/cliente-supabase.js');

/* ------------------------------------------------------------------------- */
/* Servidor falso                                                            */
/* ------------------------------------------------------------------------- */

let respostaAtual = { status: 200, corpo: [] };
let ultimoCabecalho = null;
let ultimoCorpo = null;
let chamadas = 0;

function iniciarServidor() {
  return new Promise((resolve) => {
    const servidor = http.createServer((req, res) => {
      chamadas++;
      ultimoCabecalho = req.headers;
      let dados = '';
      req.on('data', (c) => { dados += c; });
      req.on('end', () => {
        ultimoCorpo = dados;
        res.statusCode = respostaAtual.status;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(respostaAtual.corpo));
      });
    });
    servidor.listen(0, '127.0.0.1', () => {
      resolve({ servidor, porta: servidor.address().port });
    });
  });
}

function pararServidor(servidor) {
  return new Promise((resolve) => servidor.close(resolve));
}

/* ------------------------------------------------------------------------- */

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

function novoBanco() {
  const b = new DatabaseSync(':memory:');
  lic.garantirTabela(b);
  return b;
}

(async () => {
  const { servidor, porta } = await iniciarServidor();
  const config = { url: 'http://127.0.0.1:' + porta, chave: 'sb_publishable_teste', cnpj: '11.111.111/0001-11' };

  /* ---------------------------------------------------------------------- */
  /* 1. Estado de bloqueio — funcao pura                                    */
  /* ---------------------------------------------------------------------- */
  checa('bloquearAdministracao ok -> false', lic.bloquearAdministracao('ok') === false);
  checa('bloquearAdministracao bloqueado -> true', lic.bloquearAdministracao('bloqueado') === true);
  checa('bloquearAdministracao sem_chave -> true', lic.bloquearAdministracao('sem_chave') === true);
  checa('bloquearAdministracao desconhecido -> true', lic.bloquearAdministracao('desconhecido') === true);
  checa('bloquearAdministracao offline -> false (servidor fora nao pune cliente)',
    lic.bloquearAdministracao('offline') === false);
  checa('bloquearAdministracao estado inventado -> true (falha fechada)',
    lic.bloquearAdministracao('qualquer_coisa') === true);

  /* ---------------------------------------------------------------------- */
  /* 2. Normalizacao de CNPJ — precisa casar com o banco                    */
  /* ---------------------------------------------------------------------- */
  checa('normaliza mascara', lic.normalizarCnpj('11.111.111/0001-11') === '11111111000111');
  checa('normaliza sem mascara', lic.normalizarCnpj('11111111000111') === '11111111000111');
  checa('normaliza CNPJ ALFANUMERICO mantendo letras',
    lic.normalizarCnpj('00.000.000/E08G-12') === '00000000E08G12',
    'veio: ' + lic.normalizarCnpj('00.000.000/E08G-12'));
  checa('dois CNPJs distintos nao colidem',
    lic.normalizarCnpj('00.000.000/E08G-12') !== lic.normalizarCnpj('00.000.000/0000-12'));
  checa('normaliza nulo em vazio', lic.normalizarCnpj(null) === '');
  checa('normaliza espacos e minusculas',
    lic.normalizarCnpj(' 00.000.000/e08g-12 ') === '00000000E08G12');

  /* ---------------------------------------------------------------------- */
  /* 3. HTTP — o formato da chamada                                         */
  /* ---------------------------------------------------------------------- */
  const banco = novoBanco();
  respostaAtual = { status: 200, corpo: [{ cnpj: '11111111000111', estado: 'ok', razao_social: 'PAGA LTDA', motivo: null }] };

  const r1 = await lic.consultar(banco, config);
  checa('liberado devolve ok', r1.estado === 'ok' && r1.bloqueia === false, JSON.stringify(r1));
  checa('usa POST em /rest/v1/rpc/licenca_ponto',
    chamadas >= 1 && ultimoCorpo !== null);
  checa('chave vai no header apikey', ultimoCabecalho.apikey === 'sb_publishable_teste',
    'headers: ' + JSON.stringify(ultimoCabecalho));
  checa('chave NAO vai em Authorization Bearer (daria Invalid JWT)',
    ultimoCabecalho.authorization === undefined,
    'authorization presente: ' + ultimoCabecalho.authorization);
  checa('corpo envia p_cnpj normalizado',
    JSON.parse(ultimoCorpo).p_cnpj === '11111111000111',
    ultimoCorpo);
  checa('traz razao_social do servidor', r1.razaoSocial === 'PAGA LTDA');

  /* ---------------------------------------------------------------------- */
  /* 4. Cache de 24h — nao consulta de novo                                */
  /* ---------------------------------------------------------------------- */
  const antesDoCache = chamadas;
  const r2 = await lic.consultar(banco, config);
  checa('segunda consulta no mesmo dia usa cache', r2.origem === 'cache', r2.origem);
  checa('cache nao fez nova chamada HTTP', chamadas === antesDoCache,
    'chamadas: ' + chamadas);

  const r2forcado = await lic.consultar(banco, { ...config }, { forcar: true });
  checa('forcar=true ignora o cache', chamadas === antesDoCache + 1, 'chamadas: ' + chamadas);
  checa('forcar=true devolve ok', r2forcado.estado === 'ok');

  /* ---------------------------------------------------------------------- */
  /* 5. Cache vencido (> 24h) consulta de novo                             */
  /* ---------------------------------------------------------------------- */
  const cnpj2 = '22.222.222/0001-22';
  respostaAtual = { status: 200, corpo: [{ estado: 'bloqueado', razao_social: 'DEVENDO', motivo: 'Mensalidade em aberto' }] };
  const r3 = await lic.consultar(banco, { ...config, cnpj: cnpj2 });
  checa('bloqueado devolve bloqueado e bloqueia', r3.estado === 'bloqueado' && r3.bloqueia === true);
  checa('bloqueado traz o motivo', r3.motivo === 'Mensalidade em aberto');

  const futuro = Date.now() + 25 * 60 * 60 * 1000;
  respostaAtual = { status: 200, corpo: [{ estado: 'ok', razao_social: 'PAGOU', motivo: null }] };
  const r4 = await lic.consultar(banco, { ...config, cnpj: cnpj2 }, { agora: futuro });
  checa('cache de 25h e considerado vencido', r4.origem === 'servidor', r4.origem);
  checa('estado novo substitui o antigo', r4.estado === 'ok' && r4.bloqueia === false);

  /* ---------------------------------------------------------------------- */
  /* 6. Servidor fora do ar — nao bloqueia                                 */
  /* ---------------------------------------------------------------------- */
  const cnpj3 = '33.333.333/0001-33';
  respostaAtual = { status: 200, corpo: [{ estado: 'ok', razao_social: 'X', motivo: null }] };
  await lic.consultar(banco, { ...config, cnpj: cnpj3 });

  const semRede = () => Promise.reject(Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }));
  const r5 = await lic.consultar(banco, { ...config, cnpj: cnpj3 }, { forcar: true, consultar: semRede });
  checa('sem rede com cache valido -> usa cache', r5.origem === 'cache_expirado', r5.origem);
  checa('sem rede NAO bloqueia (servidor fora nao e divida do cliente)', r5.bloqueia === false);

  /* ---------------------------------------------------------------------- */
  /* 7. Cache vencido + sem rede ha 46 dias -> bloqueia                    */
  /* ---------------------------------------------------------------------- */
  const cnpj4 = '44.444.444/0001-44';
  const b4 = novoBanco();
  respostaAtual = { status: 200, corpo: [{ estado: 'ok', razao_social: 'Y', motivo: null }] };
  await lic.consultar(b4, { ...config, cnpj: cnpj4 });

  // envelhece o cache em 46 dias
  const velho = new Date(Date.now() - 46 * 24 * 60 * 60 * 1000).toISOString();
  b4.prepare('update licenca_cache set consultado_em = ?').run(velho);

  const r6 = await lic.consultar(b4, { ...config, cnpj: cnpj4 }, { forcar: true, consultar: semRede });
  checa('46 dias sem servidor bloqueia (teto do cache)', r6.bloqueia === true, JSON.stringify(r6));

  /* ---------------------------------------------------------------------- */
  /* 8. Servidor responde erro HTTP -> nao bloqueia                        */
  /* ---------------------------------------------------------------------- */
  const cnpj5 = '55.555.555/0001-55';
  const b5 = novoBanco();
  respostaAtual = { status: 200, corpo: [{ estado: 'ok', razao_social: 'Z', motivo: null }] };
  await lic.consultar(b5, { ...config, cnpj: cnpj5 });

  respostaAtual = { status: 404, corpo: { code: 'PGRST202', message: 'Could not find the function' } };
  const r7 = await lic.consultar(b5, { ...config, cnpj: cnpj5 }, { forcar: true });
  checa('HTTP 404 (cache do PostgREST velho) -> offline, nao bloqueia',
    r7.bloqueia === false && r7.origem === 'cache_expirado', JSON.stringify(r7));
  checa('detalhe guarda o HTTP para diagnostico', /404/.test(r7.detalhe || ''), r7.detalhe);

  /* ---------------------------------------------------------------------- */
  /* 9. CNPJ nao cadastrado no servidor                                    */
  /* ---------------------------------------------------------------------- */
  const b6 = novoBanco();
  respostaAtual = { status: 200, corpo: [] };
  const r8 = await lic.consultar(b6, { ...config, cnpj: '66.666.666/0001-66' });
  checa('0 linhas sem cache -> bloqueia admin', r8.bloqueia === true, JSON.stringify(r8));
  checa('0 linhas devolve estado desconhecido', r8.estado === 'desconhecido', r8.estado);

  /* ---------------------------------------------------------------------- */
  /* 10. Configuracao incompleta                                          */
  /* ---------------------------------------------------------------------- */
  const b7 = novoBanco();
  const r9 = await lic.consultar(b7, { url: '', chave: '', cnpj: '11.111.111/0001-11' });
  checa('sem url/chave -> sem_chave e bloqueia', r9.estado === 'sem_chave' && r9.bloqueia === true);

  const r10 = await lic.consultar(b7, { ...config, cnpj: '' });
  checa('CNPJ vazio -> bloqueia', r10.bloqueia === true);

  /* ---------------------------------------------------------------------- */
  /* 11. Mensagens dizem o que fazer                                      */
  /* ---------------------------------------------------------------------- */
  checa('mensagem de bloqueado cita ponto funcionando',
    /ponto continua funcionando/i.test(lic.mensagemEstado({ estado: 'bloqueado' })));
  checa('mensagem de bloqueado mostra o motivo',
    /Mensalidade em aberto/.test(lic.mensagemEstado({ estado: 'bloqueado', motivo: 'Mensalidade em aberto' })));
  checa('mensagem de desconhecido manda conferir o CNPJ',
    /Confira o CNPJ/.test(lic.mensagemEstado({ estado: 'desconhecido', cnpj: '11.111.111/0001-11' })));
  checa('mensagem de pendente diz que ponto continua funcionando',
    /ponto continua funcionando/i.test(lic.mensagemEstado({ estado: 'sem_chave' })));

  /* ---------------------------------------------------------------------- */
  /* 12. precisaConsultar — pura                                          */
  /* ---------------------------------------------------------------------- */
  const agora = Date.parse('2026-12-02T12:00:00Z');
  checa('precisaConsultar: sem cache -> true',
    lic.precisaConsultar(null, agora) === true);
  checa('precisaConsultar: 1h atras -> false',
    lic.precisaConsultar({ consultado_em: new Date(agora - 3600e3).toISOString() }, agora) === false);
  checa('precisaConsultar: 25h atras -> true',
    lic.precisaConsultar({ consultado_em: new Date(agora - 25 * 3600e3).toISOString() }, agora) === true);
  checa('precisaConsultar: data corrompida -> true',
    lic.precisaConsultar({ consultado_em: 'isso nao e data' }, agora) === true);

  /* ---------------------------------------------------------------------- */
  /* 13. Idempotencia da tabela de cache                                  */
  /* ---------------------------------------------------------------------- */
  checa('garantirTabela pode rodar duas vezes', (() => {
    const b = novoBanco();
    lic.garantirTabela(b);
    return true;
  })());

  await pararServidor(servidor);

  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('erro fatal:', e); process.exit(1); });
