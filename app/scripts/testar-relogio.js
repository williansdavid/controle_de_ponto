// ============================================================================
// Teste da decisao de relogio — Etapa 3
//
// PARTE A: decisao unitaria, por injecao direta no modulo do processo
// PARTE B: fluxo HTTP completo, injetando no SERVIDOR via rota de teste
//
// A Parte B prova o criterio de aceite: relogio divergente em mais de 5 min
// bloqueia a marcacao com 409 RELOGIO_DIVERGENTE, nao grava nada, registra
// evento em evento_auditoria, e a marcacao volta a funcionar automaticamente
// quando o relogio e corrigido.
//
// CORRECAO v2: o caminho do segredo usa PASTA_DADOS do banco.js, o mesmo
// usado pela rota de teste. Antes os dois lados calculavam caminhos
// diferentes e o arquivo nunca era encontrado.
//
// CORRECAO v3 (01/12/2026) — A LISTA DE COLABORADORES USA ROTA EXISTENTE
//
// O DEFEITO
//
// A escolha do alvo para a Parte B chamava GET /api/ponto/tela-descanso. Essa
// rota FOI REMOVIDA na Etapa 7, justamente por expor nomes de colaborador —
// e a propria testar-frontend-login valida a remocao:
//
//   OK   GET /api/ponto/tela-descanso nao existe mais
//
// A resposta era 404, `descanso.corpo.colaboradores` ficava undefined, o laco
// nao rodava, `alvo` ficava null, e a suite abortava ANTES de imprimir a linha
// "Resultado:". Uma unica linha desatualizada derrubava 15 verificacoes que ja
// tinham passado e as 12 seguintes que nunca rodavam.
//
// O QUE MUDOU
//
// 1. A lista vem de GET /api/colaboradores, que existe, responde 200 sem
//    sessao e devolve { ok, colaboradores: [{ id, nome, ... }] }.
// 2. A escolha do alvo virou funcao, para poder ser chamada de novo. O
//    criterio continua o mesmo: ciclo aberto e ZERO marcacoes hoje, que e o
//    que o fluxo HTTP precisa para provar que o bloqueio nao gravou nada.
// 3. O aborto por falta de alvo passou a IMPRIMIR o resultado parcial antes
//    de sair. Uma suite que morre sem dizer o placar esconde o que passou.
//
// Uso: node testar-relogio.js
// ============================================================================
const fs = require('node:fs');
const relogio = require('../backend/src/seguranca/relogio.js');
const { obterBanco, fecharBanco, PASTA_DADOS } = require('../backend/src/config/banco.js');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const ARQUIVO_SEGREDO = require('node:path').join(PASTA_DADOS, '.segredo-teste');

let passou = 0;
let falhou = 0;

function verificar(descricao, condicao, detalhe = '') {
  if (condicao) {
    console.log('  OK   ' + descricao);
    passou++;
  } else {
    console.log('  FALHA ' + descricao + (detalhe ? ' :: ' + detalhe : ''));
    falhou++;
  }
}

function imprimirResultado() {
  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
}

