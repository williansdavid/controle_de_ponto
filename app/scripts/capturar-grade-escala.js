/**
 * Captura a tela de escalas com a GRADE SEMANAL (v10, 01/12/2026).
 *
 * Substitui a captura antiga, que mostrava a lista de "vigencias" — uma tela
 * que nao existe mais. Aqui um colaborador e selecionado antes de fotografar,
 * porque a grade so aparece depois da escolha.
 */
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const DESTINO = process.argv[2] || 'app/frontend/img/manual-admin';

(async () => {
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 900 },
  });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 900 });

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

  await p.evaluate(() => {
    const sel = Array.from(document.querySelectorAll('select'))
      .find((s) => Array.from(s.options).some((o) => /Elaine/.test(o.textContent)));
    if (!sel) return;
    const op = Array.from(sel.options).find((o) => /Elaine/.test(o.textContent));
    sel.value = op.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 3000));

  const info = await p.evaluate(() => ({
    linhas: document.querySelectorAll('.grade-linha').length,
    editando: Array.from(document.querySelectorAll('button'))
      .some((x) => /salvar horários/i.test(x.textContent)),
  }));

  await p.screenshot({ path: DESTINO + '/04-escalas.png' });
  console.log('04-escalas.png | ' + info.linhas + ' linhas | editando=' + info.editando);

  // o modal de exceção por data, que continua existindo
  await p.evaluate(() => {
    const bt = Array.from(document.querySelectorAll('button'))
      .find((x) => /exceção por data/i.test(x.textContent));
    if (bt) bt.click();
  });
  await new Promise((r) => setTimeout(r, 1000));

  const caixa = await p.$('#modal-fundo .modal');
  if (caixa) await caixa.screenshot({ path: DESTINO + '/04b-modal-escala.png' });
  console.log('04b-modal-escala.png | modal de excecao por data');

  await b.close();
})();
