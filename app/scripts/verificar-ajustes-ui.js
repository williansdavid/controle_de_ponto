/**
 * Confere os ajustes de interface pedidos pelo dono (01/12/2026):
 *   1. modal de cadastro menor, sem fechar por clique fora / ESC
 *   2. imagem do manual abre em tela grande
 *   3. botao "Nova escala" (era "Nova vigencia")
 *   4. modal de escala com blocos e modal largo
 */
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
let ok = 0, falhas = [];

function chk(nome, cond, det) {
  if (cond) { ok++; console.log('  OK    ' + nome); }
  else { falhas.push(nome + (det ? ' :: ' + det : '')); console.log('  FALHA ' + nome + (det ? ' :: ' + det : '')); }
}

(async () => {
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 900 },
  });
  const p = await b.newPage();

  async function entrar() {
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
  }
  async function ir(rota) {
    await p.goto(BASE + '/#/' + rota, { waitUntil: 'domcontentloaded' });
    await p.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 2000));
  }

  // ================================================== 1. modal de cadastro
  console.log('\n=== 1. Modal de cadastro de colaborador ===');
  await entrar();
  await ir('colaboradores');

  await p.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button'))
      .find((x) => /novo colaborador/i.test(x.textContent));
    b.click();
  });
  await new Promise((r) => setTimeout(r, 900));

  const m1 = await p.evaluate(() => {
    const fundo = document.getElementById('modal-fundo');
    const cx = fundo.querySelector('.modal');
    return {
      aberto: !fundo.hidden,
      largura: Math.round(cx.getBoundingClientRect().width),
      marca: fundo.dataset.tamanho,
      fechaNoFundo: fundo.dataset.fundoFecha,
    };
  });
  chk('o modal abriu', m1.aberto);
  chk('largura menor que 500px (era 500)', m1.largura < 500, 'largura=' + m1.largura);
  chk('marcado para NAO fechar no fundo', m1.fechaNoFundo === 'nao', m1.fechaNoFundo);

  // clicar fora: no fundo, mas longe da caixa
  await p.mouse.click(30, 30);
  await new Promise((r) => setTimeout(r, 500));
  chk('clique fora NAO fecha o modal',
    await p.evaluate(() => !document.getElementById('modal-fundo').hidden));

  // ESC tambem nao
  await p.keyboard.press('Escape');
  await new Promise((r) => setTimeout(r, 500));
  chk('ESC NAO fecha o modal',
    await p.evaluate(() => !document.getElementById('modal-fundo').hidden));

  // Cancelar fecha
  await p.evaluate(() => {
    const b = Array.from(document.querySelectorAll('#modal-acoes button'))
      .find((x) => /cancelar/i.test(x.textContent));
    b.click();
  });
  await new Promise((r) => setTimeout(r, 500));
  chk('botao Cancelar fecha',
    await p.evaluate(() => document.getElementById('modal-fundo').hidden));

  // ================================================== 3 e 4. escala
  console.log('\n=== 3 e 4. Modal de escala ===');
  await ir('escala');
  await new Promise((r) => setTimeout(r, 1500));

  // A tela exige escolher um colaborador antes de mostrar o botao de escala.
  await p.evaluate(() => {
    const sel = Array.from(document.querySelectorAll('select'))
      .find((s) => Array.from(s.options).some((o) => /Elaine Ferreira/.test(o.textContent)));
    if (!sel) return;
    const op = Array.from(sel.options).find((o) => /Elaine Ferreira/.test(o.textContent));
    sel.value = op.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 2500));

  // v2 (01/12/2026) — a tela de escala virou grade semanal: o botao que abre
  // o modal agora e "Exceção por data", e o modal se chama igual. O caso foi
  // reescrito para o que existe hoje; a lista de vigencias nao esta mais la.
  const temBotao = await p.evaluate(() => {
    const bs = Array.from(document.querySelectorAll('button'));
    return {
      excecao: bs.some((x) => /exceção por data/i.test(x.textContent.trim())),
      novaVigencia: bs.some((x) => /nova vig[êe]ncia/i.test(x.textContent)),
      grade: !!document.querySelector('.grade-semana'),
    };
  });
  chk('a grade semanal substituiu a lista de vigências', temBotao.grade);
  chk('o botao se chama "Exceção por data"', temBotao.excecao);
  chk('nao existe mais "Nova vigência"', !temBotao.novaVigencia);

  // abre o modal
  await p.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button'))
      .find((x) => /exceção por data/i.test(x.textContent.trim()));
    if (b) b.click();
  });
  await new Promise((r) => setTimeout(r, 900));

  const m2 = await p.evaluate(() => {
    const fundo = document.getElementById('modal-fundo');
    const cx = fundo.querySelector('.modal');
    return {
      aberto: !fundo.hidden,
      titulo: document.getElementById('modal-titulo').textContent,
      largura: Math.round(cx.getBoundingClientRect().width),
      secoes: document.querySelectorAll('.form-secao').length,
      titulos: Array.from(document.querySelectorAll('.form-secao-titulo'))
        .map((s) => s.textContent.trim()),
    };
  });
  chk('o modal da escala abriu', m2.aberto);
  chk('titulo do modal = "Exceção por data"',
    /exceção por data/i.test(m2.titulo), m2.titulo);
  chk('modal largo (> 500px)', m2.largura > 500, 'largura=' + m2.largura);
  chk('tem 3 blocos numerados', m2.secoes === 3, 'secoes=' + m2.secoes);
  console.log('        blocos: ' + JSON.stringify(m2.titulos));

  // ================================================== 2. lightbox do manual
  console.log('\n=== 2. Imagem do manual abre em tela grande ===');
  await p.goto(BASE + '/manual-admin.html', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 800));

  const antes = await p.evaluate(() => {
    const l = document.getElementById('lupa');
    return { existe: !!l, escondida: l ? l.hidden : null, imgs: document.querySelectorAll('figure.print img').length };
  });
  chk('existe o elemento de ampliar', antes.existe);
  chk('comeca escondido', antes.escondida === true);
  chk('tem imagens clicaveis', antes.imgs >= 9, 'imgs=' + antes.imgs);

  await p.evaluate(() => {
    const img = document.querySelector('figure.print img');
    img.scrollIntoView({ block: 'center' });
    img.click();
  });
  await new Promise((r) => setTimeout(r, 600));
  const aberta = await p.evaluate(() => {
    const l = document.getElementById('lupa');
    const img = l.querySelector('img');
    return {
      visivel: !l.hidden,
      src: img.getAttribute('src'),
      largura: img.getBoundingClientRect().width,
      altura: img.getBoundingClientRect().height,
    };
  });
  chk('clicar na imagem abre a lupa', aberta.visivel);
  chk('a imagem ampliada carregou', /\.png$/.test(aberta.src || ''), aberta.src);
  console.log('        tamanho na lupa: ' + Math.round(aberta.largura) + 'x' + Math.round(aberta.altura));

  await p.keyboard.press('Escape');
  await new Promise((r) => setTimeout(r, 400));
  chk('ESC fecha a lupa',
    await p.evaluate(() => document.getElementById('lupa').hidden));

  await b.close();
  console.log('\n' + ok + ' OK, ' + falhas.length + ' falha(s)');
  if (falhas.length) falhas.forEach((f) => console.log('  - ' + f));
})();
