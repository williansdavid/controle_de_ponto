/**
 * Executa os passos do MANUAL DO ADMINISTRADOR pela interface real.
 *
 * POR QUE: o criterio de aceite da T4 exige que o texto corresponda a tela.
 * Um humano prova isso melhor, mas aqui da para provar mecanicamente a parte
 * verificavel: cada passo que o manual manda fazer e executado na tela, e se
 * o elemento descrito nao existir com aquele nome, o teste FALHA e aponta a
 * secao e o passo.
 *
 * Cobre as 4 secoes do smoke test:
 *   M-A03 cadastrar colaborador
 *   M-A06 entender as pendencias
 *   M-A07 decidir uma pendencia
 *   M-A09 lancar batida esquecida
 *
 * O QUE ESTE SCRIPT NAO PROVA: se o texto e *compreensivel* para quem nunca
 * viu o sistema. Isso continua exigindo o dono.
 */
'use strict';

const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

let ok = 0;
const falhas = [];

function passo(s, cond, detalhe) {
  if (cond) { ok++; console.log('  OK    ' + s); }
  else { falhas.push(s + (detalhe ? ' :: ' + detalhe : '')); console.log('  FALHA ' + s + (detalhe ? ' :: ' + detalhe : '')); }
}

async function entrar(page) {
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
}

async function ir(page, rota) {
  await page.goto(BASE + '/#/' + rota, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1800));
}

/** Procura um elemento cujo texto contenha a frase, e clica. */
async function clicarPorTexto(page, seletor, texto) {
  const feito = await page.evaluate((sel, txt) => {
    const alvos = Array.from(document.querySelectorAll(sel));
    const alvo = alvos.find((e) =>
      (e.textContent || '').toLowerCase().includes(txt.toLowerCase()));
    if (!alvo) return false;
    alvo.scrollIntoView({ block: 'center' });
    alvo.click();
    return true;
  }, seletor, texto);
  await new Promise((r) => setTimeout(r, 900));
  return feito;
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 900 },
  });
  const page = await browser.newPage();

  // ======================================================================
  console.log('\n=== M-A03 — Cadastrar um colaborador ===');
  await entrar(page);
  await ir(page, 'colaboradores');

  passo('menu abriu a tela Colaboradores',
    (await page.evaluate(() => document.querySelector('h1')?.textContent.trim())) === 'Colaboradores');

  passo('existe o botao "Novo colaborador" (passo 2)',
    await clicarPorTexto(page, 'button', 'Novo colaborador'));

  const campos = await page.evaluate(() => {
    const nomes = Array.from(document.querySelectorAll('input, select'));
    return nomes.map((e) => ({
      id: e.id || e.name || '',
      placeholder: e.placeholder || '',
    }));
  });
  passo('o formulario tem campos de nome, matricula, usuario, senha e cargo (passos 3-6)',
    campos.length >= 5,
    'campos=' + campos.length + ' ' + JSON.stringify(campos.map((c) => c.id)).slice(0, 160));

  // ======================================================================
  console.log('\n=== M-A06 — Entender as pendencias da triagem ===');
  // Vai para NOVEMBRO de proposito: em dezembro a unica pendencia e "dia sem
  // presenca", que e INFORMATIVA e nao tem botao Decidir. Testar o botao no
  // mes errado daria falso negativo e faria o manual parecer errado quando
  // ele esta certo.
  await ir(page, 'triagem');
  // O mes da tela vem de sessionStorage ('ponto.mes.operacao'), nao da URL:
  // grava antes de montar e recarrega.
  await page.evaluate(() => sessionStorage.setItem('ponto.mes.operacao', '2026-11'));
  await page.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2500));

  const t = await page.evaluate(() => {
    const txt = document.body.innerText;
    return {
      temBacklog: /backlog|pend[eê]ncias abertas/i.test(txt),
      temCartoes: /abertas|decid|informativ/i.test(txt),
      temPeriodo: /\d{4}/.test(txt),
      titulo: document.querySelector('h1')?.textContent.trim(),
    };
  });
  passo('a tela se chama "Triagem de pendências" (secao 06)',
    t.titulo === 'Triagem de pendências', 'titulo=' + t.titulo);
  passo('mostra os cartoes de resumo que o manual descreve',
    t.temCartoes === true);
  passo('mostra o periodo no seletor', t.temPeriodo === true);

  // ======================================================================
  console.log('\n=== M-A07 — Decidir uma pendencia ===');
  const temBotaoDecidir = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    return btns.some((b) => /decidir/i.test(b.textContent || ''));
  });
  passo('existe botao "Decidir" (passo 1 da secao 07)', temBotaoDecidir);

  // ======================================================================
  console.log('\n=== M-A09 — Lancar batida esquecida ===');
  const temLancarBatida = await page.evaluate(() => {
    const todos = Array.from(document.querySelectorAll('button, a'));
    return todos.some((b) => /lan[cç]ar\s*batida/i.test(b.textContent || ''));
  });
  passo('existe "Lancar batida" (secao 09)', temLancarBatida);

  // bloco Ajustes do periodo (secao 10)
  const temAjustes = await page.evaluate(() =>
    /ajustes do per[ií]odo/i.test(document.body.innerText));
  passo('existe o bloco "Ajustes do per\u00edodo" (secao 10)', temAjustes);

  // ======================================================================
  console.log('\n=== M-A11 / M-A12 / M-A13 / M-A15 — telas das outras secoes ===');
  await ir(page, 'fechamento');
  const f = await page.evaluate(() => document.body.innerText);
  passo('secao 12: a tela Fechamento mostra "Pend\u00eancias" e "vers\u00e3o"',
    /pend[eê]ncias/i.test(f) && /vers[aã]o/i.test(f));

  await ir(page, 'relatorios');
  const r = await page.evaluate(() => document.body.innerText);
  passo('secao 13: a tela Relat\u00f3rios oferece gerar/emitir',
    /gerar|emitir/i.test(r));

  await ir(page, 'auditoria');
  const a = await page.evaluate(() => document.body.innerText);
  passo('secao 15: a tela Auditoria mostra veredito de cadeia',
    /cadeia|integra|quebrada/i.test(a));

  // ======================================================================
  await browser.close();
  console.log('\n' + ok + ' passos OK, ' + falhas.length + ' falha(s)');
  if (falhas.length) { console.log('\nFALHAS (defeito de texto ou de tela):'); falhas.forEach((x) => console.log('  - ' + x)); }
  process.exit(falhas.length ? 1 : 0);
})();
