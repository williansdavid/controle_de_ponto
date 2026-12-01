// ============================================================================
// Roteador HTTP proprio, sem dependencia externa
//
// Interface usada pelas rotas do projeto:
//   roteador.get(caminho, ...handlers)
//   roteador.post(caminho, ...handlers)
//   roteador.put(caminho, ...handlers)
//   roteador.patch(caminho, ...handlers)
//   roteador.delete(caminho, ...handlers)
//
// ---------------------------------------------------------------------------
// CORRECAO DA ETAPA 8.5 (06/11/2026)
//
// Dois defeitos encontrados quando as rotas administrativas de escrita foram
// ligadas. Ambos impediam a Etapa 9 inteira, nao apenas a 8.5.
//
// DEFEITO 1 — MIDDLEWARE NAO ENCADEAVA.
//   O roteador chamava o handler como (req, res). O middleware de autenticacao
//   tem assinatura (req, res, next): ele validava o token, chamava next() e
//   next era undefined -> TypeError -> 500 generico. O handler real nunca
//   rodava.
//
//   Sintoma observado na suite da 8.5: as rotas de escrita respondiam 401
//   SEM sessao (o middleware responde e retorna antes do next) e 500 COM
//   sessao valida (o next explodia). O log [colaborador-criar] falha: nao
//   aparecia, porque o handler nunca foi executado.
//
//   CORRECAO: aceitar N handlers por rota e executar em cadeia. Cada um
//   recebe (req, res, next). Quem nao chamar next() encerra a cadeia — que e
//   exatamente o comportamento de middleware de framework. Handler de dois
//   parametros continua funcionando: se a funcao declara arity < 3, o
//   roteador considera que ela responde sozinha e nao espera next.
//
// DEFEITO 2 — CORPO DA REQUISICAO NAO ERA LIDO.
//   req.body nunca existia. Toda rota POST/PUT recebia undefined e o
//   dominio devolvia erro de validacao em vez de gravar. As rotas que
//   precisavam de corpo liam manualmente com lerCorpo(req) (ver
//   rotas-teste.js), o que duplicava codigo em cada rota.
//
//   CORRECAO: o roteador le e interpreta o corpo JSON antes de chamar os
//   handlers, quando o metodo tem corpo (POST, PUT, PATCH, DELETE) e o
//   Content-Type e application/json. req.body passa a existir sempre nessas
//   condicoes: objeto quando o JSON e valido, {} quando o corpo esta vazio.
//   Corpo invalido responde 400 CORPO_INVALIDO e NAO chama o handler — falhar
//   cedo e melhor do que entregar undefined ao dominio.
//
// COMPATIBILIDADE: as rotas existentes (login, marcar, etc.) declaram
// handlers de dois parametros e leem o corpo como sempre leram. Elas
// continuam funcionando: o corpo agora chega pronto em req.body e a leitura
// manual, se ainda existir, encontra o mesmo formato. Nada muda de contrato.
// ============================================================================

const CAMINHO_PARAMETRO = /:([A-Za-z_][A-Za-z0-9_]*)/g;

/** Limite de tamanho do corpo. Generoso para cadastro, apertado contra abuso. */
const LIMITE_CORPO_BYTES = 1 * 1024 * 1024; // 1 MB

/** Metodos que podem trazer corpo.                                       */
const METODOS_COM_CORPO = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Compila "/api/ponto/:id" em regex e nomes de parametro.
 */
function compilarCaminho(caminho) {
  const nomes = [];

  const regexTexto = caminho
    .split('/')
    .map((segmento) => {
      if (segmento.startsWith(':')) {
        const nome = segmento.slice(1);
        nomes.push(nome);
        return '([^/]+)';
      }
      // Escapa caracteres especiais de regex no segmento literal
      return segmento.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');

  return {
    regex: new RegExp(`^${regexTexto}/?$`),
    nomes,
  };
}

/**
 * Extrai os parametros de caminho a partir do match da regex.
 */
function extrairParametros(match, nomes) {
  const params = {};
  for (let i = 0; i < nomes.length; i++) {
    try {
      params[nomes[i]] = decodeURIComponent(match[i + 1]);
    } catch (_) {
      params[nomes[i]] = match[i + 1];
    }
  }
  return params;
}

/**
 * Responde um erro padronizado.
 */
function responderErro(res, status, codigo, mensagem) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ ok: false, erro: codigo, mensagem }));
}

