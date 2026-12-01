// ============================================================================
// Tela de fechamento de periodo — v3 (Etapa 17)
//
// AQUI O MES FECHA. O dashboard informa; a triagem decide; esta tela CONGELA.
//
// Fechar e ato administrativo, nunca automatico. Enquanto o mes nao e fechado,
// tudo que sai dele e PARCIAL — e o espelho em PDF diz isso na capa. Quando o
// administrador fecha, o snapshot congela os numeros e a emissao oficial passa
// a ser possivel.
//
// ---------------------------------------------------------------------------
// v3 (18/11/2026) — O MES SOBREVIVE A NAVEGACAO ENTRE TELAS
//
// O DEFEITO, ENCONTRADO NO TESTE DE TELA DE 18/11/2026
//
//   Fechar outubro aqui e ir para #/relatorios mostrava NOVEMBRO. Cada tela
//   nascia com estado.mes = C.mesAtual(), entao trocar de tela descartava o mes
//   em que o administrador estava trabalhando.
//
//   O usuario leu isso como "o mes que eu fechei nao apareceu". A tela estava
//   correta para o mes que exibia; exibia o mes errado.
//
//   O fluxo real e fechar um mes e emitir o MESMO mes. Sem memoria de mes entre
//   as duas telas, o ciclo mensal exige reselecionar o mes a cada troca.
//
// CORRECAO: chave de sessao 'ponto.mes.operacao', compartilhada com
// relatorios.js v2. As duas leem ao montar e gravam ao trocar de mes.
//
//   sessionStorage, e nao localStorage: e estado de operacao da sessao. Fechar
//   o navegador encerra o trabalho do mes, e a proxima sessao comeca no mes
//   corrente — que e o comportamento esperado de quem abre o sistema no dia 1.
//
//   A chave e gravada tambem na montagem, para o caso de a tela abrir primeiro
//   (sessao nova) e o mes corrente virar o mes de referencia das duas telas.
//
// ---------------------------------------------------------------------------
// v2 (18/11/2026) — DOIS DEFEITOS DA v1, UM DE COMPORTAMENTO E UM DE ESTADO
//
// 1. A SETA DE MES NAO ATUALIZAVA O ROTULO. Este era o defeito grave.
//
//    barraMes() era montada UMA vez, em redesenharFiltro(), chamada apenas na
//    montagem da tela. carregar() buscava os dados novos e redesenhava o
//    CONTEUDO, mas nunca reconstruia a barra. Consequencia: estado.mes mudava,
//    a requisicao saia com o mes novo, o rotulo continuava escrito o mes
//    antigo — e como o mes corrente nao tem fechamento, os cards tambem
//    pareciam identicos. O usuario lia "o clique nao faz nada".
//
//    CORRECAO: redesenharFiltro() passou a ser chamado no INICIO e no FIM de
//    carregar(). No inicio para as setas entrarem em estado desabilitado
//    durante a busca (evita duplo clique gerar duas requisicoes); no fim para
//    o rotulo refletir o mes efetivamente carregado.
//
// 2. O CAMPO DE MES NAO TINHA `readonly` DE ESTADO. Se o usuario digitasse um
//    mes no seletor nativo e o carregamento falhasse, o input ficaria com um
//    valor que a tela nao reflete. Agora o valor e sempre reescrito a partir
//    de estado.mes no redesenho.
//
// ---------------------------------------------------------------------------
// AS TRES ESTADOS DA TELA
//
//   1. ABERTO COM PENDENCIA — o botao "Fechar periodo" fica desabilitado e a
//      tela explica por que: o backend recusa com 409 BACKLOG_ABERTO, e um
//      botao que so falha depois do clique e pior que um botao desabilitado
//      com motivo visivel.
//
//   2. ABERTO SEM PENDENCIA — botao habilitado. E o momento de fechar.
//
//   3. FECHADO — o snapshot e a prova do que foi congelado. O botao passa a
//      ser "Reabrir periodo", que exige motivo.
//
// ---------------------------------------------------------------------------
// POR QUE A TELA CARREGA TRES FONTES EM PARALELO
//
//   Api.fechamento(mes)        estado do periodo, snapshot e integridade
//   Api.resumoTriagem(mes)     backlog.total — a contagem que libera ou trava
//   Api.listarColaboradores()  mapa id -> nome
//
// A TERCEIRA E OBRIGATORIA: snapshot.linhas traz colaborador_id e NAO traz o
// nome. O SELECT de fechamento_snapshot nao faz JOIN com colaborador, e
// inventar o nome a partir do id produziria uma tabela com numeros no lugar de
// pessoas. O mapa resolve.
//
// ---------------------------------------------------------------------------
// O QUE NAO E RECALCULADO AQUI
//
// O snapshot guarda NUMEROS, nao referencias. Se o motor de calculo for
// corrigido em dezembro, o fechamento de novembro continua dizendo o que dizia
// em novembro. A tela apenas exibe o que veio — nunca soma, nunca recalcula.
//
// A integridade tambem vem pronta: fechamento.integridade.integra e o veredito
// de fechamento.verificarHashResumo, a mesma funcao do dominio.
//
// ---------------------------------------------------------------------------
// DEPENDENCIAS DE CARGA (index.html)
//   api.js, componentes.js, componentes-v2.js, roteador.js, telas/*.js, app.js
//   Usa C.el, C.limpar, C.icone, C.aviso, C.toast, C.esqueleto, C.estadoVazio,
//   C.navAdmin, C.mesExtenso, C.mesExtensoLongo, C.somarMes, C.dataBr,
//   C.dataHoraBr, C.minutosHhMm e C.fecharModal.
// ============================================================================

