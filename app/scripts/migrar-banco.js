// ============================================================================
// CLI da atualizacao de banco existente (divida 63)
//
//   node app/scripts/migrar-banco.js             -> so relata, nao altera
//   node app/scripts/migrar-banco.js --aplicar   -> aplica
//
// Sem --aplicar e o modo seguro: mostra exatamente o SQL que rodaria. Use
// assim antes de atualizar uma instalacao com historico real.
// ============================================================================
'use strict';

const { obterBanco, fecharBanco, CAMINHO_BANCO } = require('../backend/src/config/banco.js');
const { planejar, aplicar } = require('../backend/src/banco/migracoes.js');

const aplicar_ = process.argv.includes('--aplicar');

const banco = obterBanco();
console.log('Banco: ' + CAMINHO_BANCO);

const plano = planejar(banco);

if (!plano.tabelasFaltando.length && !plano.colunasFaltando.length && !plano.avisos.length) {
  console.log('Banco ja esta igual ao schema. Nada a fazer.');
  fecharBanco();
  process.exit(0);
}

if (plano.tabelasFaltando.length) {
  console.log('\nTabelas ausentes (' + plano.tabelasFaltando.length + '):');
  plano.tabelasFaltando.forEach((t) => console.log('  + ' + t));
}

if (plano.colunasFaltando.length) {
  console.log('\nColunas ausentes (' + plano.colunasFaltando.length + '):');
  plano.colunasFaltando.forEach((c) => {
    console.log('  + ' + c.tabela + '.' + c.coluna);
    console.log('    ALTER TABLE ' + c.tabela + ' ADD COLUMN ' + c.definicao);
  });
}

if (plano.avisos.length) {
  console.log('\nAvisos (' + plano.avisos.length + ') — nao serao alterados:');
  plano.avisos.forEach((a) => console.log('  ! ' + a));
}

if (!aplicar_) {
  console.log('\nNADA FOI ALTERADO. Para aplicar: node app/scripts/migrar-banco.js --aplicar');
  fecharBanco();
  process.exit(0);
}

const antes = banco.prepare('PRAGMA user_version').get();
console.log('\nAplicando...');
const { feitas, falhas } = aplicar(banco, plano);

feitas.forEach((f) => console.log('  OK   ' + f));
falhas.forEach((f) => console.log('  FALHA ' + f));

// Marca a versao do schema aplicada (hoje sempre 1, mas o campo passa a
// existir para quando houver 002_schema.sql).
banco.exec('PRAGMA user_version = 1;');
void antes;

console.log('\n' + feitas.length + ' criado(s), ' + falhas.length + ' falha(s).');
fecharBanco();
process.exit(falhas.length ? 1 : 0);
