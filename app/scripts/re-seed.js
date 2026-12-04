// ============================================================================
// Re-seed completo do banco de desenvolvimento
//
// VERSAO 12 (01/12/2026) — DEDUPLICACAO ENTRE MES ANTERIOR E CENARIOS DU-*
//
// ---------------------------------------------------------------------------
// O DEFEITO QUE ESTA VERSAO CORRIGE
//
// `montarBlocos` monta tres grupos de dias, em ordem cronologica:
//
//   1) o mes anterior inteiro;
//   2) do dia 1 do mes corrente ate o dia util anterior a DU-4;
//   3) os quatro cenarios DU-4 a DU-1.
//
// O grupo 2 ja tinha protecao contra sobreposicao: `diasUteisEntre` devolve []
// quando `de > ate`, e o comentario da funcao declara exatamente o caso
// "rodando o seed no dia 1 do mes, DU-4 cai no mes anterior".
//
// O grupo 1 NAO TINHA. E quando DU-4 a DU-1 caem no MESMO mes do grupo 1, os
// dois grupos semeiam as mesmas quatro datas. O log da execucao de 01/12/2026:
//
//   Mes anterior (2026-11)  21 dias uteis  492 marcacoes
//   DU-1 (2026-11-30)  23 marcacoes  (Diego 3 de 4 ...)
//   Marcacoes geradas : 580
//   Ordem cronologica : QUEBRADA
//   Cadeias integras  : 0/6
//
// 492 + 88 = 580. O valor esperado era 492, porque as quatro datas do grupo 3
// ja estavam dentro de novembro.
//
// CONSEQUENCIAS OBSERVADAS, TODAS DE UMA CAUSA SO:
//
//   - Carla em 27/11 com `entrada` DUPLICADA: o grupo 1 gravou o ciclo completo
//     e o grupo 3 acrescentou outra `entrada`. A tela mostrava duas entradas.
//   - Diego em 30/11 com status `ok`: ciclo do grupo 1 + 3 de 4 do grupo 3
//     fecharam as quatro batidas, e o cenario "3 de 4" desapareceu.
//   - Bruno em 26/11 com status `ok`: o grupo 1 semeou o dia inteiro. O cenario
//     "sem marcacao" nao existe quando o dia ja foi semeado.
//   - 165 quebras de hash: o grupo 1 gravou 25..30/11 e o grupo 3 gravou 25/11
//     de novo, com timestamp ANTERIOR ao ultimo registro. A cadeia encadeia na
//     ordem de insercao; a verificacao percorre a ordem de timestamp. Divergem.
//
// Efeito em cascata nas suites: testar-calculo, testar-triagem,
// testar-ajuste-horario, testar-cadeia-ajustes e testar-relogio perderam o
// cenario que precisavam testar.
//
// A CORRECAO: o grupo 1 pula qualquer data que o grupo 3 va semear. Nada mais
// muda — os horarios, os cenarios e as excecoes continuam identicos.
//
// ---------------------------------------------------------------------------
// O CRITERIO DE ACEITE DO ROADMAP (item 4.2) ESTAVA ERRADO
//
// O roadmap manda esperar "Marcacoes geradas 796" e "Dias distintos 34". Esses
// numeros nao sao fixos: dependem do dia em que o script roda.
//
//   21 dias uteis do mes anterior (492)  +
//   dias uteis do inicio do mes corrente ate DU-5  +
//   4 dias dos cenarios DU-4..DU-1
//
// Com hoje em 15/12, o inicio do mes contribui com 9 dias uteis e o total da
// 34 dias e 796 marcacoes. Com hoje em 01/12, nao ha inicio de mes a semear e o
// total da 21 dias e 492 marcacoes — como nesta execucao.
//
// O script JA valida consistencia interna, e e isso que importa:
//   resumo.total === totalPlanejado  e  resumo.dias === diasPlanejados
// A comparacao e contra o que o proprio script planejou, nao contra um literal.
// O roadmap precisa dizer a mesma coisa.
//
// ---------------------------------------------------------------------------
// v11 (18/11/2026) — INSERCAO EM ORDEM CRONOLOGICA
//
// A v10 semeou outubro com uma excecao deliberada: no 10o dia util, Carla com
// ciclo completo e saida as 07:00. `ponto.verificarCadeia` percorre as marcacoes
// em ordem de `timestamp_servidor`, mas o seed gravava o hash na ordem do CICLO
// (entrada, saida_almoco, retorno_almoco, saida). Com a saida as 07:00, o
// registro era inserido por ultimo e tinha o menor timestamp do dia. As duas
// ordens divergiam e todo elo posterior aparecia como quebra em cascata.
//
// CORRECAO: as batidas de cada colaborador em cada dia sao ordenadas por
// horario antes de entrar no banco.
//
// O DIA DA CARLA NAO MUDOU DE SIGNIFICADO: continua com as quatro batidas e a
// saida as 07:00, portanto continua pendente por sequencia impossivel, e
// continua sendo o unico caso que exercita "Corrigir horario" na triagem.
//
// ---------------------------------------------------------------------------
// NOVA VERIFICACAO: ORDEM CRONOLOGICA POR COLABORADOR
//
// Fecha o buraco que deixou o defeito da v10 passar. Ate a v10 o script
// conferia integridade da cadeia, mas nao conferia a PRE-CONDICAO dela — que os
// timestamps crescem com o id. As duas verificacoes juntas: cadeia integra e
// ordem cronologica. A segunda falhando explica a primeira.
//
// ---------------------------------------------------------------------------
// O QUE A v10 TROUXE E PERMANECE (mes anterior semeado)
//
// O seed antigo gerava marcacoes apenas em quatro dias uteis do mes corrente
// (DU-4 a DU-1). Qualquer mes anterior ficava com snapshot ZERADO — 31 dias
// `nao_iniciado`, `realizado_min: 0`.
//
// A v10 semeia o MES ANTERIOR INTEIRO, com variacao deliberada, e os dias uteis
// do mes corrente ANTERIORES a DU-4.
//
// A SEGUNDA PARTE NAO E ENFEITE. `inicioDeContagemDe` devolve a PRIMEIRA
// marcacao do colaborador. Com o mes anterior semeado, o inicio da contagem de
// todos recua para ele. A partir dai, TODO dia util do mes corrente anterior a
// DU-4 deixaria de ser `nao_iniciado` e passaria a ser `pendente` com motivo
// `sem_marcacao`.
//
// As seis suites esperam `backlog 3`. Por isso o script semeia dois intervalos,
// em ordem cronologica:
//   1. o mes anterior inteiro;
//   2. do dia 1 do mes corrente ate o dia util imediatamente anterior a DU-4.
//
// ---------------------------------------------------------------------------
// VARIACAO NO MES ANTERIOR — CINCO PENDENCIAS PLANTADAS
//
// Mes semeado com ciclo completo em todos os dias produz um periodo sem
// pendencia. Um periodo sem pendencia nao testa a triagem, nao testa o
// `BACKLOG_ABERTO` do fechamento e nao testa a correcao de horario.
//
// As excecoes sao aplicadas por INDICE DE DIA UTIL dentro do mes, e nao por data
// fixa: assim continuam validas se o mes anterior mudar de nome.
//
//  5o dia util  : Ana sem marcacao        -> colaborador_sem_marcacao
//  7o dia util  : Bruno so entrada        -> divergencia_no_dia
// 10o dia util  : Carla com saida 07:00   -> ciclo com horario fora de ordem
// 14o dia util  : Diego 3 de 4            -> divergencia_no_dia
// 17o dia util  : Elaine sem marcacao     -> colaborador_sem_marcacao
//
// A Carla e o caso mais importante: ciclo COMPLETO com horario invertido. E o
// unico que exercita o botao "Corrigir horario" na triagem.
//
// NOTA v12: o indice e a POSICAO no mes, nao a posicao na lista de datas
// semeadas. Se uma data for pulada por sobreposicao com o grupo 3, o indice das
// demais nao muda — que e o comportamento correto.
//
// ---------------------------------------------------------------------------
// HISTORICO
//
// v12 (01/12/2026) — deduplicacao entre mes anterior e cenarios DU-*
// v11 (18/11/2026) — insercao em ordem cronologica; verificacao de ordem
// v10 (18/11/2026) — mes anterior semeado; inicio do mes corrente semeado
// v9  (17/11/2026) — ciencia_espelho entra na lista de DROP
// v8  (12/11/2026) — ajuste_hash entra na lista de DROP
// v7  (12/11/2026) — tabelas de fechamento
// v6  (09/11/2026) — Bruno ganha inicio de contagem
// v5  (09/11/2026) — cenarios em dia util, nao em dia corrido
//
// Uso: node re-seed.js
// ============================================================================
const fs = require('node:fs');
const path = require('node:path');
const { obterBanco, fecharBanco } = require('../backend/src/config/banco.js');
const { gerarHash } = require('../backend/src/seguranca/senha.js');
const ponto = require('../backend/src/dominio/ponto.js');
const ajusteHash = require('../backend/src/dominio/ajuste-hash.js');

