// ============================================================================
// Teste do motor de calculo de horas
//
// CORRECAO v6 (17/11/2026) — LIMPEZA DE ESTADO ANTES DE RODAR (divida 41)
//
// SINTOMA: a suite herdava estado de execucoes anteriores — decisoes de
// status_dia e batidas de ajuste — e falhava verificacoes SEM NENHUM DEFEITO
// NO MOTOR. Uma decisao de "falta_justificada" em DU-1 fazia o dia que devia
// ser 'ok' voltar 'falta_justificada'; uma batida de ajuste completava um
// ciclo que devia estar quebrado.
//
// A testar-triagem ganhou limpeza propria na v5. A testar-relatorio e a
// testar-ciencia ganharam na Etapa 14. A testar-calculo nunca ganhou — e e a
// PRIMEIRA da sequencia de verificacao do roadmap, entao roda no estado que a
// sessao anterior deixou.
//
// CORRECAO: limpeza de estado no inicio, restrita a JANELA QUE A SUITE LE.
//   - status_dia do mes de teste, a partir de DU-4 (o dia mais antigo que a
//     suite consulta) — decisoes fora dessa janela nao afetam assercao alguma;
//   - batidas de ajuste ativas do mesmo intervalo, canceladas pela regra de
//     negocio (nunca por DELETE em marcacao);
//   - o script REPORTA quantos registros tratou, e o estado final confere a
//     contagem.
//
// POR QUE DELETAR status_dia E ACEITAVEL AQUI: e banco de desenvolvimento — o
// usuario em producao nao roda suite — e a suite roda logo apos o re-seed no
// bloco de verificacao do roadmap. A limpeza existe para o caso de execucao
// interrompida, nao para uso normal.
//
// POR QUE CANCELAR E NAO APAGAR marcacao: este projeto nao apaga marcacao.
// Cancelar marca cancelada_em e preserva a cadeia de hash. Um DELETE quebraria
// a cadeia inteira do colaborador.
//
// O QUE ESTA SUITE NAO TOCA: fechamento_periodo, ciencia_espelho,
// relatorio_emissao. Nenhuma assercao daqui depende delas, e mexer nelas
// criaria efeito colateral em outras suites.
//
// ---------------------------------------------------------------------------
// CORRECAO v5 (11/11/2026) — CONTAGEM DE STATUS INCOMPLETA (divida 34)
//
// SINTOMA: a verificacao "Contagem de status soma o total" falhava sempre:
//
//   {"dias":30,"dias_ok":4,"dias_pendentes":14,"dias_feriado":0,
//    "dias_folga":8,"dias_falta":0,"dias_ajustado":0,"dias_nao_iniciado":4,...}
//
// Somando as seis parcelas do teste: 4 + 14 + 0 + 8 + 0 + 0 = 26. Mas dias = 30.
// Faltavam exatamente os 4 de dias_nao_iniciado.
//
// CAUSA: a assercao foi escrita quando o motor tinha SEIS categorias. A regra
// do inicio da contagem (09/11/2026) acrescentou a setima — NAO_INICIADO.
// O motor passou a conta-la; o teste nao passou a soma-la.
//
// ---------------------------------------------------------------------------
// CORRECAO v4 (09/11/2026) — DATAS EM DIA UTIL
//
// A v3 usava diaAtras(1..3) em dias CORRIDOS. Rodando num domingo, D-1 caia no
// sabado e o teste falhava com status 'folga' onde esperava 'ok'. O re-seed v5
// passou a gerar os cenarios em DIAS UTEIS relativos; este arquivo acompanha.
//
// Historico:
//   v6 — limpeza de estado antes de rodar (divida 41)
//   v5 — contagem de status inclui dias_nao_iniciado (divida 34)
//   v4 — cenarios em dia util, alinhados ao re-seed v5
//   v3 — dia com ciclo completo usa D-1
//   v2 — criacao
//
// Uso: node testar-calculo.js
// ============================================================================

