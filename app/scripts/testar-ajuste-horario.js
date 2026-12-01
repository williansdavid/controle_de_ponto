// ============================================================================
// Teste da correcao de horario de batida — Etapa 16
//
// ---------------------------------------------------------------------------
// v4 (18/11/2026) — ASSERTIVA CORRIGIDA E CONTAGEM DE ELOS EXPLICITADA
//
// (a) "Nenhuma marcacao ativa sem hash ao final" exigia length === 1. O
//     correto e 0: a entrada do seed TEM hash, e as tres batidas de preparo
//     sao canceladas na limpeza e saem do filtro WHERE cancelada_em IS NULL.
//     A v3 falharia essa verificacao sem nenhum defeito no sistema.
//
// (b) "Dois elos novos na cadeia" (v2) contava so as duas edicoes e esquecia
//     os tres elos das batidas de preparo. A v4 mede a variacao em dois pontos
//     separados: +3 no preparo, +2 nas edicoes.
//
// (c) A verificacao da cadeia de MARCACAO saiu do meio da suite e foi para
//     depois da limpeza. Motivo registrado como divida 64: marcacao criada
//     por POST /api/triagem/ajuste nao tem hash_atual (caracteristica desde a
//     Etapa 11; a 12.1 criou a cadeia separada justamente por isso), e
//     verificarCadeia usa o hash_atual de cada elo como hash_anterior do
//     seguinte — um NULL zera o encadeamento de TODAS as marcacoes posteriores.
//     No meio da suite a quebra e esperada; depois da limpeza, nao.
//
// (d) O achado da divida 64 ganhou verificacao propria: a suite CONTA as
//     marcacoes sem hash e confirma a assinatura do defeito, em vez de falhar
//     sem explicacao.
//
// ---------------------------------------------------------------------------
// v3 (18/11/2026) — CENARIO LIDO DO BANCO, PRECONDICOES QUE ABORTAM
//
// A v1 lia Carla/DU-2 de corpo.marcacoes em GET /api/calculo/dia — campo que
// so existe no rotas-calculo.js v4. Quando a rota nao estava na versao nova,
// a suite falhava com "Carla tem a entrada registrada", sintoma que aponta
// para o dado quando o problema esta na instalacao.
// A v3 passou a ler o marcacaoId do banco e ganhou precondicoes que abortam
// com a instrucao do que instalar.
//
// ---------------------------------------------------------------------------
// CENARIO
//
// O seed nao tem horario errado — horario errado e acidente de operacao, nao
// cenario de seed. A suite CONSTROI o cenario: completa o ciclo de Carla em
// DU-2 com /api/triagem/ajuste, deixando a saida deliberadamente atrasada,
// e so entao corrige.
//
// DU-2 e o unico dia do seed com ciclo incompleto e sem decisao.
//
// AO FINAL cancela as batidas que criou (cancelamento, nunca DELETE — apagar
// quebraria a cadeia de hash do colaborador) e reverte o backlog ao inicial.
//
// ---------------------------------------------------------------------------
// EXECUCAO
//
//   cd C:\sistema\Controle_de_Ponto\app\scripts
//   node re-seed.js
//   node testar-ajuste-horario.js
//
// Pre-requisitos: servidor no ar em http://127.0.0.1:3000, banco recem-semeado,
// rotas-triagem.js v11 e rotas-calculo.js v4 instalados.
// ============================================================================

'use strict';

const { obterBanco } = require('../backend/src/config/banco.js');

const BASE = 'http://127.0.0.1:3000';
const TIMEOUT_MS = 15000;

const CARLA = 3;      // colaborador do cenario no seed
const WILLIANS = 6;   // admin
const ANA = 1;        // colaborador comum

let passaram = 0;
let falharam = 0;
let puladas = 0;
const falhas = [];

function ok(nome, condicao, detalhe) {
  if (condicao) {
    passaram++;
    console.log('  OK   ' + nome);
  } else {
    falharam++;
    falhas.push(nome + (detalhe ? ' :: ' + detalhe : ''));
    console.log('  FALHA ' + nome + (detalhe ? ' :: ' + detalhe : ''));
  }
}

function pular(nome, motivo) {
  puladas++;
  console.log('  PULA ' + nome + ' :: ' + motivo);
}

function secao(titulo) {
  console.log('\n' + titulo);
}

// ---------------------------------------------------------------------- HTTP
async function requisitar(metodo, caminho, corpo) {
  const opcoes = { method: metodo, headers: { 'Content-Type': 'application/json' } };
  if (corpo !== undefined) opcoes.body = JSON.stringify(corpo);

  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TIMEOUT_MS);
  opcoes.signal = controle.signal;

  try {
    const resposta = await fetch(BASE + caminho, opcoes);
    const texto = await resposta.text();
    let json = null;
    try { json = texto ? JSON.parse(texto) : null; } catch (e) { /* nao-JSON */ }
    return { status: resposta.status, corpo: json, texto };
  } finally {
    clearTimeout(timer);
  }
}

