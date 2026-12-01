/**
 * Captura TODAS as telas para analise visual.
 * Uso: node capturar-todas.js <pasta>
 */
'use strict';
const puppeteer = require('puppeteer-core');
const fs = require('node:fs');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const DESTINO = process.argv[2] || 'tmp/telas';

const TELAS = [
  ['admin-visao', 'admin'],
  ['painel', 'dashboard'],
  ['colaboradores', 'colaboradores'],
  ['escala', 'escala'],
  ['triagem', 'triagem'],
  ['fechamento', 'fechamento'],
  ['relatorios', 'relatorios'],
  ['auditoria', 'auditoria'],
];

(async () => {
  fs.mkdirSync(DESTINO, { recursive: true });
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1440, height: 900 },
  });
  const p = await b.newPage();

  // login
  await p.goto(BASE + '/#/login', { waitUntil: 'domcontentloaded' });
  await p.evaluate(async () => {
    const r = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json();
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: j.token, expiraEm: j.expiraEm, colaborador: j.colaborador }));
  });

  // tela de login (antes de entrar)
  await p.goto(BASE + '/#/login', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 800));
  await p.screenshot({ path: DESTINO + '/00-login.png' });
  console.log('00-login');

  // regrava a sessao, porque #/login limpa
  await p.evaluate(async () => {
    const r = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json();
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: j.token, expiraEm: j.expiraEm, colaborador: j.colaborador }));
  });

  for (const [arq, rota] of TELAS) {
    await p.goto(BASE + '/#/' + rota, { waitUntil: 'domcontentloaded' });
    await p.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 2400));

    // escala precisa de colaborador selecionado
    if (rota === 'escala') {
      await p.evaluate(() => {
        const sel = Array.from(document.querySelectorAll('select'))
          .find((s) => Array.from(s.options).some((o) => /Elaine/.test(o.textContent)));
        if (!sel) return;
        const op = Array.from(sel.options).find((o) => /Elaine/.test(o.textContent));
        sel.value = op.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await new Promise((r) => setTimeout(r, 2600));
    }

    const t = await p.evaluate(() => document.querySelector('h1')?.textContent.trim() || '?');
    await p.screenshot({ path: DESTINO + '/' + arq + '.png' });
    console.log(arq + ' -> ' + t);
  }

  await b.close();
})();
