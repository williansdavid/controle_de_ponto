#!/usr/bin/env node
/* ==========================================================================
   medir-barras.js — retrato das barras de ferramenta antes/depois
   --------------------------------------------------------------------------
   Existe porque "ficou bom" e "nao entrou na mudanca" sao juizos que nao se
   medem, e eu ja errei uma vez nesta tarefa por confiar em descricao de
   imagem. Este script abre cada tela administrativa, acha a barra de filtro
   e imprime o que o navegador REALMENTE aplica: fundo, borda, padding,
   sombra e altura dos controles.

   Uso:  PONTO_URL=http://127.0.0.1:3997 node scripts/medir-barras.js
   ========================================================================== */
'use strict';

const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

/* Cada linha: rotulo da tela, rota, seletor da barra, seletor de um controle
 * dentro dela (para conferir altura e fundo do campo). */
const TELAS = [
  ['colaboradores', 'colaboradores', '.colab-toolbar', '.colab-busca input'],
  ['escalas',       'escala',        '.colab-toolbar', '.colab-busca input'],
  /* O seletor de controle e o do CAMPO de verdade — select ou input de
   * texto/data, nunca checkbox nem hidden. A primeira versao usava
   * 'select, input' e casava antes com um input escondido, reportando 36px
   * onde o campo real tinha 42px: medicao certa do elemento errado. */
  ['triagem',       'triagem',       '.triagem-filtros', '.triagem-filtros select, .triagem-filtros input[type=date], .triagem-filtros input[type=text]'],
  ['fechamento',    'fechamento',    '.fechamento-filtros', '.fechamento-filtros select, .fechamento-filtros input[type=month], .fechamento-filtros input[type=date]'],
  ['relatorios',    'relatorios',    '.relatorios-filtros', '.relatorios-filtros select, .relatorios-filtros input[type=date], .relatorios-filtros input[type=text]'],
  ['auditoria',     'auditoria',     '.auditoria-filtros', '.auditoria-filtros select, .auditoria-filtros input[type=date], .auditoria-filtros input[type=text]'],
  ['ciencia',       'ciencia',       '.ciencia-filtros', '.ciencia-filtros select, .ciencia-filtros input[type=date], .ciencia-filtros input[type=text]'],
];

async function login(pagina) {
  await pagina.goto(BASE + '/#/login', { waitUntil: 'domcontentloaded' });
  await pagina.evaluate(async (base) => {
    const r = await fetch(base + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json();
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: j.token, expiraEm: j.expiraEm, colaborador: j.colaborador,
    }));
  }, BASE);
}

(async () => {
  const navegador = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox'],
    defaultViewport: { width: 1440, height: 900 },
  });
  const pagina = await navegador.newPage();
  await login(pagina);

  const linhas = [];

  for (const [rotulo, rota, seletorBarra, seletorControle] of TELAS) {
    await pagina.goto(BASE + '/#/' + rota, { waitUntil: 'domcontentloaded' });
    await pagina.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 1600));

    const dados = await pagina.evaluate((selBarra, selControle) => {
      const barra = document.querySelector(selBarra);
      if (!barra) return { achou: false };
      const cs = getComputedStyle(barra);
      const controle = document.querySelector(selControle);
      const cc = controle ? getComputedStyle(controle) : null;
      const r = barra.getBoundingClientRect();
      return {
        achou: true,
        fundo: cs.backgroundColor,
        borda: cs.borderTopWidth === '0px' ? 'nenhuma' : cs.borderTopColor,
        raio: cs.borderTopLeftRadius,
        padding: cs.padding,
        sombra: cs.boxShadow === 'none' ? 'nenhuma' : 'sim',
        altura: Math.round(r.height),
        controleFundo: cc ? cc.backgroundColor : null,
        controleAltura: controle ? Math.round(controle.getBoundingClientRect().height) : null,
      };
    }, seletorBarra, seletorControle);

    linhas.push({ rotulo, ...dados });
  }

  await navegador.close();

  /* Impressao em colunas de largura fixa: legivel no terminal e no log. */
  const cab = ['TELA', 'FUNDO', 'BORDA', 'PAD', 'SOMBRA', 'ALT', 'CTRL'];
  const larg = [15, 22, 20, 14, 8, 6, 6];
  console.log(cab.map((c, i) => c.padEnd(larg[i])).join(''));
  console.log('-'.repeat(larg.reduce((a, b) => a + b, 0)));

  for (const l of linhas) {
    if (!l.achou) { console.log(l.rotulo.padEnd(15) + 'BARRA NAO ENCONTRADA'); continue; }
    const celulas = [
      l.rotulo,
      l.fundo,
      l.borda,
      l.padding,
      l.sombra,
      String(l.altura) + 'px',
      l.controleAltura ? l.controleAltura + 'px' : '-',
    ];
    console.log(celulas.map((c, i) => String(c).padEnd(larg[i])).join(''));
  }

  /* Veredito automatico: conta quantas ficaram fora do padrao de superficie. */
  const comSuperficie = linhas.filter((l) => l.achou && l.fundo !== 'rgba(0, 0, 0, 0)');
  console.log('\nbarras com superficie propria: %d de %d', comSuperficie.length, linhas.length);
})();
