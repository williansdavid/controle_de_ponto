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

// Mes em que o seed gravou as batidas. As figuras do manual precisam ser do
// MESMO mes e da MESMA pessoa; mes vazio gera figura que nao ensina nada.
const MES_DADOS = process.env.MES_DADOS || '2026-11';

const TELAS = [
  ['02-painel', 'dashboard'],
  ['03-colaboradores', 'colaboradores'],
  ['04-escalas', 'escala'],
  ['05-triagem', 'triagem'],
  ['06-fechamento', 'fechamento'],
  ['07-relatorios', 'relatorios'],
  ['08-auditoria', 'auditoria'],
  // v12 (02/12/2026): tela Batidas, criada para ver e corrigir horario que o
  // sistema considera normal. Entrou no manual como secao 20.
  ['09-batidas', 'batidas'],
];

async function loginNaPagina(page) {
  return page.evaluate(async () => {
    const r = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'administrador', senha: 'ponto123' }),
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
    // 3b) MES COM DADOS GRAVADOS.
    //
    // DEFEITO DA CAPTURA ANTERIOR (02/12/2026): a tela Batidas saiu VAZIA
    // ("Nenhuma batida no periodo"). O seed grava em novembro e a tela abre
    // em dezembro, entao a figura do manual ilustrava um estado vazio que o
    // cliente nao vai encontrar. Antes de recarregar, alinhamos o mes com o
    // que existe no banco — sempre no MESMO mes das outras figuras.
    await page.evaluate((mes) => {
      try { sessionStorage.setItem('ponto.mes.operacao', mes); } catch (e) { /* ignora */ }
    }, MES_DADOS);

    // 4) remonta com sessao
    await page.reload({ waitUntil: 'networkidle2' });
    // ESPERAR A CARGA ACABAR, nao so' 2,2s fixos.
    //
    // DEFEITO DA CAPTURA (02/12/2026): o Painel saiu com "Carregando o painel"
    // e um spinner. Tempo fixo nao serve: o painel faz tres requisicoes e num
    // banco semeado pode passar dos 2,2s. Esperamos o spinner sumir (ate' 15s)
    // e, se nao sumir, avisamos em vez de entregar figura errada.
    try {
      await page.waitForFunction(
        () => !document.querySelector('.carregando, [class*="carregando"], .spinner, [class*="spinner"]'),
        { timeout: 15000 }
      );
    } catch (e) {
      console.log(arq + ' | AVISO: ainda carregando apos 15s');
    }
    await new Promise((r) => setTimeout(r, 600));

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
