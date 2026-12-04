// ============================================================================
// Checagens de triagem
//
// Tres detectores, conforme o roadmap v2.0, Etapa 5:
//   dia_sem_presenca          nenhum colaborador marcou em dia util
//   colaborador_sem_marcacao  colaborador sem batida em dia que devia trabalhar
//   divergencia_no_dia        ciclo incompleto ou saldo fora da tolerancia
//
// PRINCIPIO: nao duplica logica de calculo. A terceira checagem chama
// calculo.calcularDia e apenas interpreta o resultado.
//
// PRINCIPIO 2: nao grava nada. So le e classifica. A decisao e da rota.
//
// PRINCIPIO 3: dia de folga e feriado NAO geram colaborador_sem_marcacao.
//
// ---------------------------------------------------------------------------
// CORRECAO v4 (11/11/2026) — FORMATO DO DETALHE UNIFICADO (divida 40)
//
// SINTOMA: o botao "Lancar batida" da tela de triagem nunca abria. Ele lia
// pendencia.detalhe.faltando, que era sempre undefined, e caia no guard
// "nao ha marcacao faltando nesta pendencia". O botao estava quebrado para
// TODA pendencia de colaborador, nao apenas para o Diego.
//
// CAUSA: o detalhe de 'divergencia_no_dia' encaixava o resultado do motor
// dentro de uma chave intermediaria:
//
//   detalhe: {
//     motivo_calculo: 'ciclo_quebrado',
//     detalhe_calculo: { faltando: [...], tipos_registrados: [...] },
//     total_marcacoes: 1,
//     inicio_contagem: '2026-11-05'
//   }
//
// Enquanto isso, /api/calculo/dia devolve detalhe.faltando no PRIMEIRO nivel:
//
//   detalhe: { faltando: [...], tipos_registrados: [...], acao: '...' }
//
// Dois formatos diferentes para a mesma informacao. Todo consumidor que
// lesse 'faltando' acertava num lugar e errava no outro. O dashboard nao
// sofria porque nao le esse campo; a tela de triagem e o testar-triagem sim.
//
// CORRECAO: 'faltando' passa a ser exposto no PRIMEIRO nivel do detalhe,
// junto de 'tipos_registrados' e 'acao' — o mesmo formato de /calculo/dia.
// 'detalhe_calculo' PERMANECE, para nao quebrar consumidor que ja le dele.
//
// CONSEQUENCIA: /api/triagem/pendencias passa a devolver
// pendencia.detalhe.faltando sem aninhamento. A tela e os testes leem o
// caminho curto, e o formato fica igual ao do calculo.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v3 (09/11/2026) — INICIO DA CONTAGEM
//
// REGRA DE PRODUTO (decidida em 09/11/2026 pelo responsavel do projeto):
//
//   1. A PRIMEIRA MARCACAO de um colaborador define o inicio da contagem
//      de ponto dele. Antes dessa data, o colaborador NAO gera pendencia.
//   2. Colaborador ativo que NUNCA marcou e DESCONSIDERADO da triagem.
//   3. Colaborador INATIVO e DESCONSIDERADO (ja garantido por ativo = 1).
//
// MOTIVO: um colaborador admitido no dia 15 nao pode ter os dias 1 a 14
// virando falta. O sistema nao inventa passado.
//
// ---------------------------------------------------------------------------
// CONSEQUENCIA QUE MUDOU O SEED (re-seed v6)
//
// O cenario "Bruno sem marcacao" do seed existia para gerar
// colaborador_sem_marcacao. Pela regra 2, um colaborador que NUNCA marcou
// e desconsiderado. Correcao: o re-seed v6 passou a dar 4 batidas ao Bruno
// em DU-4.
//
// ---------------------------------------------------------------------------
// COMO O PISO E CALCULADO
//
// Uma consulta agregada por periodo, nao uma por colaborador x data.
// ============================================================================
const calculo = require('./calculo.js');
const ponto = require('./ponto.js');
const escala = require('./escala.js');

