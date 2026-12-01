// ============================================================================
// Tela de ciencia do espelho (via assinada) — v2 (Etapa 17)
//
// AQUI O RH REGISTRA O RECEBIMENTO DA VIA IMPRESSA. Nao e assinatura eletronica:
// e o registro de que a folha assinada voltou. O sistema grava QUEM registrou,
// QUANDO e em QUE SITUACAO — nunca a assinatura em si.
//
// ---------------------------------------------------------------------------
// v2 (25/11/2026) — O CABECALHO DEIXA DE NASCER CONGELADO
//
// O DEFEITO DA v1
//
//   cabecalhoTela() roda UMA vez, na montagem, e chama dadosEmissao() — que
//   devolve estado.dados.emissao. Na montagem estado.dados ainda e null, porque
//   carregar() nem comecou. Resultado: o subtitulo nascia
//   "Registro do recebimento da via assinada." e NUNCA virava
//   "Novembro 2026 · Consolidado · emissao v3", mesmo depois de os dados
//   chegarem e a tabela ja estar desenhada.
//
//   ESTA E A QUARTA OCORRENCIA DO MESMO PADRAO NA ETAPA 17 — depois do botao
//   "Gerar" do relatorios.js v1, do rotulo de mes do fechamento.js v1 e do
//   subtitulo do proprio ciencia.js v1.
//
//   REGRA QUE FICA (ja registrada no relatorios.js v2): elemento que depende de
//   estado carregado se atualiza em funcao de redesenho, nunca no construtor.
//
//   CORRECAO: subtituloEl vive no escopo de montar() e atualizarCabecalho() e
//   a PRIMEIRA linha de redesenhar(). O cabecalho continua sendo construido uma
//   vez — nao ha motivo para reconstruir o h1 a cada carga —, mas o texto que
//   depende de dado passa a ser reescrito em todo desenho.
//
// v2 — SEM_PERMISSAO_ADMIN TRATADO
//
//   A v1 caia no generico "Nao foi possivel registrar" quando o autor nao tinha
//   papel admin. A mensagem sugere falha de rede quando o problema e de papel.
//   O api.js entrega o codigo do corpo do erro, entao SEM_PERMISSAO_ADMIN
//   chega com esse nome — nao como SEM_PERMISSAO.
//
//   Diferenca que importa: SEM_PERMISSAO derruba a sessao (voltar ao login);
//   SEM_PERMISSAO_ADMIN NAO derruba, porque a sessao continua valida — quem nao
//   pode e aquele colaborador. A tela informa e para.
//
// ---------------------------------------------------------------------------
// ROTA E ENTRADA
//
//   #/ciencia?emissao=N
//
// O roteador do projeto so entende #/nome?chave=valor — nao ha rota aninhada.
// Por isso #/ciencia?emissao=5, e nao #/relatorios/5/ciencia.
//
// Desde a v6 do componentes-v2.js a Ciencia TAMBEM e item de menu. Clicada sem
// parametro, abre no estado "Nenhuma emissao selecionada", que orienta em vez
// de quebrar — e o custo declarado daquela decisao.
//
// ---------------------------------------------------------------------------
// UMA VIA POR CHAMADA, E POR QUE A TELA RESPEITA ISSO
//
// A rota POST /api/relatorio/:id/ciencia registra UM colaborador. E desenho, nao
// limitacao: cada folha e assinada individualmente, e as vias chegam ao RH em
// ordem imprevisivel.
//
// A tela tem o botao individual E um botao de lote. O de lote NAO e uma chamada
// de lote — e um laco SEQUENCIAL de chamadas individuais, com relatorio de
// quantas passaram e quantas falharam. Mesmo padrao da correcao de horario na
// triagem, onde a falha parcial e relatada em vez de escondida.
//
// ---------------------------------------------------------------------------
// O QUE A TELA NAO OFERECE, E POR QUE
//
// NAO existe opcao "voltar para pendente". O backend recusa com
// 409 CIENCIA_JA_REGISTRADA, e a razao e de produto: "pendente" significa
// "ninguem registrou nada ainda"; voltar a ele apagaria o fato de que alguem
// registrou. Corrigir uma situacao e mudar para OUTRA situacao registrada.
//
// A tela nao oferece o que o servidor recusa. Estrutura que impede o erro e
// melhor que mensagem de erro explicando o erro.
//
// ---------------------------------------------------------------------------
// PERIODO_FECHADO NAO SE APLICA AQUI
//
// Registrar o recebimento da via e ato POSTERIOR ao fechamento, por natureza.
// Se esta rota exigisse periodo aberto, o uso normal do sistema seria impossivel.
// Decisao registrada em 17/11/2026 e mantida no backend. A tela nao bloqueia
// nada por estado do periodo — apenas informa qual e.
//
// ---------------------------------------------------------------------------
// RESUMO: SERVIDOR PRIMEIRO, CALCULO LOCAL COMO REDE DE SEGURANCA
//
// A resposta traz ciencia.resumo. A tela usa os numeros do servidor quando eles
// existem e, quando um campo falta, conta a partir da lista de vias que veio na
// MESMA resposta. Nao e desconfianca do backend: e defesa contra campo renomeado,
// que transformaria "0 pendentes" num numero inventado na tela.
//
// ---------------------------------------------------------------------------
// DEPENDENCIAS DE CARGA (index.html)
//   api.js, componentes.js, componentes-v2.js, roteador.js, telas/*.js, app.js
//   Usa C.el, C.limpar, C.icone, C.aviso, C.toast, C.esqueleto, C.estadoVazio,
//   C.confirmarModal, C.fecharModal, C.navAdmin, C.mesExtenso, C.dataHoraBr e
//   C.iniciais.
// ============================================================================
(function (global) {
  'use strict';
  var Api = global.Api;
  var C = global.Componentes;
  // ---------------------------------------------------------------------------
  // ROTULOS — texto que o usuario le, com acento
  // ---------------------------------------------------------------------------
  var ROTULO_SITUACAO = {
    pendente: 'Pendente',
    recebida: 'Recebida',
    dispensada: 'Dispensada',
  };
  var AJUDA_SITUACAO = {
    pendente: 'Ninguém registrou o recebimento desta via ainda.',
    recebida: 'A via assinada foi devolvida ao RH.',
    dispensada: 'O recebimento foi dispensado, com motivo registrado.',
  };
  var VISUAL_SITUACAO = {
    pendente: 'ambar',
    recebida: 'verde',
    dispensada: 'cinza',
  };
  var ROTULO_ESCOPO = {
    consolidado: 'Consolidado',
    individual: 'Individual',
    multiplo: 'Múltiplo',
  };
  function rotuloSituacao(situacao) {
    return ROTULO_SITUACAO[situacao] ||
      String(situacao || '').replace(/_/g, ' ');
  }
  function visualSituacao(situacao) {
    return VISUAL_SITUACAO[situacao] || 'cinza';
  }
  function rotuloEscopo(escopo) {
    return ROTULO_ESCOPO[escopo] || String(escopo || '').replace(/_/g, ' ');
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
  function dataHoraBr(valor) {
    if (!valor) return '--';
    if (C.dataHoraBr) return C.dataHoraBr(valor);
    return String(valor).slice(0, 16).replace('T', ' ');
  }
  function mesExtenso(mes) {
    if (C.mesExtenso) return C.mesExtenso(mes);
    return String(mes || '');
  }
  function iniciais(nome) {
    if (C.iniciais) return C.iniciais(nome);
    return '--';
  }
  /** Corta texto longo com reticencias, para a coluna de observacao. */
  function resumir(texto, limite) {
    var bruto = String(texto === null || texto === undefined ? '' : texto).trim();
    if (bruto.length <= limite) return bruto;
    return bruto.slice(0, limite - 1) + '…';
  }
  // ---------------------------------------------------------------------------
  // TELA
  // ---------------------------------------------------------------------------
  function montar(container, params) {
    var sessao = lerSessaoAdmin();
    if (!sessaoValida(sessao)) {
      voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
      return { destruir: function () { /* nada */ } };
    }
    var token = sessao.token;
    var idAdmin = (sessao.colaborador && sessao.colaborador.id) || null;
    var param = params || {};
    var emissaoParam = Number(param.emissao);
    var emissaoId = Number.isInteger(emissaoParam) && emissaoParam > 0
      ? emissaoParam
      : null;
    var estado = {
      emissaoId: emissaoId,
      carregando: true,
      erro: null,
      dados: null,          // resposta crua de Api.cienciaDaEmissao
      vias: [],
      filtroSituacao: '',
      enviando: false,
    };
    var area = C.el('div', { classe: 'ciencia-pagina' });
    // v2: referencia viva do subtitulo. Vive aqui, no escopo de montar(), e nao
    // dentro de cabecalhoTela(), para sobreviver entre redesenhos.
    var subtituloEl = null;
    // =========================================================================
    // LEITURA DA RESPOSTA
    // =========================================================================
    function viasDoServidor() {
      if (!estado.dados || !estado.dados.ciencia) return [];
      var vias = estado.dados.ciencia.vias;
      return Array.isArray(vias) ? vias : [];
    }
    function contarSituacoes() {
      var contagem = { total: 0, pendentes: 0, recebidas: 0, dispensadas: 0 };
      estado.vias.forEach(function (v) {
        contagem.total += 1;
        var s = String(v.situacao || '').toLowerCase();
        if (s === 'pendente') contagem.pendentes += 1;
        else if (s === 'recebida') contagem.recebidas += 1;
        else if (s === 'dispensada') contagem.dispensadas += 1;
      });
      contagem.completa = contagem.total > 0 && contagem.pendentes === 0;
      return contagem;
    }
    /**
     * Resumo da ciencia: servidor primeiro, calculo local como rede de seguranca.
     *
     * O numero exibido nao pode ser inventado. Se o servidor devolver 'pendentes'
     * e nao devolver 'total', a tela conta o total na lista em vez de exibir zero
     * — zero seria uma afirmacao, e a tela nao tem base para afirmar isso.
     */
    function resumoDaCiencia() {
      var calculado = contarSituacoes();
      var servidor = estado.dados && estado.dados.ciencia
        ? estado.dados.ciencia.resumo
        : null;
      if (!servidor || typeof servidor !== 'object') return calculado;
      return {
        total: typeof servidor.total === 'number' ? servidor.total : calculado.total,
        pendentes: typeof servidor.pendentes === 'number'
          ? servidor.pendentes
          : calculado.pendentes,
        recebidas: typeof servidor.recebidas === 'number'
          ? servidor.recebidas
          : calculado.recebidas,
        dispensadas: typeof servidor.dispensadas === 'number'
          ? servidor.dispensadas
          : calculado.dispensadas,
        completa: typeof servidor.completa === 'boolean'
          ? servidor.completa
          : calculado.completa,
      };
    }
    function dadosEmissao() {
      return estado.dados && estado.dados.emissao ? estado.dados.emissao : null;
    }
    function dadosPeriodo() {
      return estado.dados && estado.dados.periodo ? estado.dados.periodo : null;
    }
    /**
     * v2: recalcula o texto do subtitulo a partir do estado atual.
     *
     * Chamada no topo de redesenhar(). Enquanto estado.dados e null, devolve a
     * frase generica — e essa e a unica afirmacao honesta nesse momento.
     */
    function atualizarCabecalho() {
      if (!subtituloEl) return;
      var emissao = dadosEmissao();
      var linhas = [];
      if (emissao) {
        linhas.push(mesExtenso(emissao.mes_referencia));
        linhas.push(rotuloEscopo(emissao.escopo));
        linhas.push('emissão v' + emissao.versao);
      }
      subtituloEl.textContent = linhas.length > 0
        ? linhas.join(' · ')
        : 'Registro do recebimento da via assinada.';
    }
    // =========================================================================
    // CABECALHO
    // =========================================================================
    function cabecalhoTela() {
      var esquerda = C.el('div', { classe: 'ciencia-cabecalho-texto' }, [
        C.el('span', { classe: 'ciencia-sobrelinha', texto: 'Área administrativa' }),
        C.el('h1', { classe: 'ciencia-titulo', texto: 'Ciência do espelho' }),
      ]);
      // v2: o <p> e criado uma vez e guardado em subtituloEl. O texto dele vem
      // depois, por atualizarCabecalho().
      subtituloEl = C.el('p', { classe: 'ciencia-descricao' });
      esquerda.appendChild(subtituloEl);
      var voltar = C.el('a', {
        href: '#/relatorios',
        classe: 'botao botao-secundario',
      }, [
        C.icone('chevron-esq', 18),
        C.el('span', { texto: 'Voltar aos relatórios' }),
      ]);
      var direita = C.el('div', { classe: 'ciencia-cabecalho-acoes' }, [voltar]);
      return C.el('div', { classe: 'ciencia-cabecalho' }, [esquerda, direita]);
    }
    // =========================================================================
    // NAV — marca Relatórios como ativo, porque Ciência é subseção dela
    // =========================================================================
    var areaNav = C.el('div');
    function atualizarNav() {
      C.limpar(areaNav);
      areaNav.appendChild(C.navAdmin('relatorios', {}));
    }
    // =========================================================================
    // FAIXA DE ESTADO
    // =========================================================================
    function faixaEstado() {
      var resumo = resumoDaCiencia();
      var periodo = dadosPeriodo();
      if (resumo.total === 0) {
        return C.el('div', { classe: 'ciencia-faixa ciencia-faixa--alerta' }, [
          C.el('span', { classe: 'ciencia-faixa-icone', 'aria-hidden': 'true' }, [
            C.icone('info', 18),
          ]),
          C.el('div', { classe: 'ciencia-faixa-texto' }, [
            C.el('strong', { texto: 'Nenhuma via nesta emissão' }),
            C.el('span', {
              texto: 'A emissão não gerou vias de ciência. Isso não deveria acontecer — ' +
                'a geração cria uma via por colaborador incluído.',
            }),
          ]),
        ]);
      }
      if (resumo.completa) {
        var detalheCompleta = resumo.recebidas + ' recebida(s)' +
          (resumo.dispensadas > 0 ? ' · ' + resumo.dispensadas + ' dispensada(s)' : '');
        return C.el('div', { classe: 'ciencia-faixa ciencia-faixa--ok' }, [
          C.el('span', { classe: 'ciencia-faixa-icone', 'aria-hidden': 'true' }, [
            C.icone('check-circulo', 18),
          ]),
          C.el('div', { classe: 'ciencia-faixa-texto' }, [
            C.el('strong', { texto: 'Ciência completa' }),
            C.el('span', {
              texto: 'Todas as ' + resumo.total + ' vias foram registradas — ' +
                detalheCompleta + '.',
            }),
          ]),
        ]);
      }
      var textoPeriodo = '';
      if (periodo && periodo.estado_atual_do_periodo === 'oficial') {
        textoPeriodo = ' A emissão é oficial' +
          (Number.isInteger(periodo.versao_fechamento)
            ? ' (fechamento v' + periodo.versao_fechamento + ')'
            : '') + '.';
      }
      return C.el('div', { classe: 'ciencia-faixa ciencia-faixa--alerta' }, [
        C.el('span', { classe: 'ciencia-faixa-icone', 'aria-hidden': 'true' }, [
          C.icone('info', 18),
        ]),
        C.el('div', { classe: 'ciencia-faixa-texto' }, [
          C.el('strong', {
            texto: resumo.pendentes +
              (resumo.pendentes === 1 ? ' via pendente' : ' vias pendentes'),
          }),
          C.el('span', {
            texto: 'A ciência do período fica incompleta enquanto houver via pendente.' +
              textoPeriodo,
          }),
        ]),
      ]);
    }
    // =========================================================================
    // CARDS DE RESUMO
    // =========================================================================
    function cardResumo(opcoes) {
      var caixa = C.el('div', { classe: 'ciencia-card' });
      var circulo = C.el('div', {
        classe: 'ciencia-card-icone' + (opcoes.cor ? ' ' + opcoes.cor : ''),
        'aria-hidden': 'true',
      });
      var ic = C.icone(opcoes.icone, 22);
      if (ic) circulo.appendChild(ic);
      caixa.appendChild(circulo);
      caixa.appendChild(C.el('div', { classe: 'ciencia-card-corpo' }, [
        C.el('span', { classe: 'ciencia-card-rotulo', texto: opcoes.rotulo }),
        C.el('span', { classe: 'ciencia-card-valor', texto: String(opcoes.valor) }),
        C.el('span', { classe: 'ciencia-card-legenda', texto: opcoes.legenda }),
      ]));
      return caixa;
    }
    function gradeResumo() {
      var resumo = resumoDaCiencia();
      return C.el('div', { classe: 'ciencia-resumo' }, [
        cardResumo({
          icone: 'documento',
          cor: 'azul',
          rotulo: 'Vias na emissão',
          valor: resumo.total,
          legenda: 'Uma por colaborador incluído.',
        }),
        cardResumo({
          icone: 'check-circulo',
          cor: resumo.recebidas > 0 ? 'verde' : 'cinza',
          rotulo: 'Recebidas',
          valor: resumo.recebidas,
          legenda: 'Via assinada devolvida ao RH.',
        }),
        cardResumo({
          icone: 'info',
          cor: resumo.pendentes > 0 ? 'ambar' : 'verde',
          rotulo: 'Pendentes',
          valor: resumo.pendentes,
          legenda: resumo.pendentes === 0
            ? 'Nada a registrar.'
            : 'Aguardando o retorno da via.',
        }),
        cardResumo({
          icone: 'chave',
          cor: 'cinza',
          rotulo: 'Dispensadas',
          valor: resumo.dispensadas,
          legenda: 'Recebimento dispensado com motivo.',
        }),
      ]);
    }
    // =========================================================================
    // FILTRO
    // =========================================================================
    var areaFiltro = C.el('div');
    function barraFiltro() {
      var select = C.el('select', {
        id: 'ciencia-situacao',
        'aria-label': 'Filtrar por situação',
      }, [
        C.el('option', { value: '', texto: 'Todas as situações' }),
        C.el('option', { value: 'pendente', texto: 'Somente pendentes' }),
        C.el('option', { value: 'recebida', texto: 'Somente recebidas' }),
        C.el('option', { value: 'dispensada', texto: 'Somente dispensadas' }),
      ]);
      select.value = estado.filtroSituacao || '';
      select.addEventListener('change', function () {
        estado.filtroSituacao = select.value;
        redesenharTabela();
      });
      var caixa = C.el('div', { classe: 'ciencia-filtro-situacao' }, [
        C.icone('documento', 18),
        select,
      ]);
      var resumo = resumoDaCiencia();
      var botaoLote = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        disabled: resumo.pendentes === 0 || estado.enviando ? 'disabled' : null,
        title: resumo.pendentes === 0
          ? 'Nenhuma via pendente'
          : 'Registrar todas as pendentes como recebidas',
      }, [
        C.icone('check-circulo', 18),
        C.el('span', {
          texto: 'Registrar ' + resumo.pendentes + ' pendente(s)',
        }),
      ]);
      botaoLote.addEventListener('click', function () {
        if (estado.enviando || resumo.pendentes === 0) return;
        registrarTodasPendentes();
      });
      return C.el('div', { classe: 'ciencia-filtros' }, [caixa, botaoLote]);
    }
    function redesenharFiltro() {
      C.limpar(areaFiltro);
      areaFiltro.appendChild(barraFiltro());
    }
    // =========================================================================
    // TABELA DE VIAS
    // =========================================================================
    var areaTabela = C.el('div');
    function viasFiltradas() {
      if (!estado.filtroSituacao) return estado.vias;
      return estado.vias.filter(function (v) {
        return String(v.situacao || '').toLowerCase() === estado.filtroSituacao;
      });
    }
    function botaoRegistrar(via) {
      var situacao = String(via.situacao || '').toLowerCase();
      var jaRegistrada = situacao === 'recebida' || situacao === 'dispensada';
      var botao = C.el('button', {
        classe: 'botao botao-secundario botao-pequeno',
        type: 'button',
        disabled: estado.enviando ? 'disabled' : null,
        title: jaRegistrada
          ? 'Alterar a situação registrada desta via'
          : 'Registrar o recebimento desta via',
      }, [
        C.icone('check-circulo', 15),
        C.el('span', { texto: jaRegistrada ? 'Alterar' : 'Registrar' }),
      ]);
      botao.addEventListener('click', function () {
        if (estado.enviando) return;
        abrirRegistro(via);
      });
      return botao;
    }
    function tabelaVias() {
      var lista = viasFiltradas();
      if (lista.length === 0) {
        return C.estadoVazio(
          estado.vias.length === 0
            ? 'Nenhuma via nesta emissão'
            : 'Nenhuma via nesta situação',
          estado.vias.length === 0
            ? 'A emissão não gerou vias. Verifique a emissão em Relatórios.'
            : 'Troque o filtro de situação para ver as demais vias.'
        );
      }
      var area = C.el('div', { classe: 'ciencia-tabela-area' });
      var tabela = C.el('table', { classe: 'ciencia-tabela' });
      var thead = C.el('thead');
      var linhaCabecalho = C.el('tr');
      [
        { texto: 'Colaborador', alinhamento: 'left' },
        { texto: 'Matrícula', alinhamento: 'left' },
        { texto: 'Situação', alinhamento: 'left' },
        { texto: 'Registrada em', alinhamento: 'left' },
        { texto: 'Por', alinhamento: 'left' },
        { texto: 'Observação', alinhamento: 'left' },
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
      lista.forEach(function (via) {
        var situacao = String(via.situacao || '').toLowerCase();
        var tr = C.el('tr');
        var celulaColaborador = C.el('td');
        celulaColaborador.appendChild(C.el('div', { classe: 'ciencia-ident' }, [
          C.el('span', {
            classe: 'ciencia-avatar',
            'aria-hidden': 'true',
            texto: iniciais(via.colaborador_nome),
          }),
          C.el('span', {
            classe: 'ciencia-nome',
            texto: via.colaborador_nome || ('Colaborador ' + via.colaborador_id),
          }),
        ]));
        tr.appendChild(celulaColaborador);
        tr.appendChild(C.el('td', {
          classe: 'ciencia-matricula',
          texto: via.colaborador_matricula ? '#' + via.colaborador_matricula : '—',
        }));
        var celulaSituacao = C.el('td');
        celulaSituacao.appendChild(C.el('span', {
          classe: 'selo-ponto ' + visualSituacao(situacao),
          texto: via.situacao_rotulo || rotuloSituacao(situacao),
        }));
        tr.appendChild(celulaSituacao);
        tr.appendChild(C.el('td', {
          classe: 'ciencia-quando',
          texto: via.registrado_em ? dataHoraBr(via.registrado_em) : '—',
        }));
        tr.appendChild(C.el('td', {
          classe: 'ciencia-por',
          texto: via.registrado_por_nome || '—',
        }));
        var celulaObservacao = C.el('td', { classe: 'ciencia-observacao' });
        if (via.observacao) {
          var textoObservacao = C.el('span', {
            texto: resumir(via.observacao, 60),
          });
          textoObservacao.setAttribute('title', via.observacao);
          celulaObservacao.appendChild(textoObservacao);
        } else {
          celulaObservacao.appendChild(C.el('span', {
            classe: 'ciencia-vazio',
            texto: '—',
          }));
        }
        tr.appendChild(celulaObservacao);
        tr.appendChild(C.el('td', { classe: 'numero' }, [botaoRegistrar(via)]));
        tbody.appendChild(tr);
      });
      tabela.appendChild(tbody);
      area.appendChild(tabela);
      return area;
    }
    function redesenharTabela() {
      C.limpar(areaTabela);
      areaTabela.appendChild(tabelaVias());
    }
    function redesenharFiltroEbarra() {
      redesenharFiltro();
    }
    // =========================================================================
    // MODAL DE REGISTRO — uma via
    // =========================================================================
    function abrirRegistro(via) {
      var situacaoAtual = String(via.situacao || '').toLowerCase();
      var jaRegistrada = situacaoAtual === 'recebida' || situacaoAtual === 'dispensada';
      // O select NAO oferece 'pendente'. O servidor recusa essa transicao com 409
      // CIENCIA_JA_REGISTRADA, e a tela nao oferece o que o servidor recusa.
      var selectSituacao = C.el('select', { id: 'cie-situacao' }, [
        C.el('option', { value: 'recebida', texto: 'Recebida — a via voltou ao RH' }),
        C.el('option', { value: 'dispensada', texto: 'Dispensada — não haverá devolução' }),
      ]);
      if (jaRegistrada) selectSituacao.value = situacaoAtual;
      var campoObservacao = C.el('textarea', {
        id: 'cie-observacao',
        rows: 3,
        placeholder: 'Opcional. Ex.: via entregue em mãos ao RH em 20/11.',
        'aria-label': 'Observação do registro',
      });
      var erroGeral = C.el('div');
      var resumoAtual = jaRegistrada
        ? 'Situação atual: ' + (via.situacao_rotulo || rotuloSituacao(situacaoAtual)) +
          (via.registrado_em ? ', registrada em ' + dataHoraBr(via.registrado_em) : '') +
          (via.registrado_por_nome ? ' por ' + via.registrado_por_nome : '') + '.'
        : 'Esta via ainda não foi registrada.';
      var corpoForm = C.el('div', null, [
        erroGeral,
        C.el('p', {
          classe: 'texto-pequeno margem-baixo',
          texto: resumoAtual + ' O sistema registra o recebimento, não a assinatura.',
        }),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: 'cie-situacao',
            texto: 'Situação',
          }),
          selectSituacao,
          C.el('span', {
            classe: 'campo-dica',
            texto: 'Não existe opção de voltar a pendente: o registro não é apagado.',
          }),
        ]),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo',
            for: 'cie-observacao',
            texto: 'Observação',
          }),
          campoObservacao,
          C.el('span', {
            classe: 'campo-dica',
            texto: 'Fica registrada na auditoria com o seu nome.',
          }),
        ]),
      ]);
      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;
      titulo.textContent = (jaRegistrada ? 'Alterar ciência de ' : 'Registrar ciência de ') +
        (via.colaborador_nome || ('Colaborador ' + via.colaborador_id));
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
        texto: jaRegistrada ? 'Salvar alteração' : 'Registrar',
      });
      confirmar.addEventListener('click', async function () {
        if (estado.enviando) return;
        C.limpar(erroGeral);
        if (!idAdmin) {
          erroGeral.appendChild(C.aviso(
            'erro',
            'Sessão sem autor',
            'A sessão não traz o id do administrador. Saia e entre novamente.'
          ));
          return;
        }
        estado.enviando = true;
        confirmar.disabled = true;
        confirmar.textContent = 'Salvando...';
        try {
          var resposta = await Api.registrarCiencia(estado.emissaoId, {
            colaboradorId: via.colaborador_id,
            situacao: selectSituacao.value,
            observacao: campoObservacao.value.trim() || null,
            registradoPor: idAdmin,
          }, token);
          estado.enviando = false;
          C.fecharModal(true);
          var ciencia = resposta && resposta.ciencia ? resposta.ciencia : {};
          if (resposta && resposta.ja_registrado) {
            C.toast('A via já estava nesta situação. Nada mudou.', 'sucesso');
          } else if (ciencia.situacao_anterior) {
            C.toast(
              'Ciência alterada de "' + rotuloSituacao(ciencia.situacao_anterior) +
              '" para "' + rotuloSituacao(ciencia.situacao) + '".',
              'sucesso'
            );
          } else {
            C.toast('Ciência registrada.', 'sucesso');
          }
          await carregar(true);
        } catch (e) {
          estado.enviando = false;
          confirmar.disabled = false;
          confirmar.textContent = jaRegistrada ? 'Salvar alteração' : 'Registrar';
          C.limpar(erroGeral);
          if (e.codigo === 'CIENCIA_JA_REGISTRADA') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'A via já foi registrada',
              'A situação atual é "' + rotuloSituacao(e.situacao_atual) + '". ' +
              'Não é possível voltar a pendente — mas você pode trocar entre ' +
              'recebida e dispensada.'
            ));
          } else if (e.codigo === 'COLABORADOR_FORA_DA_EMISSAO') {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Colaborador fora da emissão',
              'Este colaborador não faz parte da emissão ' + estado.emissaoId + '. ' +
              'Recarregue a página.'
            ));
          } else if (e.codigo === 'SITUACAO_INVALIDA') {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Situação inválida',
              'Escolha recebida ou dispensada.'
            ));
          } else if (e.codigo === 'NAO_ENCONTRADO') {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Emissão não encontrada',
              'A emissão ' + estado.emissaoId + ' não existe mais. Volte aos relatórios.'
            ));
          } else if (e.codigo === 'SEM_PERMISSAO_ADMIN') {
            // v2: papel insuficiente NAO derruba a sessao. A sessao continua
            // valida; quem nao pode e aquele colaborador. Informa e para.
            erroGeral.appendChild(C.aviso(
              'erro',
              'Sem permissão de administrador',
              'A sua sessão é válida, mas este colaborador não tem papel de ' +
              'administrador. Peça a um administrador para registrar esta via.'
            ));
          } else if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SEM_PERMISSAO') {
            voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
            return;
          } else {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Não foi possível registrar',
              e.mensagem || 'Falha ao registrar a ciência.'
            ));
          }
        }
      });
      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(confirmar);
      fundo.hidden = false;
      selectSituacao.focus();
    }
    // =========================================================================
    // REGISTRO EM LOTE — laco SEQUENCIAL, nao chamada de lote
    // =========================================================================
    async function registrarTodasPendentes() {
      var pendentes = estado.vias.filter(function (v) {
        return String(v.situacao || '').toLowerCase() === 'pendente';
      });
      if (pendentes.length === 0) {
        C.toast('Nenhuma via pendente para registrar.', 'erro');
        return;
      }
      if (!idAdmin) {
        C.toast('A sessão não traz o id do administrador. Saia e entre novamente.', 'erro');
        return;
      }
      var confirmado = await C.confirmarModal({
        titulo: 'Registrar ' + pendentes.length + ' via(s) como recebidas',
        mensagem: 'As ' + pendentes.length + ' vias pendentes serão registradas como recebidas, ' +
          'uma por uma, com o seu nome como autor. A operação não pode ser desfeita: ' +
          'a via não volta a pendente.',
        confirmar: 'Registrar todas',
        cancelar: 'Cancelar',
        perigo: true,
      });
      if (!confirmado) return;
      estado.enviando = true;
      redesenharFiltro();
      var registradas = 0;
      var problemas = [];
      // Laco SEQUENCIAL: o backend grava uma via por chamada, e paralelizar
      // produziria respostas fora de ordem sem ganho — o gargalo e o banco local.
      for (var i = 0; i < pendentes.length; i++) {
        var via = pendentes[i];
        try {
          await Api.registrarCiencia(estado.emissaoId, {
            colaboradorId: via.colaborador_id,
            situacao: 'recebida',
            observacao: null,
            registradoPor: idAdmin,
          }, token);
          registradas += 1;
        } catch (e) {
          problemas.push({
            nome: via.colaborador_nome || ('Colaborador ' + via.colaborador_id),
            codigo: e.codigo || 'falha',
            mensagem: e.mensagem || 'Falha ao registrar.',
          });
          if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SEM_PERMISSAO') {
            estado.enviando = false;
            voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
            return;
          }
        }
      }
      estado.enviando = false;
      await carregar(true);
      if (problemas.length === 0) {
        C.toast(
          registradas === 1
            ? 'Ciência registrada para 1 via.'
            : 'Ciência registrada para ' + registradas + ' vias.',
          'sucesso'
        );
        return;
      }
      // Falha parcial: relata o que passou e o que nao passou. Esconder a parte
      // que falhou faria o RH acreditar que o periodo esta completo.
      var detalhe = problemas.map(function (p) {
        return p.nome + ' (' + p.codigo + ')';
      }).join(', ');
      C.toast(
        registradas + ' registrada(s), ' + problemas.length + ' recusada(s): ' + detalhe,
        'erro'
      );
    }
    // =========================================================================
    // ESTADO VAZIO / ERRO DE PARAMETRO
    // =========================================================================
    var areaConteudo = C.el('div');
    function telaSemEmissao() {
      C.limpar(areaConteudo);
      var voltar = C.el('a', {
        href: '#/relatorios',
        classe: 'botao',
      }, [
        C.icone('chevron-esq', 18),
        C.el('span', { texto: 'Ir para Relatórios' }),
      ]);
      areaConteudo.appendChild(C.el('div', { classe: 'ciencia-cartao' }, [
        C.aviso(
          'alerta',
          'Nenhuma emissão selecionada',
          'A ciência é registrada por emissão. Abra Relatórios, escolha uma emissão ' +
          'e use o botão "Ciência" da linha.'
        ),
        C.el('div', { classe: 'margem-topo' }, [voltar]),
      ]));
    }
    function redesenhar() {
      // v2: PRIMEIRA linha. O cabecalho nao e reconstruido, mas o texto que
      // depende de dado carregado e reescrito em todo desenho.
      atualizarCabecalho();
      C.limpar(areaConteudo);
      if (!estado.emissaoId) {
        telaSemEmissao();
        return;
      }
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
        tentar.addEventListener('click', function () { carregar(false); });
        areaConteudo.appendChild(C.el('div', null, [
          C.aviso('erro', 'Falha ao carregar a ciência', estado.erro),
          C.el('div', { classe: 'margem-topo' }, [tentar]),
        ]));
        return;
      }
      areaConteudo.appendChild(faixaEstado());
      areaConteudo.appendChild(gradeResumo());
      var cartao = C.el('div', { classe: 'ciencia-cartao' });
      cartao.appendChild(C.el('h2', {
        classe: 'ciencia-cartao-titulo',
        texto: 'Vias por colaborador',
      }));
      cartao.appendChild(C.el('p', {
        classe: 'ciencia-cartao-texto',
        texto: 'Cada folha é assinada individualmente. Registre o recebimento ' +
          'conforme as vias chegam ao RH.',
      }));
      cartao.appendChild(areaTabela);
      areaConteudo.appendChild(cartao);
    }
    /**
     * Carrega a ciencia da emissao.
     *
     * somenteDados = true  -> atualiza dados/lista sem trocar para esqueleto.
     *                         Usado depois de registrar uma via, para a tela nao
     *                         piscar entre o registro e a resposta.
     */
    async function carregar(somenteDados) {
      if (!estado.emissaoId) {
        estado.carregando = false;
        redesenhar();
        return;
      }
      if (!somenteDados) {
        estado.carregando = true;
        estado.erro = null;
        redesenhar();
      }
      try {
        var resposta = await Api.cienciaDaEmissao(estado.emissaoId, token);
        estado.dados = resposta || null;
        estado.vias = viasDoServidor();
        estado.erro = null;
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SEM_PERMISSAO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        if (e.codigo === 'NAO_ENCONTRADO') {
          estado.erro = 'A emissão ' + estado.emissaoId + ' não existe. ' +
            'Volte aos relatórios e escolha outra.';
        } else {
          estado.erro = e.mensagem || 'Falha ao carregar a ciência.';
        }
      } finally {
        estado.carregando = false;
      }
      redesenhar();
      redesenharFiltroEbarra();
      redesenharTabela();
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
    redesenharFiltro();
    redesenharTabela();
    carregar(false);
    return {
      destruir: function () {
        // Nenhum timer nesta tela.
      },
    };
  }
  global.Telas = global.Telas || {};
  global.Telas.ciencia = montar;
})(window);