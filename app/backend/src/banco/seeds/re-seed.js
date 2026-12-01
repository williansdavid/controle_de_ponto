// ============================================================================
// Re-seed completo do banco de desenvolvimento
//
// VERSAO 9 (17/11/2026) — CIENCIA DO ESPELHO
//
// ---------------------------------------------------------------------------
// POR QUE MUDOU
//
// A Etapa 14 acrescentou ciencia_espelho (via assinada do espelho). Ela entrou
// na lista de DROP como PRIMEIRA da lista, porque tem FK para relatorio_emissao,
// fechamento_periodo e colaborador: se qualquer uma delas fosse dropada antes,
// a FK bloquearia o DROP.
//
// Depois do re-seed a tabela precisa existir e estar vazia — o cenario de
// desenvolvimento nao tem via assinada. A ausencia da tabela na lista de DROP
// faria ela sobreviver ao re-seed e carregar estado residual entre execucoes,
// que e exatamente o defeito que a v8 documentou para ajuste_hash.
//
// ---------------------------------------------------------------------------
// VERSAO 8 (12/11/2026) — CADEIA DE HASH DO AJUSTE
//
// A Etapa 12.1 acrescentou a tabela ajuste_hash, que encadeia a trilha de
// ajustes do administrador (divida 37). Ela entrou na lista de DROP — e
// entrou ANTES de 'ajuste', porque tem FK para ela: se 'ajuste' fosse
// dropada primeiro, a FK bloquearia o DROP.
//
// O resumo passou a reportar a integridade das cadeias de ajuste, com o
// mesmo verificarCadeiaAjustes que roda na producao.
//
// POR QUE ISSO IMPORTA: uma tabela nova fora da lista TABELAS sobrevive ao
// re-seed e carrega estado residual entre execucoes. Incluir na lista e a
// correcao; o aviso de "tabelas fora da lista" apenas reporta.
//
// ---------------------------------------------------------------------------
// VERSAO 7 (12/11/2026) — TABELAS DE FECHAMENTO
//
// A Etapa 12 acrescentou fechamento_periodo e fechamento_snapshot. Ordem
// inversa das dependencias: snapshot antes de periodo.
//
// ---------------------------------------------------------------------------
// VERSAO 6 (09/11/2026) — BRUNO GANHA INICIO DE CONTAGEM
//
// A regra de produto do inicio da contagem (decidida em 09/11/2026) diz:
//   1. A primeira marcacao define o inicio da contagem do colaborador.
//   2. Colaborador ativo que NUNCA marcou e DESCONSIDERADO da triagem.
//
// O cenario "Bruno sem marcacao" existia para gerar colaborador_sem_marcacao
// em DU-3. Mas o Bruno nao tinha NENHUMA marcacao no seed inteiro. Pela
// regra 2, ele passa a ser desconsiderado, o cenario desaparece e o backlog
// cai de 3 para 2.
//
// CORRECAO: o Bruno passou a ter as 4 batidas completas em DU-4.
//
// ---------------------------------------------------------------------------
// VERSAO 5 (09/11/2026) — CENARIOS EM DIA UTIL
//
// A v4 gerava os cenarios em dias CORRIDOS (setDate(-N) cego). Rodando num
// domingo, D-1 caia no sabado e D-2 na sexta. Consequencia: cenarios
// gravados em dias SEM ESCALA, porque a escala do seed cobre apenas
// segunda a sexta. O motor devolvia folga onde o teste esperava pendencia.
//
// CORRECAO: os deslocamentos passaram a ser em DIA UTIL (diasUteisAtras).
//
// ---------------------------------------------------------------------------
// ORDEM DE EXECUCAO
//
//   1. DROP TABLE de todas as tabelas (FKs desligadas)
//   2. 001_schema.sql            — estrutura completa
//   3. 001_desenvolvimento.sql   — colaboradores, escalas, feriado
//   4. Senhas scrypt de todos
//   5. Marcacoes em dias uteis relativos, com cadeia de hash integra
//   6. Verificacao das cadeias (marcacao e ajuste) e resumo
//
// Cenarios gerados:
//   DU-4 : todos com ciclo completo (Bruno incluido — inicio de contagem)
//   DU-3 : todos completos, EXCETO Bruno (sem marcacao)
//   DU-2 : todos completos, EXCETO Carla (so entrada)
//   DU-1 : todos completos, EXCETO Diego (3 de 4 — sem a batida 'saida')
//   D0   : ninguem marcou
//
// NOTA SOBRE O DU-1 DO DIEGO (17/11/2026): o plano gera TRES batidas —
// entrada, saida_almoco e retorno_almoco — usando os horarios 14:00, 18:00 e
// 19:00 da jornada dele. Nao existe batida 'saida' neste dia; logo nao ha
// horario invertido e o motivo 'ciclo_quebrado' vem de batida FALTANDO, com
// detalhe.faltando = ['saida'].
//
// A descricao antiga da divida 38 afirmava que a 'saida' era gerada com
// horario anterior ao 'retorno_almoco'. Isso NAO acontece neste arquivo
// desde a v5. A divida 38 e descricao obsoleta, no mesmo padrao da 47.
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
 *   ciencia_espelho     -> FK para relatorio_emissao, fechamento_periodo e colaborador
 *   ajuste_hash         -> FK para ajuste e colaborador
 *   ajuste              -> FK para marcacao e colaborador
 *   fechamento_snapshot -> FK para fechamento_periodo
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
const JORNADAS = {
  1: { entrada: '08:00', saidaAlmoco: '12:00', retornoAlmoco: '13:00', saida: '17:00' },
  2: { entrada: '09:00', saidaAlmoco: '12:30', retornoAlmoco: '13:30', saida: '18:00' },
  3: { entrada: '08:00', saidaAlmoco: '11:00', retornoAlmoco: '11:00', saida: '14:00' },
  4: { entrada: '14:00', saidaAlmoco: '18:00', retornoAlmoco: '19:00', saida: '23:00' },
  5: { entrada: '07:00', saidaAlmoco: '11:00', retornoAlmoco: '12:00', saida: '16:00' },
  6: { entrada: '08:00', saidaAlmoco: '12:00', retornoAlmoco: '13:00', saida: '17:00' },
};

