// ============================================================================
// Mostra os arquivos base que a Etapa 3 precisa alterar
// Uso: node inspecionar-base.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const BACKEND = 'C:\\sistema\\Controle_de_Ponto\\app\\backend\\src';

const alvos = [
  path.join(BACKEND, 'config', 'banco.js'),
  path.join(BACKEND, 'middleware', 'autenticacao.js'),
  path.join(BACKEND, 'seguranca', 'sessao.js'),
  path.join(BACKEND, 'compartilhado', 'roteador.js'),
];

for (const caminho of alvos) {
  console.log('\n========================================');
  console.log('ARQUIVO: ' + caminho);
  console.log('========================================');
  if (!fs.existsSync(caminho)) {
    console.log('[AUSENTE]');
    continue;
  }
  console.log(fs.readFileSync(caminho, 'utf8'));
  console.log('------- fim -------');
}

console.log('\n');