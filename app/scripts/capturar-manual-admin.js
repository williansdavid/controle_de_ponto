/**
 * Captura as telas do administrador para o manual.
 *
 * POR QUE ESTE FLUXO: o app limpa o sessionStorage ao montar #/login, e
 * navegar só por hash nao remonta a tela. A sequencia que funciona e:
 *
 *   1. goto #/login            (pagina do app carregada)
 *   2. fetch /api/admin/login  + sessionStorage.setItem   (sessao gravada)
 *   3. goto #/rota             (grava a rota no hash)
 *   4. reload()                (remonta o app JA com sessao)
 *
 * Sem o reload o app continua na tela de login, porque a mudanca de hash nao
 * dispara a remontagem nesta versao do roteador.
 */
'use strict';

const puppeteer = require('puppeteer-core');
const fs = require('node:fs');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const DESTINO = process.argv[2] || 'app/frontend/img/manual-admin';

const TELAS = [
  ['02-painel', 'dashboard'],
  ['03-colaboradores', 'colaboradores'],
  ['04-escalas', 'escala'],
  ['05-triagem', 'triagem'],
  ['06-fechamento', 'fechamento'],
  ['07-relatorios', 'relatorios'],
  ['08-auditoria', 'auditoria'],
];

async function loginNaPagina(page) {
  return page.evaluate(async () => {
    const r = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json();
    if (!j.token) return 'FALHOU';
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: j.token, expiraEm: j.expiraEm, colaborador: j.colaborador,
    }));
    return 'ok';
  });
}

(async () => {
  fs.mkdirSync(DESTINO, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 860 },
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 860 });

  // tela de login (sem sessao)
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: DESTINO + '/01-login.png' });
  console.log('01-login | capturada');

  for (const [arq, rota] of TELAS) {
    // 1) pagina do app carregada
    await page.goto(BASE + '/#/login', { waitUntil: 'domcontentloaded' });
    // 2) sessao
    const estado = await loginNaPagina(page);
    if (estado !== 'ok') { console.log(arq + ' | LOGIN FALHOU'); continue; }
    // 3) rota no hash
    await page.goto(BASE + '/#/' + rota, { waitUntil: 'domcontentloaded' });
    // 4) remonta com sessao
    await page.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 2200));

    const info = await page.evaluate(() => {
      const h = document.querySelector('h1');
      return {
        titulo: h ? h.textContent.trim() : '(sem h1)',
        rota: location.hash,
      };
    });

    if (info.titulo === 'Identificacao') {
      console.log(arq + ' | PERDEU SESSAO (' + info.rota + ')');
      continue;
    }

    await page.screenshot({ path: DESTINO + '/' + arq + '.png' });
    console.log(arq + ' | ' + info.titulo);
  }

  await browser.close();
  console.log('\nPronto: ' + DESTINO);
})();
