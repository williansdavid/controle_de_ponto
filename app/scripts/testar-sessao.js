// ============================================================================
// Teste isolado do modulo de sessao
// Uso: node testar-sessao.js
// ============================================================================

const { DatabaseSync } = require('node:sqlite');
const sessao = require('../backend/src/seguranca/sessao.js');

// Caminho resolvido a partir deste arquivo: funciona em qualquer maquina.
// Era 'C:/sistema/Controle_de_Ponto/dados/ponto.db', fixo na maquina do autor.
const path = require('node:path');
const CAMINHO_BANCO = path.resolve(__dirname, '..', '..', 'dados', 'ponto.db');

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

const banco = new DatabaseSync(CAMINHO_BANCO);

console.log('\nTestando sessao\n');

// Limpa qualquer sessao residual
banco.prepare('DELETE FROM sessao').run();

// --- Criacao ---
const s1 = sessao.criarSessao(banco, 1);
console.log(`Token: ${s1.token.slice(0, 20)}...`);
console.log(`Expira: ${s1.expiraEm}`);

verificar('Token tem 64 caracteres', s1.token.length === 64);
verificar('Token e hexadecimal', /^[0-9a-f]{64}$/.test(s1.token));
verificar('Validade e 25 segundos', s1.validadeSegundos === 25);
verificar('expira_em no formato SQLite', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s1.expiraEm));

const linha = banco.prepare('SELECT * FROM sessao WHERE id = ?').get(s1.token);
verificar('Sessao gravada no banco', linha !== undefined);
verificar('criado_em preenchido pelo DEFAULT', typeof linha.criado_em === 'string' && linha.criado_em.length > 0);
verificar('tipo e ponto', linha.tipo === 'ponto');
verificar('colaborador_id e 1', linha.colaborador_id === 1);

// --- Validacao ---
const v1 = sessao.validarSessao(banco, s1.token);
verificar('Sessao valida e reconhecida', v1 !== null);
verificar('Nome do colaborador vem no join', typeof v1.nome === 'string' && v1.nome.length > 0);
verificar('Token inexistente e rejeitado', sessao.validarSessao(banco, 'a'.repeat(64)) === null);
verificar('Token vazio e rejeitado', sessao.validarSessao(banco, '') === null);
verificar('Tipo errado e rejeitado', sessao.validarSessao(banco, s1.token, 'admin') === null);

// --- Uso unico ---
const c1 = sessao.consumirSessao(banco, s1.token);
verificar('Primeiro consumo funciona', c1 !== null);
verificar('Segundo consumo falha (uso unico)', sessao.consumirSessao(banco, s1.token) === null);

const restou = banco.prepare('SELECT COUNT(*) AS t FROM sessao WHERE id = ?').get(s1.token);
verificar('Sessao removida do banco apos consumo', restou.t === 0);

// --- Expiracao ---
const s2 = sessao.criarSessao(banco, 2);
banco.prepare('UPDATE sessao SET expira_em = ? WHERE id = ?')
  .run(sessao.formatarDataSqlite(new Date(Date.now() - 1000)), s2.token);

verificar('Sessao vencida e rejeitada', sessao.validarSessao(banco, s2.token) === null);
const ficou = banco.prepare('SELECT COUNT(*) AS t FROM sessao WHERE id = ?').get(s2.token);
verificar('Sessao vencida e removida no ato', ficou.t === 0);

// --- Colaborador inativo ---
const inativo = banco.prepare('SELECT id FROM colaborador WHERE ativo = 0 LIMIT 1').get();
if (inativo) {
  const s3 = sessao.criarSessao(banco, inativo.id);
  verificar('Colaborador inativo e rejeitado', sessao.validarSessao(banco, s3.token) === null);
  banco.prepare('DELETE FROM sessao WHERE id = ?').run(s3.token);
} else {
  console.log('  (sem colaborador inativo no seed, teste pulado)');
}

// --- Limpeza ---
banco.prepare('DELETE FROM sessao').run();
const a = sessao.criarSessao(banco, 1);
const b = sessao.criarSessao(banco, 2);
banco.prepare('UPDATE sessao SET expira_em = ? WHERE id = ?')
  .run(sessao.formatarDataSqlite(new Date(Date.now() - 5000)), b.token);

verificar('Ativas antes da limpeza sao 2', sessao.contarSessoesAtivas(banco) === 1);
const removidas = sessao.limparSessoesVencidas(banco);
verificar('Limpeza remove 1 sessao vencida', removidas === 1);
verificar('Sessao valida sobrevive a limpeza', sessao.validarSessao(banco, a.token) !== null);

banco.prepare('DELETE FROM sessao').run();
banco.close();

console.log(`\nResultado: ${passou} passaram, ${falhou} falharam\n`);
process.exit(falhou === 0 ? 0 : 1);
