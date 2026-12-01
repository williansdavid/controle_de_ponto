// ============================================================================
// Teste das rotas administrativas: colaborador e escala
// Requer servidor em http://127.0.0.1:3000
//
// ---------------------------------------------------------------------------
// 01/12/2026 — ESTA SUITE VALIDAVA O COMPORTAMENTO INSEGURO
//
// Ela chamava /api/colaboradores e /api/escalas SEM token e exigia Status 200.
// Depois que as rotas administrativas passaram a exigir sessao (a correcao
// correta), esta suite reprovou 38 assercoes de uma vez.
//
// O problema nao era o sistema: era a suite. Ela foi escrita quando as rotas
// eram abertas, e passou a PROTEGER o defeito — um `npm test` verde aqui
// significaria "as rotas continuam abertas", que e exatamente o que nao
// queremos.
//
// Agora ela:
//   1. faz login de admin e usa o token;
//   2. verifica o CONTRARIO do antigo: sem token tem de dar 401;
//   3. so entao exercita o conteudo das rotas com sessao valida.
// ---------------------------------------------------------------------------
//
// Datas relativas garantem dia util (seg a sex), porque as escalas do
// seed nao cobrem fim de semana. Testar data em sabado ou domingo
// produz sem_escala, que e correto, mas nao valida a resolucao de
// vigencia que este arquivo precisa validar.
//
// Uso: node testar-admin.js
// ============================================================================

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

let passou = 0;
let falhou = 0;

function verificar(descricao, condicao, detalhe = '') {
  if (condicao) {
    console.log('  OK   ' + descricao);
    passou++;
  } else {
    console.log('  FALHA ' + descricao + (detalhe ? ' :: ' + detalhe : ''));
    falhou++;
  }
}

/* Token de admin desta execucao. Preenchido em main(). */
let TOKEN = null;

/* pegar(caminho, semToken) — `semToken` serve para provar que a rota esta
 * protegida. Sem ele, a requisicao vai autenticada. */