const TIPOS_PENDENCIA = {
  DIA_SEM_PRESENCA: 'dia_sem_presenca',
  COLABORADOR_SEM_MARCACAO: 'colaborador_sem_marcacao',
  DIVERGENCIA_NO_DIA: 'divergencia_no_dia',
  // v14 (02/12/2026) — SALDO FORA DO TOLERADO
  //
  // O BURACO QUE ISTO FECHA: o motor devolve status 'ok' com
  // motivo 'fora_da_tolerancia' quando o dia tem as 4 batidas mas a conta nao
  // fecha. Como a triagem so' olhava status PENDENTE, esse dia NAO gerava
  // pendencia nenhuma — ficava invisivel e fechava o mes sem ninguem ver.
  //
  // Medido com o cenario do dono (escala 08/12/13/17 e batidas as
  // 13:34/13:35/17:00/18:00): status ok, saldo -419 min, ZERO pendencias.
  //
  // A mensagem ao dono era "podemos criar uma tela para ajustar o que parecer
  // normal para o sistema". A tela sozinha nao resolveria: o dado estava
  // escondido antes de chegar nela.
  SALDO_FORA_TOLERANCIA: 'saldo_fora_tolerancia',
  // v15 (02/12/2026) — COLABORADOR SEM ESCALA
  //
  // PEDIDO DO DONO: "colaborador sem escala deve aparecer como prioridade
  // para o administrador".
  //
  // O BURACO: o motor devolve FOLGA com motivo 'sem_escala_para_a_data' para
  // quem nao tem jornada cadastrada. A triagem tratava TODO status FOLGA como
  // "folga legitima" e fazia `continue`. Consequencia medida: colaborador
  // recem-cadastrado, sem escala e com batida errada, NAO aparecia em lugar
  // nenhum — nem na triagem, nem no painel. Ficava identico a quem
  // legitimamente folgou.
  //
  // A distincao ja' existia no motor: 'escala_de_folga' e' folga de verdade;
  // 'sem_escala_para_a_data' e' cadastro incompleto. Agora a triagem separa.
  SEM_ESCALA: 'sem_escala',
};

const SEVERIDADE = {
  [TIPOS_PENDENCIA.DIA_SEM_PRESENCA]: 'alta',
  [TIPOS_PENDENCIA.COLABORADOR_SEM_MARCACAO]: 'alta',
  [TIPOS_PENDENCIA.DIVERGENCIA_NO_DIA]: 'media',
  [TIPOS_PENDENCIA.SALDO_FORA_TOLERANCIA]: 'media',
  // Prioridade ALTA: sem jornada o sistema nao calcula nada daquela pessoa.
  // E' erro de cadastro, nao fato do ponto — e bloqueia o fechamento, porque
  // o mes nao pode ser conferido com alguem sem jornada.
  [TIPOS_PENDENCIA.SEM_ESCALA]: 'alta',
};

/**
 * Saldo (em minutos) a partir do qual um dia 'ok' passa a pedir conferencia.
 *
 * 30 min: um dia de trabalho tem 480. Meia hora e' grande demais para ser
 * arredondamento de relogio e pequena demais para passar sem explicacao.
 */
const LIMITE_SALDO_MIN = 30;

/**
 * Lista as datas entre duas, inclusive.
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
 * Dia da semana no padrao do schema de escala: 0=domingo ... 6=sabado.
 */
