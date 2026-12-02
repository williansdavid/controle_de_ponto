/**
 * Testa a atualizacao de banco EXISTENTE (divida 63) e a redefinicao de
 * senha pelo administrador.
 *
 * SÃO AS DUAS COISAS QUE SÓ APARECEM EM PRODUÇÃO:
 *
 *   1. Instalar a versao nova por cima de um banco antigo. O schema usa
 *      CREATE TABLE IF NOT EXISTS, então coluna nova não nasce em tabela
 *      que já existe. Foi medido: "no such column: senha_flexivel" (500).
 *
 *   2. O admin redefinindo a senha de outra pessoa. Antes a rota exigia a
 *      senha ATUAL do alvo, ou seja, o admin precisava saber a senha dele.
 *
 * Este script monta um banco com o schema "antigo" (sem senha_flexivel),
 * roda a sincronizacao e prova que as colunas voltam. Não depende do
 * servidor HTTP para o item 1.
 *
 * Uso:  node app/scripts/testar-migracao.js
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

let ok = 0;
const falhas = [];
function chk(nome, cond, det) {
  if (cond) { ok++; console.log('  OK    ' + nome); }
  else { falhas.push(nome + (det ? ' :: ' + det : '')); console.log('  FALHA ' + nome + (det ? ' :: ' + det : '')); }
}

const RAIZ = path.resolve(__dirname, '..');
const SCHEMA = path.join(RAIZ, 'backend', 'src', 'banco', 'migrations', '001_schema.sql');
const { planejar, aplicar } = require(path.join(RAIZ, 'backend', 'src', 'banco', 'migracoes.js'));

// ---------------------------------------------------------------- item 1
console.log('\n=== 1. Banco antigo recebe as colunas que faltam ===');

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'migra-'));
const caminho = path.join(pasta, 'antigo.db');

const antigo = new DatabaseSync(caminho);
antigo.exec(fs.readFileSync(SCHEMA, 'utf8'));

// Envelhece o banco: tira a coluna que a versao de hoje usa.
const colunasAntes = antigo.prepare('PRAGMA table_info(colaborador)').all().map((c) => c.name);
chk('banco de teste nasceu com senha_flexivel', colunasAntes.includes('senha_flexivel'));

// SQLite nao permite DROP COLUMN com CHECK em versao antiga; recriamos a
// tabela sem a coluna, que e o efeito de um banco da versao anterior.
// O schema so tem DDL: sem linha, nao da para provar que a migracao
// preserva dado. Insere uma pessoa como num banco real em uso.
antigo.prepare(`INSERT INTO colaborador (nome, matricula, usuario, senha_hash, cargo, ativo, papel)
  VALUES (?, ?, ?, ?, ?, 1, 'colaborador')`)
  .run('Pessoa Antiga', '001', 'pessoa.antiga', 'hash-de-teste', 'Analista');

antigo.exec('PRAGMA foreign_keys = OFF;');
antigo.exec('BEGIN;');
antigo.exec(`CREATE TABLE colaborador_antigo AS
  SELECT id, nome, matricula, usuario, senha_hash, cargo, ativo, papel,
         criado_em, atualizado_em FROM colaborador;`);
antigo.exec('DROP TABLE colaborador;');
antigo.exec(`CREATE TABLE colaborador (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL, matricula TEXT NOT NULL UNIQUE, usuario TEXT NOT NULL UNIQUE,
    senha_hash TEXT NOT NULL, cargo TEXT,
    ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
    papel TEXT NOT NULL DEFAULT 'colaborador' CHECK (papel IN ('colaborador', 'admin')),
    criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    atualizado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );`);
antigo.exec('INSERT INTO colaborador SELECT * FROM colaborador_antigo;');
antigo.exec('DROP TABLE colaborador_antigo;');
antigo.exec('COMMIT;');

const depoisDeEnvelhecer = antigo.prepare('PRAGMA table_info(colaborador)').all().map((c) => c.name);
chk('banco envelhecido SEM senha_flexivel', !depoisDeEnvelhecer.includes('senha_flexivel'),
  depoisDeEnvelhecer.join(','));
chk('banco envelhecido ainda tem os dados',
  antigo.prepare('SELECT COUNT(*) AS n FROM colaborador').get().n > 0);

const plano = planejar(antigo);
chk('planejar encontra exatamente 1 coluna faltando',
  plano.colunasFaltando.length === 1,
  JSON.stringify(plano.colunasFaltando.map((c) => c.tabela + '.' + c.coluna)));
chk('a coluna apontada e colaborador.senha_flexivel',
  plano.colunasFaltando[0] && plano.colunasFaltando[0].tabela === 'colaborador'
  && plano.colunasFaltando[0].coluna === 'senha_flexivel');
chk('nenhuma "coluna fantasma" vinda de comentario do schema',
  !plano.colunasFaltando.some((c) => /^(e|que|nao|tambem|motivo|com|quando)$/i.test(c.coluna)),
  JSON.stringify(plano.colunasFaltando.map((c) => c.coluna)));

const resultado = aplicar(antigo, plano);
chk('aplicar sem falhas', resultado.falhas.length === 0, JSON.stringify(resultado.falhas));
chk('coluna criada', resultado.feitas.some((f) => /colaborador\.senha_flexivel/.test(f)),
  JSON.stringify(resultado.feitas));

const depois = antigo.prepare('PRAGMA table_info(colaborador)').all();
const colFlex = depois.find((c) => c.name === 'senha_flexivel');
chk('senha_flexivel existe depois', !!colFlex);
chk('respeitou NOT NULL', colFlex && Number(colFlex.notnull) === 1, colFlex && String(colFlex.notnull));
chk('respeitou DEFAULT 0', colFlex && String(colFlex.dflt_value) === '0', colFlex && String(colFlex.dflt_value));

const dadosPreservados = antigo.prepare('SELECT COUNT(*) AS n FROM colaborador').get().n;
chk('dados preservados apos a migracao', dadosPreservados > 0, 'linhas: ' + dadosPreservados);

// Idempotencia: rodar de novo nao faz nada
const segundo = planejar(antigo);
chk('segunda execucao nao tem nada a fazer',
  segundo.colunasFaltando.length === 0 && segundo.tabelasFaltando.length === 0);

// O CHECK declarado no schema e copiado para a coluna nova. O que da para
// provar aqui e que o ALTER levou a definicao completa (tipo + NOT NULL +
// DEFAULT + CHECK), nao so o nome.
const sqlTabela = antigo
  .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='colaborador'")
  .get().sql;
chk('definicao da coluna nova foi levada junto (inclui CHECK)',
  /senha_flexivel[^,]*CHECK\s*\(\s*senha_flexivel\s+IN\s*\(\s*0\s*,\s*1\s*\)/i.test(sqlTabela),
  String(sqlTabela).slice(0, 120));

antigo.close();
fs.rmSync(pasta, { recursive: true, force: true });

// ---------------------------------------------------------------- item 2
console.log('\n=== 2. Admin redefine senha de outra pessoa ===');
const codigo = fs.readFileSync(
  path.join(RAIZ, 'backend', 'src', 'dominio', 'colaborador.js'), 'utf8');
chk('dominio aceita redefinirPorTerceiro',
  /redefinirPorTerceiro/.test(codigo));
chk('sem redefinirPorTerceiro ainda exige senha atual',
  /!redefinirPorTerceiro && \(typeof senhaAtual/.test(codigo));
chk('sem redefinirPorTerceiro ainda confere o hash',
  /!redefinirPorTerceiro && !senhaSeguranca\.verificarSenha/.test(codigo));

const rota = fs.readFileSync(path.join(RAIZ, 'backend', 'src', 'rotas', 'rotas-admin.js'), 'utf8');
chk('rota PUT .../senha marca redefinirPorTerceiro: true',
  /redefinirPorTerceiro:\s*true/.test(rota));
chk('rota continua protegida por sessaoAdmin',
  // A cadeia ganhou comLicenca quando a licenca entrou (02/12/2026). A
  // asserção confere a PRESENCA de sessaoAdmin na rota, nao a posicao dele:
  // prender o teste a string exata quebra a cada middleware novo e nao prova
  // nada a mais sobre a protecao.
  /roteador\.put\('\/api\/colaboradores\/:id\/senha',[^)]*sessaoAdmin/.test(rota));

// Formato compativel com ferramentas/rodar-suites.sh, que le
// "N passaram, N falharam". Antes esta suite imprimia "N OK, N falha(s)" e a
// bateria a reportava como SEM RESULTADO — falso alarme que eu caçaria toda vez.
console.log('\n' + ok + ' passaram, ' + falhas.length + ' falharam');
if (falhas.length) { falhas.forEach((f) => console.log('  - ' + f)); process.exitCode = 1; }
