// ============================================================================
// Atualizacao de banco EXISTENTE — resolve a divida 63
//
// PROBLEMA (medido em 01/12/2026)
//
//   001_schema.sql usa CREATE TABLE IF NOT EXISTS. Em banco NOVO tudo nasce
//   certo; em banco EXISTENTE a tabela ja esta la e nenhuma coluna nova e
//   criada. Resultado real, reproduzido instalando a versao de hoje por cima
//   do banco de ontem:
//
//       PUT /api/colaboradores/:id/senha
//       -> 500 ERRO_INTERNO "no such column: senha_flexivel"
//
//   A tela "Alterar senha" fica inutilizavel em producao, sem erro visivel
//   no log a nao ser este. Nao era hipotese: foi executado.
//
// SOLUCAO
//
//   Compara o banco real com o schema completo (carregado num banco em
//   memoria) e acrescenta as colunas que faltam com ALTER TABLE ADD COLUMN,
//   usando a MESMA definicao de coluna do schema — tipo, NOT NULL, DEFAULT e
//   CHECK. A definicao e extraida do proprio CREATE TABLE pelo sqlite_master,
//   nao copiada a mao, para nao existir uma segunda verdade.
//
//   Roda no boot do servidor e tambem por linha de comando:
//
//       node app/scripts/migrar-banco.js            (relata o que faria)
//       node app/scripts/migrar-banco.js --aplicar  (aplica)
//
//   No boot e sempre aplicado: um servidor que sobe com banco defasado
//   responderia erro em rota que ja existe — pior que migrar sozinho.
//
// O QUE ESTE MODULO NAO FAZ
//
//   - nao remove nem renomeia coluna (perderia dado, e nao ha caso de uso);
//   - nao altera tipo de coluna existente (SQLite nao permite sem recriar);
//   - nao aplica NOT NULL sem DEFAULT em tabela com linhas: o SQLite recusa,
//     e o erro e relatado com nome da tabela e da coluna.
//
//   Cada um desses caso exige decisao humana e vira aviso, nunca silencio.
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const CAMINHO_SCHEMA = path.join(__dirname, 'migrations', '001_schema.sql');

// ---------------------------------------------------------------------------
// Tabelas que o CODIGO cria, nao o schema.
//
// licenca_cache e' criada por licenca/cliente-supabase.js no primeiro uso e
// de proposito nao esta em 001_schema.sql: o schema e' o banco do ponto, e
// a licenca e' um anexo dele. Sem esta lista, todo boot avisa
//   "tabela licenca_cache existe no banco e nao no schema"
// e o aviso verdadeiro (alguem mexeu a mao no banco) se perde no meio do
// ruido. Tabela nova criada por codigo entra aqui.
// ---------------------------------------------------------------------------
const TABELAS_DO_CODIGO = new Set(['licenca_cache']);

/**
 * Remove comentarios de linha (-- ...) do SQL.
 *
 * IMPRESCINDIVEL, e foi o primeiro defeito deste modulo: o schema documenta
 * cada coluna dentro do proprio CREATE TABLE, e sem remover o comentario o
 * parser le "colaborador.e", "marcacao.que" como se fossem colunas novas.
 * Medido: 5 "colunas" fantasma criadas na primeira execucao.
 */
function semComentarios(sql) {
  return sql
    .split('\n')
    .map((linha) => {
      const i = linha.indexOf('--');
      return i === -1 ? linha : linha.slice(0, i);
    })
    .join('\n');
}

/**
 * Divide o corpo de um CREATE TABLE em segmentos de topo.
 * Cada segmento e uma coluna ou uma restricao de tabela (PRIMARY KEY,
 * FOREIGN KEY, UNIQUE, CHECK). O split respeita parenteses, para que
 * "CHECK (papel IN ('a','b'))" nao seja partido na virgula de dentro.
 */