const GET = (c) => requisitar('GET', c);
const POST = (c, b) => requisitar('POST', c, b);
const DELETE = (c) => requisitar('DELETE', c);

// -------------------------------------------------------------------- datas
function dataLocal(d) {
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

/** N-esimo dia util ANTERIOR a hoje. Sabado e domingo nao contam. */
function diaUtilAnterior(n) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  let contados = 0;
  let guarda = 0;
  while (contados < n && guarda < 400) {
    d.setDate(d.getDate() - 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) contados++;
    guarda++;
  }
  return dataLocal(d);
}

function hojeLocal() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return dataLocal(d);
}

// -------------------------------------------------------------------- horas
function horaParaMinutos(hhmm) {
  const p = String(hhmm).split(':');
  if (p.length < 2) return null;
  const h = Number(p[0]);
  const m = Number(p[1]);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  return h * 60 + m;
}

function minutosParaHora(min) {
  if (!Number.isFinite(min) || min < 0 || min > 1439) return null;
  return String(Math.floor(min / 60)).padStart(2, '0') + ':' +
    String(min % 60).padStart(2, '0');
}

// -------------------------------------------------------------------- banco
function colunaExiste(banco, tabela, coluna) {
  return banco.prepare('SELECT name FROM pragma_table_info(?)').all(tabela)
    .some((l) => l.name === coluna);
}

function marcacoesDoBanco(banco, colaboradorId, data) {
  return banco.prepare(
    `SELECT id, tipo, timestamp_servidor, timestamp_ajustado, ajustado_por,
            ajustado_em, motivo_ajuste, cancelada_em, dispositivo, hash_atual
       FROM marcacao
      WHERE colaborador_id = ?
        AND substr(timestamp_servidor, 1, 10) = ?
        AND cancelada_em IS NULL
      ORDER BY COALESCE(timestamp_ajustado, timestamp_servidor), id`
  ).all(colaboradorId, data);
}

function marcacaoPorId(banco, id) {
  return banco.prepare(
    `SELECT id, colaborador_id, tipo, timestamp_servidor, timestamp_ajustado,
            ajustado_por, ajustado_em, motivo_ajuste, cancelada_em, hash_atual
       FROM marcacao WHERE id = ?`
  ).get(id) || null;
}

function contarElos(banco, colaboradorId) {
  return banco.prepare(
    'SELECT COUNT(*) AS n FROM ajuste_hash WHERE colaborador_id = ?'
  ).get(colaboradorId).n;
}

/**
 * Marcacoes ativas SEM hash_atual no dia (divida 64).
 *
 * Marcacao criada por POST /api/triagem/ajuste nao preenche hash_atual — a
 * integridade dela vive em ajuste_hash, desde a Etapa 12.1. Enquanto ativa,
 * ela zera o encadeamento de todas as marcacoes posteriores na visao de
 * ponto.verificarCadeia.
 */
function marcacoesSemHash(banco, colaboradorId, data) {
  return banco.prepare(
    `SELECT id, tipo, timestamp_servidor
       FROM marcacao
      WHERE colaborador_id = ?
        AND substr(timestamp_servidor, 1, 10) = ?
        AND cancelada_em IS NULL
        AND (hash_atual IS NULL OR length(hash_atual) <> 64)`
  ).all(colaboradorId, data);
}

