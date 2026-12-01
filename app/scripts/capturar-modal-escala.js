/**
 * Captura o formulario "Nova escala" (04b-modal-escala.png) para o manual
 * do administrador, e mede o que precisa ser medido para a imagem ser util:
 *
 *   - o modal tem que caber na tela SEM rolar (senao o print corta o bloco 3)
 *   - o botao de acao tem que aparecer, porque ele fica fora do corpo
 *
 * Foi assim que o corte do bloco "3 Qual e a jornada" apareceu em 01/12/2026:
 * o corpo tinha max-height 62vh (520px) e o formulario tem 760px. Medir aqui
 * evita que o print volte a sair cortado.
 *
 * Uso:  PONTO_URL=http://127.0.0.1:3997 node app/scripts/capturar-modal-escala.js
 */
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const DESTINO = process.argv[2] || 'app/frontend/img/manual-admin';
const ARQUIVO = DESTINO + '/04b-modal-escala.png';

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
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json();
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: j.token, expiraEm: j.expiraEm, colaborador: j.colaborador,
    }));
  });
  await p.goto(BASE + '/#/escala', { waitUntil: 'domcontentloaded' });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2500));

  // escolhe quem tem escala cadastrada, para a tela nao sair vazia
  const quem = await p.evaluate(() => {
    const sel = Array.from(document.querySelectorAll('select'))
      .find((s) => Array.from(s.options).some((o) => /Elaine/i.test(o.textContent)));
    if (!sel) return null;
    const op = Array.from(sel.options).find((o) => /Elaine/i.test(o.textContent));
    sel.value = op.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return op.textContent.trim();
  });
  await p.waitForFunction(
    () => !/Carregando escalas/i.test(document.body.innerText),
    { timeout: 25000 }
  ).catch(() => console.log('aviso: o spinner nao sumiu'));

  const medidas = await p.evaluate(async () => {
    const btn = Array.from(document.querySelectorAll('button'))
      .find((x) => /^nova escala$/i.test(x.textContent.trim()));
    if (!btn) return { erro: 'sem botao Nova escala' };
    btn.click();
    await new Promise((r) => setTimeout(r, 900));
    const caixa = document.getElementById('modal-fundo').querySelector('.modal');
    const corpo = caixa.querySelector('.modal-corpo');
    const acoes = caixa.querySelector('.modal-acoes');
    const ultimo = Array.from(corpo.querySelectorAll('input')).pop();
    const r = (el) => {
      const x = el.getBoundingClientRect();
      return { topo: Math.round(x.top), base: Math.round(x.bottom) };
    };
    return {
      titulo: document.getElementById('modal-titulo').textContent.trim(),
      larguraModal: Math.round(caixa.getBoundingClientRect().width),
      secoes: Array.from(caixa.querySelectorAll('.form-secao-titulo'))
        .map((s) => s.textContent.trim().replace(/^(\d)(.*)$/, '$1 $2')),
      alturaCorpo: Math.round(corpo.getBoundingClientRect().height),
      alturaConteudo: corpo.scrollHeight,
      rolando: corpo.scrollHeight > corpo.clientHeight + 1,
      ultimoCampo: r(ultimo),
      acoes: r(acoes),
      alturaTela: window.innerHeight,
      botoes: Array.from(acoes.querySelectorAll('button')).map((x) => x.textContent.trim()),
    };
  });
  console.log('colaborador: ' + quem);
  console.log(JSON.stringify(medidas, null, 1));

  await p.screenshot({ path: ARQUIVO });
  console.log('capturada ' + ARQUIVO);
  await b.close();

  const ok = medidas.titulo === 'Nova escala'
    && medidas.secoes.length === 3
    && medidas.rolando === false
    && medidas.acoes.base < medidas.alturaTela;
  console.log(ok ? 'OK  modal inteiro, botoes na tela' : 'FALHA  o print saiu cortado');
  process.exit(ok ? 0 : 1);
})();
