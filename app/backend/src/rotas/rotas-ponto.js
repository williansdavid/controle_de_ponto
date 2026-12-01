// ============================================================================
// Rotas de autenticacao rapida e marcacao de ponto
//
// ETAPA 3: bloqueio de dupla marcacao (60 s), verificacao de relogio contra
// NTP e registro em evento_auditoria.
//
// ORDEM DE CHECAGEM NO POST /api/ponto/marcar:
//   1. token presente                        -> 401
//   2. consumo da sessao (transacao propria)  -> 401
//   3. verificacao de relogio (NTP)          -> 409 RELOGIO_DIVERGENTE
//   4. dupla marcacao (< 60 s)               -> 409 MARCACAO_DUPLICADA
//   5. ciclo completo do dia                 -> 409 CICLO_COMPLETO
//   6. tipo esperado                         -> 409 TIPO_INCORRETO
//   7. gravacao                              -> 201
//
// A sessao e consumida ANTES da checagem de relogio, de proposito: o token
// e de uso unico independente do motivo da falha.
//
// Politica de relogio: BLOQUEIA a marcacao. Nao grava com fonte_hora
// local_divergente. Destravamento automatico quando o relogio for corrigido.
//
// ---------------------------------------------------------------------------
// ALTERACOES DA ETAPA 7:
//
// 1. POST /api/ponto/login aceita 'usuario' (string) OU 'colaboradorId'
//    (numerico). O caminho por colaboradorId foi mantido porque os 23 testes
//    de scripts/testar-api.js o usam; remove-lo quebraria a suite da Etapa 2
//    sem ganho algum. A tela de login usa 'usuario'.
//
// 2. A mensagem de erro de credencial passou de "Senha incorreta" para
//    "Usuario ou senha invalidos", IDENTICA nos dois casos: usuario
//    inexistente e senha errada. A versao anterior revelava que o usuario
//    existia, o que anula o proposito de esconder a lista de colaboradores
//    decidido em 05/11/2026.
//
// 3. O bloqueio por tentativas passou a ser contado por USUARIO DIGITADO,
//    nao por id. Sem isso, um atacante que nao existe no banco nao gera
//    contagem e pode tentar 10.000 senhas contra "admin" sem bloqueio.
//    O bloqueio por id continua valendo para o caminho legado.
//
// 4. REMOVIDA a rota GET /api/ponto/tela-descanso. Ela devolvia a lista de
//    todos os colaboradores ativos SEM AUTENTICACAO. A tela que a consumiria
//    nao existe mais (login por usuario substituiu a lista aberta), entao a
//    rota era codigo morto expondo dados de pessoas.
//
// 5. A resposta de login agora devolve 'validadeSegundos' e 'expiraEm' para
//    o frontend desenhar o contador de 25 segundos sem chutar o valor.
//
// ---------------------------------------------------------------------------
// ALTERACAO DA ETAPA 8.5 (06/11/2026) — CORPO VINDO DO ROTEADOR
//
// O roteador passou a ler e interpretar o corpo JSON antes de chamar o
// handler (ver compartilhado/roteador.js). Antes, cada rota lia o stream
// manualmente com lerCorpo(req).
//
// A leitura manual tem que sair: com o roteador lendo primeiro, o stream ja
// foi consumido e lerCorpo devolveria string vazia — login e marcacao
// passariam a responder 400 DADOS_INVALIDOS em toda requisicao.
//
// O que muda aqui: corpo = req.body || {} em vez de await lerCorpo(req).
// A funcao lerCorpo foi removida porque nao tem mais chamador.
//
// CONTRATO PRESERVADO — nada muda para quem chama a API:
//   corpo vazio              -> req.body = {}        (igual ao anterior)
//   JSON valido              -> objeto interpretado  (igual ao anterior)
//   JSON invalido            -> 400 CORPO_INVALIDO   (igual ao anterior,
//                               agora respondido pelo roteador, antes do
//                               handler)
//   corpo acima do limite    -> 413 CORPO_MUITO_GRANDE (o anterior respondia
//                               400; o limite subiu de 10 KB para 1 MB, e
//                               login/marcacao enviam dois campos)
//
// As validacoes de entrada de cada rota (senha vazia, senha ausente, usuario
// curto, espaco interno) nao foram tocadas e continuam devolvendo os mesmos
// status que as suites da Etapa 2 e da Etapa 7 verificam.
// ============================================================================