const { calendario } = require('../backend/src/compartilhado/calendario-cenarios.js');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const calculo = require('../backend/src/dominio/calculo.js');
const { obterBanco, fecharBanco } = require('../backend/src/config/banco.js');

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
  const r = await fetch(BASE + caminho);
  return { status: r.status, corpo: await r.json().catch(() => null) };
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
 * Recua N dias UTEIS a partir de hoje.
 *
 * IDENTICO ao criterio do re-seed. Se os dois divergirem, o teste volta a
 * apontar para o dia errado.
 */
function diasUteisAtras(quantidade) {
  const d = new Date();
  let encontrados = 0;
  for (let i = 1; i <= 30; i++) {
    d.setDate(d.getDate() - 1);
    if (ehDiaUtil(d)) {
      encontrados++;
      if (encontrados === quantidade) {
        return formatarData(d);
      }
    }
  }
  throw new Error(
    'Nao foi possivel encontrar ' + quantidade + ' dias uteis nos ultimos 30 dias.'
  );
}

function hojeInfo() {
  const d = new Date();
  return {
    data: formatarData(d),
    diaUtil: d.getDay() >= 1 && d.getDay() <= 5,
  };
}

// ============================================================================
// LIMPEZA DE ESTADO (v6 — divida 41)
// ============================================================================

/**
 * Limpa o estado que esta suite LE, restrito a janela que ela consulta.
 *
 * NAO toca em: fechamento_periodo, ciencia_espelho, relatorio_emissao,
 * marcacao original (as batidas do seed), escala, colaborador.
 *
 * TOCA em: status_dia (decisoes) e marcacao de AJUSTE ativa (cancelada por
 * regra de negocio, nunca por DELETE).
 */
function limparEstado(banco, mes, desdeData) {
  // ---------------------------------------------------------------- decisoes
  const decisoes = banco
    .prepare(
      `SELECT COUNT(*) AS n FROM status_dia
        WHERE substr(data, 1, 7) = ? AND data >= ?`
    )
    .get(mes, desdeData);

  const totalDecisoes = decisoes ? decisoes.n : 0;

  let decisoesRemovidas = 0;
  if (totalDecisoes > 0) {
    const r = banco
      .prepare(
        `DELETE FROM status_dia
          WHERE substr(data, 1, 7) = ? AND data >= ?`
      )
      .run(mes, desdeData);
    decisoesRemovidas = r && r.changes ? r.changes : 0;
  }

  // ------------------------------------------------- ajustes ativos (batidas)
  //
  // Marcacoes criadas por POST /api/triagem/ajuste tem dispositivo='ajuste' e
  // cancelada_em NULL. Cancelar e obrigatorio: completar um ciclo que devia
  // estar quebrado faz a assercao "3 de 4 = pendente" falhar.
  let ajustesCancelados = 0;
  const ajustesAtivos = banco
    .prepare(
      `SELECT id FROM marcacao
        WHERE cancelada_em IS NULL
          AND dispositivo = 'ajuste'
          AND substr(timestamp_servidor, 1, 7) = ?
          AND substr(timestamp_servidor, 1, 10) >= ?`
    )
    .all(mes, desdeData);

  if (ajustesAtivos.length > 0) {
    const cancelar = banco.prepare(
      `UPDATE marcacao
          SET cancelada_em = datetime('now', 'localtime'),
              motivo_cancelamento = 'Limpeza da suite testar-calculo (divida 41)'
        WHERE id = ? AND cancelada_em IS NULL`
    );

    for (const m of ajustesAtivos) {
      const r = cancelar.run(m.id);
      if (r && r.changes > 0) ajustesCancelados++;
    }
  }

  return { totalDecisoes, decisoesRemovidas, ajustesCancelados };
}

// ============================================================================
// PARTE A: motor puro
// ============================================================================

