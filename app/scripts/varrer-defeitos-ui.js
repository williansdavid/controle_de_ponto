/**
 * varrer-defeitos-ui.js — varredura de defeitos REAIS nas telas
 *
 * Exclui falha de seed (o dono autorizou ignorar). O alvo e' o que o cliente
 * ve e usa:
 *
 *   1. SUPERFICIE BRANCA NO TEMA ESCURO — o defeito mais provavel: alguma
 *      folha de tela usou hex fixo e o bloco fica iluminado no escuro.
 *   2. TEXTO INVISIVEL — contraste abaixo de 3:1 entre o texto renderizado e
 *      o fundo efetivo do elemento.
 *   3. TELA VAZIA / ERRO — cada rota admin tem que renderizar conteudo.
 *   4. BOTAO DE TEMA AUSENTE — todas as telas precisam ter como trocar.
 *
 * Roda contra o servidor real, com sessao admin de verdade, em tema escuro.
 */
'use strict';

const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..', '..');
const PORTA = 4321;

function esperar(ms) { return new Promise((r) => setTimeout(r, ms)); }

/**
 * Busca da pagina por CDP (Chrome DevTools Protocol) via websocket cru.
 * Sem puppeteer: o projeto tem zero dependencias e isso nao vai mudar por um
 * script de diagnostico. Usa o WebSocket nativo do Node 22+.
 */
async function avaliar(ws, expressao, idRef) {
  return new Promise((resolve, reject) => {
    const id = idRef.n++;
    const aoReceber = (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id !== id) return;
      ws.removeEventListener('message', aoReceber);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result && msg.result.result ? msg.result.result.value : null);
    };
    ws.addEventListener('message', aoReceber);
    ws.send(JSON.stringify({
      id,
      method: 'Runtime.evaluate',
      params: { expression: expressao, returnByValue: true, awaitPromise: true },
    }));
  });
}

function pegarJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(t)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

