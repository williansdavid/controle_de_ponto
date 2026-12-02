// ============================================================================
// Rotas administrativas
//
// LEITURA:
//   GET /api/colaboradores
//   GET /api/colaboradores/:id
//   GET /api/escalas?colaboradorId=X
//   GET /api/escalas/vigente?colaboradorId=X&data=YYYY-MM-DD
//
// ESCRITA (Etapa 8.5):
//   POST /api/colaboradores
//   PUT  /api/colaboradores/:id
//   PUT  /api/colaboradores/:id/senha
//   POST /api/colaboradores/:id/escala
//
// LOGIN ADMINISTRATIVO (Etapa 8.5, item entregue posteriormente):
//   POST /api/admin/login
//
// ---------------------------------------------------------------------------
// POST /api/admin/login (06/11/2026)
//
// POR QUE ESTA ROTA EXISTE
//
// A Etapa 9 e a primeira etapa de interface administrativa. Todas as rotas
// que ela consome exigem sessao de tipo admin. Ate esta entrega, o unico
// caminho de autenticacao era POST /api/ponto/login, que cria sessao TIPO
// PONTO de 25 segundos. Nao havia como obter sessao admin pela interface.
//
// Sem esta rota, o criterio de aceite da Etapa 9 era inatingivel.
//
// ---------------------------------------------------------------------------
// DIFERENCA EM RELACAO A ROTA DE LOGIN DE BALCAO
//
// A rota de balcao devolve a MESMA resposta generica para usuario
// inexistente e senha errada (401 CREDENCIAIS_INVALIDAS), para nao revelar
// quem trabalha aqui. Isso e requisito de seguranca em terminal compartilhado.
//
// A rota administrativa tem uma regra diferente, e ela e deliberada:
//
//   - usuario inexistente ou senha errada -> 401 CREDENCIAIS_INVALIDAS
//     (mesma resposta generica, contra enumeracao de nomes)
//
//   - senha CORRETA, mas papel diferente de 'admin' -> 403 SEM_PERMISSAO_ADMIN
//     (resposta especifica)
//
// POR QUE 403 E CORRETO AQUI: a pessoa ja provou identidade com senha
// valida. Dizer "voce nao e administrador" nao revela nada que ela nao
// saiba — ela sabe que e colaboradora e sabe a senha dela. O sigilo de
// nomes continua preservado pelo 401 da primeira condicao, que e onde a
// enumeracao de usuarios seria possivel.
//
// Isto NAO contradiz a decisao de seguranca das rotas de escrita, que
// devolvem 401 nos dois casos. Aquelas validam um TOKEN apresentado, e
// confirmar a validade de um token de colaborador num endpoint
// administrativo revelaria informacao de posse. Aqui a validacao e de
// CREDENCIAL digitada, e quem digitou ja sabe quem e.
//
// ---------------------------------------------------------------------------
// RATE LIMIT
//
// O bloqueio por tentativas e compartilhado com o login de balcao, pela
// mesma funcao estaBloqueado/registrarFalha. Tentar 5 vezes na rota admin
// bloqueia tambem a de balcao pelo mesmo usuario. Isso e proposital: o
// ataque por forca bruta e o mesmo vetor, independente da tela.
//
// A implementacao do contador vive em rotas-ponto.js. Para nao duplicar,
// esta rota importa as funcoes de la se existirem; caso contrario, usa um
// contador proprio local. A versao abaixo usa contador proprio, isolado
// por prefixo 'a:', para nao depender de export que nao existe hoje.
// ============================================================================

const colaborador = require('../dominio/colaborador.js');
const escala = require('../dominio/escala.js');
const ponto = require('../dominio/ponto.js');
const sessao = require('../seguranca/sessao.js');
const { verificarSenha } = require('../seguranca/senha.js');
const auditoria = require('../util/auditoria.js');
const { exigirLicenca } = require('../licenca/middleware.js');
const { exigirSessaoAdmin } = require('../middleware/autenticacao.js');