const { verificarSenha } = require('../seguranca/senha.js');
const sessao = require('../seguranca/sessao.js');
const relogio = require('../seguranca/relogio.js');
const ponto = require('../dominio/ponto.js');
const colaborador = require('../dominio/colaborador.js');
const auditoria = require('../util/auditoria.js');
const { emTransacao } = require('../config/banco.js');

const MAX_TENTATIVAS = 5;
const JANELA_BLOQUEIO_MS = 60 * 1000;
const JANELA_DUPLA_MARCACAO_SEGUNDOS = 60;
const LIMITE_SALTOS_CONSECUTIVOS = 3;

const tentativas = new Map();

class ErroNegocio extends Error {
  constructor(status, codigo, mensagem, extra = {}) {
    super(mensagem);
    this.name = 'ErroNegocio';
    this.status = status;
    this.codigo = codigo;
    this.extra = extra;
  }
}

function estaBloqueado(chave) {
  const registro = tentativas.get(String(chave));
  if (!registro) return false;

  if (Date.now() - registro.desde > JANELA_BLOQUEIO_MS) {
    tentativas.delete(String(chave));
    return false;
  }

  return registro.total >= MAX_TENTATIVAS;
}

/**
 * Segundos restantes ate o fim do bloqueio, ou 0 se nao bloqueado.
 */
function segundosDeBloqueio(chave) {
  const registro = tentativas.get(String(chave));
  if (!registro) return 0;

  const restante = JANELA_BLOQUEIO_MS - (Date.now() - registro.desde);
  return restante > 0 ? Math.ceil(restante / 1000) : 0;
}

function registrarFalha(chave) {
  const registro = tentativas.get(String(chave));

  if (!registro || Date.now() - registro.desde > JANELA_BLOQUEIO_MS) {
    tentativas.set(String(chave), { total: 1, desde: Date.now() });
    return;
  }

  registro.total += 1;
}

function limparTentativas(chave) {
  tentativas.delete(String(chave));
}

function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(corpo));
}

function extrairToken(req) {
  const cabecalho = req.headers.authorization || '';
  const partes = String(cabecalho).trim().split(/\s+/);

  if (partes.length === 2 && partes[0].toLowerCase() === 'bearer') return partes[1];
  if (partes.length === 1 && partes[0].length > 0) return partes[0];

  return null;
}

function responderErroNegocio(res, erro) {
  responder(res, erro.status, {
    ok: false,
    erro: erro.codigo,
    mensagem: erro.message,
    ...erro.extra,
  });
}

function ipDoCliente(req) {
  const encaminhado = req.headers['x-forwarded-for'];

  if (typeof encaminhado === 'string' && encaminhado.length > 0) {
    return encaminhado.split(',')[0].trim().slice(0, 64);
  }

  return (req.socket && req.socket.remoteAddress) || null;
}

function segundosDesdeUltima(banco, colaboradorId) {
  const ultima = banco
    .prepare(
      `SELECT timestamp_servidor
         FROM marcacao
        WHERE colaborador_id = ?
          AND cancelada_em IS NULL
        ORDER BY timestamp_servidor DESC, id DESC
        LIMIT 1`
    )
    .get(colaboradorId);

  if (!ultima) return null;

  const msUltima = ponto.lerTimestamp(ultima.timestamp_servidor);
  if (!Number.isFinite(msUltima)) return null;

  return Math.round((Date.now() - msUltima) / 1000);
}

/**
 * Resposta unica de credencial recusada.
 *
 * A MESMA mensagem e o MESMO codigo para usuario inexistente e senha
 * errada. Isso e requisito de seguranca, nao descuido: sem a unificacao,
 * qualquer pessoa descobre quem trabalha aqui testando nomes.
 */
function responderCredencialInvalida(res) {
  responder(res, 401, {
    ok: false,
    erro: 'CREDENCIAIS_INVALIDAS',
    mensagem: 'Usuario ou senha invalidos.',
  });
}

