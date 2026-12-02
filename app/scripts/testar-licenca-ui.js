/**
 * testar-licenca-ui.js — o botao "Consultar agora" SO' aparece quando bloqueado
 *
 * REGRA DO DONO (02/12/2026): "esse botao de ativacao so deve aparecer se nao
 * estiver ativado. se ja esta nao aparece mais".
 *
 * Cobre as duas pontas:
 *   1. SERVIDOR: /api/licenca/estado e /api/licenca/consultar devolvem
 *      bloqueia=true/false coerente com o estado do Supabase.
 *   2. FRONT: o script da licenca so' cria o botao quando bloqueia=true, e o
 *      index.html carrega licenca.js ANTES de login.js (login usa TelasLicenca).
 *
 * Sobe o servidor real com um Supabase falso alternando entre bloqueado e
 * liberado — o mesmo cenario que o dono viveu.
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..', '..');
const PORTA = 4231;
const PORTA_FAKE = 4232;

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

function esperar(ms) { return new Promise((r) => setTimeout(r, ms)); }

function req(metodo, caminho) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORTA, path: caminho, method: metodo }, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(t); } catch (_) { /* ok */ }
        resolve({ status: res.statusCode, json, corpo: t });
      });
    });
    r.on('error', reject);
    r.end();
  });
}

/** Supabase falso com estado controlavel em tempo real. */
let estadoFake = 'bloqueado';
function subirFake() {
  return new Promise((resolve) => {
    const s = http.createServer((rq, rs) => {
      let d = '';
      rq.on('data', (c) => { d += c; });
      rq.on('end', () => {
        rs.statusCode = 200;
        rs.setHeader('Content-Type', 'application/json');
        rs.end(JSON.stringify(
          estadoFake === 'ok'
            ? [{ cnpj: '11222333000181', estado: 'ok', razao_social: 'X', motivo: null }]
            : []
        ));
      });
    });
    s.listen(PORTA_FAKE, '127.0.0.1', () => resolve(s));
  });
}

