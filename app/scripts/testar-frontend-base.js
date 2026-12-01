// ============================================================================
// Teste da base do frontend e da correcao do RE_MES — Etapa 6
//
// Criterio de aceite do roadmap:
//   "abrir o sistema no navegador e ver a pagina de verificacao listando as
//    rotas de backend como acessiveis. Executar tres chamadas reais pela
//    interface. Em paralelo, o teste automatizado deve provar que
//    GET /api/calculo/periodo com mes=2026-13 devolve HTTP 400 e com
//    mes=2026-12 devolve HTTP 200."
//
// Este arquivo cobre a parte automatizada. A parte visual (abrir o
// navegador) e conferida por voce, conforme a Regra 7.
//
// Uso: node testar-frontend-base.js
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

/* Token de admin: as rotas de calculo e triagem passaram a exigir sessao.
 * Sem ele, esta suite media 401 e chamava de falha do sistema o que e
 * contrato correto. */
let TOKEN = null;

async function pegar(caminho) {
  const cabecalhos = TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {};
  const r = await fetch(BASE + caminho, { headers: cabecalhos });
  let corpo = null;
  const tipo = r.headers.get('content-type') || '';
  if (tipo.includes('json')) {
    corpo = await r.json().catch(() => null);
  } else {
    const txt = await r.text().catch(() => '');
    corpo = { _texto: true, conteudo: txt };
  }
  return { status: r.status, tipo, corpo };
}