function testarMotor() {
  console.log('\n=== Motor puro ===\n');

  // ---------------------------------------------- tolerancia
  console.log('Tolerancia de 5 minutos');

  const t0 = calculo.aplicarTolerancia(0);
  verificar('Saldo 0 e absorvido', t0.saldo === 0 && t0.absorvido === true);

  const tMais5 = calculo.aplicarTolerancia(5);
  verificar('+5 min absorvido (limiar exato)',
    tMais5.saldo === 0 && tMais5.absorvido === true);

  const tMenos5 = calculo.aplicarTolerancia(-5);
  verificar('-5 min absorvido (limiar exato)',
    tMenos5.saldo === 0 && tMenos5.absorvido === true);

  const tMais6 = calculo.aplicarTolerancia(6);
  verificar('+6 min conta INTEGRAL (saldo 6, nao 1)',
    tMais6.saldo === 6 && tMais6.absorvido === false,
    'veio saldo ' + tMais6.saldo);

  const tMenos8 = calculo.aplicarTolerancia(-8);
  verificar('-8 min conta INTEGRAL (saldo -8, nao -3)',
    tMenos8.saldo === -8 && tMenos8.absorvido === false,
    'veio saldo ' + tMenos8.saldo);

  const tMais120 = calculo.aplicarTolerancia(120);
  verificar('+120 min conta integral', tMais120.saldo === 120);

  // ---------------------------------------------- conversao
  console.log('\nConversao de horario');

  verificar('08:00 = 480 min', calculo.horaEmMinutos('08:00') === 480);
  verificar('17:00 = 1020 min', calculo.horaEmMinutos('17:00') === 1020);
  verificar('23:30 = 1410 min', calculo.horaEmMinutos('23:30') === 1410);
  verificar('Entrada invalida retorna null', calculo.horaEmMinutos('xx') === null);
  verificar('formatarMinutos(480) = 08:00', calculo.formatarMinutos(480) === '08:00');
  verificar('formatarMinutos(485) = 08:05', calculo.formatarMinutos(485) === '08:05');
  verificar('formatarMinutos(-8) = -00:08', calculo.formatarMinutos(-8) === '-00:08');

  // ---------------------------------------------- minutos previstos
  console.log('\nMinutos previstos');

  const escalaAna = {
    hora_entrada: '08:00', hora_saida_almoco: '12:00',
    hora_retorno_almoco: '13:00', hora_saida: '17:00',
    carga_liquida_min: 480, intervalo_min: 60, tipo: 'trabalho',
  };
  verificar('Ana: 480 min previstos', calculo.minutosPrevistos(escalaAna) === 480);

  const escalaCarla = {
    hora_entrada: '08:00', hora_saida_almoco: '11:00',
    hora_retorno_almoco: '11:00', hora_saida: '14:00',
    carga_liquida_min: 360, intervalo_min: 0, tipo: 'trabalho',
  };
  verificar('Carla: 360 min previstos (sem almoco)',
    calculo.minutosPrevistos(escalaCarla) === 360);

  const escalaSemCarga = {
    hora_entrada: '08:00', hora_saida_almoco: '12:00',
    hora_retorno_almoco: '13:00', hora_saida: '17:00',
  };
  verificar('Sem carga_liquida_min, deriva 480 dos horarios',
    calculo.minutosPrevistos(escalaSemCarga) === 480);

  // ---------------------------------------------- minutos trabalhados
  console.log('\nMinutos trabalhados');

  const data = '2026-11-04';
  const completo = [
    { tipo: 'entrada', timestamp_servidor: data + ' 08:00:00' },
    { tipo: 'saida_almoco', timestamp_servidor: data + ' 12:00:00' },
    { tipo: 'retorno_almoco', timestamp_servidor: data + ' 13:00:00' },
    { tipo: 'saida', timestamp_servidor: data + ' 17:00:00' },
  ];

  const rCompleto = calculo.minutosTrabalhados(completo, data);
  verificar('Ciclo completo = 480 min', rCompleto && rCompleto.total === 480,
    rCompleto ? 'veio ' + rCompleto.total : 'null');
  verificar('Manha = 240 min', rCompleto && rCompleto.manha === 240);
  verificar('Tarde = 240 min', rCompleto && rCompleto.tarde === 240);

  const tresDe4 = completo.slice(0, 3);
  verificar('3 de 4 retorna null', calculo.minutosTrabalhados(tresDe4, data) === null);

  const soEntrada = [completo[0]];
  verificar('So entrada retorna null', calculo.minutosTrabalhados(soEntrada, data) === null);
  verificar('Sem marcacao retorna null', calculo.minutosTrabalhados([], data) === null);

  const impossivel = [
    { tipo: 'entrada', timestamp_servidor: data + ' 12:00:00' },
    { tipo: 'saida_almoco', timestamp_servidor: data + ' 08:00:00' },
    { tipo: 'retorno_almoco', timestamp_servidor: data + ' 13:00:00' },
    { tipo: 'saida', timestamp_servidor: data + ' 17:00:00' },
  ];
  verificar('Sequencia impossivel retorna null',
    calculo.minutosTrabalhados(impossivel, data) === null);

  const misturado = completo.map((m) => ({
    ...m, timestamp_servidor: '2026-11-05' + m.timestamp_servidor.slice(10),
  }));
  verificar('Marcacao de outro dia nao conta',
    calculo.minutosTrabalhados(misturado, data) === null);

  // ---------------------------------------------- calcularDia
  console.log('\ncalcularDia: precedencia');

  const comDecisao = calculo.calcularDia({
    data, escala: escalaAna, marcacoes: completo,
    statusDia: { status: 'falta_justificada', motivo: 'atestado', decidido_por: 6 },
    feriado: null,
  });
  verificar('Status decidido prevalece sobre ciclo completo',
    comDecisao.status === 'falta_justificada', 'veio ' + comDecisao.status);
  verificar('Status decidido carrega o motivo', comDecisao.motivo === 'atestado');
  verificar('Status decidido nao calcula saldo', comDecisao.saldo_min === null);

  const comFeriado = calculo.calcularDia({
    data, escala: escalaAna, marcacoes: [],
    statusDia: null, feriado: { descricao: 'Teste', origem: 'manual' },
  });
  verificar('Feriado prevalece sobre sem marcacao', comFeriado.status === 'feriado');
  verificar('Feriado tem saldo 0', comFeriado.saldo_min === null);

  const semEscala = calculo.calcularDia({
    data, escala: null, marcacoes: [], statusDia: null, feriado: null,
  });
  verificar('Sem escala = folga', semEscala.status === 'folga');
  verificar('Motivo sem_escala_para_a_data', semEscala.motivo === 'sem_escala_para_a_data');

  const incompleto = calculo.calcularDia({
    data, escala: escalaAna, marcacoes: tresDe4, statusDia: null, feriado: null,
  });
  verificar('3 de 4 = pendente', incompleto.status === 'pendente');
  verificar('Motivo ciclo_quebrado', incompleto.motivo === 'ciclo_quebrado');
  verificar('Minutos realizados null', incompleto.realizado_min === null);
  verificar('Faltando inclui saida',
    incompleto.detalhe.faltando && incompleto.detalhe.faltando.includes('saida'));

  const vazio = calculo.calcularDia({
    data, escala: escalaAna, marcacoes: [], statusDia: null, feriado: null,
  });
  verificar('Sem marcacao = pendente', vazio.status === 'pendente');
  verificar('Motivo sem_marcacao', vazio.motivo === 'sem_marcacao');

  const exato = calculo.calcularDia({
    data, escala: escalaAna, marcacoes: completo, statusDia: null, feriado: null,
  });
  verificar('Ciclo exato = ok', exato.status === 'ok');
  verificar('Realizado 480', exato.realizado_min === 480);
  verificar('Saldo 0', exato.saldo_min === 0);
  verificar('Absorvido', exato.absorvido === true);
  verificar('Previsto 480', exato.previsto_min === 480);

  const seisMais = [
    completo[0], completo[1], completo[2],
    { tipo: 'saida', timestamp_servidor: data + ' 17:06:00' },
  ];
  const rSeis = calculo.calcularDia({
    data, escala: escalaAna, marcacoes: seisMais, statusDia: null, feriado: null,
  });
  verificar('6 min a mais: status ok', rSeis.status === 'ok');
  verificar('6 min a mais: realizado 486', rSeis.realizado_min === 486);
  verificar('6 min a mais: saldo +6 (integral)', rSeis.saldo_min === 6,
    'veio ' + rSeis.saldo_min);
  verificar('6 min a mais: nao absorvido', rSeis.absorvido === false);

  const cincoMais = [
    completo[0], completo[1], completo[2],
    { tipo: 'saida', timestamp_servidor: data + ' 17:05:00' },
  ];
  const rCinco = calculo.calcularDia({
    data, escala: escalaAna, marcacoes: cincoMais, statusDia: null, feriado: null,
  });
  verificar('5 min a mais: saldo 0 (absorvido)', rCinco.saldo_min === 0);
  verificar('5 min a mais: absorvido true', rCinco.absorvido === true);

  const oitoMenos = [
    completo[0], completo[1], completo[2],
    { tipo: 'saida', timestamp_servidor: data + ' 16:52:00' },
  ];
  const rOito = calculo.calcularDia({
    data, escala: escalaAna, marcacoes: oitoMenos, statusDia: null, feriado: null,
  });
  verificar('8 min a menos: saldo -8 (integral)', rOito.saldo_min === -8,
    'veio ' + rOito.saldo_min);

  // ---------------------------------------------- periodo
  console.log('\ncalcularPeriodo (contrato dual)');

  const periodoResultados = calculo.calcularPeriodo([exato, incompleto, vazio]);
  verificar('[resultados] Total de dias 3', periodoResultados.totais.dias === 3);
  verificar('[resultados] 1 ok', periodoResultados.totais.dias_ok === 1,
    'veio ' + periodoResultados.totais.dias_ok);
  verificar('[resultados] 2 pendentes', periodoResultados.totais.dias_pendentes === 2,
    'veio ' + periodoResultados.totais.dias_pendentes);
  verificar('[resultados] Tem pendencia', periodoResultados.totais.tem_pendencia === true);
  verificar('[resultados] Previsto soma so os calculaveis',
    periodoResultados.totais.previsto_min === 1440,
    'veio ' + periodoResultados.totais.previsto_min);

  const periodoBruto = calculo.calcularPeriodo([
    { data, escala: escalaAna, marcacoes: completo, statusDia: null, feriado: null },
    { data, escala: escalaAna, marcacoes: tresDe4, statusDia: null, feriado: null },
    { data, escala: escalaAna, marcacoes: [], statusDia: null, feriado: null },
  ]);
  verificar('[bruto] 1 ok', periodoBruto.totais.dias_ok === 1,
    'veio ' + periodoBruto.totais.dias_ok);
  verificar('[bruto] 2 pendentes', periodoBruto.totais.dias_pendentes === 2,
    'veio ' + periodoBruto.totais.dias_pendentes);
  verificar('[bruto] previsto 1440', periodoBruto.totais.previsto_min === 1440,
    'veio ' + periodoBruto.totais.previsto_min);
  verificar('[bruto] realizado 480', periodoBruto.totais.realizado_min === 480,
    'veio ' + periodoBruto.totais.realizado_min);

  const periodoComFolga = calculo.calcularPeriodo([
    exato,
    calculo.calcularDia({ data, escala: null, marcacoes: [], statusDia: null, feriado: null }),
    calculo.calcularDia({ data, escala: escalaAna, marcacoes: [], statusDia: null,
      feriado: { descricao: 'X', origem: 'manual' } }),
  ]);
  verificar('[misto] 1 ok, 1 folga, 1 feriado',
    periodoComFolga.totais.dias_ok === 1 &&
    periodoComFolga.totais.dias_folga === 1 &&
    periodoComFolga.totais.dias_feriado === 1,
    JSON.stringify({
      ok: periodoComFolga.totais.dias_ok,
      folga: periodoComFolga.totais.dias_folga,
      feriado: periodoComFolga.totais.dias_feriado,
    }));
}

