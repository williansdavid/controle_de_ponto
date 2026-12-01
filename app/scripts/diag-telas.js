/**
 * Diagnostico: abre cada rota administrativa e relata erros de console.
 * Serve para descobrir por que uma tela cai no login.
 */
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const ROTAS = ['dashboard', 'colaboradores', 'escala', 'triagem',
  'fechamento', 'relatorios', 'auditoria'];

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 800 },
  });
  const page = await browser.newPage();

  for (const rota of ROTAS) {
    const erros = [];
    page.removeAllListeners('console');
    page.removeAllListeners('pageerror');
    page.on('console', (m) => { if (m.type() === 'error') erros.push(m.text().slice(0, 200)); });
    page.on('pageerror', (e) => erros.push('PAGEERROR: ' + e.message.slice(0, 200)));

    await page.goto(BASE + '/#/login', { waitUntil: 'domcontentloaded' });
    await page.evaluate(async () => {
      const r = await fetch('/api/admin/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
      });
      const j = await r.json();
      sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
        token: j.token, expiraEm: j.expiraEm, colaborador: j.colaborador,
      }));
    });
    await page.goto(BASE + '/#/' + rota, { waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 2000));

    const titulo = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      return h1 ? h1.textContent.trim() : '(sem h1)';
    });
    console.log(rota + ' -> ' + titulo + (erros.length ? ' | ERROS: ' + erros.join(' // ') : ''));
  }

  await browser.close();
})();
