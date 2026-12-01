// ============================================================================
// Teste de ponta a ponta da API de ponto
// Requer o servidor rodando em http://127.0.0.1:3000
//
// Escolhe DINAMICAMENTE um colaborador com ciclo aberto hoje, para nao
// depender de qual dia o teste roda nem do estado deixado por rodadas
// anteriores.
//
// ---------------------------------------------------------------------------
// CORRECAO v4 (Etapa 8.5, 06/11/2026)
//
// 1. JANELA DE 60 SEGUNDOS NA ESCOLHA DO ALVO. A v3 escolhia o primeiro
//    colaborador com ciclo aberto, sem olhar quando foi a ultima marcacao.
//    Quando outra suite (testar-marcacao.js, testar-frontend-marcacao.js)
//    tinha acabado de marcar, este teste recebia 409 MARCACAO_DUPLICADA no
//    passo 8 e falhava em 4 verificacoes como efeito em cascata.
//
//    Nao era defeito do backend: a marcacao estava corretamente recusada.
//    Era acoplamento entre suites por estado compartilhado no banco.
//
//    CORRECAO: escolherColaboradorLivre agora descarta quem marcou nos
//    ultimos 62 segundos (60 da janela + 2 de folga de rede), exatamente o
//    mesmo criterio que testar-frontend-marcacao.js ja usa.
//
// 2. TIPO ERRADO DINAMICO (aplicado na v3.1). A versao anterior mandava
//    'saida' fixo como tipo errado. Quando o proximo real era 'saida' (fim
//    de jornada), a marcacao era aceita com 201 em vez de recusada com 409,
//    e duas verificacoes falhavam sem haver defeito algum. Agora o tipo
//    enviado e escolhido para ser DIFERENTE do proximo.
//
// 3. As duas verificacoes orfas que a v3.1 deixou (testando a variavel
//    antiga tipoErrado, ja renomeada) foram removidas. Era a causa dos
//    "veio undefined" na execucao anterior.
// ---------------------------------------------------------------------------
//
// CORRECAO v3 (Etapa 7):
//   - A rota GET /api/ponto/tela-descanso foi REMOVIDA do backend porque
//     devolvia nomes de colaboradores sem autenticacao.
//   - A v2 tentou substituir por /api/admin/colaboradores, que NAO EXISTE.
//     Confirmado por inspecao: o backend registra /api/colaboradores.
//   - process.exit() trocado por process.exitCode em todos os pontos de
//     saida. O process.exit com fetch em voo dispara
//     "Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)" no Windows,
//     porque o libuv nao consegue fechar os sockets keep-alive do undici.
//     Com exitCode, o Node fecha os handles e sai com o codigo correto.
//
// Uso: node testar-api.js
// ============================================================================

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

/** Janela de dupla marcacao do backend, em segundos.                    */
const JANELA_DUPLA_MARCACAO = 60;

/** Folga de rede somada a janela ao descartar um alvo recente.          */
const FOLGA_SEGUNDOS = 2;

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
 * Estimativa de quantos segundos se passaram desde um horario 'HH:MM'.
 * Usado apenas para descartar alvos que marcaram recentemente.
 * Devolve null quando o formato nao bate.
 */
function segundosDesde(horarioHm) {
  if (typeof horarioHm !== 'string') return null;

  const m = /^(\d{2}):(\d{2})$/.exec(horarioHm);
  if (!m) return null;

  const agora = new Date();
  const alvo = new Date(
    agora.getFullYear(), agora.getMonth(), agora.getDate(),
    Number(m[1]), Number(m[2]), 0
  );

  const diff = Math.round((agora.getTime() - alvo.getTime()) / 1000);
  return diff < 0 ? diff + 86400 : diff;
}

/**
 * Descobre um colaborador cujo ciclo de hoje ainda esta aberto E que nao
 * marcou nos ultimos 60 segundos.
 *
 * A segunda condicao evita 409 MARCACAO_DUPLICADA no passo 8 quando outra
 * suite acabou de marcar para o mesmo colaborador.
 */
