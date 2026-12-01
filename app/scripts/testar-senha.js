// ============================================================================
// Teste isolado do modulo de senha
// Uso: node testar-senha.js
// ============================================================================

const { gerarHash, verificarSenha, hashNecessitaMigracao } = require('../backend/src/seguranca/senha.js');

let passou = 0;
let falhou = 0;

function verificar(descricao, condicao) {
  if (condicao) {
    console.log(`  OK   ${descricao}`);
    passou++;
  } else {
    console.log(`  FALHA ${descricao}`);
    falhou++;
  }
}

console.log('\nTestando scrypt\n');

const senha = 'ponto123';
const hash = gerarHash(senha);

console.log(`Hash gerado: ${hash.slice(0, 60)}...`);
console.log(`Tamanho: ${hash.length} caracteres\n`);

verificar('Hash comeca com scrypt$', hash.startsWith('scrypt$'));
verificar('Hash tem 6 partes separadas por $', hash.split('$').length === 6);
verificar('Senha correta e aceita', verificarSenha(senha, hash) === true);
verificar('Senha errada e rejeitada', verificarSenha('errada', hash) === false);
verificar('Senha com maiuscula e rejeitada', verificarSenha('Ponto123', hash) === false);
verificar('String vazia e rejeitada', verificarSenha('', hash) === false);
verificar('Hash vazio e rejeitado', verificarSenha(senha, '') === false);
verificar('Hash malformado e rejeitado', verificarSenha(senha, 'lixo') === false);

const hash2 = gerarHash(senha);
verificar('Dois hashes da mesma senha sao diferentes (salt)', hash !== hash2);
verificar('Os dois hashes validam a mesma senha', verificarSenha(senha, hash2) === true);

const hashBcryptAntigo = '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
verificar('Hash bcrypt antigo detectado para migracao', hashNecessitaMigracao(hashBcryptAntigo) === true);
verificar('Hash scrypt novo nao precisa migrar', hashNecessitaMigracao(hash) === false);
verificar('Hash bcrypt antigo nao valida senha', verificarSenha(senha, hashBcryptAntigo) === false);

const inicio = Date.now();
gerarHash('teste-de-velocidade');
const duracao = Date.now() - inicio;
console.log(`\nTempo de um hash: ${duracao} ms`);
verificar('Hash em menos de 500 ms', duracao < 500);

console.log(`\nResultado: ${passou} passaram, ${falhou} falharam\n`);
process.exit(falhou === 0 ? 0 : 1);