// ============================================================================
// Mostra as marcacoes da Ana hoje
// Uso: node diagnosticar-marcacoes.js
// ============================================================================

const { obterBanco } = require('../backend/src/config/banco.js');
const ponto = require('../backend/src/dominio/ponto.js');

const banco = obterBanco();
const hoje = ponto.dataLocal();

console.log('\nMarcacoes de hoje (' + hoje + ')\n');

for (const id of [1, 2, 3, 4, 5, 6]) {
  const marcacoes = banco
    .prepare(
      `SELECT id, tipo, timestamp_servidor, cancelada_em
         FROM marcacao
        WHERE colaborador_id = ?
          AND substr(timestamp_servidor, 1, 10) = ?
        ORDER BY timestamp_servidor`
    )
    .all(id, hoje);

  const ativas = marcacoes.filter((m) => m.cancelada_em === null);
  console.log('Colaborador ' + id + ': ' + marcacoes.length + ' no total, ' + ativas.length + ' ativas');
  for (const m of marcacoes) {
    console.log('   ' + m.timestamp_servidor + '  ' + m.tipo + (m.cancelada_em ? '  [CANCELADA]' : ''));
  }
}

console.log('');