function diaAtras(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

async function main() {
  console.log('\nTeste da base do frontend e RE_MES\n');

  /* Login uma vez: as rotas de calculo, triagem e relatorio exigem sessao. */
  {
    const r = await fetch(BASE + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json().catch(() => null);
    TOKEN = j && j.token ? j.token : null;
    console.log(TOKEN ? 'Login admin: ok' : 'Login admin: FALHOU (' + r.status + ')');
  }

  // ==========================================================================
  // 1. Arquivos do frontend existem no disco
  // ==========================================================================
  console.log('Arquivos do frontend');

  const arquivos = [
    'index.html',
    'css/base.css',
    'js/api.js',
    'js/componentes.js',
    'js/roteador.js',
    'js/app.js',
    'js/telas/verificacao.js',
  ];

  for (const rel of arquivos) {
    const completo = path.join(FRONTEND, rel);
    verificar('Existe: ' + rel, fs.existsSync(completo), completo);
  }

  // ==========================================================================
  // 2. Sintaxe dos JavaScripts
  // ==========================================================================
  console.log('\nSintaxe dos JavaScripts');

  const vm = require('node:vm');

  for (const rel of ['js/api.js', 'js/componentes.js', 'js/roteador.js', 'js/app.js', 'js/telas/verificacao.js']) {
    const completo = path.join(FRONTEND, rel);
    if (!fs.existsSync(completo)) {
      verificar('Sintaxe: ' + rel, false, 'arquivo ausente');
      continue;
    }
    try {
      new vm.Script(fs.readFileSync(completo, 'utf8'), { filename: rel });
      verificar('Sintaxe valida: ' + rel, true);
    } catch (e) {
      verificar('Sintaxe valida: ' + rel, false, e.message);
    }
  }

  // ==========================================================================
  // 3. Servidor entrega o frontend
  // ==========================================================================
  console.log('\nServidor entregando o frontend');

  const index = await pegar('/');
  verificar('GET / devolve 200', index.status === 200, 'veio ' + index.status);
  verificar('GET / devolve HTML',
    index.tipo.includes('text/html'),
    index.tipo);
  verificar('index.html tem o container #conteudo',
    index.corpo._texto && index.corpo.conteudo.includes('id="conteudo"'));

  const css = await pegar('/css/base.css');
  verificar('GET /css/base.css devolve 200', css.status === 200);
  /* O token de cor foi renomeado na migracao para o design v2: a escala
   * agora e --verde-50/100/700, nao --verde solto. O teste cobrava o nome
   * antigo e reprovava um CSS correto. Criterio novo: a escala existe. */
  verificar('CSS tem a escala de verde',
    css.corpo._texto &&
    css.corpo.conteudo.includes('--verde-700') &&
    css.corpo.conteudo.includes('--verde-50'));

  const jsApi = await pegar('/js/api.js');
  verificar('GET /js/api.js devolve 200', jsApi.status === 200);
  verificar('api.js expoe ErroApi',
    jsApi.corpo._texto && jsApi.corpo.conteudo.includes('function ErroApi'));

  const jsRoteador = await pegar('/js/roteador.js');
  verificar('GET /js/roteador.js devolve 200', jsRoteador.status === 200);

  const jsVerif = await pegar('/js/telas/verificacao.js');
  verificar('GET /js/telas/verificacao.js devolve 200', jsVerif.status === 200);

  // Rota inexistente do frontend cai no index (comportamento do servirEstatico)
  const rotaFalsa = await pegar('/qualquer-coisa');
  verificar('Rota desconhecida cai no index.html',
    rotaFalsa.status === 200 && rotaFalsa.tipo.includes('text/html'),
    'status ' + rotaFalsa.status + ', tipo ' + rotaFalsa.tipo);

  // ==========================================================================
  // 4. As tres chamadas que a tela de verificacao executa
  // ==========================================================================
  console.log('\nChamadas reais por grupo');

  const hoje = diaAtras(0);
  const mes = hoje.slice(0, 7);

  const calculoDia = await pegar('/api/calculo/dia?colaboradorId=1&data=' + hoje);
  verificar('Calculo do dia responde 200', calculoDia.status === 200,
    'veio ' + calculoDia.status);
  verificar('Calculo devolve envelope ok:true',
    calculoDia.corpo && calculoDia.corpo.ok === true);
  verificar('Calculo devolve o campo calculo',
    calculoDia.corpo && calculoDia.corpo.calculo !== undefined);

  const resumoTriagem = await pegar('/api/triagem/resumo?mes=' + mes);
  verificar('Resumo de triagem responde 200', resumoTriagem.status === 200,
    'veio ' + resumoTriagem.status);
  verificar('Resumo tem backlog e dia_corrente',
    resumoTriagem.corpo &&
    resumoTriagem.corpo.backlog !== undefined &&
    resumoTriagem.corpo.dia_corrente !== undefined);

  const listaRelatorios = await pegar('/api/relatorio/lista?mes=' + mes);
  verificar('Lista de relatorios responde 200', listaRelatorios.status === 200,
    'veio ' + listaRelatorios.status);
  verificar('Lista devolve array emissoes',
    listaRelatorios.corpo && Array.isArray(listaRelatorios.corpo.emissoes));

  // ==========================================================================
  // 5. CORRECAO DO RE_MES — o teste central da Etapa 6
  // ==========================================================================
  console.log('\nCorrecao do RE_MES');

  const mesInvalido13 = await pegar('/api/calculo/periodo?colaboradorId=1&mes=2026-13');
  verificar('mes=2026-13 devolve 400',
    mesInvalido13.status === 400,
    'veio ' + mesInvalido13.status + ' ' + JSON.stringify(mesInvalido13.corpo).slice(0, 120));
  verificar('mes=2026-13 devolve codigo DADOS_INVALIDOS',
    mesInvalido13.corpo && mesInvalido13.corpo.erro === 'DADOS_INVALIDOS',
    mesInvalido13.corpo ? mesInvalido13.corpo.erro : 'sem corpo');

  const mesInvalido00 = await pegar('/api/calculo/periodo?colaboradorId=1&mes=2026-00');
  verificar('mes=2026-00 devolve 400', mesInvalido00.status === 400,
    'veio ' + mesInvalido00.status);

  const mesInvalido99 = await pegar('/api/calculo/periodo?colaboradorId=1&mes=2026-99');
  verificar('mes=2026-99 devolve 400', mesInvalido99.status === 400,
    'veio ' + mesInvalido99.status);

  const mesFormatoRuim = await pegar('/api/calculo/periodo?colaboradorId=1&mes=2026-1');
  verificar('mes=2026-1 (formato errado) devolve 400', mesFormatoRuim.status === 400,
    'veio ' + mesFormatoRuim.status);

  const mesValido12 = await pegar('/api/calculo/periodo?colaboradorId=1&mes=2026-12');
  verificar('mes=2026-12 devolve 200', mesValido12.status === 200,
    'veio ' + mesValido12.status + ' ' + JSON.stringify(mesValido12.corpo).slice(0, 120));
  verificar('mes=2026-12 traz 31 dias',
    mesValido12.corpo &&
    mesValido12.corpo.intervalo &&
    mesValido12.corpo.intervalo.dias === 31,
    mesValido12.corpo && mesValido12.corpo.intervalo
      ? 'dias ' + mesValido12.corpo.intervalo.dias : 'sem intervalo');

  const mesFevereiro = await pegar('/api/calculo/periodo?colaboradorId=1&mes=2026-02');
  verificar('mes=2026-02 devolve 200 com 28 dias',
    mesFevereiro.status === 200 &&
    mesFevereiro.corpo.intervalo.dias === 28,
    mesFevereiro.corpo && mesFevereiro.corpo.intervalo
      ? 'dias ' + mesFevereiro.corpo.intervalo.dias : 'sem intervalo');

  // ==========================================================================
  // 6. Regressao: as rotas de calculo continuam funcionando
  // ==========================================================================
  console.log('\nRegressao do calculo');

  verificar('Dia sem colaboradorId devolve 400',
    (await pegar('/api/calculo/dia')).status === 400);

  verificar('Dia com data invalida devolve 400',
    (await pegar('/api/calculo/dia?colaboradorId=1&data=2026-02-30')).status === 400);

  verificar('Dia com colaborador inexistente devolve 404',
    (await pegar('/api/calculo/dia?colaboradorId=9999&data=' + hoje)).status === 404);

  verificar('Periodo sem parametro devolve 400',
    (await pegar('/api/calculo/periodo?colaboradorId=1')).status === 400);

  verificar('Periodo com de e ate funciona',
    (await pegar('/api/calculo/periodo?colaboradorId=1&de=2026-11-01&ate=2026-11-05')).status === 200);

  // ==========================================================================
  // 7. Estrutura dos arquivos: contratos internos
  // ==========================================================================
  console.log('\nContratos internos do frontend');

  const apiTxt = jsApi.corpo._texto ? jsApi.corpo.conteudo : '';
  verificar('api.js expoe window.Api', apiTxt.includes('global.Api = Api'));
  verificar('api.js trata 401', apiTxt.includes('=== 401'));
  verificar('api.js tem baixarArquivo', apiTxt.includes('async function baixarArquivo'));

  const comp = await pegar('/js/componentes.js');
  const compTxt = comp.corpo._texto ? comp.corpo.conteudo : '';
  verificar('componentes.js expoe window.Componentes',
    compTxt.includes('global.Componentes = {'));
  verificar('componentes.js tem tabela', compTxt.includes('function tabela('));

  const rot = await pegar('/js/roteador.js');
  const rotTxt = rot.corpo._texto ? rot.corpo.conteudo : '';
  verificar('roteador.js expoe window.Roteador',
    rotTxt.includes('global.Roteador = {'));
  verificar('roteador.js suporta destruir',
    rotTxt.includes("typeof telaAtual.destruir === 'function'"));

  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error('\nFalha: ' + e.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});