function diaDaSemana(data) {
  const [a, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
}

/**
 * Verifica se a data e feriado cadastrado.
 */
function ehFeriado(banco, data) {
  const linha = banco
    .prepare('SELECT data, descricao, origem FROM feriado WHERE data = ?')
    .get(data);
  return linha || null;
}

/**
 * Todos os colaboradores ativos.
 */
function colaboradoresAtivos(banco) {
  // SO' QUEM BATE PONTO (corrigido em 04/12/2026).
  //
  // Antes vinha todo ativo, inclusive o administrador. Enquanto o seed dava
  // jornada ao admin isso passava despercebido; sem jornada ele viraria uma
  // pendencia "Sem escala" de severidade ALTA todo dia util — ruido diario
  // que esconderia as pendencias reais. Administrador nao e' dia de trabalho
  // a conferir.
  return banco
    .prepare(
      "SELECT id, nome, cargo, matricula FROM colaborador " +
      "WHERE ativo = 1 AND papel = 'colaborador' ORDER BY nome"
    )
    .all();
}

/**
 * Data da PRIMEIRA marcacao ativa de cada colaborador.
 *
 * Devolve Map<colaboradorId, 'YYYY-MM-DD'>.
 */
function iniciosDeContagem(banco, colaboradorIds = null) {
  let sql = `
    SELECT colaborador_id, MIN(substr(timestamp_servidor, 1, 10)) AS inicio
      FROM marcacao
     WHERE cancelada_em IS NULL
  `;

  const parametros = [];

  if (Array.isArray(colaboradorIds) && colaboradorIds.length > 0) {
    const marcadores = colaboradorIds.map(() => '?').join(',');
    sql += ` AND colaborador_id IN (${marcadores})`;
    parametros.push(...colaboradorIds);
  }

  sql += ' GROUP BY colaborador_id';

  const linhas = banco.prepare(sql).all(...parametros);
  const mapa = new Map();

  for (const l of linhas) {
    if (l.inicio) mapa.set(l.colaborador_id, l.inicio);
  }

  return mapa;
}

/**
 * Primeira marcacao de UM colaborador, ou null.
 */
function inicioDeContagemDe(banco, colaboradorId) {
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
 * Verifica se o colaborador ja comecou a contagem ate a data informada.
 */
function jaIniciouContagem(inicioContagem, data) {
  if (typeof inicioContagem !== 'string' || inicioContagem.length < 10) {
    return false;
  }
  return data >= inicioContagem.slice(0, 10);
}

/**
 * Marcacoes ativas de UMA data, de todos os colaboradores.
 */
function marcacoesDaData(banco, data) {
  return banco
    .prepare(
      `SELECT colaborador_id, tipo, timestamp_servidor
         FROM marcacao
        WHERE substr(timestamp_servidor, 1, 10) = ?
          AND cancelada_em IS NULL
        ORDER BY colaborador_id, timestamp_servidor`
    )
    .all(data);
}

/**
 * Status_dia ja decididos de UMA data, indexados por colaborador.
 */
function decisoesDaData(banco, data) {
  const linhas = banco
    .prepare(
      `SELECT colaborador_id, status, motivo, decidido_por, decidido_em
         FROM status_dia
        WHERE data = ?`
    )
    .all(data);

  const mapa = new Map();
  for (const l of linhas) mapa.set(l.colaborador_id, l);
  return mapa;
}

/**
 * Verifica se a data ja foi decidida GLOBALMENTE.
 */
function decisaoGlobalDaData(banco, data) {
  return banco
    .prepare(
      `SELECT status, motivo, decidido_por, decidido_em
         FROM status_dia
        WHERE data = ? AND colaborador_id = 0`
    )
    .get(data) || null;
}

/**
 * Monta as pendencias de uma data.
 *
 * Retorna array. Vazio = dia sem pendencia.
 *
 * opcoes:
 *   considerarDiaSemPresenca  boolean, padrao true
 *   inicios                   Map<colaboradorId, dataInicio>, opcional.
 */
function pendenciasDaData(banco, data, opcoes = {}) {
  const {
    considerarDiaSemPresenca = true,
    inicios = null,
  } = opcoes;

  const pendencias = [];

  const feriado = ehFeriado(banco, data);
  const decisaoGlobal = decisaoGlobalDaData(banco, data);

  // Feriado confirmado ou dia ja decidido globalmente: nao gera pendencia.
  if (feriado || decisaoGlobal) return pendencias;

  const colaboradores = colaboradoresAtivos(banco);
  const marcacoes = marcacoesDaData(banco, data);
  const decisoes = decisoesDaData(banco, data);
  const mapaInicios = inicios || iniciosDeContagem(banco);

  // Agrupa marcacoes por colaborador
  const porColaborador = new Map();
  for (const m of marcacoes) {
    if (!porColaborador.has(m.colaborador_id)) porColaborador.set(m.colaborador_id, []);
    porColaborador.get(m.colaborador_id).push(m);
  }

  // ---------------------------------------------------------------- ...
  // Checagem 1: dia sem presenca de ninguem
  // ---------------------------------------------------------------- ...
  if (considerarDiaSemPresenca && marcacoes.length === 0) {
    const dow = diaDaSemana(data);

    const temAlguemPrevisto = colaboradores.some((c) => {
      const r = escala.resolver(banco, c.id, data);
      return r.encontrada && r.escala && r.escala.tipo === 'trabalho';
    });

    const ehDiaUtil = dow >= 1 && dow <= 5;

    // REGRA 1+2: alguem precisa ter iniciado a contagem ate aqui.
    const alguemJaIniciou = colaboradores.some((c) =>
      jaIniciouContagem(mapaInicios.get(c.id), data)
    );

    if (!alguemJaIniciou) {
      return pendencias;
    }

    if (ehDiaUtil || temAlguemPrevisto) {
      pendencias.push({
        tipo: TIPOS_PENDENCIA.DIA_SEM_PRESENCA,
        data,
        colaboradorId: null,
        colaboradorNome: null,
        severidade: SEVERIDADE[TIPOS_PENDENCIA.DIA_SEM_PRESENCA],
        previsto_min: null,
        realizado_min: null,
        saldo_min: null,
        detalhe: {
          dia_semana: dow,
          colaboradores_ativos: colaboradores.length,
          tem_escala_prevista: temAlguemPrevisto,
        },
      });

      // Se o dia inteiro esta vazio, nao adianta listar cada colaborador.
      return pendencias;
    }

    return pendencias;
  }

  // ---------------------------------------------------------------- ...
  // Checagens 2 e 3: por colaborador
  // ---------------------------------------------------------------- ...
  for (const c of colaboradores) {
    const decisao = decisoes.get(c.id);
    if (decisao) continue; // ja decidido

    const inicioContagem = mapaInicios.get(c.id) || null;

    // REGRA 2: colaborador ativo que nunca marcou e desconsiderado.
    if (inicioContagem === null) continue;

    // REGRA 1: antes da primeira marcacao nao ha relacao a apurar.
    if (!jaIniciouContagem(inicioContagem, data)) continue;

    const doColaborador = porColaborador.get(c.id) || [];
    const resolucao = escala.resolver(banco, c.id, data);

    const resultado = calculo.calcularDia({
      data,
      escala: resolucao.encontrada ? resolucao.escala : null,
      marcacoes: doColaborador,
      statusDia: null,
      feriado: null,
      inicioContagem,
    });

    // Folga legitima: escala de folga cadastrada. Nao e pendencia.
    //
    // ATENCAO: FOLGA tambem cobre "sem escala para a data", que NAO e' folga
    // — e' cadastro incompleto. Antes os dois caíam neste continue e o
    // colaborador sem jornada desaparecia da triagem. Agora so' a folga
    // explicita passa por aqui.
    if (resultado.status === calculo.STATUS.FOLGA) {
      if (resultado.motivo !== 'sem_escala_para_a_data') continue;

      pendencias.push({
        tipo: TIPOS_PENDENCIA.SEM_ESCALA,
        data,
        colaboradorId: c.id,
        colaboradorNome: c.nome,
        cargo: c.cargo,
        matricula: c.matricula,
        severidade: SEVERIDADE[TIPOS_PENDENCIA.SEM_ESCALA],
        previsto_min: null,
        realizado_min: null,
        saldo_min: null,
        detalhe: {
          motivo_calculo: resultado.motivo,
          total_marcacoes: doColaborador.length,
          inicio_contagem: inicioContagem,
          acao: 'cadastrar_escala',
          descricao: 'Colaborador sem jornada cadastrada para esta data. ' +
            'Sem escala o sistema nao calcula o dia: cadastre em Escalas.',
        },
      });
      continue;
    }

    // Nao iniciado nao e pendencia (defesa em profundidade).
    if (resultado.status === calculo.STATUS.NAO_INICIADO) continue;

    // Checagem 2: dia previsto, sem nenhuma batida
    if (resultado.status === calculo.STATUS.PENDENTE && resultado.motivo === 'sem_marcacao') {
      pendencias.push({
        tipo: TIPOS_PENDENCIA.COLABORADOR_SEM_MARCACAO,
        data,
        colaboradorId: c.id,
        colaboradorNome: c.nome,
        cargo: c.cargo,
        matricula: c.matricula,
        severidade: SEVERIDADE[TIPOS_PENDENCIA.COLABORADOR_SEM_MARCACAO],
        previsto_min: resultado.previsto_min,
        realizado_min: null,
        saldo_min: null,
        detalhe: {
          motivo_calculo: resultado.motivo,
          inicio_contagem: inicioContagem,
          horarios_previstos: {
            entrada: resolucao.encontrada ? resolucao.escala.hora_entrada : null,
            saida: resolucao.encontrada ? resolucao.escala.hora_saida : null,
          },
        },
      });

      continue;
    }

    // Checagem 3: ciclo quebrado ou outro motivo de pendencia no calculo
    if (resultado.status === calculo.STATUS.PENDENTE) {
      // v4 (divida 40): 'faltando', 'tipos_registrados' e 'acao' passam a
      // ficar no PRIMEIRO nivel do detalhe — o mesmo formato de
      // /api/calculo/dia. 'detalhe_calculo' e MANTIDO para compatibilidade.
      const detalheCalculo = resultado.detalhe || {};

      pendencias.push({
        tipo: TIPOS_PENDENCIA.DIVERGENCIA_NO_DIA,
        data,
        colaboradorId: c.id,
        colaboradorNome: c.nome,
        cargo: c.cargo,
        matricula: c.matricula,
        severidade: SEVERIDADE[TIPOS_PENDENCIA.DIVERGENCIA_NO_DIA],
        previsto_min: resultado.previsto_min,
        realizado_min: resultado.realizado_min,
        saldo_min: resultado.saldo_min,
        detalhe: {
          // --- formato curto, igual ao de /api/calculo/dia ---
          faltando: Array.isArray(detalheCalculo.faltando)
            ? detalheCalculo.faltando
            : [],
          tipos_registrados: Array.isArray(detalheCalculo.tipos_registrados)
            ? detalheCalculo.tipos_registrados
            : [],
          acao: detalheCalculo.acao || null,

          // --- campos proprios da triagem ---
          motivo_calculo: resultado.motivo,
          total_marcacoes: doColaborador.length,
          inicio_contagem: inicioContagem,

          // --- compatibilidade: quem ja le daqui continua funcionando ---
          detalhe_calculo: detalheCalculo,
        },
      });
      continue;
    }

    // ---------------------------------------------------------------- ...
    // Checagem 4: dia FECHADO com as batidas todas, mas com saldo grande
    // ---------------------------------------------------------------- ...
    //
    // Status 'ok' + motivo 'fora_da_tolerancia' significa: o ciclo esta
    // completo e a ordem correta, mas a conta do dia nao fecha. Antes isso
    // nao virava pendencia, so' um numero no relatorio.
    //
    // Por que separar de DIVERGENCIA_NO_DIA: o problema e' outro. Ali falta
    // batida (ciclo quebrado); aqui estao todas e alguem bateu na hora errada.
    // A acao recomendada tambem difere: ali e' lancar a batida, aqui e'
    // CORRIGIR O HORARIO de uma existente.
    const saldo = resultado.saldo_min;
    if (
      resultado.status === calculo.STATUS.OK &&
      typeof saldo === 'number' &&
      Math.abs(saldo) > LIMITE_SALDO_MIN
    ) {
      pendencias.push({
        tipo: TIPOS_PENDENCIA.SALDO_FORA_TOLERANCIA,
        data,
        colaboradorId: c.id,
        colaboradorNome: c.nome,
        cargo: c.cargo,
        matricula: c.matricula,
        severidade: SEVERIDADE[TIPOS_PENDENCIA.SALDO_FORA_TOLERANCIA],
        previsto_min: resultado.previsto_min,
        realizado_min: resultado.realizado_min,
        saldo_min: saldo,
        detalhe: {
          motivo_calculo: resultado.motivo,
          limite_min: LIMITE_SALDO_MIN,
          total_marcacoes: doColaborador.length,
          inicio_contagem: inicioContagem,
          acao: 'conferir_horarios',
          horarios: (resultado.detalhe && resultado.detalhe.horarios) || null,
          detalhe_calculo: resultado.detalhe || {},
        },
      });
    }
  }

  return pendencias;
}

/**
 * Pendencias de um periodo, para um colaborador ou todos.
 */
function pendenciasDoPeriodo(banco, de, ate, {
  colaboradorId = null,
  incluirDiaSemPresenca = true,
} = {}) {
  const datas = listarDatas(de, ate);
  const inicios = iniciosDeContagem(banco);
  const todas = [];

  for (const data of datas) {
    const doDia = pendenciasDaData(banco, data, {
      considerarDiaSemPresenca: incluirDiaSemPresenca,
      inicios,
    });

    for (const p of doDia) {
      if (colaboradorId !== null && p.colaboradorId !== null && p.colaboradorId !== colaboradorId) {
        continue;
      }

      if (colaboradorId !== null && p.colaboradorId === null) {
        // dia_sem_presenca nao pertence a um colaborador. Se filtrou por um,
        // ainda pode interessar: e um dia sem batida que o afeta.
        todas.push({ ...p, global: true });
        continue;
      }

      todas.push(p);
    }
  }

  return todas;
}

/**
 * Resumo para o dashboard: contadores e faixa de status.
 */
function resumoDoPeriodo(banco, de, ate, opcoes = {}) {
  const pendencias = pendenciasDoPeriodo(banco, de, ate, opcoes);

  const porTipo = {
    [TIPOS_PENDENCIA.DIA_SEM_PRESENCA]: 0,
    [TIPOS_PENDENCIA.COLABORADOR_SEM_MARCACAO]: 0,
    [TIPOS_PENDENCIA.DIVERGENCIA_NO_DIA]: 0,
    [TIPOS_PENDENCIA.SALDO_FORA_TOLERANCIA]: 0,
    [TIPOS_PENDENCIA.SEM_ESCALA]: 0,
  };

  const porColaborador = new Map();

  for (const p of pendencias) {
    porTipo[p.tipo] = (porTipo[p.tipo] || 0) + 1;

    if (p.colaboradorId !== null) {
      if (!porColaborador.has(p.colaboradorId)) {
        porColaborador.set(p.colaboradorId, {
          colaboradorId: p.colaboradorId,
          nome: p.colaboradorNome,
          total: 0,
        });
      }
      porColaborador.get(p.colaboradorId).total += 1;
    }
  }

  const total = pendencias.length;

  let faixa;
  if (total === 0) {
    faixa = 'tudo_certo';
  } else {
    faixa = 'pendencias_abertas';
  }

  return {
    periodo: { de, ate, dias: listarDatas(de, ate).length },
    faixa,
    total,
    por_tipo: porTipo,
    por_colaborador: Array.from(porColaborador.values()).sort((a, b) => b.total - a.total),
    tem_pendencia: total > 0,
  };
}

module.exports = {
  TIPOS_PENDENCIA,
  SEVERIDADE,
  LIMITE_SALDO_MIN,
  listarDatas,
  diaDaSemana,
  ehFeriado,
  colaboradoresAtivos,
  iniciosDeContagem,
  inicioDeContagemDe,
  jaIniciouContagem,
  marcacoesDaData,
  decisoesDaData,
  decisaoGlobalDaData,
  pendenciasDaData,
  pendenciasDoPeriodo,
  resumoDoPeriodo,
};