// ============================================================================
// Mostra o que a Etapa 6 precisa conhecer antes de ser escrita
// Uso: node inspecionar-pdf.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const BACKEND = 'C:\\sistema\\Controle_de_Ponto\\app\\backend\\src';

// 1) Schema real de relatorio_emissao
console.log('\n=== CREATE TABLE relatorio_emissao ===\n');
const { obterBanco, fecharBanco, PASTA_DADOS } = require('../backend/src/config/banco.js');
const banco = obterBanco();

const t = banco.prepare(
  `SELECT sql FROM sqlite_master WHERE type='table' AND name='relatorio_emissao'`
).get();
console.log(t ? t.sql : '[nao encontrada]');

console.log('\n=== Conteudo atual de relatorio_emissao ===\n');
try {
  const linhas = banco.prepare('SELECT * FROM relatorio_emissao').all();
  console.log(linhas.length === 0 ? '  (vazio)' : JSON.stringify(linhas, null, 2));
} catch (e) {
  console.log('  erro: ' + e.message);
}

// 2) Rotas de calculo, para reaproveitar o contrato
console.log('\n=== rotas/rotas-calculo.js ===\n');
const rc = path.join(BACKEND, 'rotas', 'rotas-calculo.js');
console.log(fs.existsSync(rc) ? fs.readFileSync(rc, 'utf8') : '[AUSENTE]');

// 3) Pasta de dados (onde os PDFs vao morar)
console.log('\n=== Pasta de dados ===\n');
console.log('  PASTA_DADOS: ' + PASTA_DADOS);
if (fs.existsSync(PASTA_DADOS)) {
  for (const item of fs.readdirSync(PASTA_DADOS, { withFileTypes: true })) {
    console.log('  ' + (item.isDirectory() ? '[dir] ' : '[arq] ') + item.name);
  }
} else {
  console.log('  [nao existe]');
}

// 4) Node version (para saber o que posso usar do core)
console.log('\n=== Ambiente ===\n');
console.log('  Node: ' + process.version);
console.log('  NODE_ENV: ' + (process.env.NODE_ENV || '(nao definido)'));

console.log('\n=== package.json do backend ===\n');
const pkgPath = 'C:\\sistema\\Controle_de_Ponto\\app\\backend\\package.json';
if (fs.existsSync(pkgPath)) {
  console.log(fs.readFileSync(pkgPath, 'utf8'));
} else {
  console.log('  [ausente]');
  const pkgRaiz = 'C:\\sistema\\Controle_de_Ponto\\app\\package.json';
  if (fs.existsSync(pkgRaiz)) {
    console.log('\n=== package.json da raiz ===\n');
    console.log(fs.readFileSync(pkgRaiz, 'utf8'));
  }
}

fecharBanco();
console.log('\n');