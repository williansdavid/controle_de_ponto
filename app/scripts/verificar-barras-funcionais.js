#!/usr/bin/env node
/* ==========================================================================
   verificar-barras-funcionais.js
   --------------------------------------------------------------------------
   Estilo novo que quebra a funcao do controle e pior que estilo velho.
   Este script NAO olha pixel: ele USA a barra.

   Para cada tela: digita na busca, troca o filtro, confere que a lista
   mudou de fato. Se o CSS de altura/padding empurrou o texto para fora do
   campo ou cobriu o clique, o teste reprova.

   Uso: PONTO_URL=http://127.0.0.1:3997 node scripts/verificar-barras-funcionais.js
   ========================================================================== */
'use strict';

const puppeteer = require('puppeteer-core');
const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

let ok = 0;
let falhas = 0;
function checar(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' — ' + detalhe : '')); }
}

(async () => {
  const navegador = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox'],
    defaultViewport: { width: 1440, height: 900 },
  });
  const pagina = await navegador.newPage();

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

  /* ---------------------------------------------------- COLABORADORES
   * A busca filtra por nome. Digitar "Bruno" tem de sobrar so o Bruno.
   */
  await pagina.goto(BASE + '/#/colaboradores', { waitUntil: 'domcontentloaded' });
  await pagina.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2000));

  const antesBusca = await pagina.evaluate(
    () => document.querySelectorAll('tbody tr').length
  );
  checar('colaboradores: lista carregou', antesBusca >= 5, 'linhas=' + antesBusca);

  await pagina.click('.colab-busca input');
  await pagina.type('.colab-busca input', 'Bruno');
  await new Promise((r) => setTimeout(r, 700));

  const depoisBusca = await pagina.evaluate(() => ({
    linhas: document.querySelectorAll('tbody tr').length,
    texto: (document.querySelector('tbody') || {}).innerText || '',
  }));
  checar('colaboradores: buscar "Bruno" filtra a tabela',
    depoisBusca.linhas === 1 && /Bruno/i.test(depoisBusca.texto),
    'linhas=' + depoisBusca.linhas);

  /* O texto digitado tem de estar VISIVEL dentro do campo: se o padding
   * novo empurrou o texto para baixo do recorte, o usuario digita as cegas.
   */
  const visivel = await pagina.evaluate(() => {
    const i = document.querySelector('.colab-busca input');
    const cs = getComputedStyle(i);
    return {
      valor: i.value,
      alturaLinha: parseFloat(cs.lineHeight) || 0,
      fonte: parseFloat(cs.fontSize) || 0,
      altura: i.getBoundingClientRect().height,
      paddingTop: parseFloat(cs.paddingTop),
      paddingBottom: parseFloat(cs.paddingBottom),
    };
  });
  checar('colaboradores: texto digitado ficou no campo',
    visivel.valor === 'Bruno', 'valor=' + visivel.valor);
  checar('colaboradores: campo alto o bastante para o texto',
    visivel.altura >= (visivel.fonte + visivel.paddingTop + visivel.paddingBottom),
    JSON.stringify(visivel));

  /* Limpa e testa o select de situacao. */
  await pagina.evaluate(() => {
    const i = document.querySelector('.colab-busca input');
    i.value = '';
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 500));

  const antesFiltro = await pagina.evaluate(
    () => document.querySelectorAll('tbody tr').length
  );
  await pagina.select('.colab-filtro select', 'ativos');
  await new Promise((r) => setTimeout(r, 700));
  const depoisFiltro = await pagina.evaluate(
    () => document.querySelectorAll('tbody tr').length
  );
  checar('colaboradores: filtro "Somente ativos" responde',
    depoisFiltro > 0 && depoisFiltro <= antesFiltro,
    antesFiltro + ' -> ' + depoisFiltro);

  /* O botao Exportar tem de estar clicavel (nao coberto por nada). */
  const exportarClicavel = await pagina.evaluate(() => {
    const b = [...document.querySelectorAll('.colab-toolbar .botao')]
      .find((x) => /Exportar/i.test(x.textContent));
    if (!b) return { achou: false };
    const r = b.getBoundingClientRect();
    const alvo = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return {
      achou: true,
      altura: Math.round(r.height),
      recebeClique: b === alvo || b.contains(alvo),
    };
  });
  checar('colaboradores: botao Exportar alcancavel',
    exportarClicavel.achou && exportarClicavel.recebeClique,
    JSON.stringify(exportarClicavel));
  checar('colaboradores: Exportar na mesma altura dos campos',
    exportarClicavel.altura === 42, 'altura=' + exportarClicavel.altura);

  /* ------------------------------------------------------- TRIAGEM
   * O filtro de mes navega com setas. Clicar em "mes anterior" tem de
   * mudar o rotulo do mes.
   */
  await pagina.goto(BASE + '/#/triagem', { waitUntil: 'domcontentloaded' });
  await pagina.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2000));

  const mesAntes = await pagina.evaluate(() => {
    const el = document.querySelector('.triagem-filtros');
    return el ? el.innerText.replace(/\s+/g, ' ').trim() : null;
  });
  checar('triagem: barra de filtros presente', !!mesAntes);

  const temSeta = await pagina.evaluate(
    () => document.querySelectorAll('.triagem-filtros button, .triagem-filtros .fechamento-seta').length
  );
  checar('triagem: controles de navegacao presentes', temSeta > 0, 'botoes=' + temSeta);

  /* Select de colaborador na triagem tem de listar opcoes.
   *
   * ARMADILHA: a lista e montada a partir dos DADOS DO MES selecionado. Em
   * 01/12/2026 o mes corrente tem uma unica pendencia informativa ("dia sem
   * presenca"), e essa pendencia e por DIA — nao tem colaborador — entao o
   * select so mostra "Todos os colaboradores". O filtro esta correto; o mes
   * e que esta vazio. A primeira versao deste teste reprovou por isso.
   *
   * O teste passa a apontar a tela para um mes COM dados (2026-11) e so
   * entao cobra as opcoes. A chave fica em sessionStorage, nao na URL.
   */
  await pagina.evaluate(() => sessionStorage.setItem('ponto.mes.operacao', '2026-11'));
  await pagina.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2600));

  const opcoesColab = await pagina.evaluate(() => {
    const s = document.querySelector('.triagem-filtros select');
    return s ? s.options.length : 0;
  });
  checar('triagem: filtro de colaborador lista quem tem dado no mes',
    opcoesColab >= 2, 'opcoes=' + opcoesColab);

  /* --------------------------------------------------- TODAS AS BARRAS
   * Varre as 6 telas e confere tres invariantes de layout em cada:
   *   1. os controles tem a mesma altura entre si
   *   2. nenhum controle estoura a barra na horizontal
   *   3. nenhum texto do campo esta cortado (scrollHeight > clientHeight)
   */
  const TELAS = [
    ['colaboradores', '.colab-toolbar'],
    ['triagem', '.triagem-filtros'],
    ['fechamento', '.fechamento-filtros'],
    ['relatorios', '.relatorios-filtros'],
    ['auditoria', '.auditoria-filtros'],
    ['ciencia', '.ciencia-filtros'],
  ];

  for (const [rota, sel] of TELAS) {
    await pagina.goto(BASE + '/#/' + rota, { waitUntil: 'domcontentloaded' });
    await pagina.reload({ waitUntil: 'networkidle2' });
    await new Promise((r) => setTimeout(r, 1600));

    const r = await pagina.evaluate((s) => {
      const barra = document.querySelector(s);
      if (!barra) return { achou: false };
      const controles = [...barra.querySelectorAll('select, input:not([type=hidden]), button')]
        .filter((e) => e.offsetParent !== null);
      const alturas = [...new Set(controles.map((e) => Math.round(e.getBoundingClientRect().height)))];
      const br = barra.getBoundingClientRect();
      const estoura = controles.some((e) => {
        const er = e.getBoundingClientRect();
        return er.right > br.right + 1 || er.left < br.left - 1;
      });
      const cortado = controles.some((e) => e.scrollHeight > e.clientHeight + 1);
      return { achou: true, alturas, estoura, cortado, qtd: controles.length };
    }, sel);

    checar(rota + ': barra existe', r.achou === true);
    if (!r.achou) continue;
    checar(rota + ': controles alinhados na mesma altura',
      r.alturas.length === 1, 'alturas=' + JSON.stringify(r.alturas));
    checar(rota + ': nada estoura a barra', r.estoura === false);
    checar(rota + ': nenhum texto cortado', r.cortado === false);
  }

  await navegador.close();

  console.log('\n%d OK, %d falha(s)', ok, falhas);
  process.exit(falhas ? 1 : 0);
})();
