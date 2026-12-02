// ============================================================================
// Teste da triagem de pendencias
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000 e o banco com o
// re-seed v6 aplicado (Bruno com inicio de contagem em DU-4).
//
// ---------------------------------------------------------------------------
// v10 (11/11/2026) — A LISTA COM CANCELADOS NAO CRESCE AO CANCELAR
//
// SINTOMA: a v9 passou 119/1 em tres execucoes seguidas, sempre com
//
//   FALHA Lista com cancelados manteve o total e cresceu em 1
//         :: antes 9, depois 9   /   antes 12, depois 12  /  15, depois 15
//
// CAUSA: a assercao estava errada, e o dado mostra por que.
//
//   Cancelar uma batida NAO acrescenta linha a /ajustes?incluirCancelados=1.
//   A batida JA ESTAVA na lista, ativa. Ela continua la, agora cancelada.
//   O total NAO MUDA — 9 continua 9, 12 continua 12, 15 continua 15.
//
//   O que muda e a DIFERENCA entre as duas listas:
//
//       totalSem (ativas)      -> cai 1
//       totalCom (historico)   -> fica igual
//       totalCom - totalSem    -> sobe 1
//
//   A assercao 'Diferenca entre as listas aumentou em 1' ja cobria isso, e
//   passava nas tres rodadas. A que falhava pedia totalCom+1, o que nunca
//   acontece.
//
// CORRECAO: a assercao passa a verificar que o historico NAO muda ao
// cancelar (o que e o correto) e que as ativas caem em 1. A variacao da
// diferenca continua sendo verificada na assercao seguinte.
//
// NOTA SOBRE O PADRAO, registrada para nao repetir: e o quarto erro de
// medicao desta etapa — assercoes que assumem um estado imutavel onde o
// estado muda de proposito. As assercoes corretas medem VARIACAO, nunca
// valor absoluto.
//
// ---------------------------------------------------------------------------
// v9 (11/11/2026) — CONTAGEM RELATIVA NA LISTA DE AJUSTES
//
// A v8 media o total absoluto do mes, que cresce a cada execucao porque
// cancelar nao apaga. As assercoes passaram a ser relativas ao estado da
// execucao.
//
// ---------------------------------------------------------------------------
// v8 (11/11/2026) — TRES CORRECOES
//
// 1. LIMPEZA EM LACO, ate nao sobrar batida ativa.
// 2. REVERSAO DA DECISAO DO BRUNO antes da medicao final do backlog.
// 3. VERIFICACOES DA DIVIDA 40 — 'faltando' no primeiro nivel do detalhe.
//
// ---------------------------------------------------------------------------
// v7 (11/11/2026) — SECAO 12b: CANCELAMENTO DE AJUSTE (divida 39)
//
// ---------------------------------------------------------------------------
// v6 (11/11/2026) — SECAO 12: AJUSTE DE BATIDA (Etapa 11)
//
// CENARIO: Carla (DU-2, "so entrada"). NAO o Diego.
//
// POR QUE NAO O DIEGO: o DU-1 do seed tem os QUATRO tipos, mas a 'saida'
// gravada esta com horario ANTERIOR ao 'retorno_almoco'. O motor devolve
// ciclo_quebrado porque minutosTrabalhados() encontra tarde < 0, nao porque
// falte batida: o detalhe traz faltando: [] (vazio). Registrado como
// divida 38.
//
// ---------------------------------------------------------------------------
// v5 (11/11/2026) — LIMPEZA DE DECISOES NO SETUP (divida 33)
//
// ---------------------------------------------------------------------------
// v4 (11/11/2026) — GET /api/triagem/decididos (7 novas)
//
// ---------------------------------------------------------------------------
// v3 (09/11/2026) — QUATRO DEFEITOS
//
// 1. DATAS EM DIA CORRIDO -> diasUteisAtras.
// 2. A ASSERCAO DE DOMINGO estava errada em conceito -> domingoAnterior().
// 3. BACKLOG FIXADO EM 3 -> derivado de BACKLOG_ESPERADO.
// 4. FETCH SEM TRATAMENTO -> pegar() e enviar() devolvem { erro }.
//
// Uso: node testar-triagem.js
// ============================================================================
// O calendario dos cenarios vem do MESMO modulo que o seed usa, para que as
// duas pontas nunca discordem sobre onde os cenarios caem.
const { calendario } = require('../backend/src/compartilhado/calendario-cenarios.js');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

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

async function pegar(caminho) {
  try {
    const r = await fetch(BASE + caminho);
    return { status: r.status, corpo: await r.json().catch(() => null), erro: null };
  } catch (e) {
    return { status: 0, corpo: null, erro: e.message };
  }
}

