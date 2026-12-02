// ============================================================================
// Tela de Batidas — o administrador ve o que foi registrado e corrige o
// horario quando o sistema considera o dia "normal" mas a batida esta errada
//
// PEDIDO DO DONO (02/12/2026), olhando a tela de marcacao da colaboradora:
//
//   "deveria aparecer a marcacao aqui? ou podemos criar uma tela especifica
//    para o adm ver as marcacoes e ajustar o que parecer normal para o
//    sistema — nesse caso seria algo considerado normal mas a funcionaria
//    pode ter batido no horario errado"
//
// O QUE FALTAVA
//
// Nao existia tela para ver as batidas:
//   - "Registros" no menu era so' um grupo (Fechamento, Relatorios, Ciencia,
//     Auditoria), nao uma tela;
//   - /api/calculo/periodo devolve o dia CALCULADO, sem id de batida;
//   - /api/calculo/dia devolve as batidas com id, mas de um dia e um
//     colaborador por chamada;
//   - a Triagem so' mostra o que esta PENDENTE — e o dia com as quatro
//     batidas fora de hora virava status 'ok' e desaparecia da triagem.
//
// Sem id nao ha como corrigir: POST /api/triagem/ajuste-horario exige
// marcacaoId.
//
// O QUE ESTA TELA MOSTRA
//
// Uma linha por batida do mes, com o ESTADO DO DIA ao lado. E' o que responde
// a pergunta do dono: "isto parece normal para o sistema?" — o dia mostra
// status (ok / pendente / folga) e o saldo em minutos.
//
//   Dia 'ok' com saldo -419: as quatro batidas existem, a ordem esta certa,
//   e a conta nao fecha. O sistema considera normal; a pessoa bateu errado.
//   E' exatamente o caso que precisava de lugar.
//
// FILTROS
//   colaborador  — quem
//   tipo         — qual batida
//   situacao     — "saldo fora do tolerado", "ciclo incompleto", "dia ok"
//
// A CORRECAO usa o modal compartilhado (CorrecaoHorario), o mesmo da Triagem:
// um campo de hora por batida do dia, motivo obrigatorio e envio sequencial.
// ============================================================================
(function (global) {
  'use strict';

  var C = global.Componentes;
  var Api = global.Api;

  var ROTULOS_TIPO = {
    entrada: 'Entrada',
    saida_almoco: 'Saída almoço',
    retorno_almoco: 'Retorno almoço',
    saida: 'Saída',
  };

  // Saldo acima disso pede conferencia. Mesmo numero do dominio
  // (triagem.LIMITE_SALDO_MIN); repetido aqui so' para rotular a tela.
  var LIMITE_SALDO_MIN = 30;

  function lerSessaoAdmin() {
    try {
      var bruto = sessionStorage.getItem('ponto.sessao.admin');
      return bruto ? JSON.parse(bruto) : null;
    } catch (e) { return null; }
  }

  function sessaoValida(sessao) {
    if (!sessao || !sessao.token || !sessao.expiraEm) return false;
    var expira = new Date(String(sessao.expiraEm).replace(' ', 'T') + 'Z').getTime();
    return Number.isFinite(expira) && expira > Date.now();
  }

  function voltarAoLogin(motivo) {
    try { sessionStorage.removeItem('ponto.sessao.admin'); } catch (e) { /* ignora */ }
    if (motivo) C.toast(motivo, 'erro');
    if (global.Roteador && typeof global.Roteador.ir === 'function') {
      global.Roteador.ir('login');
    }
  }

  function mesAtual() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  /**
   * Mes de abertura: o MESMO que Fechamento, Relatorios e Triagem usam.
   *
   * DEFEITO (02/12/2026): esta tela abria sempre no mes do calendario. Quem
   * vem de Fechamento em novembro e clica em Batidas caia em dezembro, via
   * "Nenhuma batida no periodo" e concluia que a tela nao funcionava — foi
   * exatamente o que aconteceu na captura do manual, que saiu vazia.
   *
   * A chave 'ponto.mes.operacao' ja' e' o mes de trabalho compartilhado pelas
   * outras telas. Ler dela mantem o sistema coerente: uma pessoa, um mes.
   */
  var CHAVE_MES_OPERACAO = 'ponto.mes.operacao';
  var RE_MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;

  function mesDeAbertura() {
    try {
      var guardado = sessionStorage.getItem(CHAVE_MES_OPERACAO);
      if (guardado && RE_MES_VALIDO.test(guardado)) return guardado;
    } catch (e) { /* ignora */ }
    return mesAtual();
  }

  function gravarMesOperacao(mes) {
    try { sessionStorage.setItem(CHAVE_MES_OPERACAO, mes); } catch (e) { /* ignora */ }
  }

  function montar(container) {
    var sessao = lerSessaoAdmin();
    if (!sessaoValida(sessao)) {
      voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
      return { destruir: function () { /* nada */ } };
    }

    var token = sessao.token;
    var idAdmin = sessao.colaborador ? sessao.colaborador.id : null;

    var estado = {
      carregando: true,
      erro: null,
      mes: mesDeAbertura(),
      colaboradorId: '',
      tipo: '',
      situacao: '',
      colaboradores: [],
      batidas: [],
    };

    var area = C.el('div', { classe: 'batidas-pagina' });

    // =====================================================================
    // CLASSIFICACAO DO DIA — o que a tela chama de "situacao"
    // =====================================================================
    function situacaoDoDia(dia) {
      if (!dia) return 'sem_dia';
      if (dia.status_dia) return 'decidido';
      if (dia.status === 'pendente') return 'incompleto';
      if (dia.status === 'ok' && typeof dia.saldo_min === 'number' &&
          Math.abs(dia.saldo_min) > LIMITE_SALDO_MIN) {
        return 'saldo';
      }
      if (dia.status === 'ok') return 'normal';
      return dia.status || 'outro';
    }

    var SITUACOES = {
      saldo: { rotulo: 'Saldo fora do tolerado', classe: 'batidas-selo--alerta' },
      incompleto: { rotulo: 'Ciclo incompleto', classe: 'batidas-selo--erro' },
      decidido: { rotulo: 'Dia decidido', classe: 'batidas-selo--info' },
      normal: { rotulo: 'Dia ok', classe: 'batidas-selo--ok' },
      sem_dia: { rotulo: 'Sem cálculo', classe: 'batidas-selo--info' },
      outro: { rotulo: 'Outro', classe: 'batidas-selo--info' },
    };

    function nomeDoColaborador(b) {
      return b.colaboradorNome || ('Colaborador ' + b.colaboradorId);
    }

    // =====================================================================
    // NAV
    // =====================================================================
    var areaNav = C.el('div');
    function atualizarNav() {
      C.limpar(areaNav);
      areaNav.appendChild(C.navAdmin('batidas', {}));
    }

    // =====================================================================
    // CABECALHO
    // =====================================================================
    function cabecalhoTela() {
      var atualizar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Atualizar',
      });
      atualizar.addEventListener('click', function () { carregar(); });

      var esquerda = C.el('div', { classe: 'admin-topo-titulo' }, [
        C.el('span', { classe: 'admin-topo-rotulo', texto: 'Área administrativa' }),
        C.el('h1', { texto: 'Batidas registradas' }),
        C.el('p', {
          classe: 'admin-topo-descricao',
          texto: 'Todas as batidas do período, com o resultado do dia. ' +
                 'Corrija o horário quando o dia estiver normal mas a batida estiver errada.',
        }),
      ]);

      return C.el('div', { classe: 'admin-topo' }, [
        esquerda,
        C.el('div', { classe: 'admin-topo-acoes' }, [atualizar]),
      ]);
    }

    // =====================================================================
    // FILTROS
    // =====================================================================
    var areaFiltro = C.el('div');

    function redesenharFiltro() {
      C.limpar(areaFiltro);

      var seletorColab = C.el('select', { classe: 'batidas-filtro', id: 'batidas-colaborador' }, [
        C.el('option', { value: '', texto: 'Todos os colaboradores' }),
      ]);
      estado.colaboradores.forEach(function (c) {
        seletorColab.appendChild(C.el('option', {
          value: String(c.id),
          texto: c.nome,
          selected: String(estado.colaboradorId) === String(c.id) ? 'selected' : null,
        }));
      });
      seletorColab.addEventListener('change', function () {
        estado.colaboradorId = seletorColab.value;
        redesenharTabela();
      });

      var seletorTipo = C.el('select', { classe: 'batidas-filtro', id: 'batidas-tipo' }, [
        C.el('option', { value: '', texto: 'Todos os tipos' }),
      ]);
      Object.keys(ROTULOS_TIPO).forEach(function (t) {
        seletorTipo.appendChild(C.el('option', {
          value: t,
          texto: ROTULOS_TIPO[t],
          selected: estado.tipo === t ? 'selected' : null,
        }));
      });
      seletorTipo.addEventListener('change', function () {
        estado.tipo = seletorTipo.value;
        redesenharTabela();
      });

      var seletorSituacao = C.el('select', { classe: 'batidas-filtro', id: 'batidas-situacao' }, [
        C.el('option', { value: '', texto: 'Todas as situações' }),
        C.el('option', { value: 'saldo', texto: 'Saldo fora do tolerado',
          selected: estado.situacao === 'saldo' ? 'selected' : null }),
        C.el('option', { value: 'incompleto', texto: 'Ciclo incompleto',
          selected: estado.situacao === 'incompleto' ? 'selected' : null }),
        C.el('option', { value: 'normal', texto: 'Dia ok',
          selected: estado.situacao === 'normal' ? 'selected' : null }),
      ]);
      seletorSituacao.addEventListener('change', function () {
        estado.situacao = seletorSituacao.value;
        redesenharTabela();
      });

      var mes = C.el('input', {
        type: 'month',
        classe: 'batidas-filtro',
        id: 'batidas-mes',
        value: estado.mes,
      });
      mes.addEventListener('change', function () {
        if (!mes.value) return;
        estado.mes = mes.value;
        gravarMesOperacao(estado.mes);
        carregar();
      });

      areaFiltro.appendChild(C.el('div', { classe: 'batidas-filtros' }, [
        mes, seletorColab, seletorTipo, seletorSituacao,
      ]));
    }

    // =====================================================================
    // TABELA
    // =====================================================================
    var areaTabela = C.el('div');

    function batidasFiltradas() {
      return estado.batidas.filter(function (b) {
        if (estado.colaboradorId && String(b.colaboradorId) !== String(estado.colaboradorId)) {
          return false;
        }
        if (estado.tipo && b.tipo !== estado.tipo) return false;
        if (estado.situacao && situacaoDoDia(b.dia) !== estado.situacao) return false;
        return true;
      });
    }

    function celulaDia(b) {
      var s = situacaoDoDia(b.dia);
      var info = SITUACOES[s] || SITUACOES.outro;

      var filhos = [
        C.el('span', { classe: 'batidas-selo ' + info.classe, texto: info.rotulo }),
      ];

      if (b.dia && typeof b.dia.saldo_min === 'number' && b.dia.saldo_min !== 0) {
        var sinal = b.dia.saldo_min > 0 ? '+' : '-';
        var abs = Math.abs(b.dia.saldo_min);
        var horas = Math.floor(abs / 60);
        var min = abs % 60;
        filhos.push(C.el('span', {
          classe: 'batidas-saldo',
          texto: 'saldo ' + sinal + horas + 'h' + String(min).padStart(2, '0'),
        }));
      }

      return C.el('div', { classe: 'batidas-dia' }, filhos);
    }

    function botaoCorrigir(b) {
      var btn = C.el('button', {
        classe: 'botao botao-secundario botao-mini',
        type: 'button',
        texto: 'Corrigir horário',
      });
      btn.addEventListener('click', function () {
        global.CorrecaoHorario.abrir({
          colaboradorId: b.colaboradorId,
          data: b.data,
          nome: nomeDoColaborador(b),
          marcacaoId: b.id,
          token: token,
          idAdmin: idAdmin,
          aoSalvar: carregar,
        });
      });
      return btn;
    }

    function linhaTabela(b) {
      return C.el('tr', {}, [
        C.el('td', { texto: C.dataBr(b.data) }),
        C.el('td', { texto: nomeDoColaborador(b) }),
        C.el('td', { texto: ROTULOS_TIPO[b.tipo] || b.tipo }),
        C.el('td', { classe: 'batidas-hora' }, [
          C.el('span', { texto: b.horario || '--' }),
          b.ajustado
            ? C.el('span', {
                classe: 'batidas-ajustado',
                texto: 'corrigido (era ' + b.horario_servidor + ')',
                title: b.motivo_ajuste || '',
              })
            : null,
        ]),
        C.el('td', {}, [celulaDia(b)]),
        C.el('td', { classe: 'batidas-acao' }, [botaoCorrigir(b)]),
      ]);
    }

    function redesenharTabela() {
      C.limpar(areaTabela);

      if (estado.carregando) {
        areaTabela.appendChild(C.esqueleto(6, 'linha'));
        return;
      }

      if (estado.erro) {
        areaTabela.appendChild(C.aviso('erro', 'Não foi possível carregar', estado.erro));
        return;
      }

      var lista = batidasFiltradas();

      if (lista.length === 0) {
        areaTabela.appendChild(C.estadoVazio(
          estado.batidas.length === 0
            ? 'Nenhuma batida no período'
            : 'Nenhuma batida com esse filtro',
          estado.batidas.length === 0
            ? 'Escolha outro mês. As batidas aparecem aqui assim que forem registradas.'
            : 'Troque o colaborador, o tipo ou a situação.'
        ));
        return;
      }

      // Contagem por situacao: e' a resposta rapida a "tem coisa estranha
      // neste mes?".
      var porSituacao = {};
      estado.batidas.forEach(function (b) {
        var s = situacaoDoDia(b.dia);
        porSituacao[s] = (porSituacao[s] || 0) + 1;
      });

      var resumo = C.el('div', { classe: 'batidas-resumo' }, [
        C.el('span', { texto: lista.length + ' batida(s) exibida(s)' }),
        porSituacao.saldo
          ? C.el('button', {
              classe: 'batidas-chip batidas-chip--alerta',
              type: 'button',
              texto: porSituacao.saldo + ' com saldo fora do tolerado',
            })
          : null,
        porSituacao.incompleto
          ? C.el('button', {
              classe: 'batidas-chip batidas-chip--erro',
              type: 'button',
              texto: porSituacao.incompleto + ' com ciclo incompleto',
            })
          : null,
      ]);

      // Os chips filtram ao clique: e' o caminho mais curto para "quero ver
      // so' o que precisa de mim".
      var chips = resumo.querySelectorAll('.batidas-chip');
      if (chips[0]) {
        chips[0].addEventListener('click', function () {
          estado.situacao = 'saldo';
          redesenharFiltro();
          redesenharTabela();
        });
      }
      if (chips[1]) {
        chips[1].addEventListener('click', function () {
          estado.situacao = 'incompleto';
          redesenharFiltro();
          redesenharTabela();
        });
      }

      var tabela = C.el('table', { classe: 'batidas-tabela' }, [
        C.el('thead', {}, [
          C.el('tr', {}, [
            C.el('th', { texto: 'Data' }),
            C.el('th', { texto: 'Colaborador' }),
            C.el('th', { texto: 'Batida' }),
            C.el('th', { texto: 'Horário' }),
            C.el('th', { texto: 'Situação do dia' }),
            C.el('th', { texto: 'Ação' }),
          ]),
        ]),
        C.el('tbody', {}, lista.map(linhaTabela)),
      ]);

      areaTabela.appendChild(resumo);
      areaTabela.appendChild(tabela);
    }

    // =====================================================================
    // CARGA
    // =====================================================================
    async function carregar() {
      estado.carregando = true;
      estado.erro = null;
      redesenharTabela();

      try {
        var resultados = await Promise.all([
          Api.batidas({ mes: estado.mes }, token),
          Api.listarColaboradores(token),
        ]);

        var dados = resultados[0] || {};
        estado.batidas = Array.isArray(dados.batidas) ? dados.batidas : [];

        var colabs = resultados[1];
        estado.colaboradores = Array.isArray(colabs)
          ? colabs
          : (colabs && Array.isArray(colabs.colaboradores) ? colabs.colaboradores : []);
      } catch (e) {
        estado.erro = e.mensagem || 'Falha ao consultar as batidas.';
        estado.batidas = [];
      } finally {
        estado.carregando = false;
      }

      redesenharFiltro();
      redesenharTabela();
    }

    // =====================================================================
    // MONTAGEM
    // =====================================================================
    area.appendChild(cabecalhoTela());
    area.appendChild(areaNav);
    area.appendChild(areaFiltro);
    area.appendChild(areaTabela);
    container.appendChild(area);

    atualizarNav();
    redesenharFiltro();
    carregar();

    return {
      destruir: function () {
        // Nenhum timer nesta tela.
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.batidas = montar;
})(window);