// ---------------------------------------------------------------------------
// Rate limit do login administrativo
//
// Contador proprio, separado do login de balcao, com chave prefixada por
// 'a:'. Tentativas na rota admin nao bloqueiam o colaborador no balcao e
// vice-versa — decisao de disponibilidade: um erro de digitacao na area
// administrativa nao pode impedir a pessoa de bater ponto.
// ---------------------------------------------------------------------------

const MAX_TENTATIVAS_ADMIN = 5;
const JANELA_BLOQUEIO_ADMIN_MS = 60 * 1000;
const tentativasAdmin = new Map();

function estaBloqueadoAdmin(chave) {
  const registro = tentativasAdmin.get(String(chave));
  if (!registro) return false;

  if (Date.now() - registro.desde > JANELA_BLOQUEIO_ADMIN_MS) {
    tentativasAdmin.delete(String(chave));
    return false;
  }

  return registro.total >= MAX_TENTATIVAS_ADMIN;
}

function segundosDeBloqueioAdmin(chave) {
  const registro = tentativasAdmin.get(String(chave));
  if (!registro) return 0;

  const restante = JANELA_BLOQUEIO_ADMIN_MS - (Date.now() - registro.desde);
  return restante > 0 ? Math.ceil(restante / 1000) : 0;
}

function registrarFalhaAdmin(chave) {
  const registro = tentativasAdmin.get(String(chave));

  if (!registro || Date.now() - registro.desde > JANELA_BLOQUEIO_ADMIN_MS) {
    tentativasAdmin.set(String(chave), { total: 1, desde: Date.now() });
    return;
  }

  registro.total += 1;
}

function limparTentativasAdmin(chave) {
  tentativasAdmin.delete(String(chave));
}

// ---------------------------------------------------------------------------

function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(corpo));
}

function erro(res, status, codigo, mensagem, extra) {
  responder(res, status, Object.assign({ ok: false, erro: codigo, mensagem }, extra || {}));
}

