// ============================================================================
// Rotas de triagem de pendencias
//
// GET    /api/triagem/pendencias?mes=YYYY-MM[&colaboradorId=][&incluirHoje=1]
// GET    /api/triagem/decididos?mes=YYYY-MM[&colaboradorId=]
// GET    /api/triagem/ajustes?mes=YYYY-MM[&colaboradorId=][&incluirCancelados=1][&incluirEdicoes=1]
// GET    /api/triagem/resumo?mes=YYYY-MM
// POST   /api/triagem/decidir      { colaboradorId, data, status, motivo }
// POST   /api/triagem/ajuste       { colaboradorId, data, tipo, hora, motivo, autorId }
// POST   /api/triagem/ajuste-horario { marcacaoId, horario, motivo, autorId }
// POST   /api/triagem/feriado      { data, descricao }
// DELETE /api/triagem/decidir?colaboradorId=&data=
// DELETE /api/triagem/ajuste?marcacaoId=&motivo=&autorId=
// DELETE /api/triagem/feriado?data=YYYY-MM-DD
//
// ---------------------------------------------------------------------------
// v12 (01/12/2026) — FILTRO DO BLOCO DE AJUSTES PELA DATA DA MARCACAO
//
// O DEFEITO
//
// `ajustesDoPeriodo` filtrava por `substr(a.criado_em, 1, 10)` — a data em que
// o ajuste foi REGISTRADO no sistema. Um ajuste feito em 01/12 sobre a batida
// de 27/11 nao aparecia na listagem de novembro.
//
// CONSEQUENCIA OBSERVADA, E POR QUE NAO E SO UM PROBLEMA DE TESTE
//
// A tela de triagem de novembro mostra a marcacao com o horario VIGENTE
// corrigido (a tela le a marcacao, nao o ajuste), e o bloco "Ajustes do
// periodo" vinha vazio. O administrador via o horario alterado sem ver quem
// alterou, quando e por que. E o espelho impresso de novembro IMPRIMIA o
// asterisco com o motivo, porque o gerador do PDF le a trilha de ajuste por
// outra via. Duas fontes, dois conteudos: exatamente o desencontro que o item
// 20.7 do roadmap chama de "manual descreve o que deveria acontecer".
//
// A suite testar-ajuste-horario pegou isso: "Com incluirEdicoes, as duas
// edicoes aparecem :: edicoes=0", com as duas edicoes existindo no banco.
//
// A CORRECAO
//
// O filtro passa a ser COALESCE(m.timestamp_servidor, a.criado_em):
//   - a data da MARCACAO afetada, quando existe;
//   - a data de criacao do ajuste, quando a marcacao nao existe (LEFT JOIN).
//
// O QUE SE PERDE, E O TRADE-OFF DECLARADO: um ajuste feito em dezembro sobre
// marcacao de novembro nao aparece na listagem de DEZEMBRO. Para auditoria por
// data de registro, a coluna `criadoEm` continua na resposta e o consumidor
// filtra por ela. A escolha foi a data da marcacao porque e a que a tela de
// triagem precisa: quem abre novembro quer ver o que aconteceu em novembro.
//
// NADA MAIS MUDOU. A assinatura, o filtro por colaborador, o filtro por
// incluirCancelados e incluirEdicoes, a ordenacao e o LEFT JOIN de
// ajuste_hash continuam identicos.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v11 (18/11/2026, Etapa 16) — CORRECAO DE HORARIO DA BATIDA
//
// PROBLEMA (divida 60): o operador esquece de bater o ponto e bate bem
// depois. A marcacao fica com o instante em que ele encostou no sistema, e o
// motor apura saldo que nao existiu. Antes desta versao, o administrador so
// podia CANCELAR a batida e LANCAR outra — o que muda o marcacao_id, cria
// dois fatos e trata "bateu na hora errada" como "nao bateu".
//
// ROTA NOVA: POST /api/triagem/ajuste-horario
//
//   Corrige o horario VIGENTE de uma marcacao EXISTENTE, sem tocar no
//   horario original.
//
// POR QUE O HORARIO ORIGINAL NAO E SOBRESCRITO: o hash_atual da marcacao e
// calculado sobre timestamp_servidor (dominio/ponto.js,
// calcularHashEncadeado). Alterar a coluna invalidaria o hash gravado e
// quebraria a cadeia do colaborador inteiro — exatamente o erro que a
// Etapa 12.1 rejeitou na opcao A.
//
// O SISTEMA PASSA A AFIRMAR AS DUAS COISAS:
//   "a batida ocorreu as 18:05"  -> timestamp_servidor, fato bruto
//   "o horario vigente e 17:00"  -> timestamp_ajustado, correcao
//
// A TRILHA DE AJUSTE GANHA UM TERCEIRO CAMPO: 'marcacao_editada'
//
//   Criacao, cancelamento e edicao de horario sao TRES fatos distintos. A
//   ATENCAO: a coluna ajuste.campo NAO tem CHECK no schema (verificado no
//   schema real em 18/11/2026) — ela aceita texto livre. A validacao dos
//   tres valores vive AQUI, nao no banco. Por isso nenhuma rota pode montar
//   o valor de 'campo' a partir de entrada do usuario: ele e sempre literal.
//
// O ELO NA CADEIA E GRAVADO NA MESMA TRANSACAO: mesma regra da Etapa 12.1.
// Sem elo, a edicao de horario seria o unico caminho de alteracao de marcacao
// fora da trilha auditavel.
//
// REAJUSTE E PERMITIDO, com valor_original igual ao VIGENTE no momento. Cada
// correcao e um fato; a trilha conta a historia completa em vez de guardar
// so o ultimo estado.
//
// MUDANCA DE DIA NAO E PERMITIDA. Mover a marcacao para outro dia muda o dia
// de competencia e afeta fechamento ja feito, espelho ja emitido e ciencia
// ja registrada. Isso e cancelar e relancar, e e outra operacao. A trava
// existe em tres camadas: o CHECK do schema exige mesmo dia, esta rota
// recusa antes de gravar, e o corpo nao tem campo de data.
//
// CODIGO DE ERRO: 'HORA_INVALIDA', nao 'HORARIO_INVALIDO'. O roadmap v15
// especificava 'HORARIO_INVALIDO', mas a rota de ajuste que ja existe usa
// 'HORA_INVALIDA'. Dois codigos para a mesma classe de erro no mesmo
// roteador e defeito; o codigo existente vence e o roadmap se corrige.
//
// AUTORIZACAO: esta rota exige papel='admin', ao contrario das rotas mais
// antigas de triagem, que aceitam qualquer colaborador ativo como autor.
// A inconsistencia esta registrada: /decidir, /ajuste e /feriado deveriam
// ter a mesma checagem, e nao tem. Corrigir as tres no meio desta etapa
// quebraria a testar-triagem sem necessidade.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v10 (12/11/2026) — CADEIA DE HASH DO AJUSTE (Etapa 12.1, dívida 37)
//
// PROBLEMA: desde a Etapa 11, o POST /ajuste grava a batida em 'marcacao'
// sem preencher hash_atual, hash_anterior nem delta_segundos. A linha entra
// na tabela em qualquer ponto do encadeamento e nao se conecta a nada. A
// batida e calculada normalmente — o motor le 'marcacao' — mas NAO e
// verificavel pela cadeia de hash, que e o mecanismo de integridade do
// sistema.
//
// SOLUCAO: cadeia separada, com hash proprio (opcao C aprovada em 11/11 e
// refinada em 12/11). Cada registro em 'ajuste' ganha um elo em
// 'ajuste_hash'. A cadeia original de marcacoes permanece intocada.
//
// ONDE O ELO E GRAVADO: DENTRO DA MESMA TRANSACAO das rotas de escrita.
//
//   POST /ajuste:   INSERT marcacao -> INSERT ajuste -> gravarElo -> auditoria
//   DELETE /ajuste: UPDATE marcacao -> INSERT ajuste -> gravarElo -> auditoria
//
// POR QUE NA MESMA TRANSACAO: se gravarElo falhar (constraint, registro
// ausente), a marcacao e o ajuste NAO podem sobreviver. Gravar o elo fora
// da transacao produziria ajuste sem elo em caso de falha parcial — que e
// exatamente a divida 37 reaparecendo por outro caminho.
//
// POR QUE O ELO DEPOIS DO INSERT EM 'ajuste': o hash cobre o ajuste_id, que
// so existe depois do INSERT. E cobre o criado_em GRAVADO, que vem do
// default do schema — nao do relogio da aplicacao. Ler o registro do banco
// antes de calcular garante que o hash cobre o que ficou gravado.
//
// O QUE NAO MUDOU: o motor de calculo continua lendo 'marcacao'. As rotas
// de leitura continuam identicas. O bloqueio de periodo fechado da v9
// continua identico. Apenas as duas rotas de escrita de ajuste ganharam o
// quarto passo da transacao.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v9 (12/11/2026) — BLOQUEIO POR PERIODO FECHADO (Etapa 12)
//
// exigirPeriodoAberto(banco, data), aplicada em DOIS pontos por rota:
// middleware de rota (req,res,next) e dentro do handler (defesa em
// profundidade). Middleware por prefixo nao era possivel: o roteador nao
// tem use(). Seis rotas protegidas.
//
// ORDEM: PERIODO_FECHADO antes de DIA_JA_DECIDIDO. A trava mais ampla
// responde primeiro.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v8 (11/11/2026) — CANCELAMENTO DE AJUSTE (divida 39)
//
// POR QUE CANCELAR, E NAO APAGAR:
//   - O schema preve (cancelada_em, motivo_cancelamento, cancelada_por).
//   - A CADEIA DE HASH QUEBRA com DELETE.
//   - AUDITORIA: linha apagada nao conta historia.
//
// TRAVA: SO CANCELA BATIDA DE AJUSTE (dispositivo = 'ajuste_administrativo').
//
// ---------------------------------------------------------------------------
// ACRESCIMO v7 (11/11/2026) — POST /api/triagem/ajuste (Etapa 11)
// ACRESCIMO v6 (11/11/2026) — GET /api/triagem/decididos
// CORRECAO v5 (11/11/2026) — incluirHoje NAO ULTRAPASSA HOJE (divida 32)
// CORRECAO v4 (11/11/2026) — CONSUMO DUPLO DO STREAM
// ---------------------------------------------------------------------------
// REGRA DO DIA CORRENTE (decidida em 05/11/2026):
//   O contador de pendencias considera apenas dias ENCERRADOS (data < hoje).
//
// HISTORICO:
//   v2  RE_MES aceitava mes 13..99.
//   v3  Validacoes e status conferidos contra o CHECK real.
//   v4  lerCorpo removida; req.body usado.
//   v5  incluirHoje nao ultrapassa hoje (divida 32).
//   v6  GET /decididos adicionado.
//   v7  POST /ajuste: batida faltante com autor, motivo e auditoria.
//   v8  GET /ajustes e DELETE /ajuste: cancelamento (divida 39).
//   v9  Bloqueio PERIODO_FECHADO nas 6 rotas de escrita (Etapa 12).
//   v10 Cadeia de hash do ajuste em POST e DELETE /ajuste (Etapa 12.1).
//   v11 POST /ajuste-horario: correcao de horario da batida (Etapa 16).
//   v12 /ajustes filtra pela data da MARCACAO, nao pela data do ajuste.
// ============================================================================
const triagem = require('../dominio/triagem.js');
const calculo = require('../dominio/calculo.js');
const escala = require('../dominio/escala.js');
const ponto = require('../dominio/ponto.js');
const ajusteHash = require('../dominio/ajuste-hash.js');
const periodo = require('../util/periodo.js');
const auditoria = require('../util/auditoria.js');
const { obterBanco, emTransacao } = require('../config/banco.js');

