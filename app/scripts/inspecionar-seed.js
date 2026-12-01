// ============================================================================
// Mostra o conteudo dos arquivos de seed e migration
// Uso: node inspecionar-seed.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = 'C:\\sistema\\Controle_de_Ponto';
const BACKEND = path.join(RAIZ, 'app', 'backend');

const pastas = [
  path.join(BACKEND, 'src', 'banco', 'seeds'),
  path.join(BACKEND, 'src', 'banco', 'migrations'),
  path.join(BACKEND, 'src', 'banco'),
];

for (const pasta of pastas) {
  if (!fs.existsSync(pasta)) {
    console.log('\n[ausente] ' + pasta + '\n');
    continue;
  }
  console.log('\n========================================');
  console.log('PASTA: ' + pasta);
  console.log('========================================');

  for (const item of fs.readdirSync(pasta, { withFileTypes: true })) {
    if (item.isDirectory()) {
      console.log('  [dir] ' + item.name);
      continue;
    }
    if (!item.name.endsWith('.js') && !item.name.endsWith('.sql')) continue;
    const completo = path.join(pasta, item.name);
    const bytes = fs.statSync(completo).size;
    console.log('\n------- ' + item.name + ' (' + bytes + ' bytes) -------');
    console.log(fs.readFileSync(completo, 'utf8'));
    console.log('------- fim de ' + item.name + ' -------');
  }
}

console.log('\n');