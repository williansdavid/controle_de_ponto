// ============================================================================
// Tela de relatorios — v4 (Etapa 17)
//
// AQUI O ESPELHO E EMITIDO. O fechamento congela o periodo; esta tela produz o
// documento a partir do que foi congelado — ou avisa que o periodo ainda esta
// aberto e o documento saira PARCIAL.
//
// ---------------------------------------------------------------------------
// v4 (18/11/2026) — BOTAO "CIENCIA" NA LINHA DA EMISSAO
//
// O problema que esta versao resolve: desde a v6 do componentes-v2.js a Ciencia
// e ITEM DE MENU. Clicado sem parametro, abre no estado "Nenhuma emissao
// selecionada", que orienta a usar o botao "Ciencia" na linha de uma emissao —
// e esse botao nao existia. A tela mandava para um caminho inexistente.
//
// A coluna de acao passa a ter dois botoes: "Ciencia" e "Baixar". O primeiro
// navega para #/ciencia?emissao=<id>; o segundo baixa o PDF.
//
// POR QUE A ACAO DE CIENCIA FICA ANTES DO DOWNLOAD: ciencia e o passo seguinte
// do ciclo mensal — emite, imprime, coleta assinatura, registra o recebimento.
// Baixar e a acao de conferencia, que pode se repetir a qualquer momento. A
// ordem na tela sugere a ordem do processo.
//
// POR QUE O BOTAO NAO APARECE PARA EMISSAO SEM VIA: toda emissao cria uma via
// por colaborador na mesma transacao (v4 de rotas-relatorio.js). Emissao sem
// via nao existe no sistema, entao nao ha o que condicionar.
//
// ---------------------------------------------------------------------------
// v3 (18/11/2026) — A FAIXA DISTINGUE TRES SITUACOES, NAO UMA
//
// A faixa da v2 lia um unico campo: resposta.estado. Se o backend devolvia
// 'parcial', a tela escrevia "Periodo aberto" — e pronto. Mas "periodo aberto"
// cobre tres historias diferentes:
//
//   1. o mes NUNCA foi fechado;
//   2. o mes FOI fechado e depois reaberto, com motivo registrado;
//   3. o mes foi fechado e o registro saiu do banco (re-seed, restauracao).
//
// Nas tres a tela dizia a mesma frase, e o administrador que tinha fechado o mes
// lia "periodo aberto" e concluia que o fechamento nao funcionou.
//
// A resposta de GET /api/fechamento/:mes JA traz `ultimo_fechamento`, com
// versao, data de fechamento, data de reabertura e motivo. A faixa passa a ler
// esse campo e a dizer qual das tres historias e a real.
//
// A terceira mensagem — "nenhum fechamento registrado" — e a que diagnostica:
// se o administrador tem certeza de que fechou, a frase aponta para o banco,
// nao para a tela.
//
// ---------------------------------------------------------------------------
// v2 (18/11/2026) — BOTAO "Gerar" E MEMORIA DE MES
//
// 1. O BOTAO "Gerar relatorio" NASCIA DESABILITADO E NUNCA HABILITAVA.
//    cabecalhoTela() roda UMA vez, na montagem, quando estado.carregando ainda
//    e true. A referencia do botao vive no escopo de montar() e atualizarAcoes()
//    e chamado no topo de redesenharConteudo() — que roda em todo inicio e todo
//    fim de carga.
//
//    ESTE E O TERCEIRO ELEMENTO DA ETAPA 17 COM O MESMO DEFEITO DE ORIGEM:
//    elemento construido na montagem cujo estado depende de dado carregado
//    depois. Regra que fica: elemento que depende de estado carregado se
//    atualiza em funcao de redesenho, nunca no construtor.
//
// 2. O MES NAO SOBREVIVIA A NAVEGACAO ENTRE TELAS. Fechar um mes em #/fechamento
//    e ir para #/relatorios mostrava o mes corrente. Correcao: chave de sessao
//    'ponto.mes.operacao', compartilhada com fechamento.js v3.
//
// ---------------------------------------------------------------------------
// POR QUE ESTA TELA NAO DECIDE SE O DOCUMENTO E OFICIAL
//
// A oficialidade vem do FECHAMENTO, nunca do backlog. Backlog zerado NAO torna
// o documento oficial — oficialidade e ato administrativo (decisao de
// 12/11/2026, rotas-relatorio.js v3).
//
// A tela LE esse estado e o apresenta ANTES do clique. O backend faria a mesma
// classificacao sozinho; a faixa existe para o administrador nao descobrir isso
// na capa do PDF ja emitido.
//
// ---------------------------------------------------------------------------
// TRES ERROS DE NEGOCIO QUE A TELA TRATA COM MENSAGEM PROPRIA
//
//   JA_EMITIDO_OFICIAL  - o mes ja tem emissao oficial deste escopo. O erro traz
//                         emissao_existente com download e ciencia prontos, e a
//                         tela oferece o link em vez de so recusar.
//   ARQUIVO_ADULTERADO  - o hash do PDF em disco nao bate com o gravado. Isso e
//                         adulteracao, nao falha de download.
//   SEM_DADOS           - nenhum colaborador com dados no periodo.
//
// ---------------------------------------------------------------------------
// POR QUE O BOTAO "Gerar" NAO FICA DESABILITADO COM O MES ABERTO
//
// Emitir documento parcial e uso legitimo: o RH as vezes precisa do espelho
// antes do fechamento para conferir com o colaborador. Desabilitar proibiria um
// fluxo real. O que a tela faz e AVISAR, nao impedir.
//
// ---------------------------------------------------------------------------
// DEPENDENCIAS DE CARGA (index.html)
//   api.js, componentes.js, componentes-v2.js, roteador.js, telas/*.js, app.js
//   Usa C.el, C.limpar, C.icone, C.aviso, C.toast, C.esqueleto, C.estadoVazio,
//   C.navAdmin, C.mesExtenso, C.mesExtensoLongo, C.dataHoraBr e C.fecharModal.
// ============================================================================