const { exigirSessaoAdmin } = require('../middleware/autenticacao.js');
// Valores reais do CHECK de status_dia
const STATUS_BANCO = [
  'ok',
  'pendente',
  'feriado',
  'folga_nao_programada',
  'falta_justificada',
  'falta_injustificada',
  'ajustado',
];

// Valores reais do CHECK de marcacao.tipo
const TIPOS_MARCACAO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

const STATUS_EXIGEM_MOTIVO = ['falta_justificada', 'ajustado'];

const MAXIMO_DIAS = 366;

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// Mes estrito: 01 a 12. Reexportado do util/periodo.js para nao duplicar.
const RE_MES = periodo.RE_MES;

/**
 * Marcador de origem das batidas criadas por ajuste.
 */
const DISPOSITIVO_AJUSTE = 'ajuste_administrativo';

/**
 * Valores do campo ajuste.campo (Etapa 16).
 *
 * A coluna NAO tem CHECK no schema — verificado em 18/11/2026. Estes literais
 * sao a unica fonte de verdade, e por isso nunca sao montados a partir de
 * entrada do usuario.
 */
const CAMPOS_AJUSTE = {
  CRIADA: 'marcacao_criada',
  CANCELADA: 'marcacao_cancelada',
  EDITADA: 'marcacao_editada',
};

/**
 * Ordem do ciclo, usada na validacao de sequencia (Etapa 16).
 */
const ORDEM_CICLO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

/**
 * Expressao SQL do horario vigente (Etapa 16). Mesma constante usada por
 * rotas-calculo.js e espelho.js, reexportada por conveniencia.
 */
const SQL_HORARIO_VIGENTE = 'COALESCE(timestamp_ajustado, timestamp_servidor)';

function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(corpo));
}

function erro(res, status, codigo, mensagem, extra = {}) {
  responder(res, status, { ok: false, erro: codigo, mensagem, ...extra });
}

function ehDataValida(texto) {
  return periodo.dataValida(texto);
}

function intervaloDoMes(mes) {
  return periodo.intervaloDoMes(mes);
}

function ontem() {
  return periodo.ontem();
}

function hoje() {
  return periodo.hoje();
}

/**
 * O menor entre 'ate' pedido e ontem.
 */
function limitarAoDiaEncerrado(ate) {
  const limite = ontem();
  return ate > limite ? limite : ate;
}

/**
 * O menor entre 'ate' pedido e hoje.
 */
function limitarAoDiaAtual(ate) {
  const limite = hoje();
  return ate > limite ? limite : ate;
}

/**
 * Teto efetivo do periodo, conforme incluirHoje.
 */
function tetoDoPeriodo(ate, incluirHoje) {
  return incluirHoje ? limitarAoDiaAtual(ate) : limitarAoDiaEncerrado(ate);
}

/**
 * Verifica se o colaborador existe e esta ativo.
 *
 * Etapa 16: passou a trazer 'papel', usado pela rota de correcao de horario.
 * Nenhum chamador antigo e afetado — um campo a mais no retorno nao muda
 * comportamento.
 */
function colaboradorValido(banco, id) {
  const c = banco
    .prepare('SELECT id, nome, ativo, papel FROM colaborador WHERE id = ?')
    .get(id);
  return c && c.ativo === 1 ? c : null;
}

/**
 * Busca o fechamento ABERTO do mes que contem uma data.
 */
function exigirPeriodoAberto(banco, data) {
  const mes = periodo.mesDe(data);
  if (!mes) return null;
  const fechamento = banco
    .prepare(
      `SELECT id, mes, versao, fechado_em, fechado_por, hash_resumo
         FROM fechamento_periodo
        WHERE mes = ? AND reaberto_em IS NULL
        LIMIT 1`
    )
    .get(mes);
  return fechamento || null;
}

/**
 * Middleware de rota: recusa escrita em mes fechado antes do handler.
 */
function bloqueioPeriodoFechado(obterBancoFn) {
  const pegarBanco = obterBancoFn || obterBanco;
  return function (req, res, next) {
    const data = lerDataDaRequisicao(req);
    if (!data) return next();
    let fechamento;
    try {
      fechamento = exigirPeriodoAberto(pegarBanco(), data);
    } catch (e) {
      console.error('[triagem:bloqueio] falha ao consultar fechamento:', e);
      erro(res, 500, 'ERRO_INTERNO', 'Falha ao verificar o fechamento do periodo.');
      return;
    }
    if (fechamento) {
      erro(res, 409, 'PERIODO_FECHADO',
        `O mes ${fechamento.mes} esta fechado (versao ${fechamento.versao}). ` +
        'Reabra o periodo antes de alterar dados dele.',
        {
          mes: fechamento.mes,
          versao: fechamento.versao,
          fechadoEm: fechamento.fechado_em,
        });
      return;
    }
    next();
  };
}

/**
 * Extrai a data de uma requisicao, do corpo ou da query.
 *
 * ATENCAO (Etapa 16): a rota de correcao de horario NAO tem campo 'data' no
 * corpo — a data vem da marcacao. Por isso o middleware dela e montado com o
 * bloqueio dentro do handler, e nao com este middleware.
 */