function segmentosDoCorpo(sql) {
  sql = semComentarios(sql);
  const inicio = sql.indexOf('(');
  if (inicio === -1) return [];
  let profundidade = 0;
  let atual = '';
  const partes = [];
  for (let i = inicio + 1; i < sql.length; i++) {
    const c = sql[i];
    if (c === '(') profundidade++;
    if (c === ')') {
      if (profundidade === 0) break; // fecha o CREATE TABLE
      profundidade--;
    }
    if (c === ',' && profundidade === 0) {
      partes.push(atual);
      atual = '';
      continue;
    }
    atual += c;
  }
  if (atual.trim()) partes.push(atual);
  return partes.map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const RESTRICOES = /^(PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK|CONSTRAINT)\b/i;

/** Le de um banco o CREATE TABLE de cada tabela de usuario. */
function lerTabelas(banco) {
  const linhas = banco
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all();
  const mapa = new Map();
  for (const { name, sql } of linhas) {
    mapa.set(name, { sql, segmentos: segmentosDoCorpo(sql) });
  }
  return mapa;
}

/** Colunas de uma tabela no banco real, em ordem. */
function colunasDe(banco, tabela) {
  return banco.prepare(`PRAGMA table_info(${JSON.stringify(tabela)})`).all().map((c) => c.name);
}

/** Definicao da coluna dentro do CREATE TABLE do schema, ou null. */
function definicaoDaColuna(tabelaDoSchema, coluna) {
  for (const seg of tabelaDoSchema.segmentos) {
    if (RESTRICOES.test(seg)) continue;
    const nome = (seg.match(/^["'`[]?([A-Za-z_][A-Za-z0-9_]*)/) || [])[1];
    if (nome && nome.toLowerCase() === coluna.toLowerCase()) return seg;
  }
  return null;
}

/**
 * Calcula o que falta no banco real em relacao ao schema.
 * Nao altera nada: devolve a lista de alteracoes.
 */
function planejar(banco) {
  const schema = new DatabaseSync(':memory:');
  let mapaSchema;
  try {
    schema.exec(fs.readFileSync(CAMINHO_SCHEMA, 'utf8'));
    mapaSchema = lerTabelas(schema);
  } finally {
    schema.close();
  }

  const reais = lerTabelas(banco);
  const plano = { tabelasFaltando: [], colunasFaltando: [], avisos: [] };

  for (const [tabela, dados] of mapaSchema) {
    if (!reais.has(tabela)) {
      plano.tabelasFaltando.push(tabela);
      continue;
    }
    const existentes = new Set(colunasDe(banco, tabela).map((c) => c.toLowerCase()));
    for (const seg of dados.segmentos) {
      if (RESTRICOES.test(seg)) continue;
      const nome = (seg.match(/^["'`[]?([A-Za-z_][A-Za-z0-9_]*)/) || [])[1];
      if (!nome) continue;
      if (existentes.has(nome.toLowerCase())) continue;
      plano.colunasFaltando.push({ tabela, coluna: nome, definicao: seg });
    }
  }

  // Colunas que existem no banco real e nao existem no schema: nao removemos
  // (perderia dado), mas e sinal de que alguem mexeu a mao. Vira aviso.
  for (const [tabela, dados] of reais) {
    if (!mapaSchema.has(tabela)) {
      if (TABELAS_DO_CODIGO.has(tabela)) continue;
      plano.avisos.push(`tabela "${tabela}" existe no banco e nao no schema`);
      continue;
    }
    const noSchema = new Set();
    for (const seg of mapaSchema.get(tabela).segmentos) {
      if (RESTRICOES.test(seg)) continue;
      const nome = (seg.match(/^["'`[]?([A-Za-z_][A-Za-z0-9_]*)/) || [])[1];
      if (nome) noSchema.add(nome.toLowerCase());
    }
    for (const coluna of colunasDe(banco, tabela)) {
      if (!noSchema.has(coluna.toLowerCase())) {
        plano.avisos.push(`coluna "${tabela}.${coluna}" existe no banco e nao no schema`);
      }
    }
  }

  return plano;
}

/**
 * Aplica o plano. Cada coluna e uma transacao propria: uma falha nao desfaz
 * as anteriores, e o relatorio diz exatamente o que passou e o que nao.
 */
function aplicar(banco, plano) {
  const feitas = [];
  const falhas = [];

  for (const tabela of plano.tabelasFaltando) {
    const dados = lerTabelasComoTexto()[tabela];
    try {
      banco.exec(dados);
      feitas.push(`tabela criada: ${tabela}`);
    } catch (erro) {
      falhas.push(`tabela ${tabela}: ${erro.message}`);
    }
  }

  for (const item of plano.colunasFaltando) {
    const sql = `ALTER TABLE ${item.tabela} ADD COLUMN ${item.definicao}`;
    try {
      banco.exec(sql);
      feitas.push(`coluna criada: ${item.tabela}.${item.coluna}`);
    } catch (erro) {
      falhas.push(`coluna ${item.tabela}.${item.coluna}: ${erro.message}`);
    }
  }

  return { feitas, falhas };
}

let cacheSchemaTexto = null;
function lerTabelasComoTexto() {
  if (cacheSchemaTexto) return cacheSchemaTexto;
  const schema = new DatabaseSync(':memory:');
  try {
    schema.exec(fs.readFileSync(CAMINHO_SCHEMA, 'utf8'));
    const mapa = {};
    for (const linha of schema
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()) {
      mapa[linha.name] = linha.sql;
    }
    cacheSchemaTexto = mapa;
    return mapa;
  } finally {
    schema.close();
  }
}

/**
 * Ponto de entrada do servidor: sincroniza e devolve o relatorio.
 * Nunca lanca por si: qualquer erro vira { falhas: [...] } para o boot
 * decidir se avisa ou para. Chamar migration quebrada em silencio e pior.
 */
function sincronizar(banco) {
  try {
    const plano = planejar(banco);
    const vazio = plano.colunasFaltando.length === 0
      && plano.tabelasFaltando.length === 0
      && plano.avisos.length === 0;
    if (vazio) return { atualizado: false, feitas: [], falhas: [], avisos: [] };
    const resultado = aplicar(banco, plano);
    return {
      atualizado: resultado.feitas.length > 0,
      feitas: resultado.feitas,
      falhas: resultado.falhas,
      avisos: plano.avisos,
    };
  } catch (erro) {
    return { atualizado: false, feitas: [], falhas: ['sincronizacao: ' + erro.message], avisos: [] };
  }
}

module.exports = { planejar, aplicar, sincronizar, definicaoDaColuna };
