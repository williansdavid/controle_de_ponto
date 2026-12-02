/**
 * testar-regras-pacote.js — o verificador do empacotador
 *
 * Testa o verificador com pacote BOM e com pacotes DEFEITUOSOS. Um
 * verificador que so' e' exercitado no caminho feliz nunca e' testado: se
 * estiver quebrado, aprova tudo e o pacote sai errado em silencio.
 *
 * Cada defeito abaixo ja' aconteceu ou aconteceria se a lista de exclusao
 * mudasse — inclusive o licenca.ini, que eu versionei por engano.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { verificarPacote, PROIBIDOS, OBRIGATORIOS } = require('../../instalador/pacote/regras-pacote.js');

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

const RAIZ = path.resolve(__dirname, '..', '..');

/** Monta um pacote falso: os obrigatorios + os arquivos que o teste pedir. */
function montar(extras = []) {
  const palco = fs.mkdtempSync(path.join(os.tmpdir(), 'pacote-teste-'));
  for (const o of OBRIGATORIOS) {
    const destino = path.join(palco, o);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, '// ok\n');
  }
  for (const e of extras) {
    const destino = path.join(palco, e);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, 'x\n');
  }
  return palco;
}

function problemasCom(extras) {
  const palco = montar(extras);
  try { return verificarPacote(palco); }
  finally { fs.rmSync(palco, { recursive: true, force: true }); }
}

/* ---------------------------------------------------------------------- */
/* 1. Pacote correto passa                                              */
/* ---------------------------------------------------------------------- */
console.log('--- caminho feliz ---');
checa('pacote com so os obrigatorios: aprovado', problemasCom([]).length === 0,
  JSON.stringify(problemasCom([])));

checa('pacote com arquivos normais: aprovado',
  problemasCom(['app/frontend/index.html', 'docs/ROADMAP.md', 'instalador/ABRIR-SISTEMA.bat']).length === 0);

/* ---------------------------------------------------------------------- */
/* 2. Cada defeito e' reprovado                                          */
/* ---------------------------------------------------------------------- */
console.log('\n--- defeitos que NAO podem passar ---');

const defeitos = [
  ['licenca.ini na raiz', ['licenca.ini'], /CNPJ de uma instalacao/],
  ['licenca.ini em subpasta', ['app/licenca.ini'], /CNPJ de uma instalacao/],
  ['banco de desenvolvimento', ['dados/ponto.db'], /banco de desenvolvimento/],
  ['diario do SQLite', ['dados/ponto.db-wal'], /banco de desenvolvimento/],
  ['suite de teste', ['app/scripts/testar-admin.js'], /suite de teste/],
  ['diagnostico', ['app/scripts/diag-telas.js'], /suite de teste/],
  ['varredura de UI (saiu no pacote em 02/12)', ['app/scripts/varrer-defeitos-ui.js'], /suite de teste/],
  ['ferramentas do laboratorio', ['ferramentas/supabase-falso.js'], /laboratorio/],
  ['o build copiando a si mesmo', ['instalador/pacote/x.js'], /copiando a si mesmo/],
  ['zip de execucao anterior', ['antigo.zip'], /zip de execucao anterior/],
];

for (const [nome, extras, esperado] of defeitos) {
  const p = problemasCom(extras);
  const achou = p.some((x) => esperado.test(x));
  checa('reprova: ' + nome, achou, 'problemas: ' + JSON.stringify(p));
}

/* ---------------------------------------------------------------------- */
/* 3. Arquivo obrigatorio faltando                                        */
/* ---------------------------------------------------------------------- */
console.log('\n--- arquivo obrigatorio faltando ---');

const semUm = montar([]);
fs.rmSync(path.join(semUm, 'app/scripts/configurar-licenca.js'));
const p1 = verificarPacote(semUm);
checa('reprova quando falta configurar-licenca.js',
  p1.some((x) => /FALTANDO: app\/scripts\/configurar-licenca\.js/.test(x)), JSON.stringify(p1));
fs.rmSync(semUm, { recursive: true, force: true });

/* ---------------------------------------------------------------------- */
/* 4. As regras cobrem o projeto REAL                                    */
/* ---------------------------------------------------------------------- */
console.log('\n--- contra o projeto real ---');

const verdadeiros = PROIBIDOS.map((p) => p.re).concat(
  OBRIGATORIOS.map((o) => new RegExp('^' + o.replace(/[.]/g, '\\.') + '$'))
);
checa('as 7 regras de proibicao compilam', PROIBIDOS.every((p) => p.re instanceof RegExp));
checa('as 8 obrigatorios existem no repositorio',
  OBRIGATORIOS.every((o) => fs.existsSync(path.join(RAIZ, o))),
  OBRIGATORIOS.filter((o) => !fs.existsSync(path.join(RAIZ, o))).join(', '));

/* O arquivo que eu ja' versionei por engano existe no disco. Esta regra e'
 * o que impede ele de ir para o zip do cliente. */
checa('licenca.ini existe no disco E e proibido (o caso real)',
  fs.existsSync(path.join(RAIZ, 'licenca.ini')) &&
  PROIBIDOS.some((p) => p.re.test('licenca.ini')));

checa('licenca.ini nao esta versionado no git',
  !fs.existsSync(path.join(RAIZ, '.git')) ||
  require('node:child_process').execFileSync('git', ['ls-files', 'licenca.ini'], { cwd: RAIZ, encoding: 'utf8' }).trim() === '');

console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