function lerDataDaRequisicao(req) {
  const doCorpo = req.body && typeof req.body.data === 'string' ? req.body.data : null;
  const daQuery = req.query && typeof req.query.data === 'string' ? req.query.data : null;
  const data = doCorpo || daQuery;
  if (!data || !ehDataValida(data)) return null;
  return data;
}

/**
 * Decisoes de status_dia dentro de um intervalo.
 */
function decisoesDoPeriodo(banco, de, ate, { colaboradorId = null } = {}) {
  let sql = `
    SELECT s.colaborador_id   AS colaboradorId,
           c.nome            AS colaboradorNome,
           c.matricula       AS matricula,
           s.data            AS data,
           s.status          AS status,
           s.motivo          AS motivo,
           s.decidido_por    AS decidido_por,
           s.decidido_em     AS decidido_em
      FROM status_dia s
      LEFT JOIN colaborador c ON c.id = s.colaborador_id
     WHERE s.data >= ? AND s.data <= ?
  `;
  const parametros = [de, ate];
  if (colaboradorId !== null) {
    sql += ' AND s.colaborador_id = ?';
    parametros.push(colaboradorId);
  }
  sql += ' ORDER BY s.data DESC, s.colaborador_id ASC';
  return banco.prepare(sql).all(...parametros);
}

/**
 * Batidas ativas de um colaborador numa data, ordenadas por horario vigente.
 *
 * ETAPA 16: devolve timestamp_ajustado e timestamp_vigente. O motor le o
 * vigente; a validacao de sequencia desta rota tambem. O filtro por data
 * continua em timestamp_servidor porque o dia NUNCA muda — o CHECK do schema
 * exige substr(timestamp_ajustado,1,10) = substr(timestamp_servidor,1,10).
 */
function marcacoesDoDia(banco, colaboradorId, data) {
  return banco
    .prepare(
      `SELECT id, tipo, timestamp_servidor, timestamp_ajustado,
              ${SQL_HORARIO_VIGENTE} AS timestamp_vigente
         FROM marcacao
        WHERE colaborador_id = ? AND substr(timestamp_servidor,1,10) = ?
          AND cancelada_em IS NULL
        ORDER BY timestamp_vigente, id`
    )
    .all(colaboradorId, data);
}

/**
 * Ajustes (batidas criadas pela triagem) de um periodo.
 *
 * V10: acrescenta os campos do elo de hash (hashAtual, hashAnterior e
 * ajusteHashId), para a tela e a verificacao poderem conferir a cadeia
 * pela propria listagem. LEFT JOIN porque os ajustes anteriores a Etapa
 * 12.1 NAO tem elo — e nao ter elo e um estado valido (pre-cadeia).
 *
 * V11 (Etapa 16): a listagem passou a expor valorOriginal, timestampAjustado
 * e timestampVigente, e ganhou a opcao incluirEdicoes.
 *
 * V12 (01/12/2026) — O FILTRO PASSOU A USAR A DATA DA MARCACAO.
 *
 * ANTES: substr(a.criado_em, 1, 10) — a data em que o ajuste foi REGISTRADO.
 * Um ajuste feito em 01/12 sobre a batida de 27/11 nao aparecia na listagem
 * de novembro. A tela de triagem mostrava o horario corrigido na marcacao e o
 * bloco de ajustes vazio, enquanto o espelho impresso trazia o asterisco com
 * o motivo. Duas fontes, dois conteudos.
 *
 * AGORA: COALESCE(m.timestamp_servidor, a.criado_em) — a data da MARCACAO
 * afetada, com criado_em como fallback quando a marcacao nao existe.
 *
 * TRADE-OFF DECLARADO: um ajuste feito em dezembro sobre marcacao de novembro
 * deixa de aparecer na listagem de DEZEMBRO. Para auditoria por data de
 * registro, a resposta continua trazendo criadoEm em cada linha.
 *
 * POR QUE O FILTRO PADRAO CONTINUA SENDO SO 'marcacao_criada': a tela de
 * triagem usa esta listagem para o bloco "Ajustes do periodo", que mostra
 * as batidas que a triagem CRIOU e permite cancelar. Uma edicao de horario
 * nao e uma batida criada e nao pode receber botao de cancelar. Misturar as
 * duas na mesma lista faria a tela oferecer uma acao invalida.
 *
 * Com incluirEdicoes=1 a listagem traz tambem as edicoes, e o consumidor
 * decide como apresentar. A tela nova usa essa opcao.
 */
function ajustesDoPeriodo(
  banco,
  de,
  ate,
  { colaboradorId = null, incluirCancelados = false, incluirEdicoes = false } = {}
) {
  let sql = `
    SELECT a.id                AS ajusteId,
           a.marcacao_id       AS marcacaoId,
           a.colaborador_id    AS colaboradorId,
           c.nome              AS colaboradorNome,
           c.matricula         AS matricula,
           a.autor_id          AS autorId,
           au.nome             AS autorNome,
           a.motivo            AS motivo,
           a.campo             AS campo,
           a.valor_original    AS valorOriginal,
           a.valor_corrigido   AS valorCorrigido,
           a.criado_em         AS criadoEm,
           m.tipo              AS tipo,
           m.timestamp_servidor AS timestamp,
           m.timestamp_ajustado AS timestampAjustado,
           COALESCE(m.timestamp_ajustado, m.timestamp_servidor) AS timestampVigente,
           m.cancelada_em      AS canceladaEm,
           m.motivo_cancelamento AS motivoCancelamento,
           m.cancelada_por     AS canceladaPor,
           cu.nome             AS canceladaPorNome,
           h.id                AS ajusteHashId,
           h.hash_anterior     AS hashAnterior,
           h.hash_atual        AS hashAtual
      FROM ajuste a
      LEFT JOIN marcacao m       ON m.id = a.marcacao_id
      LEFT JOIN colaborador c    ON c.id = a.colaborador_id
      LEFT JOIN colaborador au   ON au.id = a.autor_id
      LEFT JOIN colaborador cu   ON cu.id = m.cancelada_por
      LEFT JOIN ajuste_hash h    ON h.ajuste_id = a.id
     WHERE COALESCE(substr(m.timestamp_servidor, 1, 10), substr(a.criado_em, 1, 10)) >= ?
       AND COALESCE(substr(m.timestamp_servidor, 1, 10), substr(a.criado_em, 1, 10)) <= ?
  `;
  const parametros = [de, ate];
  if (incluirEdicoes) {
    sql += ` AND a.campo IN ('${CAMPOS_AJUSTE.CRIADA}', '${CAMPOS_AJUSTE.EDITADA}')`;
  } else {
    sql += ` AND a.campo = '${CAMPOS_AJUSTE.CRIADA}'`;
  }
  if (colaboradorId !== null) {
    sql += ' AND a.colaborador_id = ?';
    parametros.push(colaboradorId);
  }
  if (!incluirCancelados) {
    sql += ' AND (m.cancelada_em IS NULL)';
  }
  sql += ' ORDER BY a.criado_em DESC, a.id DESC';
  return banco.prepare(sql).all(...parametros);
}

/**
 * Recalcula o dia depois de uma escrita.
 */
function recalcularDia(banco, colaboradorId, data) {
  const resolucaoEscala = escala.resolver(banco, colaboradorId, data);
  const marcacoes = marcacoesDoDia(banco, colaboradorId, data);
  const statusDia = banco
    .prepare('SELECT status, motivo, decidido_por, decidido_em FROM status_dia WHERE colaborador_id = ? AND data = ?')
    .get(colaboradorId, data);
  const feriado = triagem.ehFeriado(banco, data);
  const inicioContagem = triagem.inicioDeContagemDe(banco, colaboradorId);
  return calculo.calcularDia({
    data,
    escala: resolucaoEscala.encontrada ? resolucaoEscala.escala : null,
    marcacoes,
    statusDia,
    feriado,
    inicioContagem,
  });
}

/**
 * Checagem de defesa em profundidade dentro do handler.
 */
function bloqueadoPorFechamento(banco, data, res) {
  const fechamento = exigirPeriodoAberto(banco, data);
  if (!fechamento) return false;
  erro(res, 409, 'PERIODO_FECHADO',
    `O mes ${fechamento.mes} esta fechado (versao ${fechamento.versao}). ` +
    'Reabra o periodo antes de alterar dados dele.',
    {
      mes: fechamento.mes,
      versao: fechamento.versao,
      fechadoEm: fechamento.fechado_em,
    });
  return true;
}

