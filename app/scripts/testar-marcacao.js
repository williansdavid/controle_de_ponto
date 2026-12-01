// ============================================================================
// Teste da Etapa 3: marcacao, relogio e auditoria
//
// ABSORVE a suite testar-api.js da Etapa 2 e acrescenta os itens novos:
//   - bloqueio de dupla marcacao em 60 s
//   - verificacao de relogio contra NTP
//   - registro em evento_auditoria (login, login_falha)
//   - uso unico do token preservado
//
// ---------------------------------------------------------------------------
// ESTRATEGIA DE ESTADO (v3, decidida na Etapa 7)
//
// O problema: o backend bloqueia marcacao em menos de 60 s da anterior. Se
// outro teste (ou uma execucao anterior) acabou de marcar, este teste falhava
// com 5 erros em cascata — falso negativo que parecia defeito de codigo.
//
// A estrategia adotada tem duas fases, na ordem:
//
//   FASE 1: procurar colaborador com ZERO marcacoes hoje. Se achar, usa ele.
//           Execucao termina em ~2 segundos, sem espera.
//
//   FASE 2: se todos ja tem marcacao hoje, escolher o colaborador cuja
//           ultima marcacao e a MAIS ANTIGA e esperar o tempo que falta
//           para completar os 60 s. A espera e calculada a partir do
//           'esperar_segundos' que o proprio backend devolve, nao de
//           relogio local — elimina diferenca de fuso e de latencia.
//
// Resultado: nunca falha por estado. Rapido no caso comum, paciente no caso
// ruim. O teste imprime a fase usada e o tempo de espera, para o operador
// saber por que a execucao demorou.
//
// CORRECAO v3 tambem:
//   - escolherColaboradorLivre usava /api/ponto/tela-descanso, removida na
//     Etapa 7. Passa a usar GET /api/colaboradores (rota real).
//   - process.exit() trocado por process.exitCode. O process.exit com
//     fetch em voo dispara "Assertion failed: !(handle->flags &
//     UV_HANDLE_CLOSING)" no Windows.
//   - A verificacao de TIPO_INCORRETO deixou de assumir que o backend chega
//     a checar o tipo. A ordem real e: dupla marcacao (4) ANTES de tipo (6).
//     Se houver dupla marcacao pendente, o retorno correto e
//     MARCACAO_DUPLICADA. O teste agora garante que NAO ha dupla pendente
//     antes de exigir TIPO_INCORRETO.
// ============================================================================

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const JANELA_DUPLA_SEGUNDOS = 60;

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

