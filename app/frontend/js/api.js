// ============================================================================
// Cliente HTTP do frontend
//
// Unico ponto de saida para a API. Nenhuma tela chama fetch direto.
//
// Envelope padrao de TODAS as rotas do backend:
//   sucesso: { ok: true, ...dados }
//   erro:    { ok: false, erro: 'CODIGO', mensagem: 'texto', ...extras }
//
// ---------------------------------------------------------------------------
// v7 (18/11/2026, Etapa 17) — FECHAMENTO, CIENCIA E AUDITORIA
//
// A Etapa 17 escreve quatro telas e nenhuma delas conseguia chamar o backend:
// o api.js parava em gerarRelatorio/listaRelatorios/detalheRelatorio/
// baixarRelatorio. Faltavam as rotas de fechamento, de ciencia e de auditoria.
//
// TRES GRUPOS NOVOS:
//
//   1. fechamento(mes), fecharPeriodo(...), reabrirPeriodo(...)
//      POST /api/fechamento e DELETE /api/fechamento/:mes exigem autorId de
//      admin ativo no servidor; a tela apenas repassa o id da sessao.
//
//      OBSERVACAO DE CONTRATO: a reabertura envia MOTIVO E AUTOR NO CORPO, e
//      nao na query string. Funciona porque requisitar() monta o corpo em
//      qualquer metodo, e o roteador do backend interpreta corpo em DELETE
//      (METODOS_COM_CORPO inclui DELETE).
//
//   2. cienciaDaEmissao(id), registrarCiencia(id, dados)
//      A rota de ciencia mora em rotas-relatorio.js, nao em rotas-ciencia.js:
//      a via assinada nasce de uma emissao, e separar exigiria importacao
//      cruzada. O nome do arquivo nao muda o caminho HTTP.
//
//      GET /:id/ciencia devolve periodo + ciencia.resumo + ciencia.vias numa
//      chamada so — e o que fecha a divida 46 do lado do cliente.
//
//   3. auditoriaCadeia(params)
//      Leitura pura. ?elos=1 traz a lista de elos com o check de encadeamento
//      por elo, que a tela de auditoria desenha.
//
// ---------------------------------------------------------------------------
// v6 (18/11/2026, Etapa 16) — CORRECAO DE HORARIO DA BATIDA
//
// 1. NOVO Api.corrigirHorario(). Rota POST /api/triagem/ajuste-horario (v11).
//    Corrige o horario VIGENTE de uma marcacao existente sem tocar no horario
//    original: grava timestamp_ajustado, e o motor le o COALESCE.
//
//    NAO e cancelamento e relancamento. O horario original permanece, a
//    cadeia de marcacao continua integra (o hash cobre timestamp_servidor), e
//    a correcao entra como fato novo na trilha de ajuste com campo
//    'marcacao_editada', autor e motivo.
//
//    Erros de negocio relevantes para a tela:
//      409 PERIODO_FECHADO     — o mes esta fechado; reabrir primeiro
//      409 DIA_JA_DECIDIDO     — e.status_atual traz o status vigente
//      409 ORDEM_INVALIDA      — e.anterior e e.posterior trazem os vizinhos
//      409 MARCACAO_JA_EXISTE  — e.marcacao_existente traz o timestamp
//      404 MARCACAO_CANCELADA  — e.cancelada_em traz quando foi cancelada
//      400 NADA_A_ALTERAR      — o horario informado ja e o vigente
//      400 HORA_INVALIDA       — fora de HH:MM
//      400 MOTIVO_OBRIGATORIO  — a correcao sempre exige motivo
//      400 AUTOR_OBRIGATORIO   — sem autor nao ha rastreabilidade
//      403 SEM_PERMISSAO_ADMIN — autor sem papel admin
//
//    OBSERVACAO DE CONTRATO: a rota aceita UMA correcao por chamada. Corrigir
//    duas batidas do mesmo dia exige duas chamadas SEQUENCIAIS — em paralelo, a
//    segunda validaria a ordem do ciclo contra o estado anterior a primeira e
//    uma correcao valida seria recusada por ORDEM_INVALIDA. A tela de triagem
//    ja respeita essa ordem.
//
// 2. Api.listarAjustes() ganhou 'incluirEdicoes'. A rota v11 devolve, por
//    padrao, APENAS campo='marcacao_criada' — a lista que a tela usa para
//    "Cancelar batida" nao deve mostrar edicao de horario, porque cancelar uma
//    edicao nao existe. Com incluirEdicoes=1 a resposta traz tambem as linhas
//    de 'marcacao_editada', uteis para auditoria e para a tela de historico.
//
// ---------------------------------------------------------------------------
// v5 (11/11/2026, Etapa 11) — CANCELAMENTO E LISTA DE AJUSTES
// v4 (11/11/2026, Etapa 11) — AJUSTE E DECIDIDOS
// v3 (06/11/2026, Etapa 8.5) — LOGIN ADMINISTRATIVO E SENHA
// v2 (05/11/2026) — quatro defeitos encontrados na Etapa 7:
//   1. ErroApi NAO CARREGAVA O CORPO DO ERRO.
//   2. NAO HAVIA SUPORTE A Authorization.
//   3. MARCAR ENVIAVA O TOKEN NO CORPO.
//   4. ROTAS ERRADAS.
// ============================================================================

