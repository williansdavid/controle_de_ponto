// ============================================================================
// Middleware de autenticacao
//
// Dois modos:
//   - exigirSessaoPonto: valida token de sessao efemera (tabela sessao)
//   - exigirSessaoAdmin:  valida sessao administrativa, de uso continuo
//
// O token chega no header Authorization: Bearer <token>
//
// Regra de ouro: toda validacao aqui e somente leitura. Quem consome o
// token e a rota de marcacao, dentro da transacao, via consumirSessao.
// ============================================================================

const sessao = require('../seguranca/sessao.js');

/**
 * Extrai o token do header Authorization.
 * Aceita "Bearer <token>" e tambem o token cru, por compatibilidade
 * com chamadas de teste.
 */
function extrairToken(req) {
  const cabecalho = req.headers && req.headers.authorization;
  if (typeof cabecalho !== 'string' || cabecalho.length === 0) return null;

  const partes = cabecalho.trim().split(/\s+/);
  if (partes.length === 2 && partes[0].toLowerCase() === 'bearer') {
    return partes[1];
  }
  if (partes.length === 1) {
    return partes[0];
  }
  return null;
}

/**
 * Responde 401 com corpo padronizado.
 * Nunca revela se o token existia e expirou, se nunca existiu, ou se
 * o colaborador esta inativo. Uma resposta generica para todos os casos
 * evita enumeracao de tokens.
 */
function responderNaoAutorizado(res, codigo = 'NAO_AUTENTICADO') {
  res.statusCode = 401;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(
    JSON.stringify({
      ok: false,
      erro: codigo,
      mensagem: 'Sessao invalida ou expirada.',
    })
  );
}

/**
 * Fabrica do middleware de sessao de ponto.
 * Espera uma funcao que devolve a conexao de banco aberta.
 *
 * Uso:
 *   app.post('/api/ponto/marcar', exigirSessaoPonto(obterBanco), handler)
 *
 * Em caso de sucesso, injeta em req:
 *   req.sessao = { token, colaboradorId, nome, expiraEm }
 */
function exigirSessaoPonto(obterBanco) {
  return function (req, res, next) {
    const token = extrairToken(req);
    if (!token) {
      responderNaoAutorizado(res);
      return;
    }

    let registro;
    try {
      const banco = obterBanco();
      registro = sessao.validarSessao(banco, token, sessao.TIPO_PONTO);
    } catch (erro) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          erro: 'ERRO_INTERNO',
          mensagem: 'Falha ao validar a sessao.',
        })
      );
      return;
    }

    if (!registro) {
      responderNaoAutorizado(res);
      return;
    }

    req.sessao = {
      token,
      colaboradorId: registro.colaborador_id,
      nome: registro.nome,
      expiraEm: registro.expira_em,
    };

    next();
  };
}

/**
 * Fabrica do middleware de sessao administrativa.
 * Mesma estrutura, tipo diferente e validade maior.
 */
function exigirSessaoAdmin(obterBanco) {
  return function (req, res, next) {
    const token = extrairToken(req);
    if (!token) {
      responderNaoAutorizado(res);
      return;
    }

    let registro;
    try {
      const banco = obterBanco();
      registro = sessao.validarSessao(banco, token, sessao.TIPO_ADMIN);
    } catch (erro) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          erro: 'ERRO_INTERNO',
          mensagem: 'Falha ao validar a sessao.',
        })
      );
      return;
    }

    if (!registro) {
      responderNaoAutorizado(res);
      return;
    }

    req.sessao = {
      token,
      colaboradorId: registro.colaborador_id,
      nome: registro.nome,
      expiraEm: registro.expira_em,
    };

    next();
  };
}

module.exports = {
  extrairToken,
  exigirSessaoPonto,
  exigirSessaoAdmin,
  responderNaoAutorizado,
};