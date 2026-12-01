// verificar-status-2.js
const { obterBanco, fecharBanco } = require('../backend/src/config/banco.js');
const banco = obterBanco();

console.log('\n=== Objetos com "status_dia" no sqlite_master ===\n');
for (const o of banco.prepare(
  `SELECT type, name, sql FROM sqlite_master WHERE name LIKE '%status%' OR tbl_name LIKE '%status%'`
).all()) {
  console.log('--- ' + o.type + ': ' + o.name + ' ---');
  console.log(o.sql || '(sem sql)');
  console.log('');
}

console.log('\n=== CREATE TABLE status_dia (busca tolerante) ===\n');
const t = banco.prepare(
  `SELECT sql FROM sqlite_master WHERE type='table' AND name='status_dia'`
).get();
console.log(t ? t.sql : '[nao encontrada]');

console.log('\n=== Todos os arquivos .sql do projeto ===\n');
const fs = require('node:fs');
const path = require('node:path');

function varrer(pasta, nivel = 0) {
  if (nivel > 4 || !fs.existsSync(pasta)) return;
  for (const item of fs.readdirSync(pasta, { withFileTypes: true })) {
    if (item.name === 'node_modules' || item.name === '.git' || item.name === 'dados') continue;
    const completo = path.join(pasta, item.name);
    if (item.isDirectory()) {
      varrer(completo, nivel + 1);
    } else if (item.name.endsWith('.sql')) {
      const stat = fs.statSync(completo);
      const temStatus = fs.readFileSync(completo, 'utf8').includes('status_dia');
      console.log('  ' + completo + '  (' + stat.size + ' bytes)' + (temStatus ? '  <-- contem status_dia' : ''));
    }
  }
}

varrer('C:\\sistema\\Controle_de_Ponto\\app');

fecharBanco();
console.log('\n');