(async () => {
  const fake = await subirFake();
  const ini = path.join(os.tmpdir(), 'ponto-ui-lic.ini');
  fs.writeFileSync(ini, [
    '[licenca]',
    'cnpj=11222333000181',
    'url=http://127.0.0.1:' + PORTA_FAKE,
    'chave=sb_publishable_teste',
    '',
  ].join('\n'));

  // BANCO PROPRIO. Este teste sobe um servidor e nunca pode compartilhar o
  // dados/ponto.db da bateria: MEDIDO em 02/12/2026 — compartilhando, as 9
  // suites de dominio que rodam depois cairam com 84 falhas, porque dois
  // processos aplicaram migracao no mesmo arquivo ao mesmo tempo.
  const bancoTmp = path.join(os.tmpdir(), 'ponto-ui-' + process.pid + '.db');
  fs.copyFileSync(path.join(RAIZ, 'dados', 'ponto.db'), bancoTmp);

  const proc = spawn(process.execPath, ['app/backend/src/servidor.js', '--porta', String(PORTA)], {
    cwd: RAIZ,
    env: {
      ...process.env,
      PONTO_LICENCA_INI: ini,
      PONTO_BANCO: bancoTmp,
      NODE_ENV: 'development',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  proc.stdout.on('data', (c) => { log += c; });
  proc.stderr.on('data', (c) => { log += c; });

  for (let i = 0; i < 60; i++) {
    await esperar(250);
    try { if ((await req('GET', '/api/ponto/relogio')).status === 200) break; } catch (_) { /* subindo */ }
  }
  await esperar(1500);

  console.log('--- licenca BLOQUEADA (CNPJ nao cadastrado) ---');

  checa('servidor registra CNPJ nao encontrado', /NAO ENCONTRADO/.test(log),
    log.split('\n').find((l) => /Licenca:/.test(l)));

  const e1 = await req('GET', '/api/licenca/estado');
  checa('GET /api/licenca/estado devolve 200', e1.status === 200, 'HTTP ' + e1.status);
  checa('estado.bloqueia = true quando nao ativado', e1.json && e1.json.bloqueia === true,
    JSON.stringify(e1.json));
  checa('mensagem explica que o CNPJ nao foi encontrado',
    /nao encontrou|nao esta cadastrad|Nao encontramos/i.test((e1.json || {}).mensagem || ''),
    (e1.json || {}).mensagem);

  const admin1 = await req('POST', '/api/admin/login');
  checa('login admin responde 402 (nao entrega sessao)', admin1.status === 402, 'HTTP ' + admin1.status);

  console.log('\n--- depois de cadastrar: BOTAO libera ---');

  estadoFake = 'ok';

  const c1 = await req('POST', '/api/licenca/consultar');
  checa('POST /api/licenca/consultar devolve 200', c1.status === 200, 'HTTP ' + c1.status);
  checa('consulta forca o estado novo: bloqueia = false',
    c1.json && c1.json.bloqueia === false, JSON.stringify(c1.json));

  const e2 = await req('GET', '/api/licenca/estado');
  checa('GET /api/licenca/estado passa a refletir bloqueia = false',
    e2.json && e2.json.bloqueia === false, JSON.stringify(e2.json));

  const admin2 = await req('POST', '/api/admin/login');
  checa('login admin deixa de dar 402 depois de liberar',
    admin2.status !== 402, 'HTTP ' + admin2.status);

  console.log('\n--- a regra "so quando nao ativado" no front ---');

  const licJs = fs.readFileSync(path.join(RAIZ, 'app/frontend/js/telas/licenca.js'), 'utf8');

  checa('faixa() devolve null quando bloqueia=false',
    /if \(!estadoLicenca \|\| !estadoLicenca\.bloqueia\) return null;/.test(licJs));

  // O botao so' e' criado dentro do aviso(), que só é chamado no 402.
  checa('o botao nasce dentro do aviso(), nao no carregamento do script',
    /function aviso\(opcoes\)/.test(licJs) &&
    licJs.indexOf("id: 'licenca-consultar'") > licJs.indexOf('function aviso('));

  checa('o botao NAO e criado em nenhum ponto de carga global',
    !/^\s*(var|let|const)\s+\w+\s*=\s*el\('button'/m.test(licJs));

  const loginJs = fs.readFileSync(path.join(RAIZ, 'app/frontend/js/telas/login.js'), 'utf8');
  checa('login so mostra a tela no codigo LICENCA_BLOQUEADA',
    /codigo === 'LICENCA_BLOQUEADA'/.test(loginJs));
  checa('login NAO mostra a tela de licenca em sucesso',
    !/mostrarLicencaBloqueada\([^)]*aposLogin/.test(loginJs));

  const html = fs.readFileSync(path.join(RAIZ, 'app/frontend/index.html'), 'utf8');
  checa('index.html carrega licenca.js ANTES de login.js',
    html.indexOf('/js/telas/licenca.js') !== -1 &&
    html.indexOf('/js/telas/licenca.js') < html.indexOf('/js/telas/login.js'));
  checa('index.html carrega licenca.css',
    html.indexOf('/css/licenca.css') !== -1);

  console.log('\n--- rate limit do botao ---');

  const c2 = await req('POST', '/api/licenca/consultar');
  checa('segunda consulta em menos de 60s: 429', c2.status === 429, 'HTTP ' + c2.status);
  checa('429 diz quantos segundos esperar',
    c2.json && Number.isFinite(c2.json.esperarSegundos),
    JSON.stringify(c2.json));

  proc.kill('SIGTERM');
  await new Promise((r) => proc.on('exit', r));
  fake.close();
  fs.rmSync(ini, { force: true });
  for (const sufixo of ['', '-wal', '-shm']) {
    try { fs.rmSync(bancoTmp + sufixo, { force: true }); } catch (_) { /* ok */ }
  }

  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('erro fatal:', e); process.exit(1); });