/** Caminho da estrutura base. */
const CAMINHO_SCHEMA = path.resolve(
  __dirname, '..', 'backend', 'src', 'banco', 'migrations', '001_schema.sql'
);
/** Caminho do seed de dados. */
const CAMINHO_SEED = path.resolve(
  __dirname, '..', 'backend', 'src', 'banco', 'seeds', '001_desenvolvimento.sql'
);

const SENHA_PADRAO = 'ponto123';

/**
 * Tabelas na ordem de DROP. Se uma tabela nova for adicionada ao schema,
 * ela precisa entrar aqui. O script AVISA sobre tabelas do banco que nao
 * estao nesta lista.
 *
 * ORDEM: dependentes antes das referenciadas.
 */
const TABELAS = [
  'ciencia_espelho',
  'sessao',
  'relatorio_emissao',
  'evento_auditoria',
  'feriado',
  'fechamento_snapshot',
  'fechamento_periodo',
  'status_dia',
  'ajuste_hash',
  'ajuste',
  'marcacao',
  'escala',
  'colaborador',
];

/** Jornadas usadas para gerar os horarios das marcacoes. */
// Sem a chave 6: o administrador nao tem jornada (ver IDS_COLABORADORES).
const JORNADAS = {
  1: { entrada: '08:00', saidaAlmoco: '12:00', retornoAlmoco: '13:00', saida: '17:00' },
  2: { entrada: '09:00', saidaAlmoco: '12:30', retornoAlmoco: '13:30', saida: '18:00' },
  3: { entrada: '08:00', saidaAlmoco: '11:00', retornoAlmoco: '11:00', saida: '14:00' },
  4: { entrada: '14:00', saidaAlmoco: '18:00', retornoAlmoco: '19:00', saida: '23:00' },
  5: { entrada: '07:00', saidaAlmoco: '11:00', retornoAlmoco: '12:00', saida: '16:00' },
};

/**
 * Os CINCO colaboradores do seed de desenvolvimento.
 *
 * O 6 (usuario 'administrador') fica FORA (corrigido em 04/12/2026): o dono
 * viu o administrador aparecendo no relatorio de ponto. Administrador nao
 * bate ponto — o proprio dominio/colaborador.js registra a regra. Enquanto o
 * re-seed gerava as 84 batidas dele, os testes validavam um cenario que nao
 * existe na instalacao real, onde o admin e' criado sem jornada.
 */
const IDS_COLABORADORES = [1, 2, 3, 4, 5];

/** Ciclo completo, na ordem do dia. Tambem serve de desempate na ordenacao. */
const CICLO_COMPLETO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

/**
 * Excecoes do MES ANTERIOR, indexadas pelo INDICE do dia util dentro do mes
 * (1-based).
 *
 * POR QUE INDICE E NAO DATA: se o mes anterior mudar de nome (rodar o script em
 * dezembro), as excecoes continuam caindo em dias uteis equivalentes. Data fixa
 * apontaria para um dia que pode nao existir ou nao ser util.
 */
const EXCECOES_MES_ANTERIOR = {
  5: {
    colaboradorId: 1,
    tipos: [],
    texto: 'Ana sem marcacao (falta a decidir)',
  },
  7: {
    colaboradorId: 2,
    tipos: ['entrada'],
    texto: 'Bruno so entrada (ciclo quebrado)',
  },
  10: {
    colaboradorId: 3,
    tipos: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
    horarios: { saida: '07:00' },
    texto: 'Carla com saida em 07:00 (ciclo completo, horario fora de ordem)',
  },
  14: {
    colaboradorId: 4,
    tipos: ['entrada', 'saida_almoco', 'retorno_almoco'],
    texto: 'Diego 3 de 4 (sem a batida saida)',
  },
  17: {
    colaboradorId: 5,
    tipos: [],
    texto: 'Elaine sem marcacao (falta a decidir)',
  },
};

