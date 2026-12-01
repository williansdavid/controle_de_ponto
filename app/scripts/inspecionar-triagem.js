// ============================================================================
// Mostra o que a Etapa 5 precisa conhecer antes de ser escrita
// Uso: node inspecionar-triagem.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const BACKEND = 'C:\\sistema\\Controle_de_Ponto\\app\\backend\\src';
const MIGRATIONS = 'C:\\sistema\\Controle_de_Ponto\\app\\backend\\src\\banco\\migrations';

console.log('\n=== dominio/ponto.js ===\n');
const ponto = path.join(BACKEND, 'dominio', 'ponto.js');
console.log(fs.existsSync(ponto) ? fs.readFileSync(ponto, 'utf8') : '[AUSENTE]');

console.log('\n=== Estrutura de status_dia e ajuste ===\n');
const { obterBanco } = require('../backend/src/config/banco.js');
const banco = obterBanco();

for (const tabela of ['status_dia', 'ajuste', 'feriado', 'evento_auditoria']) {
  console.log('\nTabela ' + tabela + ':');
  for (const c of banco.prepare('PRAGMA table_info(' + tabela + ')').all()) {
    console.log('  ' + c.name + ' ' + c.type + (c.notnull ? ' NOT NULL' : '') +
      (c.dflt_value !== null ? ' DEFAULT ' + c.dflt_value : ''));
  }
}

console.log('\n=== CHECK constraints do schema ===\n');
const pastaMig = path.dirname(ponto); // nao usado, apenas para evitar erro
const caminhoSql = 'C:\\sistema\\Controle_de_Ponto\\app\\backend\\src\\banco\\migrations\\001_schema.sql';
if (fs.existsSync(caminhoSql)) {
  const sql = fs.readFileSync(caminhoSql, 'utf8');
  const linhas = sql.split('\n').filter((l) => l.includes('CHECK'));
  for (const l of linhas) console.log('  ' + l.trim());
} else {
  console.log('  [arquivo 001_schema.sql nao encontrado em ' + caminhoSql + ']');
  console.log('  Procurando .sql na pasta de migrations...');
  const pasta = path.dirname(caminhoSql);
  if (fs.existsSync(pasta)) {
    for (const f of fs.readdirSync(pasta)) {
      if (f.endsWith('.sql')) console.log('    encontrado: ' + f);
    }
  }
}

console.log('\n=== Escalas por colaborador (para saber quem tem dia util) ===\n');
for (const e of banco.prepare(
  `SELECT colaborador_id, COUNT(*) AS dias, MIN(dia_semana) AS min_dia, MAX(dia_semana) AS max_dia
     FROM escala WHERE tipo = 'trabalho' GROUP BY colaborador_id`
).all()) {
  console.log('  colaborador ' + e.colaborador_id + ': ' + e.dias +
    ' escalas, dias da semana ' + e.min_dia + '..' + e.max_dia);
}

console.log('\n=== Marcacoes por data (ultimos 10 dias com dados) ===\n');
for (const m of banco.prepare(
  `SELECT substr(timestamp_servidor,1,10) AS dia, COUNT(*) AS total,
          COUNT(DISTINCT colaborador_id) AS pessoas
     FROM marcacao WHERE cancelada_em IS NULL
     GROUP BY dia ORDER BY dia DESC LIMIT 10`
).all()) {
  console.log('  ' + m.dia + ': ' + m.total + ' marcacoes de ' + m.pessoas + ' colaboradores');
}

console.log('\n=== status_dia existentes ===\n');
const status = banco.prepare('SELECT * FROM status_dia').all();
console.log(status.length === 0 ? '  (vazio)' : JSON.stringify(status, null, 2));

console.log('\n');