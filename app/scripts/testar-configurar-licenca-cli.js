/**
 * testar-configurar-licenca-cli.js — o CLI que o instalador chama
 *
 * Foca no que quebrou no Windows (commit seguinte): o processo precisa sair
 * com o codigo certo e SEM abortar. O instalador (.ps1) decide por
 * $LASTEXITCODE; um crash depois de imprimir "ok" faz a instalacao ser
 * desfeita mesmo tendo dado certo.
 *
 * Cada caso roda um processo filho de verdade (execFileSync), porque o
 * defeito e' do ENCERRAMENTO do processo — nao aparece se a funcao for
 * chamada dentro do proprio teste.
 */
'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const RAIZ = path.resolve(__dirname, '..', '..');
const CLI = path.join(RAIZ, 'app', 'scripts', 'configurar-licenca.js');

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

/** Roda o CLI e devolve { codigo, fora, erro } sem lancar no codigo != 0. */
function rodar(args, env = {}) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponto-cli-'));
  const ini = path.join(pasta, 'licenca.ini');
  try {
    const fora = execFileSync(process.execPath, [CLI, ...args], {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, PONTO_LICENCA_INI: ini, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { codigo: 0, fora, erro: '', ini };
  } catch (e) {
    return {
      codigo: e.status === undefined ? -1 : e.status,
      fora: e.stdout || '',
      erro: e.stderr || '',
      ini,
    };
  } finally {
    // limpa depois que quem chamou leu os arquivos
    setTimeout(() => fs.rmSync(pasta, { recursive: true, force: true }), 100);
  }
}

/** O JSON e' a ultima linha com chave — avisos do Node vem antes. */
function json(fora) {
  const linha = String(fora).split(/\r?\n/).filter((l) => l.trim().startsWith('{')).pop();
  if (!linha) return null;
  try { return JSON.parse(linha); } catch (_) { return null; }
}

const CNPJ_VALIDO = '13.441.937/0001-44';
const CNPJ_DV_ERRADO = '13.441.937/0001-45';

console.log('--- codigos de saida ---');

const c1 = rodar(['--cnpj', CNPJ_VALIDO]);
checa('CNPJ valido: codigo 0', c1.codigo === 0, 'codigo=' + c1.codigo);
checa('CNPJ valido: devolve ok=true', json(c1.fora) && json(c1.fora).ok === true,
  String(c1.fora).slice(0, 120));

const c2 = rodar(['--cnpj', CNPJ_DV_ERRADO]);
checa('DV errado: codigo 2 (o .ps1 trata como CNPJ invalido)',
  c2.codigo === 2, 'codigo=' + c2.codigo);
checa('DV errado: ok=false', json(c2.fora) && json(c2.fora).ok === false);
checa('DV errado: mensagem explica o digito',
  /digito verificador/i.test((json(c2.fora) || {}).mensagem || ''),
  (json(c2.fora) || {}).mensagem);

const c3 = rodar([]);
checa('sem argumento: codigo 1 (erro de uso)', c3.codigo === 1, 'codigo=' + c3.codigo);

console.log('\n--- nenhuma saida pode abortar o processo ---');

// ESTE E' O DEFEITO RELATADO: JSON impresso e, DEPOIS, assertion do libuv.
// O stderr do Node nao pode conter assertion/abort em nenhum caminho.
for (const [nome, args, env] of [
  ['--consultar (abre o SQLite de verdade)', ['--cnpj', CNPJ_VALIDO, '--consultar'], {}],
  ['--mostrar', ['--mostrar'], {}],
  ['--verificar', ['--verificar'], {}],
  ['--ajuda', ['--ajuda'], {}],
  ['CNPJ valido sem consultar', ['--cnpj', CNPJ_VALIDO], {}],
]) {
  const r = rodar(args, env);
  const temAssert = /assertion|abort|UV_HANDLE_CLOSING/i.test(r.erro);
  checa('sem crash em ' + nome, !temAssert,
    String(r.erro).split(/\r?\n/).filter((l) => l.trim()).slice(0, 2).join(' | '));
  checa('codigo 0 em ' + nome, r.codigo === 0, 'codigo=' + r.codigo);
}

console.log('\n--- o arquivo gravado ---');

const c4 = rodar(['--cnpj', CNPJ_VALIDO]);
const gravado = fs.existsSync(c4.ini) ? fs.readFileSync(c4.ini, 'utf8') : '';
checa('grava o licenca.ini', gravado.length > 0);
checa('grava o CNPJ normalizado (so digitos)', /cnpj=13441937000144/.test(gravado), gravado);
checa('NAO grava URL/chave de exemplo', !/SEU-PROJETO/.test(gravado) && !/SUA_CHAVE/.test(gravado));

console.log('\n--- variavel de ambiente sobrepoe o padrao ---');

const c5 = rodar(['--verificar'], {
  PONTO_SUPABASE_URL: 'https://envteste123.supabase.co',
  PONTO_SUPABASE_CHAVE: 'sb_publishable_envteste',
});
const j5 = json(c5.fora);
checa('--verificar aceita env', c5.codigo === 0 && j5 && j5.pronto_para_pacote === true,
  String(c5.fora).slice(0, 150));
checa('--verificar mostra a URL da env', j5 && /envteste123/.test(j5.url || ''), (j5 || {}).url);

const c6 = rodar(['--verificar'], { PONTO_SUPABASE_CHAVE: 'sb_secret_vazada' });
const j6 = json(c6.fora);
checa('--verificar BLOQUEIA chave secret', c6.codigo === 2 && j6 && j6.pronto_para_pacote === false,
  'codigo=' + c6.codigo);
checa('--verificar nomeia a secret no problema',
  j6 && j6.problemas.some((p) => /SECRET/i.test(p)), JSON.stringify(j6 && j6.problemas));

console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