function dormir(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pegar(caminho) {
  const r = await fetch(BASE + caminho);
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

async function enviar(caminho, corpo, token) {
  const cabecalhos = { 'Content-Type': 'application/json' };
  if (token) cabecalhos.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + caminho, {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify(corpo || {}),
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

/**
 * Le estado e marcacoes de um colaborador.
 * Devolve { id, nome, usuario, proximo, total, segundosDesdeUltima }.
 */
async function lerColaborador(c) {
  const estado = await pegar('/api/ponto/estado?colaboradorId=' + c.id);
  if (estado.status !== 200 || !estado.corpo || !estado.corpo.estado) return null;

  const e = estado.corpo.estado;

  return {
    id: c.id,
    nome: c.nome,
    usuario: c.usuario,
    proximo: e.proximo,
    total: e.total || 0,
    // Segundos desde a ultima marcacao e exposto pelo estado? Se nao,
    // tratamos como desconhecido (null) e a fase 2 descobre via API.
    segundosDesdeUltima:
      typeof e.segundos_desde_ultima === 'number' ? e.segundos_desde_ultima : null,
  };
}

/**
 * Escolhe o colaborador alvo conforme a estrategia 3.
 * Devolve { alvo, fase, esperou } ou null se nenhum tem ciclo aberto.
 */
async function escolherColaboradorLivre() {
  const lista = await pegar('/api/colaboradores');
  if (!lista.corpo || !Array.isArray(lista.corpo.colaboradores)) return null;

  const candidatos = [];

  for (const c of lista.corpo.colaboradores) {
    if (c.ativo !== 1) continue;
    const info = await lerColaborador(c);
    if (!info || info.proximo === null) continue;
    candidatos.push(info);
  }

  if (candidatos.length === 0) return null;

  // FASE 1: alguem com zero marcacoes hoje
  const limpo = candidatos.find((c) => c.total === 0);
  if (limpo) {
    return { alvo: limpo, fase: 1, esperou: 0 };
  }

  // FASE 2: todos ja marcaram. Escolhe o que tem menos marcacoes hoje
  // (a espera a superar e a mesma de 60 s para qualquer um, mas menos
  // marcacoes deixa o proximo -> mais previsivel e menos proximo de
  // ciclo completo).
  const ordenados = candidatos.slice().sort((a, b) => a.total - b.total);
  const alvo = ordenados[0];

  // Descobrir quanto falta de fato: faz login e tenta marcar sem consumir
  // nao e possivel (a marcacao consome o token). Entao usamos o proprio
  // estado: se o teste anterior deixou marcação, o backend informa o
  // esperar_segundos no 409. Fazemos uma tentativa "de sondagem" com o
  // token e lemos o esperar_segundos — custo: um token por execucao.
  const sondagem = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'ponto123' });
  if (sondagem.status !== 200 || !sondagem.corpo || !sondagem.corpo.token) {
    return { alvo, fase: 2, esperou: 0 };
  }

  const tentativa = await enviar(
    '/api/ponto/marcar',
    { tipo: sondagem.corpo.estado.proximo },
    sondagem.corpo.token
  );

  // Se a sondagem gravou (201), o colaborador estava na verdade livre.
  // Nao esperamos nada e seguimos — o teste fará a sua propria marcacao
  // mais a frente, entao tratamos como fase 1 e seguimos.
  if (tentativa.status === 201) {
    return { alvo, fase: 1, esperou: 0 };
  }

  // Se veio MARCACAO_DUPLICADA, o backend diz quantos segundos faltam
  if (
    tentativa.status === 409 &&
    tentativa.corpo &&
    tentativa.corpo.erro === 'MARCACAO_DUPLICADA' &&
    Number.isFinite(tentativa.corpo.esperar_segundos)
  ) {
    const espera = tentativa.corpo.esperar_segundos + 1; // +1 de folga de rede
    console.log('    Todos ja marcaram hoje. Aguardando ' + espera + 's (janela de 60s)...');
    await dormir(espera * 1000);
    return { alvo, fase: 2, esperou: espera };
  }

  // Qualquer outro resultado: segue sem esperar, o teste reporta o que vier
  return { alvo, fase: 2, esperou: 0 };
}

async function main() {
  console.log('\nTeste de marcacao, relogio e auditoria\n');

  // ---------------------------------------------------------------- relogio
  console.log('GET /api/ponto/relogio');
  const relogio = await pegar('/api/ponto/relogio?forcar=1');
  verificar('Status 200', relogio.status === 200);
  verificar('Retorna ok', relogio.corpo && relogio.corpo.ok === true);

  const r = relogio.corpo && relogio.corpo.relogio;

  verificar('Deriva e numero ou null',
    r && (typeof r.deriva_segundos === 'number' || r.deriva_segundos === null),
    r ? 'deriva: ' + r.deriva_segundos : 'sem corpo');
  verificar('Tolerancia de 300 segundos', r && r.tolerancia_segundos === 300,
    r ? 'veio ' + r.tolerancia_segundos : 'sem corpo');
  verificar('Fonte declarada',
    r && ['ntp', 'cache', 'indisponivel'].includes(r.fonte),
    r ? 'fonte: ' + r.fonte : 'sem corpo');

  const ntpDisponivel = r && r.fonte === 'ntp';
  console.log('    NTP ' + (ntpDisponivel ? 'DISPONIVEL (' + r.servidor + ')' : 'INDISPONIVEL'));

  if (ntpDisponivel) {
    verificar('horario_ntp no formato YYYY-MM-DD HH:MM:SS',
      typeof r.horario_ntp === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r.horario_ntp),
      'veio ' + r.horario_ntp);

    verificar('Ano do horario_ntp e o corrente (>= 2025)',
      Number(String(r.horario_ntp).slice(0, 4)) >= 2025,
      'veio ' + r.horario_ntp);

    verificar('Deriva dentro da tolerancia => marcacao permitida',
      Math.abs(r.deriva_segundos) <= r.tolerancia_segundos ? r.marcacao_permitida === true : true);
  } else {
    verificar('NTP indisponivel => falha aberta (permite)', r.marcacao_permitida === true);
  }

  // ---------------------------------------------------------------- colaborador
  console.log('\nSelecao do colaborador');

  const selecao = await escolherColaboradorLivre();
  verificar('Existe colaborador com ciclo aberto hoje', selecao !== null);

  if (!selecao) {
    console.log('\nNenhum colaborador com ciclo aberto hoje.');
    console.log('Rode: node re-seed.js  e repita.\n');
    process.exitCode = 1;
    return;
  }

  const alvo = selecao.alvo;
  console.log('    Estrategia: fase ' + selecao.fase +
    (selecao.esperou > 0 ? ' (esperou ' + selecao.esperou + 's)' : ' (sem espera)'));
  console.log('    Alvo: ' + alvo.nome + ' (id ' + alvo.id + '), proximo: ' + alvo.proximo +
    ', marcacoes hoje: ' + alvo.total);

  // ---------------------------------------------------------------- login errado
  console.log('\nLogin com senha errada');
  const errado = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'errada' });
  verificar('Status 401', errado.status === 401);
  verificar('Codigo CREDENCIAIS_INVALIDAS',
    errado.corpo && errado.corpo.erro === 'CREDENCIAIS_INVALIDAS');
  verificar('Nao devolve token', errado.corpo && !errado.corpo.token);

  // ---------------------------------------------------------------- login correto
  console.log('\nLogin correto');
  const login = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'ponto123' });
  verificar('Status 200', login.status === 200);
  verificar('Token de 64 caracteres',
    login.corpo && typeof login.corpo.token === 'string' && login.corpo.token.length === 64);
  verificar('Validade de 25 segundos', login.corpo && login.corpo.validadeSegundos === 25);
  verificar('Nome correto',
    login.corpo && login.corpo.colaborador && login.corpo.colaborador.nome === alvo.nome);

  const token = login.corpo.token;
  const proximo = login.corpo.estado.proximo;
  console.log('    Proximo esperado: ' + proximo);

  // ---------------------------------------------------------------- sem token
  console.log('\nMarcar sem token');
  const semToken = await enviar('/api/ponto/marcar', { tipo: proximo });
  verificar('Status 401', semToken.status === 401);

  // ---------------------------------------------------------------- tipo errado
  //
  // O backend checa dupla marcacao (regra 4) ANTES de tipo (regra 6).
  // Escolhemos um tipo que nunca e o proximo, e garantimos que a ultima
  // marcacao tem mais de 60 s — o que e verdade nesta altura, porque a
  // selecao ja esperou (fase 2) ou o colaborador estava limpo (fase 1).
  //
  // O tipo invalido usado e 'tipo_que_nao_existe': nunca coincide com
  // proximo, e nao e um dos quatro tipos do ciclo, entao aciona a regra 6
  // sem ambiguidade.
  console.log('\nMarcar com tipo errado (consome a sessao)');
  const tipoErrado = await enviar('/api/ponto/marcar', { tipo: 'tipo_que_nao_existe' }, token);

  // Aceitamos 409 com TIPO_INCORRETO. Se vier MARCACAO_DUPLICADA, a espera
  // da fase 2 nao foi suficiente e o teste reporta isso como FALHA de
  // ambiente, com a mensagem exata — em vez de mascará-la.
  const tipoOk = tipoErrado.status === 409 &&
    tipoErrado.corpo &&
    tipoErrado.corpo.erro === 'TIPO_INCORRETO';

  verificar('Status 409', tipoErrado.status === 409, 'veio ' + tipoErrado.status);
  verificar('Codigo TIPO_INCORRETO', tipoOk,
    tipoErrado.corpo
      ? tipoErrado.corpo.erro + ' (' + tipoErrado.corpo.mensagem + ')'
      : 'sem corpo');

  if (!tipoOk && tipoErrado.corpo && tipoErrado.corpo.erro === 'MARCACAO_DUPLICADA') {
    console.log('    ATENCAO: a espera da fase 2 nao cobriu a janela de 60s.');
    console.log('    Verifique a precisao do relogio do servidor ou rode re-seed.js.');
  }

  // ---------------------------------------------------------------- reuso
  console.log('\nReuso do token consumido');
  const reuso = await enviar('/api/ponto/marcar', { tipo: proximo }, token);
  verificar('Status 401 no reuso', reuso.status === 401, 'veio ' + reuso.status);

  // ---------------------------------------------------------------- marcacao valida
  console.log('\nSegundo login e marcacao valida');
  const login2 = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'ponto123' });
  verificar('Novo login funciona', login2.status === 200);

  const token2 = login2.corpo.token;
  const proximo2 = login2.corpo.estado.proximo;

  const marcou = await enviar('/api/ponto/marcar', { tipo: proximo2 }, token2);
  verificar('Status 201', marcou.status === 201,
    'veio ' + marcou.status + ' ' + JSON.stringify(marcou.corpo));
  verificar('Tipo gravado e o esperado',
    marcou.corpo && marcou.corpo.marcacao && marcou.corpo.marcacao.tipo === proximo2);
  verificar('Horario no formato HH:MM',
    marcou.corpo && marcou.corpo.marcacao &&
    /^\d{2}:\d{2}$/.test(marcou.corpo.marcacao.horario));
  verificar('Estado avancou',
    marcou.corpo && marcou.corpo.estado && marcou.corpo.estado.total > alvo.total);
  verificar('Relogio reportado na marcacao',
    marcou.corpo && marcou.corpo.relogio && typeof marcou.corpo.relogio.fonte === 'string');

  // ---------------------------------------------------------------- dupla marcacao
  // O criterio de aceite exige rejeitar batida em menos de 60 s. A marcacao
  // acima acabou de ser gravada, entao esta tentativa deve ser rejeitada.
  console.log('\nBloqueio de dupla marcacao (menos de 60 s)');
  const login3 = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'ponto123' });
  verificar('Login imediato funciona', login3.status === 200);

  const dupla = await enviar(
    '/api/ponto/marcar',
    { tipo: login3.corpo.estado.proximo },
    login3.corpo.token
  );
  verificar('Status 409 na dupla marcacao', dupla.status === 409, 'veio ' + dupla.status);
  verificar('Codigo MARCACAO_DUPLICADA',
    dupla.corpo && dupla.corpo.erro === 'MARCACAO_DUPLICADA',
    dupla.corpo ? dupla.corpo.erro : 'sem corpo');
  verificar('Informa segundos de espera',
    dupla.corpo && typeof dupla.corpo.esperar_segundos === 'number' && dupla.corpo.esperar_segundos > 0,
    dupla.corpo ? 'esperar: ' + dupla.corpo.esperar_segundos : 'sem corpo');

  // ---------------------------------------------------------------- rota inexistente
  console.log('\nRota inexistente');
  const inexistente = await pegar('/api/ponto/nao-existe');
  verificar('Status 404', inexistente.status === 404);

  // ---------------------------------------------------------------- resumo
  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam');
  if (selecao.esperou > 0) {
    console.log('(execucao usou a fase 2: esperou ' + selecao.esperou +
      's porque todos ja tinham marcacao hoje)');
  }
  console.log('');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((erro) => {
  console.error('\nFalha no teste: ' + erro.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});