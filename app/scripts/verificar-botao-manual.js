/**
 * Verifica que o botao "Manual" existe na barra do topo de TODAS as telas
 * administrativas e que aponta para /manual-admin.html.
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
    defaultViewport: { width: 1400, height: 860 },
  });
  const page = await browser.newPage();
  let ok = 0, falhou = 0;

  for (const rota of ROTAS) {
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
    await page.goto(BASE + '/#/' + rota, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 1800));

    const info = await page.evaluate(() => {
      const a = document.querySelector('a.topo-manual');
      if (!a) return null;
      const res = a.getBoundingClientRect();
      return {
        href: a.getAttribute('href'),
        texto: a.textContent.trim(),
        alvo: a.getAttribute('target'),
        visivel: res.width > 0 && res.height > 0,
        altura: Math.round(res.height),
      };
    });

    if (info && info.href === '/manual-admin.html' && info.visivel) {
      ok++;
      console.log('OK    ' + rota + ' | "' + info.texto + '" -> ' + info.href +
        ' (' + info.altura + 'px, target=' + info.alvo + ')');
    } else {
      falhou++;
      console.log('FALHA ' + rota + ' | ' + JSON.stringify(info));
    }
  }

  // o manual abre de fato?
  const resposta = await page.goto(BASE + '/manual-admin.html', { waitUntil: 'networkidle2' });
  const temSecoes = await page.evaluate(() =>
    document.querySelectorAll('main section').length);
  const imgs = await page.evaluate(() => {
    const lista = Array.from(document.querySelectorAll('main img'));
    return {
      total: lista.length,
      quebradas: lista.filter((i) => !i.complete || i.naturalWidth === 0).length,
    };
  });
  console.log('\nmanual-admin.html status ' + resposta.status() +
    ' | secoes ' + temSecoes + ' | imagens ' + imgs.total +
    ' (quebradas ' + imgs.quebradas + ')');

  console.log('\nbotao Manual: ' + ok + ' OK, ' + falhou + ' falha(s)');
  await browser.close();
  process.exit(falhou === 0 && imgs.quebradas === 0 ? 0 : 1);
})();