async function escolherColaboradorLivre() {
  const lista = await pegar('/api/colaboradores');
  if (!lista.corpo || !Array.isArray(lista.corpo.colaboradores)) return null;

  const descartados = [];

  for (const c of lista.corpo.colaboradores) {
    if (c.ativo !== 1) continue;

    const estado = await pegar('/api/ponto/estado?colaboradorId=' + c.id);
    if (estado.status !== 200 || !estado.corpo || !estado.corpo.estado) continue;

    const dia = estado.corpo.estado;

    if (dia.proximo === null) {
      descartados.push(c.nome + ': ciclo completo');
      continue;
    }

    // Ultima marcacao dentro da janela de dupla marcacao?
    const ultima = Array.isArray(dia.marcacoes) && dia.marcacoes.length > 0
      ? dia.marcacoes[dia.marcacoes.length - 1]
      : null;

    const segundos = ultima && ultima.horario ? segundosDesde(ultima.horario) : null;

    if (segundos !== null && segundos >= 0 &&
        segundos < JANELA_DUPLA_MARCACAO + FOLGA_SEGUNDOS) {
      descartados.push(c.nome + ': marcou ha ' + segundos + 's');
      continue;
    }

    return { id: c.id, nome: c.nome, usuario: c.usuario, proximo: dia.proximo };
  }

  if (descartados.length > 0) {
    console.log('    Descartados: ' + descartados.join(' | '));
  }

  return null;
}