async function enviar(metodo, caminho, corpo) {
  try {
    const r = await fetch(BASE + caminho, {
      method: metodo,
      headers: { 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: r.status, corpo: await r.json().catch(() => null), erro: null };
  } catch (e) {
    return { status: 0, corpo: null, erro: e.message };
  }
}

function formatarData(d) {
  const a = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return a + '-' + m + '-' + dia;
}

function ehDiaUtil(d) {
  const dow = d.getDay();
  return dow >= 1 && dow <= 5;
}

/**
 * Recua N dias UTEIS. Identico ao criterio do re-seed v5/v6.
 */
function diasUteisAtras(quantidade) {
  const d = new Date();
  let encontrados = 0;

  for (let i = 1; i <= 30; i++) {
    d.setDate(d.getDate() - 1);

    if (ehDiaUtil(d)) {
      encontrados++;
      if (encontrados === quantidade) return formatarData(d);
    }
  }

  throw new Error('Sem ' + quantidade + ' dias uteis nos ultimos 30 dias.');
}

/**
 * Domingo mais proximo para tras. Nao assume nenhum dia corrido: calcula.
 */
function domingoAnterior() {
  const d = new Date();
  while (d.getDay() !== 0) {
    d.setDate(d.getDate() - 1);
  }
  return formatarData(d);
}

/**
 * Data futura dentro do mesmo mes do teste.
 */
function primeiroDiaUtilDepois(mes) {
  // Primeiro dia util posterior ao mes informado (pode cair no mes seguinte).
  // Usado na validacao de DATA_FUTURA: a regra rejeita qualquer data depois
  // de hoje, entao a data tem que ser futura de verdade.
  //
  // ATENCAO: partir do fim do mes NAO basta. Rodando em 01/12 com mes=2026-11,
  // o primeiro dia util depois de novembro e 01/12 — que e hoje, e a API
  // aceita (a regra rejeita apenas data estritamente futura). Por isso o
  // ponto de partida e o MAIOR entre o fim do mes e hoje.
  const hoje = new Date();
  const fimDoMes = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0);
  const d = fimDoMes > hoje ? fimDoMes : hoje;

  for (let i = 1; i <= 31; i++) {
    d.setDate(d.getDate() + 1);
    if (ehDiaUtil(d)) return formatarData(d);
  }

  return null;
}

function diaFuturoDentroDoMes(mes) {
  // Primeiro dia util posterior a HOJE que ainda esteja DENTRO do mes.
  // Usado para conferir que /decididos?mes= traz decisao de data futura: a
  // listagem filtra por mes, entao a decisao tem que cair no mesmo mes.
  //
  // Se o mes ja terminou (rodando em 01/12 consultando 2026-11) nao existe
  // dia futuro nele: devolve null e o bloco e pulado, que e o correto.
  const hoje = formatarData(new Date());
  const d = new Date();

  for (let i = 1; i <= 31; i++) {
    d.setDate(d.getDate() + 1);
    const iso = formatarData(d);
    if (iso.slice(0, 7) !== mes) return null;
    if (iso > hoje && ehDiaUtil(d)) return iso;
  }

  return null;
}

/**
 * Backlog esperado do seed v6, derivado dos cenarios.
 *
 * DU-4 (todos completos, Bruno incluido)             -> 0
 * DU-3 (Bruno sem marcacao, com inicio em DU-4)      -> 1 colaborador_sem_marcacao
 * DU-2 (Carla so entrada)                            -> 1 divergencia_no_dia
 * DU-1 (Diego com horarios fora de ordem)            -> 1 divergencia_no_dia
 *
 * Total: 3.
 */
const BACKLOG_ESPERADO = 3;

/**
 * Limpeza de status_dia no inicio da suite (divida 33).
 */
async function limparDecisoes(mes) {
  const resultado = { revertidas: 0, falhas: 0, erro: null };

  const lista = await pegar('/api/triagem/decididos?mes=' + mes);

  if (lista.erro) {
    resultado.erro = lista.erro;
    return resultado;
  }

  if (lista.status !== 200 || !lista.corpo || !Array.isArray(lista.corpo.decisoes)) {
    resultado.erro = 'GET /decididos respondeu ' + lista.status;
    return resultado;
  }

  const decisoes = lista.corpo.decisoes;

  if (decisoes.length === 0) return resultado;

  console.log('  Limpando ' + decisoes.length +
    ' decisao(oes) de execucao anterior:');

  for (const d of decisoes) {
    const r = await enviar(
      'DELETE',
      '/api/triagem/decidir?colaboradorId=' + d.colaboradorId + '&data=' + d.data
    );

    if (r.status === 200) {
      resultado.revertidas++;
      console.log('    revertida: colaborador ' + d.colaboradorId +
        ' em ' + d.data + ' (' + d.status + ')');
    } else {
      resultado.falhas++;
      console.log('    FALHOU: colaborador ' + d.colaboradorId +
        ' em ' + d.data + ' -> status ' + r.status);
    }
  }

  return resultado;
}

/**
 * Cancela as batidas de ajuste ATIVAS do mes (divida 39).
 *
 * Roda em LACO ate nao sobrar nenhuma ativa, com limite de seguranca.
 *
 * NAO apaga as canceladas: elas sao historico de auditoria e continuam
 * aparecendo em /ajustes?incluirCancelados=1. Por isso as assercoes da
 * secao 12b medem a DIFERENCA entre as listas e a variacao das ativas —
 * nunca o total absoluto.
 */
async function limparAjustesAtivos(mes, autorId) {
  const resultado = { canceladas: 0, falhas: 0, erro: null };

  for (let volta = 0; volta < 5; volta++) {
    const lista = await pegar('/api/triagem/ajustes?mes=' + mes);

    if (lista.erro) {
      resultado.erro = lista.erro;
      return resultado;
    }

    if (lista.status !== 200 || !lista.corpo || !Array.isArray(lista.corpo.ajustes)) {
      resultado.erro = 'GET /ajustes respondeu ' + lista.status;
      return resultado;
    }

    const ativos = lista.corpo.ajustes.filter((a) => !a.canceladaEm);

    if (ativos.length === 0) return resultado;

    if (volta === 0) {
      console.log('  Cancelando ' + ativos.length +
        ' batida(s) de ajuste de execucao anterior:');
    }

    for (const a of ativos) {
      const r = await enviar(
        'DELETE',
        '/api/triagem/ajuste?marcacaoId=' + a.marcacaoId +
        '&motivo=' + encodeURIComponent('Limpeza automatica da suite') +
        '&autorId=' + autorId
      );

      if (r.status === 200) {
        resultado.canceladas++;
        console.log('    cancelada: marcacao ' + a.marcacaoId +
          ' (' + a.tipo + ' de ' + a.colaboradorNome + ' em ' + a.timestamp + ')');
      } else {
        resultado.falhas++;
        console.log('    FALHOU: marcacao ' + a.marcacaoId + ' -> status ' + r.status);
      }
    }
  }

  return resultado;
}

async function main() {
  console.log('\nTeste da triagem de pendencias\n');

  const hoje = formatarData(new Date());
  // Mes dos CENARIOS do seed (DU-1..DU-4), nao o mes de hoje. Os dois
  // coincidem em dia normal e divergem na virada do mes: rodando em 01/12,
  // DU-1 e 30/11 e os cenarios ficam em novembro, enquanto hoje.slice(0,7)
  // daria 2026-12 — consulta no mes errado, backlog sempre 0.
  // MES DOS CENARIOS, e nao "mes de DU-1" por recuo proprio: quem decide e' o
  // calendario compartilhado, o mesmo que o seed usa. Antes as duas contas
  // eram separadas e divergiam na virada do mes (backlog 1 em vez de 3).
  const CEN = calendario();
  const mes = CEN.mes;
  const dataFeriadoTeste = CEN.DU2;
  const domingo = domingoAnterior();
  const futuroNoMes = diaFuturoDentroDoMes(mes);
  const futuro = primeiroDiaUtilDepois(mes);

  const CARLA = 3;
  const BRUNO = 2;
  const ADMIN = 6;
  const dataCarla = CEN.DU2;
  const dataBruno = CEN.DU3;

  console.log('Contexto da execucao');
  console.log('  hoje          : ' + hoje);
  console.log('  mes           : ' + mes);
  console.log('  DU-4 (completo): ' + CEN.DU4);
  console.log('  DU-3 (Bruno)  : ' + dataBruno);
  console.log('  DU-2 (Carla)  : ' + dataCarla);
  console.log('  DU-1 (Diego)  : ' + CEN.DU1);
  console.log('  domingo usado : ' + domingo);
  console.log('  futuro no mes : ' + (futuroNoMes || '(mes ja terminou)'));
  console.log('  futuro real   : ' + futuro);

  // ==========================================================================
  // 0. Limpeza de estado
  // ==========================================================================
  console.log('\nLimpeza de estado');

  const limpeza = await limparDecisoes(mes);

  if (limpeza.erro) {
    console.log('  AVISO: nao foi possivel ler as decisoes (' + limpeza.erro + ')');
  } else if (limpeza.revertidas === 0 && limpeza.falhas === 0) {
    console.log('  Nenhuma decisao pendente de execucao anterior.');
  }

  verificar('Estado de status_dia limpo para o teste',
    limpeza.erro === null && limpeza.falhas === 0,
    limpeza.erro ? limpeza.erro : limpeza.falhas + ' reversao(oes) falharam');

  const limpezaAjustes = await limparAjustesAtivos(mes, ADMIN);

  if (limpezaAjustes.erro) {
    console.log('  AVISO: nao foi possivel limpar ajustes (' + limpezaAjustes.erro + ')');
  } else if (limpezaAjustes.canceladas === 0 && limpezaAjustes.falhas === 0) {
    console.log('  Nenhuma batida de ajuste ativa de execucao anterior.');
  }

  verificar('Estado de ajustes limpo para o teste',
    limpezaAjustes.erro === null && limpezaAjustes.falhas === 0,
    limpezaAjustes.erro
      ? limpezaAjustes.erro
      : limpezaAjustes.falhas + ' cancelamento(s) falharam');

  await enviar('DELETE', '/api/triagem/feriado?data=' + dataFeriadoTeste);

  // ==========================================================================
  // 1. Resumo inicial
  // ==========================================================================
  console.log('\nResumo inicial do mes ' + mes);

  let resumo = await pegar('/api/triagem/resumo?mes=' + mes);
  verificar('Status 200', resumo.status === 200,
    resumo.erro ? resumo.erro : 'status ' + resumo.status);
  verificar('Backlog tem ' + BACKLOG_ESPERADO + ' pendencias',
    resumo.corpo && resumo.corpo.backlog && resumo.corpo.backlog.total === BACKLOG_ESPERADO,
    resumo.corpo && resumo.corpo.backlog
      ? 'veio ' + resumo.corpo.backlog.total + ' (se diferente, rode node re-seed.js)'
      : 'sem corpo');
  verificar('Faixa pendencias_abertas',
    resumo.corpo && resumo.corpo.faixa === 'pendencias_abertas',
    resumo.corpo ? resumo.corpo.faixa : 'sem corpo');
  verificar('Dia corrente em faixa separada',
    resumo.corpo && resumo.corpo.dia_corrente &&
    resumo.corpo.dia_corrente.informativo === true);
  verificar('Contador principal igual ao backlog',
    resumo.corpo && resumo.corpo.contador_principal === resumo.corpo.backlog.total);

  const totalInicial = resumo.corpo && resumo.corpo.backlog
    ? resumo.corpo.backlog.total
    : 0;

  // ==========================================================================
  // 2. Lista de pendencias
  // ==========================================================================
  console.log('\nLista de pendencias');

  const lista = await pegar('/api/triagem/pendencias?mes=' + mes);
  verificar('Status 200', lista.status === 200,
    lista.erro ? lista.erro : 'status ' + lista.status);
  verificar('Total igual ao resumo',
    lista.corpo && lista.corpo.total === totalInicial,
    lista.corpo ? 'lista ' + lista.corpo.total + ' vs resumo ' + totalInicial : 'sem corpo');

  const pendencias = (lista.corpo && lista.corpo.pendencias) || [];
  const tipos = new Set(pendencias.map((p) => p.tipo));

  verificar('Detectou colaborador_sem_marcacao', tipos.has('colaborador_sem_marcacao'));
  verificar('Detectou divergencia_no_dia', tipos.has('divergencia_no_dia'));

  const semMarcacao = pendencias.find((p) => p.tipo === 'colaborador_sem_marcacao');
  verificar('Colaborador sem marcacao identificado',
    Boolean(semMarcacao && semMarcacao.colaboradorId !== null),
    semMarcacao ? semMarcacao.colaboradorNome : 'nao encontrado');
  verificar('Colaborador sem marcacao e o Bruno (DU-3)',
    Boolean(semMarcacao && semMarcacao.data === dataBruno),
    semMarcacao ? 'data ' + semMarcacao.data : 'nao encontrado');

  const divergencias = pendencias.filter((p) => p.tipo === 'divergencia_no_dia');
  verificar('Duas divergencias no backlog', divergencias.length === 2,
    'veio ' + divergencias.length);

  const pendenciaNoDomingo = pendencias.find((p) => p.data === domingo);
  verificar('Domingo (' + domingo + ') nao gera pendencia',
    pendenciaNoDomingo === undefined,
    pendenciaNoDomingo ? 'gerou ' + pendenciaNoDomingo.tipo : '');

  const dataDU4 = CEN.DU4;
  const antesDoInicio = pendencias.filter((p) => p.data < dataDU4);
  verificar('Nenhuma pendencia antes de DU-4 (' + dataDU4 + ')',
    antesDoInicio.length === 0,
    antesDoInicio.length > 0
      ? antesDoInicio.length + ' pendencias: ' +
        antesDoInicio.map((p) => p.data + '/' + p.tipo).slice(0, 3).join(', ')
      : '');

  // ==========================================================================
  // 3. Validacoes de decisao
  // ==========================================================================
  console.log('\nValidacoes de decisao');

  if (!semMarcacao) {
    console.log('  ABORTADO: sem pendencia de colaborador_sem_marcacao,');
    console.log('  as validacoes de decisao nao podem rodar.');
    console.log('  Rode node re-seed.js e execute a suite de novo.');
    console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
    process.exitCode = 1;
    return;
  }

  const semMotivo = await enviar('POST', '/api/triagem/decidir', {
    colaboradorId: semMarcacao.colaboradorId,
    data: semMarcacao.data,
    status: 'falta_justificada',
  });
  verificar('falta_justificada sem motivo retorna 400',
    semMotivo.status === 400, 'veio ' + semMotivo.status);
  verificar('Codigo MOTIVO_OBRIGATORIO',
    semMotivo.corpo && semMotivo.corpo.erro === 'MOTIVO_OBRIGATORIO');

  const statusRuim = await enviar('POST', '/api/triagem/decidir', {
    colaboradorId: semMarcacao.colaboradorId,
    data: semMarcacao.data,
    status: 'valor_que_nao_existe',
  });
  verificar('status invalido retorna 400', statusRuim.status === 400);
  verificar('Codigo STATUS_INVALIDO',
    statusRuim.corpo && statusRuim.corpo.erro === 'STATUS_INVALIDO');

  const colRuim = await enviar('POST', '/api/triagem/decidir', {
    colaboradorId: 9999,
    data: semMarcacao.data,
    status: 'falta_injustificada',
  });
  verificar('colaborador inexistente retorna 404', colRuim.status === 404,
    'veio ' + colRuim.status);

  // ==========================================================================
  // 4. Resolucao
  // ==========================================================================
  console.log('\nResolucao das pendencias');

  const decisao1 = await enviar('POST', '/api/triagem/decidir', {
    colaboradorId: semMarcacao.colaboradorId,
    data: semMarcacao.data,
    status: 'falta_justificada',
    motivo: 'Atestado medico apresentado ao RH',
    decididoPor: ADMIN,
  });
  verificar('Decisao de falta justificada aceita', decisao1.status === 200,
    'veio ' + decisao1.status + ' ' + JSON.stringify(decisao1.corpo || {}).slice(0, 120));
  verificar('Calculo reflete o status decidido',
    decisao1.corpo && decisao1.corpo.calculo_atualizado &&
    decisao1.corpo.calculo_atualizado.status === 'falta_justificada',
    decisao1.corpo && decisao1.corpo.calculo_atualizado
      ? decisao1.corpo.calculo_atualizado.status : 'sem corpo');
  verificar('Calculo nao recalcula saldo sobre a decisao',
    decisao1.corpo && decisao1.corpo.calculo_atualizado &&
    decisao1.corpo.calculo_atualizado.saldo_min === null);

  for (const d of divergencias) {
    const r = await enviar('POST', '/api/triagem/decidir', {
      colaboradorId: d.colaboradorId,
      data: d.data,
      status: 'ajustado',
      motivo: 'Batida faltante lancada manualmente pelo RH',
      decididoPor: ADMIN,
    });
    verificar('Divergencia de ' + d.colaboradorNome + ' resolvida',
      r.status === 200, 'veio ' + r.status);
  }

  // ==========================================================================
  // 5. Contador zera
  // ==========================================================================
  console.log('\nContador apos resolver tudo');

  resumo = await pegar('/api/triagem/resumo?mes=' + mes);
  verificar('Backlog zerado',
    resumo.corpo && resumo.corpo.backlog && resumo.corpo.backlog.total === 0,
    resumo.corpo && resumo.corpo.backlog
      ? 'veio ' + resumo.corpo.backlog.total : 'sem corpo');
  verificar('Faixa virou tudo_certo',
    resumo.corpo && resumo.corpo.faixa === 'tudo_certo',
    resumo.corpo ? resumo.corpo.faixa : 'sem corpo');
  verificar('tem_pendencia false',
    resumo.corpo && resumo.corpo.backlog &&
    resumo.corpo.backlog.tem_pendencia === false);

  const listaFinal = await pegar('/api/triagem/pendencias?mes=' + mes);
  verificar('Lista de pendencias vazia',
    listaFinal.corpo && listaFinal.corpo.total === 0);

  // ==========================================================================
  // 6. Precedencia
  // ==========================================================================
  console.log('\nPrecedencia da decisao sobre o calculo');

  const calculoDia = await pegar(
    '/api/calculo/dia?colaboradorId=' + semMarcacao.colaboradorId +
    '&data=' + semMarcacao.data
  );
  verificar('Calculo do dia usa o status decidido',
    calculoDia.corpo && calculoDia.corpo.calculo &&
    calculoDia.corpo.calculo.status === 'falta_justificada',
    calculoDia.corpo && calculoDia.corpo.calculo
      ? calculoDia.corpo.calculo.status : 'sem corpo');
  verificar('pode_decidir false apos decisao',
    calculoDia.corpo && calculoDia.corpo.pode_decidir === false);

  // ==========================================================================
  // 7. Lista de decididos
  // ==========================================================================
  console.log('\nLista de decididos (v6)');

  const decididos = await pegar('/api/triagem/decididos?mes=' + mes);
  verificar('Status 200', decididos.status === 200,
    decididos.erro ? decididos.erro : 'status ' + decididos.status);

  const listaDecididos = (decididos.corpo && decididos.corpo.decisoes) || [];
  verificar('Lista traz as decisoes do periodo', listaDecididos.length >= 3,
    'veio ' + listaDecididos.length);

  const decisaoBruno = listaDecididos.find(
    (d) => d.colaboradorId === semMarcacao.colaboradorId &&
           d.data === semMarcacao.data
  );
  verificar('Decisao do Bruno esta na lista', Boolean(decisaoBruno));
  verificar('Status gravado corretamente',
    decisaoBruno && decisaoBruno.status === 'falta_justificada',
    decisaoBruno ? decisaoBruno.status : 'nao encontrado');
  verificar('Motivo gravado corretamente',
    decisaoBruno && decisaoBruno.motivo === 'Atestado medico apresentado ao RH',
    decisaoBruno ? String(decisaoBruno.motivo) : 'nao encontrado');
  verificar('colaboradorNome resolvido pelo LEFT JOIN',
    decisaoBruno && decisaoBruno.colaboradorNome === semMarcacao.colaboradorNome,
    decisaoBruno ? String(decisaoBruno.colaboradorNome) : 'nao encontrado');

  const filtradoPorColaborador = await pegar(
    '/api/triagem/decididos?mes=' + mes + '&colaboradorId=' + semMarcacao.colaboradorId
  );
  const listaFiltrada = (filtradoPorColaborador.corpo &&
    filtradoPorColaborador.corpo.decisoes) || [];
  verificar('Filtro por colaboradorId restringe a lista',
    listaFiltrada.length === 1 &&
    listaFiltrada[0].colaboradorId === semMarcacao.colaboradorId,
    'veio ' + listaFiltrada.length);

  if (futuroNoMes) {
    const decisaoFutura = await enviar('POST', '/api/triagem/decidir', {
      colaboradorId: 1,
      data: futuroNoMes,
      status: 'folga_nao_programada',
      decididoPor: ADMIN,
    });
    verificar('Decisao em data futura aceita',
      decisaoFutura.status === 200, 'veio ' + decisaoFutura.status);

    const comFuturo = await pegar('/api/triagem/decididos?mes=' + mes);
    const futurasNaLista = ((comFuturo.corpo && comFuturo.corpo.decisoes) || [])
      .filter((d) => d.data === futuroNoMes);
    verificar('Decisao futura aparece em /decididos (sem teto de hoje)',
      futurasNaLista.length === 1,
      'veio ' + futurasNaLista.length);

    const pendenciaFutura = await pegar('/api/triagem/pendencias?mes=' + mes);
    const futuraComoPendencia = ((pendenciaFutura.corpo &&
      pendenciaFutura.corpo.pendencias) || [])
      .filter((p) => p.data === futuroNoMes);
    verificar('Dia futuro decidido nao entra no backlog de pendencias',
      futuraComoPendencia.length === 0,
      'veio ' + futuraComoPendencia.length);

    await enviar('DELETE', '/api/triagem/decidir?colaboradorId=1&data=' + futuroNoMes);
  } else {
    console.log('  (sem dia util futuro no mes: verificacoes de futuro puladas)');
  }

  // ==========================================================================
  // 8. Reversao
  // ==========================================================================
  console.log('\nReversao da decisao');

  const reverter = await enviar(
    'DELETE',
    '/api/triagem/decidir?colaboradorId=' + semMarcacao.colaboradorId +
    '&data=' + semMarcacao.data
  );
  verificar('Reversao aceita', reverter.status === 200);

  const decididosAposReverter = await pegar('/api/triagem/decididos?mes=' + mes);
  const aindaListado = ((decididosAposReverter.corpo &&
    decididosAposReverter.corpo.decisoes) || [])
    .filter((d) => d.colaboradorId === semMarcacao.colaboradorId &&
                   d.data === semMarcacao.data);
  verificar('Decisao revertida sai de /decididos',
    aindaListado.length === 0,
    'ainda listada ' + aindaListado.length);

  const resumoAposReverter = await pegar('/api/triagem/resumo?mes=' + mes);
  verificar('Pendencia volta a aparecer',
    resumoAposReverter.corpo && resumoAposReverter.corpo.backlog &&
    resumoAposReverter.corpo.backlog.total === 1,
    resumoAposReverter.corpo && resumoAposReverter.corpo.backlog
      ? 'veio ' + resumoAposReverter.corpo.backlog.total : 'sem corpo');
  verificar('Faixa voltou a pendencias_abertas',
    resumoAposReverter.corpo && resumoAposReverter.corpo.faixa === 'pendencias_abertas');

  for (const d of divergencias) {
    await enviar('DELETE',
      '/api/triagem/decidir?colaboradorId=' + d.colaboradorId + '&data=' + d.data);
  }

  // ==========================================================================
  // 9. Feriado
  // ==========================================================================
  console.log('\nFeriado');

  const criarFeriado = await enviar('POST', '/api/triagem/feriado', {
    data: dataFeriadoTeste,
    descricao: 'Feriado municipal de teste',
    confirmadoPor: ADMIN,
  });
  verificar('Feriado criado', criarFeriado.status === 201,
    'veio ' + criarFeriado.status);

  const resumoComFeriado = await pegar('/api/triagem/resumo?mes=' + mes);
  verificar('Dia com feriado nao gera pendencia',
    resumoComFeriado.corpo && resumoComFeriado.corpo.backlog &&
    resumoComFeriado.corpo.backlog.total <= totalInicial,
    resumoComFeriado.corpo && resumoComFeriado.corpo.backlog
      ? 'total ' + resumoComFeriado.corpo.backlog.total : 'sem corpo');

  const removerFeriado = await enviar(
    'DELETE', '/api/triagem/feriado?data=' + dataFeriadoTeste
  );
  verificar('Feriado removido ao final', removerFeriado.status === 200,
    'veio ' + removerFeriado.status);

  // ==========================================================================
  // 10. Dia corrente
  // ==========================================================================
  console.log('\nDia corrente em faixa separada');

  const comHoje = await pegar('/api/triagem/pendencias?mes=' + mes + '&incluirHoje=1');
  verificar('incluirHoje=1 traz mais pendencias',
    comHoje.corpo && comHoje.corpo.total >= 1,
    comHoje.corpo ? 'com hoje ' + comHoje.corpo.total : 'sem corpo');
  verificar('inclui_hoje sinalizado',
    comHoje.corpo && comHoje.corpo.periodo &&
    comHoje.corpo.periodo.inclui_hoje === true);
  verificar('incluirHoje nao ultrapassa hoje (divida 32)',
    comHoje.corpo && comHoje.corpo.periodo && comHoje.corpo.periodo.ate <= hoje,
    comHoje.corpo && comHoje.corpo.periodo
      ? 'ate ' + comHoje.corpo.periodo.ate : 'sem corpo');

  // ==========================================================================
  // 11. Validacoes de parametro
  // ==========================================================================
  console.log('\nValidacoes de parametro');

  const mesDoze = mes.slice(0, 4) + '-12';
  verificar('mes 12 e valido',
    (await pegar('/api/triagem/pendencias?mes=' + mesDoze)).status === 200,
    'mes ' + mesDoze);
  verificar('mes 13 retorna 400',
    (await pegar('/api/triagem/pendencias?mes=' + mes.slice(0, 4) + '-13')).status === 400);
  verificar('mes 00 retorna 400',
    (await pegar('/api/triagem/pendencias?mes=' + mes.slice(0, 4) + '-00')).status === 400);
  verificar('mes 99 retorna 400',
    (await pegar('/api/triagem/pendencias?mes=' + mes.slice(0, 4) + '-99')).status === 400);
  verificar('mes com formato errado retorna 400',
    (await pegar('/api/triagem/pendencias?mes=2026-1')).status === 400);
  verificar('mes vazio nao chega a 200',
    (await pegar('/api/triagem/pendencias?mes=')).status === 400);
  verificar('resumo com mes 13 retorna 400',
    (await pegar('/api/triagem/resumo?mes=' + mes.slice(0, 4) + '-13')).status === 400);
  verificar('sem parametro retorna 400',
    (await pegar('/api/triagem/pendencias')).status === 400);
  verificar('data invalida no decidir retorna 400',
    (await enviar('POST', '/api/triagem/decidir', {
      colaboradorId: 1, data: '2026-02-30', status: 'ok',
    })).status === 400);

  verificar('decididos sem parametro retorna 400',
    (await pegar('/api/triagem/decididos')).status === 400);
  verificar('decididos com mes 13 retorna 400',
    (await pegar('/api/triagem/decididos?mes=' + mes.slice(0, 4) + '-13')).status === 400);
  verificar('decididos com colaboradorId invalido retorna 400',
    (await pegar('/api/triagem/decididos?mes=' + mes + '&colaboradorId=0')).status === 400);

  verificar('ajustes sem parametro retorna 400',
    (await pegar('/api/triagem/ajustes')).status === 400);
  verificar('ajustes com mes 13 retorna 400',
    (await pegar('/api/triagem/ajustes?mes=' + mes.slice(0, 4) + '-13')).status === 400);

  // ==========================================================================
  // 12. Ajuste de batida
  //
  // CENARIO: Carla (DU-2, "so entrada"). NAO o Diego (divida 38).
  // ==========================================================================
  console.log('\nAjuste de batida (v10)');

  const antesDoAjuste = await pegar(
    '/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + dataCarla
  );

  verificar('Carla comeca pendente em DU-2',
    antesDoAjuste.corpo && antesDoAjuste.corpo.calculo &&
    antesDoAjuste.corpo.calculo.status === 'pendente',
    antesDoAjuste.corpo && antesDoAjuste.corpo.calculo
      ? antesDoAjuste.corpo.calculo.status : 'sem corpo');

  const faltandoAntes = (antesDoAjuste.corpo &&
    antesDoAjuste.corpo.calculo &&
    antesDoAjuste.corpo.calculo.detalhe &&
    antesDoAjuste.corpo.calculo.detalhe.faltando) || [];

  verificar('Carla comeca faltando 3 batidas', faltandoAntes.length === 3,
    'veio ' + faltandoAntes.length + ': ' + faltandoAntes.join(','));

  // --- 1. lancamento aceito ----------------------------------------------
  const ajuste1 = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: CARLA,
    data: dataCarla,
    tipo: 'saida_almoco',
    hora: '11:00',
    motivo: 'Esqueceu de bater a saida do almoco',
    autorId: ADMIN,
  });

  verificar('Ajuste aceito (201)', ajuste1.status === 201,
    'veio ' + ajuste1.status + ' ' +
    JSON.stringify(ajuste1.corpo || {}).slice(0, 160));
  verificar('marcacaoId devolvido',
    ajuste1.corpo && ajuste1.corpo.ajuste &&
    Number.isInteger(ajuste1.corpo.ajuste.marcacaoId));
  verificar('Autor resolvido pelo nome',
    ajuste1.corpo && ajuste1.corpo.ajuste &&
    ajuste1.corpo.ajuste.autor_nome === 'Administrador',
    ajuste1.corpo && ajuste1.corpo.ajuste
      ? ajuste1.corpo.ajuste.autor_nome : 'sem corpo');
  verificar('Timestamp gravado com a hora informada',
    ajuste1.corpo && ajuste1.corpo.ajuste &&
    ajuste1.corpo.ajuste.timestamp === dataCarla + ' 11:00:00',
    ajuste1.corpo && ajuste1.corpo.ajuste
      ? ajuste1.corpo.ajuste.timestamp : 'sem corpo');

  const faltando1 = (ajuste1.corpo && ajuste1.corpo.calculo_atualizado &&
    ajuste1.corpo.calculo_atualizado.detalhe &&
    ajuste1.corpo.calculo_atualizado.detalhe.faltando) || [];

  verificar('Faltando diminuiu de 3 para 2', faltando1.length === 2,
    'veio ' + faltando1.length);
  verificar('Ciclo ainda incompleto: pendencia_resolvida false',
    ajuste1.corpo && ajuste1.corpo.pendencia_resolvida === false);

  // --- 2. completa o ciclo ------------------------------------------------
  const ajuste2 = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: CARLA,
    data: dataCarla,
    tipo: 'retorno_almoco',
    hora: '11:30',
    motivo: 'Batida faltante lancada pelo RH',
    autorId: ADMIN,
  });

  verificar('Segunda batida aceita (201)', ajuste2.status === 201,
    'veio ' + ajuste2.status);

  const ajuste3 = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: CARLA,
    data: dataCarla,
    tipo: 'saida',
    hora: '14:00',
    motivo: 'Batida faltante lancada pelo RH',
    autorId: ADMIN,
  });

  verificar('Terceira batida aceita (201)', ajuste3.status === 201,
    'veio ' + ajuste3.status);
  verificar('Ciclo completo: status ok',
    ajuste3.corpo && ajuste3.corpo.calculo_atualizado &&
    ajuste3.corpo.calculo_atualizado.status === 'ok',
    ajuste3.corpo && ajuste3.corpo.calculo_atualizado
      ? ajuste3.corpo.calculo_atualizado.status : 'sem corpo');
  verificar('Ciclo completo: realizado calculado',
    ajuste3.corpo && ajuste3.corpo.calculo_atualizado &&
    typeof ajuste3.corpo.calculo_atualizado.realizado_min === 'number',
    ajuste3.corpo && ajuste3.corpo.calculo_atualizado
      ? String(ajuste3.corpo.calculo_atualizado.realizado_min) : 'sem corpo');
  verificar('pendencia_resolvida true',
    ajuste3.corpo && ajuste3.corpo.pendencia_resolvida === true);
  verificar('pendencias_restantes_no_dia zero',
    ajuste3.corpo && ajuste3.corpo.pendencias_restantes_no_dia === 0,
    ajuste3.corpo ? String(ajuste3.corpo.pendencias_restantes_no_dia) : 'sem corpo');

  const marcacao3 = ajuste3.corpo && ajuste3.corpo.ajuste
    ? ajuste3.corpo.ajuste.marcacaoId : null;

  // --- 3. backlog reflete ------------------------------------------------
  const resumoAposAjuste = await pegar('/api/triagem/resumo?mes=' + mes);
  verificar('Backlog caiu para ' + (BACKLOG_ESPERADO - 1),
    resumoAposAjuste.corpo && resumoAposAjuste.corpo.backlog &&
    resumoAposAjuste.corpo.backlog.total === BACKLOG_ESPERADO - 1,
    resumoAposAjuste.corpo && resumoAposAjuste.corpo.backlog
      ? 'veio ' + resumoAposAjuste.corpo.backlog.total : 'sem corpo');

  // --- 4. travas do ajuste ----------------------------------------------
  const tipoRepetido = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: CARLA,
    data: dataCarla,
    tipo: 'saida',
    hora: '15:00',
    motivo: 'tentativa duplicada',
    autorId: ADMIN,
  });
  verificar('tipo repetido retorna 409', tipoRepetido.status === 409,
    'veio ' + tipoRepetido.status);
  verificar('Codigo MARCACAO_JA_EXISTE',
    tipoRepetido.corpo && tipoRepetido.corpo.erro === 'MARCACAO_JA_EXISTE');
  verificar('Detalhe traz marcacao_existente',
    tipoRepetido.corpo && typeof tipoRepetido.corpo.marcacao_existente === 'string',
    tipoRepetido.corpo ? String(tipoRepetido.corpo.marcacao_existente) : 'sem corpo');

  await enviar('POST', '/api/triagem/decidir', {
    colaboradorId: BRUNO,
    data: dataBruno,
    status: 'falta_justificada',
    motivo: 'para testar a trava',
    decididoPor: ADMIN,
  });

  const diaDecidido = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: BRUNO,
    data: dataBruno,
    tipo: 'entrada',
    hora: '09:00',
    motivo: 'tentativa em dia decidido',
    autorId: ADMIN,
  });
  verificar('dia decidido retorna 409', diaDecidido.status === 409,
    'veio ' + diaDecidido.status);
  verificar('Codigo DIA_JA_DECIDIDO',
    diaDecidido.corpo && diaDecidido.corpo.erro === 'DIA_JA_DECIDIDO');
  verificar('Detalhe traz status_atual',
    diaDecidido.corpo && diaDecidido.corpo.status_atual === 'falta_justificada',
    diaDecidido.corpo ? String(diaDecidido.corpo.status_atual) : 'sem corpo');

  const motivoVazio = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: CARLA,
    data: diasUteisAtras(4),
    tipo: 'saida',
    hora: '17:00',
    motivo: '',
    autorId: ADMIN,
  });
  verificar('motivo vazio retorna 400', motivoVazio.status === 400,
    'veio ' + motivoVazio.status);
  verificar('Codigo MOTIVO_OBRIGATORIO no ajuste',
    motivoVazio.corpo && motivoVazio.corpo.erro === 'MOTIVO_OBRIGATORIO');

  const tipoInvalido = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: CARLA,
    data: diasUteisAtras(4),
    tipo: 'almoco',
    hora: '12:00',
    motivo: 'tipo fora do CHECK',
    autorId: ADMIN,
  });
  verificar('tipo invalido retorna 400', tipoInvalido.status === 400,
    'veio ' + tipoInvalido.status);
  verificar('Codigo TIPO_INVALIDO',
    tipoInvalido.corpo && tipoInvalido.corpo.erro === 'TIPO_INVALIDO');

  const dataFutura = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: CARLA,
    data: futuro,
    tipo: 'saida',
    hora: '17:00',
    motivo: 'data futura',
    autorId: ADMIN,
  });
  verificar('data futura retorna 400', dataFutura.status === 400,
    'veio ' + dataFutura.status);
  verificar('Codigo DATA_FUTURA',
    dataFutura.corpo && dataFutura.corpo.erro === 'DATA_FUTURA');

  // ==========================================================================
  // 12b. Cancelamento de ajuste (v10)
  //
  // MODELO MENTAL CORRETO (v10):
  //
  //   totalSem = quantidade de batidas ATIVAS no mes
  //   totalCom = quantidade de batidas no mes, ativas + canceladas
  //
  //   AO CANCELAR UMA BATIDA:
  //     totalSem   -> cai 1        (a batida deixou de ser ativa)
  //     totalCom   -> NAO MUDA     (ela ja estava na lista, so mudou de estado)
  //     diferenca  -> sobe 1
  //
  //   A v9 pedia totalCom+1 e falhou 3 vezes. Nao existe esse +1: a linha ja
  //   estava contada antes do cancelamento.
  // ==========================================================================
  console.log('\nCancelamento de ajuste (v10)');

  const semCanceladosAntes = await pegar('/api/triagem/ajustes?mes=' + mes);
  const comCanceladosAntes = await pegar(
    '/api/triagem/ajustes?mes=' + mes + '&incluirCancelados=1'
  );

  const totalSemAntes = (semCanceladosAntes.corpo && semCanceladosAntes.corpo.total) || 0;
  const totalComAntes = (comCanceladosAntes.corpo && comCanceladosAntes.corpo.total) || 0;

  verificar('Lista de ajustes ativos tem 3 batidas',
    totalSemAntes === 3,
    'veio ' + totalSemAntes + ' (a secao 12 lancou 3 nesta execucao)');

  verificar('Historico do mes e >= que as ativas',
    totalComAntes >= totalSemAntes,
    'com ' + totalComAntes + ' vs sem ' + totalSemAntes);

  // --- cancela a ultima (saida, 14:00) -----------------------------------
  const cancelar = await enviar(
    'DELETE',
    '/api/triagem/ajuste?marcacaoId=' + marcacao3 +
    '&motivo=' + encodeURIComponent('Teste de cancelamento') +
    '&autorId=' + ADMIN
  );
  verificar('Cancelamento aceito (200)', cancelar.status === 200,
    'veio ' + cancelar.status + ' ' +
    JSON.stringify(cancelar.corpo || {}).slice(0, 160));
  verificar('Calculo voltou a pendente',
    cancelar.corpo && cancelar.corpo.calculo_atualizado &&
    cancelar.corpo.calculo_atualizado.status === 'pendente',
    cancelar.corpo && cancelar.corpo.calculo_atualizado
      ? cancelar.corpo.calculo_atualizado.status : 'sem corpo');

  const faltandoAposCancelar = (cancelar.corpo &&
    cancelar.corpo.calculo_atualizado &&
    cancelar.corpo.calculo_atualizado.detalhe &&
    cancelar.corpo.calculo_atualizado.detalhe.faltando) || [];

  verificar('Faltando voltou a crescer', faltandoAposCancelar.length === 1,
    'veio ' + faltandoAposCancelar.length + ': ' + faltandoAposCancelar.join(','));

  // --- listas DEPOIS do cancelamento desta execucao ----------------------
  const semCanceladosDepois = await pegar('/api/triagem/ajustes?mes=' + mes);
  const comCanceladosDepois = await pegar(
    '/api/triagem/ajustes?mes=' + mes + '&incluirCancelados=1'
  );

  const totalSemDepois = (semCanceladosDepois.corpo && semCanceladosDepois.corpo.total) || 0;
  const totalComDepois = (comCanceladosDepois.corpo && comCanceladosDepois.corpo.total) || 0;

  verificar('Lista sem cancelados caiu em 1',
    totalSemDepois === totalSemAntes - 1,
    'antes ' + totalSemAntes + ', depois ' + totalSemDepois);

  verificar('Historico do mes nao mudou ao cancelar',
    totalComDepois === totalComAntes,
    'antes ' + totalComAntes + ', depois ' + totalComDepois +
    ' (cancelar muda o estado da batida, nao o numero de linhas)');

  verificar('Diferenca entre as listas aumentou em 1',
    (totalComDepois - totalSemDepois) === (totalComAntes - totalSemAntes) + 1,
    'diferenca antes ' + (totalComAntes - totalSemAntes) +
    ', depois ' + (totalComDepois - totalSemDepois));

  const cancelada = ((comCanceladosDepois.corpo &&
    comCanceladosDepois.corpo.ajustes) || [])
    .find((a) => a.marcacaoId === marcacao3);
  verificar('canceladaEm preenchido', Boolean(cancelada && cancelada.canceladaEm),
    cancelada ? String(cancelada.canceladaEm) : 'nao encontrada');
  verificar('canceladaPorNome resolvido',
    Boolean(cancelada && cancelada.canceladaPorNome === 'Administrador'),
    cancelada ? String(cancelada.canceladaPorNome) : 'nao encontrada');
  verificar('motivoCancelamento gravado',
    Boolean(cancelada && cancelada.motivoCancelamento === 'Teste de cancelamento'),
    cancelada ? String(cancelada.motivoCancelamento) : 'nao encontrada');

  // --- travas do cancelamento -------------------------------------------
  const cancelarDeNovo = await enviar(
    'DELETE',
    '/api/triagem/ajuste?marcacaoId=' + marcacao3 +
    '&motivo=de novo&autorId=' + ADMIN
  );
  verificar('segundo cancelamento retorna 409', cancelarDeNovo.status === 409,
    'veio ' + cancelarDeNovo.status);
  verificar('Codigo JA_CANCELADA',
    cancelarDeNovo.corpo && cancelarDeNovo.corpo.erro === 'JA_CANCELADA');

  const semMotivoCancel = await enviar(
    'DELETE',
    '/api/triagem/ajuste?marcacaoId=' + marcacao3 + '&motivo=&autorId=' + ADMIN
  );
  verificar('cancelamento sem motivo retorna 400',
    semMotivoCancel.status === 400, 'veio ' + semMotivoCancel.status);
  verificar('Codigo MOTIVO_OBRIGATORIO no cancelamento',
    semMotivoCancel.corpo && semMotivoCancel.corpo.erro === 'MOTIVO_OBRIGATORIO');

  const idInvalido = await enviar(
    'DELETE',
    '/api/triagem/ajuste?marcacaoId=0&motivo=teste&autorId=' + ADMIN
  );
  verificar('marcacaoId invalido retorna 400', idInvalido.status === 400,
    'veio ' + idInvalido.status);
  verificar('Codigo DADOS_INVALIDOS',
    idInvalido.corpo && idInvalido.corpo.erro === 'DADOS_INVALIDOS');

  // ==========================================================================
  // 12c. Limpeza e restauracao do estado
  // ==========================================================================
  const limpezaFinal = await limparAjustesAtivos(mes, ADMIN);

  verificar('Limpeza final cancelou todas as batidas ativas',
    limpezaFinal.canceladas >= 2 && limpezaFinal.falhas === 0,
    'canceladas ' + limpezaFinal.canceladas + ', falhas ' + limpezaFinal.falhas);

  const reverterBruno = await enviar(
    'DELETE',
    '/api/triagem/decidir?colaboradorId=' + BRUNO + '&data=' + dataBruno
  );
  verificar('Decisao do Bruno (feita na secao 12) revertida',
    reverterBruno.status === 200,
    'veio ' + reverterBruno.status);

  // ==========================================================================
  // 13. Estado final
  // ==========================================================================
  console.log('\nEstado final');

  const resumoFinal = await pegar('/api/triagem/resumo?mes=' + mes);
  verificar('Backlog voltou a ' + BACKLOG_ESPERADO,
    resumoFinal.corpo && resumoFinal.corpo.backlog &&
    resumoFinal.corpo.backlog.total === BACKLOG_ESPERADO,
    resumoFinal.corpo && resumoFinal.corpo.backlog
      ? 'veio ' + resumoFinal.corpo.backlog.total + ' (rode node re-seed.js se persistir)'
      : 'sem corpo');

  const ajustesFinal = await pegar('/api/triagem/ajustes?mes=' + mes);
  verificar('Nenhuma batida de ajuste ativa sobrando',
    ajustesFinal.corpo && ajustesFinal.corpo.total === 0,
    ajustesFinal.corpo ? 'veio ' + ajustesFinal.corpo.total : 'sem corpo');

  const carlaFinal = await pegar(
    '/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + dataCarla
  );
  verificar('Carla voltou a pendente em DU-2',
    carlaFinal.corpo && carlaFinal.corpo.calculo &&
    carlaFinal.corpo.calculo.status === 'pendente',
    carlaFinal.corpo && carlaFinal.corpo.calculo
      ? carlaFinal.corpo.calculo.status : 'sem corpo');

  const faltandoCarlaFinal = (carlaFinal.corpo &&
    carlaFinal.corpo.calculo &&
    carlaFinal.corpo.calculo.detalhe &&
    carlaFinal.corpo.calculo.detalhe.faltando) || [];

  verificar('Carla voltou a faltar 3 batidas',
    faltandoCarlaFinal.length === 3,
    'veio ' + faltandoCarlaFinal.length);

  // --- divida 40: mesmo campo, mesmo caminho, nas duas leituras -----------
  const pendenciasFinal = await pegar('/api/triagem/pendencias?mes=' + mes);
  const pendenciaCarla = ((pendenciasFinal.corpo &&
    pendenciasFinal.corpo.pendencias) || [])
    .find((p) => p.colaboradorId === CARLA);

  verificar('detalhe.faltando existe no primeiro nivel em /pendencias (divida 40)',
    Boolean(pendenciaCarla && pendenciaCarla.detalhe &&
      Array.isArray(pendenciaCarla.detalhe.faltando)),
    pendenciaCarla && pendenciaCarla.detalhe
      ? 'chaves: ' + Object.keys(pendenciaCarla.detalhe).join(',')
      : 'pendencia da Carla nao encontrada');

  verificar('detalhe.faltando tem 3 itens em /pendencias',
    Boolean(pendenciaCarla && pendenciaCarla.detalhe &&
      pendenciaCarla.detalhe.faltando &&
      pendenciaCarla.detalhe.faltando.length === 3),
    pendenciaCarla && pendenciaCarla.detalhe
      ? 'veio ' + ((pendenciaCarla.detalhe.faltando || []).length)
      : 'sem detalhe');

  verificar('detalhe.faltando de /pendencias igual ao de /calculo/dia',
    Boolean(pendenciaCarla && pendenciaCarla.detalhe &&
      pendenciaCarla.detalhe.faltando) &&
    JSON.stringify(pendenciaCarla.detalhe.faltando) ===
      JSON.stringify(faltandoCarlaFinal),
    pendenciaCarla && pendenciaCarla.detalhe
      ? JSON.stringify(pendenciaCarla.detalhe.faltando) +
        ' vs ' + JSON.stringify(faltandoCarlaFinal)
      : 'sem detalhe');

  verificar('detalhe_calculo mantido para compatibilidade',
    Boolean(pendenciaCarla && pendenciaCarla.detalhe &&
      pendenciaCarla.detalhe.detalhe_calculo));

  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((erro) => {
  console.error('\nFalha no teste: ' + erro.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});