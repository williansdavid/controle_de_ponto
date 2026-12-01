// ============================================================================
// Migra os hashes de senha do seed (bcrypt) para scrypt.
//
// O seed gravou hashes bcrypt, que nao validam com o modulo scrypt.
// Este script regrava os 6 colaboradores com a senha padrao de
// desenvolvimento (ponto123), preservando tudo o mais no banco.
//
// Uso: node migrar-senhas.js
// ============================================================================

const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const { gerarHash, verificarSenha, hashNecessitaMigracao } = require('../backend/src/seguranca/senha.js');

// Caminho resolvido a partir deste arquivo: funciona em qualquer maquina.
// Era 'C:/sistema/Controle_de_Ponto/dados/ponto.db', fixo na maquina do autor.
const CAMINHO_BANCO = path.resolve(__dirname, '..', '..', 'dados', 'ponto.db');
const SENHA_PADRAO = 'ponto123';

const banco = new DatabaseSync(CAMINHO_BANCO);

console.log('\nMigracao de hashes de senha\n');

const colaboradores = banco
  .prepare('SELECT id, nome, senha_hash FROM colaborador ORDER BY id')
  .all();

let migrados = 0;
let jaOk = 0;
let falhas = 0;

for (const c of colaboradores) {
  const precisa = hashNecessitaMigracao(c.senha_hash);

  if (!precisa) {
    console.log(`  PULADO  ${c.id.toString().padStart(2)} ${c.nome} (ja em scrypt)`);
    jaOk++;
    continue;
  }

  try {
    const novoHash = gerarHash(SENHA_PADRAO);

    if (!verificarSenha(SENHA_PADRAO, novoHash)) {
      throw new Error('Hash gerado nao valida a propria senha.');
    }

    banco
      .prepare('UPDATE colaborador SET senha_hash = ? WHERE id = ?')
      .run(novoHash, c.id);

    console.log(`  MIGRADO ${c.id.toString().padStart(2)} ${c.nome}`);
    migrados++;
  } catch (erro) {
    console.log(`  FALHA   ${c.id.toString().padStart(2)} ${c.nome}: ${erro.message}`);
    falhas++;
  }
}

// Verificacao final
console.log('\nVerificacao:\n');

const todos = banco
  .prepare('SELECT id, nome, senha_hash FROM colaborador ORDER BY id')
  .all();

let validos = 0;
for (const c of todos) {
  const ok = verificarSenha(SENHA_PADRAO, c.senha_hash);
  const formato = hashNecessitaMigracao(c.senha_hash) ? 'LEGADO' : 'scrypt';
  console.log(`  ${ok ? 'OK  ' : 'FALHA'} ${c.id.toString().padStart(2)} ${c.nome.padEnd(20)} ${formato}`);
  if (ok) validos++;
}

console.log(`\nMigrados: ${migrados} | Ja corretos: ${jaOk} | Falhas: ${falhas}`);
console.log(`Total validando a senha padrao: ${validos}/${todos.length}\n`);

banco.close();
process.exit(falhas === 0 && validos === todos.length ? 0 : 1);
