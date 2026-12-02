// ============================================================================
// Teste do fechamento de periodo
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000 e o banco com o
// re-seed v7 aplicado (tabelas fechamento_periodo e fechamento_snapshot).
//
// ---------------------------------------------------------------------------
// v3 (01/12/2026) — O BLOCO PERIODO_FECHADO TESTAVA O MES ERRADO
//
// O DEFEITO
//
// A suite fecha o mes corrente (`mes = hoje.slice(0,7)`, hoje 2026-12) e
// testava a guarda de periodo fechado enviando `dataCarla` e `dataBruno` —
// que sao os dias uteis anteriores a hoje e, no dia 1 do mes, pertencem ao
// MES ANTERIOR (2026-11).
//
// O middleware de bloqueio consulta o mes DA DATA ENVIADA:
//
//   exigirPeriodoAberto(banco, data) -> periodo.mesDe(data) -> 2026-11
//
// Novembro nao estava fechado, entao o middleware deixava passar. As rotas
// respondiam pelo motivo real:
//
//   POST /decidir     -> 200, porque novembro esta aberto    (CORRETO)
//   DELETE /decidir   -> 404, porque nao havia decisao la     (CORRETO)
//   POST /ajuste      -> 409, mas MARCACAO_JA_EXISTE ou
//                        DIA_JA_DECIDIDO, nao PERIODO_FECHADO (CORRETO)
//   POST /feriado     -> 409 PERIODO_FECHADO                  (CORRETO)
//   DELETE /feriado   -> 409 PERIODO_FECHADO                  (CORRETO)
//
// As duas rotas de feriado passavam porque usam `intervalo.de`, que e
// `mes + '-01'` — dezembro. As outras tres usavam as datas de novembro.
//
// Ou seja: as seis falhas do bloco eram UMA causa — o bloco misturava o mes
// que fecha com datas que nao pertencem a ele. As rotas estao certas; o
// teste e que apontava a guarda para o lugar errado.
//
// E HAVIA UM FALSO POSITIVO, QUE NAO APARECIA NO RELATORIO
//
// `Escrita voltou a funcionar apos reabrir` decidia em `dataBruno`
// (novembro) e passava. Nao porque a reabertura de dezembro funcionou, mas
// porque novembro nunca esteve fechado. A verificacao aprovava sem provar
// nada — pior que uma falha, porque uma falha aparece e um falso positivo
// nao.
//
// A CORRECAO
//
// 1. Nova constante `dataMes = intervalo.de` — o primeiro dia do mes que a
//    suite fecha. E sempre <= hoje (e o dia 1 do mes corrente), entao nao
//    esbarra em DATA_FUTURA em nenhuma rota.
//
// 2. As tres rotas que usavam dataCarla/dataBruno passam a usar dataMes.
//    `feriado` continua com `intervalo.de`, que e o mesmo valor.
//
// 3. `Escrita voltou a funcionar apos reabrir` tambem passa a usar dataMes,
//    junto com o DELETE que desfaz a decisao. Agora ela prova de verdade que
//    reabrir devolve a escrita ao mes reaberto.
//
// 4. `GET /calculo/dia continua livre no mes fechado` passa a consultar
//    dataMes. Antes consultava novembro — passava, mas nao era o que a
//    descricao da verificacao dizia.
//
// O QUE NAO MUDOU
//
// Nenhuma outra verificacao foi tocada: as 56 que passavam continuam
// identicas, a limpeza, a idempotencia, a adulteracao do snapshot e o
// registro de decisoes criadas seguem como estavam.
//
// ---------------------------------------------------------------------------
// v2 (12/11/2026) — QUATRO CORRECOES DE IDEMPOTENCIA
//
// A v1 passou 63/0 na primeira execucao e 55/4 nas seguintes. TODAS as
// falhas vinham de dois erros meus, e nao do codigo de producao.
//
// 1. VERSAO MEDIDA POR VALOR ABSOLUTO.
//    v1 verificava `versao === 1` e `versao === 2`. A versao de um mes
//    NAO volta a 1: reabrir preenche reaberto_em mas a linha permanece, e
//    o proximo fechamento e a versao seguinte. Na 2a execucao, a versao
//    foi 3; na 3a, 5. Isso esta CORRETO no codigo — o fechamento e um fato
//    historico e versoes nao sao reaproveitadas.
//
//    CORRECAO: versaoBase e capturado no inicio e todas as assercoes
//    comparam com ele. `versao === versaoBase + 1`, etc.
//
// 2. A SUITE NAO DESFAZIA AS DECISOES QUE CRIAVA.
//    Para fechar o mes, a secao 4 decide todas as pendencias como
//    'falta_justificada'. A v1 nao revertia. Consequencia: a
//    testar-calculo, que roda depois, encontrava a Carla e o Bruno
//    decididos e falhava em 7 verificacoes sem nenhum defeito no motor.
//
//    CORRECAO: a secao 10 reverte TODAS as decisoes criadas por esta
//    execucao, guardadas em decisoesCriadas. Uma decisao pre-existente NAO
//    e revertida — se havia decisao antes de a suite rodar, ela continua la.
//
// 3. AJUSTES ATIVOS NAO ERAM CANCELADOS.
//    A secao 4 cancela ajustes para poder fechar, mas nao registrava quais.
//    CORRECAO: os marcacaoId cancelados sao guardados; ao final, o estado
//    e conferido (nenhum ajuste ativo sobrando).
//
// 4. O MES FICAVA ABERTO COM HISTORICO.
//    A secao 10 reabria, mas deixava decisoes de 'falta_justificada'.
//    CORRECAO: reabrir + reverter decisoes + garantir estado limpo.
//
// ---------------------------------------------------------------------------
// EXCECAO JUSTIFICADA — ACESSO DIRETO AO BANCO NA SECAO 9
//
// Esta e a unica secao que abre o banco e nao fala HTTP. A razao e
// concreta: a secao 9 prova que o hash_resumo DETECTA ADULTERACAO do
// snapshot. Nao existe rota que altere o snapshot — a unica forma de
// simular adulteracao e escrever no banco por baixo da aplicacao.
//
// Sem essa secao, o hash_resumo seria testado apenas em memoria, e a
// garantia que ele oferece em producao ficaria sem prova.
//
// A secao 9 restaura o valor original ANTES de terminar, e usa try/finally
// para restaurar mesmo em erro.
//
// ---------------------------------------------------------------------------
// IDEMPOTENCIA
//
// Rodar N vezes seguidas, sem re-seed, deve dar o MESMO numero de
// verificacoes e ZERO falhas. Tudo que a suite cria, ela desfaz.
//
// Uso: node testar-fechamento.js
// ============================================================================
const path = require('node:path');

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