(function (global) {
  'use strict';

  /**
   * Erro de API com codigo de negocio, nao apenas mensagem.
   *
   * Campos: codigo, mensagem, message, status, dados.
   *
   * Campos extras do corpo sao tambem copiados para o topo do objeto quando
   * o nome nao colide. CONSEQUENCIA PRATICA: as rotas devolvem extras uteis —
   * 'status_atual' em DIA_JA_DECIDIDO, 'marcacao_existente' em
   * MARCACAO_JA_EXISTE, 'dispositivo' em NAO_E_AJUSTE, 'cancelada_em' em
   * JA_CANCELADA, 'anterior'/'posterior' em ORDEM_INVALIDA, 'total' e
   * 'pendentes' em BACKLOG_ABERTO, 'situacao_atual' em CIENCIA_JA_REGISTRADA,
   * e 'emissao_existente' em JA_EMITIDO_OFICIAL.
   */
  function ErroApi(codigo, mensagem, status, dados) {
    Error.call(this);
    this.name = 'ErroApi';
    this.codigo = codigo || 'ERRO_DESCONHECIDO';
    this.mensagem = mensagem || 'Falha na requisicao.';
    this.message = this.mensagem;
    this.status = status || 0;
    this.dados = dados || null;

    if (dados && typeof dados === 'object') {
      var reservados = { codigo: 1, mensagem: 1, message: 1, status: 1, dados: 1, ok: 1, erro: 1, name: 1 };
      Object.keys(dados).forEach(function (chave) {
        if (reservados[chave]) return;
        if (this[chave] !== undefined) return;
        this[chave] = dados[chave];
      }, this);
    }

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, ErroApi);
    }
  }

  ErroApi.prototype = Object.create(Error.prototype);
  ErroApi.prototype.constructor = ErroApi;

  /**
   * Executa uma requisicao e devolve o corpo parseado.
   * Nunca devolve a resposta crua: devolve dados ou lanca ErroApi.
   *
   * opcoes: { metodo, corpo, token, timeoutMs, sinal }
   */
  async function requisitar(caminho, opcoes) {
    var config = opcoes || {};
    var metodo = config.metodo || 'GET';
    var corpo = config.corpo === undefined ? null : config.corpo;
    var token = config.token || null;
    var timeoutMs = config.timeoutMs || 15000;
    var sinal = config.sinal || null;

    var controlador = new AbortController();
    var temporizador = setTimeout(function () {
      controlador.abort();
    }, timeoutMs);

    if (sinal) {
      if (sinal.aborted) {
        controlador.abort();
      } else {
        sinal.addEventListener('abort', function () {
          controlador.abort();
        }, { once: true });
      }
    }

    var fetchConfig = {
      method: metodo,
      headers: { Accept: 'application/json' },
      signal: controlador.signal,
    };

    if (token) {
      fetchConfig.headers['Authorization'] = 'Bearer ' + token;
    }

    if (corpo !== null) {
      fetchConfig.headers['Content-Type'] = 'application/json';
      fetchConfig.body = JSON.stringify(corpo);
    }

    var resposta;
    try {
      resposta = await fetch(caminho, fetchConfig);
    } catch (e) {
      clearTimeout(temporizador);
      if (e && e.name === 'AbortError') {
        throw new ErroApi('TEMPO_ESGOTADO', 'O servidor demorou para responder.');
      }
      throw new ErroApi('REDE', 'Nao foi possivel falar com o servidor. Ele esta rodando?');
    }
    clearTimeout(temporizador);

    // 402 = licenca negada. Precisa ser distinguido do 401: o 401 manda a
    // pessoa para o login, e o 402 tem que mostrar o aviso com o botao
    // "Consultar agora". Tratar os dois igual deixava o cliente num loop de
    // login sem entender por que nao entra.
    if (resposta.status === 402) {
      var corpoLic = null;
      try { corpoLic = await resposta.json(); } catch (_) { /* sem corpo */ }
      throw new ErroApi(
        'LICENCA_BLOQUEADA',
        (corpoLic && corpoLic.mensagem) || 'Este sistema esta bloqueado.',
        402,
        corpoLic
      );
    }

    if (resposta.status === 401 || resposta.status === 403) {
      var corpoErro = null;
      try { corpoErro = await resposta.json(); } catch (_) { /* sem corpo */ }
      throw new ErroApi(
        (corpoErro && corpoErro.erro) ||
          (resposta.status === 403 ? 'SEM_PERMISSAO' : 'NAO_AUTENTICADO'),
        (corpoErro && corpoErro.mensagem) || (
          resposta.status === 403
            ? 'Voce nao tem permissao para esta acao.'
            : 'Sessao expirada ou inexistente.'
        ),
        resposta.status,
        corpoErro
      );
    }

    var dados;
    try {
      dados = await resposta.json();
    } catch (_) {
      throw new ErroApi(
        'RESPOSTA_INVALIDA',
        'O servidor respondeu em formato inesperado (HTTP ' + resposta.status + ').',
        resposta.status
      );
    }

    if (!resposta.ok || !dados || dados.ok === false) {
      throw new ErroApi(
        (dados && dados.erro) || 'ERRO_HTTP',
        (dados && dados.mensagem) || 'Falha na requisicao (HTTP ' + resposta.status + ').',
        resposta.status,
        dados
      );
    }

    return dados;
  }

  function extrairNomeArquivo(cabecalho) {
    if (!cabecalho) return 'arquivo.pdf';
    var m = /filename="?([^";]+)"?/i.exec(cabecalho);
    return m ? m[1] : 'arquivo.pdf';
  }

  async function baixarArquivo(caminho, opcoes) {
    var config = opcoes || {};
    var timeoutMs = config.timeoutMs || 30000;
    var token = config.token || null;

    var controlador = new AbortController();
    var temporizador = setTimeout(function () {
      controlador.abort();
    }, timeoutMs);

    var cabecalhos = {};
    if (token) cabecalhos['Authorization'] = 'Bearer ' + token;

    var resposta;
    try {
      resposta = await fetch(caminho, { headers: cabecalhos, signal: controlador.signal });
    } catch (e) {
      clearTimeout(temporizador);
      throw new ErroApi('REDE', 'Nao foi possivel baixar o arquivo.');
    }
    clearTimeout(temporizador);

    if (!resposta.ok) {
      var corpoErro = null;
      try { corpoErro = await resposta.json(); } catch (_) { /* pode ser binario */ }
      throw new ErroApi(
        (corpoErro && corpoErro.erro) || 'DOWNLOAD_FALHOU',
        (corpoErro && corpoErro.mensagem) ||
          'Falha ao baixar o arquivo (HTTP ' + resposta.status + ').',
        resposta.status,
        corpoErro
      );
    }

    var blob = await resposta.blob();
    return {
      blob: blob,
      nomeArquivo: extrairNomeArquivo(resposta.headers.get('Content-Disposition')),
      hash: resposta.headers.get('X-Hash-Sha256') || null,
    };
  }

  function salvarBlob(blob, nomeArquivo) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nomeArquivo || 'arquivo.pdf';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  function montarQuery(pares) {
    var partes = [];
    Object.keys(pares).forEach(function (chave) {
      var valor = pares[chave];
      if (valor === null || valor === undefined || valor === '' || valor === false) return;
      partes.push(chave + '=' + encodeURIComponent(valor));
    });
    return partes.length > 0 ? '?' + partes.join('&') : '';
  }

  // ------------------------------------------------------------- API publica
  var Api = {
    ErroApi: ErroApi,
    requisitar: requisitar,
    baixarArquivo: baixarArquivo,
    salvarBlob: salvarBlob,
    montarQuery: montarQuery,

    // ---------------------------------------------------------- ponto
    // ---------------------------------------------------------- licenca
    // Sem token de proposito: a tela precisa reconsultar justamente quando a
    // licenca esta' negada, e nesse estado nao ha sessao.
    estadoLicenca: function () {
      return requisitar('/api/licenca/estado', { timeoutMs: 8000 });
    },

    consultarLicenca: function () {
      return requisitar('/api/licenca/consultar', {
        metodo: 'POST',
        timeoutMs: 20000,
      });
    },

    login: function (usuario, senha) {
      return requisitar('/api/ponto/login', {
        metodo: 'POST',
        corpo: { usuario: usuario, senha: senha },
      });
    },

    loginAdmin: function (usuario, senha) {
      return requisitar('/api/admin/login', {
        metodo: 'POST',
        corpo: { usuario: usuario, senha: senha },
      });
    },

    estadoDoDia: function (colaboradorId) {
      return requisitar('/api/ponto/estado?colaboradorId=' + encodeURIComponent(colaboradorId));
    },

    marcar: function (token, tipo) {
      return requisitar('/api/ponto/marcar', {
        metodo: 'POST',
        token: token,
        corpo: { tipo: tipo },
      });
    },

    relogio: function (forcar) {
      return requisitar('/api/ponto/relogio' + (forcar ? '?forcar=1' : ''));
    },

    // ---------------------------------------------------------- colaborador
    listarColaboradores: function (token) {
      return requisitar('/api/colaboradores', { token: token || null });
    },

    detalheColaborador: function (id, token) {
      return requisitar('/api/colaboradores/' + encodeURIComponent(id), { token: token || null });
    },

    // ---------------------------------------------------------- calculo
    /**
     * SEM TOKEN: a rota de leitura nao exige sessao.
     *
     * Desde a Etapa 16 a resposta traz 'marcacoes' com id, tipo,
     * horario_servidor, horario_vigente, ajustado, timestamp_servidor e
     * timestamp_ajustado — e a fonte que a triagem usa no modal de correcao.
     */
    calculoDia: function (colaboradorId, data, token) {
      return requisitar(
        '/api/calculo/dia?colaboradorId=' + encodeURIComponent(colaboradorId) +
        '&data=' + encodeURIComponent(data), { token: token || null }
      );
    },

    // ---------------------------------------------------------- batidas
    //
    // Lista as batidas do mes com id, horario vigente e o estado calculado do
    // dia. Antes desta rota o administrador nao tinha onde ver as batidas:
    // calculoPeriodo devolve o dia calculado (sem id) e calculoDia exige um
    // dia e um colaborador por chamada. Sem id nao ha como corrigir horario.
    batidas: function (params, token) {
      var p = params || {};
      return requisitar('/api/batidas' + montarQuery({
        mes: p.mes,
        colaboradorId: p.colaboradorId,
        tipo: p.tipo,
      }), { token: token || null });
    },

    calculoPeriodo: function (colaboradorId, mes, token) {
      return requisitar(
        '/api/calculo/periodo?colaboradorId=' + encodeURIComponent(colaboradorId) +
        '&mes=' + encodeURIComponent(mes), { token: token || null }
      );
    },

    // ---------------------------------------------------------- triagem
    pendencias: function (params, token) {
      var p = params || {};
      return requisitar('/api/triagem/pendencias' + montarQuery({
        mes: p.mes,
        colaboradorId: p.colaboradorId,
        incluirHoje: p.incluirHoje ? '1' : null,
      }), { token: token || null });
    },

    // O resumo precisa da MESMA janela da lista. A lista ja' pedia
    // incluirHoje=1 e o resumo nao: a tela mostrava as pendencias de hoje
    // na lista e "Tudo em dia" nos cartoes, com o backlog contando so' ate
    // ontem. Sem este parametro os dois nunca concordam no dia corrente.
    resumoTriagem: function (mes, token, incluirHoje) {
      return requisitar('/api/triagem/resumo' + montarQuery({
        mes: mes,
        incluirHoje: incluirHoje ? '1' : null,
      }), { token: token || null });
    },

    decididos: function (params, token) {
      var p = params || {};
      return requisitar('/api/triagem/decididos' + montarQuery({
        mes: p.mes,
        colaboradorId: p.colaboradorId,
      }), { token: token || null });
    },

    decidir: function (colaboradorId, data, status, motivo, decididoPor, token) {
      return requisitar('/api/triagem/decidir', {
        metodo: 'POST',
        token: token || null,
        corpo: {
          colaboradorId: colaboradorId,
          data: data,
          status: status,
          motivo: motivo,
          decididoPor: decididoPor,
        },
      });
    },

    reverterDecisao: function (colaboradorId, data, token) {
      return requisitar(
        '/api/triagem/decidir?colaboradorId=' + encodeURIComponent(colaboradorId) +
        '&data=' + encodeURIComponent(data),
        { metodo: 'DELETE', token: token || null }
      );
    },

    criarAjuste: function (dados, token) {
      var d = dados || {};
      return requisitar('/api/triagem/ajuste', {
        metodo: 'POST',
        token: token || null,
        corpo: {
          colaboradorId: d.colaboradorId,
          data: d.data,
          tipo: d.tipo,
          hora: d.hora,
          motivo: d.motivo,
          autorId: d.autorId,
        },
      });
    },

    /**
     * Corrige o horario de uma batida existente (Etapa 16).
     *
     * DIFERENCA EM RELACAO A criarAjuste E cancelarAjuste: aqui a batida JA
     * EXISTE. Nao se cria nada e nao se cancela nada — corrige-se o horario
     * vigente de uma marcacao que ja esta no banco.
     *
     * O QUE O BACKEND FAZ:
     *   1. grava timestamp_ajustado, ajustado_por, ajustado_em e motivo_ajuste
     *      na propria marcacao. timestamp_servidor NAO e tocado;
     *   2. insere um ajuste com campo='marcacao_editada', valor_original (o
     *      horario vigente anterior) e valor_corrigido (o novo);
     *   3. grava o elo na cadeia ajuste_hash, na mesma transacao;
     *   4. registra auditoria.
     *
     * CONSEQUENCIA: o calculo do dia, o espelho em PDF e a timeline passam a
     * usar o horario corrigido; o horario original continua verificavel pela
     * cadeia de hash da marcacao.
     *
     * UMA CORRECAO POR CHAMADA, de proposito: o backend grava um elo por
     * fato. Corrigir duas batidas em paralelo faria a segunda validar a ordem
     * do ciclo contra o estado anterior a primeira, e uma correcao valida
     * seria recusada com ORDEM_INVALIDA. Chame em sequencia.
     */
    corrigirHorario: function (marcacaoId, horario, motivo, autorId, token) {
      return requisitar('/api/triagem/ajuste-horario', {
        metodo: 'POST',
        token: token || null,
        corpo: {
          marcacaoId: marcacaoId,
          horario: horario,
          motivo: motivo,
          autorId: autorId,
        },
      });
    },

    cancelarAjuste: function (marcacaoId, motivo, autorId, token) {
      return requisitar('/api/triagem/ajuste' + montarQuery({
        marcacaoId: marcacaoId,
        motivo: motivo,
        autorId: autorId,
      }), { metodo: 'DELETE', token: token || null });
    },

    /**
     * incluirEdicoes=true (Etapa 16) traz tambem as linhas de
     * campo='marcacao_editada'. O padrao e NAO trazer: a tela usa esta lista
     * para o bloco "Ajustes do periodo", que renderiza "Cancelar batida" em
     * cada linha — e cancelar uma edicao de horario nao existe.
     */
    listarAjustes: function (params, token) {
      var p = params || {};
      return requisitar('/api/triagem/ajustes' + montarQuery({
        mes: p.mes,
        de: p.de,
        ate: p.ate,
        colaboradorId: p.colaboradorId,
        incluirCancelados: p.incluirCancelados ? '1' : null,
        incluirEdicoes: p.incluirEdicoes ? '1' : null,
      }), { token: token || null });
    },

    criarFeriado: function (data, descricao, confirmadoPor, token) {
      return requisitar('/api/triagem/feriado', {
        metodo: 'POST',
        token: token || null,
        corpo: { data: data, descricao: descricao, confirmadoPor: confirmadoPor },
      });
    },

    removerFeriado: function (data, token) {
      return requisitar('/api/triagem/feriado?data=' + encodeURIComponent(data), {
        metodo: 'DELETE',
        token: token || null,
      });
    },

    // ---------------------------------------------------------- fechamento (v7)
    /**
     * Estado do periodo (Etapa 12).
     *
     * DUAS FORMAS DE RESPOSTA, e a tela tem de tratar as duas:
     *
     *   parcial:     { ok, mes, estado: 'parcial', fechamento: null,
     *                  ultimo_fechamento: { id, versao, fechado_em, reaberto_em,
     *                                       motivo_reabertura } | null }
     *
     *   consolidado: { ok, mes, estado: 'consolidado',
     *                  fechamento: { id, mes, versao, fechadoEm, fechadoPor,
     *                                fechadoPorNome, observacao, hashResumo,
     *                                reabertoEm, reabertoPor, motivoReabertura },
     *                  snapshot:   { mes, colaboradores, totais, linhas: [...] },
     *                  integridade:{ integra, esperado, gravado } }
     *
     * ATENCAO: snapshot.linhas traz colaborador_id e NAO traz o nome — o
     * SELECT de fechamento_snapshot nao faz JOIN com colaborador. Quem for
     * exibir a tabela precisa cruzar com listarColaboradores().
     */
    fechamento: function (mes, token) {
      return requisitar('/api/fechamento/' + encodeURIComponent(mes),
        { token: token || null });
    },

    /**
     * Fecha o mes. Exige backlog de pendencias ZERADO.
     *
     * Erros de negocio relevantes para a tela:
     *   409 BACKLOG_ABERTO   — e.total traz a contagem, e.pendentes[] traz
     *                          ate 20 itens {data, colaboradorId,
     *                          colaboradorNome, tipo}; e.periodo {de, ate}
     *   409 JA_FECHADO       — e.versao e e.fechadoEm da versao vigente
     *   400 MES_FUTURO       — nao se fecha mes que ainda nao comecou
     *   400 MES_INVALIDO     — formato fora de YYYY-MM
     *   400 AUTOR_OBRIGATORIO— sem autor nao ha rastreabilidade
     *   403 SEM_PERMISSAO_ADMIN
     *   404 NAO_ENCONTRADO   — autor inexistente ou inativo
     */
    fecharPeriodo: function (mes, autorId, observacao, token) {
      return requisitar('/api/fechamento', {
        metodo: 'POST',
        token: token || null,
        corpo: {
          mes: mes,
          autorId: autorId,
          observacao: observacao || null,
        },
      });
    },

    /**
     * Reabre o mes. Motivo e autor vao NO CORPO, nao na query string.
     *
     * O roteador do backend interpreta corpo em DELETE (METODOS_COM_CORPO
     * inclui DELETE), entao o corpo chega em req.body como em qualquer POST.
     *
     * O snapshot NAO e recalculado ao reabrir: ele fica imutavel como prova do
     * que foi fechado, e o proximo fechamento e uma versao nova.
     *
     * Erros de negocio relevantes para a tela:
     *   409 NAO_FECHADO      — o mes nao esta fechado
     *   400 MOTIVO_OBRIGATORIO
     *   400 AUTOR_OBRIGATORIO
     *   400 MES_INVALIDO
     *   403 SEM_PERMISSAO_ADMIN
     *   404 NAO_ENCONTRADO
     */
    reabrirPeriodo: function (mes, motivo, autorId, token) {
      return requisitar('/api/fechamento/' + encodeURIComponent(mes), {
        metodo: 'DELETE',
        token: token || null,
        corpo: {
          motivo: motivo,
          autorId: autorId,
        },
      });
    },

    // ---------------------------------------------------------- relatorio
    gerarRelatorio: function (mes, escopo, alvos, emitidoPor, token) {
      var corpo = {
        mes: mes,
        escopo: escopo,
        emitidoPor: emitidoPor,
      };
      if (escopo === 'individual') corpo.colaboradorId = alvos;
      if (escopo === 'multiplo') corpo.colaboradores = alvos;
      return requisitar('/api/relatorio/gerar', {
        metodo: 'POST',
        token: token || null,
        corpo: corpo,
      });
    },

    listaRelatorios: function (mes, escopo, token) {
      return requisitar('/api/relatorio/lista' + montarQuery({
        mes: mes,
        escopo: escopo,
      }), { token: token || null });
    },

    detalheRelatorio: function (id) {
      return requisitar('/api/relatorio/' + encodeURIComponent(id));
    },

    // O TOKEN E OBRIGATORIO (corrigido em 01/12/2026).
    //
    // Esta rota passou a exigir sessao de admin quando as 16 rotas de leitura
    // foram fechadas. A versao anterior nao enviava token, tomava 401 e o 401
    // era interpretado como sessao expirada — o usuario clicava em "Baixar" e
    // voltava para o login. Defeito meu, na mesma leva das correcoes de
    // seguranca.
    baixarRelatorio: function (id, token) {
      return baixarArquivo(
        '/api/relatorio/' + encodeURIComponent(id) + '/pdf',
        { token: token || null }
      );
    },

    // ---------------------------------------------------------- ciencia (v7)
    /**
     * Vias assinadas de uma emissao + estado do periodo (Etapa 14).
     *
     * ESTA ROTA FECHA A DIVIDA 46: devolve tudo numa chamada.
     *
     *   { ok, emissao: { id, mes_referencia, escopo, versao, estado, hash_pdf,
     *                    emitido_em, download },
     *     periodo: { estado_atual_do_periodo, versao_fechamento,
     *                hash_fechamento },
     *     ciencia: { resumo, vias: [{ id, colaborador_id, colaborador_nome,
     *                                 colaborador_matricula, situacao,
     *                                 situacao_rotulo, observacao,
     *                                 registrado_por, registrado_por_nome,
     *                                 registrado_em }] } }
     *
     * situacao_rotulo ja vem traduzido pelo dominio — a tela nao traduz.
     */
    cienciaDaEmissao: function (id, token) {
      return requisitar('/api/relatorio/' + encodeURIComponent(id) + '/ciencia', {
        token: token || null,
      });
    },

    /**
     * Registra a via de UM colaborador (Etapa 14).
     *
     * UMA VIA POR VEZ, de proposito: cada folha e assinada individualmente, e
     * as vias chegam ao RH em ordem imprevisivel. Um endpoint de lote
     * obrigaria a esperar a ultima para registrar a primeira.
     *
     * NAO se aplica PERIODO_FECHADO aqui: registrar o recebimento e ato
     * POSTERIOR ao fechamento por natureza.
     *
     * Erros de negocio relevantes para a tela:
     *   409 CIENCIA_JA_REGISTRADA — e.situacao_atual traz a situacao vigente;
     *                               nada volta a 'pendente'
     *   404 COLABORADOR_FORA_DA_EMISSAO
     *   404 NAO_ENCONTRADO        — emissao inexistente
     *   400 SITUACAO_INVALIDA
     *   400 AUTOR_OBRIGATORIO
     *   403 SEM_PERMISSAO_ADMIN
     *
     * IDEMPOTENCIA: repetir a MESMA situacao devolve 200 com
     * ja_registrado:true e alterado:false, sem tocar registrado_em.
     */
    registrarCiencia: function (emissaoId, dados, token) {
      var d = dados || {};
      return requisitar('/api/relatorio/' + encodeURIComponent(emissaoId) + '/ciencia', {
        metodo: 'POST',
        token: token || null,
        corpo: {
          colaboradorId: d.colaboradorId,
          situacao: d.situacao,
          observacao: d.observacao || null,
          registradoPor: d.registradoPor,
        },
      });
    },

    // ---------------------------------------------------------- auditoria (v7)
    /**
     * Cadeia de hash da trilha de ajustes (Etapa 15, divida 43).
     *
     *   GET /api/auditoria/cadeia                          todos
     *   GET /api/auditoria/cadeia?colaboradorId=3          um
     *   GET /api/auditoria/cadeia?colaboradorId=3&elos=1   com a lista de elos
     *
     * Resposta: { ok, escopo: 'todos'|'colaborador', gerado_em, inclui_elos,
     *             resumo: { colaboradores_verificados, cadeias_integras,
     *                       cadeias_quebradas, total_elos },
     *             cadeias: [{ colaborador_id, colaborador_nome,
     *                         colaborador_matricula, integra, elos, quebras,
     *                         lista_elos? }] }
     *
     * Com elos=1, cada item de lista_elos traz: ordem, elo_id, ajuste_id,
     * campo, marcacao_id, motivo, valor_original, valor_corrigido, autor_id,
     * autor_nome, criado_em, hash_anterior, hash_atual,
     * encadeia_com_anterior, quebra_apontada_pelo_dominio, elo_integro.
     *
     * O veredito de integridade vem de ajusteHash.verificarCadeia — a MESMA
     * funcao do re-seed. Nao ha segunda implementacao da verificacao.
     *
     * LEITURA PURA: nenhum verbo de escrita. A cadeia nao se corrige por HTTP.
     */
    auditoriaCadeia: function (params, token) {
      var p = params || {};
      return requisitar('/api/auditoria/cadeia' + montarQuery({
        colaboradorId: p.colaboradorId,
        elos: p.elos ? '1' : null,
      }), { token: token || null });
    },

    // ---------------------------------------------------------- admin: escrita
    criarColaborador: function (dados, token) {
      return requisitar('/api/colaboradores', {
        metodo: 'POST',
        token: token || null,
        corpo: dados,
      });
    },

    atualizarColaborador: function (id, dados, token) {
      return requisitar('/api/colaboradores/' + encodeURIComponent(id), {
        metodo: 'PUT',
        token: token || null,
        corpo: dados,
      });
    },

    alterarSenha: function (id, senhaAtual, senhaNova, confirmacao, token) {
      return requisitar('/api/colaboradores/' + encodeURIComponent(id) + '/senha', {
        metodo: 'PUT',
        token: token || null,
        corpo: {
          senhaAtual: senhaAtual,
          senhaNova: senhaNova,
          confirmacao: confirmacao,
        },
      });
    },

    criarEscala: function (colaboradorId, dados, token) {
      return requisitar('/api/colaboradores/' + encodeURIComponent(colaboradorId) + '/escala', {
        metodo: 'POST',
        token: token || null,
        corpo: dados,
      });
    },

    listarEscalas: function (colaboradorId, token) {
      return requisitar('/api/escalas?colaboradorId=' + encodeURIComponent(colaboradorId),
        { token: token || null });
    },

    /**
     * Grava a GRADE DOS SETE DIAS de uma vez (tela nova, 01/12/2026).
     *
     * Uma rota so, e nao sete chamadas de criarEscala: cada criacao vira uma
     * vigencia e a checagem de sobreposicao recusaria a segunda. A semana e
     * um ato.
     */
    salvarSemana: function (colaboradorId, dados, token) {
      return requisitar('/api/colaboradores/' + encodeURIComponent(colaboradorId) + '/escala-semana', {
        metodo: 'POST',
        token: token || null,
        corpo: dados,
      });
    },

    escalaVigente: function (colaboradorId, data, token) {
      return requisitar('/api/escalas/vigente?colaboradorId=' + encodeURIComponent(colaboradorId) +
        '&data=' + encodeURIComponent(data), { token: token || null });
    },
  };

  global.Api = Api;
})(window);