/**
 * Mostra a URL exata de cada resposta 401 numa tela.
 * Uso: node diag-401.js triagem
 */
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const ROTA = process.argv[2] || 'triagem';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 800 },
  });
  const page = await browser.newPage();

  const ruins = [];
  page.on('response', (r) => {
    if (r.status() === 401) ruins.push(r.url().replace(BASE, ''));
  });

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

  await page.goto(BASE + '/#/' + ROTA, { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2500));

  const titulo = await page.evaluate(() => {
    const h = document.querySelector('h1');
    return h ? h.textContent.trim() : '(sem h1)';
  });
  console.log('ROTA ' + ROTA + ' -> ' + titulo);
  console.log('401s (' + ruins.length + '):');
  ruins.forEach((u) => console.log('   ' + u));

  await browser.close();
})();