/**
 * Valida a sequencia do ciclo depois de uma correcao de horario (Etapa 16).
 *
 * POR QUE A REGRA OBVIA ESTA ERRADA: "o novo horario e maior que o anterior e
 * menor que o seguinte" falha quando o ciclo esta INCOMPLETO. Carla em DU-2
 * tem apenas a entrada; nao existe "o seguinte", e a comparacao falharia por
 * ausencia de dado, nao por violacao.
 *
 * REGRA ADOTADA: monta a lista de batidas VIGENTES do dia, substitui o
 * horario da batida em edicao, ordena por tipo na ordem do ciclo e exige
 * sequencia ESTRITAMENTE CRESCENTE. Aceita ciclo incompleto, rejeita
 * inversao.
 *
 * A comparacao e lexicografica sobre 'YYYY-MM-DD HH:MM:SS', que e
 * cronologica — e todas as batidas do dia tem a mesma data.
 *
 * entrada:
 *   marcacoes          — array de marcacoesDoDia
 *   tipoEmEdicao       — tipo da batida corrigida
 *   novoTimestamp      — 'YYYY-MM-DD HH:MM:SS' novo
 *
 * devolve: { ok: true } ou { ok: false, anterior, posterior }
 */
function validarOrdemCiclo(marcacoes, tipoEmEdicao, novoTimestamp) {
  const mapa = {};
  for (const m of marcacoes) {
    if (m.tipo === tipoEmEdicao) continue;
    mapa[m.tipo] = m.timestamp_vigente || m.timestamp_servidor;
  }
  mapa[tipoEmEdicao] = novoTimestamp;
  const sequencia = [];
  for (const tipo of ORDEM_CICLO) {
    if (mapa[tipo]) sequencia.push({ tipo, timestamp: mapa[tipo] });
  }
  for (let i = 1; i < sequencia.length; i++) {
    if (sequencia[i].timestamp <= sequencia[i - 1].timestamp) {
      return {
        ok: false,
        anterior: sequencia[i - 1].tipo,
        posterior: sequencia[i].tipo,
      };
    }
  }
  return { ok: true };
}