(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  // ---------------------------------------------------------------------------
  // CHAVE DE MES COMPARTILHADA COM fechamento.js
  //
  // O fluxo real e fechar num mes e emitir no MESMO mes. Sem esta chave, trocar
  // de tela devolve o mes corrente.
  //
  // O regex valida o valor lido: sessionStorage e texto que pode ter sido
  // alterado por versao anterior da tela. Um mes invalido viraria requisicao
  // 400 e mensagem de erro na cara do usuario sem motivo aparente.
  // ---------------------------------------------------------------------------

  var CHAVE_MES_OPERACAO = 'ponto.mes.operacao';
  var RE_MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;

  function lerMesOperacao() {
    try {
      var bruto = sessionStorage.getItem(CHAVE_MES_OPERACAO);
      if (bruto && RE_MES_VALIDO.test(bruto)) return bruto;
    } catch (e) { /* ignora */ }
    return null;
  }

  function gravarMesOperacao(mes) {
    if (!RE_MES_VALIDO.test(String(mes || ''))) return;
    try {
      sessionStorage.setItem(CHAVE_MES_OPERACAO, mes);
    } catch (e) { /* ignora */ }
  }

  // ---------------------------------------------------------------------------
  // ROTULOS — texto que o usuario le, com acento
  // ---------------------------------------------------------------------------

  var ROTULO_ESCOPO = {
    consolidado: 'Consolidado',
    individual: 'Individual',
    multiplo: 'Múltiplo',
  };

  var AJUDA_ESCOPO = {
    consolidado: 'Todos os colaboradores ativos em um documento só.',
    individual: 'Uma folha para um colaborador.',
    multiplo: 'Uma folha para um grupo escolhido.',
  };

  var ROTULO_ESTADO = {
    parcial: 'Parcial',
    oficial: 'Oficial',
  };

  function rotuloEscopo(escopo) {
    return ROTULO_ESCOPO[escopo] || String(escopo || '').replace(/_/g, ' ');
  }

  function rotuloEstado(estado) {
    return ROTULO_ESTADO[estado] || String(estado || '').replace(/_/g, ' ');
  }

  // ---------------------------------------------------------------------------
  // SESSAO — mesmo padrao das demais telas administrativas
  // ---------------------------------------------------------------------------

  function lerSessaoAdmin() {
    try {
      var bruto = sessionStorage.getItem('ponto.sessao.admin');
      return bruto ? JSON.parse(bruto) : null;
    } catch (e) {
      return null;
    }
  }

  function sessaoValida(sessao) {
    if (!sessao || !sessao.token || !sessao.expiraEm) return false;
    var expira = new Date(String(sessao.expiraEm).replace(' ', 'T') + 'Z').getTime();
    return Number.isFinite(expira) && expira > Date.now();
  }

  function voltarAoLogin(motivo) {
    try {
      sessionStorage.removeItem('ponto.sessao.admin');
    } catch (e) { /* ignora */ }
    if (motivo) C.toast(motivo, 'erro');
    if (global.Roteador && typeof global.Roteador.ir === 'function') {
      global.Roteador.ir('login');
    }
  }

  // ---------------------------------------------------------------------------
  // FORMATACAO
  // ---------------------------------------------------------------------------

  function dataBr(data) {
    if (!data) return '--';
    if (C.dataBr) return C.dataBr(data);
    var partes = String(data).slice(0, 10).split('-');
    return partes.length === 3 ? partes[2] + '/' + partes[1] : String(data);
  }

  function dataHoraBr(valor) {
    if (!valor) return '--';
    if (C.dataHoraBr) return C.dataHoraBr(valor);
    return String(valor).slice(0, 16).replace('T', ' ');
  }

  /**
   * Hash truncado do meio.
   *
   * O hash_pdf tem 64 caracteres e nao cabe na coluna. Mostrar so o inicio
   * perderia a cauda, que e onde a comparacao visual costuma ser feita quando
   * alguem confere o cabecalho do PDF contra a tela.
   */
  function hashCurto(hash) {
    if (!hash || typeof hash !== 'string') return '--';
    if (hash.length <= 18) return hash;
    return hash.slice(0, 8) + '…' + hash.slice(-6);
  }

  // ---------------------------------------------------------------------------
  // TELA
  // ---------------------------------------------------------------------------

  function montar(container) {
    var sessao = lerSessaoAdmin();
    if (!sessaoValida(sessao)) {
      voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
      return { destruir: function () { /* nada */ } };
    }

    var token = sessao.token;
    var idAdmin = (sessao.colaborador && sessao.colaborador.id) || null;

    var estado = {
      mes: lerMesOperacao() || C.mesAtual(),
      filtroEscopo: '',
      carregando: true,
      erro: null,
      emissoes: [],
      colaboradores: [],
      periodo: null,      // resposta crua de Api.fechamento(mes)
      enviando: false,
      baixandoId: null,
    };

    var area = C.el('div', { classe: 'relatorios-pagina' });

    // Referencia do botao do cabecalho. O cabecalho e construido uma vez, e
    // este e o ponto que precisa ser atualizado a cada redesenho.
    var botaoGerar = null;

    // =========================================================================
    // MAPA DE NOMES
    // =========================================================================

    function mapaColaboradores() {
      var mapa = {};
      estado.colaboradores.forEach(function (c) {
        mapa[String(c.id)] = c;
      });
      return mapa;
    }

    function nomeDoColaborador(id) {
      var mapa = mapaColaboradores();
      var c = mapa[String(id)];
      if (c && c.nome) return c.nome;
      return id ? 'Colaborador ' + id : '--';
    }

    // Administrador fica fora da lista (04/12/2026): nao bate ponto, logo
    // nao tem espelho para emitir. Antes ele aparecia na selecao e a emissao
    // ou saia com uma folha zerada ou era recusada pelo servidor.
    function colaboradoresAtivos() {
      return estado.colaboradores.filter(function (c) {
        return (c.ativo === 1 || c.ativo === true) && c.papel !== 'admin';
      });
    }

    // =========================================================================
    // SITUACAO DO PERIODO — tres estados, nao dois
    // =========================================================================

    /**
     * Le a resposta de Api.fechamento(mes) e devolve a situacao real.
     *
     * TRES FONTES, EM ORDEM DE CONFIANCA:
     *
     *   1. a presenca do objeto 'fechamento' — o backend so o devolve quando o
     *      mes esta fechado. E a prova mais forte, porque nao depende de string;
     *   2. a string 'estado' — 'consolidado' para fechado, 'parcial' para aberto;
     *   3. 'ultimo_fechamento' — a memoria do que houve, presente apenas no caso
     *      parcial, e o que permite distinguir REABERTO de NUNCA FECHADO.
     *
     * Devolve:
     *   { tipo: 'fechado',  versao, fechadoEm }
     *   { tipo: 'reaberto', versao, fechadoEm, reabertoEm, motivo }
     *   { tipo: 'aberto' }
     */
    function situacaoDoPeriodo() {
      var resposta = estado.periodo || {};
      var fechamento = resposta.fechamento || null;
      var ultimo = resposta.ultimo_fechamento || null;

      if (fechamento || resposta.estado === 'consolidado') {
        return {
          tipo: 'fechado',
          versao: fechamento && Number.isInteger(fechamento.versao)
            ? fechamento.versao
            : (ultimo && Number.isInteger(ultimo.versao) ? ultimo.versao : null),
          fechadoEm: fechamento ? fechamento.fechadoEm : null,
        };
      }

      if (ultimo && ultimo.reaberto_em) {
        return {
          tipo: 'reaberto',
          versao: Number.isInteger(ultimo.versao) ? ultimo.versao : null,
          fechadoEm: ultimo.fechado_em || null,
          reabertoEm: ultimo.reaberto_em,
          motivo: ultimo.motivo_reabertura || null,
        };
      }

      return { tipo: 'aberto' };
    }

    function estaFechado() {
      return situacaoDoPeriodo().tipo === 'fechado';
    }

    // =========================================================================
    // CABECALHO
    // =========================================================================

    function cabecalhoTela() {
      var esquerda = C.el('div', { classe: 'relatorios-cabecalho-texto' }, [
        C.el('span', { classe: 'relatorios-sobrelinha', texto: 'Área administrativa' }),
        C.el('h1', { classe: 'relatorios-titulo', texto: 'Relatórios' }),
        C.el('p', {
          classe: 'relatorios-descricao',
          texto: 'Emitir o espelho de ponto, registrar a ciência e baixar o PDF de cada emissão.',
        }),
      ]);

      var verFechamento = C.el('a', {
        href: '#/fechamento',
        classe: 'botao botao-secundario',
      }, [
        C.icone('chave', 18),
        C.el('span', { texto: 'Ver fechamento' }),
      ]);

      botaoGerar = C.el('button', {
        classe: 'botao',
        type: 'button',
        // Estado inicial aplicado logo depois da montagem por atualizarAcoes().
        // O atributo aqui evita um clique antes de a primeira carga comecar.
        disabled: 'disabled',
        title: 'Aguarde o carregamento',
      }, [
        C.icone('mais', 18),
        C.el('span', { texto: 'Gerar relatório' }),
      ]);
      botaoGerar.addEventListener('click', function () {
        if (estado.carregando || estado.enviando) return;
        abrirGeracao();
      });

      var direita = C.el('div', { classe: 'relatorios-cabecalho-acoes' }, [
        verFechamento,
        botaoGerar,
      ]);

      return C.el('div', { classe: 'relatorios-cabecalho' }, [esquerda, direita]);
    }

    /**
     * Atualiza o estado dos controles do cabecalho.
     *
     * CHAMADA NO TOPO DE redesenharConteudo(), que roda em todo inicio e todo
     * fim de carga. Sem isso o botao fica preso no estado da montagem.
     */
    function atualizarAcoes() {
      if (!botaoGerar) return;
      var ocupado = estado.carregando || estado.enviando;
      botaoGerar.disabled = ocupado;
      botaoGerar.title = estado.carregando
        ? 'Aguarde o carregamento'
        : (estado.enviando ? 'Gerando…' : 'Gerar relatório');
    }

    // =========================================================================
    // NAV E FILTROS
    // =========================================================================

    var areaNav = C.el('div');
    var areaFiltro = C.el('div');

    function atualizarNav() {
      C.limpar(areaNav);
      areaNav.appendChild(C.navAdmin('relatorios', {}));
    }

    /**
     * Barra de filtros.
     *
     * CHAMADA NO INICIO E NO FIM DE carregar(). O do inicio desabilita as
     * setas durante a busca; o do fim reescreve o rotulo do mes.
     */
    function barraFiltro() {
      var ocupado = estado.carregando;

      var setaEsquerda = C.el('button', {
        classe: 'relatorios-seta',
        type: 'button',
        'aria-label': 'Mês anterior',
        title: 'Mês anterior',
        disabled: ocupado ? 'disabled' : null,
      }, [C.icone('chevron-esq', 18)]);
      setaEsquerda.addEventListener('click', function () {
        if (estado.carregando) return;
        estado.mes = C.somarMes(estado.mes, -1);
        gravarMesOperacao(estado.mes);
        carregar();
      });

      var setaDireita = C.el('button', {
        classe: 'relatorios-seta',
        type: 'button',
        'aria-label': 'Próximo mês',
        title: 'Próximo mês',
        disabled: ocupado ? 'disabled' : null,
      }, [C.icone('chevron-dir', 18)]);
      setaDireita.addEventListener('click', function () {
        if (estado.carregando) return;
        estado.mes = C.somarMes(estado.mes, 1);
        gravarMesOperacao(estado.mes);
        carregar();
      });

      var entradaMes = C.el('input', {
        type: 'month',
        id: 'relatorios-mes',
        value: estado.mes,
        'aria-label': 'Mês de referência',
      });
      entradaMes.addEventListener('change', function () {
        if (!entradaMes.value) {
          entradaMes.value = estado.mes;
          return;
        }
        if (entradaMes.value === estado.mes) return;
        estado.mes = entradaMes.value;
        gravarMesOperacao(estado.mes);
        carregar();
      });

      var seletorMes = C.el('label', {
        classe: 'relatorios-mes',
        for: 'relatorios-mes',
      }, [
        C.icone('calendario', 18),
        C.el('span', { texto: C.mesExtenso(estado.mes) }),
        C.icone('chevron-baixo', 16),
        entradaMes,
      ]);

      var selectEscopo = C.el('select', {
        id: 'relatorios-escopo',
        'aria-label': 'Filtrar por escopo',
      }, [
        C.el('option', { value: '', texto: 'Todos os escopos' }),
        C.el('option', { value: 'consolidado', texto: 'Consolidado' }),
        C.el('option', { value: 'individual', texto: 'Individual' }),
        C.el('option', { value: 'multiplo', texto: 'Múltiplo' }),
      ]);
      selectEscopo.value = estado.filtroEscopo || '';
      selectEscopo.addEventListener('change', function () {
        estado.filtroEscopo = selectEscopo.value;
        redesenharConteudo();
      });

      var caixaEscopo = C.el('div', { classe: 'relatorios-filtro-escopo' }, [
        C.icone('documento', 18),
        selectEscopo,
      ]);

      var barra = C.el('div', { classe: 'relatorios-filtros' }, [
        setaEsquerda,
        seletorMes,
        setaDireita,
        caixaEscopo,
      ]);

      if (estado.carregando) {
        barra.appendChild(C.el('span', {
          classe: 'relatorios-carregando',
          texto: 'Carregando…',
          role: 'status',
        }));
      }

      return barra;
    }

    function redesenharFiltro() {
      C.limpar(areaFiltro);
      areaFiltro.appendChild(barraFiltro());
    }

    // =========================================================================
    // FAIXA DE ESTADO DO PERIODO — tres casos
    // =========================================================================

    function faixaPeriodo() {
      var situacao = situacaoDoPeriodo();
      var periodoLabel = C.mesExtenso(estado.mes);

      // ------------------------------------------------------------- FECHADO
      if (situacao.tipo === 'fechado') {
        var detalheFechado = situacao.versao !== null
          ? 'Versão ' + situacao.versao + ' congelada em ' +
            dataHoraBr(situacao.fechadoEm) + '.'
          : 'O período está congelado.';

        return C.el('div', { classe: 'relatorios-faixa relatorios-faixa--ok' }, [
          C.el('span', { classe: 'relatorios-faixa-icone', 'aria-hidden': 'true' }, [
            C.icone('check-circulo', 18),
          ]),
          C.el('div', { classe: 'relatorios-faixa-texto' }, [
            C.el('strong', { texto: 'Período fechado · ' + periodoLabel }),
            C.el('span', {
              texto: detalheFechado + ' A emissão sai como DOCUMENTO OFICIAL.',
            }),
          ]),
        ]);
      }

      // ------------------------------------------------------------ REABERTO
      if (situacao.tipo === 'reaberto') {
        var detalheReaberto = situacao.versao !== null
          ? 'A versão ' + situacao.versao + ' foi fechada' +
            (situacao.fechadoEm ? ' em ' + dataHoraBr(situacao.fechadoEm) : '') +
            ' e REABERTA em ' + dataHoraBr(situacao.reabertoEm) + '.'
          : 'Este período foi fechado e depois reaberto em ' +
            dataHoraBr(situacao.reabertoEm) + '.';

        if (situacao.motivo) {
          detalheReaberto += ' Motivo registrado: ' + situacao.motivo;
        }

        return C.el('div', { classe: 'relatorios-faixa relatorios-faixa--alerta' }, [
          C.el('span', { classe: 'relatorios-faixa-icone', 'aria-hidden': 'true' }, [
            C.icone('info', 18),
          ]),
          C.el('div', { classe: 'relatorios-faixa-texto' }, [
            C.el('strong', {
              texto: 'Período reaberto · ' + periodoLabel,
            }),
            C.el('span', {
              texto: detalheReaberto +
                ' Enquanto estiver aberto, a emissão sai como DOCUMENTO PARCIAL.',
            }),
          ]),
        ]);
      }

      // -------------------------------------------------------- NUNCA FECHADO
      return C.el('div', { classe: 'relatorios-faixa relatorios-faixa--alerta' }, [
        C.el('span', { classe: 'relatorios-faixa-icone', 'aria-hidden': 'true' }, [
          C.icone('info', 18),
        ]),
        C.el('div', { classe: 'relatorios-faixa-texto' }, [
          C.el('strong', {
            texto: 'Nenhum fechamento registrado · ' + periodoLabel,
          }),
          C.el('span', {
            texto: 'O servidor não tem fechamento gravado para este período. ' +
              'A emissão sai como DOCUMENTO PARCIAL. Para o documento oficial, ' +
              'feche o período em Fechamento antes de emitir.',
          }),
        ]),
      ]);
    }

    // =========================================================================
    // TABELA DE EMISSOES
    // =========================================================================

    function emissoesFiltradas() {
      if (!estado.filtroEscopo) return estado.emissoes;
      return estado.emissoes.filter(function (e) {
        return e.escopo === estado.filtroEscopo;
      });
    }

    function celulaAlvos(e) {
      if (e.escopo === 'individual') {
        return nomeDoColaborador(e.colaborador_id);
      }
      if (e.escopo === 'multiplo' && Array.isArray(e.colaboradores_selecionados)) {
        var n = e.colaboradores_selecionados.length;
        return n === 1 ? '1 colaborador' : n + ' colaboradores';
      }
      return 'Todos os ativos';
    }

    /**
     * Botao "Ciencia" da linha (v4).
     *
     * Navega para #/ciencia?emissao=<id>. O parametro chega na tela de ciencia
     * em params.emissao, porque o roteador entrega definir(container, params).
     */
    function botaoCiencia(e) {
      var botao = C.el('button', {
        classe: 'botao botao-secundario botao-pequeno',
        type: 'button',
        title: 'Registrar o recebimento das vias desta emissão',
        'aria-label': 'Ciência da emissão v' + e.versao,
      }, [
        C.icone('check-circulo', 15),
        C.el('span', { texto: 'Ciência' }),
      ]);

      botao.addEventListener('click', function () {
        if (global.Roteador && typeof global.Roteador.ir === 'function') {
          global.Roteador.ir('ciencia', { emissao: e.id });
        }
      });

      return botao;
    }

    function botaoBaixar(e) {
      var baixando = estado.baixandoId === e.id;

      var botao = C.el('button', {
        classe: 'botao botao-secundario botao-pequeno',
        type: 'button',
        disabled: baixando ? 'disabled' : null,
        title: 'Baixar o PDF desta emissão',
      }, [
        C.icone('download', 15),
        C.el('span', { texto: baixando ? 'Baixando…' : 'Baixar' }),
      ]);

      botao.addEventListener('click', function () {
        if (estado.baixandoId) return;
        baixarPdf(e);
      });

      return botao;
    }

    function tabelaEmissoes() {
      var lista = emissoesFiltradas();

      if (lista.length === 0) {
        return C.estadoVazio(
          estado.emissoes.length === 0
            ? 'Nenhuma emissão em ' + C.mesExtenso(estado.mes)
            : 'Nenhuma emissão para o escopo selecionado',
          estado.emissoes.length === 0
            ? 'Use "Gerar relatório" para produzir o primeiro espelho deste período.'
            : 'Troque o filtro de escopo para ver as demais emissões.'
        );
      }

      var areaTabela = C.el('div', { classe: 'relatorios-tabela-area' });
      var tabela = C.el('table', { classe: 'relatorios-tabela' });

      var thead = C.el('thead');
      var linhaCabecalho = C.el('tr');
      [
        { texto: 'Emissão', alinhamento: 'left' },
        { texto: 'Escopo', alinhamento: 'left' },
        { texto: 'Alvos', alinhamento: 'left' },
        { texto: 'Estado', alinhamento: 'left' },
        { texto: 'Pendências', alinhamento: 'right' },
        { texto: 'Emitida', alinhamento: 'left' },
        { texto: 'Hash do PDF', alinhamento: 'left' },
        { texto: '', alinhamento: 'right' },
      ].forEach(function (c) {
        linhaCabecalho.appendChild(C.el('th', {
          classe: c.alinhamento === 'right' ? 'numero' : null,
          texto: c.texto,
        }));
      });
      thead.appendChild(linhaCabecalho);
      tabela.appendChild(thead);

      var tbody = C.el('tbody');

      lista.forEach(function (e) {
        var tr = C.el('tr');

        // --- emissao: versao + id + substituicao ---------------------------
        var celulaEmissao = C.el('td');
        celulaEmissao.appendChild(C.el('span', {
          classe: 'relatorios-versao',
          texto: 'v' + e.versao,
        }));
        celulaEmissao.appendChild(C.el('span', {
          classe: 'relatorios-id',
          texto: '  #' + e.id,
        }));
        if (e.substitui_id) {
          celulaEmissao.appendChild(C.el('span', {
            classe: 'relatorios-substitui',
            texto: 'substitui #' + e.substitui_id,
          }));
        }
        tr.appendChild(celulaEmissao);

        // --- escopo --------------------------------------------------------
        tr.appendChild(C.el('td', { texto: rotuloEscopo(e.escopo) }));

        // --- alvos ---------------------------------------------------------
        tr.appendChild(C.el('td', { texto: celulaAlvos(e) }));

        // --- estado --------------------------------------------------------
        var celulaEstado = C.el('td');
        celulaEstado.appendChild(C.el('span', {
          classe: 'selo-ponto ' + (e.estado === 'oficial' ? 'verde' : 'ambar'),
          texto: rotuloEstado(e.estado),
        }));
        tr.appendChild(celulaEstado);

        // --- pendencias na emissao -----------------------------------------
        tr.appendChild(C.el('td', {
          classe: 'numero',
          texto: String(e.pendencias_na_emissao === null ||
            e.pendencias_na_emissao === undefined
            ? 0
            : e.pendencias_na_emissao),
        }));

        // --- emitida -------------------------------------------------------
        var celulaEmitida = C.el('td');
        celulaEmitida.appendChild(C.el('span', {
          classe: 'relatorios-emitida-quando',
          texto: dataHoraBr(e.emitido_em),
        }));
        if (e.emitido_por_nome) {
          celulaEmitida.appendChild(C.el('span', {
            classe: 'relatorios-emitida-por',
            texto: 'por ' + e.emitido_por_nome,
          }));
        }
        tr.appendChild(celulaEmitida);

        // --- hash ----------------------------------------------------------
        var celulaHash = C.el('td');
        var codigoHash = C.el('code', {
          classe: 'relatorios-hash',
          texto: hashCurto(e.hash_pdf),
        });
        codigoHash.setAttribute('title', e.hash_pdf || '');
        celulaHash.appendChild(codigoHash);
        tr.appendChild(celulaHash);

        // --- acoes: ciencia e download (v4) --------------------------------
        tr.appendChild(C.el('td', { classe: 'relatorios-acoes' }, [
          botaoCiencia(e),
          botaoBaixar(e),
        ]));

        tbody.appendChild(tr);
      });

      tabela.appendChild(tbody);
      areaTabela.appendChild(tabela);
      return areaTabela;
    }

    // =========================================================================
    // CONTEUDO
    // =========================================================================

    var areaConteudo = C.el('div');

    function redesenharConteudo() {
      // Primeira linha de proposito: o cabecalho nao e redesenhado, entao o
      // estado dos botoes dele e sincronizado aqui, em todo inicio e fim de
      // carga.
      atualizarAcoes();

      C.limpar(areaConteudo);

      if (estado.carregando) {
        areaConteudo.appendChild(C.esqueleto(3, 'card'));
        return;
      }

      if (estado.erro) {
        var tentar = C.el('button', {
          classe: 'botao botao-secundario',
          type: 'button',
          texto: 'Tentar de novo',
        });
        tentar.addEventListener('click', carregar);
        areaConteudo.appendChild(C.el('div', null, [
          C.aviso('erro', 'Falha ao carregar as emissões', estado.erro),
          C.el('div', { classe: 'margem-topo' }, [tentar]),
        ]));
        return;
      }

      areaConteudo.appendChild(faixaPeriodo());

      var cartao = C.el('div', { classe: 'relatorios-cartao' });
      cartao.appendChild(C.el('h2', {
        classe: 'relatorios-cartao-titulo',
        texto: 'Emissões de ' + C.mesExtenso(estado.mes),
      }));
      cartao.appendChild(C.el('p', {
        classe: 'relatorios-cartao-texto',
        texto: estado.emissoes.length === 1
          ? '1 emissão registrada neste período.'
          : estado.emissoes.length + ' emissões registradas neste período.',
      }));
      cartao.appendChild(tabelaEmissoes());
      areaConteudo.appendChild(cartao);
    }

    // =========================================================================
    // DOWNLOAD
    // =========================================================================

    async function baixarPdf(e) {
      estado.baixandoId = e.id;
      redesenharConteudo();

      try {
        var arquivo = await Api.baixarRelatorio(e.id, token);
        Api.salvarBlob(arquivo.blob, arquivo.nomeArquivo);
        C.toast('Download iniciado.', 'sucesso');
      } catch (err) {
        if (err.codigo === 'ARQUIVO_ADULTERADO') {
          // Nao e falha de download: o arquivo em disco nao corresponde ao hash
          // gravado. Tratar como erro generico esconderia adulteracao.
          C.toast(
            'O arquivo em disco não corresponde ao hash registrado. A emissão não foi baixada.',
            'erro'
          );
        } else if (err.codigo === 'ARQUIVO_AUSENTE') {
          C.toast(
            'O PDF desta emissão não está mais em disco. O registro existe, o arquivo não.',
            'erro'
          );
        } else if (err.codigo === 'NAO_AUTENTICADO' || err.codigo === 'SEM_PERMISSAO') {
          // NAO DESLOGAR AS CEGAS.
          //
          // Um 401 nesta rota pode significar duas coisas muito diferentes:
          //   a) a sessao expirou de verdade -> deslogar e certo;
          //   b) a requisicao saiu sem token (era o caso aqui) -> a sessao
          //      esta otima, e deslogar joga o usuario fora do sistema no
          //      meio do trabalho.
          //
          // Antes de mandar ao login, confere se a sessao AINDA e valida. Se
          // for, e falha de permissao da rota, nao de tempo.
          var sessaoAtual = lerSessaoAdmin();
          if (sessaoValida(sessaoAtual)) {
            C.toast(
              'O download foi recusado pelo servidor, mas sua sessão continua ativa. ' +
              'Recarregue a página com Ctrl+F5 e tente de novo.',
              'erro'
            );
            return;
          }
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        } else {
          C.toast(err.mensagem || 'Não foi possível baixar o PDF.', 'erro');
        }
      } finally {
        estado.baixandoId = null;
        redesenharConteudo();
      }
    }

    // =========================================================================
    // MODAL DE GERACAO
    // =========================================================================

    function abrirGeracao() {
      var selectEscopo = C.el('select', { id: 'rel-escopo' },
        ['consolidado', 'individual', 'multiplo'].map(function (valor) {
          return C.el('option', { value: valor, texto: ROTULO_ESCOPO[valor] });
        })
      );

      var dicaEscopo = C.el('span', {
        classe: 'campo-dica',
        texto: AJUDA_ESCOPO.consolidado,
      });

      var erroGeral = C.el('div');

      // --- campo de colaborador unico (escopo individual) -------------------
      var opcoesIndividual = colaboradoresAtivos().map(function (c) {
        return C.el('option', { value: String(c.id), texto: c.nome });
      });

      if (opcoesIndividual.length === 0) {
        opcoesIndividual.push(C.el('option', {
          value: '',
          texto: 'Nenhum colaborador ativo',
        }));
      }

      var selectColaborador = C.el('select', { id: 'rel-colaborador' }, opcoesIndividual);

      var caixaIndividual = C.el('div', { classe: 'campo' }, [
        C.el('label', {
          classe: 'campo-rotulo campo-obrigatorio',
          for: 'rel-colaborador',
          texto: 'Colaborador',
        }),
        selectColaborador,
      ]);

      // --- lista de multiplos ----------------------------------------------
      var caixaMultiplo = C.el('div', { classe: 'campo' });
      caixaMultiplo.appendChild(C.el('label', {
        classe: 'campo-rotulo campo-obrigatorio',
        texto: 'Colaboradores incluídos',
      }));

      var listaMultiplo = C.el('div', { classe: 'relatorios-selecao' });
      var marcados = {};

      estado.colaboradores.forEach(function (c) {
        var ativo = c.ativo === 1 || c.ativo === true;

        var caixa = C.el('input', {
          type: 'checkbox',
          value: String(c.id),
          id: 'rel-col-' + c.id,
          disabled: ativo ? null : 'disabled',
        });
        caixa.addEventListener('change', function () {
          marcados[String(c.id)] = caixa.checked;
        });

        var rotulo = C.el('label', {
          classe: 'relatorios-selecao-item' + (ativo ? '' : ' relatorios-selecao-item--inativo'),
          for: 'rel-col-' + c.id,
        }, [
          caixa,
          C.el('span', { texto: c.nome }),
          C.el('span', {
            classe: 'relatorios-selecao-matricula',
            texto: c.matricula ? '#' + c.matricula : '',
          }),
          ativo ? null : C.el('span', {
            classe: 'relatorios-selecao-aviso',
            texto: 'inativo',
          }),
        ]);

        listaMultiplo.appendChild(rotulo);
      });

      caixaMultiplo.appendChild(listaMultiplo);
      caixaMultiplo.appendChild(C.el('span', {
        classe: 'campo-dica',
        texto: 'Só colaborador ativo entra na emissão. O servidor recusa inativo.',
      }));

      // --- aviso sobre o estado do periodo ---------------------------------
      var faixaModal = C.el('div');
      var situacao = situacaoDoPeriodo();

      if (situacao.tipo === 'fechado') {
        faixaModal.appendChild(C.aviso(
          'info',
          'Período fechado',
          'O documento sai como OFICIAL. Já existindo emissão oficial do mesmo escopo, ' +
          'o servidor recusa e oferece o link da existente.'
        ));
      } else if (situacao.tipo === 'reaberto') {
        faixaModal.appendChild(C.aviso(
          'alerta',
          'Período reaberto',
          'Este período foi fechado e reaberto. O documento sai como PARCIAL até ' +
          'que o fechamento seja feito de novo.'
        ));
      } else {
        faixaModal.appendChild(C.aviso(
          'alerta',
          'Nenhum fechamento registrado',
          'O documento sai como PARCIAL e fica marcado assim na capa. ' +
          'O oficial só existe depois do fechamento.'
        ));
      }

      // --- montagem do corpo -----------------------------------------------
      var corpoForm = C.el('div', null, [
        erroGeral,
        faixaModal,
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: 'rel-escopo',
            texto: 'Escopo',
          }),
          selectEscopo,
          dicaEscopo,
        ]),
        caixaIndividual,
        caixaMultiplo,
      ]);

      function atualizarEscopo() {
        var valor = selectEscopo.value;
        dicaEscopo.textContent = AJUDA_ESCOPO[valor] || '';

        caixaIndividual.hidden = valor !== 'individual';
        caixaMultiplo.hidden = valor !== 'multiplo';
      }

      selectEscopo.addEventListener('change', atualizarEscopo);
      atualizarEscopo();

      // --- modal ------------------------------------------------------------
      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;

      titulo.textContent = 'Gerar relatório de ' + C.mesExtensoLongo(estado.mes);
      C.limpar(corpoEl);
      corpoEl.appendChild(corpoForm);
      C.limpar(acoesEl);

      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      cancelar.addEventListener('click', function () { C.fecharModal(false); });

      var confirmar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Gerar relatório',
      });

      function coletarAlvos(escopo) {
        if (escopo === 'individual') {
          var id = Number(selectColaborador.value);
          return Number.isInteger(id) && id > 0 ? id : null;
        }
        if (escopo === 'multiplo') {
          var ids = Object.keys(marcados).filter(function (k) {
            return marcados[k];
          }).map(Number);
          return ids.length > 0 ? ids : null;
        }
        return null;
      }

      function validar(escopo, alvos) {
        if (escopo === 'individual' && alvos === null) {
          return 'Escolha o colaborador da folha individual.';
        }
        if (escopo === 'multiplo' && alvos === null) {
          return 'Marque pelo menos um colaborador para o escopo múltiplo.';
        }
        if (!idAdmin) {
          return 'A sessão não traz o id do administrador. Saia e entre novamente.';
        }
        return null;
      }

      confirmar.addEventListener('click', async function () {
        if (estado.enviando) return;

        var escopo = selectEscopo.value;
        var alvos = coletarAlvos(escopo);
        var problema = validar(escopo, alvos);
        C.limpar(erroGeral);

        if (problema) {
          erroGeral.appendChild(C.aviso('erro', 'Faltou informação', problema));
          return;
        }

        estado.enviando = true;
        confirmar.disabled = true;
        confirmar.textContent = 'Gerando...';
        atualizarAcoes();

        try {
          var resposta = await Api.gerarRelatorio(
            estado.mes,
            escopo,
            alvos,
            idAdmin,
            token
          );

          var emissao = resposta.emissao || {};
          estado.enviando = false;
          C.fecharModal(true);

          C.toast(
            'Emissão v' + emissao.versao + ' gerada — ' +
            (emissao.paginas || '?') + ' página(s), ' +
            (emissao.estado === 'oficial' ? 'oficial.' : 'parcial.'),
            'sucesso'
          );

          await carregar();
        } catch (e) {
          estado.enviando = false;
          confirmar.disabled = false;
          confirmar.textContent = 'Gerar relatório';
          atualizarAcoes();
          C.limpar(erroGeral);

          if (e.codigo === 'JA_EMITIDO_OFICIAL') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Já existe emissão oficial deste escopo',
              'O período está fechado e este escopo já tem documento oficial. ' +
              'Para reemitir, reabra o período no fechamento.'
            ));

            var existente = e.emissao_existente;
            if (existente && existente.id) {
              var baixarExistente = C.el('button', {
                classe: 'botao botao-secundario',
                type: 'button',
              }, [
                C.icone('download', 16),
                C.el('span', {
                  texto: 'Baixar a emissão v' + (existente.versao || '?'),
                }),
              ]);
              baixarExistente.addEventListener('click', function () {
                baixarPdf(existente);
              });
              erroGeral.appendChild(C.el('div', {
                classe: 'relatorios-atalho-emissao',
              }, [
                C.el('span', {
                  texto: 'Emitida em ' + dataHoraBr(existente.emitido_em) + '.',
                }),
                baixarExistente,
              ]));
            }
          } else if (e.codigo === 'SEM_DADOS') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Nenhum dado no período',
              'Nenhum colaborador tem movimento em ' + C.mesExtenso(estado.mes) +
              '. Não há espelho a emitir.'
            ));
          } else if (e.codigo === 'SEM_COLABORADORES') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Nenhum colaborador ativo',
              'Cadastre ou reative um colaborador antes de emitir o consolidado.'
            ));
          } else if (e.codigo === 'ESCOPO_INVALIDO') {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Escopo inválido',
              'Escolha consolidado, individual ou múltiplo.'
            ));
          } else if (e.codigo === 'MES_FUTURO') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Mês futuro',
              'Não há movimento a emitir em um mês que ainda não começou.'
            ));
          } else {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Não foi possível gerar',
              e.mensagem || 'Falha ao gerar o relatório.'
            ));
          }
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(confirmar);
      fundo.hidden = false;
      selectEscopo.focus();
    }

    // =========================================================================
    // CARREGAR — tres fontes em paralelo
    //
    //   Api.listaRelatorios(mes)   as emissoes do periodo
    //   Api.fechamento(mes)        estado do periodo, para a faixa de aviso
    //   Api.listarColaboradores()  mapa id -> nome (a lista so traz o id)
    // =========================================================================

    async function carregar() {
      estado.carregando = true;
      estado.erro = null;
      redesenharFiltro();
      redesenharConteudo();

      try {
        var resultados = await Promise.all([
          Api.listaRelatorios(estado.mes, null, token),
          Api.fechamento(estado.mes, token),
          Api.listarColaboradores(token),
        ]);

        var dadosLista = resultados[0] || {};
        var dadosFechamento = resultados[1] || {};
        var dadosColaboradores = resultados[2] || {};

        estado.emissoes = Array.isArray(dadosLista.emissoes) ? dadosLista.emissoes : [];
        estado.periodo = dadosFechamento;
        estado.colaboradores = Array.isArray(dadosColaboradores.colaboradores)
          ? dadosColaboradores.colaboradores
          : (Array.isArray(dadosColaboradores) ? dadosColaboradores : []);
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SEM_PERMISSAO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao carregar as emissões.';
      } finally {
        estado.carregando = false;
      }

      redesenharFiltro();
      redesenharConteudo();
    }

    // =========================================================================
    // MONTAGEM
    // =========================================================================

    area.appendChild(cabecalhoTela());
    area.appendChild(areaNav);
    area.appendChild(areaFiltro);
    area.appendChild(areaConteudo);

    container.appendChild(area);

    atualizarNav();
    gravarMesOperacao(estado.mes);
    carregar();

    return {
      destruir: function () {
        // Nenhum timer nesta tela.
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.relatorios = montar;

})(window);