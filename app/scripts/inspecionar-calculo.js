// ============================================================================
// Verifica a estrutura para o calculo de horas
// Uso: node inspecionar-calculo.js
// ============================================================================

const { obterBanco } = require('../backend/src/config/banco.js');
const ponto = require('../backend/src/dominio/ponto.js');

const banco = obterBanco();

console.log('\nEstrutura para o calculo de horas\n');

console.log('Todas as tabelas:');
const tabelas = banco
  .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
  .all();
for (const t of tabelas) console.log('  ' + t.name);

const candidatas = tabelas
  .map((t) => t.name)
  .filter((n) => /dia|calculo|hora|resultado|jornal|fechamento/.test(n));

console.log('\nTabelas candidatas a guardar calculo: ' +
  (candidatas.length ? candidatas.join(', ') : 'NENHUMA'));

for (const nome of candidatas) {
  console.log('\nColunas de ' + nome + ':');
  for (const c of banco.prepare('PRAGMA table_info(' + nome + ')').all()) {
    console.log('  ' + c.name + ' ' + c.type + (c.notnull ? ' NOT NULL' : ''));
  }
}

console.log('\nColunas de escala relevantes ao calculo:');
for (const c of banco.prepare('PRAGMA table_info(escala)').all()) {
  console.log('  ' + c.name + ' ' + c.type);
}

console.log('\nColunas de status_dia:');
for (const c of banco.prepare('PRAGMA table_info(status_dia)').all()) {
  console.log('  ' + c.name + ' ' + c.type);
}

console.log('\nFeriados cadastrados:');
for (const f of banco.prepare('SELECT data, descricao, origem FROM feriado ORDER BY data').all()) {
  console.log('  ' + f.data + '  ' + f.descricao + '  (' + f.origem + ')');
}

console.log('\nAmostra de marcacoes com delta e hash (3 linhas):');
for (const m of banco.prepare(
  'SELECT id, colaborador_id, tipo, timestamp_servidor, delta_segundos, hash_atual FROM marcacao ORDER BY id LIMIT 3'
).all()) {
  console.log('  id ' + m.id + ' col ' + m.colaborador_id + ' ' + m.tipo +
    ' ' + m.timestamp_servidor + ' delta ' + m.delta_segundos +
    ' hash ' + (m.hash_atual ? m.hash_atual.slice(0, 12) + '...' : 'NULL'));
}

console.log('\nHoje: ' + ponto.dataLocal() + '\n');