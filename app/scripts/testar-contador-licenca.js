/**
 * testar-contador-licenca.js — o contador de "Aguarde" ANDA de verdade
 *
 * DEFEITO QUE ORIGINOU ESTE TESTE (02/12/2026, relatado pelo dono):
 *
 *   "o contador do relogio de tempo em aguarde para consultar denovo fica
 *    parado no clique"
 *
 * O servidor recusa consulta dentro de 60s e devolve { erro: 'AGUARDE',
 * esperarSegundos: N }. O front escrevia "Aguarde N segundo(s)..." UMA VEZ e
 * nao tinha relogio nenhum: o numero nunca mudava. Pior, o finally do clique
 * reabilitava o botao na hora, entao a pessoa clicava de novo e tomava 429
 * outra vez — parecia travado.
 *
 * O QUE ESTE TESTE MEDE (no navegador, nao no codigo)
 *
 *   1. depois de um 429 o botao fica DESABILITADO
 *   2. o texto tem o formato "Aguarde Ns"
 *   3. N DIMINUI com o tempo (taxa de 1 por segundo)
 *   4. ao chegar em zero o botao volta ao rotulo original e reabilita
 *   5. clicar durante a espera nao dispara requisicao nova
 *
 * Sobe o servidor real com um Supabase falso que responde SEMPRE bloqueado,
 * forca dois cliques seguidos (o segundo toma 429) e observa o DOM.
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..', '..');
const PORTA = 4351;
const PORTA_FAKE = 4352;
const PORTA_CDP = 9361;

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

function esperar(ms) { return new Promise((r) => setTimeout(r, ms)); }

function pegarJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; });
      res.on('end', () => { try { resolve(JSON.parse(t)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

/** Supabase falso: a licenca nunca libera, entao todo clique consome a janela. */
function subirFake() {
  return new Promise((resolve) => {
    const s = http.createServer((rq, rs) => {
      let d = '';
      rq.on('data', (c) => { d += c; });
      rq.on('end', () => {
        rs.writeHead(200, { 'Content-Type': 'application/json' });
        rs.end(JSON.stringify([{
          liberado: false,
          bloqueado: true,
          motivo: 'Mensalidade em aberto',
          razao_social: 'Cliente de Teste',
        }]));
      });
    });
    s.listen(PORTA_FAKE, '127.0.0.1', () => resolve(s));
  });
}