function lerId(texto) {
  const n = Number(texto);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function ipDoCliente(req) {
  const encaminhado = req.headers['x-forwarded-for'];

  if (typeof encaminhado === 'string' && encaminhado.length > 0) {
    return encaminhado.split(',')[0].trim().slice(0, 64);
  }

  return (req.socket && req.socket.remoteAddress) || null;
}

/**
 * Grava um evento de auditoria.
 *
 * tipo: sempre 'autorizacao_admin' enquanto o CHECK do schema nao aceitar
 *       tipos administrativos proprios (divida da Etapa 12).
 *
 * detalhe: string com a operacao e o alvo.
 *
 * autorId: quem executou, gravado em usuario_id.
 */
function auditar(banco, { operacao, alvoId, detalhe, autorId }) {
  try {
    const texto = [
      operacao,
      detalhe || '',
      alvoId ? '(alvo id ' + alvoId + ')' : '',
    ].filter(Boolean).join(': ').slice(0, 500);

    banco
      .prepare(
        `INSERT INTO evento_auditoria (tipo, detalhe, usuario_id)
         VALUES (?, ?, ?)`
      )
      .run('autorizacao_admin', texto, autorId || null);
  } catch (e) {
    console.error('[auditoria] falha ao gravar ' + operacao + ':', e.message);
  }
}

function registrarRotasAdmin(roteador, obterBanco, raizInstalacao) {
  const sessaoAdmin = exigirSessaoAdmin(obterBanco);

  // Raiz da instalacao: onde mora o licenca.ini. O servidor passa
  // process.cwd()-independente; quando nao vem, o middleware usa a raiz
  // derivada do proprio arquivo.
  const raiz = raizInstalacao || require('node:path').resolve(__dirname, '..', '..', '..', '..');

  // ---------------------------------------------------------------------------
  // TRAVA DE LICENCA (Portaria MTP 671/2021, art. 74, I e IV)
  //
  // Entra DEPOIS do login nesta cadeia? Nao: antes. Quem esta com a licenca
  // bloqueada nao deve nem autenticar na area administrativa — a resposta 402
  // ja' diz o que resolver. A marcacao de ponto continua em outro arquivo e
  // nao passa por aqui.
  //
  // A licenca NAO protege contra acesso indevido: isso e' papel do
  // sessaoAdmin. Sao camadas diferentes e nenhuma substitui a outra.
  // ---------------------------------------------------------------------------
  const comLicenca = exigirLicenca(obterBanco, raiz);

  // ==========================================================================
  // LOGIN ADMINISTRATIVO (Etapa 8.5 — item entregue em 06/11/2026)
  // ==========================================================================

  // --------------------------------------------------------------------------
  // POST /api/admin/login
  //
  // Corpo: { usuario, senha }
  // Devolve: { ok, tipo: 'admin', token, validadeSegundos, expiraEm, colaborador }
  // --------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // O LOGIN ADMINISTRATIVO TAMBEM PASSA PELA TRAVA DE LICENCA
  //
  // DEFEITO DESTA ENTREGA, medido no teste em 02/12/2026: eu tinha deixado
  // esta rota FORA da trava, argumentando que "o login nao devolve dado de
  // negocio, so' prova de identidade". O argumento nao se sustenta:
  //
  //   1. O login devolve QUEM e' o administrador (id, nome, usuario) e emite
  //      um token de 30 minutos. Sessao emitida e' acesso concedido.
  //   2. A justificativa era "a tela precisa mostrar o aviso". Mas agora o
  //      front trata 402 e mostra o aviso com o botao "Consultar agora" —
  //      ele NAO precisa de sessao para isso. O motivo deixou de existir.
  //
  // Medido: com a licenca bloqueada, POST /api/admin/login respondia 200 e
  // entregava token. Corrigido.
  //
  // O LOGIN DE BALCAO (/api/ponto/login) continua SEM trava, e isso esta'
  // certo: marcacao de ponto nunca e' bloqueada (Portaria MTP 671/2021,
  // art. 74, I e IV).
  // ---------------------------------------------------------------------------
  roteador.post('/api/admin/login', comLicenca, async (req, res) => {
    const corpo = req.body || {};

    const usuarioBruto = corpo.usuario;
    const senha = typeof corpo.senha === 'string' ? corpo.senha : '';

    // --- validacao de entrada ----------------------------------------------
    if (typeof usuarioBruto !== 'string' || usuarioBruto.trim().length === 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Informe o usuario.');
      return;
    }

    if (senha.length === 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Senha obrigatoria.');
      return;
    }

    if (senha.length > 200) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Senha invalida.');
      return;
    }

    const usuario = colaborador.normalizarUsuario(usuarioBruto);
    const chaveTentativa = 'a:' + usuario;

    // --- bloqueio por tentativas -------------------------------------------
    if (estaBloqueadoAdmin(chaveTentativa)) {
      const restante = segundosDeBloqueioAdmin(chaveTentativa);
      erro(res, 429, 'BLOQUEADO',
        `Muitas tentativas. Tente novamente em ${restante} segundos.`,
        { esperar_segundos: restante });
      return;
    }

    try {
      const banco = obterBanco();

      // --- resolucao --------------------------------------------------------
      let alvo = null;

      // Formato invalido nao gera erro de formato: gera a mesma resposta de
      // credencial invalida, para nao revelar a regra de nomes aceitos.
      if (colaborador.RE_USUARIO.test(usuario)) {
        alvo = colaborador.buscarPorUsuarioParaLogin(banco, usuario);
      }

      // --- credencial -------------------------------------------------------
      const confere = alvo
        ? (alvo.ativo === 1 && verificarSenha(senha, alvo.senha_hash))
        : false;

      if (!confere) {
        registrarFalhaAdmin(chaveTentativa);

        auditoria.registrarCom(
          banco,
          auditoria.TIPOS.LOGIN_FALHA,
          {
            identificador: usuario,
            modo: 'admin',
            ip: ipDoCliente(req),
          },
          alvo ? alvo.id : null
        );

        erro(res, 401, 'CREDENCIAIS_INVALIDAS', 'Usuario ou senha invalidos.');
        return;
      }

      // --- papel ------------------------------------------------------------
      //
      // Senha correta, mas papel diferente de 'admin'. Aqui a resposta e
      // especifica, de proposito: a identidade ja foi provada, e negar sem
      // explicar so geraria suporte sem ganho de seguranca.
      //
      // Nao conta como falha de tentativa: a senha estava certa. Contar
      // bloquearia a pessoa no balcao por tentar acessar a area errada.
      if (alvo.papel !== 'admin') {
        limparTentativasAdmin(chaveTentativa);

        auditar(banco, {
          operacao: 'acesso_admin_negado',
          alvoId: alvo.id,
          detalhe: 'Senha valida, papel ' + (alvo.papel || 'desconhecido') + '.',
          autorId: alvo.id,
        });

        erro(res, 403, 'SEM_PERMISSAO_ADMIN',
          'Esta conta nao tem permissao de administrador.');
        return;
      }

      // --- sucesso ----------------------------------------------------------
      limparTentativasAdmin(chaveTentativa);

      const sessaoCriada = sessao.criarSessaoAdmin(banco, alvo.id);

      auditar(banco, {
        operacao: 'login_admin',
        alvoId: alvo.id,
        detalhe: 'Sessao administrativa criada, validade ' +
          sessaoCriada.validadeSegundos + 's.',
        autorId: alvo.id,
      });

      responder(res, 200, {
        ok: true,
        tipo: 'admin',
        token: sessaoCriada.token,
        validadeSegundos: sessaoCriada.validadeSegundos,
        expiraEm: sessaoCriada.expiraEm,
        colaborador: {
          id: alvo.id,
          nome: alvo.nome,
          usuario: alvo.usuario,
        },
      });
    } catch (e) {
      console.error('[admin-login] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ==========================================================================
  // LEITURA
  // ==========================================================================

  // --------------------------------------------------------------------------
  // GET /api/colaboradores
  // --------------------------------------------------------------------------
  roteador.get('/api/colaboradores', comLicenca, sessaoAdmin, async (req, res) => {
    try {
      const banco = obterBanco();
      const somenteAtivos = req.query && req.query.ativos === '1';
      const lista = colaborador.listar(banco, { somenteAtivos });
      responder(res, 200, { ok: true, colaboradores: lista });
    } catch (e) {
      console.error('[colaboradores] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/colaboradores/:id
  // --------------------------------------------------------------------------
  roteador.get('/api/colaboradores/:id', comLicenca, sessaoAdmin, async (req, res) => {
    const id = lerId(req.params && req.params.id);
    if (!id) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Id de colaborador invalido.');
      return;
    }

    try {
      const banco = obterBanco();
      const encontrado = colaborador.buscar(banco, id);
      if (!encontrado) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado.');
        return;
      }
      responder(res, 200, { ok: true, colaborador: encontrado });
    } catch (e) {
      console.error('[colaborador:id] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/escalas?colaboradorId=X
  // --------------------------------------------------------------------------
  roteador.get('/api/escalas', comLicenca, sessaoAdmin, async (req, res) => {
    const colaboradorId = Number(req.query && req.query.colaboradorId);
    if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Colaborador invalido.');
      return;
    }

    try {
      const banco = obterBanco();
      const existe = colaborador.buscar(banco, colaboradorId);
      if (!existe) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado.');
        return;
      }

      const lista = escala.listar(banco, colaboradorId).map(escala.formatar);

      responder(res, 200, {
        ok: true,
        colaborador: { id: existe.id, nome: existe.nome },
        escalas: lista,
        total: lista.length,
      });
    } catch (e) {
      console.error('[escalas] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/escalas/vigente?colaboradorId=X&data=YYYY-MM-DD
  //
  // A ordem de registro importa: esta rota precisa vir ANTES de uma eventual
  // /api/escalas/:id, senao "vigente" seria tratado como id.
  // --------------------------------------------------------------------------
  roteador.get('/api/escalas/vigente', comLicenca, sessaoAdmin, async (req, res) => {
    const colaboradorId = Number(req.query && req.query.colaboradorId);
    const data = (req.query && req.query.data) || ponto.dataLocal();

    if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Colaborador invalido.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Data deve estar em YYYY-MM-DD.');
      return;
    }

    try {
      const banco = obterBanco();
      const existe = colaborador.buscar(banco, colaboradorId);
      if (!existe) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado.');
        return;
      }

      const resolucao = escala.resolver(banco, colaboradorId, data);

      if (!resolucao.encontrada) {
        responder(res, 200, {
          ok: true,
          colaborador: { id: existe.id, nome: existe.nome },
          data,
          dia_semana: escala.diaDaSemana(data),
          encontrada: false,
          motivo: resolucao.motivo,
          mensagem: 'Sem escala definida para este colaborador nesta data.',
        });
        return;
      }

      responder(res, 200, {
        ok: true,
        colaborador: { id: existe.id, nome: existe.nome },
        data,
        dia_semana: escala.diaDaSemana(data),
        nome_dia: escala.NOME_DIA[escala.diaDaSemana(data)],
        encontrada: true,
        origem: resolucao.origem,
        escala: escala.formatar(resolucao.escala),
      });
    } catch (e) {
      console.error('[escala-vigente] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ==========================================================================
  // ESCRITA — todas com exigirSessaoAdmin
  // ==========================================================================

  // --------------------------------------------------------------------------
  // POST /api/colaboradores
  // --------------------------------------------------------------------------
  roteador.post('/api/colaboradores', comLicenca, sessaoAdmin, async (req, res) => {
    try {
      const banco = obterBanco();
      const resultado = colaborador.criar(banco, req.body || {});

      if (!resultado.ok) {
        const status = resultado.codigo === 'USUARIO_EM_USO' ||
                       resultado.codigo === 'MATRICULA_EM_USO' ? 409 : 400;
        erro(res, status, resultado.codigo, resultado.mensagem);
        return;
      }

      auditar(banco, {
        operacao: 'colaborador_criado',
        alvoId: resultado.colaborador.id,
        detalhe: resultado.colaborador.nome + ' (' + resultado.colaborador.usuario +
          '), papel ' + resultado.papel,
        autorId: req.sessao.colaboradorId,
      });

      responder(res, 201, { ok: true, colaborador: resultado.colaborador });
    } catch (e) {
      console.error('[colaborador-criar] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // --------------------------------------------------------------------------
  // PUT /api/colaboradores/:id
  // --------------------------------------------------------------------------
  roteador.put('/api/colaboradores/:id', comLicenca, sessaoAdmin, async (req, res) => {
    const id = lerId(req.params && req.params.id);
    if (!id) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Id de colaborador invalido.');
      return;
    }

    try {
      const banco = obterBanco();
      const resultado = colaborador.atualizar(banco, id, req.body || {});

      if (!resultado.ok) {
        const status = resultado.codigo === 'NAO_ENCONTRADO' ? 404
          : (resultado.codigo === 'USUARIO_EM_USO' ||
             resultado.codigo === 'MATRICULA_EM_USO') ? 409
          : 400;
        erro(res, status, resultado.codigo, resultado.mensagem);
        return;
      }

      if (resultado.alteracoes.length > 0) {
        auditar(banco, {
          operacao: 'colaborador_atualizado',
          alvoId: id,
          detalhe: resultado.alteracoes
            .map((a) => `${a.campo}: ${a.de == null ? '(vazio)' : a.de} -> ${a.para == null ? '(vazio)' : a.para}`)
            .join('; '),
          autorId: req.sessao.colaboradorId,
        });
      }

      responder(res, 200, {
        ok: true,
        colaborador: resultado.colaborador,
        alteracoes: resultado.alteracoes,
      });
    } catch (e) {
      console.error('[colaborador-atualizar] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // --------------------------------------------------------------------------
  // PUT /api/colaboradores/:id/senha
  // --------------------------------------------------------------------------
  roteador.put('/api/colaboradores/:id/senha', comLicenca, sessaoAdmin, async (req, res) => {
    const id = lerId(req.params && req.params.id);
    if (!id) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Id de colaborador invalido.');
      return;
    }

    try {
      const banco = obterBanco();
      const corpo = req.body || {};

      // redefinirPorTerceiro: o administrador autenticado esta trocando a
      // senha de OUTRA pessoa. Exigir a senha atual do alvo (como era antes)
      // obrigava o admin a conhecer a senha dele — o contrario do que o
      // manual promete. A autorizacao e a sessao (sessaoAdmin acima).
      const resultado = colaborador.trocarSenha(banco, id, {
        senhaAtual: corpo.senhaAtual,
        senhaNova: corpo.senhaNova,
        confirmacao: corpo.confirmacao,
        redefinirPorTerceiro: true,
      });

      if (!resultado.ok) {
        const status = resultado.codigo === 'NAO_ENCONTRADO' ? 404
          : resultado.codigo === 'SENHA_ATUAL_INCORRETA' ? 403
          : 400;
        erro(res, status, resultado.codigo, resultado.mensagem);
        return;
      }

      auditar(banco, {
        operacao: 'senha_trocada',
        alvoId: id,
        detalhe: 'Senha alterada pelo administrador.',
        autorId: req.sessao.colaboradorId,
      });

      responder(res, 200, { ok: true, mensagem: 'Senha alterada.' });
    } catch (e) {
      console.error('[colaborador-senha] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/colaboradores/:id/escala
  // --------------------------------------------------------------------------
  // --------------------------------------------------------------------------
  // POST /api/colaboradores/:id/escala-semana
  //
  // Grava a GRADE DOS SETE DIAS de uma vez (tela nova, 01/12/2026).
  // Corpo: { vigencia_inicio, dias: [{ dia_semana, trabalha, hora_entrada,
  //         hora_saida_almoco, hora_retorno_almoco, hora_saida }] }
  //
  // POR QUE UMA ROTA SO, e nao sete chamadas da rota acima: cada POST da rota
  // singular cria uma vigencia, e a checagem de sobreposicao recusaria a
  // segunda. A semana e um ato, nao sete.
  // --------------------------------------------------------------------------
  roteador.post('/api/colaboradores/:id/escala-semana', comLicenca, sessaoAdmin, async (req, res) => {
    const id = lerId(req.params && req.params.id);
    if (!id) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Id de colaborador invalido.');
      return;
    }

    try {
      const banco = obterBanco();
      const existe = colaborador.buscar(banco, id);
      if (!existe) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado.');
        return;
      }

      const resultado = escala.salvarSemana(banco, id, req.body || {});
      if (!resultado.ok) {
        erro(res, 400, resultado.codigo, resultado.mensagem);
        return;
      }

      auditar(banco, {
        operacao: 'escala_semana_gravada',
        alvoId: id,
        autorId: req.sessao.colaboradorId,
        detalhe: resultado.dias + ' dia(s) a partir de ' + resultado.vigencia_inicio,
      });

      responder(res, 201, { ok: true, resultado });
    } catch (e) {
      console.error('[escala-semana] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  roteador.post('/api/colaboradores/:id/escala', comLicenca, sessaoAdmin, async (req, res) => {
    const id = lerId(req.params && req.params.id);
    if (!id) {
      erro(res, 400, 'DADOS_INVALIDOS', 'Id de colaborador invalido.');
      return;
    }

    try {
      const banco = obterBanco();
      const existe = colaborador.buscar(banco, id);
      if (!existe) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado.');
        return;
      }

      const resultado = escala.criar(banco, id, req.body || {});

      if (!resultado.ok) {
        const status = resultado.codigo === 'VIGENCIA_SOBREPOSTA' ? 409 : 400;
        erro(res, status, resultado.codigo, resultado.mensagem,
          resultado.conflito ? { conflito: resultado.conflito } : null);
        return;
      }

      auditar(banco, {
        operacao: 'escala_criada',
        alvoId: id,
        detalhe: `${resultado.escala.tipo} a partir de ${resultado.escala.vigencia_inicio}`,
        autorId: req.sessao.colaboradorId,
      });

      responder(res, 201, { ok: true, escala: resultado.escala });
    } catch (e) {
      console.error('[escala-criar] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });
}

module.exports = { registrarRotasAdmin };