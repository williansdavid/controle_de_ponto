// verificar-status.js
const fs = require('node:fs');
const caminho = 'C:\\sistema\\Controle_de_Ponto\\app\\backend\\src\\banco\\migrations\\001_schema.sql';
const sql = fs.readFileSync(caminho, 'utf8');

const i = sql.indexOf('CREATE TABLE status_dia');
console.log('\n=== CREATE TABLE status_dia ===\n');
console.log(sql.slice(i, i + 1200));

console.log('\n=== Valores de status permitidos pelo CHECK ===\n');
const bloco = sql.slice(i, i + 1200);
const m = bloco.match(/CHECK\s*\(\s*status\s+IN\s*\(([\s\S]*?)\)\s*\)/);
if (m) {
  console.log(m[1].split(',').map((s) => s.trim()).join('\n'));
} else {
  console.log('[nao consegui extrair]');
}

// Tenta extrair o INSERT usado pelo proprio schema, se houver
const j = sql.indexOf('INSERT INTO status_dia');
if (j !== -1) {
  console.log('\n=== INSERT exemplo existente ===\n');
  console.log(sql.slice(j, j + 400));
}