// ============================================================================
// PARTE B: API
// ============================================================================

async function testarApi() {
  console.log('\n=== API ===\n');

  // As datas vem do MESMO criterio do re-seed: dias uteis relativos.
  const CEN = calendario();
  const dataDU1 = CEN.DU1;
  const dataDU2 = CEN.DU2;
  const dataDU3 = CEN.DU3;

  // ---------------------------------------------- dia com ciclo completo
  console.log('GET /api/calculo/dia (Ana, ciclo completo em ' + dataDU1 + ')');
  const diaOk = await pegar('/api/calculo/dia?colaboradorId=1&data=' + dataDU1);
  verificar('Status 200', diaOk.status === 200);
  verificar('Status ok', diaOk.corpo && diaOk.corpo.calculo && diaOk.corpo.calculo.status === 'ok',
    diaOk.corpo ? JSON.stringify(diaOk.corpo.calculo).slice(0, 160) : 'sem corpo');
  verificar('Previsto 480', diaOk.corpo && diaOk.corpo.calculo.previsto_min === 480);
  verificar('Realizado 480', diaOk.corpo && diaOk.corpo.calculo.realizado_min === 480);
  verificar('Saldo 0', diaOk.corpo && diaOk.corpo.calculo.saldo_min === 0);
  verificar('pode_decidir false', diaOk.corpo && diaOk.corpo.pode_decidir === false);

  // ---------------------------------------------- ciclo quebrado (Diego DU-1)
  console.log('\nGET /api/calculo/dia (Diego, 3 de 4 em ' + dataDU1 + ')');
  const diaDiego = await pegar('/api/calculo/dia?colaboradorId=4&data=' + dataDU1);
  verificar('Status 200', diaDiego.status === 200);
  verificar('Status pendente', diaDiego.corpo && diaDiego.corpo.calculo.status === 'pendente',
    diaDiego.corpo ? JSON.stringify(diaDiego.corpo.calculo).slice(0, 160) : 'sem corpo');
  verificar('Motivo ciclo_quebrado',
    diaDiego.corpo && diaDiego.corpo.calculo.motivo === 'ciclo_quebrado',
    diaDiego.corpo ? diaDiego.corpo.calculo.motivo : 'sem corpo');
  verificar('Realizado null', diaDiego.corpo && diaDiego.corpo.calculo.realizado_min === null);
  verificar('pode_decidir true', diaDiego.corpo && diaDiego.corpo.pode_decidir === true);

  // ---------------------------------------------- so entrada (Carla DU-2)
  console.log('\nGET /api/calculo/dia (Carla, so entrada em ' + dataDU2 + ')');
  const diaCarla = await pegar('/api/calculo/dia?colaboradorId=3&data=' + dataDU2);
  verificar('Status pendente', diaCarla.corpo && diaCarla.corpo.calculo.status === 'pendente',
    diaCarla.corpo ? JSON.stringify(diaCarla.corpo.calculo).slice(0, 160) : 'sem corpo');
  verificar('Faltando inclui saida_almoco',
    diaCarla.corpo && diaCarla.corpo.calculo.detalhe.faltando &&
    diaCarla.corpo.calculo.detalhe.faltando.includes('saida_almoco'));

  // ---------------------------------------------- sem marcacao (Bruno DU-3)
  console.log('\nGET /api/calculo/dia (Bruno, sem marcacao em ' + dataDU3 + ')');
  const diaBruno = await pegar('/api/calculo/dia?colaboradorId=2&data=' + dataDU3);
  verificar('Status pendente', diaBruno.corpo && diaBruno.corpo.calculo.status === 'pendente',
    diaBruno.corpo ? JSON.stringify(diaBruno.corpo.calculo).slice(0, 160) : 'sem corpo');
  verificar('Motivo sem_marcacao',
    diaBruno.corpo && diaBruno.corpo.calculo.motivo === 'sem_marcacao',
    diaBruno.corpo ? diaBruno.corpo.calculo.motivo : 'sem corpo');

  // ---------------------------------------------- hoje (D0)
  const hj = hojeInfo();
  console.log('\nGET /api/calculo/dia (Ana, hoje ' + hj.data + ', dia util: ' + hj.diaUtil + ')');
  const diaHoje = await pegar('/api/calculo/dia?colaboradorId=1');
  verificar('Hoje pendente', diaHoje.corpo && diaHoje.corpo.calculo.status === 'pendente',
    diaHoje.corpo ? diaHoje.corpo.calculo.status : 'sem corpo');

  if (hj.diaUtil) {
    const motivoHoje = diaHoje.corpo && diaHoje.corpo.calculo.motivo;
    verificar('Motivo sem_marcacao ou ciclo_quebrado (dia em aberto)',
      motivoHoje === 'sem_marcacao' || motivoHoje === 'ciclo_quebrado',
      'motivo: ' + motivoHoje);
  } else {
    verificar('Hoje e fim de semana: motivo sem_escala_para_a_data',
      diaHoje.corpo && diaHoje.corpo.calculo.motivo === 'sem_escala_para_a_data',
      diaHoje.corpo ? 'motivo: ' + diaHoje.corpo.calculo.motivo : 'sem corpo');
  }

  // ---------------------------------------------- data invalida
  console.log('\nGET /api/calculo/dia com data invalida');
  const invalida = await pegar('/api/calculo/dia?colaboradorId=1&data=2026-02-30');
  verificar('Status 400', invalida.status === 400);

  console.log('\nGET /api/calculo/dia com colaborador inexistente');
  const semCol = await pegar('/api/calculo/dia?colaboradorId=9999&data=' + dataDU1);
  verificar('Status 404', semCol.status === 404);

  // ---------------------------------------------- periodo por mes
  const mes = dataDU1.slice(0, 7);
  console.log('\nGET /api/calculo/periodo?mes=' + mes + ' (Ana)');
  const periodoMes = await pegar('/api/calculo/periodo?colaboradorId=1&mes=' + mes);
  verificar('Status 200', periodoMes.status === 200);
  verificar('Origem mes', periodoMes.corpo && periodoMes.corpo.intervalo.origem === 'mes');
  verificar('Dias do mes corretos',
    periodoMes.corpo && periodoMes.corpo.intervalo.dias >= 28,
    periodoMes.corpo ? 'veio ' + periodoMes.corpo.intervalo.dias : 'sem corpo');
  verificar('Retorna array de dias', periodoMes.corpo && Array.isArray(periodoMes.corpo.dias));
  verificar('Totais calculados',
    periodoMes.corpo && periodoMes.corpo.totais && periodoMes.corpo.totais.dias > 0);
  verificar('Previsto nao negativo',
    periodoMes.corpo && periodoMes.corpo.totais.previsto_min >= 0);

  // --- CONTAGEM DE STATUS (divida 34) -----------------------------------
  //
  // SETE categorias, nao seis. A setima — dias_nao_iniciado — cobre os dias
  // anteriores a primeira marcacao do colaborador (regra de 09/11/2026).
  if (periodoMes.corpo && periodoMes.corpo.totais) {
    const t = periodoMes.corpo.totais;
    const somaCategorias =
      t.dias_ok +
      t.dias_pendentes +
      t.dias_feriado +
      t.dias_folga +
      t.dias_falta +
      t.dias_ajustado +
      t.dias_nao_iniciado;

    verificar('Contagem de status soma o total (7 categorias)',
      somaCategorias === t.dias,
      'soma ' + somaCategorias + ' vs dias ' + t.dias +
      ' | ' + JSON.stringify(t));

    verificar('dias_nao_iniciado declarado nos totais',
      typeof t.dias_nao_iniciado === 'number',
      'veio ' + typeof t.dias_nao_iniciado);

    verificar('dias_nao_iniciado nao negativo',
      t.dias_nao_iniciado >= 0,
      'veio ' + t.dias_nao_iniciado);

    const diasIniciados = t.dias - t.dias_nao_iniciado;
    const diasOperacionais =
      t.dias_ok + t.dias_pendentes + t.dias_feriado + t.dias_folga +
      t.dias_falta + t.dias_ajustado;

    verificar('Categorias operacionais nao excedem dias iniciados',
      diasOperacionais === diasIniciados,
      'operacionais ' + diasOperacionais + ' vs iniciados ' + diasIniciados);
  } else {
    verificar('Totais presentes no periodo', false, 'sem corpo');
  }

  // ---------------------------------------------- periodo por intervalo
  console.log('\nGET /api/calculo/periodo?de=&ate= (intervalo de 5 dias)');
  const cincoAtrasData = (function () {
    const d = new Date();
    d.setDate(d.getDate() - 4);
    return formatarData(d);
  })();

  const periodoIntervalo = await pegar(
    '/api/calculo/periodo?colaboradorId=1&de=' + cincoAtrasData + '&ate=' + hj.data
  );
  verificar('Status 200', periodoIntervalo.status === 200);
  verificar('Origem intervalo',
    periodoIntervalo.corpo && periodoIntervalo.corpo.intervalo.origem === 'intervalo');
  verificar('5 dias', periodoIntervalo.corpo && periodoIntervalo.corpo.intervalo.dias === 5);

  // ---------------------------------------------- precedencia mes > de/ate
  console.log('\nGET /api/calculo/periodo com mes E de/ate (mes deve vencer)');
  const precedencia = await pegar(
    '/api/calculo/periodo?colaboradorId=1&mes=' + mes +
    '&de=' + cincoAtrasData + '&ate=' + hj.data
  );
  verificar('Origem mes (precedencia)',
    precedencia.corpo && precedencia.corpo.intervalo.origem === 'mes');

  // ---------------------------------------------- periodo invalido
  console.log('\nGET /api/calculo/periodo sem parametros de intervalo');
  const semIntervalo = await pegar('/api/calculo/periodo?colaboradorId=1');
  verificar('Status 400', semIntervalo.status === 400);

  console.log('\nGET /api/calculo/periodo com de > ate');
  const invertido = await pegar(
    '/api/calculo/periodo?colaboradorId=1&de=2026-11-10&ate=2026-11-01'
  );
  verificar('Status 400', invertido.status === 400);

  console.log('\nGET /api/calculo/periodo com periodo muito longo');
  const longo = await pegar(
    '/api/calculo/periodo?colaboradorId=1&de=2020-01-01&ate=2026-12-31'
  );
  verificar('Status 400 (PERIODO_MUITO_LONGO)', longo.status === 400);
  verificar('Codigo PERIODO_MUITO_LONGO',
    longo.corpo && longo.corpo.erro === 'PERIODO_MUITO_LONGO');
}