let ok = 0;
let falhas = 0;
function checa(nome, cond, detalhe) {
  if (cond) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

/* A expressao roda DENTRO da pagina. Devolve os problemas encontrados. */
const SCRIPT_VARREDURA = `
(function () {
  function rgb(s) {
    const m = String(s).match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(',').map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function lum(c) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }
  function contraste(a, b) {
    const la = lum(a), lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  /** Sobe na arvore ate achar um fundo opaco. */
  function fundoDe(el) {
    let n = el;
    while (n && n !== document.documentElement) {
      const c = rgb(getComputedStyle(n).backgroundColor);
      if (c && c.a >= 0.9) return c;
      n = n.parentElement;
    }
    const b = rgb(getComputedStyle(document.body).backgroundColor);
    return (b && b.a >= 0.9) ? b : { r: 18, g: 22, b: 28, a: 1 };
  }

  // O botao tem que ESTAR NA TELA, nao so' no DOM. Foi o defeito: existia em
  // #topo-direita e body.modo-login escondia a barra inteira.
  const bt = document.querySelector('.botao-tema');
  const btVisivel = Boolean(bt && bt.offsetParent !== null && bt.getBoundingClientRect().width > 0);
  const noCabecalho = Boolean(bt && bt.closest('.topo, header, #topo-direita'));
  const problemas = { brancos: [], textoRuim: [], campos: [], semTema: !btVisivel, noCabecalho: noCabecalho, vazia: false };

  // ==========================================================================
  // (4) CAMPOS DE FORMULARIO — a varredura NAO ENXERGAVA ISTO
  //
  // DEFEITO QUE ESCAPOU (02/12/2026): "ao digitar na caixa texto de login nao
  // aparece o digitado". O campo em foco ficava com fundo branco
  // (input:focus { background:#fff } sem escopo de tema) e o texto claro
  // (#e6eaf0) por cima: branco sobre branco.
  //
  // Esta varredura passou verde porque so' media NOS DE TEXTO: o valor de um
  // <input> e' o atributo value, nao um no de texto, entao nenhum campo entrava
  // na conta. Um medidor que nao olha o campo nao pode reprovar o campo.
  //
  // Aqui cada campo e' medido em DOIS estados: parado e EM FOCO (o estado em
  // que a pessoa digita, que e' onde o defeito vivia).
  // ==========================================================================
  function medirCampos() {
    const campos = Array.from(document.querySelectorAll('input, textarea, select'))
      .filter((e) => e.type !== 'hidden' && e.offsetParent !== null);

    for (const campo of campos) {
      const estados = [['parado', false], ['foco', true]];
      for (const [nomeEstado, focar] of estados) {
        if (focar) {
          try { campo.focus(); } catch (_) { /* sem foco */ }
          // focus() NAO aplica :focus quando a aba nao esta em primeiro
          // plano. Sem esta checagem o medidor media o estado "parado" duas
          // vezes, dava verde e o defeito passava — foi exatamente o que
          // aconteceu na primeira versao deste teste (o teste do teste pegou).
          // (Sem crases neste comentario: o bloco inteiro e uma template string.)
          if (document.activeElement !== campo) {
            problemas.focoNaoAplicou = true;
            continue;
          }
        }
        const st = getComputedStyle(campo);
        const cor = rgb(st.webkitTextFillColor || st.color);
        const fundo = fundoDe(campo);
        if (!cor || !fundo) continue;
        const c = contraste(cor, fundo);
        if (c < 4.5 * 0.9) {
          problemas.campos.push({
            id: campo.id || campo.name || campo.tagName.toLowerCase(),
            estado: nomeEstado,
            contraste: c.toFixed(2),
            cor: st.color,
            fill: st.webkitTextFillColor,
            fundo: st.backgroundColor,
          });
        }
      }
      try { campo.blur(); } catch (_) { /* sem blur */ }
    }
  }
  medirCampos();

  const todos = document.querySelectorAll('body *');
  const vistos = new Set();

  for (const el of todos) {
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 12) continue;

    const bg = rgb(st.backgroundColor);

    // (1) superficie clara grande no tema escuro
    if (bg && bg.a >= 0.9 && lum(bg) > 0.55 && r.width * r.height > 4000) {
      const assinatura = el.className || el.tagName;
      if (!vistos.has(assinatura)) {
        vistos.add(assinatura);
        problemas.brancos.push({
          classe: String(el.className).slice(0, 70) || el.tagName,
          cor: st.backgroundColor,
          area: Math.round(r.width * r.height),
        });
      }
    }

    // (2) texto sem contraste — so' nos elementos que TEM texto direto
    const temTexto = Array.from(el.childNodes).some(
      (n) => n.nodeType === 3 && n.textContent.trim().length > 1
    );
    if (temTexto) {
      const cor = rgb(st.color);
      if (cor) {
        const f = fundoDe(el);
        const c = contraste(cor, f);
        const tamanho = parseFloat(st.fontSize);
        const piso = (tamanho >= 24 || (tamanho >= 18.66 && Number(st.fontWeight) >= 700)) ? 3 : 4.5;
        if (c < piso * 0.9) {   // 10% de tolerancia para antialiasing
          problemas.textoRuim.push({
            texto: el.textContent.trim().slice(0, 40),
            classe: String(el.className).slice(0, 50),
            contraste: c.toFixed(2),
            piso: piso,
            cor: st.color,
          });
        }
      }
    }
  }

  const principal = document.querySelector('#app, main, .conteudo');
  problemas.vazia = !principal || principal.textContent.trim().length < 40;

  return JSON.stringify({
    brancos: problemas.brancos.slice(0, 8),
    textoRuim: problemas.textoRuim.slice(0, 8),
    campos: problemas.campos.slice(0, 8),
    camposMedidos: document.querySelectorAll('input:not([type=hidden]), textarea, select').length,
    focoNaoAplicou: Boolean(problemas.focoNaoAplicou),
    semTema: problemas.semTema,
    noCabecalho: problemas.noCabecalho,
    vazia: problemas.vazia,
    tema: document.documentElement.getAttribute('data-tema') ||
          document.documentElement.getAttribute('data-theme'),
  });
})()
`;

(async () => {
  /* ---- servidor com licenca liberada ---- */
  const { DatabaseSync } = require('node:sqlite');
  const bancoTmp = path.join(require('node:os').tmpdir(), 'varre-' + process.pid + '.db');
  require('node:fs').copyFileSync(path.join(RAIZ, 'dados', 'ponto.db'), bancoTmp);

  const ini = path.join(require('node:os').tmpdir(), 'varre-' + process.pid + '.ini');
  require('node:fs').writeFileSync(ini, [
    '[licenca]',
    'cnpj=11222333000181',
    'url=http://127.0.0.1:3990',
    'chave=sb_publishable_t',
    '',
  ].join('\n'));

  const srv = spawn(process.execPath, ['app/backend/src/servidor.js', '--porta', String(PORTA)], {
    cwd: RAIZ,
    env: { ...process.env, PONTO_LICENCA_INI: ini, PONTO_BANCO: bancoTmp, NODE_ENV: 'development' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  srv.stdout.on('data', (c) => { log += c; });
  srv.stderr.on('data', (c) => { log += c; });

  const base = 'http://127.0.0.1:' + PORTA;
  for (let i = 0; i < 60; i++) {
    await esperar(250);
    try {
      const r = await pegarJson(base + '/api/licenca/estado');
      if (r) break;
    } catch (_) { /* subindo */ }
  }
  await esperar(500);

  /* ---- sessao admin ---- */
  const login = await new Promise((resolve, reject) => {
    const dados = JSON.stringify({ usuario: 'administrador', senha: 'ponto123' });
    const rq = http.request(base + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(dados) },
    }, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; });
      res.on('end', () => { try { resolve(JSON.parse(t)); } catch (e) { reject(e); } });
    });
    rq.on('error', reject);
    rq.end(dados);
  });

  if (!login || !login.token) {
    console.log('FALHA login admin nao devolveu token :: ' + JSON.stringify(login));
    srv.kill();
    process.exit(1);
  }
  console.log('login admin ok\n');

  /* ---- Chrome com CDP ---- */
  const perfil = path.join(require('node:os').tmpdir(), 'perfil-varre-' + process.pid);
  const chrome = spawn(process.env.CHROME_BIN || 'chromium', [
    '--headless=new', '--remote-debugging-port=9333',
    '--user-data-dir=' + perfil,
    '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    'about:blank',
  ], { stdio: 'ignore' });

  let alvo = null;
  for (let i = 0; i < 60; i++) {
    await esperar(300);
    try {
      const lista = await pegarJson('http://127.0.0.1:9333/json/list');
      alvo = lista.find((t) => t.type === 'page');
      if (alvo && alvo.webSocketDebuggerUrl) break;
    } catch (_) { /* subindo */ }
  }

  if (!alvo) {
    console.log('FALHA nao consegui abrir o Chrome');
    srv.kill(); chrome.kill();
    process.exit(1);
  }

  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  const idRef = { n: 1 };

  const enviar = (method, params) => new Promise((resolve, reject) => {
    const id = idRef.n++;
    const aoReceber = (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id !== id) return;
      ws.removeEventListener('message', aoReceber);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    };
    ws.addEventListener('message', aoReceber);
    ws.send(JSON.stringify({ id, method, params: params || {} }));
  });

  await enviar('Page.enable');
  await enviar('Runtime.enable');

  // CACHE DESABILITADO: sem isso o navegador servia o CSS anterior e a
  // varredura acusava defeito ja' corrigido (medido: o titulo aparecia a
  // 2,25:1 com #157347 antigo, enquanto no DOM real era #0a0e13). Medicao
  // contra cache velho e' medicao de nada.
  await enviar('Network.enable');
  await enviar('Network.setCacheDisabled', { cacheDisabled: true });

  /* A sessao e' do localStorage: injetar antes de navegar garante que a tela
     nao redireciona para o login. */
  // Primeira carga: so' para ter origem e poder gravar localStorage.
  await enviar('Page.navigate', { url: base + '/' });
  await esperar(1200);

  await avaliar(ws, `
    // A chave e o storage certos, lidos de app.js: 'ponto.sessao.admin' em
    // SESSION storage (era localStorage e outro nome — por isso as 7 telas
    // admin voltavam ao login). E 'expiraEm' precisa ser data valida: e' dela
    // que expiraEmMs() calcula o vencimento.
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: ${JSON.stringify(login.token)},
      validadeSegundos: ${login.validadeSegundos || 1800},
      expiraEm: ${JSON.stringify(login.expiraEm || '')},
      colaborador: ${JSON.stringify(login.colaborador || {})},
      criadaEm: Date.now()
    }));
    localStorage.setItem('ponto.tema', ${JSON.stringify(process.env.TEMA || 'escuro')});
    'ok'
  `, idRef);

  const ROTAS = [
    ['login', '#/login', false],
    ['admin', '#/admin', true],
    ['colaboradores', '#/colaboradores', true],
    ['escala', '#/escala', true],
    ['triagem', '#/triagem', true],
    ['fechamento', '#/fechamento', true],
    ['relatorios', '#/relatorios', true],
    ['auditoria', '#/auditoria', true],
    ['verificacao', '#/verificacao', true],
    ['marcacao', '#/marcacao', false],
    // Paginas estaticas do manual: HTML proprio, servido FORA do SPA, com
    // folha de estilo propria. Ficaram de fora da primeira varredura e foi
    // por isso que o defeito escapou — "no modo dark o manual continua
    // branco". A terceira coluna passa a ser a URL completa.
    ['manual', '/manual.html', 'estatica'],
    ['manual-admin', '/manual-admin.html', 'estatica'],
  ];

  for (const [nome, hash, exigeAdmin] of ROTAS) {
    const estatica = exigeAdmin === 'estatica';
    // Navigate com hash diferente NAO recarrega a pagina: o tema.js nao roda
    // de novo e o atributo fica o anterior. Recarregar e' o que garante que a
    // tela foi montada do zero, como o usuario ve ao abrir.
    // Rota estatica: 'hash' ja' e' o caminho completo no servidor. Recarregar
    // e' obrigatorio aqui tambem, senao o tema aplicado seria o da tela
    // anterior e o manual seria medido no tema errado.
    const destino = exigeAdmin === 'estatica'
      ? base + hash + '?_=' + Date.now()
      : base + '/?_=' + Date.now() + hash;
    await enviar('Page.navigate', { url: destino });
    await esperar(1500);

    // `:focus` so' existe com a aba em primeiro plano. Sem isto o estado de
    // foco nunca e' medido de verdade.
    try { await enviar('Page.bringToFront'); } catch (_) { /* segue */ }
    await esperar(150);
    const bruto = await avaliar(ws, SCRIPT_VARREDURA, idRef);
    let d;
    try { d = JSON.parse(bruto); } catch (_) { d = null; }

    if (!d) {
      checa('tela ' + nome + ': varredura executou', false, 'retorno invalido');
      continue;
    }

    const url = await avaliar(ws, 'location.hash', idRef);
    const caiuNoLogin = url === '#/login' && exigeAdmin;
    if (caiuNoLogin) {
      checa('tela ' + nome + ': abre com sessao admin', false, 'redirecionou para #/login');
      continue;
    }

    const TEMA = process.env.TEMA || 'escuro';
    // Vocabulario diferente de proposito: o SPA usa data-tema="escuro", as
    // paginas do manual usam data-theme="dark" (a folha delas ja' era assim).
    // Comparar direto dava falso negativo nas paginas estaticas.
    const esperado = estatica ? (TEMA === 'escuro' ? 'dark' : 'light') : TEMA;
    checa('tela ' + nome + ': tema ' + TEMA + ' ativo', d.tema === esperado, 'tema=' + d.tema);
    checa('tela ' + nome + ': nao esta vazia', !d.vazia);
    if (estatica) {
      // O manual nao tem botao de tema: ele apenas SEGUE o tema do sistema.
      // Exigir botao ali seria exigir uma funcionalidade que nao existe.
    } else {
      checa('tela ' + nome + ': botao de tema VISIVEL', !d.semTema);
    }
    // Nas telas com barra do topo o botao tem que estar no cabecalho; nas
    // outras (login, marcacao) ele e' flutuante — as duas posicoes servem.
    if (!estatica) checa('tela ' + nome + ': botao de tema acessivel', !d.semTema);
    // Branco no tema CLARO e' o esperado: a checagem so' vale no escuro.
    if (TEMA === 'escuro') {
      checa('tela ' + nome + ': sem superficie branca no escuro',
        d.brancos.length === 0,
        d.brancos.map((b) => b.classe + ' ' + b.cor).join(' | '));
    }
    checa('tela ' + nome + ': texto legivel',
      d.textoRuim.length === 0,
      d.textoRuim.map((t) => '"' + t.texto + '" ' + t.contraste + ':1').join(' | '));

    // O campo precisa ser legivel PARADO e EM FOCO. Foi o estado de foco que
    // deixou o texto do login invisivel.
    // Se o medidor nao conseguiu aplicar o foco, o resultado do estado de foco
    // nao vale nada: reprova em vez de dar verde sem ter medido.
    checa('tela ' + nome + ': estado de foco medido de verdade',
      !(d.camposMedidos > 0 && d.focoNaoAplicou),
      'focus() nao aplicou :focus em ' + d.camposMedidos + ' campo(s)');
    checa('tela ' + nome + ': campo de formulario legivel (parado e em foco)',
      (d.campos || []).length === 0,
      (d.campos || []).map((c) => '#' + c.id + ' ' + c.estado + ' ' + c.contraste +
        ':1 (texto ' + c.cor + ' em fundo ' + c.fundo + ')').join(' | '));
  }

  ws.close();
  chrome.kill();
  srv.kill();
  await esperar(300);
  try { require('node:fs').rmSync(bancoTmp, { force: true }); } catch (_) {}
  try { require('node:fs').rmSync(ini, { force: true }); } catch (_) {}

  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('erro fatal:', e); process.exit(1); });
