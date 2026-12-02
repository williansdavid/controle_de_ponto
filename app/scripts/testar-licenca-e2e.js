/**
 * testar-licenca-e2e.js — licenca x marcacao no SERVIDOR REAL
 *
 * Sobe o servidor de verdade com um servidor falso imitando o PostgREST do
 * Supabase e prova, ponta a ponta:
 *
 *   1. licenca BLOQUEADA -> administracao 402
 *   2. licenca BLOQUEADA -> login de balcao continua funcionando
 *   3. licenca BLOQUEADA -> MARCACAO DE PONTO CONTINUA FUNCIONANDO
 *      (Portaria MTP 671/2021, art. 74, I e IV) <- o criterio que importa
 *   4. licenca LIBERADA  -> administracao volta a autenticar (401 sem token)
 *
 * Exige base semeada com --dev (os 6 colaboradores e a senha ponto123).
 * Sobe o servidor em porta propria, entao nao conflita com a 3000.
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..', '..');
const PORTA = 3055;

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

function esperar(ms) { return new Promise((r) => setTimeout(r, ms)); }

function requisitar(metodo, caminho, corpo, token) {
  return new Promise((resolve, reject) => {
    const dados = corpo ? JSON.stringify(corpo) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port: PORTA,
        path: caminho,
        method: metodo,
        headers: dados
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dados) }
          : {},
      },
      (res) => {
        let t = '';
        res.on('data', (c) => { t += c; });
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(t); } catch (_) { /* pode ser binario */ }
          resolve({ status: res.statusCode, corpo: t, json });
        });
      }
    );
    if (token) req.setHeader('Authorization', 'Bearer ' + token);
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });
}

function respostaPostgrest(estado) {
  return estado === 'ok'
    ? [{ cnpj: '11222333000181', estado: 'ok', razao_social: 'CLIENTE DE TESTE', motivo: null }]
    : [{ cnpj: '11222333000181', estado: 'bloqueado', razao_social: 'CLIENTE DE TESTE', motivo: 'Mensalidade em aberto' }];
}

/**
 * Apaga o cache de licenca do ponto.db.
 *
 * Necessario porque o cache vale 24h por CNPJ — de proposito. Sem limpar,
 * o cenario 2 continuaria usando o 'bloqueado' gravado no cenario 1 e a
 * troca de estado nunca chegaria a ser testada.
 *
 * Em producao isso significa: uma vez liberado no Supabase, o cliente sai
 * do bloqueio em ate' 24h (ou no proximo boot, se for forcado).
 */
function limparCache() {
  const { DatabaseSync } = require('node:sqlite');
  const caminhoBanco = path.join(RAIZ, 'dados', 'ponto.db');
  if (!fs.existsSync(caminhoBanco)) return;
  try {
    const b = new DatabaseSync(caminhoBanco);
    b.exec('PRAGMA busy_timeout = 5000;');
    b.exec('DELETE FROM licenca_cache;');
    b.close();
  } catch (e) {
    console.log('      (aviso: nao limpou o cache: ' + e.message + ')');
  }
}