/**
 * Cenarios do mes corrente, a partir de DU-4. Identicos a v9.
 *
 * diaUtil: quantos dias UTEIS recuar a partir de hoje.
 */
const PLANO = [
  {
    diaUtil: 4,
    rotulo: 'todos com ciclo completo (Bruno inicia a contagem aqui)',
    colaboradores: {
      1: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      2: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      3: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      4: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      5: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
    },
  },
  {
    diaUtil: 3,
    rotulo: 'Bruno sem marcacao (falta/folga)',
    colaboradores: {
      1: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      3: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      4: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      5: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
    },
  },
  {
    diaUtil: 2,
    rotulo: 'Carla so entrada (ciclo quebrado)',
    colaboradores: {
      1: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      2: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      3: ['entrada'],
      4: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      5: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
    },
  },
  {
    diaUtil: 1,
    rotulo: 'Diego 3 de 4 (sem a batida saida)',
    colaboradores: {
      1: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      2: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      3: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
      4: ['entrada', 'saida_almoco', 'retorno_almoco'],
      5: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
    },
  },
];

// --------------------------------------------------------------------- utils
function doisDigitos(n) {
  return String(n).padStart(2, '0');
}

function formatarData(d) {
  return d.getFullYear() + '-' + doisDigitos(d.getMonth() + 1) + '-' + doisDigitos(d.getDate());
}

function ehDiaUtil(d) {
  const dow = d.getDay();
  return dow >= 1 && dow <= 5;
}

/**
 * "2026-11" -> "2026-10". Aceita virada de ano.
 */
function mesAnterior(mes) {
  const [ano, m] = mes.split('-').map(Number);
  const absoluto = ano * 12 + (m - 1) - 1;
  const novoAno = Math.floor(absoluto / 12);
  const novoMes = ((absoluto % 12) + 12) % 12;
  return novoAno + '-' + doisDigitos(novoMes + 1);
}

/**
 * Todos os dias uteis de um mes "YYYY-MM", em ordem crescente.
 */
function diasUteisDoMes(mes) {
  const [ano, m] = mes.split('-').map(Number);
  const ultimo = new Date(ano, m, 0).getDate();
  const dias = [];
  for (let d = 1; d <= ultimo; d++) {
    const dt = new Date(ano, m - 1, d);
    if (ehDiaUtil(dt)) dias.push(formatarData(dt));
  }
  return dias;
}

/**
 * Dias uteis entre duas datas "YYYY-MM-DD", inclusivas.
 *
 * Devolve [] quando o inicio e posterior ao fim. Esse caso acontece de verdade:
 * rodando o seed no dia 1 do mes, DU-4 cai no mes anterior e o intervalo do mes
 * corrente nao existe.
 */
