// ============================================================================
// Motor de calculo de horas por dia
//
// Funcao pura: recebe escala resolvida, marcacoes e status decidido,
// devolve previsto, realizado, saldo, status e motivo. Sem banco, sem HTTP.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v3 (18/11/2026, Etapa 16) — HORARIO VIGENTE
//
// PROBLEMA: o operador esquece de bater o ponto e bate depois. A batida fica
// com o instante em que ele encostou no sistema, e o motor apura saldo que
// nao existiu.
//
// SOLUCAO: cada marcacao pode carregar timestamp_ajustado, preenchido pelo
// administrador. Este modulo le SEMPRE o horario vigente — timestamp_ajustado
// quando existe, timestamp_servidor quando nao.
//
// COMPATIBILIDADE: a funcao horarioVigente() devolve timestamp_servidor
// quando timestamp_ajustado e ausente ou invalido. As 98 verificacoes da
// testar-calculo montam marcacoes falsas so com timestamp_servidor e
// continuam passando sem nenhuma alteracao.
//
// O QUE NAO MUDOU, E NAO PODE MUDAR: o dia. timestamp_ajustado e sempre do
// MESMO DIA de timestamp_servidor — o CHECK do schema garante, e a rota
// valida antes. Por isso toda comparacao por data continua correta lendo
// qualquer um dos dois campos.
// ---------------------------------------------------------------------------
// ACRESCIMO v2 (09/11/2026) — INICIO DA CONTAGEM
//
// REGRA DE PRODUTO (decidida em 09/11/2026): a PRIMEIRA MARCACAO de um
// colaborador define o inicio da contagem de ponto dele. Antes dessa data
// nao existe relacao de trabalho a apurar, entao o dia NAO e pendencia e
// NAO e falta.
//
// MOTIVO: um colaborador admitido no dia 15 nao pode ter os dias 1 a 14
// virando falta. O sistema nao inventa passado.
//
// COMO ISSO ENTRA AQUI: este modulo e PURO, nao acessa o banco. Quem sabe a
// primeira marcacao e a triagem (ou qualquer chamador). O valor chega como
// parametro `inicioContagem` ('YYYY-MM-DD') ou null.
//
// COMPATIBILIDADE: quando `inicioContagem` e null ou ausente, o
// comportamento e EXATAMENTE o anterior. Os 93 testes existentes nao mudam.
//
// PRECEDENCIA ATUALIZADA (da mais forte para a mais fraca):
//   0. data anterior ao inicio da contagem  -> 'nao_iniciado', sem saldo
//   1. status_dia decidido pelo administrador -> prevalece, nao recalcula
//   2. feriado cadastrado na data            -> 'feriado', saldo 0
//   3. sem escala resolvida                  -> 'folga', saldo 0
//   4. ciclo incompleto                      -> 'pendente', minutos null
//   5. ciclo completo                        -> calcula com tolerancia
//
// NOTA SOBRE A PRECEDENCIA 0: ela vem ANTES da decisao do administrador de
// proposito. Se o dia e anterior ao inicio da contagem, nem deveria ter
// chegado a triagem. Se chegou (dado legado), a decisao sobrevive, porque
// apagar uma decisao registrada seria pior do que exibir um dia decidido
// num periodo que nao conta. Por isso a condicao abaixo tambem exige que
// NAO haja statusDia decidido.
//
// REGRA DE TOLERANCIA (decidida: 5 minutos como LIMIAR, nao desconto):
//   |diferenca| <= 5 min  -> absorvida, saldo 0, status 'ok'
//   diferenca >  5 min    -> conta INTEGRALMENTE (6 min extras = saldo +6)
//   diferenca < -5 min    -> conta INTEGRALMENTE (8 min a menos = saldo -8)
//
// REGRA DE PENDENCIA (decidida: dia incompleto nao e calculado):
//   ciclo incompleto -> status 'pendente', minutos null
//   O administrador decide na triagem (Etapa 5). O motor nao inventa.
// ============================================================================

const TOLERANCIA_MIN = 5;
const CICLO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

const STATUS = {
  OK: 'ok',
  PENDENTE: 'pendente',
  FERIADO: 'feriado',
  FOLGA: 'folga',
  FALTA_JUSTIFICADA: 'falta_justificada',
  FALTA_INJUSTIFICADA: 'falta_injustificada',
  AJUSTADO: 'ajustado',
  NAO_INICIADO: 'nao_iniciado',
};

