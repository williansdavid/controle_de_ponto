// ============================================================================
// Monta os dados do espelho de ponto
//
// Recebe banco + mes + lista de colaboradores e devolve a estrutura pronta
// para o gerador de PDF. Nao desenha nada: separa dados de apresentacao.
//
// Reusa montarDia e calcularPeriodo do rotas-calculo.js para nao duplicar
// a regra de precedencia ja testada na Etapa 4.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v4 (18/11/2026, Etapa 16.1) — DETALHE DO AJUSTE DE HORARIO
//
// PROBLEMA: a v3 levava ate a camada de apresentacao apenas QUAIS tipos foram
// ajustados (horarios_ajustados: ['saida']). O PDF precisa mais: precisa do
// horario ORIGINAL, do horario corrigido, de quem ajustou e de por que.
//
// Sem isso o rodape do documento so poderia dizer "houve ajuste", e a Etapa 13
// ja ensinou que informar que existe correcao sem dizer qual e pior que nao
// informar — o colaborador questiona o documento inteiro.
//
// O QUE A v4 ACRESCENTA
//   - por dia: ajustes_horario = [{ tipo, de, para, autor, motivo }]
//   - por colaborador: ajustes.lista, achatada e ordenada por data, pronta
//     para o rodape do PDF
//
// DE ONDE VEM O DADO: marcacao.timestamp_servidor (o fato), timestamp_ajustado
// (a correcao), ajustado_por (autor, resolvido por LEFT JOIN em colaborador) e
// motivo_ajuste.
//
// POR QUE O LEFT JOIN E NA TABELA SEM ALIAS: para reaproveitar a constante
// SQL_HORARIO_VIGENTE de rotas-calculo.js, que e escrita sem prefixo de alias.
// Colaborador nao tem coluna timestamp_ajustado nem timestamp_servidor, logo
// nao ha ambiguidade. A unica qualificacao necessaria e marcacao.id no
// ORDER BY, porque as duas tabelas tem coluna id.
//
// COMPATIBILIDADE: horarios_ajustados e tem_ajuste continuam existindo,
// derivados da lista nova. Nenhum consumidor anterior quebra.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v3 (18/11/2026, Etapa 16) — HORARIO VIGENTE NO DOCUMENTO
//
// O DEFEITO QUE ISTO CORRIGIU, E POR QUE ERA O PIOR DO PROJETO
//
// Este arquivo tinha consulta PROPRIA de marcacao:
//
//     SELECT tipo, timestamp_servidor FROM marcacao
//
// e horariosPorTipo lia horarioDe(m.timestamp_servidor).
//
// Sem mudar isso, o calculo do dia passaria a usar o horario corrigido e o PDF
// continuaria imprimindo o horario bruto. O colaborador assinaria um documento
// divergente do numero que o sistema apura — e o PDF e a peca que vale como
// prova.
//
// ---------------------------------------------------------------------------
// v2 (12/11/2026) — DUAS CORRECOES DE CONTEUDO EXPOSAS PELA LEITURA DO PDF
//
// 1. ROTULO_STATUS SEM 'nao_iniciado'
//    A coluna Situacao imprimia a chave CRUA nos dias anteriores a primeira
//    marcacao. 'nao_iniciado' NAO e 'Pendente': pendente e dia que comecou e
//    nao fechou; nao iniciado e dia fora do periodo de contagem.
//
// 2. CONTAGEM DE PENDENCIAS INCLUIA DIAS FUTUROS
//    A Carla aparecia com "14 pendencia(s)" num mes em que o backlog real era 3.
//    Um espelho com contagem inflada e pior que um espelho sem contagem: o
//    colaborador reconhece o erro e questiona o documento inteiro.
//    CORRECAO: pendencia so conta em dia ENCERRADO.
//
// ---------------------------------------------------------------------------
// v1 — versao inicial (Etapa 6)
// ============================================================================

const calculo = require('./calculo.js');
const ponto = require('./ponto.js');
const {
  montarDia,
  listarDatas,
  intervaloDoMes,
  SQL_HORARIO_VIGENTE,
} = require('../rotas/rotas-calculo.js');

const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];

const ROTULO_STATUS = {
  ok: 'Ok',
  pendente: 'Pendente',
  feriado: 'Feriado',
  folga: 'Folga',
  folga_nao_programada: 'Folga',
  falta_justificada: 'Falta just.',
  falta_injustificada: 'Falta',
  ajustado: 'Ajustado',
  ausente: 'Ausente',
  nao_iniciado: 'Nao iniciado',
};