function diasUteisEntre(de, ate) {
  if (!de || !ate || de > ate) return [];
  const [a1, m1, d1] = de.split('-').map(Number);
  const [a2, m2, d2] = ate.split('-').map(Number);
  const cursor = new Date(a1, m1 - 1, d1);
  const fim = new Date(a2, m2 - 1, d2);
  const dias = [];
  while (cursor <= fim) {
    if (ehDiaUtil(cursor)) dias.push(formatarData(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dias;
}

/**
 * Recua N dias UTEIS a partir de uma data de referencia.
 *
 * A referencia e passada explicitamente para que DU-4 e DU-5 sejam calculados
 * sobre o MESMO instante. Duas chamadas com `new Date()` interno poderiam cair
 * em dias diferentes se o script rodasse na virada da meia-noite.
 */
// A FONTE DO CALENDARIO E' COMPARTILHADA. Antes, o seed calculava as datas
// dos cenarios recuando N dias uteis de hoje e cada suite fazia a MESMA conta
// por conta propria. Funcionava 90% do tempo e quebrava na virada do mes:
// em 02/12/2026 DU-1 caiu em dezembro e DU-2/DU-3/DU-4 em novembro, partindo
// o backlog em dois meses (7 falhas de bateria, nenhuma no produto).
// Agora existe um modulo so' (app/backend/src/compartilhado/calendario-
// cenarios.js) que responde "onde os cenarios caem" e o seed e as suites
// perguntam a ele.
const { calendario } = require('../backend/src/compartilhado/calendario-cenarios.js');

function diasUteisAtras(quantidade, referencia) {
  const d = referencia ? new Date(referencia.getTime()) : new Date();
  let encontrados = 0;
  for (let i = 1; i <= 60; i++) {
    d.setDate(d.getDate() - 1);
    if (ehDiaUtil(d)) {
      encontrados++;
      if (encontrados === quantidade) {
        return formatarData(d);
      }
    }
  }
  throw new Error(
    'Nao foi possivel encontrar ' + quantidade + ' dias uteis nos ultimos 60 dias.'
  );
}

function montar(data, hora) {
  return data + ' ' + hora + ':00';
}

/**
 * Horario de uma batida. `overrides` permite trocar a hora padrao da jornada
 * para um colaborador em um dia especifico — e o que produz a saida invertida.
 */
function horaDoTipo(colaboradorId, tipo, overrides) {
  if (overrides && overrides[tipo]) return overrides[tipo];
  const j = JORNADAS[colaboradorId];
  if (!j) throw new Error('Sem jornada definida para o colaborador ' + colaboradorId);
  switch (tipo) {
    case 'entrada': return j.entrada;
    case 'saida_almoco': return j.saidaAlmoco;
    case 'retorno_almoco': return j.retornoAlmoco;
    case 'saida': return j.saida;
    default: throw new Error('Tipo desconhecido: ' + tipo);
  }
}

/**
 * Ordena as batidas do dia por horario (v11).
 *
 * POR QUE ISTO EXISTE: a cadeia de hash e calculada na ORDEM DE INSERCAO, mas
 * `ponto.verificarCadeia` percorre as marcacoes na ordem de `timestamp_servidor`.
 * Se as duas ordens divergirem, a verificacao acusa quebra em cascata — foi o
 * que aconteceu na v10 com a saida da Carla as 07:00.
 *
 * O desempate usa a ordem do ciclo, para o caso de horarios iguais (Carla tem
 * saida_almoco e retorno_almoco as 11:00 na mesma jornada).
 */
function ordenarPorHorario(colaboradorId, tipos, overrides) {
  return tipos.slice().sort(function (a, b) {
    const ha = horaDoTipo(colaboradorId, a, overrides);
    const hb = horaDoTipo(colaboradorId, b, overrides);
    if (ha === hb) return CICLO_COMPLETO.indexOf(a) - CICLO_COMPLETO.indexOf(b);
    return ha < hb ? -1 : 1;
  });
}

/**
 * Separa os comandos PRAGMA do corpo de um arquivo SQL.
 */
function separarPragmas(sql) {
  const pragmas = [];
  const restantes = [];
  for (const linha of sql.split(/\r?\n/)) {
    const semEspaco = linha.trim();
    if (/^PRAGMA\s+/i.test(semEspaco)) {
      pragmas.push(semEspaco);
      continue;
    }
    restantes.push(linha);
  }
  return { pragmas, corpo: restantes.join('\n') };
}

function executarSql(banco, caminho) {
  if (!fs.existsSync(caminho)) {
    return { ok: false, erro: 'Arquivo nao encontrado: ' + caminho };
  }
  const bruto = fs.readFileSync(caminho, 'utf8');
  const { pragmas, corpo } = separarPragmas(bruto);

  for (const pragma of pragmas) {
    try {
      banco.exec(pragma);
    } catch (erro) {
      console.log('  aviso: falha no ' + pragma + ': ' + erro.message);
    }
  }

  if (!corpo.trim()) {
    return { ok: true, pragmas: pragmas.length };
  }

  try {
    banco.exec('BEGIN IMMEDIATE');
    banco.exec(corpo);
    banco.exec('COMMIT');
    return { ok: true, pragmas: pragmas.length };
  } catch (erro) {
    try { banco.exec('ROLLBACK'); } catch (_) { /* transacao ja encerrada */ }
    return { ok: false, erro: erro.message };
  }
}

function tabelasExistentes(banco) {
  return banco
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    )
    .all()
    .map((t) => t.name);
}

function droparTabelas(banco) {
  const existentes = new Set(tabelasExistentes(banco));
  const desconhecidas = [...existentes].filter((t) => !TABELAS.includes(t));

  banco.exec('PRAGMA foreign_keys = OFF');
  const dropadas = [];
  for (const tabela of TABELAS) {
    if (!existentes.has(tabela)) continue;
    banco.exec('DROP TABLE IF EXISTS ' + tabela);
    dropadas.push(tabela);
  }
  if (existentes.has('sqlite_sequence')) {
    try {
      banco.exec('DELETE FROM sqlite_sequence');
    } catch (_) { /* ignora */ }
  }
  banco.exec('PRAGMA foreign_keys = ON');
  return { dropadas, desconhecidas };
}

function inserirMarcacao(banco, estado, colaboradorId, tipo, timestamp) {
  const chave = String(colaboradorId);
  const anterior = estado.get(chave) || { hash: null, timestamp: null };

  const hashAtual = ponto.calcularHashEncadeado({
    colaboradorId,
    tipo,
    timestamp,
    anteriorHash: anterior.hash,
  });

  let deltaSegundos = null;
  if (anterior.timestamp) {
    const msAnterior = ponto.lerTimestamp(anterior.timestamp);
    const msAtual = ponto.lerTimestamp(timestamp);
    if (Number.isFinite(msAnterior) && Number.isFinite(msAtual)) {
      deltaSegundos = Math.round((msAtual - msAnterior) / 1000);
    }
  }

  banco
    .prepare(
      `INSERT INTO marcacao
         (colaborador_id, tipo, timestamp_servidor, timestamp_anterior,
          delta_segundos, fonte_hora, deriva_segundos, ip, dispositivo,
          hash_anterior, hash_atual)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      colaboradorId,
      tipo,
      timestamp,
      anterior.timestamp,
      deltaSegundos,
      'local',
      0,
      '127.0.0.1',
      'seed',
      anterior.hash,
      hashAtual
    );

  estado.set(chave, { hash: hashAtual, timestamp });
}

/**
 * Monta a lista de blocos a semear, em ORDEM CRONOLOGICA.
 *
 * Um bloco e { data, rotulo, colaboradores: { id: [tipos] }, horarios?: { id: { tipo: hora } } }.
 *
 * A ordem cronologica dos BLOCOS e obrigatoria: o encadeamento de hash por
 * colaborador usa a ultima marcacao gravada como anterior.
 *
 * v12 — DEDUPLICACAO: o grupo do mes anterior pula as datas que os cenarios
 * DU-4..DU-1 vao semear. Sem isso, quando os dois grupos caem no MESMO mes
 * (rodando no inicio do mes), as quatro datas entram duas vezes, o ciclo
 * aparece completo onde deveria estar quebrado, e a cadeia de hash quebra em
 * cascata porque a segunda insercao tem timestamp anterior a ultima.
 */
function montarBlocos(referencia) {
  const mesCorrente = referencia.getFullYear() + '-' + doisDigitos(referencia.getMonth() + 1);
  const mesAnt = mesAnterior(mesCorrente);
  const blocos = [];
  const excecoesAplicadas = [];
  const resumoMesAnterior = { mes: mesAnt, dias: 0, marcacoes: 0, puladas: [] };
  const resumoInicioMes = { dias: 0, marcacoes: 0, de: null, ate: null };

  // --- v12: datas que os cenarios DU-* vao ocupar -------------------------
  //
  // Calculadas ANTES do grupo do mes anterior, para que o filtro funcione.
  // A referencia e a mesma, entao DU-4 daqui e o mesmo DU-4 do grupo 3.
  const datasCenario = new Set(
    PLANO.map((bloco) => calendario(referencia)['DU' + bloco.diaUtil])
  );

  // --- 1) mes anterior inteiro -------------------------------------------
  //
  // v13: quando o mes anterior termina no MESMO mes dos cenarios DU-*, as
  // excecoes (pendencias plantadas) nao sao aplicadas.
  //
  // POR QUE: o contrato do seed e "o mes anterior tem dias normais, e o
  // backlog do mes corrente tem exatamente 3 pendencias". Rodando em 01/12,
  // DU-4 cai em 25/11 — o mes anterior (novembro) e o mes dos cenarios
  // passam a ser o MESMO, e ai as 5 excecoes caem dentro do periodo que as
  // suites de triagem consultam. O backlog vira 5 + 3 = 8 e 12 assercoes de
  // testar-triagem quebram, sem nada errado no produto.
  //
  // Nos dias normais do mes (2 em diante) os dois meses sao diferentes: o
  // mes anterior tem as excecoes, o mes corrente tem os 3 cenarios. Nada
  // muda nesse caso.
  // O calendario decide em QUAL mes os cenarios caem (o corrente, se ja' tem 4
  // dias uteis ocorridos; senao o anterior). Antes essa decisao era implicita
  // no recuo de dias uteis e ficava errada sempre que atravessava a virada.
  const CEN = calendario(referencia);
  const mesDoDU4 = CEN.mes;
  const excecoesColidem = mesDoDU4 === mesAnt;

  const diasMesAnt = diasUteisDoMes(mesAnt);
  for (let i = 0; i < diasMesAnt.length; i++) {
    const data = diasMesAnt[i];
    const indice = i + 1;

    // v12: data ja coberta por um cenario DU-*. Nao duplicar.
    if (datasCenario.has(data)) {
      resumoMesAnterior.puladas.push({ data, indice });
      continue;
    }

    const excecao = excecoesColidem ? null : (EXCECOES_MES_ANTERIOR[indice] || null);
    const colaboradores = {};
    const horarios = {};

    for (const id of IDS_COLABORADORES) {
      if (excecao && excecao.colaboradorId === id) {
        colaboradores[id] = excecao.tipos;
        if (excecao.horarios) horarios[id] = excecao.horarios;
      } else {
        colaboradores[id] = CICLO_COMPLETO;
      }
    }

    let noDia = 0;
    for (const id of IDS_COLABORADORES) noDia += colaboradores[id].length;

    resumoMesAnterior.dias += 1;
    resumoMesAnterior.marcacoes += noDia;
    blocos.push({ data, rotulo: null, colaboradores, horarios });

    if (excecao) {
      excecoesAplicadas.push({
        data,
        colaboradorId: excecao.colaboradorId,
        texto: excecao.texto,
      });
    }
  }

  // --- 2) inicio do mes corrente, ate o dia util anterior a DU-4 ----------
  //
  // SEM ESTE BLOCO O SEED QUEBRA: com o mes anterior semeado, o inicio da
  // contagem recua para ele e todo dia util anterior a DU-4 passaria a contar
  // como pendencia por `sem_marcacao`. As seis suites esperam backlog 3.
  const dataDU4 = CEN.DU4;
  const dataDU5 = (() => {
    // O dia util anterior a DU-4, no mesmo mes quando existir. Antes era
    // diasUteisAtras(5), que atravessa a virada e saia do mes.
    const uteis = diasUteisEntre(mesDoDU4 + '-01', dataDU4);
    return uteis.length >= 2 ? uteis[uteis.length - 2] : null;
  })();
  // O grupo "inicio do mes" existe para o comeco do MES CORRENTE nao virar
  // pendencia falsa de sem_marcacao. Ele so' faz sentido quando os cenarios
  // estao no mes corrente: se estao no ANTERIOR, o grupo 1 ja' semeou aquele
  // mes inteiro e repetir aqui duplicaria marcacoes (medido: 408 duplicadas
  // e 6 registros fora de ordem).
  const primeiroDoMes = CEN.mes + '-01';
  const mesCorrenteIgual = CEN.mes === mesCorrente;
  const diasInicio = (mesCorrenteIgual && dataDU5)
    ? diasUteisEntre(primeiroDoMes, dataDU5)
    : [];

  if (diasInicio.length > 0) {
    resumoInicioMes.de = diasInicio[0];
    resumoInicioMes.ate = diasInicio[diasInicio.length - 1];
    resumoInicioMes.dias = diasInicio.length;

    for (const data of diasInicio) {
      const colaboradores = {};
      for (const id of IDS_COLABORADORES) colaboradores[id] = CICLO_COMPLETO;
      resumoInicioMes.marcacoes += IDS_COLABORADORES.length * CICLO_COMPLETO.length;
      blocos.push({ data, rotulo: null, colaboradores });
    }
  }

  // --- 3) cenarios DU-4 a DU-1 -------------------------------------------
  // Datas vindas do calendario, nao recalculadas aqui.
  const dataDoCenario = { 4: CEN.DU4, 3: CEN.DU3, 2: CEN.DU2, 1: CEN.DU1 };
  for (const bloco of PLANO) {
    const data = dataDoCenario[bloco.diaUtil];
    if (!data) throw new Error('cenario sem data: DU-' + bloco.diaUtil);
    blocos.push({
      data,
      rotulo: bloco.rotulo,
      diaUtil: bloco.diaUtil,
      colaboradores: bloco.colaboradores,
    });
  }

  return { blocos, excecoesAplicadas, resumoMesAnterior, resumoInicioMes, mesCorrente, mesAnt, dataDU4, calendario: CEN };
}

/**
 * Confere a PRE-CONDICAO da cadeia de hash: os timestamps de cada colaborador
 * precisam crescer junto com o id.
 *
 * Ate a v10 o script verificava apenas a integridade da cadeia. Quando ela
 * quebrou, a causa estava na ordem de insercao, e o log nao dizia isso. Esta
 * verificacao fecha essa lacuna: se ela falhar, a cadeia necessariamente falha,
 * e a causa passa a estar nomeada.
 */
function verificarOrdemCronologica(banco, colaboradores) {
  const quebras = [];
  const stmt = banco.prepare(
    `SELECT id, tipo, timestamp_servidor
       FROM marcacao
      WHERE colaborador_id = ?
      ORDER BY id`
  );

  for (const c of colaboradores) {
    const linhas = stmt.all(c.id);
    let anterior = null;
    for (const linha of linhas) {
      if (anterior && linha.timestamp_servidor < anterior.timestamp_servidor) {
        quebras.push({
          colaborador: c.nome,
          idAnterior: anterior.id,
          timestampAnterior: anterior.timestamp_servidor,
          id: linha.id,
          timestamp: linha.timestamp_servidor,
        });
      }
      anterior = linha;
    }
  }
  return quebras;
}

// ---------------------------------------------------------------------- main
function main() {
  console.log('\nRe-seed do banco de desenvolvimento\n');

  if (!fs.existsSync(CAMINHO_SCHEMA)) {
    console.error('Schema nao encontrado em ' + CAMINHO_SCHEMA);
    process.exitCode = 1;
    return;
  }
  if (!fs.existsSync(CAMINHO_SEED)) {
    console.error('Seed nao encontrado em ' + CAMINHO_SEED);
    process.exitCode = 1;
    return;
  }

  const banco = obterBanco();

  // --- 1) DROP de tudo -----------------------------------------------------
  console.log('Recriando estrutura...');
  try {
    const { dropadas, desconhecidas } = droparTabelas(banco);
    console.log('  dropadas: ' + (dropadas.length > 0 ? dropadas.join(', ') : '(nenhuma)'));
    if (desconhecidas.length > 0) {
      console.log('  ATENCAO: tabelas fora da lista de recriacao: ' + desconhecidas.join(', '));
      console.log('           Elas NAO foram dropadas e podem conter estado residual.');
    }
  } catch (erro) {
    console.error('Falha ao dropar tabelas: ' + erro.message);
    fecharBanco();
    process.exitCode = 1;
    return;
  }

  // --- 2) Schema -----------------------------------------------------------
  console.log('\nExecutando 001_schema.sql...');
  const rSchema = executarSql(banco, CAMINHO_SCHEMA);
  if (!rSchema.ok) {
    console.error('Falha ao aplicar o schema: ' + rSchema.erro);
    fecharBanco();
    process.exitCode = 1;
    return;
  }
  console.log('  Estrutura aplicada (' + rSchema.pragmas + ' PRAGMA fora da transacao).');

  // --- 2.5) Verificacao das colunas e tabelas novas ------------------------
  let temPapel = false;
  try {
    temPapel = banco
      .prepare("SELECT COUNT(*) AS n FROM pragma_table_info('colaborador') WHERE name = 'papel'")
      .get().n > 0;
  } catch (erro) {
    console.error('Falha ao inspecionar a tabela colaborador: ' + erro.message);
    fecharBanco();
    process.exitCode = 1;
    return;
  }

  if (!temPapel) {
    console.error('\nATENCAO: a coluna papel NAO existe apos aplicar o schema.');
    console.error('O 001_schema.sql precisa conter papel na tabela colaborador.');
    fecharBanco();
    process.exitCode = 1;
    return;
  }
  console.log('  coluna papel presente.');

  const tabelasEsperadas = [
    'fechamento_periodo',
    'fechamento_snapshot',
    'ajuste_hash',
    'ciencia_espelho',
  ];
  const faltando = tabelasEsperadas.filter(
    (t) => !tabelasExistentes(banco).includes(t)
  );
  if (faltando.length > 0) {
    console.error('\nATENCAO: tabelas ausentes apos aplicar o schema: ' + faltando.join(', '));
    console.error('O 001_schema.sql precisa conter fechamento_periodo, fechamento_snapshot, ajuste_hash e ciencia_espelho.');
    fecharBanco();
    process.exitCode = 1;
    return;
  }
  console.log('  tabelas de fechamento, ajuste_hash e ciencia_espelho presentes.');

  // --- 3) Seed de dados ----------------------------------------------------
  console.log('\nExecutando 001_desenvolvimento.sql...');
  const rSeed = executarSql(banco, CAMINHO_SEED);
  if (!rSeed.ok) {
    console.error('Falha ao aplicar o seed: ' + rSeed.erro);
    fecharBanco();
    process.exitCode = 1;
    return;
  }
  console.log('  Dados inseridos.');

  // --- 4) Senhas -----------------------------------------------------------
  console.log('\nGravando senhas scrypt...');
  const colaboradores = banco
    .prepare('SELECT id, nome, usuario, papel FROM colaborador ORDER BY id')
    .all();
  const atualizarSenha = banco.prepare('UPDATE colaborador SET senha_hash = ? WHERE id = ?');

  for (const c of colaboradores) {
    atualizarSenha.run(gerarHash(SENHA_PADRAO), c.id);
    console.log('  senha ok: ' + c.nome);
  }

  const nomesPorId = {};
  for (const c of colaboradores) nomesPorId[c.id] = c.nome;

  // --- 5) Marcacoes --------------------------------------------------------
  //
  // A referencia e fixada UMA vez. DU-4 e DU-5 precisam sair do mesmo instante,
  // senao uma execucao na virada da meia-noite produziria intervalos
  // inconsistentes.
  const referencia = new Date();
  const plano = montarBlocos(referencia);

  const totalPlanejado = plano.blocos.reduce(function (soma, bloco) {
    let n = 0;
    for (const tipos of Object.values(bloco.colaboradores)) n += tipos.length;
    return soma + n;
  }, 0);
  const diasPlanejados = new Set(plano.blocos.map((b) => b.data)).size;

  console.log('\nGerando marcacoes em dias uteis...');

  const estadoHash = new Map();
  let total = 0;

  try {
    banco.exec('BEGIN IMMEDIATE');

    for (const bloco of plano.blocos) {
      let noDia = 0;
      for (const [idTexto, tipos] of Object.entries(bloco.colaboradores)) {
        const colaboradorId = Number(idTexto);
        const overrides = bloco.horarios ? bloco.horarios[colaboradorId] : null;

        // v11: ordem cronologica dentro do dia. Ver ordenarPorHorario().
        const tiposOrdenados = ordenarPorHorario(colaboradorId, tipos, overrides);

        for (const tipo of tiposOrdenados) {
          inserirMarcacao(
            banco,
            estadoHash,
            colaboradorId,
            tipo,
            montar(bloco.data, horaDoTipo(colaboradorId, tipo, overrides))
          );
          noDia++;
          total++;
        }
      }

      // Outubro e o inicio do mes corrente vao em resumo; os cenarios DU-*,
      // em linha propria com rotulo.
      if (bloco.rotulo) {
        console.log('  DU-' + bloco.diaUtil + ' (' + bloco.data + ')  ' + noDia +
          ' marcacoes  (' + bloco.rotulo + ')');
      }
    }

    banco.exec('COMMIT');
  } catch (erro) {
    try { banco.exec('ROLLBACK'); } catch (_) { /* ja encerrada */ }
    console.error('Falha ao gerar marcacoes: ' + erro.message);
    fecharBanco();
    process.exitCode = 1;
    return;
  }

  // --- 5.1) Relatorio dos intervalos adicionados --------------------------
  console.log('');
  console.log('  Mes anterior (' + plano.resumoMesAnterior.mes + ')  ' +
    plano.resumoMesAnterior.dias + ' dias uteis  ' +
    plano.resumoMesAnterior.marcacoes + ' marcacoes');

  if (plano.resumoMesAnterior.puladas.length > 0) {
    // v12: transparencia sobre a deduplicacao. Sem esta linha, o log diria
    // 21 dias quando o esperado do roadmap e 21, mas as quatro datas do cenario
    // teriam sido contadas duas vezes.
    console.log('    puladas por sobreposicao com os cenarios DU-*: ' +
      plano.resumoMesAnterior.puladas.map((p) => p.data).join(', '));
    console.log('    (essas datas entram pelo grupo dos cenarios, com o cenario do dia)');
  }

  if (plano.excecoesAplicadas.length > 0) {
    console.log('    pendencias plantadas: ' + plano.excecoesAplicadas.length);
    for (const e of plano.excecoesAplicadas) {
      const [a, m, d] = e.data.split('-');
      console.log('      ' + d + '/' + m + '  ' +
        (nomesPorId[e.colaboradorId] || ('Colaborador ' + e.colaboradorId)) +
        '  -  ' + e.texto);
    }
  }

  if (plano.resumoInicioMes.dias > 0) {
    console.log('  Inicio de ' + plano.mesCorrente + ' (' +
      plano.resumoInicioMes.de + ' a ' + plano.resumoInicioMes.ate + ')  ' +
      plano.resumoInicioMes.dias + ' dias uteis  ' +
      plano.resumoInicioMes.marcacoes + ' marcacoes');
    console.log('    (semeados para que o inicio da contagem nao crie pendencias falsas)');
  } else {
    console.log('  Inicio de ' + plano.mesCorrente + ': nenhum dia util antes de DU-4.');
  }

  // --- 6) Ordem cronologica (pre-condicao da cadeia) ----------------------
  console.log('\nVerificando ordem cronologica por colaborador...');
  const quebrasOrdem = verificarOrdemCronologica(banco, colaboradores);
  if (quebrasOrdem.length === 0) {
    console.log('  OK     ordem crescente em todos os colaboradores');
  } else {
    console.log('  QUEBRA ' + quebrasOrdem.length + ' registro(s) fora de ordem:');
    for (const q of quebrasOrdem.slice(0, 6)) {
      console.log('         ' + q.colaborador + ': id ' + q.id + ' ' + q.timestamp +
        ' gravado depois de id ' + q.idAnterior + ' ' + q.timestampAnterior);
    }
    console.log('         (a cadeia de hash vai acusar quebra em cascata a partir daqui)');
  }

  // --- 7) Verificacao da cadeia de marcacoes -------------------------------
  console.log('\nVerificando cadeia de hash por colaborador...');
  let cadeiasOk = 0;
  for (const c of colaboradores) {
    const r = ponto.verificarCadeia(banco, c.id);
    if (r.integra) {
      console.log('  OK     ' + c.nome);
      cadeiasOk++;
    } else {
      console.log('  QUEBRA ' + c.nome + ' (' + r.quebras.length + ' quebras)');
      for (const q of r.quebras.slice(0, 3)) {
        console.log('         id ' + q.id + ' ' + q.timestamp + ' ' + q.tipo);
      }
    }
  }

  // --- 7.5) Verificacao da cadeia de AJUSTES -------------------------------
  console.log('\nVerificando cadeia de hash de AJUSTES por colaborador...');
  let cadeiasAjusteOk = 0;
  for (const c of colaboradores) {
    const r = ajusteHash.verificarCadeia(banco, c.id);
    if (r.integra) {
      console.log('  OK     ' + c.nome + ' (' + r.elos + ' elo' +
        (r.elos === 1 ? '' : 's') + ')');
      cadeiasAjusteOk++;
    } else {
      console.log('  QUEBRA ' + c.nome + ' (' + r.quebras.length + ' quebras)');
      for (const q of r.quebras.slice(0, 3)) {
        console.log('         ajuste ' + q.ajusteId + ' ' + q.motivo);
      }
    }
  }

  // --- 8) Inicio de contagem ----------------------------------------------
  console.log('\nInicio da contagem por colaborador (primeira marcacao):');
  const inicios = banco
    .prepare(
      `SELECT colaborador_id, MIN(substr(timestamp_servidor, 1, 10)) AS inicio
         FROM marcacao
        WHERE cancelada_em IS NULL
        GROUP BY colaborador_id
        ORDER BY colaborador_id`
    )
    .all();
  const mapaInicios = new Map(inicios.map((i) => [i.colaborador_id, i.inicio]));

  // So' cobra inicio de quem bate ponto (04/12/2026). O administrador nao tem
  // marcacao NENHUMA de proposito — exigir dele reprovava o proprio seed que
  // acabamos de corrigir.
  let semInicio = 0;
  for (const c of colaboradores) {
    const inicio = mapaInicios.get(c.id);
    if (inicio) {
      console.log('  ' + c.nome + ': ' + inicio);
    } else if (c.papel === 'admin') {
      console.log('  ' + c.nome + ': sem marcacao (administrador nao bate ponto)');
    } else {
      console.log('  ' + c.nome + ': SEM MARCACAO (desconsiderado na triagem)');
      semInicio++;
    }
  }

  // --- 9) Resumo -----------------------------------------------------------
  const resumo = banco
    .prepare(
      `SELECT COUNT(*) AS total,
              COUNT(DISTINCT substr(timestamp_servidor,1,10)) AS dias,
              SUM(CASE WHEN hash_atual IS NULL THEN 1 ELSE 0 END) AS sem_hash,
              SUM(CASE WHEN delta_segundos IS NULL THEN 1 ELSE 0 END) AS sem_delta
         FROM marcacao`
    )
    .get();

  const dataHoje = ponto.dataLocal();
  const hojeCount = banco
    .prepare('SELECT COUNT(*) AS t FROM marcacao WHERE substr(timestamp_servidor,1,10) = ?')
    .get(dataHoje).t;

  const totalColaboradores = banco
    .prepare('SELECT COUNT(*) AS n FROM colaborador')
    .get().n;
  const totalAdmins = banco
    .prepare("SELECT COUNT(*) AS n FROM colaborador WHERE papel = 'admin'")
    .get().n;
  const admin = banco
    .prepare("SELECT nome, usuario FROM colaborador WHERE papel = 'admin' ORDER BY id LIMIT 1")
    .get();

  const totalFechamentos = banco
    .prepare('SELECT COUNT(*) AS n FROM fechamento_periodo')
    .get().n;
  const totalSnapshots = banco
    .prepare('SELECT COUNT(*) AS n FROM fechamento_snapshot')
    .get().n;
  const totalAjustes = banco
    .prepare('SELECT COUNT(*) AS n FROM ajuste')
    .get().n;
  const totalAjusteHash = banco
    .prepare('SELECT COUNT(*) AS n FROM ajuste_hash')
    .get().n;
  const totalCiencia = banco
    .prepare('SELECT COUNT(*) AS n FROM ciencia_espelho')
    .get().n;
  const totalEmissoes = banco
    .prepare('SELECT COUNT(*) AS n FROM relatorio_emissao')
    .get().n;

  // Marcacoes por mes, para conferir o que entrou em cada periodo.
  const porMes = banco
    .prepare(
      `SELECT substr(timestamp_servidor, 1, 7) AS mes, COUNT(*) AS n
         FROM marcacao
        GROUP BY mes
        ORDER BY mes`
    )
    .all();

  console.log('\n=== Resumo ===');
  console.log('Colaboradores     : ' + totalColaboradores + ' (esperado 6)');
  console.log('Administradores   : ' + totalAdmins + ' (esperado 1)' +
    (admin ? ' - ' + admin.nome + ' (' + admin.usuario + ')' : ''));
  console.log('Colaboradores sem marcacao: ' + semInicio +
    ' (esperado 0 — todos precisam de inicio de contagem)');
  console.log('Marcacoes geradas : ' + total);
  console.log('Total na tabela   : ' + resumo.total + ' (esperado ' + totalPlanejado + ')');
  console.log('Dias distintos    : ' + resumo.dias + ' (esperado ' + diasPlanejados + ')');
  console.log('Sem hash_atual    : ' + resumo.sem_hash + ' (esperado 0)');
  console.log('Sem delta_segundos: ' + resumo.sem_delta + ' (a primeira de cada colaborador)');
  console.log('Ordem cronologica : ' + (quebrasOrdem.length === 0 ? 'OK' : 'QUEBRADA') +
    ' (esperado OK)');
  console.log('Cadeias integras  : ' + cadeiasOk + '/' + colaboradores.length);
  console.log('Ajustes na tabela : ' + totalAjustes + ' (esperado 0 apos re-seed)');
  console.log('Elos de ajuste    : ' + totalAjusteHash + ' (esperado 0 apos re-seed)');
  console.log('Cadeias de ajuste : ' + cadeiasAjusteOk + '/' + colaboradores.length);
  console.log('Emissoes relatorio: ' + totalEmissoes + ' (esperado 0 apos re-seed)');
  console.log('Ciencia do espelho: ' + totalCiencia + ' (esperado 0 apos re-seed)');
  console.log('Marcacoes hoje    : ' + hojeCount + ' (esperado 0)');
  console.log('Fechamentos       : ' + totalFechamentos + ' (esperado 0)');
  console.log('Snapshots         : ' + totalSnapshots + ' (esperado 0)');

  console.log('\nMarcacoes por mes:');
  for (const linha of porMes) {
    console.log('  ' + linha.mes + ' : ' + linha.n);
  }

  console.log('\nDatas dos cenarios (todas devem ser dia util e do MESMO mes):');
  let todosUteis = true;
  const mesDosCenarios = plano.calendario.mes;
  for (const bloco of PLANO) {
    const data = plano.calendario['DU' + bloco.diaUtil];
    if (data.slice(0, 7) !== mesDosCenarios) todosUteis = false;
    const [a, m, dia] = data.split('-').map(Number);
    const dow = new Date(a, m - 1, dia).getDay();
    const util = dow >= 1 && dow <= 5;
    if (!util) todosUteis = false;
    console.log('  DU-' + bloco.diaUtil + ': ' + data + ' (' +
      ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'][dow] + ')' +
      (util ? '' : '  <-- NAO E DIA UTIL') +
      (data.slice(0, 7) !== mesDosCenarios ? '  <-- FORA DO MES ' + mesDosCenarios : ''));
  }

  console.log('\nMes dos cenarios: ' + mesDosCenarios +
    (plano.calendario.usouMesAnterior ? '  (inicio de mes: usou o anterior)' : ''));
  console.log('\nPendencias plantadas no mes anterior (para a triagem de ' +
    plano.mesAnt + '):');
  if (plano.excecoesAplicadas.length === 0) {
    console.log('  nenhuma');
  } else {
    for (const e of plano.excecoesAplicadas) {
      const [a, m, d] = e.data.split('-');
      console.log('  ' + d + '/' + m + ' ' +
        (nomesPorId[e.colaboradorId] || ('Colaborador ' + e.colaboradorId)));
    }
    console.log('  O mes ' + plano.mesAnt + ' NAO fecha enquanto elas estiverem abertas.');
  }

  const ok =
    resumo.sem_hash === 0 &&
    quebrasOrdem.length === 0 &&
    cadeiasOk === colaboradores.length &&
    cadeiasAjusteOk === colaboradores.length &&
    totalAjustes === 0 &&
    totalAjusteHash === 0 &&
    totalEmissoes === 0 &&
    totalCiencia === 0 &&
    hojeCount === 0 &&
    totalColaboradores === 6 &&
    totalAdmins === 1 &&
    semInicio === 0 &&
    resumo.total === totalPlanejado &&
    resumo.dias === diasPlanejados &&
    totalFechamentos === 0 &&
    totalSnapshots === 0 &&
    todosUteis;

  console.log(
    ok
      ? '\nSeed consistente. Pronto para testar login e marcacao.\n'
      : '\nSeed INCONSISTENTE. Verifique os numeros acima.\n'
  );

  fecharBanco();
  process.exitCode = ok ? 0 : 1;
}

main();