(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  // ---------------------------------------------------------------------------
  // CHAVE DE MES COMPARTILHADA COM relatorios.js
  //
  // Detalhe e justificativa no cabecalho do arquivo, secao v3.
  //
  // O regex valida o valor lido antes de usar: sessionStorage e texto que pode
  // ter sido alterado por script de terceiro, extensao ou versao anterior da
  // tela. Um mes invalido aqui viraria requisicao 400 e mensagem de erro na
  // cara do usuario sem motivo aparente.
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
  // ROTULOS
  // ---------------------------------------------------------------------------

  var ROTULO_ESTADO = {
    parcial: 'Periodo aberto',
    consolidado: 'Periodo fechado',
  };

  var AJUDA_ESTADO = {
    parcial: 'O mes ainda nao foi fechado. O espelho sai como DOCUMENTO PARCIAL.',
    consolidado: 'O snapshot congela os numeros. A emissao oficial e possivel a partir daqui.',
  };

  var ROTULO_TIPO_PENDENCIA = {
    colaborador_sem_marcacao: 'Sem marcação',
    divergencia_no_dia: 'Divergência no dia',
    relogio_divergente: 'Relógio divergente',
    dia_sem_presenca: 'Dia sem presença',
  };

  function rotuloTipoPendencia(tipo) {
    return ROTULO_TIPO_PENDENCIA[tipo] || String(tipo || '').replace(/_/g, ' ');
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

  function periodoLongo(mes) {
    return C.mesExtensoLongo ? C.mesExtensoLongo(mes) : String(mes || '');
  }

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

  function minutosHhMm(min) {
    if (C.minutosHhMm) return C.minutosHhMm(min || 0);
    var n = Number(min);
    if (!Number.isFinite(n)) return '--:--';
    var sinal = n < 0 ? '-' : '';
    var abs = Math.abs(n);
    return sinal + String(Math.floor(abs / 60)).padStart(2, '0') + ':' +
      String(abs % 60).padStart(2, '0');
  }

  function hashCurto(hash) {
    if (!hash || typeof hash !== 'string') return '--';
    if (hash.length <= 16) return hash;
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
      carregando: true,
      erro: null,
      fechamento: null,     // resposta crua de GET /api/fechamento/:mes
      backlog: null,        // resumo.backlog.total
      colaboradores: [],    // para o mapa id -> nome
      enviando: false,
    };

    var area = C.el('div', { classe: 'fechamento-pagina' });

    // =========================================================================
    // MAPA DE NOMES
    // =========================================================================

    function mapaNomes() {
      var mapa = {};
      estado.colaboradores.forEach(function (c) {
        mapa[String(c.id)] = c.nome;
      });
      return mapa;
    }

    function nomeDoColaborador(id) {
      var mapa = mapaNomes();
      return mapa[String(id)] || ('Colaborador ' + id);
    }

    // =========================================================================
    // CABECALHO
    // =========================================================================

    function cabecalhoTela() {
      var esquerda = C.el('div', { classe: 'fechamento-cabecalho-texto' }, [
        C.el('span', { classe: 'fechamento-sobrelinha', texto: 'Área administrativa' }),
        C.el('h1', { classe: 'fechamento-titulo', texto: 'Fechamento de período' }),
        C.el('p', {
          classe: 'fechamento-descricao',
          texto: 'Fechar congela os números do mês. Reabrir exige motivo e fica registrado.',
        }),
      ]);

      var verTriagem = C.el('a', {
        href: '#/triagem',
        classe: 'botao botao-secundario',
      }, [
        C.icone('check-circulo', 18),
        C.el('span', { texto: 'Ir para a triagem' }),
      ]);

      var direita = C.el('div', { classe: 'fechamento-cabecalho-acoes' }, [verTriagem]);
      return C.el('div', { classe: 'fechamento-cabecalho' }, [esquerda, direita]);
    }

    // =========================================================================
    // NAV E FILTRO DE MES
    // =========================================================================

    var areaNav = C.el('div');
    var areaFiltro = C.el('div');

    function atualizarNav() {
      C.limpar(areaNav);
      areaNav.appendChild(C.navAdmin('fechamento', {}));
    }

    /**
     * Barra de mes.
     *
     * v2 — ESTA FUNCAO E CHAMADA A CADA CARREGAMENTO. Antes so rodava na
     * montagem, e por isso o rotulo do mes ficava congelado no valor inicial.
     *
     * v3 — grava o mes na chave de sessao ao trocar, para relatorios.js abrir
     * no mesmo mes.
     */
    function barraMes() {
      var ocupado = estado.carregando;

      var setaEsquerda = C.el('button', {
        classe: 'fechamento-seta',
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
        classe: 'fechamento-seta',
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
        id: 'fechamento-mes',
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
        classe: 'fechamento-mes',
        for: 'fechamento-mes',
      }, [
        C.icone('calendario', 18),
        C.el('span', { classe: 'fechamento-mes-texto', texto: C.mesExtenso(estado.mes) }),
        C.icone('chevron-baixo', 16),
        entradaMes,
      ]);

      var barra = C.el('div', { classe: 'fechamento-filtros' }, [
        setaEsquerda,
        seletorMes,
        setaDireita,
      ]);

      if (estado.carregando) barra.appendChild(C.el('span', {
        classe: 'fechamento-carregando',
        texto: 'Carregando…',
        role: 'status',
      }));

      return barra;
    }

    function redesenharFiltro() {
      C.limpar(areaFiltro);
      areaFiltro.appendChild(barraMes());
    }

    // =========================================================================
    // CONTEUDO
    // =========================================================================

    var areaConteudo = C.el('div');

    function estadoDoPeriodo() {
      if (!estado.fechamento) return null;
      return estado.fechamento.estado || 'parcial';
    }

    function estaFechado() {
      return estadoDoPeriodo() === 'consolidado';
    }

    function temBacklog() {
      return typeof estado.backlog === 'number' && estado.backlog > 0;
    }

    // ------------------------------------------------------------- cards topo

    function cardResumo(opcoes) {
      var caixa = C.el('div', {
        classe: 'fechamento-card' + (opcoes.variante ? ' fechamento-card--' + opcoes.variante : ''),
      });

      var circulo = C.el('div', {
        classe: 'fechamento-card-icone' + (opcoes.cor ? ' ' + opcoes.cor : ''),
        'aria-hidden': 'true',
      });
      var ic = C.icone(opcoes.icone, 22);
      if (ic) circulo.appendChild(ic);
      caixa.appendChild(circulo);

      caixa.appendChild(C.el('div', { classe: 'fechamento-card-corpo' }, [
        C.el('span', { classe: 'fechamento-card-rotulo', texto: opcoes.rotulo }),
        C.el('span', {
          classe: 'fechamento-card-valor' + (opcoes.texto ? ' fechamento-card-valor--texto' : ''),
          texto: String(opcoes.valor),
        }),
        C.el('span', { classe: 'fechamento-card-legenda', texto: opcoes.legenda }),
      ]));

      return caixa;
    }

    function gradeResumo() {
      var fechado = estaFechado();
      var fechamentoDados = estado.fechamento && estado.fechamento.fechamento
        ? estado.fechamento.fechamento
        : null;

      var totalBacklog = typeof estado.backlog === 'number' ? estado.backlog : null;

      var cartoes = [
        cardResumo({
          icone: fechado ? 'check-circulo' : 'documento',
          cor: fechado ? 'verde' : 'ambar',
          rotulo: 'Estado do período',
          valor: ROTULO_ESTADO[estadoDoPeriodo()] || '--',
          texto: true,
          legenda: AJUDA_ESTADO[estadoDoPeriodo()] || '',
        }),
        cardResumo({
          icone: 'info',
          cor: totalBacklog === 0 ? 'verde' : 'vermelho',
          rotulo: 'Pendências no backlog',
          valor: totalBacklog === null ? '—' : totalBacklog,
          legenda: totalBacklog === 0
            ? 'Nada a decidir. O mês pode fechar.'
            : 'O mês só fecha com o backlog zerado.',
        }),
        cardResumo({
          icone: 'grafico',
          cor: 'azul',
          rotulo: 'Versão do fechamento',
          valor: fechamentoDados ? 'v' + fechamentoDados.versao : '—',
          texto: true,
          legenda: fechamentoDados
            ? 'fechado em ' + dataHoraBr(fechamentoDados.fechadoEm)
            : 'Nenhum fechamento neste mês.',
        }),
        cardResumo({
          icone: 'chave',
          cor: fechado ? 'verde' : 'cinza',
          rotulo: 'Integridade do snapshot',
          valor: fechado
            ? (estado.fechamento.integridade && estado.fechamento.integridade.integra
              ? 'Íntegro'
              : 'Divergente')
            : '—',
          texto: true,
          legenda: fechado
            ? 'hash ' + hashCurto(fechamentoDados && fechamentoDados.hashResumo)
            : 'Só existe depois do fechamento.',
        }),
      ];

      return C.el('div', { classe: 'fechamento-resumo' }, cartoes);
    }

    // ------------------------------------------------------------- bloco aberto

    function blocoPeriodoAberto() {
      var caixa = C.el('div', { classe: 'fechamento-cartao' });
      caixa.appendChild(C.el('h2', {
        classe: 'fechamento-cartao-titulo',
        texto: 'Fechar ' + periodoLongo(estado.mes),
      }));

      var ultimo = estado.fechamento && estado.fechamento.ultimo_fechamento
        ? estado.fechamento.ultimo_fechamento
        : null;

      if (ultimo && ultimo.reaberto_em) {
        caixa.appendChild(C.el('p', {
          classe: 'fechamento-cartao-texto',
          texto: 'A versão ' + ultimo.versao + ' foi reaberta em ' +
            dataHoraBr(ultimo.reaberto_em) +
            (ultimo.motivo_reabertura ? ' com o motivo: ' + ultimo.motivo_reabertura : '') +
            '. O próximo fechamento será a versão ' + (ultimo.versao + 1) + '.',
        }));
      }

      if (temBacklog()) {
        caixa.appendChild(C.aviso(
          'alerta',
          estado.backlog + (estado.backlog === 1 ? ' pendência em aberto' : ' pendências em aberto'),
          'Fechar congelaria um número que ainda pode mudar. Decida as pendências na triagem antes de fechar.'
        ));
      } else {
        caixa.appendChild(C.aviso(
          'info',
          'Backlog zerado',
          'Todas as pendências do mês foram decididas. O fechamento pode ser feito agora.'
        ));
      }

      var acoes = C.el('div', { classe: 'fechamento-cartao-acoes' });

      var verTriagem = C.el('a', {
        href: '#/triagem',
        classe: 'botao botao-secundario',
      }, [
        C.icone('check-circulo', 18),
        C.el('span', { texto: 'Decidir pendências' }),
      ]);
      acoes.appendChild(verTriagem);

      var fechar = C.el('button', {
        classe: 'botao',
        type: 'button',
        disabled: temBacklog() || estado.enviando ? 'disabled' : null,
        title: temBacklog() ? 'Zere o backlog antes de fechar' : 'Fechar o período',
      }, [
        C.icone('check-circulo', 18),
        C.el('span', { texto: 'Fechar período' }),
      ]);
      fechar.addEventListener('click', function () {
        if (temBacklog() || estado.enviando) return;
        abrirFechamento();
      });
      acoes.appendChild(fechar);

      caixa.appendChild(acoes);
      return caixa;
    }

    // ------------------------------------------------------------- bloco fechado

    function tabelaSnapshot() {
      var dados = estado.fechamento;
      var linhas = dados && dados.snapshot && Array.isArray(dados.snapshot.linhas)
        ? dados.snapshot.linhas
        : [];

      if (linhas.length === 0) {
        return C.estadoVazio(
          'Snapshot sem linhas',
          'O fechamento existe, mas nenhum colaborador foi incluído.'
        );
      }

      var areaTabela = C.el('div', { classe: 'fechamento-tabela-area' });
      var tabela = C.el('table', { classe: 'fechamento-tabela' });

      var thead = C.el('thead');
      var linhaCabecalho = C.el('tr');
      [
        { texto: 'Colaborador', alinhamento: 'left' },
        { texto: 'Previsto', alinhamento: 'right' },
        { texto: 'Trabalhado', alinhamento: 'right' },
        { texto: 'Saldo', alinhamento: 'right' },
        { texto: 'Dias OK', alinhamento: 'right' },
        { texto: 'Pendentes', alinhamento: 'right' },
        { texto: 'Folga', alinhamento: 'right' },
        { texto: 'Feriado', alinhamento: 'right' },
        { texto: 'Falta', alinhamento: 'right' },
        { texto: 'Ajustado', alinhamento: 'right' },
      ].forEach(function (c) {
        linhaCabecalho.appendChild(C.el('th', {
          classe: c.alinhamento === 'right' ? 'numero' : null,
          texto: c.texto,
        }));
      });
      thead.appendChild(linhaCabecalho);
      tabela.appendChild(thead);

      var tbody = C.el('tbody');
      linhas.forEach(function (l) {
        var tr = C.el('tr');
        tr.appendChild(C.el('td', { texto: nomeDoColaborador(l.colaborador_id) }));

        function numero(valor) {
          tr.appendChild(C.el('td', { classe: 'numero', texto: String(valor || 0) }));
        }

        tr.appendChild(C.el('td', { classe: 'numero', texto: minutosHhMm(l.previsto_min) }));
        tr.appendChild(C.el('td', { classe: 'numero', texto: minutosHhMm(l.realizado_min) }));

        var saldo = Number(l.saldo_min) || 0;
        tr.appendChild(C.el('td', {
          classe: 'numero fechamento-saldo' +
            (saldo < 0 ? ' fechamento-saldo--negativo' : (saldo > 0 ? ' fechamento-saldo--positivo' : '')),
          texto: minutosHhMm(saldo),
        }));

        numero(l.dias_ok);
        numero(l.dias_pendentes);
        numero(l.dias_folga);
        numero(l.dias_feriado);
        numero(l.dias_falta);
        numero(l.dias_ajustado);

        tbody.appendChild(tr);
      });
      tabela.appendChild(tbody);

      areaTabela.appendChild(tabela);
      return areaTabela;
    }

    function blocoPeriodoFechado() {
      var dados = estado.fechamento;
      var f = dados.fechamento;
      var caixa = C.el('div', { classe: 'fechamento-cartao' });

      caixa.appendChild(C.el('h2', {
        classe: 'fechamento-cartao-titulo',
        texto: 'Versão ' + f.versao + ' · fechada em ' + dataHoraBr(f.fechadoEm),
      }));

      var meta = [];
      if (f.fechadoPorNome) meta.push('por ' + f.fechadoPorNome);
      if (f.observacao) meta.push('observação: ' + f.observacao);
      if (meta.length > 0) {
        caixa.appendChild(C.el('p', {
          classe: 'fechamento-cartao-texto',
          texto: meta.join(' · '),
        }));
      }

      caixa.appendChild(C.el('p', {
        classe: 'fechamento-hash',
        texto: 'hash do resumo: ' + (f.hashResumo || '--'),
      }));

      if (dados.integridade && dados.integridade.integra === false) {
        caixa.appendChild(C.aviso(
          'erro',
          'Snapshot divergente',
          'O hash recalculado não corresponde ao gravado. O snapshot foi alterado fora do sistema. ' +
          'Não reabra nem reemita antes de investigar.'
        ));
      }

      caixa.appendChild(tabelaSnapshot());

      var acoes = C.el('div', { classe: 'fechamento-cartao-acoes' });

      var reabrir = C.el('button', {
        classe: 'botao botao-perigo',
        type: 'button',
        disabled: estado.enviando ? 'disabled' : null,
        title: 'Reabrir o período',
      }, [
        C.icone('chave', 18),
        C.el('span', { texto: 'Reabrir período' }),
      ]);
      reabrir.addEventListener('click', function () {
        if (estado.enviando) return;
        abrirReabertura();
      });
      acoes.appendChild(reabrir);

      caixa.appendChild(acoes);
      return caixa;
    }

    // =========================================================================
    // MODAIS
    // =========================================================================

    function abrirFechamento() {
      var campoObservacao = C.el('textarea', {
        id: 'fech-observacao',
        rows: 3,
        placeholder: 'Opcional. Ex.: mês conferido com o RH antes do fechamento.',
        'aria-label': 'Observação do fechamento',
      });

      var erroGeral = C.el('div');

      var corpoForm = C.el('div', null, [
        erroGeral,
        C.el('p', {
          classe: 'texto-pequeno margem-baixo',
          texto: 'Fechar grava um snapshot com os números do mês inteiro e o hash do resumo. ' +
            'A partir daí a emissão oficial é possível, e qualquer escrita no mês exige reabertura.',
        }),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo',
            for: 'fech-observacao',
            texto: 'Observação',
          }),
          campoObservacao,
          C.el('span', {
            classe: 'campo-dica',
            texto: 'Fica gravada na auditoria com o seu nome.',
          }),
        ]),
      ]);

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;

      titulo.textContent = 'Fechar ' + periodoLongo(estado.mes);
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
        texto: 'Fechar período',
      });

      confirmar.addEventListener('click', async function () {
        if (estado.enviando) return;

        if (!idAdmin) {
          C.limpar(erroGeral);
          erroGeral.appendChild(C.aviso(
            'erro',
            'Sessão sem autor',
            'A sessão não traz o id do administrador. Saia e entre novamente.'
          ));
          return;
        }

        estado.enviando = true;
        confirmar.disabled = true;
        confirmar.textContent = 'Fechando...';
        C.limpar(erroGeral);

        try {
          await Api.fecharPeriodo(
            estado.mes,
            idAdmin,
            campoObservacao.value.trim() || null,
            token
          );
          estado.enviando = false;
          C.fecharModal(true);
          C.toast('Período fechado. O snapshot foi gravado.', 'sucesso');
          await carregar();
        } catch (e) {
          estado.enviando = false;
          confirmar.disabled = false;
          confirmar.textContent = 'Fechar período';
          C.limpar(erroGeral);

          if (e.codigo === 'BACKLOG_ABERTO') {
            var total = typeof e.total === 'number' ? e.total : null;
            erroGeral.appendChild(C.aviso(
              'alerta',
              total === null
                ? 'Backlog aberto'
                : total + (total === 1 ? ' pendência em aberto' : ' pendências em aberto'),
              'O mês não fecha com pendência sem decisão. A lista abaixo é a que o servidor recusou.'
            ));

            var pendentes = Array.isArray(e.pendentes) ? e.pendentes : [];
            if (pendentes.length > 0) {
              var lista = C.el('ul', { classe: 'fechamento-lista-pendencias' });
              pendentes.forEach(function (p) {
                lista.appendChild(C.el('li', {
                  texto: dataBr(p.data) + ' · ' +
                    (p.colaboradorNome || 'Dia inteiro') + ' · ' +
                    rotuloTipoPendencia(p.tipo),
                }));
              });
              erroGeral.appendChild(lista);
            }

            if (total !== null && pendentes.length < total) {
              erroGeral.appendChild(C.el('p', {
                classe: 'texto-pequeno',
                texto: 'E mais ' + (total - pendentes.length) + ' pendência(s) não listada(s).',
              }));
            }

            erroGeral.appendChild(C.el('p', {
              classe: 'texto-pequeno',
              texto: 'Feche esta janela, decida as pendências na triagem e volte.',
            }));
          } else if (e.codigo === 'JA_FECHADO') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Período já fechado',
              'Este mês já está na versão ' + (e.versao || '?') + '. Reabra antes de fechar de novo.'
            ));
          } else if (e.codigo === 'MES_FUTURO') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Mês futuro',
              'Não há o que fechar em um mês que ainda não começou.'
            ));
          } else {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Não foi possível fechar',
              e.mensagem || 'Falha ao fechar o período.'
            ));
          }
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(confirmar);
      fundo.hidden = false;
      campoObservacao.focus();
    }

    function abrirReabertura() {
      var campoMotivo = C.el('textarea', {
        id: 'reab-motivo',
        rows: 3,
        placeholder: 'Obrigatório. Ex.: colaborador esqueceu de bater no dia 28 e o RH só soube agora.',
        'aria-label': 'Motivo da reabertura',
      });

      var erroGeral = C.el('div');
      var dados = estado.fechamento && estado.fechamento.fechamento
        ? estado.fechamento.fechamento
        : null;

      var corpoForm = C.el('div', null, [
        erroGeral,
        C.el('p', {
          classe: 'texto-pequeno margem-baixo',
          texto: 'Reabrir libera a escrita no mês e o espelho volta a sair como PARCIAL. ' +
            'O snapshot NÃO é apagado: ele fica como prova do que foi fechado, e o próximo ' +
            'fechamento é uma versão nova' +
            (dados ? ' (será a versão ' + (dados.versao + 1) + ').' : '.'),
        }),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: 'reab-motivo',
            texto: 'Motivo da reabertura',
          }),
          campoMotivo,
          C.el('span', {
            classe: 'campo-dica',
            texto: 'Fica registrado na auditoria com o seu nome.',
          }),
        ]),
      ]);

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;

      titulo.textContent = 'Reabrir ' + periodoLongo(estado.mes);
      C.limpar(corpoEl);
      corpoEl.appendChild(corpoForm);
      C.limpar(acoesEl);

      var voltar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Manter fechado',
      });
      voltar.addEventListener('click', function () { C.fecharModal(false); });

      var confirmar = C.el('button', {
        classe: 'botao botao-perigo',
        type: 'button',
        texto: 'Reabrir período',
      });

      confirmar.addEventListener('click', async function () {
        if (estado.enviando) return;

        var motivo = campoMotivo.value.trim();
        C.limpar(erroGeral);

        if (motivo.length === 0) {
          campoMotivo.setAttribute('aria-invalid', 'true');
          erroGeral.appendChild(C.aviso(
            'erro',
            'Motivo obrigatório',
            'A reabertura exige motivo: ele fica na auditoria com o seu nome.'
          ));
          campoMotivo.focus();
          return;
        }
        campoMotivo.removeAttribute('aria-invalid');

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
        confirmar.textContent = 'Reabrindo...';

        try {
          await Api.reabrirPeriodo(estado.mes, motivo, idAdmin, token);
          estado.enviando = false;
          C.fecharModal(true);
          C.toast('Período reaberto. A escrita voltou a funcionar.', 'sucesso');
          await carregar();
        } catch (e) {
          estado.enviando = false;
          confirmar.disabled = false;
          confirmar.textContent = 'Reabrir período';
          C.limpar(erroGeral);

          if (e.codigo === 'NAO_FECHADO') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Período não está fechado',
              'Não há o que reabrir neste mês.'
            ));
          } else {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Não foi possível reabrir',
              e.mensagem || 'Falha ao reabrir o período.'
            ));
          }
        }
      });

      acoesEl.appendChild(voltar);
      acoesEl.appendChild(confirmar);
      fundo.hidden = false;
      campoMotivo.focus();
    }

    // =========================================================================
    // DESENHO
    // =========================================================================

    function redesenhar() {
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
          C.aviso('erro', 'Falha ao carregar o fechamento', estado.erro),
          C.el('div', { classe: 'margem-topo' }, [tentar]),
        ]));
        return;
      }

      areaConteudo.appendChild(gradeResumo());

      if (estaFechado()) {
        areaConteudo.appendChild(blocoPeriodoFechado());
      } else {
        areaConteudo.appendChild(blocoPeriodoAberto());
      }
    }

    // =========================================================================
    // CARREGAR — tres fontes em paralelo
    // =========================================================================

    async function carregar() {
      estado.carregando = true;
      estado.erro = null;
      redesenharFiltro();
      redesenhar();

      try {
        var resultados = await Promise.all([
          Api.fechamento(estado.mes, token),
          Api.resumoTriagem(estado.mes, token),
          Api.listarColaboradores(token),
        ]);

        var dadosFechamento = resultados[0] || {};
        var dadosResumo = resultados[1] || {};
        var dadosColaboradores = resultados[2] || {};

        estado.fechamento = dadosFechamento;
        estado.backlog = dadosResumo.backlog && typeof dadosResumo.backlog.total === 'number'
          ? dadosResumo.backlog.total
          : 0;
        estado.colaboradores = Array.isArray(dadosColaboradores.colaboradores)
          ? dadosColaboradores.colaboradores
          : (Array.isArray(dadosColaboradores) ? dadosColaboradores : []);
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SEM_PERMISSAO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao carregar o fechamento.';
      } finally {
        estado.carregando = false;
      }

      redesenharFiltro();
      redesenhar();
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
    // Grava o mes na chave compartilhada tambem na montagem: se esta tela abrir
    // primeiro numa sessao nova, o mes corrente vira a referencia das duas.
    gravarMesOperacao(estado.mes);
    carregar();

    return {
      destruir: function () {
        // Nenhum timer nesta tela.
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.fechamento = montar;

})(window);