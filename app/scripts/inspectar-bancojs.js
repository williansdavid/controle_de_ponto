// ============================================================================
// Inspeciona o config/banco.js e localiza a pasta do frontend
// Uso: node inspectar-bancojs.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = 'C:\\sistema\\Controle_de_Ponto';
const BACKEND = path.join(RAIZ, 'app', 'backend');
const BANCO_JS = path.join(BACKEND, 'src', 'config', 'banco.js');

console.log('\n1) config/banco.js\n');

if (fs.existsSync(BANCO_JS)) {
  const texto = fs.readFileSync(BANCO_JS, 'utf8');
  console.log('Conteudo integral:\n');
  console.log('----------------------------------------');
  console.log(texto);
  console.log('----------------------------------------\n');

  const exporta = texto.match(/module\.exports\s*=\s*\{([^}]*)\}/s);
  if (exporta) {
    console.log('Exportacoes detectadas:', exporta[1].replace(/\s+/g, ' ').trim());
  }
} else {
  console.log('NAO EXISTE em ' + BANCO_JS);
}

console.log('\n2) Pasta do frontend\n');

const candidatos = [
  path.join(RAIZ, 'public'),
  path.join(RAIZ, 'app', 'public'),
  path.join(RAIZ, 'frontend'),
  path.join(RAIZ, 'app', 'frontend'),
  path.join(RAIZ, 'app', 'backend', 'public'),
  path.join(RAIZ, 'web'),
  path.join(RAIZ, 'app', 'web'),
];

for (const c of candidatos) {
  if (!fs.existsSync(c)) continue;
  const itens = fs.readdirSync(c, { withFileTypes: true });
  console.log(`ENCONTRADO: ${c}`);
  for (const i of itens.slice(0, 20)) {
    console.log(`  ${i.isDirectory() ? '[dir]' : '      '} ${i.name}`);
  }
  const temIndex = itens.some((i) => i.name === 'index.html');
  console.log(`  index.html: ${temIndex ? 'SIM' : 'NAO'}\n`);
}

console.log('\n3) Raiz do projeto\n');
for (const i of fs.readdirSync(RAIZ, { withFileTypes: true })) {
  if (i.name === 'node_modules') continue;
  console.log(`  ${i.isDirectory() ? '[dir]' : '     '} ${i.name}`);
}

console.log('');