const STATUS_DECIDIDOS = new Set([
  STATUS.FERIADO,
  STATUS.FOLGA,
  STATUS.FALTA_JUSTIFICADA,
  STATUS.FALTA_INJUSTIFICADA,
  STATUS.AJUSTADO,
]);

/**
 * Horario vigente de uma marcacao (Etapa 16).
 *
 * Devolve timestamp_ajustado quando presente e valido; caso contrario
 * timestamp_servidor. Uma marcacao sem nenhum dos dois devolve null.
 *
 * EXPORTADA de proposito: as rotas e o espelho precisam do MESMO criterio.
 * Duas implementacoes de "qual horario vale" divergem no dia em que uma for
 * corrigida.
 */
function horarioVigente(marcacao) {
  if (!marcacao || typeof marcacao !== 'object') return null;
  const ajustado = marcacao.timestamp_ajustado;
  if (typeof ajustado === 'string' && ajustado.length >= 19) return ajustado;
  const servidor = marcacao.timestamp_servidor;
  if (typeof servidor === 'string' && servidor.length >= 19) return servidor;
  return null;
}

function horaEmMinutos(hora) {
  if (typeof hora !== 'string') return null;
  const partes = hora.split(':');
  if (partes.length < 2) return null;
  const h = Number(partes[0]);
  const m = Number(partes[1]);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  return h * 60 + m;
}

function timestampEmMinutos(timestamp) {
  if (typeof timestamp !== 'string' || timestamp.length < 19) return null;
  const data = timestamp.slice(0, 10);
  const hora = timestamp.slice(11, 19);
  const minutos = horaEmMinutos(hora);
  if (minutos === null) return null;
  return { data, minutos };
}

function minutosPrevistos(escala) {
  if (!escala) return null;
  if (typeof escala.carga_liquida_min === 'number') return escala.carga_liquida_min;
  const entrada = horaEmMinutos(escala.hora_entrada);
  const saidaAlmoco = horaEmMinutos(escala.hora_saida_almoco);
  const retornoAlmoco = horaEmMinutos(escala.hora_retorno_almoco);
  const saida = horaEmMinutos(escala.hora_saida);
  if ([entrada, saidaAlmoco, retornoAlmoco, saida].some((v) => v === null)) return null;
  const manha = Math.max(0, saidaAlmoco - entrada);
  const tarde = Math.max(0, saida - retornoAlmoco);
  return manha + tarde;
}

/**
 * Minutos trabalhados no dia.
 *
 * ETAPA 16: le o HORARIO VIGENTE, nao timestamp_servidor. E o unico ponto do
 * motor que precisa saber da correcao — o resto do dia (escala, feriado,
 * decisao) nao depende de horario.
 */
function minutosTrabalhados(marcacoes, data) {
  const porTipo = {};
  for (const m of marcacoes) {
    const t = timestampEmMinutos(horarioVigente(m));
    if (!t || t.data !== data) continue;
    if (!(m.tipo in porTipo)) porTipo[m.tipo] = t.minutos;
  }
  if (CICLO.some((tipo) => !(tipo in porTipo))) return null;
  const manha = porTipo.saida_almoco - porTipo.entrada;
  const tarde = porTipo.saida - porTipo.retorno_almoco;
  if (manha < 0 || tarde < 0) return null;
  return {
    manha,
    tarde,
    total: manha + tarde,
    horarios: {
      entrada: formatarMinutos(porTipo.entrada),
      saida_almoco: formatarMinutos(porTipo.saida_almoco),
      retorno_almoco: formatarMinutos(porTipo.retorno_almoco),
      saida: formatarMinutos(porTipo.saida),
    },
  };
}

