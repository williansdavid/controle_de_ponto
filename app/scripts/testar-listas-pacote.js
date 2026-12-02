/**
 * testar-listas-pacote.js — as DUAS listas de exclusao concordam?
 *
 * O DEFEITO QUE ORIGINOU ESTE TESTE (02/12/2026, no Windows do dono):
 *
 *   PACOTE REPROVADO. Nada foi gerado.
 *     ! instalador/pacote/build-pacote.js - o build copiando a si mesmo
 *     ! instalador/pacote/regras-pacote.js - o build copiando a si mesmo
 *
 * O build-pacote.js (Linux) excluia 'instalador/pacote' inteiro; o
 * gerar-pacote.ps1 (Windows) excluia so' 'instalador\pacote\dist'. As duas
 * listas divergiram e o pacote gerado no Windows saiu diferente do gerado no
 * Linux — do jeito que produz um zip quebrado sem ninguem notar.
 *
 * Avisei na epoca que "mudar num exige mudar no outro". Aviso nao impede
 * nada. Este teste impede: ele le o .ps1 e compara com as regras do .js.
 *
 * O .ps1 nao pode ser EXECUTADO aqui (sem Windows; PowerShell quebra em ARM),
 * mas pode ser LIDO — e' o suficiente para comparar as duas listas.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { EXCLUIR_PASTAS, EXCLUIR_ARQUIVOS, OBRIGATORIOS } = require('../../instalador/pacote/build-pacote.js');

const RAIZ = path.resolve(__dirname, '..', '..');
const PS1 = path.join(RAIZ, 'instalador', 'gerar-pacote.ps1');

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

/** Extrai um array de strings de um bloco $Nome = @( ... ) do PowerShell. */
function lerArrayPs1(texto, nomeVariavel) {
  const re = new RegExp('\\$' + nomeVariavel + '\\s*=\\s*@\\(([\\s\\S]*?)\\n\\)', 'm');
  const m = texto.match(re);
  if (!m) return null;

  const itens = [];
  for (const linhaCrua of m[1].split(/\r?\n/)) {
    // remove comentario de fim de linha (fora de string)
    const linha = linhaCrua.replace(/\s+#.*$/, '').trim();
    if (!linha) continue;
    const mItem = linha.match(/^'([^']*)'/);
    if (mItem) itens.push(mItem[1].replace(/\\/g, '/'));
  }
  return itens;
}

const ps1 = fs.readFileSync(PS1, 'utf8');

console.log('--- as duas listas concordam ---');

const pastas = lerArrayPs1(ps1, 'ExcluirPastas');
const arquivos = lerArrayPs1(ps1, 'ExcluirArquivos');

checa('consigo ler $ExcluirPastas do .ps1', Array.isArray(pastas) && pastas.length > 0,
  JSON.stringify(pastas));
checa('consigo ler $ExcluirArquivos do .ps1', Array.isArray(arquivos) && arquivos.length > 0,
  JSON.stringify(arquivos));

if (Array.isArray(pastas)) {
  const faltamNoPs1 = [...EXCLUIR_PASTAS].filter((p) => !pastas.includes(p));
  checa('toda pasta excluida no .js tambem e no .ps1',
    faltamNoPs1.length === 0,
    'faltando no .ps1: ' + faltamNoPs1.join(', '));

  const sobramNoPs1 = pastas.filter((p) => !EXCLUIR_PASTAS.has(p));
  checa('toda pasta excluida no .ps1 tambem e no .js',
    sobramNoPs1.length === 0,
    'sobrando no .ps1: ' + sobramNoPs1.join(', '));
}

if (Array.isArray(arquivos)) {
  // Compara pelo NOME FINAL. O .ps1 descarta por nome em qualquer pasta
  // ('gerar-pacote.ps1'); o .js pode usar o caminho (instalador/gerar-pacote.ps1).
  // Sao a mesma regra escrita de dois jeitos — comparar o texto cru acusaria
  // divergencia onde nao existe.
  const nome = (x) => x.split('/').pop();
  const nomesPs1 = arquivos.map(nome);
  const faltamNoPs1 = [...EXCLUIR_ARQUIVOS].filter((a) => !nomesPs1.includes(nome(a)));
  checa('todo arquivo excluido no .js tambem e no .ps1',
    faltamNoPs1.length === 0,
    'faltando no .ps1: ' + faltamNoPs1.join(', '));

  const nomesJs = [...EXCLUIR_ARQUIVOS].map(nome);
  const sobramNoPs1 = arquivos.filter((a) => !nomesJs.includes(nome(a)));
  checa('todo arquivo excluido no .ps1 tambem e no .js',
    sobramNoPs1.length === 0,
    'sobrando no .ps1: ' + sobramNoPs1.join(', '));
}

