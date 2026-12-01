#!/usr/bin/env node
/* ==========================================================================
   verificar-download-relatorio.js
   --------------------------------------------------------------------------
   REGRESSAO do defeito de 01/12/2026: clicar em "Baixar" derrubava o usuario
   para a tela de login.

   CAUSA: a rota GET /api/relatorio/:id/pdf passou a exigir sessao de admin
   quando as rotas de leitura foram fechadas. O cliente continuou chamando sem
   token -> 401 -> a tela tratava 401 como "sessao expirada" -> logout no meio
   do trabalho.

   Este teste reproduz o clique e cobra cinco coisas:
     1. a requisicao do PDF sai COM Authorization
     2. o servidor responde 200
     3. o corpo e PDF de verdade (nao HTML de erro)
     4. a sessao sobrevive ao download
     5. o usuario permanece na tela de relatorios

   Uso: PONTO_URL=http://127.0.0.1:3997 node scripts/verificar-download-relatorio.js
   ========================================================================== */
'use strict';

const puppeteer = require('puppeteer-core');
const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const MES = process.env.PONTO_MES || '2026-11';

let ok = 0;
let falhas = 0;
function checar(nome, cond, detalhe) {
  if (cond) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' — ' + detalhe : '')); }
}

/* Pede ao servidor uma emissao para existir o que baixar. Sem isso o teste
 * nao teria botao: a tela so mostra "Baixar" onde ha emissao gravada. */
async function garantirEmissao(token) {
  const cab = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const r = await fetch(BASE + '/api/relatorio?mes=' + MES, { headers: cab });
  const d = await r.json();
  const existentes = d.emissoes || d.dados || [];
  if (existentes.length > 0) return existentes[0].id;

  const rc = await fetch(BASE + '/api/colaboradores', { headers: cab });
  const dc = await rc.json();
  const lista = dc.colaboradores || dc.dados || [];
  if (lista.length === 0) return null;

  const rg = await fetch(BASE + '/api/relatorio/gerar', {
    method: 'POST',
    headers: cab,
    body: JSON.stringify({
      mes: MES,
      escopo: 'individual',
      alvos: [lista[0].id],
      colaboradorId: lista[0].id,
    }),
  });
  const dg = await rg.json();
  return (dg.emissao && dg.emissao.id) || null;
}

(async () => {
  /* Login por HTTP para obter token e preparar a emissao. */
  const rl = await fetch(BASE + '/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
  });
  const login = await rl.json();
  checar('login admin responde com token', !!login.token);

  const idEmissao = await garantirEmissao(login.token);
  checar('existe emissao no mes para baixar', !!idEmissao, 'id=' + idEmissao);
  if (!idEmissao) {
    console.log('\n%d OK, %d falha(s)', ok, falhas);
    process.exit(1);
  }

  const navegador = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox'],
    defaultViewport: { width: 1440, height: 900 },
  });
  const pagina = await navegador.newPage();

  const pedidos = [];
  const respostas = [];
  const pdfs = [];

  pagina.on('request', (r) => {
    if (r.url().includes('/pdf')) {
      pedidos.push({ url: r.url().replace(BASE, ''), auth: !!r.headers().authorization });
    }
  });
  pagina.on('response', (r) => {
    if (r.url().includes('/pdf')) {
      respostas.push({ url: r.url().replace(BASE, ''), status: r.status() });
    }
  });
  /* Captura o blob que a pagina entrega ao navegador: e a prova de que o
   * conteudo chegou inteiro e e um PDF, nao uma pagina de erro. */
  await pagina.evaluateOnNewDocument(() => {
    window.__pdfs = [];
    const original = URL.createObjectURL;
    URL.createObjectURL = function (blob) {
      try {
        const leitor = new FileReader();
        leitor.onload = function () {
          const bytes = new Uint8Array(leitor.result).slice(0, 5);
          window.__pdfs.push({
            tipo: blob.type,
            tamanho: blob.size,
            cabecalho: String.fromCharCode.apply(null, bytes),
          });
        };
        leitor.readAsArrayBuffer(blob.slice(0, 8));
      } catch (e) { /* nao derruba o teste */ }
      return original.call(URL, blob);
    };
  });

  await pagina.goto(BASE + '/#/login', { waitUntil: 'domcontentloaded' });
  await pagina.evaluate((base, dados) => {
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify(dados));
    sessionStorage.setItem('ponto.mes.operacao', '2026-11');
  }, BASE, {
    token: login.token,
    expiraEm: login.expiraEm,
    colaborador: login.colaborador,
  });

  await pagina.goto(BASE + '/#/relatorios', { waitUntil: 'domcontentloaded' });
  await pagina.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 3500));

  const temBotao = await pagina.evaluate(
    () => [...document.querySelectorAll('button')].some((b) => /baixar/i.test(b.textContent || ''))
  );
  checar('botao "Baixar" aparece na lista de emissoes', temBotao);

  if (temBotao) {
    await pagina.evaluate(() => {
      const b = [...document.querySelectorAll('button')].find((x) => /baixar/i.test(x.textContent || ''));
      b.click();
    });
    await new Promise((r) => setTimeout(r, 7000));
  }

  const estado = await pagina.evaluate(() => ({
    rota: location.hash,
    sessao: !!sessionStorage.getItem('ponto.sessao.admin'),
    pdfs: window.__pdfs || [],
  }));

  checar('requisicao do PDF saiu com Authorization',
    pedidos.length > 0 && pedidos.every((p) => p.auth === true),
    JSON.stringify(pedidos));
  checar('servidor respondeu 200 no PDF',
    respostas.length > 0 && respostas.every((r) => r.status === 200),
    JSON.stringify(respostas));
  checar('corpo entregue e PDF de verdade',
    estado.pdfs.length > 0 && estado.pdfs.every((p) => p.cabecalho === '%PDF-'),
    JSON.stringify(estado.pdfs));
  checar('sessao sobreviveu ao download',
    estado.sessao === true, 'sessao=' + estado.sessao);
  checar('usuario permaneceu na tela de relatorios',
    estado.rota.includes('relatorios'), 'rota=' + estado.rota);

  await navegador.close();
  console.log('\n%d OK, %d falha(s)', ok, falhas);
  process.exit(falhas ? 1 : 0);
})();