/**
 * Dia da semana abreviado de uma data YYYY-MM-DD.
 */
function diaSemana(data) {
  const [a, m, d] = data.split('-').map(Number);
  return DIAS_SEMANA[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}

/**
 * Formata minutos em HH:MM. Aceita negativo.
 */
function formatarMinutos(minutos) {
  if (minutos === null || minutos === undefined || !Number.isFinite(minutos)) return '--:--';
  const sinal = minutos < 0 ? '-' : '';
  const abs = Math.abs(minutos);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sinal}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Extrai o horario HH:MM de um timestamp do banco.
 */
function horarioDe(timestamp) {
  if (typeof timestamp !== 'string' || timestamp.length < 16) return '--:--';
  return timestamp.slice(11, 16);
}

/**
 * Horarios de cada tipo numa lista de marcacoes.
 *
 * Le o HORARIO VIGENTE. Cada marcacao precisa trazer timestamp_vigente
 * (calculado no SELECT) ou, na falta dele, timestamp_ajustado. O fallback para
 * timestamp_servidor existe para qualquer chamador que monte o array na mao.
 *
 * Devolve { horarios, ajustados } — 'ajustados' e a lista de tipos corrigidos.
 */
function horariosPorTipo(marcacoes) {
  const horarios = { entrada: null, saida_almoco: null, retorno_almoco: null, saida: null };
  const ajustados = [];

  for (const m of marcacoes || []) {
    if (!m || !(m.tipo in horarios)) continue;
    if (horarios[m.tipo] !== null) continue;

    const vigente = m.timestamp_vigente || m.timestamp_ajustado || m.timestamp_servidor;
    horarios[m.tipo] = horarioDe(vigente);

    if (m.timestamp_ajustado) ajustados.push(m.tipo);
  }

  return { horarios, ajustados };
}

/**
 * Data local do sistema em YYYY-MM-DD.
 *
 * NAO usa toISOString(): ele devolve UTC, e as 21h de Brasilia ja e o dia
 * seguinte em UTC. A comparacao de "hoje" tem que ser a data LOCAL, senao o
 * contador de pendencias erra por um dia em todo fim de expediente.
 */
function dataLocalHoje() {
  const d = new Date();
  return (
    `${d.getFullYear()}-` +
    `${String(d.getMonth() + 1).padStart(2, '0')}-` +
    `${String(d.getDate()).padStart(2, '0')}`
  );
}

/**
 * Calcula a linha de um dia para o espelho.
 *
 * v4: o SELECT traz ajustado_por e motivo_ajuste, e resolve o nome do autor por
 * LEFT JOIN. E daqui que sai o detalhe "de -> para" impresso no rodape.
 */
function montarLinhaDia(banco, colaboradorId, data) {
  const calculoDia = montarDia(banco, colaboradorId, data);

  const marcacoes = banco
    .prepare(
      `SELECT tipo,
              timestamp_servidor,
              timestamp_ajustado,
              ajustado_por,
              motivo_ajuste,
              ${SQL_HORARIO_VIGENTE} AS timestamp_vigente,
              a.nome AS ajustado_por_nome
         FROM marcacao
         LEFT JOIN colaborador a ON a.id = marcacao.ajustado_por
        WHERE marcacao.colaborador_id = ?
          AND substr(timestamp_servidor, 1, 10) = ?
          AND cancelada_em IS NULL
        ORDER BY ${SQL_HORARIO_VIGENTE}, marcacao.id`
    )
    .all(colaboradorId, data);

  const { horarios, ajustados } = horariosPorTipo(marcacoes);

  // v4 — detalhe de cada correcao, para o rodape do PDF.
  const ajustesHorario = [];
  for (const m of marcacoes) {
    if (!m.timestamp_ajustado) continue;
    ajustesHorario.push({
      tipo: m.tipo,
      de: horarioDe(m.timestamp_servidor),
      para: horarioDe(m.timestamp_ajustado),
      autor: m.ajustado_por_nome || null,
      motivo: m.motivo_ajuste || null,
    });
  }

  const statusBruto = calculoDia.status;
  const rotulo = ROTULO_STATUS[statusBruto] || statusBruto;

  let intervalo = null;
  if (calculoDia.detalhe) {
    const d = calculoDia.detalhe;
    intervalo = typeof d.intervalo_min === 'number'
      ? d.intervalo_min
      : (typeof d.intervaloMinutos === 'number' ? d.intervaloMinutos : null);
  }

  return {
    data,
    dia_semana: diaSemana(data),
    entrada: horarios.entrada,
    saida_almoco: horarios.saida_almoco,
    retorno_almoco: horarios.retorno_almoco,
    saida: horarios.saida,
    horarios_ajustados: ajustados,
    tem_ajuste: ajustados.length > 0,
    ajustes_horario: ajustesHorario,
    intervalo_min: intervalo,
    previsto_min: calculoDia.previsto_min,
    realizado_min: calculoDia.realizado_min,
    saldo_min: calculoDia.saldo_min,
    status: statusBruto,
    status_rotulo: rotulo,
    pendente: calculoDia.status === calculo.STATUS.PENDENTE,
    motivo: calculoDia.motivo || null,
  };
}

/**
 * Monta o espelho completo de um colaborador.
 */
function montarEspelhoColaborador(banco, colaboradorId, mes) {
  const colaborador = banco
    .prepare('SELECT id, nome, cargo, matricula FROM colaborador WHERE id = ?')
    .get(colaboradorId);
  if (!colaborador) return null;

  const { de, ate } = intervaloDoMes(mes);
  const datas = listarDatas(de, ate);
  const dias = datas.map((d) => montarLinhaDia(banco, colaboradorId, d));

  const calculaveis = dias.filter((d) => d.status !== 'folga' && d.status !== 'feriado');

  const { totais } = calculo.calcularPeriodo(
    dias.map((d) => ({
      status: d.status,
      previsto_min: d.previsto_min,
      realizado_min: d.realizado_min,
      saldo_min: d.saldo_min,
      motivo: d.motivo,
    }))
  );

  // v2 — pendencia so conta em dia ENCERRADO (anterior a hoje).
  const hoje = dataLocalHoje();
  const pendencias = dias.filter((d) => d.pendente && d.data < hoje);

  // v4 — lista achatada e ordenada por data, pronta para o rodape do PDF.
  const listaAjustes = [];
  for (const dia of dias) {
    for (const ajuste of dia.ajustes_horario) {
      listaAjustes.push({
        data: dia.data,
        tipo: ajuste.tipo,
        de: ajuste.de,
        para: ajuste.para,
        autor: ajuste.autor,
        motivo: ajuste.motivo,
      });
    }
  }
  listaAjustes.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));

  return {
    colaborador,
    mes,
    intervalo: { de, ate },
    dias,
    pendencias,
    ajustes: {
      dias: dias.filter((d) => d.tem_ajuste).length,
      tipos: listaAjustes.length,
      lista: listaAjustes,
    },
    totais: {
      dias_uteis: calculaveis.length,
      dias_trabalhados: dias.filter((d) => d.status === 'ok').length,
      pendencias: pendencias.length,
      previsto_min: totais.previsto_min,
      realizado_min: totais.realizado_min,
      saldo_min: totais.saldo_min,
    },
  };
}