function formatarMinutos(minutos) {
  if (typeof minutos !== 'number') return null;
  const negativo = minutos < 0;
  const abs = Math.abs(minutos);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return (negativo ? '-' : '') +
    String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

function aplicarTolerancia(saldoMinutos, tolerancia = TOLERANCIA_MIN) {
  if (typeof saldoMinutos !== 'number') {
    return { saldo: null, absorvido: false, tolerancia };
  }
  if (Math.abs(saldoMinutos) <= tolerancia) {
    return { saldo: 0, saldo_bruto: saldoMinutos, absorvido: true, tolerancia };
  }
  return { saldo: saldoMinutos, saldo_bruto: saldoMinutos, absorvido: false, tolerancia };
}

/**
 * Verifica se a data e anterior ao inicio da contagem.
 *
 * Comparacao lexicografica e valida para 'YYYY-MM-DD'.
 * Devolve false quando inicioContagem e null/ausente/invalido, para que o
 * comportamento antigo seja preservado.
 */
function antesDoInicioContagem(data, inicioContagem) {
  if (typeof inicioContagem !== 'string' || inicioContagem.length < 10) return false;
  if (typeof data !== 'string' || data.length < 10) return false;
  return data < inicioContagem.slice(0, 10);
}

/**
 * Calcula um dia. Entrada:
 *   {
 *     data: 'YYYY-MM-DD',
 *     escala: objeto da escala resolvida ou null,
 *     marcacoes: array de { tipo, timestamp_servidor, timestamp_ajustado? },
 *     statusDia: objeto de status_dia decidido ou null,
 *     feriado: objeto de feriado ou null,
 *     inicioContagem: 'YYYY-MM-DD' da primeira marcacao, ou null
 *   }
 */
function calcularDia({
  data,
  escala,
  marcacoes = [],
  statusDia = null,
  feriado = null,
  inicioContagem = null,
}) {
  const base = {
    data,
    previsto_min: escala ? minutosPrevistos(escala) : null,
    realizado_min: null,
    saldo_min: null,
    saldo_bruto_min: null,
    tolerancia_min: TOLERANCIA_MIN,
    absorvido: false,
    status: null,
    motivo: null,
    detalhe: {},
  };

  // 1) Decisao do administrador prevalece sobre tudo
  if (statusDia && STATUS_DECIDIDOS.has(statusDia.status)) {
    return {
      ...base,
      status: statusDia.status,
      motivo: statusDia.motivo || 'decidido_na_triagem',
      decidido_por: statusDia.decidido_por || null,
      decidido_em: statusDia.decidido_em || null,
      detalhe: { origem: 'status_dia' },
    };
  }

  // 0) Data anterior ao inicio da contagem: nao ha relacao de trabalho
  //
  // Vem depois da decisao acima porque uma decisao ja registrada nao deve
  // ser mascarada. Vem antes de tudo o mais porque nao faz sentido avaliar
  // escala, falta ou ciclo num periodo que nao conta.
  if (antesDoInicioContagem(data, inicioContagem)) {
    return {
      ...base,
      status: STATUS.NAO_INICIADO,
      motivo: 'antes_do_inicio_da_contagem',
      detalhe: {
        inicio_contagem: inicioContagem.slice(0, 10),
        regra: 'primeira_marcacao_define_o_inicio',
      },
    };
  }

  // 2) Feriado cadastrado
  if (feriado) {
    return {
      ...base,
      status: STATUS.FERIADO,
      motivo: 'feriado_cadastrado',
      detalhe: { descricao: feriado.descricao, origem: feriado.origem },
    };
  }

  // 3) Sem escala: dia nao programado de trabalho
  if (!escala) {
    return {
      ...base,
      status: STATUS.FOLGA,
      motivo: 'sem_escala_para_a_data',
      detalhe: {},
    };
  }

  // Escala de folga explicita
  if (escala.tipo === 'folga') {
    return {
      ...base,
      status: STATUS.FOLGA,
      motivo: 'escala_de_folga',
      detalhe: {},
    };
  }

  // 4) Ciclo incompleto
  //
  // ETAPA 16: a lista de tipos presentes tambem le o horario vigente, para
  // que a marcacao ajustada conte como do dia. Como o dia nunca muda, o
  // filtro por data daria o mesmo resultado — mas ler o vigente mantem o
  // criterio unico no arquivo inteiro.
  const trabalhado = minutosTrabalhados(marcacoes, data);
  if (trabalhado === null) {
    const tiposPresentes = new Set(
      marcacoes
        .filter((m) => {
          const t = timestampEmMinutos(horarioVigente(m));
          return t && t.data === data;
        })
        .map((m) => m.tipo)
    );
    let motivo;
    if (tiposPresentes.size === 0) {
      motivo = 'sem_marcacao';
    } else {
      const faltando = CICLO.filter((t) => !tiposPresentes.has(t));
      motivo = 'ciclo_quebrado';
      base.detalhe.faltando = faltando;
    }
    return {
      ...base,
      status: STATUS.PENDENTE,
      motivo,
      detalhe: {
        ...base.detalhe,
        tipos_registrados: Array.from(tiposPresentes),
        acao: 'aguarda_decisao_da_triagem',
      },
    };
  }

  // 5) Ciclo completo: calcula
  const previsto = base.previsto_min;
  if (previsto === null) {
    return {
      ...base,
      realizado_min: trabalhado.total,
      status: STATUS.PENDENTE,
      motivo: 'escala_sem_carga_definida',
      detalhe: { horarios: trabalhado.horarios },
    };
  }

  const saldoBruto = trabalhado.total - previsto;
  const tolerado = aplicarTolerancia(saldoBruto);

  return {
    ...base,
    realizado_min: trabalhado.total,
    saldo_min: tolerado.saldo,
    saldo_bruto_min: tolerado.saldo_bruto,
    absorvido: tolerado.absorvido,
    status: STATUS.OK,
    motivo: tolerado.absorvido ? 'dentro_da_tolerancia' : 'fora_da_tolerancia',
    detalhe: {
      manha_min: trabalhado.manha,
      tarde_min: trabalhado.tarde,
      horarios: trabalhado.horarios,
      dentro_da_tolerancia: tolerado.absorvido,
    },
  };
}

/**
 * Detecta se um item e resultado de calcularDia (tem status) ou
 * entrada bruta (tem marcacoes/escala).
 */
function ehResultadoCalculado(item) {
  return item && typeof item === 'object' &&
         typeof item.status === 'string' &&
         !('marcacoes' in item);
}

/**
 * Calcula um periodo.
 *
 * Aceita DOIS formatos de entrada:
 *   a) array de ENTRADAS brutas { data, escala, marcacoes, statusDia, feriado, inicioContagem }
 *   b) array de RESULTADOS ja calculados (de calcularDia)
 */
function calcularPeriodo(dias) {
  const resultados = dias.map((item) =>
    ehResultadoCalculado(item) ? item : calcularDia(item)
  );

  const totais = {
    dias: resultados.length,
    dias_ok: 0,
    dias_pendentes: 0,
    dias_feriado: 0,
    dias_folga: 0,
    dias_falta: 0,
    dias_ajustado: 0,
    dias_nao_iniciado: 0,
    previsto_min: 0,
    realizado_min: 0,
    saldo_min: 0,
    tem_pendencia: false,
  };

  for (const r of resultados) {
    switch (r.status) {
      case STATUS.OK: totais.dias_ok++; break;
      case STATUS.PENDENTE: totais.dias_pendentes++; break;
      case STATUS.FERIADO: totais.dias_feriado++; break;
      case STATUS.FOLGA: totais.dias_folga++; break;
      case STATUS.FALTA_JUSTIFICADA:
      case STATUS.FALTA_INJUSTIFICADA: totais.dias_falta++; break;
      case STATUS.AJUSTADO: totais.dias_ajustado++; break;
      case STATUS.NAO_INICIADO: totais.dias_nao_iniciado++; break;
      default: break;
    }
    if (typeof r.previsto_min === 'number') totais.previsto_min += r.previsto_min;
    if (typeof r.realizado_min === 'number') totais.realizado_min += r.realizado_min;
    if (typeof r.saldo_min === 'number') totais.saldo_min += r.saldo_min;
  }

  totais.tem_pendencia = totais.dias_pendentes > 0;

  return { resultados, totais };
}

module.exports = {
  TOLERANCIA_MIN,
  CICLO,
  STATUS,
  STATUS_DECIDIDOS,
  horarioVigente,
  horaEmMinutos,
  timestampEmMinutos,
  minutosPrevistos,
  minutosTrabalhados,
  aplicarTolerancia,
  formatarMinutos,
  antesDoInicioContagem,
  calcularDia,
  calcularPeriodo,
  ehResultadoCalculado,
};