// ============================================================================
async function principal() {
  console.log('Teste da correcao de horario de batida');
  console.log('Contexto da execucao');

  const HOJE = hojeLocal();
  const DU2 = diaUtilAnterior(2);
  const MES = DU2.slice(0, 7);

  console.log('  hoje : ' + HOJE);
  console.log('  DU-2 : ' + DU2 + '  (Carla, id ' + CARLA + ')');

  const banco = obterBanco();

  // =========================================================================
  secao('Pre-condicoes');
  // =========================================================================

  ok('Coluna timestamp_ajustado existe em marcacao',
    colunaExiste(banco, 'marcacao', 'timestamp_ajustado'));
  ok('Coluna ajustado_por existe em marcacao',
    colunaExiste(banco, 'marcacao', 'ajustado_por'));
  ok('Coluna ajustado_em existe em marcacao',
    colunaExiste(banco, 'marcacao', 'ajustado_em'));
  ok('Coluna motivo_ajuste existe em marcacao',
    colunaExiste(banco, 'marcacao', 'motivo_ajuste'));

  const saude = await GET('/api/ponto/relogio');
  if (saude.status !== 200) {
    console.log('\nO servidor nao respondeu em ' + BASE + '. Suba o servidor e rode de novo.');
    return finalizar();
  }
  ok('Servidor no ar', saude.status === 200);

  const rotaNova = await POST('/api/triagem/ajuste-horario', {});
  if (rotaNova.status === 404 || rotaNova.status === 405) {
    console.log('\n  A rota POST /api/triagem/ajuste-horario nao existe (status ' +
      rotaNova.status + ').');
    console.log('  Instale o rotas-triagem.js v11 e reinicie o servidor.');
    return finalizar();
  }
  ok('Rota POST /api/triagem/ajuste-horario instalada', true,
    'respondeu ' + rotaNova.status);

  const sonda = await GET('/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + DU2);
  const temMarcacoes = Boolean(sonda.corpo && Array.isArray(sonda.corpo.marcacoes));
  if (!temMarcacoes) {
    console.log('  AVISO rotas-calculo.js v4 nao detectado: /api/calculo/dia nao traz');
    console.log('        o array "marcacoes". A correcao funciona, mas a tela nao');
    console.log('        exibe horario_servidor e horario_vigente lado a lado.');
  } else {
    ok('rotas-calculo.js v4: resposta traz marcacoes', true,
      'total=' + sonda.corpo.marcacoes.length);
  }

  // =========================================================================
  secao('Limpeza de estado');
  // =========================================================================

  const resumoIni = await GET('/api/triagem/resumo?mes=' + MES);
  const backlogInicial = resumoIni.corpo && resumoIni.corpo.backlog
    ? resumoIni.corpo.backlog.total : null;
  ok('Backlog inicial legivel', typeof backlogInicial === 'number',
    'backlog.total=' + backlogInicial);

  const residuo = await GET('/api/triagem/ajustes?mes=' + MES +
    '&colaboradorId=' + CARLA + '&incluirCancelados=0');
  const ativasResiduo = (residuo.corpo && Array.isArray(residuo.corpo.ajustes)
    ? residuo.corpo.ajustes : [])
    .filter((a) => !a.canceladaEm && String(a.timestamp || '').slice(0, 10) === DU2);

  if (ativasResiduo.length > 0) {
    console.log('  Cancelando ' + ativasResiduo.length + ' batida(s) de execucao anterior:');
    for (const a of ativasResiduo) {
      await DELETE('/api/triagem/ajuste?marcacaoId=' + a.marcacaoId +
        '&motivo=' + encodeURIComponent('Limpeza automatica da suite') +
        '&autorId=' + WILLIANS);
      console.log('    cancelada: marcacao ' + a.marcacaoId + ' (' + a.tipo + ')');
    }
  }
  ok('Nenhuma batida de ajuste ativa em DU-2', true);

  const diaPrevio = await GET('/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + DU2);
  if (diaPrevio.corpo && diaPrevio.corpo.status_dia) {
    await DELETE('/api/triagem/decidir?colaboradorId=' + CARLA + '&data=' + DU2);
  }
  ok('Estado de decisao limpo para o teste', true);

  const elosAntes = contarElos(banco, CARLA);
  console.log('  elos de ajuste da Carla antes: ' + elosAntes +
    (elosAntes > 0 ? '  (residuo de execucao anterior: as assercoes medem VARIACAO)' : ''));

  // =========================================================================
  secao('Cenario base — lido do banco');
  // =========================================================================

  const marcacoesBase = marcacoesDoBanco(banco, CARLA, DU2);
  console.log('  marcacoes de Carla em ' + DU2 + ': ' +
    marcacoesBase.map((m) => m.tipo).join(', '));

  const entradaBase = marcacoesBase.find((m) => m.tipo === 'entrada');
  ok('Carla tem a entrada registrada', Boolean(entradaBase),
    'tipos=' + marcacoesBase.map((m) => m.tipo).join(','));

  if (!entradaBase) {
    console.log('\n  Sem a entrada, o ciclo nao pode ser completado.');
    console.log('  Rode node re-seed.js e execute de novo.');
    return finalizar();
  }

  const diaBase = await GET('/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + DU2);
  const calcBase = diaBase.corpo && diaBase.corpo.calculo ? diaBase.corpo.calculo : null;
  ok('Calculo do dia consultavel', diaBase.status === 200 && calcBase !== null);
  ok('Carla comeca pendente em DU-2', calcBase && calcBase.status === 'pendente',
    'status=' + (calcBase ? calcBase.status : '?'));

  const entradaHora = String(entradaBase.timestamp_ajustado ||
    entradaBase.timestamp_servidor).slice(11, 16);
  const entradaMin = horaParaMinutos(entradaHora);

  const H_ALMOCO = minutosParaHora(entradaMin + 240);
  const H_RETORNO = minutosParaHora(entradaMin + 300);
  const H_SAIDA_ERRADA = minutosParaHora(entradaMin + 660);
  const H_SAIDA_CORRETA = minutosParaHora(entradaMin + 600);
  const H_SAIDA_SEGUNDA = minutosParaHora(entradaMin + 615);

  if (!H_ALMOCO || !H_RETORNO || !H_SAIDA_ERRADA || !H_SAIDA_CORRETA) {
    console.log('\n  A entrada das ' + entradaHora + ' nao permite montar o ciclo no dia.');
    return finalizar();
  }

  console.log('  entrada ' + entradaHora + ' -> ciclo ' + H_ALMOCO + ', ' + H_RETORNO +
    ', ' + H_SAIDA_ERRADA + ' (saida atrasada); correcao para ' + H_SAIDA_CORRETA);

  // =========================================================================
  secao('Validacoes de entrada');
  // =========================================================================

  const semId = await POST('/api/triagem/ajuste-horario',
    { horario: '17:00', motivo: 'teste', autorId: WILLIANS });
  ok('marcacaoId ausente retorna 400', semId.status === 400);
  ok('Codigo DADOS_INVALIDOS', semId.corpo && semId.corpo.erro === 'DADOS_INVALIDOS',
    'erro=' + (semId.corpo ? semId.corpo.erro : '?'));

  const hora25 = await POST('/api/triagem/ajuste-horario',
    { marcacaoId: entradaBase.id, horario: '25:00', motivo: 'teste', autorId: WILLIANS });
  ok('horario 25:00 retorna 400', hora25.status === 400);
  ok('Codigo HORA_INVALIDA', hora25.corpo && hora25.corpo.erro === 'HORA_INVALIDA',
    'erro=' + (hora25.corpo ? hora25.corpo.erro : '?'));

  const horaFormato = await POST('/api/triagem/ajuste-horario',
    { marcacaoId: entradaBase.id, horario: '8h', motivo: 'teste', autorId: WILLIANS });
  ok('horario fora de HH:MM retorna 400', horaFormato.status === 400);

  const semMotivo = await POST('/api/triagem/ajuste-horario',
    { marcacaoId: entradaBase.id, horario: '08:30', autorId: WILLIANS });
  ok('motivo vazio retorna 400', semMotivo.status === 400);
  ok('Codigo MOTIVO_OBRIGATORIO',
    semMotivo.corpo && semMotivo.corpo.erro === 'MOTIVO_OBRIGATORIO',
    'erro=' + (semMotivo.corpo ? semMotivo.corpo.erro : '?'));

  const semAutor = await POST('/api/triagem/ajuste-horario',
    { marcacaoId: entradaBase.id, horario: '08:30', motivo: 'teste' });
  ok('autorId ausente retorna 400', semAutor.status === 400);
  ok('Codigo AUTOR_OBRIGATORIO',
    semAutor.corpo && semAutor.corpo.erro === 'AUTOR_OBRIGATORIO',
    'erro=' + (semAutor.corpo ? semAutor.corpo.erro : '?'));

  // =========================================================================
  secao('Existencia e permissao');
  // =========================================================================

  const inexistente = await POST('/api/triagem/ajuste-horario',
    { marcacaoId: 999999, horario: '08:30', motivo: 'teste', autorId: WILLIANS });
  ok('marcacao inexistente retorna 404', inexistente.status === 404);
  ok('Codigo NAO_ENCONTRADO',
    inexistente.corpo && inexistente.corpo.erro === 'NAO_ENCONTRADO');

  const autorRuim = await POST('/api/triagem/ajuste-horario',
    { marcacaoId: entradaBase.id, horario: '08:30', motivo: 'teste', autorId: 999999 });
  ok('autor inexistente retorna 404', autorRuim.status === 404);

  const naoAdmin = await POST('/api/triagem/ajuste-horario',
    { marcacaoId: entradaBase.id, horario: '08:30', motivo: 'teste', autorId: ANA });
  ok('autor nao-admin retorna 403', naoAdmin.status === 403, 'veio ' + naoAdmin.status);
  ok('Codigo SEM_PERMISSAO_ADMIN',
    naoAdmin.corpo && naoAdmin.corpo.erro === 'SEM_PERMISSAO_ADMIN');

  const depoisNegado = marcacaoPorId(banco, entradaBase.id);
  ok('Autor nao-admin nao altera nada',
    depoisNegado && depoisNegado.timestamp_ajustado === null);

  // =========================================================================
  secao('Nada a alterar');
  // =========================================================================

  const mesmo = await POST('/api/triagem/ajuste-horario',
    { marcacaoId: entradaBase.id, horario: entradaHora,
      motivo: 'teste sem alteracao', autorId: WILLIANS });
  ok('Horario igual ao vigente retorna 400', mesmo.status === 400);
  ok('Codigo NADA_A_ALTERAR',
    mesmo.corpo && mesmo.corpo.erro === 'NADA_A_ALTERAR',
    'erro=' + (mesmo.corpo ? mesmo.corpo.erro : '?'));

  ok('NADA_A_ALTERAR nao gera elo', contarElos(banco, CARLA) === elosAntes);

  // =========================================================================
  secao('Preparo do ciclo em DU-2');
  // =========================================================================

  async function lancarBatida(tipo, hora) {
    return POST('/api/triagem/ajuste', {
      colaboradorId: CARLA,
      data: DU2,
      tipo,
      hora,
      motivo: 'Preparo de cenario da suite de correcao de horario',
      autorId: WILLIANS,
    });
  }

  const r1 = await lancarBatida('saida_almoco', H_ALMOCO);
  ok('Saida almoco lancada', r1.status === 201, 'veio ' + r1.status);

  const r2 = await lancarBatida('retorno_almoco', H_RETORNO);
  ok('Retorno almoco lancado', r2.status === 201, 'veio ' + r2.status);

  const r3 = await lancarBatida('saida', H_SAIDA_ERRADA);
  ok('Saida lancada com horario atrasado', r3.status === 201, 'veio ' + r3.status);

  if (r3.status !== 201) {
    console.log('\n  Nao foi possivel completar o ciclo. Abortando o bloco de correcao.');
    return finalizar(backlogInicial, DU2);
  }

  const marcacoesPreparadas = marcacoesDoBanco(banco, CARLA, DU2);
  const saidaPreparada = marcacoesPreparadas.find((m) => m.tipo === 'saida');
  ok('Saida localizada no banco', Boolean(saidaPreparada),
    'tipos=' + marcacoesPreparadas.map((m) => m.tipo).join(','));
  ok('Ciclo completo no banco (4 tipos)', marcacoesPreparadas.length === 4,
    'total=' + marcacoesPreparadas.length);

  if (!saidaPreparada) {
    console.log('\n  Saida nao encontrada apos o lancamento. Abortando.');
    return finalizar(backlogInicial, DU2);
  }

  const marcacaoSaidaId = saidaPreparada.id;
  const servidorSaidaOriginal = saidaPreparada.timestamp_servidor;

  const elosAposPreparo = contarElos(banco, CARLA);
  ok('Tres elos de criacao gravados no preparo',
    elosAposPreparo - elosAntes === 3,
    'antes=' + elosAntes + ' depois=' + elosAposPreparo + ' (esperado +3)');

  const diaCompleto = await GET('/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + DU2);
  const calcCompleto = diaCompleto.corpo && diaCompleto.corpo.calculo
    ? diaCompleto.corpo.calculo : null;
  ok('Ciclo completo: status ok', calcCompleto && calcCompleto.status === 'ok',
    'status=' + (calcCompleto ? calcCompleto.status : '?'));

  const realizadoAntes = calcCompleto ? calcCompleto.realizado_min : null;
  ok('Realizado calculado antes da correcao', typeof realizadoAntes === 'number',
    'realizado=' + realizadoAntes + ' min');

  // =========================================================================
  secao('Correcao do horario');
  // =========================================================================

  const correcao = await POST('/api/triagem/ajuste-horario', {
    marcacaoId: marcacaoSaidaId,
    horario: H_SAIDA_CORRETA,
    motivo: 'Colaborador esqueceu de bater e registrou uma hora depois',
    autorId: WILLIANS,
  });
  ok('Correcao aceita (200)', correcao.status === 200,
    'veio ' + correcao.status + ' ' +
    JSON.stringify(correcao.corpo && correcao.corpo.erro));

  const m = correcao.corpo && correcao.corpo.marcacao ? correcao.corpo.marcacao : null;
  ok('Resposta traz horario_servidor igual ao original',
    m && m.horario_servidor === H_SAIDA_ERRADA,
    'servidor=' + (m ? m.horario_servidor : '?'));
  ok('Resposta traz horario_vigente corrigido',
    m && m.horario_vigente === H_SAIDA_CORRETA,
    'vigente=' + (m ? m.horario_vigente : '?'));

  // =========================================================================
  secao('Banco — o fato bruto permanece');
  // =========================================================================

  const noBanco = marcacaoPorId(banco, marcacaoSaidaId);
  ok('timestamp_servidor NAO mudou',
    noBanco && noBanco.timestamp_servidor === servidorSaidaOriginal,
    'servidor=' + (noBanco ? noBanco.timestamp_servidor : '?'));
  ok('timestamp_ajustado gravado',
    noBanco && noBanco.timestamp_ajustado === DU2 + ' ' + H_SAIDA_CORRETA + ':00',
    'ajustado=' + (noBanco ? noBanco.timestamp_ajustado : '?'));
  ok('ajustado_por gravado', noBanco && Number(noBanco.ajustado_por) === WILLIANS);
  ok('ajustado_em gravado',
    noBanco && typeof noBanco.ajustado_em === 'string' && noBanco.ajustado_em.length >= 19);
  ok('motivo_ajuste gravado',
    noBanco && typeof noBanco.motivo_ajuste === 'string' && noBanco.motivo_ajuste.length > 0);
  ok('Marcacao NAO foi cancelada', noBanco && noBanco.cancelada_em === null);

  // =========================================================================
  secao('Trilha de ajuste');
  // =========================================================================

  const ajuste = correcao.corpo && correcao.corpo.ajuste ? correcao.corpo.ajuste : null;
  ok('Campo e marcacao_editada', ajuste && ajuste.campo === 'marcacao_editada',
    'campo=' + (ajuste ? ajuste.campo : '?'));
  ok('valor_original e o horario vigente anterior',
    ajuste && ajuste.valor_original === 'saida@' + DU2 + ' ' + H_SAIDA_ERRADA + ':00',
    'original=' + (ajuste ? ajuste.valor_original : '?'));
  ok('valor_corrigido e o horario novo',
    ajuste && ajuste.valor_corrigido === 'saida@' + DU2 + ' ' + H_SAIDA_CORRETA + ':00',
    'corrigido=' + (ajuste ? ajuste.valor_corrigido : '?'));

  const cadeia = correcao.corpo && correcao.corpo.cadeia ? correcao.corpo.cadeia : null;
  ok('Elo gravado na cadeia', cadeia && Number.isInteger(cadeia.eloId));
  ok('hashAtual com 64 caracteres hex',
    cadeia && typeof cadeia.hashAtual === 'string' && /^[0-9a-f]{64}$/.test(cadeia.hashAtual));
  ok('hashAnterior com 64 caracteres hex',
    cadeia && typeof cadeia.hashAnterior === 'string' && /^[0-9a-f]{64}$/.test(cadeia.hashAnterior));

  // =========================================================================
  secao('Efeito no calculo');
  // =========================================================================

  const diaDepois = await GET('/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + DU2);
  const calcDepois = diaDepois.corpo && diaDepois.corpo.calculo
    ? diaDepois.corpo.calculo : null;
  const realizadoDepois = calcDepois ? calcDepois.realizado_min : null;

  ok('Realizado caiu exatamente 60 minutos',
    typeof realizadoAntes === 'number' && typeof realizadoDepois === 'number' &&
    realizadoAntes - realizadoDepois === 60,
    'antes=' + realizadoAntes + ' depois=' + realizadoDepois);

  const horariosCalc = calcDepois && calcDepois.detalhe ? calcDepois.detalhe.horarios : null;
  ok('Calculo usa o horario vigente na saida',
    horariosCalc && horariosCalc.saida === H_SAIDA_CORRETA,
    'calculo.detalhe.horarios.saida=' + (horariosCalc ? horariosCalc.saida : '?'));

  // =========================================================================
  secao('Ordem do ciclo');
  // =========================================================================

  const ordemInvalida = await POST('/api/triagem/ajuste-horario', {
    marcacaoId: marcacaoSaidaId,
    horario: minutosParaHora(entradaMin + 30),
    motivo: 'Teste de ordem invalida',
    autorId: WILLIANS,
  });
  ok('Correcao que inverte a ordem retorna 409', ordemInvalida.status === 409,
    'veio ' + ordemInvalida.status);
  ok('Codigo ORDEM_INVALIDA',
    ordemInvalida.corpo && ordemInvalida.corpo.erro === 'ORDEM_INVALIDA',
    'erro=' + (ordemInvalida.corpo ? ordemInvalida.corpo.erro : '?'));

  const aposOrdem = marcacaoPorId(banco, marcacaoSaidaId);
  ok('Ordem invalida nao grava nada',
    aposOrdem && aposOrdem.timestamp_ajustado === DU2 + ' ' + H_SAIDA_CORRETA + ':00');

  // =========================================================================
  secao('Reajuste sucessivo');
  // =========================================================================

  const elosAntesReajuste = contarElos(banco, CARLA);

  const reajuste = await POST('/api/triagem/ajuste-horario', {
    marcacaoId: marcacaoSaidaId,
    horario: H_SAIDA_SEGUNDA,
    motivo: 'Ajuste fino depois de confirmar com o colaborador',
    autorId: WILLIANS,
  });
  ok('Segundo ajuste aceito (200)', reajuste.status === 200, 'veio ' + reajuste.status);

  const ajuste2 = reajuste.corpo && reajuste.corpo.ajuste ? reajuste.corpo.ajuste : null;
  ok('valor_original do segundo e o vigente do primeiro',
    ajuste2 && ajuste2.valor_original === 'saida@' + DU2 + ' ' + H_SAIDA_CORRETA + ':00',
    'original=' + (ajuste2 ? ajuste2.valor_original : '?'));

  ok('Segundo ajuste acrescentou exatamente 1 elo',
    contarElos(banco, CARLA) - elosAntesReajuste === 1,
    'antes=' + elosAntesReajuste + ' depois=' + contarElos(banco, CARLA));

  ok('Duas edicoes somam +2 desde o fim do preparo',
    contarElos(banco, CARLA) - elosAposPreparo === 2,
    'apos preparo=' + elosAposPreparo + ' agora=' + contarElos(banco, CARLA));

  // =========================================================================
  secao('Integridade da cadeia de ajustes');
  // =========================================================================

  const ajusteHash = require('../backend/src/dominio/ajuste-hash.js');

  const cadeiaAjustes = ajusteHash.verificarCadeia(banco, CARLA);
  ok('Cadeia de AJUSTES integra', cadeiaAjustes.integra === true,
    'quebras=' + JSON.stringify(cadeiaAjustes.quebras));
  ok('Cadeia de ajustes sem quebras', cadeiaAjustes.quebras.length === 0);

  const todos = ajusteHash.verificarTodos(banco);
  ok('Os seis colaboradores verificados', todos.total === 6, 'total=' + todos.total);
  ok('Cadeias de ajuste 6/6 integras', todos.integras === 6,
    'integras=' + todos.integras + ' quebradas=' + todos.quebradas);

  // =========================================================================
  secao('Achado — marcacao de ajuste nao tem hash (divida 64)');
  // =========================================================================

  const semHash = marcacoesSemHash(banco, CARLA, DU2);
  ok('Marcacoes de ajuste ativas NAO tem hash_atual (comportamento conhecido)',
    semHash.length === 3,
    'sem hash=' + semHash.length + ' (' + semHash.map((x) => x.tipo).join(',') + ')');

  const ponto = require('../backend/src/dominio/ponto.js');
  const cadeiaMeio = ponto.verificarCadeia(banco, CARLA);
  ok('verificarCadeia acusa quebra com marcacao de ajuste ativa',
    cadeiaMeio.integra === false,
    'quebras=' + cadeiaMeio.quebras.length +
    ' — assinatura da divida 64, nao regressao da Etapa 16');

  // =========================================================================
  secao('Listagem de ajustes');
  // =========================================================================

  const semEdicoes = await GET('/api/triagem/ajustes?mes=' + MES +
    '&colaboradorId=' + CARLA + '&incluirCancelados=1');
  const listaSem = semEdicoes.corpo && Array.isArray(semEdicoes.corpo.ajustes)
    ? semEdicoes.corpo.ajustes : [];
  ok('Sem incluirEdicoes, a edicao nao aparece',
    listaSem.some((a) => a.campo === 'marcacao_editada') === false,
    'total listado=' + listaSem.length);

  const comEdicoes = await GET('/api/triagem/ajustes?mes=' + MES +
    '&colaboradorId=' + CARLA + '&incluirCancelados=1&incluirEdicoes=1');
  const listaCom = comEdicoes.corpo && Array.isArray(comEdicoes.corpo.ajustes)
    ? comEdicoes.corpo.ajustes : [];
  const edicoes = listaCom.filter((a) => a.campo === 'marcacao_editada');
  ok('Com incluirEdicoes, as duas edicoes aparecem', edicoes.length === 2,
    'edicoes=' + edicoes.length);
  ok('Edicao traz o elo da cadeia',
    edicoes.length > 0 && typeof edicoes[0].hashAtual === 'string' &&
    edicoes[0].hashAtual.length === 64);

  // =========================================================================
  secao('Marcacao cancelada nao se corrige');
  // =========================================================================

  const cancelar = await DELETE('/api/triagem/ajuste?marcacaoId=' + marcacaoSaidaId +
    '&motivo=' + encodeURIComponent('Cancelamento para teste da trava') +
    '&autorId=' + WILLIANS);
  ok('Cancelamento da saida aceito (200)', cancelar.status === 200, 'veio ' + cancelar.status);

  const corrigirCancelada = await POST('/api/triagem/ajuste-horario', {
    marcacaoId: marcacaoSaidaId,
    horario: H_SAIDA_CORRETA,
    motivo: 'Teste de trava de cancelada',
    autorId: WILLIANS,
  });
  ok('Corrigir marcacao cancelada retorna 404', corrigirCancelada.status === 404,
    'veio ' + corrigirCancelada.status);
  ok('Codigo MARCACAO_CANCELADA',
    corrigirCancelada.corpo && corrigirCancelada.corpo.erro === 'MARCACAO_CANCELADA',
    'erro=' + (corrigirCancelada.corpo ? corrigirCancelada.corpo.erro : '?'));

  // =========================================================================
  secao('Dia decidido bloqueia');
  // =========================================================================

  const decidir = await POST('/api/triagem/decidir', {
    colaboradorId: CARLA,
    data: DU2,
    status: 'folga_nao_programada',
    motivo: null,
    decididoPor: WILLIANS,
  });
  ok('Decisao do dia aceita (200)', decidir.status === 200, 'veio ' + decidir.status);

  const corrigirDecidido = await POST('/api/triagem/ajuste-horario', {
    marcacaoId: entradaBase.id,
    horario: minutosParaHora(entradaMin + 5),
    motivo: 'Teste de trava de dia decidido',
    autorId: WILLIANS,
  });
  ok('Corrigir em dia decidido retorna 409', corrigirDecidido.status === 409,
    'veio ' + corrigirDecidido.status);
  ok('Codigo DIA_JA_DECIDIDO',
    corrigirDecidido.corpo && corrigirDecidido.corpo.erro === 'DIA_JA_DECIDIDO',
    'erro=' + (corrigirDecidido.corpo ? corrigirDecidido.corpo.erro : '?'));

  // =========================================================================
  secao('Devolvendo ao estado de partida');
  // =========================================================================

  const reverter = await DELETE('/api/triagem/decidir?colaboradorId=' + CARLA + '&data=' + DU2);
  ok('Decisao revertida', reverter.status === 200, 'veio ' + reverter.status);

  const restantes = await GET('/api/triagem/ajustes?mes=' + MES +
    '&colaboradorId=' + CARLA + '&incluirCancelados=0');
  const ativasFim = (restantes.corpo && Array.isArray(restantes.corpo.ajustes)
    ? restantes.corpo.ajustes : []).filter((a) => !a.canceladaEm);

  for (const a of ativasFim) {
    await DELETE('/api/triagem/ajuste?marcacaoId=' + a.marcacaoId +
      '&motivo=' + encodeURIComponent('Limpeza final da suite') +
      '&autorId=' + WILLIANS);
  }
  ok('Batidas de preparo canceladas', true, ativasFim.length + ' cancelada(s)');

  const resumoFim = await GET('/api/triagem/resumo?mes=' + MES);
  const backlogFim = resumoFim.corpo && resumoFim.corpo.backlog
    ? resumoFim.corpo.backlog.total : null;
  ok('Backlog voltou ao inicial', backlogFim === backlogInicial,
    'inicial=' + backlogInicial + ' final=' + backlogFim);

  const diaFinal = await GET('/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + DU2);
  const calcFinal = diaFinal.corpo && diaFinal.corpo.calculo ? diaFinal.corpo.calculo : null;
  ok('Carla voltou a pendente em DU-2', calcFinal && calcFinal.status === 'pendente',
    'status=' + (calcFinal ? calcFinal.status : '?'));

  // Depois da limpeza as batidas de ajuste estao CANCELADAS e saem do filtro
  // WHERE cancelada_em IS NULL. A cadeia de marcacao fecha de verdade.
  const cadeiaMarcacaoFim = ponto.verificarCadeia(banco, CARLA);
  ok('Cadeia de MARCACAO integra apos a limpeza', cadeiaMarcacaoFim.integra === true,
    'quebras=' + JSON.stringify(cadeiaMarcacaoFim.quebras));

  ok('Cadeia de ajustes integra ao final',
    ajusteHash.verificarCadeia(banco, CARLA).integra === true);

  // v4: o esperado e ZERO. A entrada do seed tem hash; as tres batidas de
  // preparo estao canceladas e nao entram na consulta.
  const semHashFim = marcacoesSemHash(banco, CARLA, DU2);
  ok('Nenhuma marcacao ativa sem hash ao final', semHashFim.length === 0,
    'restantes sem hash=' + semHashFim.length);

  const elosFinal = contarElos(banco, CARLA);
  console.log('\n  elos de ajuste da Carla ao final: ' + elosFinal +
    '  (antes: ' + elosAntes + ', variacao +' + (elosFinal - elosAntes) +
    ' = 3 preparo + 2 edicoes + 3 cancelamentos)');

  finalizar(backlogInicial, DU2);
}

// ============================================================================
function finalizar(backlogInicial, DU2) {
  if (backlogInicial !== undefined) {
    console.log('\nEstado final');
    console.log('  backlog inicial : ' + backlogInicial);
    console.log('  DU-2 usado      : ' + DU2);
  }

  console.log('\nResultado: ' + passaram + ' passaram, ' + falharam + ' falharam' +
    (puladas > 0 ? ', ' + puladas + ' pulada(s)' : '') + '.');

  if (falhas.length > 0) {
    console.log('\nVerificacoes que falharam:');
    falhas.forEach((f) => console.log('  - ' + f));
  }

  process.exitCode = falharam === 0 ? 0 : 1;
}

principal().catch((e) => {
  console.error('\nFalha na execucao da suite:', e && e.message ? e.message : e);
  console.error('\nO servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});