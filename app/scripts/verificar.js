// ============================================================================
// Verificação da Etapa 1: tabelas e índices
// Uso: node verificar.js
// ============================================================================

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

// Caminho resolvido a partir deste arquivo: funciona em qualquer maquina.
// Era 'C:/sistema/Controle_de_Ponto/dados/ponto.db', fixo na maquina do autor.
const CAMINHO_BANCO = path.resolve(__dirname, '..', '..', 'dados', 'ponto.db');

function log(mensagem, cor = '\x1b[36m') {
  console.log(`${cor}${mensagem}\x1b[0m`);
}

try {
  const banco = new DatabaseSync(CAMINHO_BANCO);

  const tabelas = banco
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all();

  log(`\nTABELAS (${tabelas.length}):`, '\x1b[33m');
  for (const t of tabelas) {
    log(`  ${t.name}`, '\x1b[90m');
  }

  const indices = banco
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all();

  log(`\nINDICES (${indices.length}):`, '\x1b[33m');
  for (const i of indices) {
    log(`  ${i.name}`, '\x1b[90m');
  }

  const colaboradores = banco.prepare('SELECT COUNT(*) AS total FROM colaborador').get();
  const marcacoes = banco.prepare('SELECT COUNT(*) AS total FROM marcacao').get();
  const escalas = banco.prepare('SELECT COUNT(*) AS total FROM escala').get();

  log('\nDADOS DE TESTE:', '\x1b[33m');
  log(`  Colaboradores: ${colaboradores.total}`, '\x1b[90m');
  log(`  Escalas:       ${escalas.total}`, '\x1b[90m');
  log(`  Marcacoes:     ${marcacoes.total}`, '\x1b[90m');

  const diaSemNinguem = banco.prepare(`
    SELECT data FROM (
      SELECT DISTINCT substr(timestamp_servidor, 1, 10) AS data FROM marcacao
    ) GROUP BY data
  `).all();

  log(`\nDias com marcacao: ${diaSemNinguem.length}`, '\x1b[90m');

  const semMarcacao = banco.prepare(`
    SELECT c.id, c.nome,
      (SELECT COUNT(*) FROM marcacao m
        WHERE m.colaborador_id = c.id
          AND substr(m.timestamp_servidor, 1, 10) = '2026-11-10'
          AND m.cancelada_em IS NULL) AS total
    FROM colaborador c
  `).all();

  const semNada = semMarcacao.filter((r) => r.total === 0);
  log(`\nCENARIO 10/11 (deve ter 6 colaboradores sem marcacao):`, '\x1b[33m');
  log(`  Colaboradores sem marcacao em 10/11: ${semNada.length}`, '\x1b[90m');

  const cicloQuebrado = banco.prepare(`
    SELECT colaborador_id, substr(timestamp_servidor, 1, 10) AS data, COUNT(*) AS batidas
    FROM marcacao
    WHERE cancelada_em IS NULL
    GROUP BY colaborador_id, data
    HAVING batidas IN (1, 2, 3)
    ORDER BY data, colaborador_id
  `).all();

  log(`\nCICLOS INCOMPLETOS (1 a 3 batidas):`, '\x1b[33m');
  if (cicloQuebrado.length === 0) {
    log('  Nenhum', '\x1b[90m');
  }
  for (const c of cicloQuebrado) {
    log(`  Colaborador ${c.colaborador_id} em ${c.data}: ${c.batidas} batida(s)`, '\x1b[90m');
  }

  banco.close();
  log('\nVerificacao concluida.', '\x1b[32m');
} catch (erro) {
  console.error(`\x1b[31mErro: ${erro.message}\x1b[0m`);
  process.exit(1);
}
