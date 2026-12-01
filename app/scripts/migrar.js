// ============================================================================
// Executor de migrations e seeds
// Uso:
//   node migrar.js            -> roda apenas as migrations
//   node migrar.js --seed     -> roda migrations e depois o seed
//   node migrar.js --reset    -> apaga o banco e recria do zero
// ============================================================================

const path = require('node:path');
const fs = require('node:fs');

const RAIZ = path.resolve(__dirname, '..');
const PASTA_MIGRATIONS = path.join(RAIZ, 'backend', 'src', 'banco', 'migrations');
const PASTA_SEEDS = path.join(RAIZ, 'backend', 'src', 'banco', 'seeds');
const PASTA_DADOS = path.join(RAIZ, '..', 'dados');
const CAMINHO_BANCO = path.join(PASTA_DADOS, 'ponto.db');

const argumentos = process.argv.slice(2);
const executarSeed = argumentos.includes('--seed') || argumentos.includes('--reset');
const resetar = argumentos.includes('--reset');

function log(mensagem, tipo = 'info') {
  const cores = {
    info: '\x1b[36m',
    ok: '\x1b[32m',
    aviso: '\x1b[33m',
    erro: '\x1b[31m',
    neutro: '\x1b[90m',
  };
  const cor = cores[tipo] || cores.info;
  console.log(`${cor}${mensagem}\x1b[0m`);
}

function listarArquivosSql(pasta) {
  if (!fs.existsSync(pasta)) return [];
  return fs
    .readdirSync(pasta)
    .filter((arquivo) => arquivo.endsWith('.sql'))
    .sort();
}

function principal() {
  // Reset: apaga banco e arquivos WAL
  if (resetar) {
    log('Reset solicitado. Apagando banco existente...', 'aviso');
    for (const sufixo of ['', '-wal', '-shm']) {
      const arquivo = CAMINHO_BANCO + sufixo;
      if (fs.existsSync(arquivo)) {
        fs.unlinkSync(arquivo);
        log(`  Removido: ${path.basename(arquivo)}`, 'neutro');
      }
    }
  }

  if (!fs.existsSync(PASTA_DADOS)) {
    fs.mkdirSync(PASTA_DADOS, { recursive: true });
    log(`Pasta de dados criada: ${PASTA_DADOS}`, 'neutro');
  }

  // Carrega o módulo de banco do backend
  const caminhoModuloBanco = path.join(RAIZ, 'backend', 'src', 'config', 'banco.js');
  if (!fs.existsSync(caminhoModuloBanco)) {
    log(`Módulo de banco não encontrado em: ${caminhoModuloBanco}`, 'erro');
    process.exit(1);
  }

  const { obterBanco, fecharBanco, CAMINHO_BANCO: caminhoReal } = require(caminhoModuloBanco);
  const banco = obterBanco();

  log(`Banco: ${caminhoReal}`, 'neutro');

  // Executa migrations
  const migrations = listarArquivosSql(PASTA_MIGRATIONS);
  if (migrations.length === 0) {
    log('Nenhuma migration encontrada.', 'aviso');
  }

  log(`\nExecutando ${migrations.length} migration(s)...`, 'info');
  for (const arquivo of migrations) {
    const caminho = path.join(PASTA_MIGRATIONS, arquivo);
    const sql = fs.readFileSync(caminho, 'utf8');
    try {
      banco.exec(sql);
      log(`  OK: ${arquivo}`, 'ok');
    } catch (erro) {
      log(`  FALHA: ${arquivo}`, 'erro');
      log(`  ${erro.message}`, 'erro');
      fecharBanco();
      process.exit(1);
    }
  }

  // Executa seeds
  if (executarSeed) {
    const seeds = listarArquivosSql(PASTA_SEEDS);
    log(`\nExecutando ${seeds.length} seed(s)...`, 'info');
    for (const arquivo of seeds) {
      const caminho = path.join(PASTA_SEEDS, arquivo);
      const sql = fs.readFileSync(caminho, 'utf8');
      try {
        banco.exec(sql);
        log(`  OK: ${arquivo}`, 'ok');
      } catch (erro) {
        log(`  FALHA: ${arquivo}`, 'erro');
        log(`  ${erro.message}`, 'erro');
        fecharBanco();
        process.exit(1);
      }
    }
  }

  // Verificação final
  const tabelas = banco
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all();

  log(`\nTabelas no banco (${tabelas.length}):`, 'info');
  for (const tabela of tabelas) {
    log(`  ${tabela.name}`, 'neutro');
  }

  if (executarSeed) {
    const totalColaboradores = banco.prepare('SELECT COUNT(*) AS total FROM colaborador').get();
    const totalMarcacoes = banco.prepare('SELECT COUNT(*) AS total FROM marcacao').get();
    log(`\nColaboradores: ${totalColaboradores.total}`, 'ok');
    log(`Marcações: ${totalMarcacoes.total}`, 'ok');
  }

  fecharBanco();
  log('\nConcluído.', 'ok');
}

try {
  principal();
} catch (erro) {
  log(`Erro inesperado: ${erro.message}`, 'erro');
  console.error(erro);
  process.exit(1);
}