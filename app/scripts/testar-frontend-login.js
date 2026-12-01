// ============================================================================
// Teste da tela de login — Etapa 7
//
// Criterio de aceite do roadmap:
//   "pela interface, autenticar com credencial valida e chegar a tela de
//    marcacao; autenticar com senha errada e ver a mensagem generica, sem
//    revelacao de existencia do usuario; provocar 5 falhas e ver o bloqueio
//    com tempo restante; esperar a sessao expirar e ver o retorno ao login.
//    O teste automatizado precisa provar que nenhuma resposta de erro de
//    login distingue usuario inexistente de senha incorreta."
//
// Este arquivo cobre a parte automatizada. A parte visual (abrir o
// navegador e digitar no teclado da tela) e conferida por voce.
//
// CORRECAO v2:
//   - USUARIO_SEED passou de 'elaine' para 'elaine.ferreira'. O seed do
//     re-seed.js grava usuarios no formato nome.sobrenome, e 'elaine' nao
//     existe no banco.
//   - SENHA_SEED passou de 'senha123' para 'ponto123', que e a SENHA_PADRAO
//     usada em re-seed.js para gerar o hash scrypt de todos os colaboradores.
//
// Uso: node testar-frontend-login.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const FRONTEND = path.resolve(__dirname, '..', 'frontend');

let passou = 0;
let falhou = 0;

function verificar(desc, cond, det = '') {
  if (cond) { console.log('  OK   ' + desc); passou++; }
  else { console.log('  FALHA ' + desc + (det ? ' :: ' + det : '')); falhou++; }
}