console.log('\n--- as duas listas de conferencia concordam ---');

/** Extrai os Padrao= de $Proibidos e os itens de $Obrigatorios do .ps1. */
function lerProibidosPs1(texto) {
  const ini = texto.indexOf('$Proibidos = @(');
  if (ini === -1) return null;
  const fim = texto.indexOf('\n)', ini);
  const bloco = texto.slice(ini, fim);
  const padroes = [];
  for (const m of bloco.matchAll(/Padrao\s*=\s*'([^']*)'/g)) padroes.push(m[1]);
  return padroes;
}

const proibidos = lerProibidosPs1(ps1);
checa('a conferencia do .ps1 tem 6 padroes proibidos',
  Array.isArray(proibidos) && proibidos.length === 6,
  JSON.stringify(proibidos));

if (Array.isArray(proibidos)) {
  // Os padroes do .ps1 usam barra escapada; normaliza para comparar por
  // COBERTURA, nao por texto igual: o .js descreve o que excluir, o .ps1
  // descreve o que reprovar se aparecer.
  const casos = [
    ['licenca.ini na raiz', 'licenca.ini'],
    ['licenca.ini em subpasta', 'app/licenca.ini'],
    ['banco de desenvolvimento', 'dados/ponto.db'],
    ['suite de teste', 'app/scripts/testar-admin.js'],
    ['laboratorio', 'ferramentas/supabase-falso.js'],
    ['empacotador copiado', 'instalador/pacote/x.js'],
    ['zip anterior', 'antigo.zip'],
  ];
  for (const [nome, caminho] of casos) {
    const pega = proibidos.some((p) => new RegExp(p).test(caminho));
    checa('o .ps1 reprova: ' + nome, pega, 'nenhum padrao casou com ' + caminho);
  }
}

// Comparar CONTAGEM (=== 8) envelhece: toda vez que nasce um arquivo
// obrigatorio o teste vira falso negativo. O que importa e' os DOIS
// empacotadores exigirem O MESMO CONJUNTO, comparado item por item.
const obrigPs1 = ps1.match(/\$Obrigatorios\s*=\s*@\(([\s\S]*?)\n\)/);
const listaPs1 = obrigPs1
  ? (obrigPs1[1].match(/'[^']+'/g) || []).map(x => x.slice(1, -1).replace(/\\/g, '/'))
  : [];
const listaJs = OBRIGATORIOS.slice();

const faltamNoPs1 = listaJs.filter(x => !listaPs1.includes(x));
const sobramNoPs1 = listaPs1.filter(x => !listaJs.includes(x));
checa('o .ps1 exige os MESMOS obrigatorios do .js (' + listaJs.length + ')',
  listaPs1.length > 0 && faltamNoPs1.length === 0 && sobramNoPs1.length === 0,
  'falta no .ps1: ' + JSON.stringify(faltamNoPs1) + ' | sobra no .ps1: ' + JSON.stringify(sobramNoPs1));

checa('ATUALIZAR.bat e atualizar.ps1 sao obrigatorios nos dois',
  listaJs.includes('instalador/ATUALIZAR.bat') && listaJs.includes('instalador/atualizar.ps1') &&
  listaPs1.includes('instalador/ATUALIZAR.bat') && listaPs1.includes('instalador/atualizar.ps1'));

console.log('\n--- o que o .ps1 copia de instalador/ ---');

// O caso concreto do Windows: se 'instalador\pacote' nao estiver nas pastas
// excluidas, o .ps1 copia build-pacote.js e regras-pacote.js.
checa("o .ps1 exclui 'instalador/pacote' INTEIRO (nao so o dist)",
  Array.isArray(pastas) && pastas.includes('instalador/pacote'),
  JSON.stringify(pastas));

checa("o .js tambem exclui 'instalador/pacote' inteiro",
  EXCLUIR_PASTAS.has('instalador/pacote'));

console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