async function main() {
  console.log('\nTeste do calculo de horas\n');

  const mes = calendario().mes;
  const desdeData = diasUteisAtras(4);

  console.log('Contexto da execucao');
  console.log('  hoje            : ' + hojeInfo().data);
  console.log('  mes             : ' + mes);
  console.log('  DU-4 (mais antigo lido): ' + desdeData);

  // ------------------------------------------------------------------------
  // LIMPEZA DE ESTADO (v6 — divida 41)
  // ------------------------------------------------------------------------
  console.log('\nLimpeza de estado');

  let banco = null;
  let limpeza = { totalDecisoes: 0, decisoesRemovidas: 0, ajustesCancelados: 0 };

  try {
    banco = obterBanco();
    limpeza = limparEstado(banco, mes, desdeData);

    if (limpeza.totalDecisoes === 0 && limpeza.ajustesCancelados === 0) {
      console.log('  Nenhum estado residual de execucao anterior.');
    } else {
      console.log('  decisoes de status_dia encontradas: ' + limpeza.totalDecisoes +
        ' (removidas: ' + limpeza.decisoesRemovidas + ')');
      console.log('  batidas de ajuste ativas canceladas: ' + limpeza.ajustesCancelados);
    }

    verificar('Estado de status_dia limpo para o teste',
      banco.prepare(
        `SELECT COUNT(*) AS n FROM status_dia
          WHERE substr(data, 1, 7) = ? AND data >= ?`
      ).get(mes, desdeData).n === 0);

    verificar('Nenhuma batida de ajuste ativa na janela do teste',
      banco.prepare(
        `SELECT COUNT(*) AS n FROM marcacao
          WHERE cancelada_em IS NULL AND dispositivo = 'ajuste'
            AND substr(timestamp_servidor, 1, 7) = ?
            AND substr(timestamp_servidor, 1, 10) >= ?`
      ).get(mes, desdeData).n === 0);
  } catch (erro) {
    console.error('Falha na limpeza de estado: ' + erro.message);
    console.error('O servidor esta rodando e o re-seed foi aplicado?');
    try { fecharBanco(); } catch (_) { /* ja fechado */ }
    process.exitCode = 1;
    return;
  } finally {
    try { fecharBanco(); } catch (_) { /* ja fechado */ }
  }

  testarMotor();
  await testarApi();

  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((erro) => {
  console.error('\nFalha no teste: ' + erro.message);
  console.error('Para os testes de API, o servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});