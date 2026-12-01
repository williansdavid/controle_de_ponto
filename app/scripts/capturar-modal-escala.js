/**
 * Captura o modal de escala aberto, para o manual.
 * Abre a tela, escolhe um colaborador, abre o modal e fotografa o MODAL.
 */
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const ARQ = process.argv[2] || 'app/frontend/img/manual-admin/04b-modal-escala.png';

(async () => {
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 900 },
  });
  const p = await b.newPage();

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

  await p.goto(BASE + '/#/escala', { waitUntil: 'domcontentloaded' });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2200));

  // escolhe Elaine
  await p.evaluate(() => {
    const sel = Array.from(document.querySelectorAll('select'))
      .find((s) => Array.from(s.options).some((o) => /Elaine/.test(o.textContent)));
    if (!sel) return;
    const op = Array.from(sel.options).find((o) => /Elaine/.test(o.textContent));
    sel.value = op.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 2500));

  await p.evaluate(() => {
    const bt = Array.from(document.querySelectorAll('button'))
      .find((x) => /^nova escala$/i.test(x.textContent.trim()));
    if (bt) bt.click();
  });
  await new Promise((r) => setTimeout(r, 1200));

  // fotografa SO a caixa do modal, que e o que o manual mostra
  const caixa = await p.$('#modal-fundo .modal');
  await caixa.screenshot({ path: ARQ });

  const info = await p.evaluate(() => ({
    secoes: document.querySelectorAll('.form-secao').length,
    inputs: document.querySelectorAll('#modal-corpo input, #modal-corpo select').length,
    botao: Array.from(document.querySelectorAll('#modal-acoes button'))
      .map((b) => b.textContent.trim()).join(' | '),
    corpoCortado: (function () {
      const c = document.getElementById('modal-corpo');
      return c.scrollHeight > c.clientHeight;
    })(),
  }));

  console.log('modal: ' + info.secoes + ' blocos, ' + info.inputs +
    ' campos, botoes [' + info.botao + '], rolando=' + info.corpoCortado);

  await b.close();
})();