async function post(caminho, corpo) {
  const r = await fetch(BASE + caminho, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

async function pegar(caminho) {
  const r = await fetch(BASE + caminho);
  const tipo = r.headers.get('content-type') || '';
  const corpo = tipo.includes('json') ? await r.json().catch(() => null)
    : { _texto: true, conteudo: await r.text().catch(() => '') };
  return { status: r.status, tipo, corpo };
}

// Credencial real do seed (re-seed.js: SENHA_PADRAO = 'ponto123').
const USUARIO_SEED = 'elaine.ferreira';
const SENHA_SEED = 'ponto123';

async function main() {
  console.log('\nTeste da tela de login — Etapa 7\n');

  // ==========================================================================
  // 1. Arquivos da etapa
  // ==========================================================================
  console.log('Arquivos da etapa');

  for (const rel of ['js/telas/login.js', 'css/login.css']) {
    const completo = path.join(FRONTEND, rel);
    verificar('Existe: ' + rel, fs.existsSync(completo), completo);
  }

  const vm = require('node:vm');
  const caminhoLogin = path.join(FRONTEND, 'js/telas/login.js');
  if (fs.existsSync(caminhoLogin)) {
    try {
      new vm.Script(fs.readFileSync(caminhoLogin, 'utf8'), { filename: 'login.js' });
      verificar('Sintaxe valida: js/telas/login.js', true);
    } catch (e) {
      verificar('Sintaxe valida: js/telas/login.js', false, e.message);
    }
  }

  const indexTxt = fs.readFileSync(path.join(FRONTEND, 'index.html'), 'utf8');
  verificar('index.html carrega js/telas/login.js',
    indexTxt.includes('/js/telas/login.js'));
  verificar('index.html carrega css/login.css',
    indexTxt.includes('/css/login.css'));
  verificar('login.js vem antes de app.js',
    indexTxt.indexOf('/js/telas/login.js') < indexTxt.indexOf('/js/app.js'));

  const css = await pegar('/css/login.css');
  verificar('GET /css/login.css devolve 200', css.status === 200);
  verificar('login.css tem a classe .login-cartao',
    css.corpo._texto && css.corpo.conteudo.includes('.login-cartao'));

  const jsLogin = await pegar('/js/telas/login.js');
  verificar('GET /js/telas/login.js devolve 200', jsLogin.status === 200);
  verificar('login.js expoe Telas.login',
    jsLogin.corpo._texto && jsLogin.corpo.conteudo.includes('global.Telas.login = montar'));

  // ==========================================================================
  // 2. A rota tela-descanso foi removida
  // ==========================================================================
  console.log('\nRemocao da rota que expunha nomes');

  const descanso = await pegar('/api/ponto/tela-descanso');
  verificar('GET /api/ponto/tela-descanso nao existe mais',
    descanso.status === 404 || descanso.status === 405,
    'status ' + descanso.status);

  // ==========================================================================
  // 3. Login com credencial valida
  // ==========================================================================
  console.log('\nLogin com credencial valida');

  const loginOk = await post('/api/ponto/login', { usuario: USUARIO_SEED, senha: SENHA_SEED });

  verificar('login por usuario devolve 200', loginOk.status === 200,
    'status ' + loginOk.status + ' ' + JSON.stringify(loginOk.corpo).slice(0, 160));

  if (loginOk.status === 200 && loginOk.corpo) {
    verificar('login devolve token', typeof loginOk.corpo.token === 'string' && loginOk.corpo.token.length === 64,
      'token: ' + String(loginOk.corpo.token).slice(0, 12));
    verificar('login devolve validadeSegundos = 25', loginOk.corpo.validadeSegundos === 25,
      'validade: ' + loginOk.corpo.validadeSegundos);
    verificar('login devolve expiraEm', typeof loginOk.corpo.expiraEm === 'string');
    verificar('login devolve colaborador com nome',
      loginOk.corpo.colaborador && typeof loginOk.corpo.colaborador.nome === 'string');
    verificar('login devolve colaborador com usuario',
      loginOk.corpo.colaborador && typeof loginOk.corpo.colaborador.usuario === 'string');
    verificar('login devolve estado do dia',
      loginOk.corpo.estado !== undefined);
    verificar('login NAO devolve senha_hash',
      !JSON.stringify(loginOk.corpo).includes('senha_hash'));
  }

  const loginMaiusculo = await post('/api/ponto/login', {
    usuario: USUARIO_SEED.toUpperCase(),
    senha: SENHA_SEED,
  });
  verificar('login aceita usuario em caixa alta', loginMaiusculo.status === 200,
    'status ' + loginMaiusculo.status);

  const loginEspaco = await post('/api/ponto/login', {
    usuario: '  ' + USUARIO_SEED + '  ',
    senha: SENHA_SEED,
  });
  verificar('login aceita espacos nas pontas do usuario', loginEspaco.status === 200,
    'status ' + loginEspaco.status);

  // ==========================================================================
  // 4. Mensagem generica: usuario inexistente == senha errada
  // ==========================================================================
  console.log('\nMensagem generica de credencial invalida');

  const senhaErrada = await post('/api/ponto/login', { usuario: USUARIO_SEED, senha: 'senha-errada-xyz' });
  const usuarioInexistente = await post('/api/ponto/login', { usuario: 'naoexiste999', senha: 'qualquer' });

  verificar('senha errada devolve 401', senhaErrada.status === 401, 'status ' + senhaErrada.status);
  verificar('usuario inexistente devolve 401', usuarioInexistente.status === 401, 'status ' + usuarioInexistente.status);

  verificar('mesmo codigo de erro nos dois casos',
    senhaErrada.corpo && usuarioInexistente.corpo &&
    senhaErrada.corpo.erro === usuarioInexistente.corpo.erro,
    'senha errada: ' + (senhaErrada.corpo && senhaErrada.corpo.erro) +
    ' | inexistente: ' + (usuarioInexistente.corpo && usuarioInexistente.corpo.erro));

  verificar('mesma mensagem nos dois casos',
    senhaErrada.corpo && usuarioInexistente.corpo &&
    senhaErrada.corpo.mensagem === usuarioInexistente.corpo.mensagem,
    'senha errada: "' + (senhaErrada.corpo && senhaErrada.corpo.mensagem) +
    '" | inexistente: "' + (usuarioInexistente.corpo && usuarioInexistente.corpo.mensagem) + '"');

  verificar('mensagem nao menciona senha isoladamente',
    !/^senha incorreta/i.test((senhaErrada.corpo && senhaErrada.corpo.mensagem) || ''),
    senhaErrada.corpo && senhaErrada.corpo.mensagem);

  verificar('mensagem nao menciona usuario inexistente',
    !/inexistente|nao encontrado|não encontrado/i.test((usuarioInexistente.corpo && usuarioInexistente.corpo.mensagem) || ''),
    usuarioInexistente.corpo && usuarioInexistente.corpo.mensagem);

  const chavesErrada = Object.keys(senhaErrada.corpo || {}).sort().join(',');
  const chavesInexistente = Object.keys(usuarioInexistente.corpo || {}).sort().join(',');
  verificar('corpo de resposta tem a mesma estrutura', chavesErrada === chavesInexistente,
    'senha errada: [' + chavesErrada + '] | inexistente: [' + chavesInexistente + ']');

  // ==========================================================================
  // 5. Bloqueio apos 5 falhas
  // ==========================================================================
  console.log('\nBloqueio apos 5 tentativas');

  const usuarioBloqueio = 'bloqueioteste' + Date.now().toString().slice(-6);

  let ultimoStatus = 0;
  let respostaFinal = null;

  for (let i = 1; i <= 6; i++) {
    const r = await post('/api/ponto/login', { usuario: usuarioBloqueio, senha: 'errada' + i });
    if (i < 6) {
      verificar('tentativa ' + i + ' devolve 401', r.status === 401, 'status ' + r.status);
    } else {
      ultimoStatus = r.status;
      respostaFinal = r.corpo;
    }
  }

  verificar('6a tentativa devolve 429 BLOQUEADO', ultimoStatus === 429, 'status ' + ultimoStatus);
  verificar('bloqueio devolve esperar_segundos',
    respostaFinal && Number.isInteger(respostaFinal.esperar_segundos) && respostaFinal.esperar_segundos > 0,
    respostaFinal ? 'esperar: ' + respostaFinal.esperar_segundos : 'sem corpo');

  // ==========================================================================
  // 6. Compatibilidade com os testes da Etapa 2
  // ==========================================================================
  console.log('\nCompatibilidade com os testes da Etapa 2');

  const loginLegado = await post('/api/ponto/login', { colaboradorId: 1, senha: SENHA_SEED });
  verificar('login por colaboradorId continua aceito', loginLegado.status === 200,
    'status ' + loginLegado.status + ' ' + JSON.stringify(loginLegado.corpo).slice(0, 120));

  const semCredencial = await post('/api/ponto/login', { senha: 'x' });
  verificar('login sem usuario nem id devolve 400', semCredencial.status === 400,
    'status ' + semCredencial.status);

  // ==========================================================================
  // 7. Validacao de entrada
  // ==========================================================================
  console.log('\nValidacao de entrada');

  verificar('senha vazia devolve 400',
    (await post('/api/ponto/login', { usuario: USUARIO_SEED, senha: '' })).status === 400);

  verificar('senha ausente devolve 400',
    (await post('/api/ponto/login', { usuario: USUARIO_SEED })).status === 400);

  const usuarioCurto = await post('/api/ponto/login', { usuario: 'ab', senha: 'x' });
  verificar('usuario curto nao revela regra (401, nao 400)',
    usuarioCurto.status === 401,
    'status ' + usuarioCurto.status);

  const usuarioComEspaco = await post('/api/ponto/login', { usuario: 'com espaço', senha: 'x' });
  verificar('usuario com espaco interno nao revela regra (401, nao 400)',
    usuarioComEspaco.status === 401,
    'status ' + usuarioComEspaco.status);

  // ==========================================================================
  // 8. Regressao: marcacao continua funcionando
  // ==========================================================================
  console.log('\nRegressao da marcacao');

  const marcarSemToken = await post('/api/ponto/marcar', { tipo: 'entrada' });
  verificar('marcar sem token devolve 401', marcarSemToken.status === 401,
    'status ' + marcarSemToken.status);

  const marcarTokenFalso = await fetch(BASE + '/api/ponto/marcar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tokenfalso123' },
    body: JSON.stringify({ tipo: 'entrada' }),
  });
  verificar('marcar com token falso devolve 401', marcarTokenFalso.status === 401,
    'status ' + marcarTokenFalso.status);

  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error('\nFalha: ' + e.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});