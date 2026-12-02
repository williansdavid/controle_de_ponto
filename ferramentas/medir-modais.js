// Mede os modais: barras de rolagem duplicadas e largura desperdicada.
'use strict';
const path = require('node:path');
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:4551';

// modais para abrir: [nome, rota, como abrir]
const MODAIS = [
  ['Nova escala', 'escala'],
  ['Corrigir horario', 'triagem'],
  ['Lancar batida', 'triagem'],
  ['Decidir pendencia', 'triagem'],
  ['Novo colaborador', 'colaboradores'],
];

(async () => {
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1600, height: 900 },
  });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 900 });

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

  for (const [nome, rota] of MODAIS) {
    await p.goto(BASE + '/#/' + rota, { waitUntil: 'domcontentloaded' });
    await p.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 2500));

    // tenta abrir um modal clicando no primeiro botao que abre modal
    const abriu = await p.evaluate(() => {
      const botoes = Array.from(document.querySelectorAll('button, a'));
      const alvo = botoes.find((x) => /Criar escala|Novo colaborador|Corrigir hor|Lançar batida|Decidir/i.test(x.textContent));
      if (!alvo) return null;
      alvo.click();
      return alvo.textContent.trim().slice(0, 30);
    });

    await new Promise((r) => setTimeout(r, 2000));

    const m = await p.evaluate(() => {
      const fundo = document.getElementById('modal-fundo');
      const modal = document.querySelector('.modal');
      const corpo = document.getElementById('modal-corpo');
      if (!fundo || fundo.hidden) return { aberto: false };

      const rb = document.documentElement;
      const barraPagina = window.innerHeight < rb.scrollHeight;
      const csCorpo = getComputedStyle(corpo);
      const barraCorpo = corpo.scrollHeight > corpo.clientHeight + 1 &&
                         (csCorpo.overflowY === 'auto' || csCorpo.overflowY === 'scroll');
      const csModal = getComputedStyle(modal);
      const barraModal = modal.scrollHeight > modal.clientHeight + 1 &&
                         (csModal.overflowY === 'auto' || csModal.overflowY === 'scroll');

      return {
        aberto: true,
        larguraModal: Math.round(modal.getBoundingClientRect().width),
        larguraJanela: window.innerWidth,
        alturaModal: Math.round(modal.getBoundingClientRect().height),
        alturaJanela: window.innerHeight,
        barraPagina,
        barraCorpo,
        barraModal,
        overflowCorpo: csCorpo.overflowY,
        maxAlturaCorpo: csCorpo.maxHeight,
        scrollCorpo: corpo.scrollHeight,
        clientCorpo: corpo.clientHeight,
      };
    });

    console.log('\n=== ' + nome + ' (' + rota + ') ===');
    if (!m.aberto) { console.log('  modal NAO abriu (botao: ' + abriu + ')'); continue; }
    const barras = [m.barraPagina && 'pagina', m.barraCorpo && 'modal-corpo', m.barraModal && 'modal']
      .filter(Boolean);
    console.log('  modal: ' + m.larguraModal + 'px de ' + m.larguraJanela + 'px (' +
      Math.round(100 * m.larguraModal / m.larguraJanela) + '% da tela)');
    console.log('  altura: ' + m.alturaModal + 'px de ' + m.alturaJanela + 'px');
    console.log('  BARRAS DE ROLAGEM: ' + (barras.length ? barras.join(' + ') : 'nenhuma') +
      (barras.length > 1 ? '  <<< DUPLA' : ''));
    console.log('  corpo: scroll ' + m.scrollCorpo + ' / cliente ' + m.clientCorpo +
      ' | overflow ' + m.overflowCorpo + ' | max-height ' + m.maxAlturaCorpo);
  }

  await b.close();
})().catch((e) => { console.log('ERRO: ' + e.message); process.exit(1); });