/**
 * Le o corpo da requisicao e devolve o texto bruto.
 * Rejeita quando passa do limite, para nao carregar payload gigante na
 * memoria de um servidor local.
 */
function lerCorpoBruto(req) {
  return new Promise((resolve, reject) => {
    let tamanho = 0;
    const pedacos = [];

    req.on('data', (pedaco) => {
      tamanho += pedaco.length;

      if (tamanho > LIMITE_CORPO_BYTES) {
        reject(Object.assign(new Error('Corpo maior que o limite permitido.'), {
          codigo: 'CORPO_MUITO_GRANDE',
        }));
        req.destroy();
        return;
      }

      pedacos.push(pedaco);
    });

    req.on('end', () => resolve(Buffer.concat(pedacos).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Preenche req.body quando o metodo tem corpo.
 *
 * Regras:
 *   - Content-Type application/json e corpo nao vazio -> objeto interpretado
 *   - corpo vazio -> {}
 *   - Content-Type ausente ou diferente -> corpo bruto em req.bodyBruto, e
 *     req.body = {}. Rotas que esperam JSON continuam funcionando; rotas que
 *     nao esperam corpo nao sao afetadas.
 *   - JSON invalido -> lanca erro com codigo CORPO_INVALIDO
 */
async function prepararCorpo(req) {
  const metodo = (req.method || 'GET').toUpperCase();

  req.body = {};
  req.bodyBruto = null;

  if (!METODOS_COM_CORPO.has(metodo)) {
    return;
  }

  const tipo = String(req.headers['content-type'] || '').toLowerCase();
  const texto = await lerCorpoBruto(req);

  req.bodyBruto = texto;

  if (texto.trim().length === 0) {
    req.body = {};
    return;
  }

  if (!tipo.includes('application/json')) {
    // Nao interpreta: deixa o bruto disponivel e o body vazio.
    req.body = {};
    return;
  }

  try {
    const interpretado = JSON.parse(texto);
    // JSON valido mas de tipo primitivo (string, numero, null) e recusado:
    // o dominio espera objeto, e aceitar primitivo gera erro confuso la na frente.
    req.body = (interpretado && typeof interpretado === 'object' && !Array.isArray(interpretado))
      ? interpretado
      : {};
  } catch (_) {
    const erro = new Error('O corpo da requisicao nao e um JSON valido.');
    erro.codigo = 'CORPO_INVALIDO';
    throw erro;
  }
}

/**
 * Executa a cadeia de handlers de uma rota.
 *
 * Regras:
 *   - handler de arity < 3 (req, res) responde sozinho: chamado e a cadeia
 *     termina depois dele, sem esperar next.
 *   - handler de arity >= 3 (req, res, next) e middleware: precisa chamar
 *     next() para a cadeia continuar. Se responder sem chamar next, a cadeia
 *     para ali — comportamento padrao de middleware.
 *
 * Devolve uma Promise que resolve quando a cadeia termina ou quando um
 * handler responde sem chamar next.
 */
function executarCadeia(handlers, req, res) {
  return new Promise((resolve, reject) => {
    let indice = 0;
    let finalizado = false;

    function encerrar() {
      if (finalizado) return;
      finalizado = true;
      resolve();
    }

    function avancar(erro) {
      if (finalizado) return;

      if (erro) {
        finalizado = true;
        reject(erro);
        return;
      }

      const handler = handlers[indice];
      indice += 1;

      if (!handler) {
        // Cadeia terminou sem nenhum handler responder.
        // Nao e erro: um middleware pode ter respondido e parado.
        encerrar();
        return;
      }

      let chamouNext = false;

      function next(erroNext) {
        if (chamouNext) return; // next chamado duas vezes: ignora a segunda
        chamouNext = true;
        avancar(erroNext);
      }

      try {
        const arity = handler.length;

        if (arity >= 3) {
          // Middleware: precisa de next
          const resultado = handler(req, res, next);

          if (resultado && typeof resultado.then === 'function') {
            // Middleware assincrono: se rejeitar, propaga
            resultado.catch((e) => {
              finalizado = true;
              reject(e);
            });
          }

          // Se o handler respondeu (headersSent) sem chamar next, a cadeia
          // para — o middleware decidiu encerrar.
          if (!chamouNext && res.headersSent) {
            encerrar();
          }
          return;
        }

        // Handler simples (req, res): responde sozinho
        const resultado = handler(req, res);

        if (resultado && typeof resultado.then === 'function') {
          resultado.then(() => encerrar(), (e) => {
            finalizado = true;
            reject(e);
          });
          return;
        }

        encerrar();
      } catch (e) {
        finalizado = true;
        reject(e);
      }
    }

    avancar();
  });
}

function criarRoteador() {
  const rotas = [];

  /**
   * Registra uma rota com um ou mais handlers.
   * Varios handlers formam uma cadeia de middleware.
   */
  function registrar(metodo, caminho, handlers) {
    const lista = handlers.flat().filter(Boolean);

    if (lista.length === 0) {
      throw new TypeError(`Rota ${metodo} ${caminho} sem handler.`);
    }

    for (const h of lista) {
      if (typeof h !== 'function') {
        throw new TypeError(`Handler invalido em ${metodo} ${caminho}.`);
      }
    }

    const { regex, nomes } = compilarCaminho(caminho);
    rotas.push({ metodo: metodo.toUpperCase(), caminho, regex, nomes, handlers: lista });
    return roteador;
  }

  const roteador = {
    get: (caminho, ...handlers) => registrar('GET', caminho, handlers),
    post: (caminho, ...handlers) => registrar('POST', caminho, handlers),
    put: (caminho, ...handlers) => registrar('PUT', caminho, handlers),
    patch: (caminho, ...handlers) => registrar('PATCH', caminho, handlers),
    delete: (caminho, ...handlers) => registrar('DELETE', caminho, handlers),

    /**
     * Lista as rotas registradas. Usado no log de start do servidor.
     */
    listar() {
      return rotas.map((r) => `${r.metodo} ${r.caminho}`);
    },

    /**
     * Processa uma requisicao.
     *
     * Ordem: interpreta a URL -> preenche req.query e req.params ->
     * le e interpreta o corpo (quando aplicavel) -> executa a cadeia de
     * handlers -> responde 404/405 quando nenhuma rota casa.
     */
    async processar(req, res) {
      let caminho;
      let query;

      try {
        const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
        caminho = url.pathname;
        query = {};
        for (const [chave, valor] of url.searchParams.entries()) {
          query[chave] = valor;
        }
      } catch (_) {
        responderErro(res, 400, 'URL_INVALIDA', 'URL invalida.');
        return;
      }

      req.query = query;
      req.caminho = caminho;

      const metodo = (req.method || 'GET').toUpperCase();

      // Procura a rota ANTES de ler o corpo: assim uma rota inexistente
      // responde 404 sem consumir o stream da requisicao.
      let rotaEncontrada = null;
      let matchEncontrado = null;

      for (const rota of rotas) {
        if (rota.metodo !== metodo) continue;
        const match = rota.regex.exec(caminho);
        if (match) {
          rotaEncontrada = rota;
          matchEncontrado = match;
          break;
        }
      }

      if (!rotaEncontrada) {
        // Distingue 404 de 405
        const caminhoExiste = rotas.some((r) => r.regex.test(caminho));

        if (caminhoExiste) {
          responderErro(res, 405, 'METODO_NAO_PERMITIDO',
            `Metodo ${metodo} nao permitido em ${caminho}.`);
        } else {
          responderErro(res, 404, 'ROTA_NAO_ENCONTRADA',
            `Rota ${caminho} nao encontrada.`);
        }
        return;
      }

      req.params = extrairParametros(matchEncontrado, rotaEncontrada.nomes);

      // Corpo: lido antes dos handlers, para que req.body exista
      try {
        await prepararCorpo(req);
      } catch (erro) {
        if (erro.codigo === 'CORPO_INVALIDO') {
          responderErro(res, 400, 'CORPO_INVALIDO', erro.message);
          return;
        }
        if (erro.codigo === 'CORPO_MUITO_GRANDE') {
          responderErro(res, 413, 'CORPO_MUITO_GRANDE', erro.message);
          return;
        }
        console.error(`[roteador] falha ao ler corpo em ${metodo} ${caminho}:`, erro);
        responderErro(res, 400, 'CORPO_INVALIDO', 'Nao foi possivel ler o corpo da requisicao.');
        return;
      }

      // Executa a cadeia de handlers
      try {
        await executarCadeia(rotaEncontrada.handlers, req, res);
      } catch (erro) {
        console.error(`[roteador] erro em ${metodo} ${caminho}:`, erro);
        responderErro(res, 500, 'ERRO_INTERNO', 'Erro ao processar a requisicao.');
      }
    },
  };

  return roteador;
}

module.exports = { criarRoteador, compilarCaminho, lerCorpoBruto };