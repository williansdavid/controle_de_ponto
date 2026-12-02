// ============================================================================
// Tela de triagem — v8 (memoria de mes)
//
// AQUI O ADMINISTRADOR DECIDE. O dashboard (#/dashboard) so informa; esta tela
// executa: decide pendencia, reverte decisao, cadastra feriado, LANCA BATIDA
// FALTANTE, CANCELA batida de ajuste e CORRIGE HORARIO de batida existente.
//
// ---------------------------------------------------------------------------
// v8 (18/11/2026, Etapa 17) — O MES SOBREVIVE A NAVEGACAO ENTRE TELAS
//
// 1. MEMORIA DE MES. estado.mes nascia em C.mesAtual() e morria ali. Fechar
//    outubro em #/fechamento e vir para #/triagem mostrava novembro — e a
//    triagem abria no mes errado, com o backlog errado, sem nenhum aviso.
//
//    Correcao: chave de sessao 'ponto.mes.operacao', a MESMA de fechamento.js
//    v3 e relatorios.js v2. As tres telas leem ao montar e gravam ao trocar.
//    Detalhe e justificativa da escolha de sessionStorage estao no cabecalho
//    do fechamento.js v3.
//
//    O regex valida o valor lido: sessionStorage e texto que pode ter sido
//    alterado por versao anterior da tela. Mes invalido viraria requisicao 400
//    e mensagem de erro na cara do usuario sem motivo aparente.
//
// 2. FILTRO DE COLABORADOR INCOMPLETO. ajustesFiltrados() filtra por
//    estado.filtroColaborador, mas o <select> era montado apenas com
//    pendencias.concat(decisoes). Colaborador com batida lancada e nenhuma
//    pendencia no mes — o caso mais comum de quem acabou de ser ajustado —
//    nao aparecia na lista, e o bloco "Ajustes do periodo" ficava
//    infiltravel. A validacao em redesenharTudo tinha o mesmo furo e derrubava
//    o filtro no redesenho seguinte. As duas fontes passaram a incluir
//    estado.ajustes.
//
// 3. SETAS DESABILITADAS DURANTE A CARGA. Dois cliques rapidos disparavam
//    duas requisicoes com meses diferentes, e a resposta mais lenta vencia.
//    Mesmo tratamento do fechamento.js v2.
//
// 4. SEM_PERMISSAO no catch de carregar(). A v7 tratava so NAO_AUTENTICADO.
//
// ---------------------------------------------------------------------------
// v7 (18/11/2026, Etapa 16) — CORRECAO DE HORARIO NA TELA
//
// O QUE ENTROU
//   1. Botao "Corrigir horario" em cada pendencia de colaborador. Abre modal
//      que lista TODAS as batidas do dia com campo de hora, e envia uma
//      correcao por batida alterada.
//   2. Botao "Corrigir horario" em cada batida ativa do bloco "Ajustes do
//      periodo", ja com a marcacao pre-selecionada.
//
// POR QUE O MODAL LISTA TODAS AS BATIDAS DO DIA, E NAO UMA SO
//   O caso real que motivou a etapa: o operador esqueceu de bater e bateu bem
//   depois. Ele nao errou uma batida — errou o horario de UMA batida, mas o
//   administrador so descobre QUAL olhando o dia inteiro. Abrir um modal por
//   batida obrigaria a abrir quatro para achar a errada.
//
// DE ONDE VEM AS BATIDAS
//   GET /api/calculo/dia devolve `marcacoes` desde o rotas-calculo.js v4, com
//   id, tipo, horario_servidor, horario_vigente e ajustado. Se a rota nao for
//   v4, o modal avisa em vez de abrir vazio.
//
// POR QUE UMA CHAMADA POR BATIDA ALTERADA
//   A rota POST /api/triagem/ajuste-horario corrige UMA marcacao e grava UM
//   elo na cadeia. Corrigir duas em uma chamada produziria um elo para dois
//   fatos — e a cadeia deixaria de distinguir o que aconteceu. As chamadas sao
//   SEQUENCIAIS: se a primeira falhar por ORDEM_INVALIDA, a segunda ainda pode
//   ser tentada, e o relatorio final diz exatamente o que passou e o que nao.
//
// ---------------------------------------------------------------------------
// v6 (17/11/2026) — REDESENHO VISUAL. NENHUMA REGRA DE NEGOCIO MUDOU.
//   1. Barra de filtros: setas de mes, seletor estilizado, select de
//      colaborador com icone, chips de filtro por tipo.
//   2. Cards de resumo em tres colunas.
//   3. Card de pendencia em grid de quatro colunas.
//   4. Timeline do ciclo por C.timelineCiclo.
//   5. Esqueleto de carregamento.
//   6. Acentos em todos os textos visiveis.
//
// v5 (11/11/2026) — AJUSTE E CANCELAMENTO NA INTERFACE
// v4 (11/11/2026) — NAVEGACAO VIA COMPONENTE E dataHoraBr
// v2 (11/11/2026) — BLOCO DE DECIDIDOS E REVERSAO PERSISTENTE
//
// ---------------------------------------------------------------------------
// FONTE: AS ROTAS DAS ETAPAS 9/10/11/16
//
//   GET    /api/triagem/pendencias?mes=YYYY-MM[&colaboradorId][&incluirHoje=1]
//   GET    /api/triagem/decididos?mes=YYYY-MM[&colaboradorId]
//   GET    /api/triagem/ajustes?mes=YYYY-MM[&colaboradorId][&incluirCancelados=1]
//   GET    /api/triagem/resumo?mes=YYYY-MM
//   GET    /api/calculo/dia?colaboradorId=&data=
//   POST   /api/triagem/decidir        { colaboradorId, data, status, motivo }
//   POST   /api/triagem/ajuste         { colaboradorId, data, tipo, hora, motivo }
//   POST   /api/triagem/ajuste-horario { marcacaoId, horario, motivo, autorId }
//   POST   /api/triagem/feriado        { data, descricao }
//   DELETE /api/triagem/decidir?colaboradorId=&data=
//   DELETE /api/triagem/ajuste?marcacaoId=&motivo=&autorId=
//   DELETE /api/triagem/feriado?data=
//
// ---------------------------------------------------------------------------
// DIA_SEM_PRESENCA NAO TEM BOTAO
//   O tipo 'dia_sem_presenca' e pendencia de DIA: colaboradorId e
//   colaboradorNome vem nulos. Nao ha batida a lancar nem horario a corrigir
//   num dia sem ninguem. Mostra nota informativa, nao acao.
//
// ---------------------------------------------------------------------------
// MOTIVO E OBRIGATORIO EM QUATRO CASOS
//   status_dia: 'falta_justificada' e 'ajustado'.
//   ajuste, cancelamento e correcao de horario: sempre.
//
// ---------------------------------------------------------------------------
// DEPENDENCIAS DE CARGA (index.html)
//   api.js, componentes.js, componentes-v2.js, roteador.js, telas/*.js, app.js
//   Este arquivo usa C.icone, C.diaSemana, C.timelineCiclo, C.iniciais,
//   C.mesExtenso, C.mesExtensoLongo, C.somarMes, C.esqueleto, C.aviso,
//   C.estadoVazio, C.toast, C.confirmarModal, C.carregando e C.dataHoraBr —
//   definidos em componentes.js e componentes-v2.js.
//
//   v7 USA Api.corrigirHorario, que precisa existir no api.js (v6+). Sem ela,
//   o botao "Corrigir horario" abre o modal e falha ao salvar.
// ============================================================================
(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  // ---------------------------------------------------------------------------
  // MAPAS DE ROTULO — AQUI OS ACENTOS SAO OBRIGATORIOS
  // Sao texto que o usuario le. As chaves sao valores de API e NAO recebem
  // acento: 'colaborador_sem_marcacao' continua exatamente assim.
  // ---------------------------------------------------------------------------
  var ROTULO_TIPO = {
    colaborador_sem_marcacao: 'Sem marcação',
    divergencia_no_dia: 'Divergência no dia',
    relogio_divergente: 'Relógio divergente',
    dia_sem_presenca: 'Dia sem presença',
    // v13 (02/12/2026)
    sem_escala: 'Sem escala',
    saldo_fora_tolerancia: 'Saldo fora do tolerado',
  };

  var AJUDA_TIPO = {
    colaborador_sem_marcacao: 'Escala prevista e nenhuma batida registrada.',
    divergencia_no_dia: 'Ciclo de batidas incompleto ou fora da escala.',
    // Os dois casos em que o dia "parece normal" para o sistema mas exige
    // conferencia — foram os que passavam invisiveis.
    sem_escala: 'Colaborador sem jornada cadastrada para esta data. ' +
      'Sem escala o sistema nao calcula o dia: cadastre em Escalas.',
    saldo_fora_tolerancia: 'As batidas existem e a ordem esta certa, ' +
      'mas a conta do dia nao fecha em mais de 30 minutos.',
    relogio_divergente: 'Marcação gravada com relógio fora da tolerância.',
    dia_sem_presenca: 'Dia com escala prevista e nenhuma batida de ninguém.',
  };

  var ROTULO_STATUS = {
    ok: 'OK',
    pendente: 'Pendente',
    feriado: 'Feriado',
    folga_nao_programada: 'Folga',
    folga: 'Folga',
    falta_justificada: 'Falta justificada',
    falta_injustificada: 'Falta injustificada',
    ajustado: 'Ajustado',
  };

  var ROTULO_MARCACAO = {
    entrada: 'Entrada',
    saida_almoco: 'Saída almoço',
    retorno_almoco: 'Retorno almoço',
    saida: 'Saída',
  };

  /**
   * Ordem do ciclo. Lista os tipos que faltam na ordem certa, e nao na ordem
   * que o Set do backend devolveu.
   */
  var ORDEM_CICLO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

  var STATUS_DECISAO = [
    {
      valor: 'folga_nao_programada',
      rotulo: 'Folga',
      descricao: 'Dia não trabalhado, sem prejuízo.',
      exigemMotivo: false,
    },
    {
      valor: 'falta_justificada',
      rotulo: 'Falta justificada',
      descricao: 'Ausência com justificativa registrada.',
      exigemMotivo: true,
    },
    {
      valor: 'falta_injustificada',
      rotulo: 'Falta injustificada',
      descricao: 'Ausência sem justificativa.',
      exigemMotivo: false,
    },
    {
      valor: 'ajustado',
      rotulo: 'Ajustado',
      descricao: 'Marcação corrigida pelo administrador.',
      exigemMotivo: true,
    },
    {
      valor: 'feriado',
      rotulo: 'Feriado',
      descricao: 'Dia de feriado.',
      exigemMotivo: false,
    },
  ];

  /**
   * Configuracao visual por tipo de pendencia.
   *
   * FONTE UNICA. Se um tipo novo aparecer na API, ele cai no padrao cinza em
   * vez de quebrar — e a tela mostra a chave crua no rotulo, o que denuncia o
   * caso em vez de esconde-lo.
   */
  var VISUAL_TIPO = {
    dia_sem_presenca: { cor: 'ambar', variante: 'ambar' },
    divergencia_no_dia: { cor: 'azul', variante: 'azul' },
    relogio_divergente: { cor: 'azul', variante: 'azul' },
    colaborador_sem_marcacao: { cor: 'vermelho', variante: 'vermelho' },
  };

  // ---------------------------------------------------------------------------
  // CHAVE DE MES COMPARTILHADA COM fechamento.js E relatorios.js
  //
  // Detalhe e justificativa no cabecalho do fechamento.js v3. Copia deliberada
  // das duas funcoes: shared/ nao existe no projeto, e criar um modulo comum
  // para 12 linhas faria uma tela depender de um arquivo que so serve para
  // tres. Quando o quarto consumidor aparecer, promove-se.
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
  // SESSAO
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
  // ROTULOS E CLASSIFICACAO
  // ---------------------------------------------------------------------------
  function rotuloTipo(tipo) {
    return ROTULO_TIPO[tipo] || String(tipo || '').replace(/_/g, ' ');
  }

  function rotuloStatus(status) {
    return ROTULO_STATUS[status] || String(status || '').replace(/_/g, ' ');
  }

  function rotuloMarcacao(tipo) {
    return ROTULO_MARCACAO[tipo] || String(tipo || '').replace(/_/g, ' ');
  }

  function statusPorValor(valor) {
    for (var i = 0; i < STATUS_DECISAO.length; i++) {
      if (STATUS_DECISAO[i].valor === valor) return STATUS_DECISAO[i];
    }
    return null;
  }

  function ehPendenciaDeDia(p) {
    return !p || p.colaboradorId === null || p.colaboradorId === undefined;
  }

  function nomeDoColaborador(p) {
    if (!p) return '--';
    if (p.colaboradorNome) return p.colaboradorNome;
    if (p.nome) return p.nome;
    if (p.colaboradorId) return 'Colaborador ' + p.colaboradorId;
    return 'Pendência do dia';
  }

  /**
   * Tipos que faltam, na ordem do ciclo.
   *
   * Aceita DOIS caminhos, porque historicamente a API devolvia formatos
   * diferentes em rotas diferentes:
   *
   *   /api/calculo/dia        -> detalhe.faltando
   *   /api/triagem/ajustes    -> calculo_atualizado.detalhe.faltando
   *   /api/triagem/pendencias -> detalhe.faltando (v4 do dominio)
   *                              ou detalhe.detalhe_calculo.faltando (v3)
   *
   * O dominio v4 unifica o formato, mas a funcao mantem os dois caminhos como
   * defesa em profundidade.
   */
  function faltandoBruto(p) {
    if (!p || !p.detalhe) return [];
    if (Array.isArray(p.detalhe.faltando)) return p.detalhe.faltando;
    if (p.detalhe.detalhe_calculo &&
        Array.isArray(p.detalhe.detalhe_calculo.faltando)) {
      return p.detalhe.detalhe_calculo.faltando;
    }
    return [];
  }

  function faltandoOrdenado(p) {
    var bruto = faltandoBruto(p);
    var presentes = {};
    bruto.forEach(function (t) { presentes[t] = true; });
    var ordenados = ORDEM_CICLO.filter(function (t) { return presentes[t]; });
    bruto.forEach(function (t) {
      if (ORDEM_CICLO.indexOf(t) === -1) ordenados.push(t);
    });
    return ordenados;
  }

  /**
   * Tipos registrados no dia, na ordem do ciclo.
   */
  function registradosOrdenados(p) {
    if (!p || !p.detalhe || !Array.isArray(p.detalhe.tipos_registrados)) return [];
    var presentes = {};
    p.detalhe.tipos_registrados.forEach(function (t) { presentes[t] = true; });
    var ordenados = ORDEM_CICLO.filter(function (t) { return presentes[t]; });
    p.detalhe.tipos_registrados.forEach(function (t) {
      if (ORDEM_CICLO.indexOf(t) === -1) ordenados.push(t);
    });
    return ordenados;
  }

  /**
   * Horarios para a timeline.
   *
   * A resposta de /api/triagem/pendencias NAO traz horarios: so
   * tipos_registrados e faltando. A timeline mostra o check sem hora, e a tela
   * nao inventa horario.
   */
  function horariosDoDia(p) {
    if (!p || !p.detalhe) return null;
    if (Array.isArray(p.detalhe.marcacoes)) return p.detalhe.marcacoes;
    if (p.detalhe.horarios && typeof p.detalhe.horarios === 'object') {
      return p.detalhe.horarios;
    }
    return null;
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
      // v8: o mes vem da chave compartilhada, nao do calendario.
      mes: lerMesOperacao() || C.mesAtual(),
      carregando: true,
      erro: null,
      pendencias: [],
      decisoes: [],
      ajustes: [],
      filtroColaborador: '',
      filtroTipo: '',
      enviando: false,
      carregandoDia: false,
    };

    var area = C.el('div', { classe: 'triagem-pagina' });

    // =========================================================================
    // CABECALHO DA TELA
    // =========================================================================
    function cabecalhoTela() {
      var esquerda = C.el('div', { classe: 'triagem-cabecalho-texto' }, [
        C.el('span', { classe: 'triagem-sobrelinha', texto: 'Área administrativa' }),
        C.el('h1', { classe: 'triagem-titulo', texto: 'Triagem de pendências' }),
        C.el('p', {
          classe: 'triagem-descricao',
          texto: 'Decidir, reverter, lançar batida faltante, corrigir horário e cadastrar feriado.',
        }),
      ]);

      var verPainel = C.el('a', {
        href: '#/dashboard',
        classe: 'botao botao-secundario',
      }, [
        C.icone('grafico', 18),
        C.el('span', { texto: 'Ver painel' }),
      ]);

      var botaoFeriado = C.el('button', {
        classe: 'botao',
        type: 'button',
      }, [
        C.icone('mais', 18),
        C.el('span', { texto: 'Cadastrar feriado' }),
      ]);
      botaoFeriado.addEventListener('click', abrirFeriado);

      var direita = C.el('div', { classe: 'triagem-cabecalho-acoes' }, [
        verPainel,
        botaoFeriado,
      ]);

      return C.el('div', { classe: 'triagem-cabecalho' }, [esquerda, direita]);
    }

    // =========================================================================
    // BARRA DE FILTROS
    // =========================================================================
    var areaFiltro = C.el('div');

    /**
     * Barra de filtros.
     *
     * v8: as setas entram desabilitadas durante a carga e o mes e gravado na
     * chave compartilhada em toda troca. A barra e reconstruida no inicio e no
     * fim de carregar() (via redesenharTudo), entao o estado do botao sempre
     * corresponde ao estado da tela.
     */
    function barraFiltro() {
      var ocupado = estado.carregando;

      var setaEsquerda = C.el('button', {
        classe: 'triagem-seta',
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
        classe: 'triagem-seta',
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
        id: 'triagem-mes',
        value: estado.mes,
        'aria-label': 'Mês de referência',
      });
      entradaMes.addEventListener('change', function () {
        if (!entradaMes.value) {
          // O seletor nativo aceita ser esvaziado. A tela nao pode ficar sem
          // mes: o valor volta a ser o de estado, que e o mes carregado.
          entradaMes.value = estado.mes;
          return;
        }
        if (entradaMes.value === estado.mes) return;
        estado.mes = entradaMes.value;
        gravarMesOperacao(estado.mes);
        carregar();
      });

      var seletorMes = C.el('label', {
        classe: 'triagem-mes',
        for: 'triagem-mes',
      }, [
        C.icone('calendario', 18),
        C.el('span', { texto: C.mesExtenso(estado.mes) }),
        C.icone('chevron-baixo', 16),
        entradaMes,
      ]);

      // v8: ajustes entram na fonte das opcoes. Sem isso, colaborador que so
      // tem batida lancada no mes nao pode ser selecionado, e o bloco "Ajustes
      // do periodo" fica impossivel de filtrar.
      var vistos = {};
      var opcoes = [C.el('option', { value: '', texto: 'Todos os colaboradores' })];
      estado.pendencias.concat(estado.decisoes, estado.ajustes).forEach(function (item) {
        if (ehPendenciaDeDia(item)) return;
        var chave = String(item.colaboradorId);
        if (vistos[chave]) return;
        vistos[chave] = true;
        opcoes.push(C.el('option', {
          value: chave,
          texto: nomeDoColaborador(item),
        }));
      });

      var selectColaborador = C.el('select', {
        id: 'triagem-colaborador',
        'aria-label': 'Filtrar por colaborador',
      }, opcoes);
      selectColaborador.value = estado.filtroColaborador || '';
      selectColaborador.addEventListener('change', function () {
        estado.filtroColaborador = selectColaborador.value;
        redesenharTudo();
      });

      var caixaColaborador = C.el('div', { classe: 'triagem-colaborador' }, [
        C.icone('usuario', 18),
        selectColaborador,
      ]);

      var esquerda = C.el('div', { classe: 'triagem-filtros-esquerda' }, [
        setaEsquerda,
        seletorMes,
        setaDireita,
        caixaColaborador,
      ]);

      return C.el('div', { classe: 'triagem-filtros' }, [
        esquerda,
        chipsTipo(),
      ]);
    }

    // ---------------------------------------------------------- chips de tipo
    // Contagem por tipo, sempre sobre estado.pendencias INTEIRO (nao filtrado):
    // o chip mostra quanto existe no mes, nao quanto sobrou do filtro anterior.
    function contagemPorTipo() {
      var mapa = {};
      estado.pendencias.forEach(function (p) {
        var t = p.tipo || 'outro';
        mapa[t] = (mapa[t] || 0) + 1;
      });
      return mapa;
    }

    function chipsTipo() {
      var contagem = contagemPorTipo();
      var total = estado.pendencias.length;
      var caixa = C.el('div', {
        classe: 'triagem-chips',
        role: 'group',
        'aria-label': 'Filtrar por tipo de pendência',
      });

      function chip(valor, rotulo, quantidade, cor) {
        var ativo = (estado.filtroTipo || '') === valor;
        var botao = C.el('button', {
          classe: 'triagem-chip' + (ativo ? ' ativo' : ''),
          type: 'button',
          'aria-pressed': ativo ? 'true' : 'false',
        }, [
          C.el('span', {
            classe: 'triagem-chip-ponto' + (cor ? ' ' + cor : ''),
            'aria-hidden': 'true',
          }),
          C.el('span', { texto: rotulo }),
          C.el('span', {
            classe: 'triagem-chip-contagem',
            texto: String(quantidade),
          }),
        ]);
        botao.addEventListener('click', function () {
          estado.filtroTipo = valor;
          redesenharTudo();
        });
        return botao;
      }

      caixa.appendChild(chip('', 'Todas', total, ''));

      var ordemChips = [
        'divergencia_no_dia',
        'colaborador_sem_marcacao',
        'dia_sem_presenca',
        'relogio_divergente',
      ];
      ordemChips.forEach(function (tipo) {
        var qtd = contagem[tipo] || 0;
        if (qtd === 0) return;
        var visual = VISUAL_TIPO[tipo] || { cor: 'cinza' };
        caixa.appendChild(chip(tipo, rotuloTipo(tipo), qtd, visual.cor));
      });

      return caixa;
    }

    // =========================================================================
    // CARDS DE RESUMO
    // =========================================================================
    var areaResumo = C.el('div', { classe: 'triagem-resumo' });

    function cardResumo(opcoes) {
      var caixa = C.el('div', {
        classe: 'triagem-resumo-card' + (opcoes.destaque ? ' tudo-em-dia' : ''),
      });
      var circulo = C.el('div', {
        classe: 'triagem-resumo-icone' + (opcoes.corIcone ? ' ' + opcoes.corIcone : ''),
        'aria-hidden': 'true',
      });
      var ic = C.icone(opcoes.icone, 24);
      if (ic) circulo.appendChild(ic);
      caixa.appendChild(circulo);
      var corpo = C.el('div', { classe: 'triagem-resumo-corpo' }, [
        C.el('span', { classe: 'triagem-resumo-rotulo', texto: opcoes.rotulo }),
        C.el('span', {
          classe: 'triagem-resumo-valor' + (opcoes.valorTexto ? ' texto' : ''),
          texto: String(opcoes.valor),
        }),
        C.el('span', { classe: 'triagem-resumo-legenda', texto: opcoes.legenda }),
      ]);
      caixa.appendChild(corpo);
      return caixa;
    }

    function redesenharResumo() {
      C.limpar(areaResumo);
      if (estado.carregando) {
        areaResumo.appendChild(C.esqueleto(3, 'card'));
        return;
      }
      if (estado.erro) return;

      var total = estado.pendencias.length;
      var deDia = estado.pendencias.filter(ehPendenciaDeDia).length;
      var decidiveis = total - deDia;
      var tudoEmDia = total === 0;

      areaResumo.appendChild(cardResumo({
        icone: 'documento',
        corIcone: tudoEmDia ? 'cinza' : 'verde',
        rotulo: 'Pendências abertas',
        valor: tudoEmDia ? 'Tudo em dia' : total,
        valorTexto: tudoEmDia,
        legenda: 'Total no período selecionado',
        destaque: tudoEmDia,
      }));
      areaResumo.appendChild(cardResumo({
        icone: 'check-circulo',
        corIcone: 'verde',
        rotulo: 'Decidíveis',
        valor: decidiveis,
        legenda: 'Com ações disponíveis',
      }));
      areaResumo.appendChild(cardResumo({
        icone: 'info',
        corIcone: 'cinza',
        rotulo: 'Informativas',
        valor: deDia,
        legenda: 'Apenas para acompanhamento',
      }));
    }

    // =========================================================================
    // FILTRO COMBINADO
    // =========================================================================
    function pendenciasFiltradas() {
      var filtroColab = estado.filtroColaborador;
      var filtroTipo = estado.filtroTipo;
      return estado.pendencias.filter(function (p) {
        if (filtroColab) {
          if (ehPendenciaDeDia(p)) return false;
          if (String(p.colaboradorId) !== filtroColab) return false;
        }
        if (filtroTipo) {
          if ((p.tipo || '') !== filtroTipo) return false;
        }
        return true;
      });
    }

    // =========================================================================
    // CARD DE PENDENCIA
    // =========================================================================
    var areaLista = C.el('div');

    function seloDeTipo(p) {
      var visual = VISUAL_TIPO[p.tipo] || { variante: 'cinza' };
      return C.el('span', {
        classe: 'selo-ponto ' + visual.variante,
        texto: rotuloTipo(p.tipo),
      });
    }

    function linhaPendencia(p) {
      var deDia = ehPendenciaDeDia(p);
      var nome = nomeDoColaborador(p);
      var classeLinha = 'triagem-linha triagem-linha--' + (p.tipo || 'outro');

      var avatar = C.el('div', {
        classe: 'triagem-avatar',
        'aria-hidden': 'true',
        texto: C.iniciais(nome),
      });

      var titulo = C.el('div', { classe: 'triagem-linha-titulo' }, [
        C.el('span', { classe: 'triagem-linha-nome', texto: nome }),
        C.el('span', {
          classe: 'triagem-linha-data',
          texto: C.dataBr(p.data) +
            (C.diaSemana(p.data) ? ' · ' + C.diaSemana(p.data) : ''),
        }),
      ]);

      var corpo = C.el('div', { classe: 'triagem-corpo' }, [titulo]);

      if (AJUDA_TIPO[p.tipo]) {
        corpo.appendChild(C.el('p', {
          classe: 'triagem-linha-ajuda',
          texto: AJUDA_TIPO[p.tipo],
        }));
      }

      var registrados = registradosOrdenados(p);
      var faltando = faltandoOrdenado(p);

      if (deDia) {
        var nota = C.el('p', { classe: 'triagem-linha-nota' });
        var icInfo = C.icone('info', 16);
        if (icInfo) nota.appendChild(icInfo);
        nota.appendChild(C.el('span', {
          texto: 'Pendência do dia. Sem decisão individual nesta tela.',
        }));
        corpo.appendChild(nota);
      } else if (registrados.length === 0 && p.tipo === 'colaborador_sem_marcacao') {
        // Nada registrado: a timeline de quatro circulos vazios nao informa
        // nada que a ajuda acima ja nao diga.
      } else if (registrados.length > 0 || faltando.length > 0) {
        corpo.appendChild(C.timelineCiclo(registrados, faltando, horariosDoDia(p)));
      }

      var selos = C.el('div', { classe: 'triagem-linha-selos' }, [seloDeTipo(p)]);
      if (p.severidade === 'alta') {
        selos.appendChild(C.el('span', {
          classe: 'selo-ponto vermelho',
          texto: 'Severidade alta',
        }));
      }

      var acoes = null;
      if (!deDia) {
        acoes = C.el('div', { classe: 'triagem-acoes' });

        var decidir = C.el('button', {
          classe: 'botao',
          type: 'button',
        }, [
          C.icone('check-circulo', 18),
          C.el('span', { texto: 'Decidir' }),
        ]);
        decidir.addEventListener('click', function () { abrirDecisao(p); });
        acoes.appendChild(decidir);

        var lancar = C.el('button', {
          classe: 'botao botao-secundario',
          type: 'button',
        }, [
          C.icone('alvo', 18),
          C.el('span', { texto: 'Lançar batida' }),
        ]);
        lancar.addEventListener('click', function () { abrirAjuste(p); });
        acoes.appendChild(lancar);

        // v7 — correcao de horario de batida existente.
        var corrigir = C.el('button', {
          classe: 'botao botao-secundario botao-pequeno',
          type: 'button',
        }, [
          C.icone('relogio', 16),
          C.el('span', { texto: 'Corrigir horário' }),
        ]);
        corrigir.addEventListener('click', function () {
          abrirCorrecaoHorario(p, null);
        });
        acoes.appendChild(corrigir);
      }

      var filhos = [avatar, corpo, selos];
      if (acoes) filhos.push(acoes);
      return C.el('div', { classe: classeLinha }, filhos);
    }

    function redesenharLista() {
      C.limpar(areaLista);
      if (estado.carregando) {
        areaLista.appendChild(C.esqueleto(3, 'linha'));
        return;
      }
      if (estado.erro) {
        var tentar = C.el('button', {
          classe: 'botao botao-secundario',
          type: 'button',
          texto: 'Tentar de novo',
        });
        tentar.addEventListener('click', carregar);
        areaLista.appendChild(C.el('div', null, [
          C.aviso('erro', 'Falha ao carregar pendências', estado.erro),
          C.el('div', { classe: 'margem-topo' }, [tentar]),
        ]));
        return;
      }

      var lista = pendenciasFiltradas();
      if (lista.length === 0) {
        areaLista.appendChild(C.estadoVazio(
          estado.pendencias.length === 0
            ? 'Nenhuma pendência neste mês'
            : 'Nenhuma pendência para o filtro selecionado',
          estado.pendencias.length === 0
            ? 'Tudo decidido até aqui. As novas pendências aparecem quando houver dia útil sem batida.'
            : 'Ajuste o filtro de colaborador ou de tipo para ver as demais.',
        ));
        return;
      }

      lista.slice().sort(function (a, b) {
        if (a.data !== b.data) return a.data < b.data ? 1 : -1;
        return String(nomeDoColaborador(a)).localeCompare(String(nomeDoColaborador(b)));
      }).forEach(function (p) {
        areaLista.appendChild(linhaPendencia(p));
      });
    }

    // =========================================================================
    // SECAO: DECIDIDOS
    // =========================================================================
    var areaDecididos = C.el('div');

    function decisoesFiltradas() {
      var filtro = estado.filtroColaborador;
      if (!filtro) return estado.decisoes;
      return estado.decisoes.filter(function (d) {
        return String(d.colaboradorId) === filtro;
      });
    }

    function linhaDecidido(d) {
      var nome = d.colaboradorNome || ('Colaborador ' + d.colaboradorId);

      var avatar = C.el('div', {
        classe: 'triagem-avatar',
        'aria-hidden': 'true',
        texto: C.iniciais(nome),
      });

      var titulo = C.el('div', { classe: 'triagem-linha-titulo' }, [
        C.el('span', { classe: 'triagem-linha-nome', texto: nome }),
        C.el('span', {
          classe: 'triagem-linha-data',
          texto: C.dataBr(d.data) +
            (C.diaSemana(d.data) ? ' · ' + C.diaSemana(d.data) : ''),
        }),
      ]);

      var selos = C.el('div', { classe: 'triagem-linha-selos' }, [
        C.el('span', {
          classe: 'selo-ponto verde',
          texto: rotuloStatus(d.status),
        }),
      ]);
      titulo.appendChild(selos);

      var corpo = C.el('div', { classe: 'triagem-corpo' }, [titulo]);

      if (d.motivo) {
        corpo.appendChild(C.el('p', {
          classe: 'triagem-linha-ajuda',
          texto: d.motivo,
        }));
      }

      var meta = [];
      if (d.decidido_em) meta.push('decidido em ' + C.dataHoraBr(d.decidido_em));
      if (d.decidido_por) meta.push('por colaborador #' + d.decidido_por);
      if (meta.length > 0) {
        corpo.appendChild(C.el('p', {
          classe: 'triagem-linha-detalhe',
          texto: meta.join(' · '),
        }));
      }

      var reverter = C.el('button', {
        classe: 'botao botao-secundario botao-pequeno',
        type: 'button',
        texto: 'Reverter decisão',
      });
      reverter.addEventListener('click', function () { abrirReversao(d); });
      corpo.appendChild(C.el('div', { classe: 'triagem-acoes' }, [reverter]));

      return C.el('div', {
        classe: 'triagem-linha triagem-linha--decidida',
      }, [avatar, corpo]);
    }

    function redesenharDecididos() {
      C.limpar(areaDecididos);
      if (estado.carregando) return;

      var lista = decisoesFiltradas();
      if (lista.length === 0) {
        areaDecididos.appendChild(C.estadoVazio(
          estado.filtroColaborador
            ? 'Nenhuma decisão registrada para este colaborador no período'
            : 'Nenhuma decisão registrada no período',
          'As aprovações, ajustes e lançamentos aparecerão aqui.',
        ));
        return;
      }

      lista.forEach(function (d) {
        areaDecididos.appendChild(linhaDecidido(d));
      });
    }

    // =========================================================================
    // SECAO: AJUSTES
    // =========================================================================
    var areaAjustes = C.el('div');

    function ajustesFiltrados() {
      var filtro = estado.filtroColaborador;
      if (!filtro) return estado.ajustes;
      return estado.ajustes.filter(function (a) {
        return String(a.colaboradorId) === filtro;
      });
    }

    function linhaAjuste(a) {
      var cancelada = Boolean(a.canceladaEm);
      var nome = a.colaboradorNome || ('Colaborador ' + a.colaboradorId);

      var avatar = C.el('div', {
        classe: 'triagem-avatar',
        'aria-hidden': 'true',
        texto: C.iniciais(nome),
      });

      var dataBase = a.timestamp ? a.timestamp.slice(0, 10) : a.criadoEm;
      var hora = a.timestamp ? String(a.timestamp).slice(11, 16) : '';

      var titulo = C.el('div', { classe: 'triagem-linha-titulo' }, [
        C.el('span', { classe: 'triagem-linha-nome', texto: nome }),
        C.el('span', {
          classe: 'triagem-linha-data',
          texto: C.dataBr(dataBase) + (hora ? ' ' + hora : ''),
        }),
      ]);

      var selos = C.el('div', { classe: 'triagem-linha-selos' }, [
        C.el('span', {
          classe: 'selo-ponto ' + (cancelada ? 'cinza' : 'azul'),
          texto: rotuloMarcacao(a.tipo),
        }),
      ]);
      if (cancelada) {
        selos.appendChild(C.el('span', {
          classe: 'selo-ponto vermelho',
          texto: 'Cancelada',
        }));
      }
      titulo.appendChild(selos);

      var corpo = C.el('div', { classe: 'triagem-corpo' }, [titulo]);

      corpo.appendChild(C.el('p', {
        classe: 'triagem-linha-ajuda',
        texto: 'Motivo: ' + (a.motivo || '--'),
      }));

      var meta = [];
      if (a.autorNome) meta.push('lançado por ' + a.autorNome);
      if (a.criadoEm) meta.push('em ' + C.dataHoraBr(a.criadoEm));
      if (cancelada) {
        if (a.canceladaPorNome) meta.push('cancelado por ' + a.canceladaPorNome);
        meta.push('em ' + C.dataHoraBr(a.canceladaEm));
        if (a.motivoCancelamento) meta.push('motivo: ' + a.motivoCancelamento);
      }
      if (meta.length > 0) {
        corpo.appendChild(C.el('p', {
          classe: 'triagem-linha-detalhe',
          texto: meta.join(' · '),
        }));
      }

      if (!cancelada) {
        var acoesAjuste = C.el('div', { classe: 'triagem-acoes' });

        // v7 — corrigir horario da propria batida de ajuste.
        var corrigirAjuste = C.el('button', {
          classe: 'botao botao-secundario botao-pequeno',
          type: 'button',
          texto: 'Corrigir horário',
        });
        corrigirAjuste.addEventListener('click', function () {
          abrirCorrecaoHorario({
            colaboradorId: a.colaboradorId,
            colaboradorNome: a.colaboradorNome,
            data: String(a.timestamp || a.criadoEm || '').slice(0, 10),
          }, a.marcacaoId);
        });
        acoesAjuste.appendChild(corrigirAjuste);

        var cancelar = C.el('button', {
          classe: 'botao botao-secundario botao-pequeno botao-perigo-texto',
          type: 'button',
          texto: 'Cancelar batida',
        });
        cancelar.addEventListener('click', function () {
          abrirCancelamentoAjuste(a);
        });
        acoesAjuste.appendChild(cancelar);

        corpo.appendChild(acoesAjuste);
      }

      return C.el('div', {
        classe: 'triagem-linha triagem-linha--ajuste' +
          (cancelada ? ' triagem-linha--cancelada' : ''),
      }, [avatar, corpo]);
    }

    function redesenharAjustes() {
      C.limpar(areaAjustes);
      if (estado.carregando) return;

      var lista = ajustesFiltrados();
      if (lista.length === 0) {
        areaAjustes.appendChild(C.estadoVazio(
          estado.filtroColaborador
            ? 'Nenhuma batida lançada para este colaborador no período'
            : 'Nenhuma batida lançada no período',
          'Batidas criadas pela triagem aparecem aqui, com autor e motivo.',
        ));
        return;
      }

      lista.forEach(function (a) {
        areaAjustes.appendChild(linhaAjuste(a));
      });
    }

    // =========================================================================
    // MODAL DE CORRECAO DE HORARIO — v7 (Etapa 16)
    // =========================================================================
    /**
     * Abre o modal de correcao de horario.
     *
     * p: a pendencia (colaboradorId + data), ou um objeto equivalente quando
     *    vem do bloco de ajustes.
     * marcacaoPreSelecionada: id da marcacao a destacar, ou null.
     *
     * FLUXO: busca GET /api/calculo/dia, que devolve as marcacoes do dia com
     * horario_servidor e horario_vigente. Monta um campo de hora por batida.
     * Ao salvar, envia uma chamada por batida alterada, em sequencia, e
     * relata o que passou e o que nao passou.
     *
     * POR QUE SEQUENCIAL E NAO PARALELO: cada correcao grava um elo na cadeia
     * e revalida a ordem do ciclo. Em paralelo, a segunda chamada validaria a
     * ordem contra o estado anterior a primeira — e uma correcao valida seria
     * recusada por ORDEM_INVALIDA.
     */
    async function abrirCorrecaoHorario(p, marcacaoPreSelecionada) {
      if (!p || !p.colaboradorId || !p.data) {
        C.toast('Não foi possível identificar o colaborador e o dia.', 'erro');
        return;
      }

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;

      titulo.textContent = 'Corrigir horário de ' +
        nomeDoColaborador(p) + ' em ' + C.dataBr(p.data);

      var corpoModal = C.el('div');
      corpoModal.appendChild(C.carregando('Carregando as batidas do dia.'));
      C.limpar(corpoEl);
      corpoEl.appendChild(corpoModal);

      // Acoes fechadas enquanto carrega: nao ha o que salvar sem os dados.
      C.limpar(acoesEl);
      var fechar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Fechar',
      });
      fechar.addEventListener('click', function () { C.fecharModal(false); });
      acoesEl.appendChild(fechar);

      fundo.hidden = false;

      // --- busca as marcacoes do dia --------------------------------------
      var dia = null;
      try {
        dia = await Api.calculoDia(p.colaboradorId, p.data, token);
      } catch (e) {
        C.limpar(corpoModal);
        corpoModal.appendChild(C.aviso(
          'erro',
          'Não foi possível carregar o dia',
          e.mensagem || 'Falha ao consultar as batidas.'
        ));
        return;
      }

      var marcacoes = (dia && Array.isArray(dia.marcacoes)) ? dia.marcacoes : [];
      if (marcacoes.length === 0) {
        C.limpar(corpoModal);
        corpoModal.appendChild(C.aviso(
          'alerta',
          'Nenhuma batida registrada neste dia',
          'Não há horário a corrigir. Se a batida não existe, use "Lançar batida".'
        ));
        return;
      }

      // --- monta o formulario ---------------------------------------------
      C.limpar(corpoModal);

      var erroGeral = C.el('div');
      corpoModal.appendChild(erroGeral);

      corpoModal.appendChild(C.el('p', {
        classe: 'texto-pequeno margem-baixo',
        texto: 'O horário original é preservado na cadeia de integridade do sistema. ' +
          'Cada correção fica registrada com autor, motivo e data.',
      }));

      // Um campo por batida, na ordem do ciclo.
      var campos = [];
      var gradeBatidas = C.el('div', { classe: 'formulario-grade' });
      var ordenadas = marcacoes.slice().sort(function (a, b) {
        var ia = ORDEM_CICLO.indexOf(a.tipo);
        var ib = ORDEM_CICLO.indexOf(b.tipo);
        if (ia === -1) ia = 99;
        if (ib === -1) ib = 99;
        return ia - ib;
      });

      ordenadas.forEach(function (m) {
        var idCampo = 'cor-hora-' + m.id;
        var rotulo = C.el('label', {
          classe: 'campo-rotulo',
          for: idCampo,
        });
        rotulo.appendChild(C.el('span', { texto: rotuloMarcacao(m.tipo) }));
        if (m.ajustado) {
          rotulo.appendChild(C.el('span', {
            classe: 'selo-ponto ambar',
            texto: 'Já ajustado',
          }));
        }

        var campo = C.el('input', {
          type: 'time',
          id: idCampo,
          value: m.horario_vigente,
          'aria-label': 'Horário de ' + rotuloMarcacao(m.tipo),
        });

        var dica = C.el('span', {
          classe: 'campo-dica',
          texto: 'Registrado às ' + m.horario_servidor +
            (m.horario_servidor !== m.horario_vigente
              ? ' · vigente ' + m.horario_vigente
              : ''),
        });

        var caixaCampo = C.el('div', { classe: 'campo' }, [rotulo, campo, dica]);
        gradeBatidas.appendChild(caixaCampo);

        campos.push({
          marcacao: m,
          campo: campo,
          dica: dica,
          original: m.horario_vigente,
        });
      });

      corpoModal.appendChild(gradeBatidas);

      var campoMotivo = C.el('textarea', {
        id: 'cor-motivo',
        rows: 3,
        placeholder: 'Obrigatório. Ex.: Colaborador esqueceu de bater e registrou uma hora depois.',
        'aria-label': 'Motivo da correção',
      });

      corpoModal.appendChild(C.el('div', { classe: 'campo' }, [
        C.el('label', {
          classe: 'campo-rotulo campo-obrigatorio',
          for: 'cor-motivo',
          texto: 'Motivo da correção',
        }),
        campoMotivo,
        C.el('span', {
          classe: 'campo-dica',
          texto: 'Fica registrado na auditoria com o seu nome e aparece no espelho de ponto.',
        }),
      ]));

      // Destaca a marcacao pre-selecionada, quando veio do bloco de ajustes.
      if (marcacaoPreSelecionada) {
        var alvo = campos.filter(function (c) {
          return c.marcacao.id === marcacaoPreSelecionada;
        })[0];
        if (alvo) alvo.campo.focus();
      } else {
        campos[0].campo.focus();
      }

      // --- acoes ------------------------------------------------------------
      C.limpar(acoesEl);
      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      cancelar.addEventListener('click', function () { C.fecharModal(false); });

      var salvar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Salvar correções',
      });

      salvar.addEventListener('click', async function () {
        if (estado.enviando) return;
        C.limpar(erroGeral);

        var motivo = campoMotivo.value.trim();

        // Quais batidas realmente mudaram?
        var alteradas = campos.filter(function (c) {
          return c.campo.value && c.campo.value !== c.original;
        });

        if (alteradas.length === 0) {
          erroGeral.appendChild(C.aviso(
            'alerta',
            'Nenhum horário alterado',
            'Ajuste pelo menos um horário para salvar. Se o dia está certo, feche esta janela.'
          ));
          return;
        }

        if (motivo.length === 0) {
          campoMotivo.setAttribute('aria-invalid', 'true');
          erroGeral.appendChild(C.aviso(
            'erro',
            'Motivo obrigatório',
            'A correção exige motivo: ele fica na auditoria com o seu nome e aparece no espelho.'
          ));
          campoMotivo.focus();
          return;
        }
        campoMotivo.removeAttribute('aria-invalid');

        estado.enviando = true;
        salvar.disabled = true;
        salvar.textContent = 'Salvando...';

        var ok = 0;
        var problemas = [];

        // SEQUENCIAL, de proposito. Ver o comentario do cabecalho da funcao.
        for (var i = 0; i < alteradas.length; i++) {
          var item = alteradas[i];
          try {
            await Api.corrigirHorario(
              item.marcacao.id,
              item.campo.value,
              motivo,
              idAdmin,
              token
            );
            ok++;
          } catch (e) {
            problemas.push({
              tipo: item.marcacao.tipo,
              horario: item.campo.value,
              codigo: e.codigo || null,
              mensagem: e.mensagem || 'Falha ao corrigir.',
            });
          }
        }

        estado.enviando = false;
        salvar.disabled = false;
        salvar.textContent = 'Salvar correções';

        if (problemas.length === 0) {
          C.fecharModal(true);
          C.toast(
            ok === 1 ? 'Horário corrigido.' : ok + ' horários corrigidos.',
            'sucesso'
          );
          await carregar();
          return;
        }

        // Alguma falhou: mantem o modal aberto e relata cada uma.
        C.limpar(erroGeral);
        if (ok > 0) {
          erroGeral.appendChild(C.aviso(
            'alerta',
            ok + ' corrigido(s), ' + problemas.length + ' recusado(s)',
            'As correções aceitas já foram gravadas. Ajuste as demais abaixo e salve de novo.'
          ));
        }
        problemas.forEach(function (pb) {
          var mensagem = pb.mensagem;
          if (pb.codigo === 'ORDEM_INVALIDA') {
            mensagem = 'O horário ' + pb.horario + ' deixaria a ' +
              rotuloMarcacao(pb.tipo).toLowerCase() + ' fora da ordem do ciclo. ' +
              'A sequência do dia precisa ser crescente: entrada, saída almoço, ' +
              'retorno almoço, saída.';
          } else if (pb.codigo === 'DIA_JA_DECIDIDO') {
            mensagem = 'O dia já tem decisão registrada e ela prevalece. ' +
              'Reverta a decisão antes de corrigir o horário.';
          } else if (pb.codigo === 'PERIODO_FECHADO') {
            mensagem = 'O mês está fechado. Reabra o período antes de corrigir horários.';
          } else if (pb.codigo === 'MARCACAO_CANCELADA') {
            mensagem = 'A batida foi cancelada e não pode ser corrigida. ' +
              'Lance a batida novamente se ela deve existir.';
          } else if (pb.codigo === 'HORA_INVALIDA') {
            mensagem = 'O horário informado é inválido.';
          }
          erroGeral.appendChild(C.aviso(
            'erro',
            rotuloMarcacao(pb.tipo) + ': ' + (pb.codigo || 'falha'),
            mensagem
          ));
        });

        // Recarrega para refletir o que foi gravado, sem fechar o modal.
        await carregar();
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(salvar);
    }

    // =========================================================================
    // MODAL DE DECISAO
    // =========================================================================
    function abrirDecisao(p) {
      if (ehPendenciaDeDia(p)) {
        C.toast('Pendência de dia não é decidida individualmente.', 'erro');
        return;
      }

      var selectStatus = C.el('select', { id: 'dec-status' },
        STATUS_DECISAO.map(function (s) {
          return C.el('option', { value: s.valor, texto: s.rotulo });
        })
      );

      var campoMotivo = C.el('textarea', {
        id: 'dec-motivo',
        rows: 3,
        placeholder: 'Obrigatório para falta justificada e ajustado.',
        'aria-label': 'Motivo da decisão',
      });

      var dicaStatus = C.el('span', { classe: 'campo-dica' });
      var erroGeral = C.el('div');
      var rotuloMotivo = C.el('label', {
        classe: 'campo-rotulo',
        for: 'dec-motivo',
        texto: 'Motivo',
      });

      function atualizarRegraMotivo() {
        var cfg = statusPorValor(selectStatus.value);
        var exige = Boolean(cfg && cfg.exigemMotivo);
        dicaStatus.textContent = cfg
          ? cfg.descricao + (exige ? ' Motivo obrigatório.' : ' Motivo opcional.')
          : '';
        campoMotivo.required = exige;
        campoMotivo.setAttribute('aria-required', exige ? 'true' : 'false');
        rotuloMotivo.classList.toggle('campo-obrigatorio', exige);
      }

      var corpoForm = C.el('div', null, [
        erroGeral,
        C.el('div', { classe: 'campo' }, [
          C.el('label', { classe: 'campo-rotulo', for: 'dec-status', texto: 'Status' }),
          selectStatus,
          dicaStatus,
        ]),
        C.el('div', { classe: 'campo' }, [
          rotuloMotivo,
          campoMotivo,
        ]),
      ]);

      selectStatus.addEventListener('change', atualizarRegraMotivo);
      atualizarRegraMotivo();

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;

      titulo.textContent = 'Decidir ' + nomeDoColaborador(p) + ' em ' + C.dataBr(p.data);
      C.limpar(corpoEl);
      corpoEl.appendChild(corpoForm);

      C.limpar(acoesEl);
      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      var confirmar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Registrar decisão',
      });

      cancelar.addEventListener('click', function () {
        C.fecharModal(false);
      });

      confirmar.addEventListener('click', async function () {
        if (estado.enviando) return;

        var cfg = statusPorValor(selectStatus.value);
        var motivo = campoMotivo.value.trim();
        C.limpar(erroGeral);

        if (cfg && cfg.exigemMotivo && motivo.length === 0) {
          campoMotivo.setAttribute('aria-invalid', 'true');
          erroGeral.appendChild(C.aviso(
            'erro',
            'Motivo obrigatório',
            'O status "' + cfg.rotulo + '" exige que o motivo seja informado.'
          ));
          campoMotivo.focus();
          return;
        }
        campoMotivo.removeAttribute('aria-invalid');

        estado.enviando = true;
        confirmar.disabled = true;
        confirmar.textContent = 'Salvando...';

        try {
          await Api.decidir(
            p.colaboradorId,
            p.data,
            selectStatus.value,
            motivo || null,
            idAdmin,
            token
          );
          C.fecharModal(true);
          C.toast('Decisão registrada.', 'sucesso');
          await carregar();
        } catch (e) {
          C.limpar(erroGeral);
          erroGeral.appendChild(C.aviso(
            'erro',
            'Não foi possível decidir',
            e.mensagem || 'Falha ao registrar a decisão.'
          ));
        } finally {
          estado.enviando = false;
          confirmar.disabled = false;
          confirmar.textContent = 'Registrar decisão';
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(confirmar);
      fundo.hidden = false;
      selectStatus.focus();
    }

    // =========================================================================
    // MODAL DE AJUSTE
    // =========================================================================
    function abrirAjuste(p) {
      if (ehPendenciaDeDia(p)) {
        C.toast('Pendência de dia não recebe batida individual.', 'erro');
        return;
      }

      var faltando = faltandoOrdenado(p);
      if (faltando.length === 0) {
        // Acontece em dois casos:
        //
        // 1. DIA COM HORARIO INVALIDO (divida 38). O motor devolve
        //    ciclo_quebrado porque alguma batida esta fora de ordem, nao porque
        //    falte uma. 'faltando' vem vazio. O caminho de correcao e
        //    "Corrigir horario" — que existe desde a v7.
        //
        // 2. DIA SEM NENHUMA PENDENCIA DE CICLO. Nao deveria estar na lista.
        C.toast(
          'O dia tem todas as batidas, mas alguma está com horário fora de ordem. ' +
          'Use "Corrigir horário" para acertar a hora da batida errada.',
          'erro'
        );
        return;
      }

      var selectTipo = C.el('select', { id: 'aj-tipo' },
        ORDEM_CICLO.map(function (t) {
          return C.el('option', { value: t, texto: rotuloMarcacao(t) });
        })
      );
      selectTipo.value = faltando[0];

      var campoHora = C.el('input', {
        type: 'time',
        id: 'aj-hora',
        value: '08:00',
        'aria-label': 'Hora da batida',
      });

      var campoMotivo = C.el('textarea', {
        id: 'aj-motivo',
        rows: 3,
        placeholder: 'Obrigatório. Ex.: Esqueceu de bater a saída, confirmado com o colaborador.',
        'aria-label': 'Motivo do ajuste',
      });

      var erroGeral = C.el('div');

      var corpoForm = C.el('div', null, [
        erroGeral,
        C.el('p', {
          classe: 'texto-pequeno margem-baixo',
          texto: 'Faltando agora: ' + faltando.map(rotuloMarcacao).join(', ') +
            '. A batida entra no cálculo imediatamente.',
        }),
        C.el('div', { classe: 'formulario-grade' }, [
          C.el('div', { classe: 'campo' }, [
            C.el('label', {
              classe: 'campo-rotulo campo-obrigatorio',
              for: 'aj-tipo',
              texto: 'Tipo de batida',
            }),
            selectTipo,
          ]),
          C.el('div', { classe: 'campo' }, [
            C.el('label', {
              classe: 'campo-rotulo campo-obrigatorio',
              for: 'aj-hora',
              texto: 'Hora',
            }),
            campoHora,
          ]),
        ]),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: 'aj-motivo',
            texto: 'Motivo',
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

      titulo.textContent = 'Lançar batida de ' + nomeDoColaborador(p) +
        ' em ' + C.dataBr(p.data);
      C.limpar(corpoEl);
      corpoEl.appendChild(corpoForm);

      C.limpar(acoesEl);
      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      var salvar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Lançar batida',
      });

      cancelar.addEventListener('click', function () {
        C.fecharModal(false);
      });

      salvar.addEventListener('click', async function () {
        if (estado.enviando) return;

        var motivo = campoMotivo.value.trim();
        C.limpar(erroGeral);

        if (!campoHora.value) {
          campoHora.setAttribute('aria-invalid', 'true');
          erroGeral.appendChild(C.aviso('erro', 'Hora obrigatória', 'Informe a hora da batida.'));
          campoHora.focus();
          return;
        }
        campoHora.removeAttribute('aria-invalid');

        if (motivo.length === 0) {
          campoMotivo.setAttribute('aria-invalid', 'true');
          erroGeral.appendChild(C.aviso(
            'erro',
            'Motivo obrigatório',
            'O ajuste exige motivo: ele fica na auditoria com o seu nome.'
          ));
          campoMotivo.focus();
          return;
        }
        campoMotivo.removeAttribute('aria-invalid');

        estado.enviando = true;
        salvar.disabled = true;
        salvar.textContent = 'Lançando...';

        try {
          var r = await Api.criarAjuste({
            colaboradorId: p.colaboradorId,
            data: p.data,
            tipo: selectTipo.value,
            hora: campoHora.value,
            motivo: motivo,
            autorId: idAdmin,
          }, token);

          C.fecharModal(true);

          if (r.pendencia_resolvida) {
            C.toast('Batida lançada. O dia foi fechado.', 'sucesso');
          } else {
            var ainda = (r.calculo_atualizado && r.calculo_atualizado.detalhe &&
              r.calculo_atualizado.detalhe.faltando) || [];
            C.toast(
              'Batida lançada. Ainda falta: ' + ainda.map(rotuloMarcacao).join(', ') + '.',
              'sucesso'
            );
          }

          await carregar();
        } catch (e) {
          C.limpar(erroGeral);
          if (e.codigo === 'DIA_JA_DECIDIDO') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Dia já decidido',
              'O dia tem decisão registrada (' + e.status_atual + ') e ela prevalece. ' +
              'Reverta a decisão na lista acima antes de lançar a batida.'
            ));
          } else if (e.codigo === 'MARCACAO_JA_EXISTE') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Batida já existe',
              'Já há uma batida deste tipo em ' + e.marcacao_existente + '. ' +
              'Para acertar a hora, use "Corrigir horário".'
            ));
          } else {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Não foi possível lançar',
              e.mensagem || 'Falha ao lançar a batida.'
            ));
          }
        } finally {
          estado.enviando = false;
          salvar.disabled = false;
          salvar.textContent = 'Lançar batida';
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(salvar);
      fundo.hidden = false;
      selectTipo.focus();
    }

    // =========================================================================
    // MODAL DE CANCELAMENTO DE AJUSTE
    // =========================================================================
    function abrirCancelamentoAjuste(a) {
      var campoMotivo = C.el('textarea', {
        id: 'can-motivo',
        rows: 3,
        placeholder: 'Obrigatório. Ex.: Horário errado, o correto era 11:30.',
        'aria-label': 'Motivo do cancelamento',
      });

      var erroGeral = C.el('div');

      var corpoForm = C.el('div', null, [
        erroGeral,
        C.el('p', {
          classe: 'texto-pequeno margem-baixo',
          texto: 'A batida de ' + rotuloMarcacao(a.tipo) + ' em ' +
            C.dataBr(a.timestamp ? a.timestamp.slice(0, 10) : a.criadoEm) +
            ' será cancelada. Ela NÃO é apagada: fica registrada com o motivo do ' +
            'cancelamento e volta a contar como pendência no cálculo.',
        }),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: 'can-motivo',
            texto: 'Motivo do cancelamento',
          }),
          campoMotivo,
        ]),
      ]);

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;

      titulo.textContent = 'Cancelar batida de ' +
        (a.colaboradorNome || ('Colaborador ' + a.colaboradorId));
      C.limpar(corpoEl);
      corpoEl.appendChild(corpoForm);

      C.limpar(acoesEl);
      var voltar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Manter batida',
      });
      var confirmar = C.el('button', {
        classe: 'botao botao-perigo',
        type: 'button',
        texto: 'Cancelar batida',
      });

      voltar.addEventListener('click', function () {
        C.fecharModal(false);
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
            'O cancelamento exige motivo: ele fica na auditoria com o seu nome.'
          ));
          campoMotivo.focus();
          return;
        }
        campoMotivo.removeAttribute('aria-invalid');

        estado.enviando = true;
        confirmar.disabled = true;
        confirmar.textContent = 'Cancelando...';

        try {
          await Api.cancelarAjuste(a.marcacaoId, motivo, idAdmin, token);
          C.fecharModal(true);
          C.toast('Batida cancelada. O dia voltou a pendência se faltar batida.', 'sucesso');
          await carregar();
        } catch (e) {
          C.limpar(erroGeral);
          if (e.codigo === 'JA_CANCELADA') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Já cancelada',
              'Esta batida foi cancelada em ' + e.cancelada_em + '.'
            ));
          } else if (e.codigo === 'NAO_E_AJUSTE') {
            erroGeral.appendChild(C.aviso(
              'alerta',
              'Batida do colaborador',
              'Esta batida não foi criada pela triagem e não pode ser cancelada por aqui. ' +
              'Para acertar a hora, use "Corrigir horário".'
            ));
          } else {
            erroGeral.appendChild(C.aviso(
              'erro',
              'Não foi possível cancelar',
              e.mensagem || 'Falha ao cancelar a batida.'
            ));
          }
        } finally {
          estado.enviando = false;
          confirmar.disabled = false;
          confirmar.textContent = 'Cancelar batida';
        }
      });

      acoesEl.appendChild(voltar);
      acoesEl.appendChild(confirmar);
      fundo.hidden = false;
      campoMotivo.focus();
    }

    // =========================================================================
    // MODAL DE REVERSAO
    // =========================================================================
    async function abrirReversao(d) {
      var nome = d.colaboradorNome || ('Colaborador ' + d.colaboradorId);
      var confirmado = await C.confirmarModal({
        titulo: 'Reverter decisão',
        mensagem: 'A decisão de ' + nome + ' em ' + C.dataBr(d.data) +
          ' será removida e a pendência volta ao backlog.',
        confirmar: 'Reverter',
        cancelar: 'Manter',
        perigo: true,
      });
      if (!confirmado) return;

      try {
        await Api.reverterDecisao(d.colaboradorId, d.data, token);
        C.toast('Decisão revertida.', 'sucesso');
        await carregar();
      } catch (e) {
        C.toast(e.mensagem || 'Falha ao reverter.', 'erro');
      }
    }

    // =========================================================================
    // MODAL DE FERIADO
    // =========================================================================
    function abrirFeriado() {
      var campoData = C.el('input', {
        type: 'date',
        id: 'feriado-data',
        'aria-label': 'Data do feriado',
      });
      var campoDescricao = C.el('input', {
        type: 'text',
        id: 'feriado-descricao',
        placeholder: 'Ex.: Natal, Corpus Christi, aniversário da cidade',
        'aria-label': 'Descrição do feriado',
      });

      var erroGeral = C.el('div');

      var corpoForm = C.el('div', null, [
        erroGeral,
        C.el('p', {
          classe: 'texto-pequeno margem-baixo',
          texto: 'Dia com feriado cadastrado não gera pendência na triagem.',
        }),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: 'feriado-data',
            texto: 'Data',
          }),
          campoData,
        ]),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo',
            for: 'feriado-descricao',
            texto: 'Descrição',
          }),
          campoDescricao,
        ]),
      ]);

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;

      titulo.textContent = 'Cadastrar feriado';
      C.limpar(corpoEl);
      corpoEl.appendChild(corpoForm);

      C.limpar(acoesEl);
      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      var salvar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Cadastrar',
      });

      cancelar.addEventListener('click', function () {
        C.fecharModal(false);
      });

      salvar.addEventListener('click', async function () {
        if (estado.enviando) return;
        C.limpar(erroGeral);

        if (!campoData.value) {
          campoData.setAttribute('aria-invalid', 'true');
          erroGeral.appendChild(C.aviso(
            'erro',
            'Data obrigatória',
            'Informe a data do feriado em YYYY-MM-DD.'
          ));
          return;
        }
        campoData.removeAttribute('aria-invalid');

        estado.enviando = true;
        salvar.disabled = true;
        salvar.textContent = 'Cadastrando...';

        try {
          await Api.criarFeriado(
            campoData.value,
            campoDescricao.value.trim() || null,
            idAdmin,
            token
          );
          C.fecharModal(true);
          C.toast('Feriado cadastrado.', 'sucesso');
          await carregar();
        } catch (e) {
          C.limpar(erroGeral);
          erroGeral.appendChild(C.aviso(
            'erro',
            'Não foi possível cadastrar',
            e.mensagem || 'Falha ao cadastrar o feriado.'
          ));
        } finally {
          estado.enviando = false;
          salvar.disabled = false;
          salvar.textContent = 'Cadastrar';
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(salvar);
      fundo.hidden = false;
      campoData.focus();
    }

    // =========================================================================
    // CARREGAR
    // =========================================================================
    async function carregar() {
      estado.carregando = true;
      estado.erro = null;
      redesenharTudo();

      try {
        var resultados = await Promise.all([
          Api.pendencias({ mes: estado.mes, incluirHoje: true }, token),
          Api.decididos({ mes: estado.mes }, token),
          Api.listarAjustes({ mes: estado.mes, incluirCancelados: true }, token),
        ]);
        var dadosPendencias = resultados[0] || {};
        var dadosDecididos = resultados[1] || {};
        var dadosAjustes = resultados[2] || {};
        estado.pendencias = dadosPendencias.pendencias || [];
        estado.decisoes = dadosDecididos.decisoes || [];
        estado.ajustes = dadosAjustes.ajustes || [];
      } catch (e) {
        // v8: SEM_PERMISSAO junto de NAO_AUTENTICADO. As duas significam que a
        // sessao nao serve mais para esta tela.
        if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SEM_PERMISSAO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao carregar pendências.';
      } finally {
        estado.carregando = false;
      }

      redesenharTudo();
    }

    // =========================================================================
    // REDESENHO E MONTAGEM
    // =========================================================================
    function redesenharTudo() {
      if (estado.filtroTipo) {
        var aindaExiste = estado.pendencias.some(function (p) {
          return (p.tipo || '') === estado.filtroTipo;
        });
        if (!aindaExiste) estado.filtroTipo = '';
      }

      if (estado.filtroColaborador) {
        // v8: ajustes entram na validacao. Sem isso, filtrar por um colaborador
        // que so tem batida lancada derrubava o filtro no redesenho seguinte e
        // a lista voltava para "todos" sem o usuario entender por que.
        var colabAindaExiste = estado.pendencias
          .concat(estado.decisoes, estado.ajustes)
          .some(function (item) {
            return !ehPendenciaDeDia(item) &&
              String(item.colaboradorId) === estado.filtroColaborador;
          });
        if (!colabAindaExiste) estado.filtroColaborador = '';
      }

      redesenharResumo();
      C.limpar(areaFiltro);
      areaFiltro.appendChild(barraFiltro());
      redesenharLista();
      redesenharDecididos();
      redesenharAjustes();
      atualizarNav();
    }

    var areaNav = C.el('div');

    function atualizarNav() {
      C.limpar(areaNav);
      areaNav.appendChild(C.navAdmin('triagem', {
        triagem: estado.pendencias.length,
        colaboradores: contarColaboradoresConhecidos(),
      }));
    }

    function contarColaboradoresConhecidos() {
      var vistos = {};
      var n = 0;
      estado.pendencias.concat(estado.decisoes).forEach(function (item) {
        if (ehPendenciaDeDia(item)) return;
        var chave = String(item.colaboradorId);
        if (vistos[chave]) return;
        vistos[chave] = true;
        n++;
      });
      return n;
    }

    function tituloSecao(titulo, descricao) {
      return C.el('div', { classe: 'triagem-secao-cabecalho' }, [
        C.el('div', { classe: 'triagem-secao-texto' }, [
          C.el('h2', { classe: 'triagem-secao-titulo', texto: titulo }),
          C.el('p', { classe: 'triagem-secao-descricao', texto: descricao }),
        ]),
        C.el('span', {
          classe: 'triagem-secao-periodo',
          texto: C.mesExtensoLongo(estado.mes),
        }),
      ]);
    }

    area.appendChild(cabecalhoTela());
    area.appendChild(areaNav);
    area.appendChild(areaFiltro);
    area.appendChild(areaResumo);
    area.appendChild(areaLista);
    area.appendChild(C.el('div', { classe: 'triagem-secao' }, [
      tituloSecao(
        'Decididos no período',
        'Decisões já registradas neste mês. Cada uma pode ser revertida.'
      ),
      areaDecididos,
    ]));
    area.appendChild(C.el('div', { classe: 'triagem-secao' }, [
      tituloSecao(
        'Ajustes do período',
        'Batidas criadas pela triagem. Cancelar não apaga: registra o motivo e devolve o dia à pendência.'
      ),
      areaAjustes,
    ]));
    container.appendChild(area);

    // v8: grava o mes na chave compartilhada tambem na montagem. Se esta tela
    // abrir primeiro numa sessao nova, o mes corrente vira a referencia das
    // tres telas do ciclo mensal.
    gravarMesOperacao(estado.mes);

    redesenharTudo();
    carregar();

    return {
      destruir: function () {
        // Nenhum timer nesta tela.
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.triagem = montar;
})(window);