function registrarRotasTriagem(roteador, obterBancoFn) {
  const sessaoAdmin = exigirSessaoAdmin(obterBancoFn);

  const pegarBanco = obterBancoFn || obterBanco;
  // Middleware reutilizavel nas rotas de escrita.
  const exigirAberto = bloqueioPeriodoFechado(pegarBanco);

  // ------------------------------------------------------------------------
  // GET /api/triagem/pendencias
  // ------------------------------------------------------------------------
  roteador.get('/api/triagem/pendencias', sessaoAdmin, async (req, res) => {
    const q = req.query || {};
    const mes = q.mes;
    const colaboradorId = q.colaboradorId ? Number(q.colaboradorId) : null;
    const incluirHoje = q.incluirHoje === '1';

    if (colaboradorId !== null && (!Number.isInteger(colaboradorId) || colaboradorId <= 0)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'colaboradorId invalido.');
      return;
    }

    let de;
    let ate;

    if (mes) {
      const intervalo = intervaloDoMes(mes);
      if (!intervalo) {
        erro(res, 400, 'DADOS_INVALIDOS', 'mes deve estar em YYYY-MM, com mes entre 01 e 12.');
        return;
      }
      de = intervalo.de;
      ate = tetoDoPeriodo(intervalo.ate, incluirHoje);
    } else if (q.de && q.ate) {
      if (!ehDataValida(q.de) || !ehDataValida(q.ate)) {
        erro(res, 400, 'DADOS_INVALIDOS', 'de e ate devem estar em YYYY-MM-DD.');
        return;
      }
      if (q.de > q.ate) {
        erro(res, 400, 'DADOS_INVALIDOS', 'de nao pode ser posterior a ate.');
        return;
      }
      de = q.de;
      ate = tetoDoPeriodo(q.ate, incluirHoje);
    } else {
      erro(res, 400, 'DADOS_INVALIDOS', 'Informe mes, ou de e ate.');
      return;
    }

    if (de > ate) {
      responder(res, 200, {
        ok: true,
        periodo: { de, ate, dias: 0 },
        pendencias: [],
        total: 0,
      });
      return;
    }

    const dias = triagem.listarDatas(de, ate);
    if (dias.length > MAXIMO_DIAS) {
      erro(res, 400, 'PERIODO_MUITO_LONGO',
        `Periodo de ${dias.length} dias excede o maximo de ${MAXIMO_DIAS}.`);
      return;
    }

    try {
      const banco = pegarBanco();
      const pendencias = triagem.pendenciasDoPeriodo(banco, de, ate, {
        colaboradorId,
        incluirDiaSemPresenca: true,
      });

      pendencias.sort((a, b) => {
        if (a.data !== b.data) return a.data < b.data ? 1 : -1;
        return (a.colaboradorNome || '').localeCompare(b.colaboradorNome || '');
      });

      responder(res, 200, {
        ok: true,
        periodo: { de, ate, dias: dias.length, inclui_hoje: incluirHoje },
        pendencias,
        total: pendencias.length,
      });
    } catch (e) {
      console.error('[triagem:pendencias] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // GET /api/triagem/decididos?mes=YYYY-MM[&colaboradorId=]
  // ------------------------------------------------------------------------
  roteador.get('/api/triagem/decididos', sessaoAdmin, async (req, res) => {
    const q = req.query || {};
    const mes = q.mes;
    const colaboradorId = q.colaboradorId ? Number(q.colaboradorId) : null;

    if (colaboradorId !== null && (!Number.isInteger(colaboradorId) || colaboradorId <= 0)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'colaboradorId invalido.');
      return;
    }

    let de;
    let ate;

    if (mes) {
      const intervalo = intervaloDoMes(mes);
      if (!intervalo) {
        erro(res, 400, 'DADOS_INVALIDOS', 'mes deve estar em YYYY-MM, com mes entre 01 e 12.');
        return;
      }
      de = intervalo.de;
      ate = intervalo.ate;
    } else if (q.de && q.ate) {
      if (!ehDataValida(q.de) || !ehDataValida(q.ate)) {
        erro(res, 400, 'DADOS_INVALIDOS', 'de e ate devem estar em YYYY-MM-DD.');
        return;
      }
      if (q.de > q.ate) {
        erro(res, 400, 'DADOS_INVALIDOS', 'de nao pode ser posterior a ate.');
        return;
      }
      de = q.de;
      ate = q.ate;
    } else {
      erro(res, 400, 'DADOS_INVALIDOS', 'Informe mes, ou de e ate.');
      return;
    }

    try {
      const banco = pegarBanco();
      const decisoes = decisoesDoPeriodo(banco, de, ate, { colaboradorId });
      responder(res, 200, {
        ok: true,
        periodo: { de, ate, dias: triagem.listarDatas(de, ate).length },
        decisoes,
        total: decisoes.length,
      });
    } catch (e) {
      console.error('[triagem:decididos] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // GET /api/triagem/ajustes
  // ------------------------------------------------------------------------
  roteador.get('/api/triagem/ajustes', sessaoAdmin, async (req, res) => {
    const q = req.query || {};
    const mes = q.mes;
    const colaboradorId = q.colaboradorId ? Number(q.colaboradorId) : null;
    const incluirCancelados = q.incluirCancelados === '1';
    const incluirEdicoes = q.incluirEdicoes === '1';

    if (colaboradorId !== null && (!Number.isInteger(colaboradorId) || colaboradorId <= 0)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'colaboradorId invalido.');
      return;
    }

    let de;
    let ate;

    if (mes) {
      const intervalo = intervaloDoMes(mes);
      if (!intervalo) {
        erro(res, 400, 'DADOS_INVALIDOS', 'mes deve estar em YYYY-MM, com mes entre 01 e 12.');
        return;
      }
      de = intervalo.de;
      ate = intervalo.ate;
    } else if (q.de && q.ate) {
      if (!ehDataValida(q.de) || !ehDataValida(q.ate)) {
        erro(res, 400, 'DADOS_INVALIDOS', 'de e ate devem estar em YYYY-MM-DD.');
        return;
      }
      if (q.de > q.ate) {
        erro(res, 400, 'DADOS_INVALIDOS', 'de nao pode ser posterior a ate.');
        return;
      }
      de = q.de;
      ate = q.ate;
    } else {
      erro(res, 400, 'DADOS_INVALIDOS', 'Informe mes, ou de e ate.');
      return;
    }

    try {
      const banco = pegarBanco();
      const ajustes = ajustesDoPeriodo(banco, de, ate, {
        colaboradorId,
        incluirCancelados,
        incluirEdicoes,
      });
      responder(res, 200, {
        ok: true,
        periodo: { de, ate },
        ajustes,
        total: ajustes.length,
      });
    } catch (e) {
      console.error('[triagem:ajustes] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // GET /api/triagem/resumo
  // ------------------------------------------------------------------------
  roteador.get('/api/triagem/resumo', sessaoAdmin, async (req, res) => {
    const q = req.query || {};
    const mes = q.mes;
    // MESMA REGRA DA LISTA (v13, 02/12/2026): a lista
    // (/api/triagem/pendencias) aceita incluirHoje=1 e mostra o dia corrente;
    // este resumo NAO aceitava, e os dois discordavam. Resultado na tela:
    // a lista com as pendencias de hoje e os cartoes dizendo "Tudo em dia" e
    // "Nenhuma pendencia neste mes".
    const incluirHoje = q.incluirHoje === '1';

    let de;
    let ateEncerrado;

    if (mes) {
      const intervalo = intervaloDoMes(mes);
      if (!intervalo) {
        erro(res, 400, 'DADOS_INVALIDOS', 'mes deve estar em YYYY-MM, com mes entre 01 e 12.');
        return;
      }
      de = intervalo.de;
      ateEncerrado = tetoDoPeriodo(intervalo.ate, incluirHoje);
    } else {
      const d = new Date();
      d.setDate(1);
      de = ponto.dataLocal(d);
      ateEncerrado = incluirHoje ? hoje() : ontem();
    }

    try {
      const banco = pegarBanco();
      const backlog = de <= ateEncerrado
        ? triagem.resumoDoPeriodo(banco, de, ateEncerrado)
        : {
            periodo: { de, ate: ateEncerrado, dias: 0 },
            faixa: 'tudo_certo',
            total: 0,
            por_tipo: {},
            por_colaborador: [],
            tem_pendencia: false,
          };

      const diaCorrente = triagem.pendenciasDaData(banco, hoje());
      const faixa = backlog.total > 0 ? 'pendencias_abertas' : 'tudo_certo';

      responder(res, 200, {
        ok: true,
        faixa,
        backlog: {
          periodo: backlog.periodo,
          total: backlog.total,
          por_tipo: backlog.por_tipo,
          por_colaborador: backlog.por_colaborador,
          tem_pendencia: backlog.tem_pendencia,
        },
        dia_corrente: {
          data: hoje(),
          total: diaCorrente.length,
          pendencias: diaCorrente,
          informativo: true,
          nota: 'Dia em andamento. Nao soma no backlog de fechamento.',
        },
        contador_principal: backlog.total,
      });
    } catch (e) {
      console.error('[triagem:resumo] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // POST /api/triagem/decidir
  // ------------------------------------------------------------------------
  roteador.post('/api/triagem/decidir', sessaoAdmin, exigirAberto, async (req, res) => {
    const corpo = req.body || {};
    const colaboradorId = Number(corpo.colaboradorId);
    const data = corpo.data;
    const status = typeof corpo.status === 'string' ? corpo.status.trim() : '';
    const motivo = typeof corpo.motivo === 'string' ? corpo.motivo.trim() : '';
    // O AUTOR VEM DA SESSAO, NUNCA DO CORPO.
    //
    // Antes esta linha lia corpo.decididoPor: com uma sessao valida dava para
    // registrar uma decisao em nome de outra pessoa, e a auditoria passava a
    // atestar autoria falsa. A sessao ja foi validada pelo exigirSessaoAdmin,
    // entao req.sessao.colaboradorId e o unico autor confiavel.
    const decididoPor = (req.sessao && req.sessao.colaboradorId) || null;

    if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'colaboradorId invalido.');
      return;
    }
    if (!ehDataValida(data)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'data deve estar em YYYY-MM-DD e ser valida.');
      return;
    }
    if (!STATUS_BANCO.includes(status)) {
      erro(res, 400, 'STATUS_INVALIDO',
        `status deve ser um de: ${STATUS_BANCO.join(', ')}.`, { aceitos: STATUS_BANCO });
      return;
    }
    if (STATUS_EXIGEM_MOTIVO.includes(status) && motivo.length === 0) {
      erro(res, 400, 'MOTIVO_OBRIGATORIO',
        `O status '${status}' exige motivo (CHECK do banco).`);
      return;
    }
    if (decididoPor !== null && (!Number.isInteger(decididoPor) || decididoPor <= 0)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'decididoPor invalido.');
      return;
    }

    try {
      const banco = pegarBanco();
      if (bloqueadoPorFechamento(banco, data, res)) return;

      const colaborador = colaboradorValido(banco, colaboradorId);
      if (!colaborador) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado ou inativo.');
        return;
      }

      if (decididoPor !== null && !colaboradorValido(banco, decididoPor)) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Administrador (decididoPor) nao encontrado ou inativo.');
        return;
      }

      const resultado = emTransacao((b) => {
        const existente = b
          .prepare('SELECT id FROM status_dia WHERE colaborador_id = ? AND data = ?')
          .get(colaboradorId, data);

        if (existente) {
          b.prepare(
            `UPDATE status_dia
                SET status = ?, motivo = ?, decidido_por = ?, decidido_em = datetime('now','localtime')
              WHERE id = ?`
          ).run(status, motivo || null, decididoPor, existente.id);
        } else {
          b.prepare(
            `INSERT INTO status_dia (colaborador_id, data, status, motivo, decidido_por)
             VALUES (?, ?, ?, ?, ?)`
          ).run(colaboradorId, data, status, motivo || null, decididoPor);
        }

        auditoria.registrarCom(
          b,
          auditoria.TIPOS.AUTORIZACAO_ADMIN,
          {
            acao: existente ? 'triagem_atualizada' : 'triagem_criada',
            colaboradorId,
            data,
            status,
            motivo: motivo || null,
          },
          decididoPor
        );

        return { atualizado: Boolean(existente) };
      });

      const recalculo = recalcularDia(banco, colaboradorId, data);

      responder(res, 200, {
        ok: true,
        decisao: {
          colaboradorId,
          colaboradorNome: colaborador.nome,
          data,
          status,
          motivo: motivo || null,
          decidido_por: decididoPor,
          atualizado: resultado.atualizado,
        },
        calculo_atualizado: recalculo,
      });
    } catch (e) {
      console.error('[triagem:decidir] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // POST /api/triagem/ajuste
  //
  // CORPO: { colaboradorId, data, tipo, hora, motivo, autorId }
  //
  // V10: a transacao ganhou o quarto passo — gravarElo em ajuste_hash.
  // ------------------------------------------------------------------------
  roteador.post('/api/triagem/ajuste', sessaoAdmin, exigirAberto, async (req, res) => {
    const corpo = req.body || {};
    const colaboradorId = Number(corpo.colaboradorId);
    const data = corpo.data;
    const tipo = typeof corpo.tipo === 'string' ? corpo.tipo.trim() : '';
    const hora = typeof corpo.hora === 'string' ? corpo.hora.trim() : '';
    const motivo = typeof corpo.motivo === 'string' ? corpo.motivo.trim() : '';
    // O AUTOR VEM DA SESSAO, NUNCA DO CORPO (ver POST /api/triagem/decidir).
    const autorId = (req.sessao && req.sessao.colaboradorId) || null;

    if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'colaboradorId invalido.');
      return;
    }
    if (!ehDataValida(data)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'data deve estar em YYYY-MM-DD e ser valida.');
      return;
    }
    if (!TIPOS_MARCACAO.includes(tipo)) {
      erro(res, 400, 'TIPO_INVALIDO',
        `tipo deve ser um de: ${TIPOS_MARCACAO.join(', ')}.`,
        { aceitos: TIPOS_MARCACAO });
      return;
    }
    if (!RE_HORA.test(hora)) {
      erro(res, 400, 'HORA_INVALIDA', 'hora deve estar em HH:MM, entre 00:00 e 23:59.');
      return;
    }
    if (motivo.length === 0) {
      erro(res, 400, 'MOTIVO_OBRIGATORIO',
        'O ajuste exige motivo: o CHECK de ajuste recusa motivo vazio.');
      return;
    }
    if (autorId !== null && (!Number.isInteger(autorId) || autorId <= 0)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'autorId invalido.');
      return;
    }
    if (autorId === null) {
      erro(res, 400, 'DADOS_INVALIDOS',
        'autorId obrigatorio: ajuste sem autor nao tem rastreabilidade.');
      return;
    }
    if (data > hoje()) {
      erro(res, 400, 'DATA_FUTURA',
        'Nao e possivel registrar batida em data futura.');
      return;
    }

    try {
      const banco = pegarBanco();
      if (bloqueadoPorFechamento(banco, data, res)) return;

      const colaborador = colaboradorValido(banco, colaboradorId);
      if (!colaborador) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado ou inativo.');
        return;
      }

      const autor = colaboradorValido(banco, autorId);
      if (!autor) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Autor (autorId) nao encontrado ou inativo.');
        return;
      }

      // trava: dia ja decidido
      const decisao = banco
        .prepare('SELECT id, status FROM status_dia WHERE colaborador_id = ? AND data = ?')
        .get(colaboradorId, data);
      if (decisao) {
        erro(res, 409, 'DIA_JA_DECIDIDO',
          `O dia ja tem decisao (${decisao.status}) e ela prevalece sobre o calculo. ` +
          'Reverta a decisao na triagem antes de lancar a batida.',
          { status_atual: decisao.status });
        return;
      }

      // trava: tipo ja registrado
      const existentes = marcacoesDoDia(banco, colaboradorId, data);
      const jaTem = existentes.find((m) => m.tipo === tipo);
      if (jaTem) {
        const vigente = jaTem.timestamp_vigente || jaTem.timestamp_servidor;
        erro(res, 409, 'MARCACAO_JA_EXISTE',
          `Ja existe batida de '${tipo}' ativa neste dia (${vigente}). ` +
          'Lancar outra criaria ciclo com sequencia impossivel.',
          { marcacao_existente: vigente });
        return;
      }

      const timestamp = `${data} ${hora}:00`;

      const resultado = emTransacao((b) => {
        // 1) A batida nasce em marcacao — fonte de verdade do calculo.
        //
        // v2 (01/12/2026) — A BATIDA PASSA A NASCER COM HASH (divida 64).
        //
        // Antes este INSERT nao gravava hash_anterior nem hash_atual: a
        // marcacao entrava na tabela sem elo. Consequencia medida: ao lancar
        // uma batida pela triagem, TODAS as marcacoes seguintes daquela
        // pessoa passavam a falhar na auditoria de cadeia, porque
        // verificarCadeia comparava com um elo vazio e propagava o vazio.
        //
        // O calculo usa o ultimo hash ativo do colaborador como anterior,
        // exatamente como faz o registro de ponto em rotas-ponto.js.
        const hashAnterior = ponto.ultimoHash(b, colaboradorId);
        const hashAtual = ponto.calcularHashEncadeado({
          colaboradorId,
          tipo,
          timestamp,
          anteriorHash: hashAnterior,
        });

        const inseriu = b.prepare(
          `INSERT INTO marcacao (
             colaborador_id, tipo, timestamp_servidor,
             fonte_hora, dispositivo, hash_anterior, hash_atual
           ) VALUES (?, ?, ?, 'local', ?, ?, ?)`
        ).run(colaboradorId, tipo, timestamp, DISPOSITIVO_AJUSTE,
              hashAnterior, hashAtual);
        const marcacaoId = Number(inseriu.lastInsertRowid);

        // 2) O ajuste AUDITA a criacao, com marcacao_id preenchido.
        const inseriuAjuste = b.prepare(
          `INSERT INTO ajuste (
             marcacao_id, colaborador_id, autor_id, motivo,
             campo, valor_original, valor_corrigido
           ) VALUES (?, ?, ?, ?, '${CAMPOS_AJUSTE.CRIADA}', NULL, ?)`
        ).run(
          marcacaoId,
          colaboradorId,
          autorId,
          motivo,
          `${tipo}@${timestamp}`
        );
        const ajusteId = Number(inseriuAjuste.lastInsertRowid);

        // 3) O elo da cadeia de ajustes (Etapa 12.1).
        //    DEPOIS do INSERT em 'ajuste' porque o hash cobre o ajuste_id E
        //    o criado_em gravado. NA MESMA TRANSACAO porque, se falhar, a
        //    marcacao e o ajuste nao podem sobreviver.
        const elo = ajusteHash.gravarElo(b, ajusteId);

        // 4) Auditoria.
        auditoria.registrarCom(
          b,
          auditoria.TIPOS.AUTORIZACAO_ADMIN,
          {
            acao: 'ajuste_batida_criada',
            colaboradorId,
            data,
            tipo,
            hora,
            marcacaoId,
            ajusteId,
            motivo,
            ajusteHashId: elo.id,
            ajusteHash: elo.hashAtual,
          },
          autorId
        );

        return { marcacaoId, ajusteId, elo };
      });

      const recalculo = recalcularDia(banco, colaboradorId, data);
      const pendenciasRestantes = triagem
        .pendenciasDaData(banco, data)
        .filter((p) => p.colaboradorId === colaboradorId);

      responder(res, 201, {
        ok: true,
        ajuste: {
          marcacaoId: resultado.marcacaoId,
          ajusteId: resultado.ajusteId,
          colaboradorId,
          colaboradorNome: colaborador.nome,
          data,
          tipo,
          hora,
          timestamp,
          motivo,
          autor_id: autorId,
          autor_nome: autor.nome,
        },
        cadeia: {
          eloId: resultado.elo.id,
          hashAnterior: resultado.elo.hashAnterior,
          hashAtual: resultado.elo.hashAtual,
        },
        calculo_atualizado: recalculo,
        pendencias_restantes_no_dia: pendenciasRestantes.length,
        pendencia_resolvida: recalculo.status !== 'pendente',
      });
    } catch (e) {
      console.error('[triagem:ajuste] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // POST /api/triagem/ajuste-horario   (ETAPA 16)
  //
  // CORPO: { marcacaoId, horario, motivo, autorId }
  //
  // Corrige o horario VIGENTE de uma marcacao existente. Nao apaga, nao
  // sobrescreve o fato: grava timestamp_ajustado e acrescenta um fato novo
  // na trilha de ajuste, com elo proprio na cadeia.
  //
  // O middleware 'exigirAberto' NAO e usado aqui: ele extrai a data do corpo
  // e a data vem da marcacao, nao do corpo. O bloqueio de periodo fechado
  // acontece dentro do handler, depois do SELECT.
  // ------------------------------------------------------------------------
  roteador.post('/api/triagem/ajuste-horario', sessaoAdmin, async (req, res) => {
    const corpo = req.body || {};
    const marcacaoId = Number(corpo.marcacaoId);
    const horario = typeof corpo.horario === 'string' ? corpo.horario.trim() : '';
    const motivo = typeof corpo.motivo === 'string' ? corpo.motivo.trim() : '';
    // O AUTOR VEM DA SESSAO, NUNCA DO CORPO (ver POST /api/triagem/decidir).
    const autorId = (req.sessao && req.sessao.colaboradorId) || null;

    // --- validacoes de entrada ------------------------------------------
    if (!Number.isInteger(marcacaoId) || marcacaoId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'marcacaoId invalido.');
      return;
    }
    if (!RE_HORA.test(horario)) {
      erro(res, 400, 'HORA_INVALIDA', 'horario deve estar em HH:MM, entre 00:00 e 23:59.');
      return;
    }
    if (motivo.length === 0) {
      erro(res, 400, 'MOTIVO_OBRIGATORIO',
        'A correcao de horario exige motivo: o CHECK de ajuste recusa motivo vazio.');
      return;
    }
    if (autorId === null) {
      erro(res, 400, 'AUTOR_OBRIGATORIO',
        'autorId obrigatorio: correcao sem autor nao tem rastreabilidade.');
      return;
    }
    if (!Number.isInteger(autorId) || autorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'autorId invalido.');
      return;
    }

    try {
      const banco = pegarBanco();

      const autor = colaboradorValido(banco, autorId);
      if (!autor) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Autor (autorId) nao encontrado ou inativo.');
        return;
      }

      // Autorizacao: correcao de horario e ato de administrador.
      if (autor.papel !== 'admin') {
        erro(res, 403, 'SEM_PERMISSAO_ADMIN',
          'A correcao de horario e restrita ao administrador.',
          { papel: autor.papel });
        return;
      }

      const marcacao = banco
        .prepare(
          `SELECT id, colaborador_id, tipo, timestamp_servidor,
                  timestamp_ajustado, cancelada_em
             FROM marcacao
            WHERE id = ?`
        )
        .get(marcacaoId);

      if (!marcacao) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Marcacao nao encontrada.');
        return;
      }
      if (marcacao.cancelada_em) {
        erro(res, 404, 'MARCACAO_CANCELADA',
          `A marcacao foi cancelada em ${marcacao.cancelada_em} e nao pode ser corrigida. ` +
          'Lance a batida novamente se ela deve existir.',
          { cancelada_em: marcacao.cancelada_em });
        return;
      }

      const colaboradorId = marcacao.colaborador_id;
      const data = String(marcacao.timestamp_servidor).slice(0, 10);
      const vigenteAtual = marcacao.timestamp_ajustado || marcacao.timestamp_servidor;
      const novoTimestamp = `${data} ${horario}:00`;

      // --- validacoes de negocio, com a data ja conhecida -----------------
      if (bloqueadoPorFechamento(banco, data, res)) return;

      if (data > hoje()) {
        erro(res, 400, 'DATA_FUTURA',
          'Nao e possivel corrigir horario de batida em data futura.');
        return;
      }

      const decisao = banco
        .prepare('SELECT id, status FROM status_dia WHERE colaborador_id = ? AND data = ?')
        .get(colaboradorId, data);
      if (decisao) {
        erro(res, 409, 'DIA_JA_DECIDIDO',
          `O dia ja tem decisao (${decisao.status}) e ela prevalece sobre o calculo. ` +
          'Reverta a decisao na triagem antes de corrigir o horario.',
          { status_atual: decisao.status });
        return;
      }

      if (novoTimestamp === vigenteAtual) {
        erro(res, 400, 'NADA_A_ALTERAR',
          `O horario informado (${horario}) e igual ao vigente. Nada a corrigir.`,
          { horario_vigente: horarioDeTexto(vigenteAtual) });
        return;
      }

      // Defesa contra dado corrompido: duplicidade de tipo ativo no dia so
      // pode existir por escrita direta no banco. A rota de criacao impede.
      const doDia = marcacoesDoDia(banco, colaboradorId, data);
      const duplicada = doDia.find((m) => m.tipo === marcacao.tipo && m.id !== marcacaoId);
      if (duplicada) {
        erro(res, 409, 'MARCACAO_JA_EXISTE',
          `Existe outra batida de '${marcacao.tipo}' ativa neste dia ` +
          `(${duplicada.timestamp_vigente || duplicada.timestamp_servidor}). ` +
          'Corrija a duplicidade antes de alterar horarios.',
          { marcacao_existente: duplicada.timestamp_vigente || duplicada.timestamp_servidor });
        return;
      }

      const ordem = validarOrdemCiclo(doDia, marcacao.tipo, novoTimestamp);
      if (!ordem.ok) {
        erro(res, 409, 'ORDEM_INVALIDA',
          `O horario ${horario} colocaria '${marcacao.tipo}' depois de '${ordem.posterior}' ` +
          `e antes de '${ordem.anterior}', fora da ordem do ciclo ` +
          '(entrada, saida almoco, retorno almoco, saida).',
          { anterior: ordem.anterior, posterior: ordem.posterior });
        return;
      }

      // --- escrita ---------------------------------------------------------
      const resultado = emTransacao((b) => {
        // 1) O horario corrigido entra em coluna propria. timestamp_servidor
        //    NAO e tocado: e o fato bruto e o insumo do hash da cadeia.
        b.prepare(
          `UPDATE marcacao
              SET timestamp_ajustado = ?,
                  ajustado_por = ?,
                  ajustado_em = datetime('now','localtime'),
                  motivo_ajuste = ?
            WHERE id = ? AND cancelada_em IS NULL`
        ).run(novoTimestamp, autorId, motivo, marcacaoId);

        // 2) Fato novo na trilha de ajuste. valor_original e o VIGENTE no
        //    momento — em reajuste, e o ajuste anterior, e assim a trilha
        //    conta a historia completa.
        const inseriuAjuste = b.prepare(
          `INSERT INTO ajuste (
             marcacao_id, colaborador_id, autor_id, motivo,
             campo, valor_original, valor_corrigido
           ) VALUES (?, ?, ?, ?, '${CAMPOS_AJUSTE.EDITADA}', ?, ?)`
        ).run(
          marcacaoId,
          colaboradorId,
          autorId,
          motivo,
          `${marcacao.tipo}@${vigenteAtual}`,
          `${marcacao.tipo}@${novoTimestamp}`
        );
        const ajusteId = Number(inseriuAjuste.lastInsertRowid);

        // 3) Elo na cadeia, na mesma transacao (mesmo principio da 12.1).
        const elo = ajusteHash.gravarElo(b, ajusteId);

        // 4) Auditoria.
        auditoria.registrarCom(
          b,
          auditoria.TIPOS.AUTORIZACAO_ADMIN,
          {
            acao: 'ajuste_horario_alterado',
            colaboradorId,
            data,
            marcacaoId,
            tipo: marcacao.tipo,
            horario_servidor: horarioDeTexto(marcacao.timestamp_servidor),
            horario_anterior: horarioDeTexto(vigenteAtual),
            horario_novo: horario,
            ajusteId,
            motivo,
            ajusteHashId: elo.id,
            ajusteHash: elo.hashAtual,
          },
          autorId
        );

        return { ajusteId, elo };
      });

      const recalculo = recalcularDia(banco, colaboradorId, data);
      const pendenciasRestantes = triagem
        .pendenciasDaData(banco, data)
        .filter((p) => p.colaboradorId === colaboradorId);

      const colaborador = banco
        .prepare('SELECT id, nome FROM colaborador WHERE id = ?')
        .get(colaboradorId);

      responder(res, 200, {
        ok: true,
        marcacao: {
          id: marcacaoId,
          colaboradorId,
          colaboradorNome: colaborador ? colaborador.nome : null,
          tipo: marcacao.tipo,
          data,
          horario_servidor: horarioDeTexto(marcacao.timestamp_servidor),
          horario_anterior: horarioDeTexto(vigenteAtual),
          horario_vigente: horario,
          horario_ajustado: horario,
        },
        ajuste: {
          ajusteId: resultado.ajusteId,
          campo: CAMPOS_AJUSTE.EDITADA,
          valor_original: `${marcacao.tipo}@${vigenteAtual}`,
          valor_corrigido: `${marcacao.tipo}@${novoTimestamp}`,
          motivo,
          autor_id: autorId,
          autor_nome: autor.nome,
        },
        cadeia: {
          eloId: resultado.elo.id,
          hashAnterior: resultado.elo.hashAnterior,
          hashAtual: resultado.elo.hashAtual,
        },
        calculo_atualizado: recalculo,
        pendencias_restantes_no_dia: pendenciasRestantes.length,
      });
    } catch (e) {
      console.error('[triagem:ajuste-horario] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // DELETE /api/triagem/ajuste?marcacaoId=&motivo=&autorId=
  //
  // V10: a transacao ganhou o quarto passo — gravarElo em ajuste_hash,
  // representando o CANCELAMENTO como fato novo. O elo da criacao NAO e
  // tocado: cancelar nao apaga a historia, acrescenta um capitulo.
  // ------------------------------------------------------------------------
  roteador.delete('/api/triagem/ajuste', sessaoAdmin, async (req, res) => {
    const q = req.query || {};
    const marcacaoId = Number(q.marcacaoId);
    const motivo = typeof q.motivo === 'string' ? q.motivo.trim() : '';
    const autorId = q.autorId ? Number(q.autorId) : null;

    if (!Number.isInteger(marcacaoId) || marcacaoId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'marcacaoId invalido.');
      return;
    }
    if (motivo.length === 0) {
      erro(res, 400, 'MOTIVO_OBRIGATORIO',
        'O cancelamento exige motivo: o CHECK de marcacao recusa motivo vazio.');
      return;
    }
    if (autorId === null) {
      erro(res, 400, 'DADOS_INVALIDOS',
        'autorId obrigatorio: cancelamento sem autor nao tem rastreabilidade.');
      return;
    }
    if (!Number.isInteger(autorId) || autorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'autorId invalido.');
      return;
    }

    try {
      const banco = pegarBanco();

      const autor = colaboradorValido(banco, autorId);
      if (!autor) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Autor (autorId) nao encontrado ou inativo.');
        return;
      }

      const marcacao = banco.prepare(
        `SELECT id, colaborador_id, tipo, timestamp_servidor, timestamp_ajustado,
                fonte_hora, dispositivo, cancelada_em
           FROM marcacao
          WHERE id = ?`
      ).get(marcacaoId);

      if (!marcacao) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Marcacao nao encontrada.');
        return;
      }
      if (marcacao.dispositivo !== DISPOSITIVO_AJUSTE) {
        erro(res, 409, 'NAO_E_AJUSTE',
          'Esta batida nao foi criada pela triagem e nao pode ser cancelada por aqui. ' +
          'Batidas do proprio colaborador sao preservadas.',
          { dispositivo: marcacao.dispositivo });
        return;
      }
      if (marcacao.cancelada_em) {
        erro(res, 409, 'JA_CANCELADA',
          `A batida ja foi cancelada em ${marcacao.cancelada_em}.`,
          { cancelada_em: marcacao.cancelada_em });
        return;
      }

      const colaboradorId = marcacao.colaborador_id;
      const data = String(marcacao.timestamp_servidor).slice(0, 10);

      // A data so e conhecida agora — defesa em profundidade apos o SELECT.
      if (bloqueadoPorFechamento(banco, data, res)) return;

      const resultado = emTransacao((b) => {
        // 1) Cancelamento em marcacao — nao apaga, marca.
        b.prepare(
          `UPDATE marcacao
              SET cancelada_em = datetime('now','localtime'),
                  motivo_cancelamento = ?,
                  cancelada_por = ?
            WHERE id = ? AND cancelada_em IS NULL`
        ).run(motivo, autorId, marcacaoId);

        // 2) Segundo registro de auditoria de ALTERACAO — nao substitui o primeiro.
        const vigente = marcacao.timestamp_ajustado || marcacao.timestamp_servidor;
        const inseriuAjuste = b.prepare(
          `INSERT INTO ajuste (
             marcacao_id, colaborador_id, autor_id, motivo,
             campo, valor_original, valor_corrigido
           ) VALUES (?, ?, ?, ?, '${CAMPOS_AJUSTE.CANCELADA}', ?, NULL)`
        ).run(
          marcacaoId,
          colaboradorId,
          autorId,
          motivo,
          `${marcacao.tipo}@${vigente}`
        );
        const ajusteId = Number(inseriuAjuste.lastInsertRowid);

        // 3) Novo elo na cadeia — o cancelamento e um fato, nao uma edicao.
        const elo = ajusteHash.gravarElo(b, ajusteId);

        // 4) Auditoria.
        auditoria.registrarCom(
          b,
          auditoria.TIPOS.AUTORIZACAO_ADMIN,
          {
            acao: 'ajuste_batida_cancelada',
            colaboradorId,
            marcacaoId,
            ajusteId,
            tipo: marcacao.tipo,
            timestamp: marcacao.timestamp_servidor,
            motivo,
            ajusteHashId: elo.id,
            ajusteHash: elo.hashAtual,
          },
          autorId
        );

        return { colaboradorId, data, ajusteId, elo };
      });

      const recalculo = recalcularDia(banco, colaboradorId, data);
      const pendenciasRestantes = triagem
        .pendenciasDaData(banco, data)
        .filter((p) => p.colaboradorId === colaboradorId);

      responder(res, 200, {
        ok: true,
        cancelamento: {
          marcacaoId,
          ajusteId: resultado.ajusteId,
          colaboradorId,
          data,
          tipo: marcacao.tipo,
          timestamp: marcacao.timestamp_servidor,
          motivo,
          autor_id: autorId,
          autor_nome: autor.nome,
        },
        cadeia: {
          eloId: resultado.elo.id,
          hashAnterior: resultado.elo.hashAnterior,
          hashAtual: resultado.elo.hashAtual,
        },
        calculo_atualizado: recalculo,
        pendencias_restantes_no_dia: pendenciasRestantes.length,
      });
    } catch (e) {
      console.error('[triagem:ajuste:delete] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // DELETE /api/triagem/decidir
  // ------------------------------------------------------------------------
  roteador.delete('/api/triagem/decidir', sessaoAdmin, exigirAberto, async (req, res) => {
    const q = req.query || {};
    const colaboradorId = Number(q.colaboradorId);
    const data = q.data;

    if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'colaboradorId invalido.');
      return;
    }
    if (!ehDataValida(data)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'data deve estar em YYYY-MM-DD.');
      return;
    }

    try {
      const banco = pegarBanco();
      if (bloqueadoPorFechamento(banco, data, res)) return;

      const r = banco
        .prepare('DELETE FROM status_dia WHERE colaborador_id = ? AND data = ?')
        .run(colaboradorId, data);

      if (r.changes === 0) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Nao havia decisao para este colaborador nesta data.');
        return;
      }

      auditoria.registrar(
        auditoria.TIPOS.AUTORIZACAO_ADMIN,
        { acao: 'triagem_revertida', colaboradorId, data }
      );

      responder(res, 200, { ok: true, revertido: true, colaboradorId, data });
    } catch (e) {
      console.error('[triagem:decidir:delete] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // POST /api/triagem/feriado
  // ------------------------------------------------------------------------
  roteador.post('/api/triagem/feriado', sessaoAdmin, exigirAberto, async (req, res) => {
    const corpo = req.body || {};
    const data = corpo.data;
    const descricao = typeof corpo.descricao === 'string' ? corpo.descricao.trim() : '';
    const confirmadoPor = corpo.confirmadoPor ? Number(corpo.confirmadoPor) : null;

    if (!ehDataValida(data)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'data deve estar em YYYY-MM-DD e ser valida.');
      return;
    }
    if (descricao.length === 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'descricao obrigatoria.');
      return;
    }

    try {
      const banco = pegarBanco();
      if (bloqueadoPorFechamento(banco, data, res)) return;

      const jaExiste = banco
        .prepare('SELECT id FROM feriado WHERE data = ?')
        .get(data);
      if (jaExiste) {
        erro(res, 409, 'FERIADO_JA_EXISTE', 'Ja existe feriado cadastrado nesta data.');
        return;
      }

      emTransacao((b) => {
        b.prepare(
          `INSERT INTO feriado (data, descricao, origem, confirmado_por)
           VALUES (?, ?, 'triagem', ?)`
        ).run(data, descricao, confirmadoPor);

        auditoria.registrarCom(
          b,
          auditoria.TIPOS.AUTORIZACAO_ADMIN,
          { acao: 'feriado_confirmado', data, descricao },
          confirmadoPor
        );
      });

      const restantes = triagem.pendenciasDaData(banco, data);

      responder(res, 201, {
        ok: true,
        feriado: { data, descricao, origem: 'triagem' },
        pendencias_restantes_na_data: restantes.length,
      });
    } catch (e) {
      console.error('[triagem:feriado] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // DELETE /api/triagem/feriado?data=YYYY-MM-DD
  // ------------------------------------------------------------------------
  roteador.delete('/api/triagem/feriado', sessaoAdmin, exigirAberto, async (req, res) => {
    const q = req.query || {};
    const data = q.data;

    if (!ehDataValida(data)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'data deve estar em YYYY-MM-DD.');
      return;
    }

    try {
      const banco = pegarBanco();
      if (bloqueadoPorFechamento(banco, data, res)) return;

      const r = banco.prepare('DELETE FROM feriado WHERE data = ?').run(data);

      if (r.changes === 0) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Nao havia feriado nesta data.');
        return;
      }

      auditoria.registrar(
        auditoria.TIPOS.AUTORIZACAO_ADMIN,
        { acao: 'feriado_removido', data }
      );

      responder(res, 200, { ok: true, removido: true, data });
    } catch (e) {
      console.error('[triagem:feriado:delete] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });
}

/**
 * HH:MM de um timestamp 'YYYY-MM-DD HH:MM:SS'. Usado nas respostas da rota de
 * correcao, onde o cliente precisa ver os dois horarios lado a lado.
 */
function horarioDeTexto(timestamp) {
  if (typeof timestamp !== 'string' || timestamp.length < 16) return '--:--';
  return timestamp.slice(11, 16);
}

module.exports = {
  registrarRotasTriagem,

  // Constantes de dominio das rotas
  STATUS_BANCO,
  STATUS_EXIGEM_MOTIVO,
  TIPOS_MARCACAO,
  DISPOSITIVO_AJUSTE,
  CAMPOS_AJUSTE,
  ORDEM_CICLO,
  SQL_HORARIO_VIGENTE,

  // Utilitarios de periodo (reexportados do util/periodo.js)
  intervaloDoMes,
  limitarAoDiaEncerrado,
  limitarAoDiaAtual,
  tetoDoPeriodo,
  ontem,
  hoje,
  ehDataValida,

  // Funcoes de consulta
  decisoesDoPeriodo,
  ajustesDoPeriodo,
  marcacoesDoDia,
  recalcularDia,

  // Etapa 16
  validarOrdemCiclo,
  horarioDeTexto,

  // Bloqueio de periodo fechado (Etapa 12)
  exigirPeriodoAberto,
  bloqueioPeriodoFechado,
  lerDataDaRequisicao,
};