async function main() {
  console.log('\nTeste da API de ponto\n');

  // ==========================================================================
  // 1) Listagem de colaboradores
  // ==========================================================================
  console.log('Listagem de colaboradores');
  const lista = await pegar('/api/colaboradores');

  verificar('Status 200', lista.status === 200, 'veio ' + lista.status);
  verificar('Retorna ok', lista.corpo && lista.corpo.ok === true);
  verificar('Lista 6 colaboradores',
    lista.corpo && Array.isArray(lista.corpo.colaboradores) &&
    lista.corpo.colaboradores.length === 6,
    lista.corpo && Array.isArray(lista.corpo.colaboradores)
      ? 'veio ' + lista.corpo.colaboradores.length : 'sem corpo');
  verificar('Nao expoe senha_hash',
    lista.corpo && Array.isArray(lista.corpo.colaboradores) &&
    lista.corpo.colaboradores.every((c) => !('senha_hash' in c)));
  verificar('Todos tem usuario preenchido',
    lista.corpo && Array.isArray(lista.corpo.colaboradores) &&
    lista.corpo.colaboradores.every((c) =>
      typeof c.usuario === 'string' && c.usuario.length > 0));

  // ==========================================================================
  // 1b) A rota removida nao existe mais
  // ==========================================================================
  console.log('\nRota removida na Etapa 7');
  const descanso = await pegar('/api/ponto/tela-descanso');
  verificar('tela-descanso devolve 404', descanso.status === 404, 'veio ' + descanso.status);

  // ==========================================================================
  // 2) Escolha do colaborador com ciclo aberto e sem marcacao recente
  // ==========================================================================
  console.log('\nSelecao do colaborador');
  const alvo = await escolherColaboradorLivre();
  verificar('Existe colaborador com ciclo aberto hoje', alvo !== null);

  if (!alvo) {
    console.log('\nNenhum colaborador disponivel para o teste.');
    console.log('Todos completaram o ciclo ou marcaram nos ultimos 60 segundos.');
    console.log('\nAguarde 60 segundos e rode de novo, ou:');
    console.log('  node re-seed.js\n');
    process.exitCode = 1;
    return;
  }

  console.log('    Alvo: ' + alvo.nome + ' (id ' + alvo.id + '), proximo: ' + alvo.proximo);

  // ==========================================================================
  // 3) Senha errada
  // ==========================================================================
  console.log('\nLogin com senha errada');
  const errado = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'errada' });
  verificar('Status 401', errado.status === 401);
  verificar('Codigo CREDENCIAIS_INVALIDAS',
    errado.corpo && errado.corpo.erro === 'CREDENCIAIS_INVALIDAS');
  verificar('Nao devolve token', errado.corpo && !errado.corpo.token);

  // ==========================================================================
  // 4) Login correto
  // ==========================================================================
  console.log('\nLogin correto');
  const login = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'ponto123' });
  verificar('Status 200', login.status === 200, 'veio ' + login.status);
  verificar('Devolve token de 64 caracteres',
    login.corpo && typeof login.corpo.token === 'string' && login.corpo.token.length === 64);
  verificar('Validade de 25 segundos', login.corpo && login.corpo.validadeSegundos === 25);
  verificar('Devolve o nome correto',
    login.corpo && login.corpo.colaborador && login.corpo.colaborador.nome === alvo.nome);
  verificar('Devolve o estado do dia',
    login.corpo && login.corpo.estado && typeof login.corpo.estado.proximo === 'string');

  const token = login.corpo.token;
  const proximo = login.corpo.estado.proximo;
  console.log('    Proximo esperado: ' + proximo);

  // ==========================================================================
  // 4b) Login por usuario (Etapa 7) no mesmo colaborador
  // ==========================================================================
  console.log('\nLogin por usuario (Etapa 7)');
  const loginUsuario = await enviar('/api/ponto/login', {
    usuario: alvo.usuario,
    senha: 'ponto123',
  });
  verificar('Login por usuario devolve 200', loginUsuario.status === 200,
    'veio ' + loginUsuario.status);
  verificar('Mesmo colaborador nos dois modos',
    loginUsuario.corpo && loginUsuario.corpo.colaborador &&
    loginUsuario.corpo.colaborador.id === alvo.id);

  // ==========================================================================
  // 5) Marcar sem token
  // ==========================================================================
  console.log('\nMarcar sem token');
  const semToken = await enviar('/api/ponto/marcar', { tipo: proximo });
  verificar('Status 401', semToken.status === 401);

  // ==========================================================================
  // 6) Marcar com tipo errado (consome o token)
  //
  // O tipo enviado precisa ser DIFERENTE do proximo real. A versao anterior
  // mandava 'saida' fixo, e quando o proximo era justamente 'saida' (fim de
  // jornada), a marcacao era aceita com 201 em vez de recusada com 409.
  // ==========================================================================
  console.log('\nMarcar com tipo errado');

  const TIPOS = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];
  const tipoErrado = TIPOS.find((t) => t !== proximo) || 'entrada';

  const respostaTipoErrado = await enviar('/api/ponto/marcar', { tipo: tipoErrado }, token);

  verificar('Status 409', respostaTipoErrado.status === 409,
    'veio ' + respostaTipoErrado.status + ' (enviado: ' + tipoErrado +
    ', esperado: ' + proximo + ')');
  verificar('Codigo TIPO_INCORRETO',
    respostaTipoErrado.corpo && respostaTipoErrado.corpo.erro === 'TIPO_INCORRETO');

  // ==========================================================================
  // 7) Reuso do token consumido
  // ==========================================================================
  console.log('\nReuso do token consumido');
  const reuso = await enviar('/api/ponto/marcar', { tipo: proximo }, token);
  verificar('Status 401 no reuso', reuso.status === 401, 'veio ' + reuso.status);

  // ==========================================================================
  // 8) Novo login e marcacao correta
  // ==========================================================================
  console.log('\nSegundo login e marcacao correta');
  const login2 = await enviar('/api/ponto/login', { colaboradorId: alvo.id, senha: 'ponto123' });
  verificar('Novo login funciona', login2.status === 200);

  if (login2.status !== 200) {
    console.log('\nO segundo login falhou; o restante depende dele.');
    console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
    process.exitCode = 1;
    return;
  }

  const token2 = login2.corpo.token;
  const proximo2 = login2.corpo.estado.proximo;

  // Guarda defensiva: se o ciclo fechou entre a escolha e este ponto,
  // nao ha o que marcar. Isso nao deveria acontecer (so este teste marca
  // este colaborador), mas falhar com mensagem clara e melhor do que
  // enviar tipo null e receber 409 confuso.
  if (!proximo2) {
    console.log('    ATENCAO: o ciclo do alvo fechou durante o teste.');
    console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
    process.exitCode = 1;
    return;
  }

  const marcou = await enviar('/api/ponto/marcar', { tipo: proximo2 }, token2);
  verificar('Status 201', marcou.status === 201,
    'veio ' + marcou.status + ' ' + JSON.stringify(marcou.corpo));
  verificar('Tipo gravado e o esperado',
    marcou.corpo && marcou.corpo.marcacao && marcou.corpo.marcacao.tipo === proximo2);
  verificar('Horario no formato HH:MM', marcou.corpo && marcou.corpo.marcacao &&
    /^\d{2}:\d{2}$/.test(marcou.corpo.marcacao.horario));
  verificar('Estado avancou',
    marcou.corpo && marcou.corpo.estado && marcou.corpo.estado.total > 0);

  // ==========================================================================
  // 9) Rota inexistente
  // ==========================================================================
  console.log('\nRota inexistente');
  const inexistente = await pegar('/api/ponto/nao-existe');
  verificar('Status 404', inexistente.status === 404);

  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((erro) => {
  console.error('\nFalha no teste: ' + erro.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});