function subirServidor(arquivoIni, respostas) {
  // Servidor falso no lugar do Supabase
  const falso = http.createServer((req, res) => {
    let d = '';
    req.on('data', (c) => { d += c; });
    req.on('end', () => {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(respostas()));
    });
  });

  return new Promise((resolve) => {
    falso.listen(0, '127.0.0.1', async () => {
      const portaFalsa = falso.address().port;

      fs.writeFileSync(arquivoIni, [
        '[licenca]',
        'cnpj=11222333000181',
        'url=http://127.0.0.1:' + portaFalsa,
        'chave=sb_publishable_teste',
        '',
      ].join('\n'));

      const proc = spawn(process.execPath, ['app/backend/src/servidor.js', '--porta', String(PORTA)], {
        cwd: RAIZ,
        env: { ...process.env, PONTO_LICENCA_INI: arquivoIni, NODE_ENV: 'development' },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let log = '';
      proc.stdout.on('data', (c) => { log += c; });
      proc.stderr.on('data', (c) => { log += c; });

      // espera o relogio responder
      for (let i = 0; i < 60; i++) {
        await esperar(250);
        try {
          const r = await requisitar('GET', '/api/ponto/relogio');
          if (r.status === 200) break;
        } catch (_) { /* ainda subindo */ }
      }

      // Espera a PRIMEIRA consulta terminar. Sem isso o request pode chegar
      // antes de o estado existir e o middleware dispara uma segunda consulta,
      // sobrescrevendo com o estado do servidor falso anterior.
      for (let i = 0; i < 40; i++) {
        await esperar(250);
        if (/Licenca: [A-Z]/.test(log) && !/consultando/.test(log.split('Licenca:')[2] || '')) break;
        if (/LIBERADA|BLOQUEADA|SEM CHAVE|NAO ENCONTRADO|SEM CONTATO/.test(log)) break;
      }
      await esperar(600);

      resolve({
        parar: () => new Promise((r) => {
          falso.close();
          proc.on('exit', r);
          proc.kill('SIGTERM');
        }),
        log: () => log,
      });
    });
  });
}

(async () => {
  const arquivoIni = path.join(os.tmpdir(), 'ponto-e2e-lic.ini');

  /* ======================================================================= */
  /* CENARIO 1: licenca BLOQUEADA                                            */
  /* ======================================================================= */
  console.log('--- cenario: licenca BLOQUEADA ---');
  let estado = 'bloqueado';
  limparCache();
  const s1 = await subirServidor(arquivoIni, () => respostaPostgrest(estado));

  checa('boot reconhece licenca bloqueada', /BLOQUEADA/.test(s1.log()), s1.log().split('\n').find((l) => /Licenca:/.test(l)));

  const admin = await requisitar('GET', '/api/colaboradores');
  checa('administracao responde 402', admin.status === 402, 'HTTP ' + admin.status);
  checa('402 traz motivo legivel', /Mensalidade em aberto/.test(admin.corpo), admin.corpo);
  checa('402 avisa que a marcacao continua', /ponto continua funcionando/i.test(admin.corpo));

  // O login de balcao e' da marcacao: NAO pode ser bloqueado por licenca.
  const loginBalcao = await requisitar('POST', '/api/ponto/login', {
    usuario: 'ana.ribeiro',
    senha: 'ponto123',
  });
  checa('login de balcao funciona com licenca bloqueada',
    loginBalcao.status === 200, 'HTTP ' + loginBalcao.status + ' ' + loginBalcao.corpo.slice(0, 200));

  const token = loginBalcao.json && loginBalcao.json.token;
  checa('login de balcao devolve token de ponto', Boolean(token));

  // =========================================================================
  // O CRITERIO QUE IMPORTA
  // =========================================================================
  const marcar = await requisitar('POST', '/api/ponto/marcar', {}, token);
  // 201 e' o correto: a marcacao CRIA um registro.
  const marcouDeFato =
    (marcar.status === 200 || marcar.status === 201 || marcar.status === 409) &&
    marcouDeFatoOk(marcar.json);

  checa('MARCACAO DE PONTO FUNCIONA com licenca bloqueada',
    marcouDeFato, 'HTTP ' + marcar.status + ' ' + String(marcar.corpo).slice(0, 300));

  await s1.parar();

  /* ======================================================================= */
  /* CENARIO 2: licenca LIBERADA                                             */
  /* ======================================================================= */
  console.log('\n--- cenario: licenca LIBERADA ---');
  estado = 'ok';
  limparCache();
  const s2 = await subirServidor(arquivoIni, () => respostaPostgrest(estado));

  checa('boot reconhece licenca liberada', /LIBERADA/.test(s2.log()));

  const admin2 = await requisitar('GET', '/api/colaboradores');
  checa('administracao volta a exigir login normal (401, nao 402)',
    admin2.status === 401, 'HTTP ' + admin2.status);
  checa('401 e de sessao, nao de licenca',
    /NAO_AUTENTICADO/.test(admin2.corpo), admin2.corpo.slice(0, 200));

  const loginAdmin = await requisitar('POST', '/api/admin/login', {
    usuario: 'administrador',
    senha: 'ponto123',
  });
  checa('administrador entra com a licenca liberada',
    loginAdmin.status === 200, 'HTTP ' + loginAdmin.status + ' ' + loginAdmin.corpo.slice(0, 200));

  const tokenAdmin = loginAdmin.json && loginAdmin.json.token;
  const lista = await requisitar('GET', '/api/colaboradores', null, tokenAdmin);
  checa('admin autenticado le a lista de colaboradores',
    lista.status === 200 && lista.json && Array.isArray(lista.json.colaboradores),
    'HTTP ' + lista.status);

  const marcar2 = await requisitar('POST', '/api/ponto/marcar', {}, 
    (await requisitar('POST', '/api/ponto/login', { usuario: 'bruno.lima', senha: 'ponto123' })).json.token);
  checa('marcacao continua funcionando com licenca liberada',
    (marcar2.status === 200 || marcar2.status === 201 || marcar2.status === 409) &&
    marcouDeFatoOk(marcar2.json),
    'HTTP ' + marcar2.status + ' ' + String(marcar2.corpo).slice(0, 150));

  await s2.parar();

  fs.rmSync(arquivoIni, { force: true });

  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('erro fatal:', e); process.exit(1); });

/**
 * A marcacao pode vir com tipos diferentes de sucesso; basta ter ok e horario.
 *
 * MARCACAO_DUPLICADA (409) tambem PROVA que a rota esta viva: o sistema
 * recusou pela janela anti-dupla de 60s, que so' dispara DEPOIS de uma
 * marcacao gravada. Interpretar 409 como "licenca bloqueou" seria ler o
 * teste ao contrario. O teste nao pode exigir base limpa para passar.
 */
function marcouDeFatoOk(json) {
  if (!json) return false;
  if (json.erro === 'MARCACAO_DUPLICADA') return true;
  if (json.ok === false) return false;
  return Boolean(json.marcacao || json.horario || json.registro || json.sucesso);
}
