// Recaptura as figuras que dependem de modal: o CSS do modal mudou.
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:4551';
const DESTINO = '/home/ethos/.assistant/workspace/work/ponto/app/frontend/img/manual-admin';

(async () => {
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1600, height: 1000 },
  });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 1000 });

  await p.goto(BASE + '/#/login', { waitUntil: 'domcontentloaded' });
  await p.evaluate(async () => {
    const r = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'administrador', senha: 'ponto123' }),
    });
    const j = await r.json();
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: j.token, expiraEm: j.expiraEm, colaborador: j.colaborador,
    }));
    sessionStorage.setItem('ponto.mes.operacao', '2026-11');
  });

  // --- modal de escala (04b) -------------------------------------------
  await p.goto(BASE + '/#/escala', { waitUntil: 'domcontentloaded' });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2600));
  // O botao "Excecao por data" so' existe depois de escolher um colaborador.
  const sel = await p.evaluate(() => {
    const s = document.querySelector('#escala-colaborador, select');
    if (!s) return 'sem select';
    const opt = Array.from(s.options).find((o) => o.value);
    if (opt) { s.value = opt.value; s.dispatchEvent(new Event('change', { bubbles: true })); }
    return opt ? opt.textContent.trim() : 'sem opcao';
  });
  console.log('  colaborador escolhido: ' + sel);
  await new Promise((r) => setTimeout(r, 2000));
  await p.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button'))
      .find((x) => /Exceção por data|Criar escala/i.test(x.textContent));
    if (b) b.click();
  });
  await new Promise((r) => setTimeout(r, 2000));
  const e1 = await p.evaluate(() => {
    const f = document.getElementById('modal-fundo');
    const m = document.querySelector('.modal');
    return f && !f.hidden
      ? 'aberto, ' + Math.round(m.getBoundingClientRect().width) + 'px, tamanho=' + f.getAttribute('data-tamanho')
      : 'NAO ABRIU';
  });
  console.log('04b-modal-escala | ' + e1);
  await p.screenshot({ path: DESTINO + '/04b-modal-escala.png' });

  // --- modal de cadastro de colaborador (10) ---------------------------
  await p.evaluate(() => {
    const f = document.getElementById('modal-fundo');
    if (f) f.hidden = true;
  });
  await p.goto(BASE + '/#/colaboradores', { waitUntil: 'domcontentloaded' });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2600));
  await p.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button'))
      .find((x) => /Novo colaborador/i.test(x.textContent));
    if (b) b.click();
  });
  await new Promise((r) => setTimeout(r, 1800));
  const e2 = await p.evaluate(() => {
    const f = document.getElementById('modal-fundo');
    const m = document.querySelector('.modal');
    const c = document.getElementById('modal-corpo');
    if (!f || f.hidden) return 'NAO ABRIU';
    const barraModal = m.scrollHeight > m.clientHeight + 1;
    const barraCorpo = c.scrollHeight > c.clientHeight + 1;
    return Math.round(m.getBoundingClientRect().width) + 'px, barras: ' +
      (barraModal ? 'modal ' : '') + (barraCorpo ? 'corpo ' : '') || 'nenhuma';
  });
  console.log('10-modal-colaborador | ' + e2);
  await p.screenshot({ path: DESTINO + '/10-modal-colaborador.png' });

  await b.close();
})().catch((e) => { console.log('ERRO: ' + e.message); process.exit(1); });
