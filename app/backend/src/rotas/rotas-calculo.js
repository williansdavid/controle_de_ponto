// ============================================================================
// Rotas de calculo de horas
//
// GET /api/calculo/dia?colaboradorId=X&data=YYYY-MM-DD
//     Calcula um dia. Devolve o calculo E o status_dia registrado, para a
//     tela de triagem poder exibir e alterar sem segunda chamada.
//
// GET /api/calculo/periodo?colaboradorId=X&mes=YYYY-MM[&de=&ate=]
//     Calcula um intervalo. Se 'mes' vier, tem PRECEDENCIA sobre de/ate.
//     Se so 'mes' vier, o intervalo e o mes inteiro.
//     Se so de/ate vierem, o intervalo e livre (maximo 366 dias).
//
// O calculo e sempre derivado: nada e gravado. O status_dia decidido na
// triagem prevalece e nao e recalculado (regra de precedencia do motor).
//
// ---------------------------------------------------------------------------
// ACRESCIMO v4 (18/11/2026, Etapa 16) — HORARIO VIGENTE
//
// PROBLEMA: montarDia selecionava apenas 'tipo, timestamp_servidor'. Uma
// marcacao com horario corrigido pelo administrador nao chegava ao motor com
// o dado da correcao, e o calculo continuaria usando o horario bruto — ou
// seja, a correcao nao teria efeito nenhum.
//
// CORRECAO: o SELECT passou a trazer timestamp_ajustado, e a ordenacao usa o
// vigente. O motor (dominio/calculo.js v3) le o vigente via horarioVigente().
//
// POR QUE A ORDENACAO TAMBEM MUDOU: se uma correcao inverte a sequencia
// registrada (18:05 -> 17:00 quando ja existe uma batida as 17:30), a ordem
// por timestamp_servidor mostraria as batidas fora de ordem cronologica. A
// ordem por vigente e a ordem que o usuario ve e que o dia realmente teve.
// Duplicidade de tipo e impedida pela rota de ajuste (MARCACAO_JA_EXISTE),
// entao a troca de ordenacao nao altera qual registro vence num empate.
//
// SQL_HORARIO_VIGENTE fica AQUI, e nao em dominio/ponto.js, por uma razao
// pratica: espelho.js ja importa montarDia deste modulo. Colocar a constante
// aqui permite que os dois a compartilhem sem uma dependencia nova e sem
// reescrever ponto.js para uma linha. O trade-off e que a constante mora na
// camada de rota; se um dia houver VIEW marcacao_vigente (candidata do
// roadmap), ela desaparece e os SELECTs passam a ler a view.
//
// ---------------------------------------------------------------------------
// CORRECAO v3 (11/11/2026) — INICIO DA CONTAGEM NA ROTA
//
// REGRA DE PRODUTO (decidida em 09/11/2026): a PRIMEIRA MARCACAO de um
// colaborador define o inicio da contagem de ponto dele. Antes dessa data
// nao ha relacao de trabalho a apurar.
//
// O motor (dominio/calculo.js v2) ja implementa isso: aceita
// `inicioContagem` e devolve status 'nao_iniciado' quando a data e
// anterior. A triagem (dominio/triagem.js) tambem ja respeita a regra.
//
// ESTA ROTA NAO PASSAVA O PARAMETRO. Consequencia concreta:
//
//   colaborador admitido em 15/11, primeira marcacao em 15/11
//     GET /api/triagem/pendencias  -> nao lista 03/11  (correto)
//     GET /api/calculo/periodo     -> 03/11 = 'pendente', motivo
//                                     'sem_marcacao'      (ERRADO)
//
// Duas verdades sobre o mesmo dia, e a tela de dashboard mostraria faltas
// que a triagem diz que nao existem. Alem disso, 'previsto_min' dos dias
// 1 a 14 somava para um colaborador que ainda nao tinha vinculo.
//
// CORRECAO: `inicioContagem` e resolvido UMA VEZ por requisicao (consulta
// agregada, nao uma por dia) e repassado a montarDia. A funcao aceita o
// valor como parametro opcional para nao quebrar chamadores existentes.
//
// COMPATIBILIDADE: quando o colaborador tem marcacao, tudo passa a contar
// do primeiro dia — que e o comportamento correto. Quando nao tem nenhuma
// marcacao, `inicioContagem` e null e o motor preserva o comportamento
// anterior (avalia escala normalmente). Nenhum teste existente muda: os 93
// do testar-calculo.js usam colaboradores do seed, todos com marcacao.
//
// ---------------------------------------------------------------------------
// HISTORICO:
//   v2  RE_MES aceitava mes 13..99. Regex limitado a 01..12 e
//       intervaloDoMes passou a validar antes de calcular.
//   v3  inicioContagem repassado ao motor. Ver bloco acima.
//   v4  timestamp_ajustado selecionado; ordenacao pelo horario vigente.
// ============================================================================