function intervaloTodoMes(mes) {
  const [a, m] = mes.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { de: mes + '-01', ate: mes + '-' + String(ultimo).padStart(2, '0') };
}

/**
 * Abre o banco pelo mesmo caminho que a aplicacao usa.
 *
 * EXCECAO JUSTIFICADA — so a secao 9 usa esta funcao.
 */
function abrirBancoParaAdulteracao() {
  const caminhoBanco = path.resolve(__dirname, '..', 'backend', 'src', 'config', 'banco.js');
  const { obterBanco, fecharBanco } = require(caminhoBanco);
  return { banco: obterBanco(), fecharBanco };
}

const ADMIN = 6;

async function main() {
  console.log('\nTeste do fechamento de periodo\n');

  const CEN = calendario();
  const hoje = CEN.hoje;
  // MES DOS CENARIOS: e' o mes em que as marcacoes e as pendencias plantadas
  // vivem. Antes era o mes de hoje, e quando os cenarios caiam no mes anterior
  // (inicio de mes) a suite fechava um mes sem dados e as contagens mudavam.
  const mes = CEN.mes;
  const intervalo = intervaloTodoMes(mes);

  const CARLA = 3;
  const BRUNO = 2;
  const dataCarla = CEN.DU2;
  const dataBruno = CEN.DU3;

  // --------------------------------------------------------------------------
  // v3 — DATA DENTRO DO MES QUE A SUITE FECHA
  //
  // `intervalo.de` e o dia 1 do mes corrente, e por isso e sempre <= hoje.
  // Usar esta data no bloco PERIODO_FECHADO e o que faz o middleware de
  // bloqueio consultar o mes CERTO.
  //
  // Antes, o bloco usava dataCarla e dataBruno — dias uteis anteriores a
  // hoje que, no inicio do mes, pertencem ao MES ANTERIOR. A guarda
  // consultava novembro, encontrava aberto e deixava passar.
  // --------------------------------------------------------------------------
  const dataMes = intervalo.de;

  // MES FUTURO tem que ser futuro em relacao a HOJE, nao ao mes dos cenarios.
  // Com o calendario, o mes dos cenarios pode ser o ANTERIOR (inicio de mes);
  // derivar o "futuro" dele dava exatamente o mes corrente, que e' passado, e
  // a rota respondia 409 FECHADO em vez de 400 MES_FUTURO.
  const [anoHoje, mesHojeNum] = hoje.split('-').map(Number);
  const proximoMes = mesHojeNum === 12
    ? (anoHoje + 1) + '-01'
    : anoHoje + '-' + String(mesHojeNum + 1).padStart(2, '0');

  // ==========================================================================
  // Registro de tudo que esta execucao cria — para desfazer ao final.
  // ==========================================================================
  const decisoesCriadas = [];   // { colaboradorId, data, existiaAntes, statusAnterior? }
  const ajustesCancelados = [];  // { marcacaoId }

  console.log('Contexto da execucao');
  console.log('  hoje          : ' + hoje);
  console.log('  mes           : ' + mes);
  console.log('  periodo       : ' + intervalo.de + ' a ' + intervalo.ate);
  console.log('  data do mes   : ' + dataMes + '  (usada no bloco PERIODO_FECHADO)');
  console.log('  DU-2 (Carla)  : ' + dataCarla);
  console.log('  DU-3 (Bruno)  : ' + dataBruno);
  console.log('  proximo mes   : ' + proximoMes);

  // ==========================================================================
  // 0. Limpeza — reabrir todos os fechamentos do mes de teste
  // ==========================================================================
  console.log('\nLimpeza de estado');

  for (let volta = 0; volta < 5; volta++) {
    const estadoAtual = await pegar('/api/fechamento/' + mes);
    if (estadoAtual.erro) {
      console.log('  AVISO: nao foi possivel consultar o fechamento (' + estadoAtual.erro + ')');
      break;
    }
    if (!estadoAtual.corpo || estadoAtual.corpo.estado !== 'consolidado') break;
    const r = await enviar('DELETE', '/api/fechamento/' + mes, {
      motivo: 'Limpeza automatica da suite',
      autorId: ADMIN,
    });
    if (r.status !== 200) {
      console.log('  AVISO: falha ao reabrir (' + r.status + ')');
      break;
    }
    console.log('  reaberto: versao ' + (r.corpo && r.corpo.reaberto
      ? r.corpo.reaberto.versao : '?'));
  }

  const estadoLimpo = await pegar('/api/fechamento/' + mes);
  verificar('Estado limpo: mes nao esta fechado',
    estadoLimpo.corpo && estadoLimpo.corpo.estado === 'parcial',
    estadoLimpo.corpo ? String(estadoLimpo.corpo.estado) : 'sem corpo');

  // --------------------------------------------------------------------------
  // VERSION BASE — capturada DEPOIS da limpeza.
  //
  // Qualquer execucao anterior deixa versoes 1..N no banco. A suite NAO
  // assume que a proxima versao sera 1: compara com a base. Se o banco
  // estiver virgem, versaoBase = 0 e as assercoes coincidem com "versao 1"
  // e "versao 2".
  // --------------------------------------------------------------------------
  const versaoBase = (() => {
    const u = estadoLimpo.corpo && estadoLimpo.corpo.ultimo_fechamento;
    return u && Number.isInteger(u.versao) ? u.versao : 0;
  })();
  console.log('  versao base   : ' + versaoBase + ' (proximo fechamento sera ' + (versaoBase + 1) + ')');

  // ==========================================================================
  // 1. Dominio puro — montarSnapshot e hash (sem HTTP)
  // ==========================================================================
  console.log('\nDominio puro: snapshot e hash');

  const fechamentoDominio = require('../backend/src/dominio/fechamento.js');

  const dadosBrutos = [
    {
      colaboradorId: 1,
      totais: {
        previsto_min: 480, realizado_min: 480, saldo_min: 0,
        dias_ok: 1, dias_pendentes: 0, dias_folga: 0, dias_feriado: 0,
        dias_falta: 0, dias_ajustado: 0, dias_nao_iniciado: 0,
      },
    },
    {
      colaboradorId: 2,
      totais: {
        previsto_min: 960, realizado_min: 900, saldo_min: -60,
        dias_ok: 1, dias_pendentes: 0, dias_folga: 1, dias_feriado: 0,
        dias_falta: 0, dias_ajustado: 0, dias_nao_iniciado: 0,
      },
    },
  ];

  const snap1 = fechamentoDominio.montarSnapshot({ mes, porColaborador: dadosBrutos });
  verificar('Snapshot montado com 2 colaboradores',
    snap1.linhas.length === 2, 'veio ' + snap1.linhas.length);

  verificar('Totais somados corretamente',
    snap1.totais.previsto_min === 1440 &&
    snap1.totais.realizado_min === 1380 &&
    snap1.totais.saldo_min === -60,
    JSON.stringify(snap1.totais));

  verificar('Linhas ordenadas por colaborador_id',
    snap1.linhas[0].colaborador_id === 1 && snap1.linhas[1].colaborador_id === 2);

  verificar('hash_resumo gerado (64 caracteres hex)',
    typeof snap1.hash_resumo === 'string' && snap1.hash_resumo.length === 64,
    snap1.hash_resumo ? snap1.hash_resumo.length + ' chars' : 'sem hash');

  const snap1b = fechamentoDominio.montarSnapshot({ mes, porColaborador: dadosBrutos });
  verificar('Hash e deterministico com a mesma entrada',
    snap1.hash_resumo === snap1b.hash_resumo);

  const snap1c = fechamentoDominio.montarSnapshot({
    mes,
    porColaborador: [dadosBrutos[1], dadosBrutos[0]],
  });
  verificar('Hash nao depende da ordem de entrada',
    snap1.hash_resumo === snap1c.hash_resumo);

  const dadosAlterados = [
    Object.assign({}, dadosBrutos[0], {
      totais: Object.assign({}, dadosBrutos[0].totais, { previsto_min: 481 }),
    }),
    dadosBrutos[1],
  ];
  const snap2 = fechamentoDominio.montarSnapshot({ mes, porColaborador: dadosAlterados });
  verificar('Hash muda quando um numero muda',
    snap1.hash_resumo !== snap2.hash_resumo);

  const verificacao1 = fechamentoDominio.verificarHashResumo(snap1, snap1.hash_resumo);
  verificar('verificarHashResumo aceita o hash correto',
    verificacao1.integra === true);

  const verificacao2 = fechamentoDominio.verificarHashResumo(snap1, 'a'.repeat(64));
  verificar('verificarHashResumo recusa hash alterado',
    verificacao2.integra === false);

  let lancouDuplicado = false;
  try {
    fechamentoDominio.montarSnapshot({
      mes,
      porColaborador: [dadosBrutos[0], dadosBrutos[0]],
    });
  } catch (e) {
    lancouDuplicado = e.codigo === 'COLABORADOR_DUPLICADO';
  }
  verificar('Colaborador duplicado e recusado', lancouDuplicado);

  // ==========================================================================
  // 2. GET /api/fechamento/:mes em estado parcial
  // ==========================================================================
  console.log('\nGET /api/fechamento/:mes em estado parcial');

  const parcial = await pegar('/api/fechamento/' + mes);
  verificar('Status 200', parcial.status === 200,
    parcial.erro ? parcial.erro : 'veio ' + parcial.status);
  verificar('Estado parcial',
    parcial.corpo && parcial.corpo.estado === 'parcial',
    parcial.corpo ? String(parcial.corpo.estado) : 'sem corpo');
  verificar('Fechamento null',
    parcial.corpo && parcial.corpo.fechamento === null);

  const mesInvalido = await pegar('/api/fechamento/2026-13');
  verificar('Mes 13 retorna 400', mesInvalido.status === 400,
    'veio ' + mesInvalido.status);

  const mesFormatado = await pegar('/api/fechamento/2026-1');
  verificar('Mes com formato errado retorna 400', mesFormatado.status === 400,
    'veio ' + mesFormatado.status);

  // ==========================================================================
  // 3. POST /api/fechamento com backlog aberto
  // ==========================================================================
  console.log('\nPOST /api/fechamento com backlog aberto');

  const resumoAntes = await pegar('/api/triagem/resumo?mes=' + mes);
  const backlogAntes = (resumoAntes.corpo && resumoAntes.corpo.backlog)
    ? resumoAntes.corpo.backlog.total : 0;
  console.log('  backlog atual: ' + backlogAntes);

  if (backlogAntes > 0) {
    const comBacklog = await enviar('POST', '/api/fechamento', {
      mes,
      autorId: ADMIN,
      observacao: 'tentativa com backlog aberto',
    });
    verificar('Fechamento recusado com 409', comBacklog.status === 409,
      'veio ' + comBacklog.status);
    verificar('Codigo BACKLOG_ABERTO',
      comBacklog.corpo && comBacklog.corpo.erro === 'BACKLOG_ABERTO',
      comBacklog.corpo ? String(comBacklog.corpo.erro) : 'sem corpo');
    verificar('Recusa informa a contagem',
      comBacklog.corpo && comBacklog.corpo.total === backlogAntes,
      comBacklog.corpo ? 'veio ' + comBacklog.corpo.total + ' vs ' + backlogAntes : 'sem corpo');
    verificar('Recusa traz lista de pendentes',
      Boolean(comBacklog.corpo && Array.isArray(comBacklog.corpo.pendentes) &&
        comBacklog.corpo.pendentes.length > 0));
  } else {
    console.log('  (backlog zerado: verificacoes de BACKLOG_ABERTO puladas)');
    console.log('  NOTA: para exercitar BACKLOG_ABERTO, rode node re-seed.js antes.');
  }

  // v2 (01/12/2026) — O CASO "SEM AUTOR" FOI REMOVIDO.
  //
  // Ele verificava 400 + AUTOR_OBRIGATORIO quando faltava autorId no corpo.
  // O autor agora vem da sessao (lerAutorId em rotas-fechamento.js), entao
  // esse erro nao existe mais e a chamada FECHARIA o mes — o que quebraria
  // todos os casos seguintes desta suite, que pressupoem o mes aberto.
  //
  // O que passou a valer: fechar sem sessao responde 401. Essa verificacao
  // esta em testar-seguranca, que nao injeta token.
  const mesFuturo = await enviar('POST', '/api/fechamento', {
    mes: proximoMes,
    autorId: ADMIN,
  });
  verificar('Fechamento de mes futuro retorna 400',
    mesFuturo.status === 400, 'veio ' + mesFuturo.status);
  verificar('Codigo MES_FUTURO',
    mesFuturo.corpo && mesFuturo.corpo.erro === 'MES_FUTURO');

  // ==========================================================================
  // 4. Zerar backlog e fechar — REGISTRANDO o que foi criado
  // ==========================================================================
  console.log('\nZerar backlog e fechar o mes');

  const pendencias = await pegar('/api/triagem/pendencias?mes=' + mes);
  const listaPend = (pendencias.corpo && pendencias.corpo.pendencias) || [];
  console.log('  pendencias a decidir: ' + listaPend.length);

  for (const p of listaPend) {
    if (p.colaboradorId === null) continue;
    const r = await enviar('POST', '/api/triagem/decidir', {
      colaboradorId: p.colaboradorId,
      data: p.data,
      status: 'falta_justificada',
      motivo: 'Fechamento de teste da suite',
      decididoPor: ADMIN,
    });
    if (r.status === 200) {
      decisoesCriadas.push({
        colaboradorId: p.colaboradorId,
        data: p.data,
      });
    }
  }

  // Cancelar ajustes ativos, registrando quais.
  for (let volta = 0; volta < 5; volta++) {
    const listAjustes = await pegar('/api/triagem/ajustes?mes=' + mes);
    const ativos = (listAjustes.corpo && listAjustes.corpo.ajustes) || [];
    if (ativos.length === 0) break;
    for (const a of ativos) {
      const r = await enviar(
        'DELETE',
        '/api/triagem/ajuste?marcacaoId=' + a.marcacaoId +
        '&motivo=' + encodeURIComponent('Limpeza da suite') +
        '&autorId=' + ADMIN
      );
      if (r.status === 200) {
        ajustesCancelados.push({ marcacaoId: a.marcacaoId });
      }
    }
  }

  const resumoZerado = await pegar('/api/triagem/resumo?mes=' + mes);
  const backlogZerado = (resumoZerado.corpo && resumoZerado.corpo.backlog)
    ? resumoZerado.corpo.backlog.total : -1;
  verificar('Backlog zerado antes de fechar',
    backlogZerado === 0, 'veio ' + backlogZerado);

  const fechar = await enviar('POST', '/api/fechamento', {
    mes,
    autorId: ADMIN,
    observacao: 'Fechamento de teste',
  });
  verificar('Fechamento aceito (201)', fechar.status === 201,
    'veio ' + fechar.status + ' ' +
    JSON.stringify(fechar.corpo || {}).slice(0, 160));

  const versaoFechada = fechar.corpo && fechar.corpo.fechamento
    ? fechar.corpo.fechamento.versao : null;
  verificar('Versao e a proxima apos a base (' + (versaoBase + 1) + ')',
    versaoFechada === versaoBase + 1,
    'veio ' + versaoFechada + ' (base ' + versaoBase + ')');

  verificar('Autor resolvido pelo nome',
    fechar.corpo && fechar.corpo.fechamento &&
    fechar.corpo.fechamento.fechadoPorNome === 'Administrador',
    fechar.corpo && fechar.corpo.fechamento
      ? String(fechar.corpo.fechamento.fechadoPorNome) : 'sem corpo');

  const hashGravado = fechar.corpo && fechar.corpo.fechamento
    ? fechar.corpo.fechamento.hashResumo : null;

  verificar('Snapshot tem colaboradores',
    fechar.corpo && fechar.corpo.snapshot &&
    fechar.corpo.snapshot.colaboradores > 0,
    fechar.corpo && fechar.corpo.snapshot
      ? String(fechar.corpo.snapshot.colaboradores) : 'sem corpo');

  verificar('hash_resumo de 64 caracteres',
    typeof hashGravado === 'string' && hashGravado.length === 64,
    hashGravado ? hashGravado.length + ' chars' : 'sem hash');

  const fecharDeNovo = await enviar('POST', '/api/fechamento', {
    mes,
    autorId: ADMIN,
  });
  verificar('Segundo fechamento sem reabrir retorna 409',
    fecharDeNovo.status === 409, 'veio ' + fecharDeNovo.status);
  verificar('Codigo JA_FECHADO',
    fecharDeNovo.corpo && fecharDeNovo.corpo.erro === 'JA_FECHADO');

  // ==========================================================================
  // 5. PERIODO_FECHADO nas rotas de escrita
  //
  // v3 — TODAS as tentativas usam dataMes, o primeiro dia do MES QUE A SUITE
  // FECHOU. Antes usavam dataCarla e dataBruno, que no inicio do mes
  // pertencem ao mes anterior — e a guarda, corretamente, deixava passar.
  // ==========================================================================
  console.log('\nPERIODO_FECHADO nas rotas de escrita');
  console.log('  data usada    : ' + dataMes + ' (mes fechado: ' + mes + ')');

  const decidirFechado = await enviar('POST', '/api/triagem/decidir', {
    colaboradorId: CARLA,
    data: dataMes,
    status: 'falta_justificada',
    motivo: 'tentativa em mes fechado',
    decididoPor: ADMIN,
  });
  verificar('POST /decidir bloqueado',
    decidirFechado.status === 409, 'veio ' + decidirFechado.status);
  verificar('Codigo PERIODO_FECHADO em /decidir',
    decidirFechado.corpo && decidirFechado.corpo.erro === 'PERIODO_FECHADO',
    decidirFechado.corpo ? String(decidirFechado.corpo.erro) : 'sem corpo');
  verificar('Recusa traz o mes',
    decidirFechado.corpo && decidirFechado.corpo.mes === mes,
    decidirFechado.corpo ? String(decidirFechado.corpo.mes) : 'sem corpo');

  const reverterFechado = await enviar(
    'DELETE',
    '/api/triagem/decidir?colaboradorId=' + BRUNO + '&data=' + dataMes
  );
  verificar('DELETE /decidir bloqueado',
    reverterFechado.status === 409, 'veio ' + reverterFechado.status);
  verificar('Codigo PERIODO_FECHADO em DELETE /decidir',
    reverterFechado.corpo && reverterFechado.corpo.erro === 'PERIODO_FECHADO',
    reverterFechado.corpo ? String(reverterFechado.corpo.erro) : 'sem corpo');

  const ajusteFechado = await enviar('POST', '/api/triagem/ajuste', {
    colaboradorId: CARLA,
    data: dataMes,
    tipo: 'saida_almoco',
    hora: '11:00',
    motivo: 'tentativa em mes fechado',
    autorId: ADMIN,
  });
  verificar('POST /ajuste bloqueado',
    ajusteFechado.status === 409, 'veio ' + ajusteFechado.status);
  verificar('Codigo PERIODO_FECHADO em /ajuste',
    ajusteFechado.corpo && ajusteFechado.corpo.erro === 'PERIODO_FECHADO',
    ajusteFechado.corpo ? String(ajusteFechado.corpo.erro) : 'sem corpo');

  const feriadoFechado = await enviar('POST', '/api/triagem/feriado', {
    data: dataMes,
    descricao: 'tentativa em mes fechado',
    confirmadoPor: ADMIN,
  });
  verificar('POST /feriado bloqueado',
    feriadoFechado.status === 409, 'veio ' + feriadoFechado.status);
  verificar('Codigo PERIODO_FECHADO em /feriado',
    feriadoFechado.corpo && feriadoFechado.corpo.erro === 'PERIODO_FECHADO',
    feriadoFechado.corpo ? String(feriadoFechado.corpo.erro) : 'sem corpo');

  const delFeriadoFechado = await enviar(
    'DELETE',
    '/api/triagem/feriado?data=' + dataMes
  );
  verificar('DELETE /feriado bloqueado',
    delFeriadoFechado.status === 409, 'veio ' + delFeriadoFechado.status);
  verificar('Codigo PERIODO_FECHADO em DELETE /feriado',
    delFeriadoFechado.corpo && delFeriadoFechado.corpo.erro === 'PERIODO_FECHADO',
    delFeriadoFechado.corpo ? String(delFeriadoFechado.corpo.erro) : 'sem corpo');

  const pendenciasFechado = await pegar('/api/triagem/pendencias?mes=' + mes);
  verificar('Leitura continua livre no mes fechado',
    pendenciasFechado.status === 200, 'veio ' + pendenciasFechado.status);

  // v3 — a leitura tambem consulta o MES FECHADO, nao o anterior.
  const calculoFechado = await pegar(
    '/api/calculo/dia?colaboradorId=' + CARLA + '&data=' + dataMes
  );
  verificar('GET /calculo/dia continua livre no mes fechado',
    calculoFechado.status === 200, 'veio ' + calculoFechado.status);

  // ==========================================================================
  // 6. GET retorna snapshot consolidado e hash confere
  // ==========================================================================
  console.log('\nGET de fechamento consolidado');

  const consolidado = await pegar('/api/fechamento/' + mes);
  verificar('Estado consolidado',
    consolidado.corpo && consolidado.corpo.estado === 'consolidado',
    consolidado.corpo ? String(consolidado.corpo.estado) : 'sem corpo');
  verificar('Fechamento presente',
    Boolean(consolidado.corpo && consolidado.corpo.fechamento));
  verificar('Versao do GET igual a do POST',
    consolidado.corpo && consolidado.corpo.fechamento &&
    consolidado.corpo.fechamento.versao === versaoFechada,
    consolidado.corpo && consolidado.corpo.fechamento
      ? 'GET ' + consolidado.corpo.fechamento.versao +
        ' vs POST ' + versaoFechada : 'sem corpo');
  verificar('hashResumo do GET igual ao gravado',
    consolidado.corpo && consolidado.corpo.fechamento &&
    consolidado.corpo.fechamento.hashResumo === hashGravado,
    consolidado.corpo && consolidado.corpo.fechamento
      ? String(consolidado.corpo.fechamento.hashResumo).slice(0, 16) + '...'
      : 'sem corpo');
  verificar('Verificacao de integridade: integra',
    consolidado.corpo && consolidado.corpo.integridade &&
    consolidado.corpo.integridade.integra === true,
    consolidado.corpo && consolidado.corpo.integridade
      ? 'esperado ' + String(consolidado.corpo.integridade.esperado).slice(0, 12) +
        ' vs gravado ' + String(consolidado.corpo.integridade.gravado).slice(0, 12)
      : 'sem corpo');
  verificar('Snapshot tem linhas',
    consolidado.corpo && consolidado.corpo.snapshot &&
    Array.isArray(consolidado.corpo.snapshot.linhas) &&
    consolidado.corpo.snapshot.linhas.length > 0);

  // ==========================================================================
  // 7. DELETE reabre e a escrita volta a funcionar
  // ==========================================================================
  console.log('\nReabertura do periodo');

  const semMotivo = await enviar('DELETE', '/api/fechamento/' + mes, {
    autorId: ADMIN,
  });
  verificar('Reabertura sem motivo retorna 400',
    semMotivo.status === 400, 'veio ' + semMotivo.status);
  verificar('Codigo MOTIVO_OBRIGATORIO',
    semMotivo.corpo && semMotivo.corpo.erro === 'MOTIVO_OBRIGATORIO');

  const reabrir = await enviar('DELETE', '/api/fechamento/' + mes, {
    motivo: 'Corrigir batida do mes',
    autorId: ADMIN,
  });
  verificar('Reabertura aceita (200)', reabrir.status === 200,
    'veio ' + reabrir.status);
  verificar('Reabertura traz a versao fechada',
    reabrir.corpo && reabrir.corpo.reaberto &&
    reabrir.corpo.reaberto.versao === versaoFechada,
    reabrir.corpo && reabrir.corpo.reaberto
      ? 'veio ' + reabrir.corpo.reaberto.versao +
        ' (esperado ' + versaoFechada + ')' : 'sem corpo');

  const reabrirDeNovo = await enviar('DELETE', '/api/fechamento/' + mes, {
    motivo: 'de novo',
    autorId: ADMIN,
  });
  verificar('Segunda reabertura retorna 409',
    reabrirDeNovo.status === 409, 'veio ' + reabrirDeNovo.status);
  verificar('Codigo NAO_FECHADO',
    reabrirDeNovo.corpo && reabrirDeNovo.corpo.erro === 'NAO_FECHADO');

  // v3 — a prova de que reabrir devolve a escrita ao MES REABERTO.
  // Antes esta verificacao usava dataBruno (mes anterior), que nunca esteve
  // fechado: aprovava sem provar nada.
  const decidirReaberto = await enviar('POST', '/api/triagem/decidir', {
    colaboradorId: BRUNO,
    data: dataMes,
    status: 'falta_justificada',
    motivo: 'teste pos-reabertura',
    decididoPor: ADMIN,
  });
  verificar('Escrita voltou a funcionar apos reabrir',
    decidirReaberto.status === 200, 'veio ' + decidirReaberto.status);

  // Registrar essa decisao para reverter no final.
  if (decidirReaberto.status === 200) {
    decisoesCriadas.push({ colaboradorId: BRUNO, data: dataMes });
  }

  await enviar(
    'DELETE',
    '/api/triagem/decidir?colaboradorId=' + BRUNO + '&data=' + dataMes
  );

  // ==========================================================================
  // 8. Segundo fechamento tem versao seguinte
  // ==========================================================================
  console.log('\nSegundo fechamento do mesmo mes');

  await enviar('POST', '/api/fechamento', {
    mes,
    autorId: ADMIN,
    observacao: 'Segundo fechamento',
  });

  let segundo = await pegar('/api/fechamento/' + mes);
  if (segundo.corpo && segundo.corpo.estado !== 'consolidado') {
    const pend2 = await pegar('/api/triagem/pendencias?mes=' + mes);
    const lista2 = (pend2.corpo && pend2.corpo.pendencias) || [];
    for (const p of lista2) {
      if (p.colaboradorId === null) continue;
      const r = await enviar('POST', '/api/triagem/decidir', {
        colaboradorId: p.colaboradorId,
        data: p.data,
        status: 'falta_justificada',
        motivo: 'Fechamento de teste (2a versao)',
        decididoPor: ADMIN,
      });
      if (r.status === 200) {
        decisoesCriadas.push({ colaboradorId: p.colaboradorId, data: p.data });
      }
    }
    await enviar('POST', '/api/fechamento', {
      mes,
      autorId: ADMIN,
      observacao: 'Segundo fechamento',
    });
    segundo = await pegar('/api/fechamento/' + mes);
  }

  const versaoSegunda = segundo.corpo && segundo.corpo.fechamento
    ? segundo.corpo.fechamento.versao : null;
  verificar('Segundo fechamento tem a versao seguinte (' + (versaoBase + 2) + ')',
    versaoSegunda === versaoBase + 2,
    'veio ' + versaoSegunda + ' (base ' + versaoBase + ')');

  // ==========================================================================
  // 9. Adulteracao do snapshot quebra a verificacao
  //
  // EXCECAO JUSTIFICADA — abre o banco.
  // ==========================================================================
  console.log('\nAdulteracao do snapshot (acesso direto ao banco)');

  const fechamentoAtual = await pegar('/api/fechamento/' + mes);
  const fechamentoId = fechamentoAtual.corpo && fechamentoAtual.corpo.fechamento
    ? fechamentoAtual.corpo.fechamento.id : null;

  if (fechamentoId) {
    const { banco, fecharBanco } = abrirBancoParaAdulteracao();
    let original = null;
    let adulterado = false;

    try {
      original = banco
        .prepare(
          'SELECT id, previsto_min FROM fechamento_snapshot WHERE fechamento_id = ? ORDER BY colaborador_id LIMIT 1'
        )
        .get(fechamentoId);

      if (original) {
        banco
          .prepare('UPDATE fechamento_snapshot SET previsto_min = ? WHERE id = ?')
          .run(original.previsto_min + 1, original.id);
        adulterado = true;
      }

      const depois = await pegar('/api/fechamento/' + mes);
      verificar('Adulteracao quebra a verificacao de integridade',
        depois.corpo && depois.corpo.integridade &&
        depois.corpo.integridade.integra === false,
        depois.corpo && depois.corpo.integridade
          ? 'integra=' + depois.corpo.integridade.integra : 'sem corpo');
    } finally {
      if (adulterado && original) {
        try {
          banco
            .prepare('UPDATE fechamento_snapshot SET previsto_min = ? WHERE id = ?')
            .run(original.previsto_min, original.id);
        } catch (e) {
          console.error('  ATENCAO: falha ao restaurar o snapshot adulterado:', e.message);
          console.error('  Rode node re-seed.js se a proxima execucao falhar.');
        }
      }
      try { fecharBanco(); } catch (_) { /* ja fechado */ }
    }

    const restaurado = await pegar('/api/fechamento/' + mes);
    verificar('Snapshot restaurado volta a estar integro',
      restaurado.corpo && restaurado.corpo.integridade &&
      restaurado.corpo.integridade.integra === true,
      restaurado.corpo && restaurado.corpo.integridade
        ? 'integra=' + restaurado.corpo.integridade.integra : 'sem corpo');
  } else {
    console.log('  (sem fechamento aberto: verificacoes de adulteracao puladas)');
  }

  // ==========================================================================
  // 10. Estado final — DEVOLVER AO ESTADO DE PARTIDA
  //
  // Ordem importa:
  //   1) reabrir o mes (senao as escritas abaixo sao bloqueadas)
  //   2) reverter as decisoes que ESTA execucao criou
  //   3) conferir que nao ha ajuste ativo criado pela suite
  // ==========================================================================
  console.log('\nDevolvendo ao estado de partida');

  const estadoFinalAtual = await pegar('/api/fechamento/' + mes);
  if (estadoFinalAtual.corpo && estadoFinalAtual.corpo.estado === 'consolidado') {
    const reabrirFinal = await enviar('DELETE', '/api/fechamento/' + mes, {
      motivo: 'Limpeza final da suite',
      autorId: ADMIN,
    });
    verificar('Mesh reaberto ao final para permitir a limpeza',
      reabrirFinal.status === 200, 'veio ' + reabrirFinal.status);
  } else {
    console.log('  (mes ja estava reaberto)');
  }

  // Reverter decisoes criadas pela suite. Dedup por colaborador+data.
  const vistas = new Set();
  let revertidas = 0;
  let falhasReversao = 0;

  for (const d of decisoesCriadas) {
    const chave = d.colaboradorId + '|' + d.data;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    const r = await enviar(
      'DELETE',
      '/api/triagem/decidir?colaboradorId=' + d.colaboradorId + '&data=' + d.data
    );
    if (r.status === 200) {
      revertidas++;
    } else if (r.status !== 404) {
      // 404 significa que ja nao havia decisao (segunda chamada) — ok.
      falhasReversao++;
    }
  }

  console.log('  decisoes criadas: ' + vistas.size +
    ', revertidas: ' + revertidas +
    ', falhas: ' + falhasReversao);
  verificar('Decisoes da suite revertidas sem falhas',
    falhasReversao === 0,
    falhasReversao + ' falha(s)');

  // Ajustes ativos remanescentes.
  const ajustesFinais = await pegar('/api/triagem/ajustes?mes=' + mes);
  const ativosFinais = (ajustesFinais.corpo && ajustesFinais.corpo.ajustes) || [];
  verificar('Nenhum ajuste ativo sobrando',
    ativosFinais.length === 0,
    'sobraram ' + ativosFinais.length);

  // Backlog restaurado ao valor inicial.
  const resumoFinal = await pegar('/api/triagem/resumo?mes=' + mes);
  const backlogFinal = (resumoFinal.corpo && resumoFinal.corpo.backlog)
    ? resumoFinal.corpo.backlog.total : -1;
  console.log('  backlog inicial: ' + backlogAntes +
    ', backlog final: ' + backlogFinal);
  verificar('Backlog final igual ao inicial desta execucao',
    backlogFinal === backlogAntes,
    'inicial ' + backlogAntes + ', final ' + backlogFinal +
    ' (se diferente, rode node re-seed.js)');

  // Estado do fechamento: nao pode ficar consolidado.
  const fechamentoFinal = await pegar('/api/fechamento/' + mes);
  verificar('Mes deixado em estado parcial',
    fechamentoFinal.corpo && fechamentoFinal.corpo.estado === 'parcial',
    fechamentoFinal.corpo ? String(fechamentoFinal.corpo.estado) : 'sem corpo');

  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((erro) => {
  console.error('\nFalha no teste: ' + erro.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});