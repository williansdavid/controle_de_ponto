/**
 * Captura as telas do administrador para o manual, com login real.
 *
 * POR QUE PUPPETEER E NAO O CLI: cada `open` do agent-browser recria a aba e
 * perde o sessionStorage, entao toda captura caia na tela de login. Aqui um
 * unico contexto de navegador faz login pelo formulario de verdade e navega
 * por hash, que o app trata como troca de tela — a sessao sobrevive.
 */
'use strict';

const puppeteer = require('puppeteer-core');
const fs = require('node:fs');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const DESTINO = process.argv[2] || 'app/frontend/img/manual-admin';

const TELAS = [
  ['02-painel', '#/dashboard'],
  ['03-colaboradores', '#/colaboradores'],
  ['04-escalas', '#/escala'],
  ['05-triagem', '#/triagem'],
  ['06-fechamento', '#/fechamento'],
  ['07-relatorios', '#/relatorios'],
  ['08-auditoria', '#/auditoria'],
];

(async () => {
  fs.mkdirSync(DESTINO, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--window-size=1400,800'],
    defaultViewport: { width: 1400, height: 800 },
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 800 });

  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle2' });

  // Login pela propria API, dentro da pagina, e grava a sessao no
  // sessionStorage — que e exatamente o que a tela de login faz ao entrar.
  // Digitar no formulario ficou fragil (o app monta os campos por JS e o
  // Enter nao dispara o submit nesse ponto do ciclo).
  const login = await page.evaluate(async () => {
    const r = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json();
    if (!j.token) return 'FALHOU: ' + JSON.stringify(j).slice(0, 120);
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: j.token,
      expiraEm: j.expiraEm,
      colaborador: j.colaborador,
    }));
    return 'ok: ' + (j.colaborador && j.colaborador.nome);
  });
  console.log('login -> ' + login);

  await page.goto(BASE + '/#/dashboard', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2500));

  const rota = await page.evaluate(() => location.hash);
  console.log('rota apos login: ' + rota);

  // captura a tela de login ANTES de tudo? ela ja passou; refaz num contexto
  // separado nao vale o custo — o manual do colaborador ja tem essa imagem.

  // Login refeito antes de CADA tela.
  //
  // A tela de login LIMPA o sessionStorage ao montar, entao guardar o token e
  // reinjetar nao funciona: quando o app abre #/login ele descarta a sessao
  // anterior. Autenticar de novo pela API, ja na rota de destino, e o unico
  // caminho estavel — foi o que funcionou na primeira captura.
  async function entrar() {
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

  for (const [arq, hash] of TELAS) {
    await page.goto(BASE + '/' + hash, { waitUntil: 'domcontentloaded' });
    // a rota de destino ja esta carregada; grava a sessao e recarrega
    const estado = await entrar();
    if (estado !== 'ok') { console.log(arq + ' | LOGIN FALHOU'); continue; }
    await page.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 2500));

    const titulo = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      return h1 ? h1.textContent.trim() : '(sem h1)';
    });

    if (titulo === 'Identificacao') {
      console.log(arq + ' | PERDEU SESSAO');
      continue;
    }
    await page.screenshot({ path: DESTINO + '/' + arq + '.png' });
    console.log(arq + ' | ' + titulo);
  }

  // tela de login do admin: sessao limpa, captura, e a ultima
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(BASE + '/#/login', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: DESTINO + '/01-login.png' });
  console.log('01-login | tela de identificacao');

  await browser.close();
  console.log('\nPronto. Arquivos em ' + DESTINO);
})();