function registrarRotasPonto(roteador, obterBanco) {
  // ------------------------------------------------------------------------
  // GET /api/ponto/relogio
  //
  // Status do relogio do servidor. Painel administrativo usa para saber se
  // as marcacoes estao liberadas ou bloqueadas.
  // ------------------------------------------------------------------------
  roteador.get('/api/ponto/relogio', async (req, res) => {
    try {
      const forcar = req.query && req.query.forcar === '1';
      const resultado = forcar
        ? await relogio.verificarAgora()
        : await relogio.verificar();

      responder(res, 200, {
        ok: true,
        relogio: {
          marcacao_permitida: resultado.permite,
          deriva_segundos: resultado.derivaSegundos,
          tolerancia_segundos: resultado.toleranciaSegundos,
          fonte: resultado.fonte,
          servidor: resultado.servidor,
          motivo: resultado.motivo,
          horario_ntp: resultado.horarioNtp,
          horario_servidor: resultado.horarioServidor,
          latencia_ms: resultado.latenciaMs,
        },
      });
    } catch (erro) {
      console.error('[relogio] falha:', erro);
      responder(res, 500, { ok: false, erro: 'ERRO_INTERNO', mensagem: erro.message });
    }
  });

  // ------------------------------------------------------------------------
  // POST /api/ponto/login
  //
  // Aceita { usuario, senha }     <- tela de login (Etapa 7)
  //     ou { colaboradorId, senha } <- testes de API (Etapa 2)
  // ------------------------------------------------------------------------
  roteador.post('/api/ponto/login', async (req, res) => {
    // Corpo ja interpretado pelo roteador (Etapa 8.5). JSON invalido e
    // recusado antes de chegar aqui, com 400 CORPO_INVALIDO.
    const corpo = req.body || {};

    const senha = typeof corpo.senha === 'string' ? corpo.senha : '';
    const usuarioBruto = corpo.usuario;
    const idBruto = corpo.colaboradorId;

    // --- validacao de entrada ----------------------------------------------
    const modoUsuario = typeof usuarioBruto === 'string' && usuarioBruto.trim().length > 0;
    const modoId = idBruto !== undefined && idBruto !== null;

    if (!modoUsuario && !modoId) {
      responder(res, 400, {
        ok: false,
        erro: 'DADOS_INVALIDOS',
        mensagem: 'Informe o usuario ou o colaborador.',
      });
      return;
    }

    if (senha.length === 0) {
      responder(res, 400, {
        ok: false,
        erro: 'DADOS_INVALIDOS',
        mensagem: 'Senha obrigatoria.',
      });
      return;
    }

    if (senha.length > 200) {
      responder(res, 400, {
        ok: false,
        erro: 'DADOS_INVALIDOS',
        mensagem: 'Senha invalida.',
      });
      return;
    }

    let colaboradorIdLegado = null;
    if (modoId) {
      colaboradorIdLegado = Number(idBruto);
      if (!Number.isInteger(colaboradorIdLegado) || colaboradorIdLegado <= 0) {
        responder(res, 400, {
          ok: false,
          erro: 'DADOS_INVALIDOS',
          mensagem: 'Colaborador invalido.',
        });
        return;
      }
    }

    // --- chave de contagem de tentativas ------------------------------------
    //
    // Por usuario digitado quando o login e por nome; por id no caminho
    // legado. O valor em minusculo evita que "Elaine" e "elaine" contem
    // como alvos separados.
    const chaveTentativa = modoUsuario
      ? 'u:' + colaborador.normalizarUsuario(usuarioBruto)
      : 'i:' + colaboradorIdLegado;

    if (estaBloqueado(chaveTentativa)) {
      const restante = segundosDeBloqueio(chaveTentativa);
      responder(res, 429, {
        ok: false,
        erro: 'BLOQUEADO',
        mensagem: `Muitas tentativas. Tente novamente em ${restante} segundos.`,
        esperar_segundos: restante,
      });
      return;
    }

    try {
      const banco = obterBanco();

      // --- resolucao do colaborador ----------------------------------------
      let alvo = null;

      if (modoUsuario) {
        // Formato invalido nao gera erro de formato: gera a MESMA resposta de
        // credencial invalida, para nao revelar a regra de nomes aceitos.
        if (colaborador.RE_USUARIO.test(colaborador.normalizarUsuario(usuarioBruto))) {
          alvo = colaborador.buscarPorUsuarioParaLogin(banco, usuarioBruto);
        }
      } else {
        alvo = banco
          .prepare('SELECT id, nome, usuario, senha_hash, ativo FROM colaborador WHERE id = ?')
          .get(colaboradorIdLegado) || null;
      }

      // --- verificacao da credencial ---------------------------------------
      const confere = alvo
        ? (alvo.ativo === 1 && verificarSenha(senha, alvo.senha_hash))
        : false;

      if (!confere) {
        registrarFalha(chaveTentativa);

        auditoria.registrarCom(
          banco,
          auditoria.TIPOS.LOGIN_FALHA,
          {
            identificador: modoUsuario
              ? colaborador.normalizarUsuario(usuarioBruto)
              : colaboradorIdLegado,
            modo: modoUsuario ? 'usuario' : 'id',
            ip: ipDoCliente(req),
          },
          alvo ? alvo.id : null
        );

        responderCredencialInvalida(res);
        return;
      }

      // --- sucesso ----------------------------------------------------------
      limparTentativas(chaveTentativa);

      const sessaoCriada = sessao.criarSessao(banco, alvo.id, sessao.TIPO_PONTO);
      const estado = ponto.estadoDoDia(banco, alvo.id);

      auditoria.registrarCom(
        banco,
        auditoria.TIPOS.LOGIN,
        { colaboradorId: alvo.id, expiraEm: sessaoCriada.expiraEm, ip: ipDoCliente(req) },
        alvo.id
      );

      responder(res, 200, {
        ok: true,
        token: sessaoCriada.token,
        validadeSegundos: sessaoCriada.validadeSegundos,
        expiraEm: sessaoCriada.expiraEm,
        colaborador: {
          id: alvo.id,
          nome: alvo.nome,
          usuario: alvo.usuario,
        },
        estado,
      });
    } catch (erro) {
      console.error('[login] falha:', erro);
      responder(res, 500, { ok: false, erro: 'ERRO_INTERNO', mensagem: erro.message });
    }
  });

  // ------------------------------------------------------------------------
  // POST /api/ponto/marcar
  // ------------------------------------------------------------------------
  roteador.post('/api/ponto/marcar', async (req, res) => {
    const token = extrairToken(req);
    if (!token) {
      responder(res, 401, {
        ok: false,
        erro: 'NAO_AUTENTICADO',
        mensagem: 'Sessao invalida ou expirada.',
      });
      return;
    }

    // Corpo ja interpretado pelo roteador (Etapa 8.5).
    const corpo = req.body || {};
    const tipoSolicitado = typeof corpo.tipo === 'string' ? corpo.tipo : '';

    const banco = obterBanco();

    // FASE 1: consumo da sessao em transacao propria, commit imediato.
    let registroSessao;
    try {
      registroSessao = emTransacao((b) =>
        sessao.consumirSessao(b, token, sessao.TIPO_PONTO)
      );
    } catch (erro) {
      console.error('[marcar] falha ao consumir sessao:', erro);
      responder(res, 500, {
        ok: false,
        erro: 'ERRO_INTERNO',
        mensagem: 'Falha ao consumir a sessao.',
      });
      return;
    }

    if (!registroSessao) {
      responder(res, 401, {
        ok: false,
        erro: 'NAO_AUTENTICADO',
        mensagem: 'Sessao invalida ou expirada.',
      });
      return;
    }

    const colaboradorId = registroSessao.colaborador_id;
    const ip = ipDoCliente(req);

    // FASE 2: validacao de negocio. A sessao ja morreu.
    try {
      // 2.1 Relogio
      const estadoRelogio = await relogio.verificar();

      if (!estadoRelogio.permite) {
        const detalhe = {
          colaboradorId,
          derivaSegundos: estadoRelogio.derivaSegundos,
          toleranciaSegundos: estadoRelogio.toleranciaSegundos,
          servidor: estadoRelogio.servidor,
          horarioNtp: estadoRelogio.horarioNtp,
          horarioServidor: estadoRelogio.horarioServidor,
          ip,
        };

        auditoria.registrarCom(banco, auditoria.TIPOS.SALTO_RELOGIO, detalhe, colaboradorId);

        const desde = new Date(Date.now() - 24 * 60 * 60 * 1000)
          .toISOString().slice(0, 19).replace('T', ' ');

        const ocorrencias = auditoria.contarDesde(
          banco, auditoria.TIPOS.SALTO_RELOGIO, desde
        );

        if (ocorrencias >= LIMITE_SALTOS_CONSECUTIVOS) {
          auditoria.registrarCom(
            banco,
            auditoria.TIPOS.BLOQUEIO_RELOGIO,
            { colaboradorId, ocorrencias, ...detalhe },
            colaboradorId
          );
        }

        throw new ErroNegocio(
          409,
          'RELOGIO_DIVERGENTE',
          'Marcacao bloqueada: o relogio do servidor esta divergente do horario oficial. ' +
          'O administrador precisa corrigir o relogio; a liberacao e automatica.',
          {
            derivaSegundos: estadoRelogio.derivaSegundos,
            toleranciaSegundos: estadoRelogio.toleranciaSegundos,
            horarioOficial: estadoRelogio.horarioNtp,
          }
        );
      }

      // 2.2 Dupla marcacao em menos de 60 s
      const segundos = segundosDesdeUltima(banco, colaboradorId);

      if (segundos !== null && segundos < JANELA_DUPLA_MARCACAO_SEGUNDOS) {
        throw new ErroNegocio(
          409,
          'MARCACAO_DUPLICADA',
          `Aguarde ${JANELA_DUPLA_MARCACAO_SEGUNDOS - segundos} segundos antes de registrar outra marcacao.`,
          {
            segundos_desde_ultima: segundos,
            esperar_segundos: JANELA_DUPLA_MARCACAO_SEGUNDOS - segundos,
          }
        );
      }

      // 2.3 Ciclo do dia
      const data = ponto.dataLocal();
      const proximo = ponto.proximoTipo(banco, colaboradorId, data);

      if (proximo === null) {
        throw new ErroNegocio(409, 'CICLO_COMPLETO', 'O ciclo de hoje ja esta completo.');
      }

      if (tipoSolicitado && tipoSolicitado !== proximo) {
        throw new ErroNegocio(
          409,
          'TIPO_INCORRETO',
          'A proxima batida esperada e ' + ponto.ROTULO_TIPO[proximo] + '.',
          { proximo }
        );
      }

      // 2.4 Gravacao
      const resultado = emTransacao((b) => {
        const agora = new Date();
        const timestamp = ponto.timestampLocal(agora);
        const anteriorHash = ponto.ultimoHash(b, colaboradorId);
        const timestampAnterior = ponto.ultimoTimestamp(b, colaboradorId);

        const hashAtual = ponto.calcularHashEncadeado({
          colaboradorId,
          tipo: proximo,
          timestamp,
          anteriorHash,
        });

        let deltaSegundos = null;
        if (timestampAnterior) {
          const msAnterior = ponto.lerTimestamp(timestampAnterior);
          const msAtual = ponto.lerTimestamp(timestamp);
          if (Number.isFinite(msAnterior) && Number.isFinite(msAtual)) {
            deltaSegundos = Math.round((msAtual - msAnterior) / 1000);
          }
        }

        b.prepare(
          `INSERT INTO marcacao
             (colaborador_id, tipo, timestamp_servidor, timestamp_anterior,
              delta_segundos, fonte_hora, deriva_segundos, ip, dispositivo,
              hash_anterior, hash_atual)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          colaboradorId,
          proximo,
          timestamp,
          timestampAnterior,
          deltaSegundos,
          estadoRelogio.fonte === 'ntp' ? 'local_verificado' : 'local',
          estadoRelogio.derivaSegundos,
          ip,
          'terminal',
          anteriorHash,
          hashAtual
        );

        return { timestamp };
      });

      const estado = ponto.estadoDoDia(banco, colaboradorId);

      responder(res, 201, {
        ok: true,
        marcacao: {
          tipo: proximo,
          rotulo: ponto.ROTULO_TIPO[proximo],
          timestamp: resultado.timestamp,
          horario: resultado.timestamp.slice(11, 16),
        },
        colaborador: { id: colaboradorId, nome: registroSessao.nome },
        relogio: {
          fonte: estadoRelogio.fonte,
          deriva_segundos: estadoRelogio.derivaSegundos,
        },
        estado,
      });
    } catch (erro) {
      if (erro instanceof ErroNegocio) {
        responderErroNegocio(res, erro);
        return;
      }

      console.error('[marcar] falha na gravacao:', erro);
      responder(res, 500, { ok: false, erro: 'ERRO_INTERNO', mensagem: erro.message });
    }
  });

  // ------------------------------------------------------------------------
  // GET /api/ponto/estado
  // ------------------------------------------------------------------------
  roteador.get('/api/ponto/estado', async (req, res) => {
    const colaboradorId = Number(req.query && req.query.colaboradorId);

    if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
      responder(res, 400, {
        ok: false,
        erro: 'DADOS_INVALIDOS',
        mensagem: 'Colaborador invalido.',
      });
      return;
    }

    try {
      const banco = obterBanco();
      const estado = ponto.estadoDoDia(banco, colaboradorId);
      responder(res, 200, { ok: true, estado });
    } catch (erro) {
      console.error('[estado] falha:', erro);
      responder(res, 500, { ok: false, erro: 'ERRO_INTERNO', mensagem: erro.message });
    }
  });
}

module.exports = {
  registrarRotasPonto,
  ErroNegocio,
  JANELA_DUPLA_MARCACAO_SEGUNDOS,
};