async function enviar(caminho, corpo, token) {
  const cabecalhos = { 'Content-Type': 'application/json' };
  if (token) cabecalhos.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + caminho, {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify(corpo || {}),
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

async function buscar(caminho) {
  const r = await fetch(BASE + caminho);
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

async function testeInjetar(segredo, derivaSegundos, ttlMs) {
  const r = await fetch(BASE + '/api/ponto/_teste/relogio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Teste-Relogio': segredo },
    body: JSON.stringify({ derivaSegundos, ttlMs }),
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

async function testeLimpar(segredo) {
  const r = await fetch(BASE + '/api/ponto/_teste/relogio', {
    method: 'DELETE',
    headers: { 'X-Teste-Relogio': segredo },
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

function lerSegredo() {
  try {
    if (!fs.existsSync(ARQUIVO_SEGREDO)) return null;
    const texto = fs.readFileSync(ARQUIVO_SEGREDO, 'utf8').trim();
    return texto.length > 0 ? texto : null;
  } catch (_) {
    return null;
  }
}

/**
 * Escolhe um colaborador com ciclo aberto e ZERO marcacoes hoje.
 *
 * O criterio nao mudou desde a v1: o fluxo HTTP precisa de alguem que possa
 * marcar a PRIMEIRA batida do dia. Sem isso, o bloqueio nao pode ser provado.
 *
 * v3: a lista vem de /api/colaboradores. A rota /api/ponto/tela-descanso foi
 * removida na Etapa 7 e devolvia 404, o que fazia o laco nunca rodar.
 */
async function escolherAlvo() {
  const lista = await buscar('/api/colaboradores');
  if (lista.status !== 200 || !lista.corpo || !Array.isArray(lista.corpo.colaboradores)) {
    return { alvo: null, motivo: 'GET /api/colaboradores respondeu ' + lista.status };
  }
  for (const c of lista.corpo.colaboradores) {
    const e = await buscar('/api/ponto/estado?colaboradorId=' + c.id);
    if (e.corpo && e.corpo.ok && e.corpo.estado &&
        e.corpo.estado.proximo !== null && (e.corpo.estado.total || 0) === 0) {
      return { alvo: { id: c.id, nome: c.nome, proximo: e.corpo.estado.proximo }, motivo: null };
    }
  }
  return { alvo: null, motivo: 'todos os colaboradores ja tem marcacao hoje' };
}

async function main() {
  console.log('\nTeste de decisao de relogio\n');

  // ==========================================================================
  // PARTE A: decisao unitaria
  // ==========================================================================
  console.log('=== A) Decisao unitaria ===\n');

  console.log('Deriva 0 (sincronizado)');
  relogio.definirReferenciaParaTeste(Date.now());
  let r = await relogio.verificarAgora();
  verificar('Permite marcacao', r.permite === true);
  verificar('Deriva proxima de 0', Math.abs(r.derivaSegundos) <= 2, 'veio ' + r.derivaSegundos);
  verificar('Fonte de injecao', r.fonte === 'injecao_teste');
  verificar('Sem motivo de bloqueio', r.motivo === null);

  console.log('\nDeriva de 300 s (limiar exato)');
  relogio.definirReferenciaParaTeste(Date.now() - 300 * 1000);
  r = await relogio.verificarAgora();
  verificar('Permite (<= 300)', r.permite === true, 'deriva ' + r.derivaSegundos);

  console.log('\nDeriva de 301 s (acima do limiar)');
  relogio.definirReferenciaParaTeste(Date.now() - 301 * 1000);
  r = await relogio.verificarAgora();
  verificar('Bloqueia', r.permite === false, 'deriva ' + r.derivaSegundos);
  verificar('Deriva ~301', Math.abs(r.derivaSegundos - 301) <= 2, 'veio ' + r.derivaSegundos);
  verificar('Motivo deriva_acima_da_tolerancia',
    r.motivo === 'deriva_acima_da_tolerancia');

  console.log('\nServidor adiantado (deriva negativa)');
  relogio.definirReferenciaParaTeste(Date.now() + 301 * 1000);
  r = await relogio.verificarAgora();
  verificar('Bloqueia no sentido inverso', r.permite === false, 'deriva ' + r.derivaSegundos);
  verificar('Deriva negativa', r.derivaSegundos < 0, 'veio ' + r.derivaSegundos);

  console.log('\nDeriva de 1 hora');
  relogio.definirReferenciaParaTeste(Date.now() - 3600 * 1000);
  r = await relogio.verificarAgora();
  verificar('Bloqueia', r.permite === false);
  verificar('Deriva ~3600', Math.abs(r.derivaSegundos - 3600) <= 2, 'veio ' + r.derivaSegundos);

  console.log('\nTeto de expiracao da injecao');
  relogio.definirReferenciaParaTeste(Date.now() - 600 * 1000, 1000);
  const estado1 = relogio.estadoInjecao();
  verificar('Injecao ativa logo apos criar', estado1.ativa === true);
  await new Promise((res) => setTimeout(res, 1300));
  const estado2 = relogio.estadoInjecao();
  verificar('Injecao expira sozinha apos o TTL', estado2.ativa === false);

  console.log('\nLimpeza volta ao comportamento real');
  relogio.limparReferenciaParaTeste();
  r = await relogio.verificarAgora();
  verificar('Nao e mais injecao', r.fonte !== 'injecao_teste', 'fonte ' + r.fonte);
  verificar('Fonte real e ntp ou indisponivel',
    r.fonte === 'ntp' || r.fonte === 'indisponivel', 'fonte ' + r.fonte);
  if (r.fonte === 'ntp') {
    verificar('NTP real permite (maquina sincronizada)', r.permite === true,
      'deriva ' + r.derivaSegundos);
  }

  console.log('\nProtecao de producao');
  const anterior = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  let recusou = false;
  try { relogio.definirReferenciaParaTeste(Date.now()); } catch (_) { recusou = true; }
  process.env.NODE_ENV = anterior;
  verificar('Injecao recusada em NODE_ENV=production', recusou === true);

  // ==========================================================================
  // PARTE B: fluxo HTTP de bloqueio no servidor
  // ==========================================================================
  console.log('\n=== B) Fluxo HTTP de bloqueio ===\n');
  console.log('Arquivo do segredo: ' + ARQUIVO_SEGREDO);

  const segredo = lerSegredo();
  verificar('Segredo de teste disponivel', segredo !== null,
    segredo === null ? 'arquivo ausente em ' + ARQUIVO_SEGREDO : '');
  if (!segredo) {
    console.log('\nO servidor precisa ser reiniciado para gravar o segredo.');
    console.log('Pare o servidor, suba de novo, e repita este teste.\n');
    fecharBanco();
    imprimirResultado();
    process.exit(1);
  }

  console.log('\nAutorizacao da rota de teste');
  const semSegredo = await testeInjetar('segredo-errado', 600);
  verificar('Segredo invalido retorna 404 (nao revela a rota)', semSegredo.status === 404,
    'veio ' + semSegredo.status);

  // Escolhe colaborador com ciclo aberto e zero marcacoes hoje (v3).
  const escolha = await escolherAlvo();
  const alvo = escolha.alvo;
  verificar('Existe colaborador limpo para o teste HTTP', alvo !== null,
    escolha.motivo || '');
  if (!alvo) {
    console.log('\nNenhum colaborador sem marcacao hoje. Rode re-seed.js e repita.\n');
    await testeLimpar(segredo);
    fecharBanco();
    imprimirResultado();
    process.exit(1);
  }
  console.log('    Alvo: ' + alvo.nome + ' (id ' + alvo.id + ')');

  const banco = obterBanco();
  const contarSaltos = () => banco
    .prepare('SELECT COUNT(*) AS t FROM evento_auditoria WHERE tipo = ?')
    .get('salto_relogio').t;
  const contarMarcacoesHoje = () => banco
    .prepare(
      `SELECT COUNT(*) AS t FROM marcacao
        WHERE colaborador_id = ?
          AND substr(timestamp_servidor,1,10) = date('now','localtime')
          AND cancelada_em IS NULL`
    )
    .get(alvo.id).t;

  const saltosAntes = contarSaltos();
  const marcacoesAntes = contarMarcacoesHoje();

  // ---------------------------------------------------------------- bloqueio
  console.log('\nInjecao de 10 minutos de deriva no SERVIDOR');
  const injecao = await testeInjetar(segredo, 600);
  verificar('Injecao aceita', injecao.status === 200,
    'veio ' + injecao.status + ' ' + JSON.stringify(injecao.corpo).slice(0, 140));
  verificar('Servidor confirma bloqueio na verificacao',
    injecao.corpo && injecao.corpo.verificacao &&
    injecao.corpo.verificacao.permite === false,
    injecao.corpo ? JSON.stringify(injecao.corpo.verificacao) : 'sem corpo');

  console.log('\nTentativa de marcacao com relogio divergente');
  const login = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'ponto123' });
  verificar('Login funciona mesmo com relogio divergente', login.status === 200);

  const bloqueada = await enviar('/api/ponto/marcar', { tipo: alvo.proximo }, login.corpo.token);
  verificar('Status 409', bloqueada.status === 409,
    'veio ' + bloqueada.status + ' ' + JSON.stringify(bloqueada.corpo).slice(0, 140));
  verificar('Codigo RELOGIO_DIVERGENTE',
    bloqueada.corpo && bloqueada.corpo.erro === 'RELOGIO_DIVERGENTE',
    bloqueada.corpo ? bloqueada.corpo.erro : 'sem corpo');
  verificar('Informa a deriva detectada',
    bloqueada.corpo && typeof bloqueada.corpo.derivaSegundos === 'number',
    bloqueada.corpo ? 'deriva ' + bloqueada.corpo.derivaSegundos : 'sem corpo');
  verificar('Informa a tolerancia de 300 s',
    bloqueada.corpo && bloqueada.corpo.toleranciaSegundos === 300);
  verificar('NENHUMA marcacao gravada', contarMarcacoesHoje() === marcacoesAntes,
    'antes ' + marcacoesAntes + ', depois ' + contarMarcacoesHoje());
  verificar('Evento salto_relogio registrado', contarSaltos() > saltosAntes,
    'antes ' + saltosAntes + ', depois ' + contarSaltos());

  const evento = banco
    .prepare(
      `SELECT tipo, detalhe, usuario_id FROM evento_auditoria
        WHERE tipo = 'salto_relogio' ORDER BY id DESC LIMIT 1`
    )
    .get();
  verificar('Evento tem detalhe preenchido',
    evento && typeof evento.detalhe === 'string' && evento.detalhe.length > 0);
  verificar('Evento identifica o colaborador',
    evento && evento.usuario_id === alvo.id,
    evento ? 'usuario_id ' + evento.usuario_id : 'sem evento');

  // ---------------------------------------------------------------- liberacao
  console.log('\nCorrecao do relogio e liberacao automatica');
  const limpeza = await testeLimpar(segredo);
  verificar('Injecao removida', limpeza.status === 200);
  verificar('Servidor volta a permitir', limpeza.corpo &&
    limpeza.corpo.verificacao && limpeza.corpo.verificacao.permite === true,
    limpeza.corpo ? JSON.stringify(limpeza.corpo.verificacao) : 'sem corpo');

  const login2 = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'ponto123' });
  verificar('Novo login apos correcao', login2.status === 200);

  const liberada = await enviar('/api/ponto/marcar', { tipo: alvo.proximo }, login2.corpo.token);
  verificar('Status 201 apos correcao (liberacao automatica)', liberada.status === 201,
    'veio ' + liberada.status + ' ' + JSON.stringify(liberada.corpo).slice(0, 160));
  verificar('Tipo correto gravado',
    liberada.corpo && liberada.corpo.marcacao && liberada.corpo.marcacao.tipo === alvo.proximo);
  verificar('Marcacao agora existe no banco', contarMarcacoesHoje() === marcacoesAntes + 1,
    'antes ' + marcacoesAntes + ', depois ' + contarMarcacoesHoje());

  await testeLimpar(segredo);
  fecharBanco();

  imprimirResultado();
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((erro) => {
  console.error('\nFalha no teste: ' + erro.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  imprimirResultado();
  process.exitCode = 1;
});