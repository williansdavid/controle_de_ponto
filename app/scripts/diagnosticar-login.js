// ============================================================================
// Diagnostico da rota de login, chamando as funcoes direto no banco
// Executado a partir de app/scripts, os modulos estao em ../backend/src
// Uso: node diagnosticar-login.js
// ============================================================================

const caminhoBanco = '../backend/src/config/banco.js';
const caminhoPonto = '../backend/src/dominio/ponto.js';
const caminhoSenha = '../backend/src/seguranca/senha.js';
const caminhoSessao = '../backend/src/seguranca/sessao.js';

const { obterBanco } = require(caminhoBanco);

const banco = obterBanco();

console.log('\nDiagnostico da rota de login\n');

// 1) Colunas reais da marcacao
console.log('Colunas da tabela marcacao:');
for (const c of banco.prepare('PRAGMA table_info(marcacao)').all()) {
  console.log('  ' + c.name + ' ' + c.type + (c.notnull ? ' NOT NULL' : '') +
    (c.dflt_value ? ' DEFAULT ' + c.dflt_value : ''));
}

// 2) Colunas da tabela colaborador
console.log('\nColunas da tabela colaborador:');
for (const c of banco.prepare('PRAGMA table_info(colaborador)').all()) {
  console.log('  ' + c.name + ' ' + c.type + (c.notnull ? ' NOT NULL' : ''));
}

// 3) Funcoes de data
console.log('\nFuncoes de data:');
let ponto;
try {
  ponto = require(caminhoPonto);
  console.log('  dataLocal: ' + ponto.dataLocal());
  console.log('  timestampLocal: ' + ponto.timestampLocal());
} catch (e) {
  console.log('  FALHA ao carregar ponto.js: ' + e.message);
  console.log(e.stack);
}

// 4) marcacoesDoDia
if (ponto) {
  console.log('\nTestando ponto.marcacoesDoDia(banco, 1, hoje):');
  try {
    const r = ponto.marcacoesDoDia(banco, 1, ponto.dataLocal());
    console.log('  OK, ' + r.length + ' marcacoes hoje');
  } catch (e) {
    console.log('  FALHA: ' + e.message);
    console.log(e.stack);
  }

  console.log('\nTestando ponto.proximoTipo(banco, 1, hoje):');
  try {
    console.log('  proximo: ' + ponto.proximoTipo(banco, 1, ponto.dataLocal()));
  } catch (e) {
    console.log('  FALHA: ' + e.message);
    console.log(e.stack);
  }

  console.log('\nTestando ponto.estadoDoDia(banco, 1):');
  try {
    const estado = ponto.estadoDoDia(banco, 1);
    console.log('  OK');
    console.log(JSON.stringify(estado, null, 2));
  } catch (e) {
    console.log('  FALHA: ' + e.message);
    console.log(e.stack);
  }
}

// 5) verificarSenha
console.log('\nTestando verificarSenha no banco:');
try {
  const { verificarSenha } = require(caminhoSenha);
  const c1 = banco.prepare('SELECT id, nome, senha_hash, ativo FROM colaborador WHERE id = 1').get();
  console.log('  Colaborador: ' + c1.nome);
  console.log('  ativo: ' + c1.ativo + ' (tipo: ' + typeof c1.ativo + ')');
  console.log('  Hash: ' + c1.senha_hash.slice(0, 30) + '...');
  console.log('  verificarSenha(ponto123): ' + verificarSenha('ponto123', c1.senha_hash));
} catch (e) {
  console.log('  FALHA: ' + e.message);
  console.log(e.stack);
}

// 6) criarSessao
console.log('\nTestando criarSessao:');
try {
  const sessao = require(caminhoSessao);
  const s = sessao.criarSessao(banco, 1);
  console.log('  OK token: ' + s.token.slice(0, 16) + '...');
  banco.prepare('DELETE FROM sessao WHERE id = ?').run(s.token);
} catch (e) {
  console.log('  FALHA: ' + e.message);
  console.log(e.stack);
}

console.log('');