/**
 * Monta o espelho de varios colaboradores + resumo consolidado.
 */
function montarEspelho(banco, mes, colaboradorIds) {
  const espelhos = [];
  for (const id of colaboradorIds) {
    const e = montarEspelhoColaborador(banco, id, mes);
    if (e) espelhos.push(e);
  }

  const resumo = {
    colaboradores: espelhos.length,
    pendencias: espelhos.reduce((s, e) => s + e.totais.pendencias, 0),
    previsto_min: espelhos.reduce((s, e) => s + (e.totais.previsto_min || 0), 0),
    realizado_min: espelhos.reduce((s, e) => s + (e.totais.realizado_min || 0), 0),
    saldo_min: espelhos.reduce((s, e) => s + (e.totais.saldo_min || 0), 0),
    ajustes_dias: espelhos.reduce((s, e) => s + e.ajustes.dias, 0),
    ajustes_tipos: espelhos.reduce((s, e) => s + e.ajustes.tipos, 0),
  };

  return { mes, intervalo: intervaloDoMes(mes), espelhos, resumo };
}

module.exports = {
  montarEspelho,
  montarEspelhoColaborador,
  montarLinhaDia,
  formatarMinutos,
  horarioDe,
  horariosPorTipo,
  diaSemana,
  dataLocalHoje,
  ROTULO_STATUS,
  DIAS_SEMANA,
};