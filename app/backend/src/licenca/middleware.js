// ============================================================================
// Middleware de licenca
//
// O QUE ELE BLOQUEIA: as rotas ADMINISTRATIVAS.
// O QUE ELE NUNCA PODE BLOQUEAR: a marcacao de ponto.
//
// Portaria MTP 671/2021, art. 74, incisos I e IV: o registro de ponto nao
// pode depender de nada alem do proprio sistema. Uma licenca vencida nao
// autoriza parar a marcacao de um trabalhador. Por isso este arquivo e'
// importado APENAS pelas rotas administrativas — e ha' um teste que falha se
// alguem o ligar numa rota de ponto.
//
// ---------------------------------------------------------------------------
// ESTADO EM MEMORIA
// ---------------------------------------------------------------------------
// A consulta acontece no boot e a cada 24h. As rotas NAO consultam o servidor
// a cada requisicao: uma tela administrativa faz varias chamadas seguidas, e
// cada uma pagaria o custo de rede. O middleware le' um valor em memoria,
// atualizado por atualizar().
//
// Se o estado ainda nao foi carregado (primeiros milissegundos do boot), o
// middleware carrega na hora, uma vez.
// ============================================================================

const lic = require('./cliente-supabase.js');
const conf = require('./configuracao.js');

let estadoAtual = null;
let carregando = null;

/**
 * Consulta o estado e guarda em memoria. Chamado no boot e pelo intervalo
 * de 24h. Nunca lanca: falha de rede vira estado 'offline'.
 */
async function atualizar(banco, raiz, opcoes = {}) {
  // forcar=true ignora o cache de 24h: e' o que o botao "Consultar agora" usa
  // quando o fornecedor acabou de cadastrar o CNPJ e o cliente nao pode
  // esperar ate' amanha.
  if (carregando && !opcoes.forcar) return carregando;

  carregando = (async () => {
    try {
      const c = conf.ler(raiz);
      const r = await lic.consultar(
        banco,
        { url: c.url, chave: c.chave, cnpj: c.cnpj },
        opcoes.forcar ? { forcar: true } : {}
      );
      estadoAtual = { ...r, cnpj: c.cnpj, consultadoEm: new Date().toISOString() };
      return estadoAtual;
    } catch (erro) {
      estadoAtual = {
        estado: 'offline',
        origem: 'excecao',
        detalhe: erro && erro.message,
        bloqueia: false,
        consultadoEm: new Date().toISOString(),
      };
      return estadoAtual;
    } finally {
      carregando = null;
    }
  })();

  return carregando;
}

/** Estado em memoria, sem tocar na rede. null quando nada carregou ainda. */
function estado() {
  return estadoAtual;
}

/** So para teste: injeta um estado sem consultar nada. */
function definirEstadoParaTeste(e) {
  estadoAtual = e;
}

function responderBloqueado(res, resultado) {
  if (res.headersSent) return;
  res.statusCode = 402;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      ok: false,
      erro: 'LICENCA_BLOQUEADA',
      // A mensagem e' para o dono do sistema do cliente ler e saber a quem
      // ligar. Nunca cita detalhe tecnico.
      mensagem: lic.mensagemEstado(resultado),
      licenca: {
        estado: resultado.estado,
        motivo: resultado.motivo || null,
      },
    })
  );
}

/**
 * Fabrica do middleware.
 *
 * IMPORTANTE — a decisao de bloquear vem de bloquearAdministracao(), que e'
 * funcao pura e testada. Este middleware so' aplica a decisao.
 */
function exigirLicenca(obterBanco, raiz) {
  return async function (req, res, next) {
    if (!estadoAtual) {
      await atualizar(obterBanco(), raiz);
    }

    const e = estadoAtual || { estado: 'offline', bloqueia: false };

    if (!lic.bloquearAdministracao(e.estado)) {
      next();
      return;
    }

    responderBloqueado(res, e);
  };
}

/**
 * Liga a atualizacao periodica. Devolve o handle para o encerramento.
 *
 * 24h nao e' escolha estetica: o plano Free do Supabase pausa um projeto
 * apos 7 dias de baixa atividade. Uma consulta por dia mantem o projeto
 * acordado e custa uma requisicao.
 */
function iniciarAtualizacaoPeriodica(banco, raiz, intervaloMs = lic.CONSULTA_DIARIA_MS) {
  // Primeira consulta imediata, sem bloquear o boot.
  atualizar(banco, raiz).catch(() => {});

  const handle = setInterval(() => {
    atualizar(banco, raiz).catch(() => {});
  }, intervaloMs);

  if (typeof handle.unref === 'function') handle.unref();
  return handle;
}

module.exports = {
  atualizar,
  estado,
  exigirLicenca,
  iniciarAtualizacaoPeriodica,
  definirEstadoParaTeste,
};