/**
 * Plano de marcacoes.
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
      6: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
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
      6: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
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
      6: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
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
      6: ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'],
    },
  },
];

/**
 * Total esperado de marcacoes: 24 + 20 + 21 + 23 = 88.
 */
const TOTAL_ESPERADO = 88;

// --------------------------------------------------------------------- utils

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

function montar(data, hora) {
  return `${data} ${hora}:00`;
}

function horaDoTipo(colaboradorId, tipo) {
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

  // --- 5) Marcacoes --------------------------------------------------------
  console.log('\nGerando marcacoes em dias uteis...');
  const estadoHash = new Map();
  let total = 0;
  const datasUsadas = [];

  try {
    banco.exec('BEGIN IMMEDIATE');
    for (const bloco of PLANO) {
      const data = diasUteisAtras(bloco.diaUtil);
      datasUsadas.push({ diaUtil: bloco.diaUtil, data, rotulo: bloco.rotulo });
      let noDia = 0;
      for (const [idTexto, tipos] of Object.entries(bloco.colaboradores)) {
        const colaboradorId = Number(idTexto);
        for (const tipo of tipos) {
          inserirMarcacao(
            banco,
            estadoHash,
            colaboradorId,
            tipo,
            montar(data, horaDoTipo(colaboradorId, tipo))
          );
          noDia++;
          total++;
        }
      }
      console.log('  DU-' + bloco.diaUtil + ' (' + data + ')  ' + noDia +
        ' marcacoes  (' + bloco.rotulo + ')');
    }
    banco.exec('COMMIT');
  } catch (erro) {
    try { banco.exec('ROLLBACK'); } catch (_) { /* ja encerrada */ }
    console.error('Falha ao gerar marcacoes: ' + erro.message);
    fecharBanco();
    process.exitCode = 1;
    return;
  }

  // --- 6) Verificacao da cadeia de marcacoes -------------------------------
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

  // --- 6.5) Verificacao da cadeia de AJUSTES -------------------------------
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

  // --- 7) Inicio de contagem ----------------------------------------------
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
  let semInicio = 0;
  for (const c of colaboradores) {
    const inicio = mapaInicios.get(c.id);
    if (inicio) {
      console.log('  ' + c.nome + ': ' + inicio);
    } else {
      console.log('  ' + c.nome + ': SEM MARCACAO (desconsiderado na triagem)');
      semInicio++;
    }
  }

  // --- 8) Resumo -----------------------------------------------------------
  const resumo = banco
    .prepare(
      `SELECT COUNT(*) AS total,
              COUNT(DISTINCT substr(timestamp_servidor,1,10)) AS dias,
              SUM(CASE WHEN hash_atual IS NULL THEN 1 ELSE 0 END) AS sem_hash,
              SUM(CASE WHEN delta_segundos IS NULL THEN 1 ELSE 0 END) AS sem_delta
         FROM marcacao`
    )
    .get();

  const hoje = ponto.dataLocal();
  const hojeCount = banco
    .prepare('SELECT COUNT(*) AS t FROM marcacao WHERE substr(timestamp_servidor,1,10) = ?')
    .get(hoje).t;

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

  console.log('\n=== Resumo ===');
  console.log('Colaboradores     : ' + totalColaboradores + ' (esperado 6)');
  console.log('Administradores   : ' + totalAdmins + ' (esperado 1)' +
    (admin ? ' - ' + admin.nome + ' (' + admin.usuario + ')' : ''));
  console.log('Colaboradores sem marcacao: ' + semInicio +
    ' (esperado 0 — todos precisam de inicio de contagem)');
  console.log('Marcacoes geradas : ' + total);
  console.log('Total na tabela   : ' + resumo.total + ' (esperado ' + TOTAL_ESPERADO + ')');
  console.log('Dias distintos    : ' + resumo.dias + ' (esperado 4)');
  console.log('Sem hash_atual    : ' + resumo.sem_hash + ' (esperado 0)');
  console.log('Sem delta_segundos: ' + resumo.sem_delta + ' (a primeira de cada colaborador)');
  console.log('Cadeias integras  : ' + cadeiasOk + '/' + colaboradores.length);
  console.log('Ajustes na tabela : ' + totalAjustes + ' (esperado 0 apos re-seed)');
  console.log('Elos de ajuste    : ' + totalAjusteHash + ' (esperado 0 apos re-seed)');
  console.log('Cadeias de ajuste : ' + cadeiasAjusteOk + '/' + colaboradores.length);
  console.log('Emissoes relatorio: ' + totalEmissoes + ' (esperado 0 apos re-seed)');
  console.log('Ciencia do espelho: ' + totalCiencia + ' (esperado 0 apos re-seed)');
  console.log('Marcacoes hoje    : ' + hojeCount + ' (esperado 0)');
  console.log('Fechamentos       : ' + totalFechamentos + ' (esperado 0)');
  console.log('Snapshots         : ' + totalSnapshots + ' (esperado 0)');

  console.log('\nDatas dos cenarios (todas devem ser dia util):');
  let todosUteis = true;
  for (const d of datasUsadas) {
    const [a, m, dia] = d.data.split('-').map(Number);
    const dow = new Date(a, m - 1, dia).getDay();
    const util = dow >= 1 && dow <= 5;
    if (!util) todosUteis = false;
    console.log('  DU-' + d.diaUtil + ': ' + d.data + ' (' +
      ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'][dow] + ')' +
      (util ? '' : '  <-- NAO E DIA UTIL'));
  }

  const ok = resumo.sem_hash === 0 &&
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
             resumo.total === TOTAL_ESPERADO &&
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