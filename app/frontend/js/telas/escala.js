// ============================================================================
// Tela de escala — Etapa 9, ajustada na T4
//
// Consulta e cria vigencia semanal e excecao pontual por data.
//
// ---------------------------------------------------------------------------
// v4 (01/12/2026, T4) — NOMENCLATURA E ACENTUACAO
//
// 1. OS QUATRO ROTULOS DE HORARIO PASSAM A SER UM PADRAO UNICO.
//    Antes desta versao o sistema tinha tres grafias conviventes para a mesma
//    batida:
//      bloco de vigencia:   'Entrada', 'Saida almoco', 'Retorno', 'Saida'
//      formulario:          'Saida almoco', 'Retorno almoco', 'Saida'
//      tela de marcacao:    'Saida para almoco', 'Retorno do almoco'  (servidor)
//    Padrao adotado, decidido pelo usuario em 01/12/2026:
//      'Entrada', 'Saida almoco' com acento -> 'Saída almoço', 'Retorno almoço', 'Saída'
//    O criterio foi casar com o nome dos campos do banco (saida_almoco,
//    retorno_almoco) e com o texto ja usado nos documentos.
//
//    ATENCAO: a tela de marcacao NAO usa este arquivo. Ela recebe o rotulo
//    pronto do servidor (estado.dia.ciclo[].rotulo e proximoRotulo). Corrigir
//    aqui NAO corrige a marcacao nem o PDF do espelho. O backend precisa da
//    mesma troca, no ponto onde o ciclo e montado.
//
// 2. ACENTUACAO NORMALIZADA EM TODA A TELA.
//    A tela estava toda sem acento ('Area administrativa', 'Vigencia',
//    'Resolucao por data', 'Excecao pontual'), enquanto colaboradores.js ja
//    usava acento. Duas telas vizinhas, dois padroes. Agora as duas seguem o
//    mesmo. Inclui os nomes dos dias: 'Terca' -> 'Terça', 'Sabado' -> 'Sábado'.
//
// 3. NADA DE REGRA MUDOU.
//    ORDEM_DIAS, diaDaSemanaDaData com UTC, o CHECK cruzado do schema, a
//    deteccao de sobreposicao pelo backend, o bloco de resolucao por data e o
//    estado.enviando seguem identicos a v3.
//
// ---------------------------------------------------------------------------
// CORRECAO v2 (11/11/2026, Etapa 10) — SETE DIAS E ROTULO DE EXCECAO
//
// DEFEITO 1 — O SELECT SO OFERECIA SEGUNDA A SEXTA.
//   A constante DIAS_UTEIS = [1,2,3,4,5] alimentava o select de dia da
//   semana. Sabado (6) e domingo (0) existiam no schema, eram aceitos por
//   dominio/escala.js (que valida dia_semana entre 0 e 6) e eram usados pelo
//   seed, mas o administrador NAO CONSEGUIA cadastra-los pela interface.
//   Registrado como divida 30 no roadmap v7.
//
//   CORRECAO: ORDEM_DIAS = [1,2,3,4,5,6,0], segunda a domingo.
//   Nao e [0..6] de proposito: domingo e indice 0 no schema, e exibir
//   "Domingo" como primeira opcao obriga o administrador a ler a semana
//   fora de ordem. A ordem de EXIBICAO e separada do INDICE do banco.
//
// DEFEITO 2 — TODA EXCECAO PONTUAL APARECIA COMO "(Domingo)".
//   O blocoVigencia lia vigencia.dia_semana_excecao, campo que NAO EXISTE
//   em nenhuma resposta da API. escala.formatar() devolve dia_semana: null
//   nas excecoes, por imposicao do CHECK cruzado do schema (ou um, ou outro).
//   O fallback || 0 transformava null em 0, e 0 e domingo.
//
//   CORRECAO: o dia da semana da excecao e DERIVADO da propria data, com a
//   mesma construcao em UTC que dominio/escala.js usa.
//
// ---------------------------------------------------------------------------
// v3 (11/11/2026, Etapa 11) — NAVEGACAO VIA COMPONENTE (divida 35)
//
// A barra administrativa virou C.navAdmin('escala').
// ============================================================================
(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  var NOME_DIA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

  /**
   * Ordem de EXIBICAO no select: segunda a domingo.
   *
   * O INDICE continua sendo o do schema (0 = domingo ... 6 = sabado).
   */
  var ORDEM_DIAS = [1, 2, 3, 4, 5, 6, 0];

  /**
   * v4: padrao unico dos quatro rotulos de horario.
   *
   * Fonte da verdade desta tela. Os mesmos quatro nomes precisam existir no
   * backend, que alimenta a tela de marcacao e o PDF do espelho.
   */
  var ROTULO_HORARIO = {
    entrada: 'Entrada',
    saidaAlmoco: 'Saída almoço',
    retornoAlmoco: 'Retorno almoço',
    saida: 'Saída',
  };

  /**
   * Dia da semana de uma data YYYY-MM-DD, com 0 = domingo.
   *
   * Mesma construcao em UTC de dominio/escala.js (diaDaSemana): evita
   * deslocamento de fuso e garante que tela e servidor concordem.
   */
  function diaDaSemanaDaData(data) {
    if (typeof data !== 'string' || data.length < 10) return null;
    var partes = data.slice(0, 10).split('-');
    var ano = Number(partes[0]);
    var mes = Number(partes[1]);
    var dia = Number(partes[2]);
    if (!ano || !mes || !dia) return null;
    return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
  }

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

  /**
   * Bloco de uma vigencia.
   */
  function blocoVigencia(vigencia, vigenteAgora) {
    var classe = 'escala-vigencia' + (vigenteAgora ? ' vigente' : '');
    var caixa = C.el('div', { classe: classe });
    var titulo = C.el('div', { classe: 'escala-vigencia-titulo' });

    if (vigencia.data_especifica) {
      titulo.appendChild(C.selo('Exceção pontual', 'azul'));
      var dow = diaDaSemanaDaData(vigencia.data_especifica);
      var rotuloDia = dow === null ? '' : ' (' + NOME_DIA[dow] + ')';
      titulo.appendChild(C.el('span', {
        texto: C.dataBr(vigencia.data_especifica) + rotuloDia,
      }));
    } else {
      titulo.appendChild(C.selo(vigencia.tipo === 'folga' ? 'Folga' : 'Trabalho',
        vigencia.tipo === 'folga' ? 'ambar' : 'verde'));
      titulo.appendChild(C.el('span', {
        texto: NOME_DIA[vigencia.dia_semana] || 'Dia ' + vigencia.dia_semana,
      }));
    }

    var periodo = C.el('div', { classe: 'escala-vigencia-periodo' }, [
      C.el('span', {
        texto: C.dataBr(vigencia.vigencia_inicio) +
          ' a ' + (vigencia.vigencia_fim ? C.dataBr(vigencia.vigencia_fim) : 'vigente'),
      }),
    ]);

    var cabecalho = C.el('div', { classe: 'escala-vigencia-cabecalho' }, [titulo, periodo]);
    caixa.appendChild(cabecalho);

    if (vigencia.tipo === 'trabalho') {
      var horarios = C.el('div', { classe: 'escala-horarios' });

      function horario(rotulo, valor) {
        return C.el('div', { classe: 'escala-horario' }, [
          C.el('span', { classe: 'escala-horario-rotulo', texto: rotulo }),
          C.el('span', {
            classe: 'escala-horario-valor' + (valor ? '' : ' vazio'),
            texto: valor || '--:--',
          }),
        ]);
      }

      horarios.appendChild(horario(ROTULO_HORARIO.entrada, vigencia.hora_entrada));
      horarios.appendChild(horario(ROTULO_HORARIO.saidaAlmoco, vigencia.hora_saida_almoco));
      horarios.appendChild(horario(ROTULO_HORARIO.retornoAlmoco, vigencia.hora_retorno_almoco));
      horarios.appendChild(horario(ROTULO_HORARIO.saida, vigencia.hora_saida));
      caixa.appendChild(horarios);

      var carga = C.el('div', { classe: 'escala-carga' }, [
        C.el('span', { texto: 'Carga líquida: ' }),
        C.el('strong', { texto: C.minutosHhMm(vigencia.carga_liquida_min || 0) }),
        C.el('span', { texto: '  \u00b7  Intervalo: ' }),
        C.el('strong', { texto: C.minutosHhMm(vigencia.intervalo_min || 0) }),
      ]);
      caixa.appendChild(carga);
    }

    return caixa;
  }

  /**
   * Formulario de criacao de vigencia.
   */
  function formularioVigencia(colaboradorId) {
    var erroGeral = C.el('div');

    var selectTipo = C.el('select', { id: 'vig-tipo' }, [
      C.el('option', { value: 'semanal', texto: 'Vigência semanal (por dia da semana)' }),
      C.el('option', { value: 'excecao', texto: 'Exceção pontual (uma data específica)' }),
    ]);
    var campoTipo = C.el('div', { classe: 'campo campo-largo' }, [
      C.el('label', {
        classe: 'campo-rotulo campo-obrigatorio',
        for: 'vig-tipo',
        texto: 'Tipo de vigência',
      }),
      selectTipo,
      C.el('span', {
        classe: 'campo-dica',
        texto: 'Semanal vale toda semana. Exceção pontual vale só na data informada e tem precedência.',
      }),
    ]);

    // ORDEM_DIAS: segunda a domingo. Os SETE dias.
    var selectDia = C.el('select', { id: 'vig-dia' });
    ORDEM_DIAS.forEach(function (d) {
      selectDia.appendChild(C.el('option', { value: String(d), texto: NOME_DIA[d] }));
    });
    var campoDiaSemana = C.el('div', { classe: 'campo' }, [
      C.el('label', {
        classe: 'campo-rotulo campo-obrigatorio',
        for: 'vig-dia',
        texto: 'Dia da semana',
      }),
      selectDia,
    ]);

    var entradaData = C.el('input', {
      type: 'date',
      id: 'vig-data',
      'aria-label': 'Data da exceção',
    });
    var campoData = C.el('div', { classe: 'campo' }, [
      C.el('label', {
        classe: 'campo-rotulo campo-obrigatorio',
        for: 'vig-data',
        texto: 'Data da exceção',
      }),
      entradaData,
    ]);
    campoData.classList.add('oculto');

    var selectTipoDia = C.el('select', { id: 'vig-tipodia' }, [
      C.el('option', { value: 'trabalho', texto: 'Trabalho' }),
      C.el('option', { value: 'folga', texto: 'Folga' }),
    ]);
    var campoTipoDia = C.el('div', { classe: 'campo' }, [
      C.el('label', { classe: 'campo-rotulo', for: 'vig-tipodia', texto: 'Tipo de dia' }),
      selectTipoDia,
    ]);

    function campoHora(id, rotulo) {
      var entrada = C.el('input', { type: 'time', id: id, value: '08:00' });
      var caixa = C.el('div', { classe: 'campo' }, [
        C.el('label', { classe: 'campo-rotulo', for: id, texto: rotulo }),
        entrada,
      ]);
      return { caixa: caixa, entrada: entrada };
    }

    // v4: os mesmos quatro rotulos do bloco de vigencia.
    var entradaHora = campoHora('vig-entrada', ROTULO_HORARIO.entrada);
    var saidaAlmoco = campoHora('vig-saida-almoco', ROTULO_HORARIO.saidaAlmoco);
    var retornoAlmoco = campoHora('vig-retorno-almoco', ROTULO_HORARIO.retornoAlmoco);
    var saidaHora = campoHora('vig-saida', ROTULO_HORARIO.saida);
    saidaAlmoco.entrada.value = '12:00';
    retornoAlmoco.entrada.value = '13:00';
    saidaHora.entrada.value = '17:00';

    var grupoHorarios = C.el('div', { classe: 'formulario-grade' }, [
      entradaHora.caixa,
      saidaAlmoco.caixa,
      retornoAlmoco.caixa,
      saidaHora.caixa,
    ]);

    var entradaInicio = C.el('input', { type: 'date', id: 'vig-inicio' });
    var entradaFim = C.el('input', { type: 'date', id: 'vig-fim' });
    var hoje = C.hojeIso();
    entradaInicio.value = hoje;

    var grupoVigencia = C.el('div', { classe: 'formulario-grade' }, [
      C.el('div', { classe: 'campo' }, [
        C.el('label', {
          classe: 'campo-rotulo campo-obrigatorio',
          for: 'vig-inicio',
          texto: 'Início da vigência',
        }),
        entradaInicio,
      ]),
      C.el('div', { classe: 'campo' }, [
        C.el('label', { classe: 'campo-rotulo', for: 'vig-fim', texto: 'Fim (vazio = vigente)' }),
        entradaFim,
      ]),
    ]);

    // v5 (01/12/2026) — MODAL REESTRUTURADO EM TRES BLOCOS.
    //
    // Antes era uma pilha de 10 campos soltos: quem abria nao sabia onde
    // terminava "quando vale" e comecava "que horario". Agora tem tres
    // secoes nomeadas, na ordem em que a pessoa pensa o problema:
    //   1. Quando esta escala vale
    //   2. Que dias ela cobre
    //   3. Qual e a jornada
    // A jornada ganhou uma legenda propria com os quatro horarios juntos,
    // separados do bloco de vigencia.
    function blocoSecao(numero, titulo, filhos) {
      return C.el('section', { classe: 'form-secao' }, [
        C.el('h3', { classe: 'form-secao-titulo' }, [
          C.el('span', { classe: 'form-secao-num', texto: String(numero) }),
          C.el('span', { texto: titulo }),
        ]),
        C.el('div', { classe: 'form-secao-corpo' }, filhos),
      ]);
    }

    var legendaJornada = C.el('p', {
      classe: 'form-legenda',
      texto: 'Os quatro horarios do dia. O intervalo entre a saída e o retorno ' +
             'do almoço não conta como horas trabalhadas.',
    });

    var elemento = C.el('div', { classe: 'form-escala' }, [
      erroGeral,
      blocoSecao(1, 'Quando esta escala vale', [
        campoTipo,
        C.el('div', { classe: 'formulario-grade' }, [campoDiaSemana, campoData]),
        grupoVigencia,
      ]),
      blocoSecao(2, 'Que dias ela cobre', [
        campoTipoDia,
      ]),
      blocoSecao(3, 'Qual é a jornada', [
        legendaJornada,
        grupoHorarios,
      ]),
    ]);

    function atualizarTipo() {
      var excecao = selectTipo.value === 'excecao';
      campoDiaSemana.classList.toggle('oculto', excecao);
      campoData.classList.toggle('oculto', !excecao);
    }
    selectTipo.addEventListener('change', atualizarTipo);
    selectTipoDia.addEventListener('change', function () {
      grupoHorarios.classList.toggle('oculto', selectTipoDia.value === 'folga');
    });
    atualizarTipo();

    function coletar() {
      var excecao = selectTipo.value === 'excecao';
      var folga = selectTipoDia.value === 'folga';
      var dados = {
        tipo: selectTipoDia.value,
        vigencia_inicio: entradaInicio.value,
        vigencia_fim: entradaFim.value || null,
      };
      if (excecao) {
        dados.data_especifica = entradaData.value;
      } else {
        dados.dia_semana = Number(selectDia.value);
      }
      if (!folga) {
        dados.hora_entrada = entradaHora.entrada.value;
        dados.hora_saida_almoco = saidaAlmoco.entrada.value;
        dados.hora_retorno_almoco = retornoAlmoco.entrada.value;
        dados.hora_saida = saidaHora.entrada.value;
      }
      return dados;
    }

    function validar(dados) {
      var ok = true;
      erroGeral.replaceChildren();
      var campos = [entradaInicio, entradaFim, entradaData];
      campos.forEach(function (campo) {
        campo.removeAttribute('aria-invalid');
        var existente = campo.parentNode.querySelector('.campo-erro');
        if (existente) existente.remove();
      });
      function marcar(campo, msg) {
        campo.setAttribute('aria-invalid', 'true');
        campo.parentNode.appendChild(C.el('span', { classe: 'campo-erro', texto: msg }));
        ok = false;
      }
      if (!dados.vigencia_inicio) marcar(entradaInicio, 'Informe o início da vigência.');
      if (dados.data_especifica === '') {
        marcar(entradaData, 'Informe a data da exceção.');
      }
      if (dados.tipo === 'trabalho') {
        if (!dados.hora_entrada) marcar(entradaHora.entrada, 'Informe a entrada.');
        if (!dados.hora_saida) marcar(saidaHora.entrada, 'Informe a saída.');
      }
      return ok;
    }

    function mostrarErro(mensagem, conflito) {
      C.limpar(erroGeral);
      if (conflito) {
        var bloco = C.el('div', { classe: 'sobreposicao' }, [
          C.el('strong', { texto: 'Vigência em conflito: ' }),
        ]);
        bloco.appendChild(document.createTextNode(
          'início ' + C.dataBr(conflito.vigencia_inicio) +
          ', fim ' + (conflito.vigencia_fim ? C.dataBr(conflito.vigencia_fim) : 'vigente') +
          ', ' + (conflito.data_especifica
            ? 'exceção de ' + C.dataBr(conflito.data_especifica)
            : 'dia ' + (NOME_DIA[conflito.dia_semana] || conflito.dia_semana))
        ));
        erroGeral.appendChild(bloco);
      }
      erroGeral.appendChild(C.aviso('erro', 'Não foi possível criar', mensagem));
    }

    return {
      elemento: elemento,
      coletar: coletar,
      validar: validar,
      mostrarErro: mostrarErro,
      atualizarTipo: atualizarTipo,
    };
  }

  // ------------------------------------------------------------------- TELA
  function montar(container) {
    var sessao = lerSessaoAdmin();
    if (!sessaoValida(sessao)) {
      voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
      return { destruir: function () { /* nada */ } };
    }

    var token = sessao.token;
    var estado = {
      colaboradores: [],
      colaboradorId: null,
      escalas: [],
      carregandoLista: true,
      carregandoEscalas: false,
      dataResolucao: C.hojeIso(),
      resolucao: null,
      erro: null,
      enviando: false,
      // v6 (01/12/2026) — estado da grade semanal.
      editandoGrade: false,
      erroGrade: null,
    };

    var area = C.el('div');

    function cabecalhoTela() {
      var esquerda = C.el('div', { classe: 'admin-topo-titulo' }, [
        C.el('span', { classe: 'admin-topo-rotulo', texto: 'Área administrativa' }),
        C.el('h1', { texto: 'Escalas' }),
        C.el('p', {
          classe: 'admin-topo-descricao',
          texto: 'Vigência por colaborador, com exceção pontual por data.',
        }),
      ]);
      var voltar = C.el('a', {
        href: '#/admin',
        classe: 'botao botao-secundario',
        texto: 'Voltar',
      });
      var direita = C.el('div', { classe: 'admin-topo-acoes' }, [voltar]);
      return C.el('div', { classe: 'admin-topo' }, [esquerda, direita]);
    }

    // --- seletor de colaborador ------------------------------------------
    var areaSeletor = C.el('div');

    function redesenharSeletor() {
      C.limpar(areaSeletor);
      if (estado.carregandoLista) {
        areaSeletor.appendChild(C.carregando('Carregando colaboradores.'));
        return;
      }
      var select = C.el('select', { id: 'escala-colaborador', 'aria-label': 'Colaborador' });
      select.appendChild(C.el('option', { value: '', texto: 'Selecione um colaborador' }));
      estado.colaboradores.forEach(function (c) {
        var opcao = C.el('option', {
          value: String(c.id),
          texto: c.nome + (c.ativo ? '' : ' (inativo)'),
        });
        select.appendChild(opcao);
      });
      if (estado.colaboradorId) {
        select.value = String(estado.colaboradorId);
      }
      select.addEventListener('change', function () {
        var valor = Number(select.value);
        estado.colaboradorId = Number.isInteger(valor) && valor > 0 ? valor : null;
        estado.resolucao = null;
        // v8 (01/12/2026) — a grade ja abre em edicao. Pedido do dono:
        // "essa tela ja poderia aparecer assim com botao de salvar ou
        // cancelar, facilitando a edicao de horarios". Cadastrar horario e a
        // razao de existir da tela; exigir um clique em "Editar" antes era
        // um passo a mais para a acao principal.
        estado.editandoGrade = true;
        estado.erroGrade = null;
        carregarEscalas();
      });
      areaSeletor.appendChild(C.el('div', { classe: 'campo' }, [
        C.el('label', {
          classe: 'campo-rotulo',
          for: 'escala-colaborador',
          texto: 'Colaborador',
        }),
        select,
      ]));
    }

    // --- area de conteudo ------------------------------------------------
    var areaConteudo = C.el('div');

    function redesenharConteudo() {
      C.limpar(areaConteudo);

      if (!estado.colaboradorId) {
        areaConteudo.appendChild(C.estadoVazio(
          'Selecione um colaborador para ver e criar escalas.'
        ));
        return;
      }

      if (estado.carregandoEscalas) {
        areaConteudo.appendChild(C.carregando('Carregando escalas.'));
        return;
      }

      if (estado.erro) {
        areaConteudo.appendChild(C.aviso('erro', 'Falha ao carregar escalas', estado.erro));
        return;
      }

      // --- resolucao por data -------------------------------------------
      var entradaData = C.el('input', {
        type: 'date',
        id: 'resolucao-data',
        value: estado.dataResolucao,
        'aria-label': 'Data para resolver a escala',
      });
      entradaData.addEventListener('change', async function () {
        estado.dataResolucao = entradaData.value;
        await resolver();
      });

      var blocoResolucao = C.el('div', { classe: 'campo' }, [
        C.el('label', {
          classe: 'campo-rotulo',
          for: 'resolucao-data',
          texto: 'Qual escala vale nesta data?',
        }),
        entradaData,
      ]);

      // v8 (01/12/2026) — "Resolução por data" virou bloco RECOLHIDO.
      //
      // Ele ocupava 344px e empurrava a grade para fora da tela, quando o
      // pedido era justamente uma tela sem rolagem no desktop. Consultar qual
      // escala vale numa data e uso ocasional; a grade e uso diario. Fechado
      // por padrao, aberto num clique.
      var cartaoResolucao = C.el('details', { classe: 'bloco-recolhido' }, [
        C.el('summary', { texto: 'Consultar qual escala vale em uma data' }),
        C.el('div', { classe: 'bloco-recolhido-corpo' }, [
          blocoResolucao,
          (function () {
            if (!estado.resolucao) return C.el('div');
            if (!estado.resolucao.encontrada) {
              return C.aviso(
                'alerta',
                'Sem escala nesta data',
                estado.resolucao.mensagem || 'Nenhuma vigência cobre esta data.'
              );
            }
            return blocoVigencia(estado.resolucao.escala, true);
          })(),
        ]),
      ]);
      areaConteudo.appendChild(cartaoResolucao);

      // --- GRADE SEMANAL (v6, 01/12/2026) ---------------------------------
      //
      // Substitui a lista de "vigencias" por uma grade dos sete dias, que e
      // como o dono pensa o problema: "segunda trabalha das 9 as 19, sabado
      // ate as 14". A vigencia continua existindo por baixo — e o modelo que
      // sustenta historico, fechamento e espelho — mas deixa de ser o que a
      // pessoa precisa entender para cadastrar um horario.
      areaConteudo.appendChild(montarGrade());
    }

    // ---- grade dos sete dias -------------------------------------------
    var NOMES_DIA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
    // Ordem de leitura: segunda primeiro, domingo no fim.
    var ORDEM_GRADE = [1, 2, 3, 4, 5, 6, 0];

    /** Le a escala vigente de cada dia da semana para preencher a grade. */
    function escalaPorDia() {
      var hoje = C.hojeIso();
      var mapa = {};
      (estado.escalas || []).forEach(function (v) {
        if (v.data_especifica) return;                 // exceção pontual
        if (v.vigencia_fim && v.vigencia_fim < hoje) return;  // vencida
        if (v.dia_semana === null || v.dia_semana === undefined) return;
        var d = Number(v.dia_semana);
        // A mais recente vence.
        if (!mapa[d] || String(v.vigencia_inicio) > String(mapa[d].vigencia_inicio)) {
          mapa[d] = v;
        }
      });
      return mapa;
    }

    function montarGrade() {
      var porDia = escalaPorDia();
      var linhas = [];
      var editando = estado.editandoGrade;

      var cartao = C.cartao('Horário de trabalho', [
        C.el('p', {
          classe: 'grade-ajuda',
          texto: 'Marque os dias em que a pessoa trabalha e informe o horário. ' +
                 'O intervalo (almoço) é descontado da carga do dia.',
        }),
        (function () {
          var tabela = C.el('div', { classe: 'grade-semana' });

          ORDEM_GRADE.forEach(function (dia) {
            var v = porDia[dia];
            var trabalha = v ? v.tipo === 'trabalho' : false;
            var linha = linhaDia(dia, v, trabalha, editando);
            linhas.push(linha);
            tabela.appendChild(linha.elemento);
          });
          return tabela;
        })(),
        (function () {
          var acoes = C.el('div', { classe: 'grade-acoes' });

          // v10 (01/12/2026) — EXCECAO POR DATA continua acessivel.
          //
          // Ao trocar a lista de vigencias pela grade, o botao que abria o
          // modal de vigencia desapareceu junto — e com ele a unica forma de
          // criar uma excecao pontual (jornada diferente num dia). O caso
          // TC-B09 do plano de testes depende disso. A grade NAO substitui a
          // excecao: sao coisas diferentes, e as duas ficam.
          var excecao = C.el('button', {
            classe: 'botao botao-secundario',
            type: 'button',
            texto: 'Exceção por data',
            title: 'Jornada diferente em um dia específico',
          });
          excecao.addEventListener('click', abrirFormulario);
          acoes.appendChild(excecao);

          if (!editando) {
            var editar = C.el('button', { classe: 'botao', type: 'button', texto: 'Editar horários' });
            editar.addEventListener('click', function () {
              estado.editandoGrade = true;
              redesenharConteudo();
            });
            acoes.appendChild(editar);
          } else {
            var cancelar = C.el('button', {
              classe: 'botao botao-secundario', type: 'button', texto: 'Cancelar',
            });
            cancelar.addEventListener('click', function () {
              estado.editandoGrade = false;
              estado.erroGrade = null;
              redesenharConteudo();
            });

            var salvar = C.el('button', { classe: 'botao', type: 'button', texto: 'Salvar horários' });
            salvar.addEventListener('click', function () { salvarGrade(linhas, salvar); });

            acoes.appendChild(cancelar);
            acoes.appendChild(salvar);
          }
          return acoes;
        })(),
        (function () {
          if (!estado.erroGrade) return C.el('div');
          return C.aviso('erro', 'Não foi possível salvar', estado.erroGrade);
        })(),
      ]);

      if (editando) cartao.classList.add('grade-editando');
      return cartao;
    }

    /** Uma linha da grade. `v` e a escala vigente do dia, se houver. */
    function linhaDia(dia, v, trabalha, editando) {
      var chk = C.el('input', {
        type: 'checkbox',
        id: 'grade-trabalha-' + dia,
        checked: trabalha,
      });
      chk.addEventListener('change', function () {
        // nao redesenha: so habilita/desabilita os campos da propria linha
        elemento.classList.toggle('dia-folga', !chk.checked);
      });

      function hora(id, valor) {
        var inp = C.el('input', { type: 'time', id: id, value: valor || '' });
        if (!editando) inp.disabled = true;
        return inp;
      }

      // Inicio / Fim = entrada / saida. Intervalo = saida/retorno almoco.
      var inicio = hora('grade-inicio-' + dia, v && v.hora_entrada);
      var fim = hora('grade-fim-' + dia, v && v.hora_saida);
      var intDe = hora('grade-int-de-' + dia, v && v.hora_saida_almoco);
      var intAte = hora('grade-int-ate-' + dia, v && v.hora_retorno_almoco);

      if (!editando) { chk.disabled = true; }

      var elemento = C.el('div', {
        classe: 'grade-linha' + (trabalha ? '' : ' dia-folga'),
      }, [
        C.el('div', { classe: 'grade-dia' }, [
          chk,
          C.el('label', { for: 'grade-trabalha-' + dia, texto: NOMES_DIA[dia] }),
        ]),
        C.el('div', { classe: 'grade-campo' }, [
          C.el('label', { classe: 'grade-rotulo', for: 'grade-inicio-' + dia, texto: 'Início' }),
          inicio,
        ]),
        C.el('div', { classe: 'grade-campo' }, [
          C.el('label', { classe: 'grade-rotulo', for: 'grade-fim-' + dia, texto: 'Fim' }),
          fim,
        ]),
        C.el('div', { classe: 'grade-campo grade-campo-duplo' }, [
          C.el('label', { classe: 'grade-rotulo', texto: 'Intervalo' }),
          C.el('div', { classe: 'grade-par' }, [
            intDe,
            C.el('span', { classe: 'grade-ate', texto: 'até' }),
            intAte,
          ]),
        ]),
        C.el('div', { classe: 'grade-carga', 'data-carga': String(dia) }, [
          C.el('span', { classe: 'grade-carga-texto', texto: '' }),
        ]),
      ]);

      // carga do dia, recalculada enquanto digita
      function recalcular() {
        var alvo = elemento.querySelector('.grade-carga-texto');
        if (!chk.checked) { alvo.textContent = 'folga'; return; }
        var a = paraMinutos(inicio.value);
        var b = paraMinutos(fim.value);
        var c = paraMinutos(intDe.value);
        var d = paraMinutos(intAte.value);
        if (a === null || b === null || b <= a) { alvo.textContent = '--'; return; }
        var bruto = b - a;
        var intervalo = (c !== null && d !== null && d > c) ? d - c : 0;
        var liq = bruto - intervalo;
        alvo.textContent = Math.floor(liq / 60) + 'h' +
          String(liq % 60).padStart(2, '0');
      }
      [inicio, fim, intDe, intAte].forEach(function (i) {
        i.addEventListener('input', recalcular);
      });
      chk.addEventListener('change', recalcular);
      setTimeout(recalcular, 0);

      return {
        elemento: elemento,
        dia: dia,
        coletar: function () {
          return {
            dia_semana: dia,
            trabalha: chk.checked,
            hora_entrada: inicio.value,
            hora_saida_almoco: intDe.value,
            hora_retorno_almoco: intAte.value,
            hora_saida: fim.value,
          };
        },
      };
    }

    function paraMinutos(t) {
      if (!t || t.indexOf(':') === -1) return null;
      var p = t.split(':');
      return Number(p[0]) * 60 + Number(p[1]);
    }

    async function salvarGrade(linhas, botao) {
      estado.erroGrade = null;
      var dias = linhas.map(function (l) { return l.coletar(); });

      // Nenhum dia marcado nao pode virar uma semana vazia por acidente.
      if (!dias.some(function (d) { return d.trabalha; })) {
        estado.erroGrade = 'Marque pelo menos um dia de trabalho.';
        redesenharConteudo();
        return;
      }

      // Intervalo em branco = "sem intervalo": usa saida=entrada para o
      // backend nao recusar (ele exige os quatro horarios no dia de trabalho).
      dias.forEach(function (d) {
        if (!d.trabalha) return;
        if (!d.hora_saida_almoco || !d.hora_retorno_almoco) {
          d.hora_saida_almoco = d.hora_entrada;
          d.hora_retorno_almoco = d.hora_entrada;
        }
      });

      botao.disabled = true;
      botao.textContent = 'Salvando...';
      try {
        await Api.salvarSemana(estado.colaboradorId, {
          vigencia_inicio: C.hojeIso(),
          dias: dias,
        }, token);
        C.toast('Horários salvos.', 'sucesso');
        estado.editandoGrade = false;
        await carregarEscalas();
      } catch (e) {
        estado.erroGrade = e.mensagem || 'Falha ao salvar os horários.';
        redesenharConteudo();
      } finally {
        botao.disabled = false;
        botao.textContent = 'Salvar horários';
      }
    }

    // --- formulario de criacao -------------------------------------------
    function abrirFormulario() {
      if (!estado.colaboradorId) return;
      var form = formularioVigencia(estado.colaboradorId);

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;
      // Tamanho do modal: usa a largura da tela. O sistema nao e' mobile.
      fundo.setAttribute('data-tamanho', 'amplo');

      // v10 (01/12/2026) — o titulo acompanha o botao que abre o modal.
      // O botao diz "Excecao por data"; o modal dizia "Nova escala", que nao
      // existe mais como acao (a grade semanal e sempre editavel).
      titulo.textContent = 'Exceção por data';
      // Modal largo: a jornada tem 4 horarios lado a lado.
      fundo.dataset.tamanho = 'largo';
      // Nao fecha por clique fora nem ESC: sao 10 campos preenchidos.
      fundo.dataset.fundoFecha = 'nao';
      C.limpar(corpoEl);
      corpoEl.appendChild(form.elemento);

      C.limpar(acoesEl);
      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      var criar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Criar escala',
      });

      cancelar.addEventListener('click', function () {
        C.fecharModal(false);
      });

      criar.addEventListener('click', async function () {
        if (estado.enviando) return;
        var dados = form.coletar();
        if (!form.validar(dados)) return;
        estado.enviando = true;
        criar.disabled = true;
        criar.textContent = 'Criando...';
        try {
          await Api.criarEscala(estado.colaboradorId, dados, token);
          C.fecharModal(true);
          C.toast('Escala criada.', 'sucesso');
          await carregarEscalas();
        } catch (e) {
          form.mostrarErro(
            e.mensagem || 'Falha ao criar escala.',
            e.conflito || (e.dados && e.dados.conflito) || null
          );
        } finally {
          estado.enviando = false;
          criar.disabled = false;
          criar.textContent = 'Criar escala';
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(criar);
      fundo.hidden = false;
      criar.focus();
    }

    // --- carregamento ----------------------------------------------------
    async function carregarColaboradores() {
      estado.carregandoLista = true;
      redesenharSeletor();
      try {
        var dados = await Api.requisitar('/api/colaboradores', { token: token });
        estado.colaboradores = (dados && dados.colaboradores) || [];
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao carregar colaboradores.';
      } finally {
        estado.carregandoLista = false;
      }
      redesenharSeletor();
      redesenharConteudo();
    }

    async function carregarEscalas() {
      if (!estado.colaboradorId) {
        estado.escalas = [];
        estado.resolucao = null;
        redesenharConteudo();
        return;
      }
      estado.carregandoEscalas = true;
      estado.erro = null;
      redesenharConteudo();
      try {
        var dados = await Api.listarEscalas(estado.colaboradorId, token);
        estado.escalas = (dados && dados.escalas) || [];
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao carregar escalas.';
      } finally {
        estado.carregandoEscalas = false;
      }
      await resolver();
    }

    async function resolver() {
      if (!estado.colaboradorId) {
        estado.resolucao = null;
        redesenharConteudo();
        return;
      }
      try {
        var dados = await Api.escalaVigente(estado.colaboradorId, estado.dataResolucao, token);
        estado.resolucao = dados || null;
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.resolucao = null;
      }
      redesenharConteudo();
    }

    // --- montagem --------------------------------------------------------
    var cartaoSeletor = C.cartao('Colaborador', [areaSeletor], true);
    area.appendChild(cabecalhoTela());
    area.appendChild(C.navAdmin('escala'));
    area.appendChild(cartaoSeletor);
    area.appendChild(areaConteudo);
    container.appendChild(area);
    carregarColaboradores();

    return {
      destruir: function () {
        /* sem timers */
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.escala = montar;
})(window);