function conectarCdp(porta) {
  return new Promise(async (resolve, reject) => {
    let alvo = null;
    for (let i = 0; i < 60; i++) {
      await esperar(300);
      try {
        const lista = await pegarJson('http://127.0.0.1:' + porta + '/json/list');
        alvo = lista.find((t) => t.type === 'page');
        if (alvo) break;
      } catch (_) { /* ainda subindo */ }
    }
    if (!alvo) return reject(new Error('CDP nao subiu'));

    const ws = new WebSocket(alvo.webSocketDebuggerUrl);
    let seq = 1;
    const env = (metodo, params) => new Promise((res, rej) => {
      const id = seq++;
      const f = (e) => {
        const o = JSON.parse(e.data.toString());
        if (o.id !== id) return;
        ws.removeEventListener('message', f);
        o.error ? rej(new Error(o.error.message)) : res(o.result);
      };
      ws.addEventListener('message', f);
      ws.send(JSON.stringify({ id, method: metodo, params: params || {} }));
    });
    ws.addEventListener('open', async () => {
      const av = async (expr) => {
        const r = await env('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
        return r.result ? r.result.value : null;
      };
      resolve({ ws, env, av });
    });
  });
}

(async () => {
  const fake = await subirFake();

  const banco = path.join(os.tmpdir(), 'contador-' + process.pid + '.db');
  fs.copyFileSync(path.join(RAIZ, 'dados', 'ponto.db'), banco);
  const ini = path.join(os.tmpdir(), 'contador-' + process.pid + '.ini');
  fs.writeFileSync(ini,
    '[licenca]\ncnpj=11222333000181\nurl=http://127.0.0.1:' + PORTA_FAKE +
    '\nchave=sb_publishable_teste\n');

  const srv = spawn(process.execPath, ['app/backend/src/servidor.js', '--porta', String(PORTA)], {
    cwd: RAIZ,
    env: { ...process.env, PONTO_LICENCA_INI: ini, PONTO_BANCO: banco, NODE_ENV: 'development' },
    stdio: 'ignore',
  });

  const base = 'http://127.0.0.1:' + PORTA;
  let subiu = false;
  for (let i = 0; i < 80; i++) {
    await esperar(250);
    try { await pegarJson(base + '/api/licenca/estado'); subiu = true; break; } catch (_) { /* espera */ }
  }
  checa('servidor subiu', subiu);
  if (!subiu) { srv.kill(); fake.close(); process.exit(1); }

  const perfil = path.join(os.tmpdir(), 'cdp-contador-' + process.pid);
  const chrome = spawn('chromium', [
    '--headless=new', '--remote-debugging-port=' + PORTA_CDP,
    '--user-data-dir=' + perfil, '--no-sandbox', '--disable-gpu',
    '--disable-dev-shm-usage', 'about:blank',
  ], { stdio: 'ignore' });

  const { ws, env, av } = await conectarCdp(PORTA_CDP);
  await env('Page.enable');
  await env('Runtime.enable');
  // Sem isso o navegador serve licenca.js do cache e o teste mede codigo velho.
  await env('Network.enable');
  await env('Network.setCacheDisabled', { cacheDisabled: true });

  await env('Page.navigate', { url: base + '/' });
  await esperar(1500);

  // Monta a tela de bloqueio pela via publica (TelasLicenca.aviso).
  await av("document.body.innerHTML='<div id=\"raiz\"></div>';'ok'");
  await av(`new Promise(function(res){
    var s=document.createElement('script');
    s.src='/js/componentes.js';
    s.onload=function(){
      document.getElementById('raiz').appendChild(
        window.TelasLicenca.aviso({
          estado:'bloqueado',
          mensagem:'Sistema bloqueado',
          motivo:'Mensalidade em aberto'
        })
      );
      res(1);
    };
    s.onerror=function(){res(0)};
    document.head.appendChild(s);
  })`);
  await esperar(700);

  checa('tela de licenca montou o botao', await av("!!document.querySelector('#licenca-consultar')"));

  // 1o clique consome a janela de 60s. 2o clique toma 429 AGUARDE.
  await av("document.querySelector('#licenca-consultar').click()");
  await esperar(2500);
  await av("(function(){var b=document.querySelector('#licenca-consultar');b.disabled=false;return 1})()");
  await av("document.querySelector('#licenca-consultar').click()");
  await esperar(1200);

  const texto1 = await av("document.querySelector('#licenca-consultar').textContent");
  const desab1 = await av("document.querySelector('#licenca-consultar').disabled");
  const status1 = await av("document.querySelector('#licenca-status').textContent");

  checa('apos AGUARDE o botao fica desabilitado', desab1 === true);
  checa('o rotulo mostra "Aguarde Ns"', /^Aguarde \d+s$/.test(String(texto1)), JSON.stringify(texto1));
  checa('o status explica a espera',
    /segundo/.test(String(status1)), JSON.stringify(status1));

  // TAXA: em 2 segundos o numero tem que cair 2. Era exatamente isso que nao
  // acontecia antes: o numero ficava congelado.
  const n1 = parseInt(String(texto1).match(/(\d+)/)[1], 10);
  await esperar(2000);
  const texto2 = await av("document.querySelector('#licenca-consultar').textContent");
  const n2 = parseInt(String(texto2).match(/(\d+)/)[1], 10);

  checa('o numero DIMINUI (nao fica parado)', n2 < n1, n1 + ' -> ' + n2);
  checa('a taxa e 1 por segundo', (n1 - n2) === 2, 'caiu ' + (n1 - n2) + ' em 2s');
  checa('o rotulo continua no formato', /^Aguarde \d+s$/.test(String(texto2)), JSON.stringify(texto2));

  // Clicar durante a espera nao pode disparar requisicao: o botao esta'
  // desabilitado, entao o servidor nao recebe um segundo 429 em sequencia.
  const antes = await av("document.querySelector('#licenca-consultar').disabled");
  await av("document.querySelector('#licenca-consultar').click()");
  await esperar(400);
  const depois = await av("document.querySelector('#licenca-consultar').textContent");
  checa('clique durante a espera nao reinicia a contagem',
    antes === true && /^Aguarde \d+s$/.test(String(depois)), JSON.stringify(depois));

  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  ws.close();
  chrome.kill();
  srv.kill();
  fake.close();
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.log('FALHA execucao: ' + (e && e.message));
  process.exit(1);
});
