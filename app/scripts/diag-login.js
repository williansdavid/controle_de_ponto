/**
 * Reproduz o login PELO FORMULARIO, como o administrador faz na tela.
 * Relata o que acontece passo a passo, inclusive erros de console.
 */
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 900 },
  });
  const page = await browser.newPage();

  const erros = [];
  page.on('console', (m) => {
    if (m.type() === 'error') erros.push('CONSOLE: ' + m.text().slice(0, 200));
  });
  page.on('pageerror', (e) => erros.push('PAGEERROR: ' + e.message.slice(0, 300)));
  page.on('response', (r) => {
    const u = r.url().replace(BASE, '');
    if (u.indexOf('/api/') !== -1) {
      erros.push('HTTP ' + r.status() + ' ' + u);
    }
  });

  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1200));

  const campos = await page.evaluate(() =>
    Array.from(document.querySelectorAll('input')).map((i) => ({
      id: i.id, type: i.type, placeholder: i.placeholder, name: i.name,
    })));
  console.log('CAMPOS DO FORMULARIO: ' + JSON.stringify(campos));

  // digita nos dois primeiros campos, como uma pessoa
  await page.click('input');
  await page.keyboard.type('willians.david');
  await page.keyboard.press('Tab');
  await page.keyboard.type('ponto123');

  console.log('\n--- antes do Enter ---');
  console.log('valores: ' + JSON.stringify(await page.evaluate(() =>
    Array.from(document.querySelectorAll('input')).map((i) => i.value))));

  await page.keyboard.press('Enter');
  await new Promise((r) => setTimeout(r, 3500));

  const depois = await page.evaluate(() => ({
    hash: location.hash,
    titulo: document.querySelector('h1')?.textContent.trim(),
    sessao: sessionStorage.getItem('ponto.sessao.admin'),
    corpo: document.body.innerText.slice(0, 300),
  }));

  console.log('\n--- depois do Enter ---');
  console.log('hash: ' + depois.hash);
  console.log('titulo: ' + depois.titulo);
  console.log('sessao gravada? ' + (depois.sessao ? 'SIM (' + depois.sessao.length + ' chars)' : 'NAO'));
  console.log('tela: ' + depois.corpo.replace(/\n+/g, ' | ').slice(0, 220));

  console.log('\n--- eventos de rede e erros ---');
  erros.forEach((e) => console.log('  ' + e));

  await browser.close();
})();