async function pegar(caminho, semToken) {
  const cabecalhos = {};
  if (!semToken && TOKEN) {
    cabecalhos.Authorization = 'Bearer ' + TOKEN;
  } else if (semToken) {
    /* Sentinela lida por scripts/patch-fetch.js: manda a requisicao SEM
     * token, mesmo quando o preload esta ativo. */
    cabecalhos['X-Sem-Token'] = '1';
  }
  const r = await fetch(BASE + caminho, { headers: cabecalhos });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

function formatarData(d) {
  const ano = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return ano + '-' + mes + '-' + dia;
}

/**
 * Data N dias atras, garantindo dia util (seg a sex).
 */
function diaUtilAtras(dias) {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  while (d.getDay() === 0 || d.getDay() === 6) {
    d.setDate(d.getDate() - 1);
  }
  return formatarData(d);
}

/**
 * Proximo sabado a partir de hoje.
 */
function proximoSabado() {
  const d = new Date();
  while (d.getDay() !== 6) {
    d.setDate(d.getDate() + 1);
  }
  return formatarData(d);
}

/**
 * Proximo domingo a partir de hoje.
 */
function proximoDomingo() {
  const d = new Date();
  while (d.getDay() !== 0) {
    d.setDate(d.getDate() + 1);
  }
  return formatarData(d);
}

async function main() {
  console.log('\nTeste das rotas administrativas\n');

  // ------------------------------------------------------------------ login
  console.log('POST /api/admin/login');
  const rLogin = await fetch(BASE + '/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: 'administrador', senha: 'ponto123' }),
  });
  const login = await rLogin.json().catch(() => null);
  TOKEN = login && login.token ? login.token : null;
  verificar('Login de admin devolve token', !!TOKEN,
    'status=' + rLogin.status);

  if (!TOKEN) {
    console.log('\nSem token, as rotas protegidas nao podem ser exercitadas.');
    console.log('Resultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
    process.exit(1);
  }

  // ------------------------------------------------------- guarda de sessao
  // O CONTRARIO do que esta suite exigia antes: sem token tem de ser 401.
  console.log('\nGUARDA: rotas administrativas sem token');
  for (const caminho of [
    '/api/colaboradores',
    '/api/colaboradores/1',
    '/api/escalas',
    '/api/escalas/vigente?colaboradorId=1',
  ]) {
    const r = await pegar(caminho, true);
    verificar('401 sem token em ' + caminho, r.status === 401, 'veio ' + r.status);
  }

  // ---------------------------------------------------------------- colaboradores
  console.log('\nGET /api/colaboradores');
  const lista = await pegar('/api/colaboradores');
  verificar('Status 200', lista.status === 200);
  verificar('Retorna 6 colaboradores',
    lista.corpo && lista.corpo.colaboradores && lista.corpo.colaboradores.length === 6,
    lista.corpo && lista.corpo.colaboradores ? 'veio ' + lista.corpo.colaboradores.length : 'sem corpo');
  verificar('Todos ativos',
    lista.corpo && lista.corpo.colaboradores.every((c) => c.ativo === 1));
  verificar('Nao expoe senha_hash',
    lista.corpo && lista.corpo.colaboradores.every((c) => !('senha_hash' in c)));
  verificar('Traz cargo e matricula',
    lista.corpo && lista.corpo.colaboradores.every((c) => 'cargo' in c && 'matricula' in c));
  /* Ordenacao conferida comparando PARES, nao cravando um nome.
   * A versao antiga cravava 'Ana Paula Ribeiro' como primeiro. Quando o
   * administrador passou a se chamar 'Administrador', ele veio antes de
   * 'Ana' na ordem alfabetica e a assercao reprovou — sem nenhum defeito
   * na ordenacao. Criterio certo: a lista esta em ordem crescente. */
  {
    const nomes = (lista.corpo && lista.corpo.colaboradores || []).map((c) => c.nome);
    const ordenado = nomes.every((n, i) => i === 0 ||
      nomes[i - 1].localeCompare(n, 'pt-BR') <= 0);
    verificar('Ordenado por nome', ordenado,
      'primeiros: ' + nomes.slice(0, 3).join(' / '));
  }

  console.log('\nGET /api/colaboradores?ativos=1');
  const ativos = await pegar('/api/colaboradores?ativos=1');
  verificar('Status 200', ativos.status === 200);
  verificar('Retorna apenas ativos',
    ativos.corpo && ativos.corpo.colaboradores.every((c) => c.ativo === 1));

  console.log('\nGET /api/colaboradores/1');
  const um = await pegar('/api/colaboradores/1');
  verificar('Status 200', um.status === 200);
  verificar('Nome correto',
    um.corpo && um.corpo.colaborador && um.corpo.colaborador.nome === 'Ana Paula Ribeiro');
  verificar('Nao expoe senha_hash',
    um.corpo && um.corpo.colaborador && !('senha_hash' in um.corpo.colaborador));

  console.log('\nGET /api/colaboradores/9999');
  const inexistente = await pegar('/api/colaboradores/9999');
  verificar('Status 404', inexistente.status === 404);
  verificar('Codigo NAO_ENCONTRADO',
    inexistente.corpo && inexistente.corpo.erro === 'NAO_ENCONTRADO');

  // ---------------------------------------------------------------- escalas
  console.log('\nGET /api/escalas?colaboradorId=1');
  const esc = await pegar('/api/escalas?colaboradorId=1');
  verificar('Status 200', esc.status === 200);
  verificar('Ana tem 5 escalas (seg a sex)',
    esc.corpo && esc.corpo.total === 5,
    esc.corpo ? 'veio ' + esc.corpo.total : 'sem corpo');
  verificar('Horario de entrada 08:00',
    esc.corpo && esc.corpo.escalas.some((e) => e.hora_entrada === '08:00'));

  console.log('\nGET /api/escalas?colaboradorId=5 (Elaine, duas vigencias)');
  const escElaine = await pegar('/api/escalas?colaboradorId=5');
  verificar('Status 200', escElaine.status === 200);
  verificar('Elaine tem 10 escalas (5 dias x 2 vigencias)',
    escElaine.corpo && escElaine.corpo.total === 10,
    escElaine.corpo ? 'veio ' + escElaine.corpo.total : 'sem corpo');
  const inicios = new Set((escElaine.corpo && escElaine.corpo.escalas || []).map((e) => e.vigencia_inicio));
  verificar('Elaine tem 2 datas de vigencia distintas', inicios.size === 2);

  console.log('\nGET /api/escalas?colaboradorId=9999');
  const escInexistente = await pegar('/api/escalas?colaboradorId=9999');
  verificar('Status 404', escInexistente.status === 404);

  // ---------------------------------------------------------------- escala vigente hoje
  console.log('\nGET /api/escalas/vigente (Elaine, hoje)');
  const vigenteHoje = await pegar('/api/escalas/vigente?colaboradorId=5');
  verificar('Status 200', vigenteHoje.status === 200);

  const dHoje = new Date();
  const hojeEhDiaUtil = dHoje.getDay() >= 1 && dHoje.getDay() <= 5;

  if (hojeEhDiaUtil) {
    verificar('Elaine tem escala vigente hoje',
      vigenteHoje.corpo && vigenteHoje.corpo.encontrada === true,
      vigenteHoje.corpo ? JSON.stringify(vigenteHoje.corpo).slice(0, 120) : 'sem corpo');

    if (vigenteHoje.corpo && vigenteHoje.corpo.encontrada) {
      verificar('Usa a vigencia NOVA (entrada 07:00)',
        vigenteHoje.corpo.escala.hora_entrada === '07:00',
        'veio ' + vigenteHoje.corpo.escala.hora_entrada);
      verificar('Origem e vigencia (nao excecao)',
        vigenteHoje.corpo.origem === 'vigencia');
    }
  } else {
    verificar('Hoje e fim de semana, Elaine sem escala (esperado)',
      vigenteHoje.corpo && vigenteHoje.corpo.encontrada === false);
  }

  // ---------------------------------------------------------------- vigencia antiga
  const dataAntiga = diaUtilAtras(60);
  console.log('\nGET /api/escalas/vigente (Elaine, dia util ~60 dias atras: ' + dataAntiga + ')');
  const antiga = await pegar('/api/escalas/vigente?colaboradorId=5&data=' + dataAntiga);
  verificar('Status 200', antiga.status === 200);
  verificar('Encontrou escala na data antiga',
    antiga.corpo && antiga.corpo.encontrada === true,
    antiga.corpo ? JSON.stringify(antiga.corpo).slice(0, 140) : 'sem corpo');

  if (antiga.corpo && antiga.corpo.encontrada) {
    verificar('Usa a vigencia ANTIGA (entrada 08:00)',
      antiga.corpo.escala.hora_entrada === '08:00',
      'veio ' + antiga.corpo.escala.hora_entrada);
    verificar('Origem e vigencia',
      antiga.corpo.origem === 'vigencia');
  }

  // ---------------------------------------------------------------- sabado sem excecao
  const dataSabado = proximoSabado();
  console.log('\nGET /api/escalas/vigente (Ana, sabado ' + dataSabado + ', sem excecao)');
  const semExcecao = await pegar('/api/escalas/vigente?colaboradorId=1&data=' + dataSabado);
  verificar('Status 200', semExcecao.status === 200);
  verificar('Sabado sem excecao retorna sem_escala',
    semExcecao.corpo && semExcecao.corpo.encontrada === false,
    semExcecao.corpo ? JSON.stringify(semExcecao.corpo).slice(0, 120) : 'sem corpo');

  // ---------------------------------------------------------------- domingo
  const dataDomingo = proximoDomingo();
  console.log('\nGET /api/escalas/vigente (Ana, domingo ' + dataDomingo + ')');
  const domingo = await pegar('/api/escalas/vigente?colaboradorId=1&data=' + dataDomingo);
  verificar('Status 200', domingo.status === 200);
  verificar('Nao encontra escala no domingo',
    domingo.corpo && domingo.corpo.encontrada === false,
    domingo.corpo ? JSON.stringify(domingo.corpo).slice(0, 120) : 'sem corpo');
  verificar('Motivo sem_escala',
    domingo.corpo && domingo.corpo.motivo === 'sem_escala');

  // ---------------------------------------------------------------- data invalida
  console.log('\nGET /api/escalas/vigente com data invalida');
  const invalida = await pegar('/api/escalas/vigente?colaboradorId=1&data=05/11/2026');
  verificar('Status 400', invalida.status === 400);
  verificar('Codigo DADOS_INVALIDOS',
    invalida.corpo && invalida.corpo.erro === 'DADOS_INVALIDOS');

  // ---------------------------------------------------------------- colaborador inexistente
  console.log('\nGET /api/escalas/vigente com colaborador inexistente');
  const colInexistente = await pegar('/api/escalas/vigente?colaboradorId=9999');
  verificar('Status 404', colInexistente.status === 404);

  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
  process.exit(falhou === 0 ? 0 : 1);
}

main().catch((erro) => {
  console.error('\nFalha no teste: ' + erro.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exit(1);
});