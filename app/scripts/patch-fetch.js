/* ==========================================================================
   patch-fetch.js — preload que injeta o token de admin em toda requisicao
   --------------------------------------------------------------------------
   POR QUE EXISTE

   As suites de backend (testar-triagem, testar-relatorio, ...) foram escritas
   quando as rotas administrativas eram abertas: elas chamam fetch(BASE + '/api/...')
   sem cabecalho nenhum. Depois que as rotas passaram a exigir sessao, todas
   tomam 401.

   Reescrever 13 suites para autenticar seria arriscado — o valor delas esta
   nas assercoes, nao no encanamento. Este preload resolve no encanamento:

       node -r ./scripts/patch-fetch.js ./scripts/testar-triagem.js

   Ele troca global.fetch por uma versao que:
     1. faz login de admin uma vez (willians.david / ponto123)
     2. decora toda requisicao a /api/ com Authorization: Bearer <token>
     3. deixa passar qualquer requisicao que ja traga Authorization

   QUANDO NAO USAR

   Suites que testam justamente a AUSENCIA de sessao precisam rodar SEM este
   preload, senao passam a validar o contrario do que deveriam:

     testar-admin-login.js     (401 sem token, 200 com)
     testar-admin-escrita.js   (rotas de escrita fechadas)
     testar-admin.js           (guarda de papel)
     testar-sessao.js          (expiracao e uso unico)

   Ou seja: o preload vale para as suites de DOMINIO, nao para as de SEGURANCA.
   ========================================================================== */
'use strict';

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const USUARIO = process.env.PONTO_USUARIO || 'willians.david';
const SENHA = process.env.PONTO_SENHA || 'ponto123';

const fetchOriginal = global.fetch;
let promessaToken = null;

function obterToken() {
  if (promessaToken) return promessaToken;

  promessaToken = (async () => {
    const r = await fetchOriginal(BASE + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: USUARIO, senha: SENHA }),
    });
    if (!r.ok) {
      const t = await r.text();
      throw new Error('patch-fetch: login falhou (' + r.status + '): ' + t.slice(0, 200));
    }
    const j = await r.json();
    if (!j.token) throw new Error('patch-fetch: resposta de login sem token');
    return j.token;
  })();

  return promessaToken;
}

global.fetch = async function fetchComSessao(entrada, opcoes) {
  const config = Object.assign({}, opcoes || {});
  const cabecalhos = Object.assign({}, config.headers || {});

  /* ESCAPE EXPLICITO: uma suite pode querer provar que a rota esta
   * protegida. Sem esta saida, o preload injetava token tambem nas
   * requisicoes "sem token" e o teste de guarda dava 200 — falso negativo
   * do teste, nao do sistema. Basta passar o cabecalho sentinela. */
  if (cabecalhos['X-Sem-Token'] !== undefined) {
    delete cabecalhos['X-Sem-Token'];
    config.headers = cabecalhos;
    return fetchOriginal(entrada, config);
  }

  const temToken =
    cabecalhos.Authorization ||
    cabecalhos.authorization ||
    (typeof config.headers === 'object' && config.headers !== null &&
      Object.keys(cabecalhos).some((k) => k.toLowerCase() === 'authorization'));

  if (!temToken) {
    try {
      const token = await obterToken();
      cabecalhos.Authorization = 'Bearer ' + token;
      config.headers = cabecalhos;
    } catch (e) {
      /* Sem token: segue sem ele. A suite vai reportar 401 e a mensagem
       * diz o que fazer — melhor que quebrar o processo inteiro aqui. */
      process.stderr.write('[patch-fetch] ' + e.message + '\n');
    }
  }

  return fetchOriginal(entrada, config);
};

/* O backend usa `fetch` do proprio Node para nada; mas alguns scripts chamam
 * http.request direto. Nao interceptamos esses — se aparecer 401 numa suite
 * que usa http.request, o caminho e passar o token explicitamente. */
process.stderr.write('[patch-fetch] ativo: token automatico para ' + BASE + '\n');
