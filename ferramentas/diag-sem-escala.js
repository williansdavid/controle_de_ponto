// Confere na TELA que a pendencia "Sem escala" aparece para o administrador.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const puppeteer = require('puppeteer-core');

const R = '/home/ethos/.assistant/workspace/work/ponto';
const P = 4561;
const B = 'http://127.0.0.1:' + P;
const esp = (m) => new Promise((r) => setTimeout(r, m));

(async () => {
  const hoje = new Date().toISOString().slice(0, 10);
  const mes = hoje.slice(0, 7);
  const db = path.join(os.tmpdir(), 'semesc.db');
  fs.copyFileSync(path.join(R, 'dados', 'ponto.db'), db);

  const bd = new DatabaseSync(db);
  bd.exec('PRAGMA foreign_keys=OFF');
  for (const t of ['marcacao', 'status_dia']) bd.exec('DELETE FROM ' + t);
  bd.exec('DELETE FROM escala WHERE colaborador_id = 7');
  bd.exec('DELETE FROM colaborador WHERE id = 7');
  bd.exec(`INSERT INTO colaborador (id,nome,matricula,cargo,usuario,senha_hash,papel,ativo)
           VALUES (7,'Maria Souza','099','Auxiliar','maria','X','colaborador',1)`);
  const ins = (t, h) => bd.prepare(
    `INSERT INTO marcacao (colaborador_id,tipo,timestamp_servidor,fonte_hora)
     VALUES (7,?,?,'local')`).run(t, hoje + ' ' + h);
  ins('entrada', '13:34:00');
  ins('saida_almoco', '13:35:00');
  bd.close();
  console.log('cenario: Maria com 2 batidas e SEM escala');

  const ini = path.join(os.tmpdir(), 'semesc.ini');
  fs.writeFileSync(ini, '[licenca]\ncnpj=11222333000181\nurl=http://127.0.0.1:3998\nchave=sb_publishable_teste\n');

  const srv = spawn(process.execPath, ['app/backend/src/servidor.js', '--porta', String(P)], {
    cwd: R,
    env: { ...process.env, PONTO_LICENCA_INI: ini, PONTO_BANCO: db, NODE_ENV: 'development' },
    stdio: 'ignore',
  });

  for (let i = 0; i < 80; i++) {
    await esp(250);
    try {
      await new Promise((res, rej) => http.get(B + '/api/licenca/estado', (r) => {
        r.on('data', () => {});
        r.on('end', res);
      }).on('error', rej));
      break;
    } catch (_) { /* espera */ }
  }

  // API primeiro: e' a fonte da verdade
  const api = await new Promise((res, rej) => {
    const req = http.request(B + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    }, (r2) => {
      let t = '';
      r2.on('data', (c) => { t += c; });
      r2.on('end', () => res(JSON.parse(t)));
    });
    req.on('error', rej);
    req.end(JSON.stringify({ usuario: 'administrador', senha: 'ponto123' }));
  });

  const pend = await new Promise((res, rej) => {
    http.get(B + '/api/triagem/pendencias?mes=' + mes + '&incluirHoje=1',
      { headers: { Authorization: 'Bearer ' + api.token } }, (r) => {
        let t = '';
        r.on('data', (c) => { t += c; });
        r.on('end', () => res(JSON.parse(t)));
      }).on('error', rej);
  });

  const daMaria = (pend.pendencias || []).filter((p) => p.colaboradorId === 7);
  console.log('API -> pendencias da Maria: ' + JSON.stringify(daMaria.map((p) => p.tipo)));

  // Tela
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1600, height: 900 },
  });
  const p = await b.newPage();
  await p.goto(B + '/#/login', { waitUntil: 'domcontentloaded' });
  await p.evaluate(async (m, tok, exp, colab) => {
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: tok, expiraEm: exp, colaborador: colab,
    }));
    sessionStorage.setItem('ponto.mes.operacao', m);
  }, mes, api.token, api.expiraEm, api.colaborador);

  await p.goto(B + '/#/triagem', { waitUntil: 'domcontentloaded' });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 3000));

  const tela = await p.evaluate(() => {
    const main = document.querySelector('main');
    return {
      texto: main ? main.textContent.replace(/\s+/g, ' ').trim() : '',
      cartoes: Array.from(document.querySelectorAll('.triagem-pendencia, [class*="triagem-linha"], [class*="pendencia"]')).map(function(x){return x.textContent.replace(/\s+/g,' ').trim().slice(0,120)}),
      botoes: Array.from(document.querySelectorAll('button'))
        .map((x) => x.textContent.trim()).filter(Boolean),
      selos: Array.from(document.querySelectorAll('.triagem-selo, .selo-ponto'))
        .map((x) => x.textContent.trim()),
    };
  });

  console.log('\nTELA -> contem "Sem escala": ' + /Sem escala/.test(tela.texto));
  console.log('TELA -> contem "Maria":      ' + /Maria/.test(tela.texto));
  console.log('TELA -> botoes: ' + tela.botoes.slice(0, 12).join(' | '));
  console.log('TELA -> cartoes: ' + JSON.stringify(tela.cartoes.slice(0,3)));
  const i=tela.texto.indexOf('Maria');
  console.log('TELA -> em volta da Maria: ' + tela.texto.slice(Math.max(0,i-150), i+250));

  await p.screenshot({ path: '/tmp/sem-escala.png' });
  await b.close();
  srv.kill();
})().catch((e) => { console.log('ERRO: ' + e.message); process.exit(1); });
