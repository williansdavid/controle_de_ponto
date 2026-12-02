// ============================================================================
// Rotas da licenca
//
//   GET  /api/licenca/estado      estado atual (do cache, sem rede)
//   POST /api/licenca/consultar   forca uma consulta NOVA ao servidor
//
// ---------------------------------------------------------------------------
// POR QUE A CONSULTA FORCADA EXISTE
//
// O sistema guarda a resposta do servidor por 24h. Se o cliente instala, ve o
// aviso "sistema nao ativado" e o fornecedor cadastra o CNPJ logo depois, o
// cliente continuaria bloqueado ate o cache vencer — ate' 24 horas explicando
// que o problema e' dele, quando ja' foi resolvido.
//
// Medido: foi exatamente o que o dono relatou ao testar com um CNPJ nao
// cadastrado. A tela precisa de um botao "Consultar agora".
//
// ---------------------------------------------------------------------------
// SEGURANCA — POR QUE ESTA ROTA NAO E' UM VAZAMENTO
//
// 1. Ela so' CONSULTA. Nao aceita CNPJ no corpo: usa o que esta' no
//    licenca.ini. Nao ha como usar o servidor do cliente para sondar a base
//    de licencas de terceiros.
// 2. Ela e' ACESSIVEL SEM SESSAO. Precisa ser: a tela de login e' bloqueada
//    quando a licenca esta' negada, e o botao tem que funcionar justamente
//    nesse estado. Exigir sessao criaria um ciclo fechado.
// 3. Ela e' limitada a 1 consulta a cada 60 s por processo. Sem isso, um
//    script pode martelar o botao e consumir a cota do Supabase Free.
// 4. Ela nunca devolve o CNPJ por extenso, nem a chave, nem a URL.
// ============================================================================

const cnpjUtil = require('../licenca/cnpj.js');
const licenca = require('../licenca/middleware.js');

const INTERVALO_MINIMO_MS = 60 * 1000;

function responder(res, status, corpo) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  // A resposta depende da hora (o intervalo minimo), entao nao pode ser
  // cacheada por navegador nem por proxy.
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(corpo));
}

function registrarRotasLicenca(roteador, obterBanco, raizInstalacao) {
  const raiz = raizInstalacao;

  let ultimaConsulta = 0;

  // --------------------------------------------------------------------------
  // GET /api/licenca/estado
  //
  // Le' o estado em memoria. Nao toca na rede. O front usa isto no carregamento
  // para decidir se mostra a faixa de aviso.
  // --------------------------------------------------------------------------
  roteador.get('/api/licenca/estado', async (req, res) => {
    try {
      let e = licenca.estado();
      if (!e) {
        // ainda nao carregou (primeiros instantes do boot)
        e = await licenca.atualizar(obterBanco(), raiz);
      }

      responder(res, 200, {
        ok: true,
        estado: e.estado,
        bloqueia: Boolean(e.bloqueia),
        mensagem: require('../licenca/cliente-supabase.js').mensagemEstado(e),
        motivo: e.motivo || null,
        consultadoEm: e.consultadoEm || null,
      });
    } catch (erro) {
      console.error('[licenca/estado] falha:', erro && erro.message);
      // Uma falha ao LER o estado nao pode virar bloqueio: quem decide
      // bloquear e' bloquearAdministracao(), nao uma excecao aqui.
      responder(res, 200, {
        ok: true,
        estado: 'offline',
        bloqueia: false,
        mensagem: 'Nao foi possivel ler o estado da licenca agora.',
        motivo: null,
        consultadoEm: null,
      });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/licenca/consultar
  //
  // Forca consulta nova ao Supabase, ignorando o cache de 24h.
  // --------------------------------------------------------------------------
  roteador.post('/api/licenca/consultar', async (req, res) => {
    const agora = Date.now();
    const desde = agora - ultimaConsulta;

    if (desde < INTERVALO_MINIMO_MS) {
      const faltam = Math.ceil((INTERVALO_MINIMO_MS - desde) / 1000);
      responder(res, 429, {
        ok: false,
        erro: 'AGUARDE',
        mensagem: 'Aguarde ' + faltam + ' segundo(s) antes de consultar de novo.',
        esperarSegundos: faltam,
      });
      return;
    }

    ultimaConsulta = agora;

    try {
      const e = await licenca.atualizar(obterBanco(), raiz, { forcar: true });
      const lic = require('../licenca/cliente-supabase.js');

      responder(res, 200, {
        ok: true,
        estado: e.estado,
        bloqueia: Boolean(e.bloqueia),
        mensagem: lic.mensagemEstado(e),
        motivo: e.motivo || null,
        razaoSocial: e.razaoSocial || null,
        consultadoEm: e.consultadoEm || new Date().toISOString(),
      });
    } catch (erro) {
      console.error('[licenca/consultar] falha:', erro && erro.message);
      responder(res, 200, {
        ok: true,
        estado: 'offline',
        bloqueia: false,
        mensagem: 'Nao foi possivel falar com o servidor de licenca agora. ' +
          'O sistema continua funcionando e a conferencia sera repetida.',
        motivo: null,
        consultadoEm: new Date().toISOString(),
      });
    }
  });
}

module.exports = { registrarRotasLicenca, INTERVALO_MINIMO_MS };