const calculo = require('../dominio/calculo.js');
const escala = require('../dominio/escala.js');
const ponto = require('../dominio/ponto.js');
const { obterBanco } = require('../config/banco.js');

const { exigirSessaoAdmin } = require('../middleware/autenticacao.js');
/**
 * Expressao SQL do horario vigente de uma marcacao (Etapa 16).
 *
 * FONTE UNICA. Quem precisar do horario de uma marcacao em SQL concatena
 * esta constante em vez de escrever o COALESCE de novo. Duas copias do
 * mesmo COALESCE divergem no dia em que uma for corrigida — e o defeito
 * apareceria so em dia ajustado, que e o pior tipo.
 *
 * Os SELECTs que usam esta constante nao podem ter alias na tabela
 * 'marcacao', ou o COALESCE falha por coluna ambigua.
 */
const SQL_HORARIO_VIGENTE = 'COALESCE(timestamp_ajustado, timestamp_servidor)';

const MAXIMO_DIAS_PERIODO = 366;

function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(corpo));
}

function erro(res, status, codigo, mensagem) {
  responder(res, status, { ok: false, erro: codigo, mensagem });
}

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
// Mes estrito: 01 a 12. O regex anterior aceitava 13..99.
const RE_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;

function ehDataValida(texto) {
  if (typeof texto !== 'string' || !RE_DATA.test(texto)) return false;
  const [a, m, d] = texto.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Lista as datas de um intervalo YYYY-MM-DD, inclusivo.
 */
function listarDatas(de, ate) {
  const datas = [];
  const atual = new Date(de + 'T00:00:00Z');
  const fim = new Date(ate + 'T00:00:00Z');
  while (atual <= fim) {
    const a = atual.getUTCFullYear();
    const m = String(atual.getUTCMonth() + 1).padStart(2, '0');
    const d = String(atual.getUTCDate()).padStart(2, '0');
    datas.push(`${a}-${m}-${d}`);
    atual.setUTCDate(atual.getUTCDate() + 1);
  }
  return datas;
}

/**
 * Primeiro e ultimo dia de um mes YYYY-MM.
 * Retorna null se o mes for invalido. Validacao redundante com o regex de
 * proposito: funcao pura nao deve confiar que o chamador validou.
 */
function intervaloDoMes(mes) {
  if (typeof mes !== 'string' || !RE_MES.test(mes)) return null;
  const [ano, m] = mes.split('-').map(Number);
  if (m < 1 || m > 12) return null;
  const ultimoDia = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  if (!Number.isFinite(ultimoDia) || ultimoDia < 28 || ultimoDia > 31) return null;
  return {
    de: `${mes}-01`,
    ate: `${mes}-${String(ultimoDia).padStart(2, '0')}`,
  };
}

/**
 * Data da PRIMEIRA marcacao ativa de um colaborador, ou null.
 *
 * REGRA (09/11/2026): a primeira marcacao define o inicio da contagem.
 * Marcacao cancelada nao conta.
 *
 * Uma consulta INDEXADA por colaborador_id — nao e varredura da tabela.
 * Em periodo, e chamada UMA vez e o valor e repassado a todos os dias.
 *
 * ATENCAO (Etapa 16): o MIN continua em timestamp_servidor de proposito. O
 * inicio da contagem e fato historico: corrigir um horario nao muda o dia em
 * que o colaborador comecou a trabalhar. E, alem disso, a correcao nunca
 * muda o dia — o CHECK do schema exige mesmo dia.
 */
function inicioContagemDe(banco, colaboradorId) {
  const linha = banco
    .prepare(
      `SELECT MIN(substr(timestamp_servidor, 1, 10)) AS inicio
         FROM marcacao
        WHERE colaborador_id = ?
          AND cancelada_em IS NULL`
    )
    .get(colaboradorId);
  return linha && linha.inicio ? linha.inicio : null;
}

/**
 * Monta o payload de calculo de um dia, consultando banco.
 *
 * inicioContagem: 'YYYY-MM-DD' ou null. Quando omitido, e consultado aqui
 * (uso em chamada avulsa). Em periodo, SEMPRE repasse o valor ja resolvido
 * para evitar uma consulta por dia.
 */
function montarDia(banco, colaboradorId, data, inicioContagem) {
  const resolucao = escala.resolver(banco, colaboradorId, data);

  // Etapa 16: timestamp_ajustado entra no SELECT. Sem ele, o motor nao tem
  // como saber que o horario foi corrigido — e a correcao nao teria efeito.
  const marcacoes = banco
    .prepare(
      `SELECT tipo, timestamp_servidor, timestamp_ajustado,
              ${SQL_HORARIO_VIGENTE} AS timestamp_vigente
         FROM marcacao
        WHERE colaborador_id = ?
          AND substr(timestamp_servidor, 1, 10) = ?
          AND cancelada_em IS NULL
        ORDER BY timestamp_vigente, id`
    )
    .all(colaboradorId, data);

  const statusDia = banco
    .prepare(
      `SELECT status, motivo, decidido_por, decidido_em
         FROM status_dia
        WHERE colaborador_id = ? AND data = ?`
    )
    .get(colaboradorId, data) || null;

  const feriado = banco
    .prepare('SELECT data, descricao, origem FROM feriado WHERE data = ?')
    .get(data) || null;

  // Resolucao tardia: mantem a assinatura antiga funcionando.
  const inicio = inicioContagem !== undefined
    ? inicioContagem
    : inicioContagemDe(banco, colaboradorId);

  return calculo.calcularDia({
    data,
    escala: resolucao.encontrada ? resolucao.escala : null,
    marcacoes,
    statusDia,
    feriado,
    inicioContagem: inicio,
  });
}

function registrarRotasCalculo(roteador, obterBancoFn) {
  const sessaoAdmin = exigirSessaoAdmin(obterBancoFn);

  const pegarBanco = obterBancoFn || obterBanco;

  // ------------------------------------------------------------------------
  // GET /api/calculo/dia
  // ------------------------------------------------------------------------
  roteador.get('/api/calculo/dia', sessaoAdmin, async (req, res) => {
    const colaboradorId = Number(req.query && req.query.colaboradorId);
    const data = (req.query && req.query.data) || ponto.dataLocal();

    if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Colaborador invalido.');
      return;
    }
    if (!ehDataValida(data)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Data deve estar em YYYY-MM-DD e ser valida.');
      return;
    }

    try {
      const banco = pegarBanco();
      const colaborador = banco
        .prepare('SELECT id, nome FROM colaborador WHERE id = ?')
        .get(colaboradorId);
      if (!colaborador) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado.');
        return;
      }

      const inicioContagem = inicioContagemDe(banco, colaboradorId);
      const resultado = montarDia(banco, colaboradorId, data, inicioContagem);

      const statusDia = banco
        .prepare(
          `SELECT status, motivo, decidido_por, decidido_em
             FROM status_dia
            WHERE colaborador_id = ? AND data = ?`
        )
        .get(colaboradorId, data) || null;

      // Etapa 16: horarios SERVIDOR e VIGENTE lado a lado. A tela precisa dos
      // dois para mostrar a diferenca quando houver correcao, em vez de
      // esconder que o horario foi ajustado.
      const marcacoesDoDia = banco
        .prepare(
          `SELECT id, tipo, timestamp_servidor, timestamp_ajustado,
                  ${SQL_HORARIO_VIGENTE} AS timestamp_vigente
             FROM marcacao
            WHERE colaborador_id = ?
              AND substr(timestamp_servidor, 1, 10) = ?
              AND cancelada_em IS NULL
            ORDER BY timestamp_vigente, id`
        )
        .all(colaboradorId, data)
        .map((m) => ({
          id: m.id,
          tipo: m.tipo,
          horario_servidor: String(m.timestamp_servidor).slice(11, 16),
          horario_vigente: String(m.timestamp_vigente).slice(11, 16),
          ajustado: Boolean(m.timestamp_ajustado),
          timestamp_servidor: m.timestamp_servidor,
          timestamp_ajustado: m.timestamp_ajustado,
        }));

      responder(res, 200, {
        ok: true,
        colaborador: { id: colaborador.id, nome: colaborador.nome },
        calculo: resultado,
        status_dia: statusDia,
        marcacoes: marcacoesDoDia,
        pode_decidir: resultado.status === calculo.STATUS.PENDENTE,
        // Transparencia: a tela precisa saber desde quando este colaborador
        // tem vinculo, para explicar dias 'nao_iniciado' ao administrador.
        inicio_contagem: inicioContagem,
      });
    } catch (e) {
      console.error('[calculo:dia] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // GET /api/calculo/periodo
  // ------------------------------------------------------------------------
  roteador.get('/api/calculo/periodo', sessaoAdmin, async (req, res) => {
    const colaboradorId = Number(req.query && req.query.colaboradorId);
    const mes = req.query && req.query.mes;
    const deBruto = req.query && req.query.de;
    const ateBruto = req.query && req.query.ate;

    if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Colaborador invalido.');
      return;
    }

    let de;
    let ate;
    let origemIntervalo;

    // 'mes' tem PRECEDENCIA sobre de/ate
    if (mes) {
      const intervalo = intervaloDoMes(mes);
      if (!intervalo) {
        erro(res, 400, 'DADOS_INVALIDOS', 'Mes deve estar em YYYY-MM, com mes entre 01 e 12.');
        return;
      }
      de = intervalo.de;
      ate = intervalo.ate;
      origemIntervalo = 'mes';
    } else if (deBruto || ateBruto) {
      if (!deBruto || !ateBruto) {
        erro(res, 400, 'DADOS_INVALIDOS', 'Informe de e ate juntos, ou use mes.');
        return;
      }
      if (!ehDataValida(deBruto) || !ehDataValida(ateBruto)) {
        erro(res, 400, 'DADOS_INVALIDOS', 'Datas devem estar em YYYY-MM-DD e serem validas.');
        return;
      }
      if (deBruto > ateBruto) {
        erro(res, 400, 'DADOS_INVALIDOS', 'A data inicial nao pode ser posterior a final.');
        return;
      }
      de = deBruto;
      ate = ateBruto;
      origemIntervalo = 'intervalo';
    } else {
      erro(res, 400, 'DADOS_INVALIDOS', 'Informe mes, ou de e ate.');
      return;
    }

    try {
      const banco = pegarBanco();
      const colaborador = banco
        .prepare('SELECT id, nome FROM colaborador WHERE id = ?')
        .get(colaboradorId);
      if (!colaborador) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado.');
        return;
      }

      const datas = listarDatas(de, ate);
      if (datas.length > MAXIMO_DIAS_PERIODO) {
        erro(res, 400, 'PERIODO_MUITO_LONGO',
          `O periodo pedido tem ${datas.length} dias. O maximo e ${MAXIMO_DIAS_PERIODO}.`);
        return;
      }

      // UMA consulta para o periodo inteiro.
      const inicioContagem = inicioContagemDe(banco, colaboradorId);
      const dias = datas.map((data) =>
        montarDia(banco, colaboradorId, data, inicioContagem)
      );

      const { totais } = calculo.calcularPeriodo(dias);

      responder(res, 200, {
        ok: true,
        colaborador: { id: colaborador.id, nome: colaborador.nome },
        intervalo: { de, ate, dias: datas.length, origem: origemIntervalo },
        inicio_contagem: inicioContagem,
        dias,
        totais,
      });
    } catch (e) {
      console.error('[calculo:periodo] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });
}

module.exports = {
  registrarRotasCalculo,
  montarDia,
  inicioContagemDe,
  listarDatas,
  intervaloDoMes,
  ehDataValida,
  RE_MES,
  SQL_HORARIO_VIGENTE,
};