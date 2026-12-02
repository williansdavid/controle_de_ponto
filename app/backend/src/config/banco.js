// ============================================================================
// Conexão única com o SQLite
// Driver: node:sqlite (nativo do Node 24), sem dependência externa
// ============================================================================

const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const RAIZ = path.resolve(__dirname, '..', '..', '..', '..');
const PASTA_DADOS = path.join(RAIZ, 'dados');
// PONTO_BANCO permite apontar para outro arquivo. Existe para TESTE: uma
// suite que sobe o proprio servidor precisa de um banco proprio, senao abre o
// mesmo arquivo do servidor em execucao e derruba as suites seguintes.
// MEDIDO em 02/12/2026: testar-licenca-ui compartilhou dados/ponto.db com o
// servidor da bateria e as 9 suites de dominio caíram (84 falhas).
const CAMINHO_BANCO = process.env.PONTO_BANCO || path.join(PASTA_DADOS, 'ponto.db');

// Garante que a pasta de dados existe antes de abrir o banco
if (!process.env.PONTO_BANCO && !fs.existsSync(PASTA_DADOS)) {
  fs.mkdirSync(PASTA_DADOS, { recursive: true });
}

let instancia = null;

/**
 * Retorna a conexão única com o banco.
 * Abre na primeira chamada e reutiliza nas seguintes.
 */
function obterBanco() {
  if (instancia) return instancia;

  instancia = new DatabaseSync(CAMINHO_BANCO);

  // Configurações aplicadas a cada conexão
  instancia.exec('PRAGMA journal_mode = WAL;');
  instancia.exec('PRAGMA foreign_keys = ON;');
  instancia.exec('PRAGMA synchronous = NORMAL;');
  instancia.exec('PRAGMA busy_timeout = 5000;');

  return instancia;
}

/**
 * Executa uma função dentro de uma transação.
 * Faz rollback automático em caso de erro.
 */
function emTransacao(fn) {
  const banco = obterBanco();
  banco.exec('BEGIN IMMEDIATE;');
  try {
    const resultado = fn(banco);
    banco.exec('COMMIT;');
    return resultado;
  } catch (erro) {
    try {
      banco.exec('ROLLBACK;');
    } catch (_) {
      // rollback pode falhar se a transação já foi encerrada
    }
    throw erro;
  }
}

/**
 * Fecha a conexão. Usado em scripts e ao encerrar o serviço.
 */
function fecharBanco() {
  if (instancia) {
    instancia.close();
    instancia = null;
  }
}

module.exports = {
  obterBanco,
  emTransacao,
  fecharBanco,
  CAMINHO_BANCO,
  PASTA_DADOS,
};