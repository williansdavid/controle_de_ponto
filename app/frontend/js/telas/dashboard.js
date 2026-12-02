// ============================================================================
// Tela de dashboard — Etapa 10, ajustada na T4
//
// O QUE ESTA TELA E: leitura. Mostra o estado da triagem do mes e nao grava
// nada. A decisao fica na tela #/triagem, que tem as rotas de escrita.
//
// POR QUE A SEPARACAO EXISTE: o administrador precisa de um lugar que
// responda "como esta o mes" sem oferecer botoes que alteram dados.
//
// FONTE: GET /api/triagem/resumo?mes=YYYY-MM
//   - backlog: pendencias de dias ENCERRADOS (nao inclui hoje)
//   - dia_corrente: pendencias de hoje, informativas, fora do backlog
//
// O DIA CORRENTE NAO SOMA NO BACKLOG (regra de 05/11/2026): enquanto
// alguem nao terminou a jornada, o dia de hoje nunca fecha.
//
// ---------------------------------------------------------------------------
// v3 (01/12/2026, T4) — ACENTUACAO
//
// Mesma normalizacao das outras telas administrativas. Inclui os rotulos de
// tipo de pendencia do mapa ROTULO_TIPO, que aparecem em tabela e em selo.
//
// NADA DE REGRA MUDOU.
//
// ---------------------------------------------------------------------------
// v2 (11/11/2026, Etapa 11) — NAVEGACAO VIA COMPONENTE (divida 35)
// ============================================================================
(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  var ROTULO_TIPO = {
    dia_sem_presenca: 'Dia sem presença',
    colaborador_sem_marcacao: 'Sem marcação',
    divergencia_no_dia: 'Divergência no dia',
    relogio_divergente: 'Relógio divergente',
  };

  var AJUDA_TIPO = {
    dia_sem_presenca: 'Dia útil com escala prevista e nenhuma batida de ninguém.',
    colaborador_sem_marcacao: 'Escala prevista e nenhuma batida registrada.',
    divergencia_no_dia: 'Ciclo de batidas incompleto ou fora da escala.',
    relogio_divergente: 'Marcação gravada com relógio fora da tolerância.',
  };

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

  function rotuloTipo(tipo) {
    return ROTULO_TIPO[tipo] || String(tipo || '').replace(/_/g, ' ');
  }

  function montar(container) {
    var sessao = lerSessaoAdmin();
    if (!sessaoValida(sessao)) {
      voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
      return { destruir: function () { /* nada */ } };
    }

    // v2 (01/12/2026) — /api/triagem/resumo passou a exigir sessao admin.
    var tokenAdmin = sessao.token;

    var estado = {
      // MESMO MES DE TRABALHO DAS OUTRAS TELAS (02/12/2026).
      // O Painel abria no mes do calendario e a Triagem no mes guardado:
      // o painel dizia "1 pendencia em dezembro" e a triagem abria vazia em
      // novembro. Agora os dois leem a mesma chave.
      mes: (function () {
        try {
          var g = sessionStorage.getItem('ponto.mes.operacao');
          if (g && /^\d{4}-(0[1-9]|1[0-2])$/.test(g)) return g;
        } catch (e) { /* ignora */ }
        return C.mesAtual();
      })(),
      carregando: true,
      erro: null,
      resumo: null,
    };

    var area = C.el('div');
    var areaConteudo = C.el('div');

    // -------------------------------------------------------------- cabecalho
    function cabecalhoTela() {
      var esquerda = C.el('div', { classe: 'admin-topo-titulo' }, [
        C.el('span', { classe: 'admin-topo-rotulo', texto: 'Área administrativa' }),
        C.el('h1', { texto: 'Painel de pendências' }),
        C.el('p', {
          classe: 'admin-topo-descricao',
          texto: 'Situação da triagem no mês. Somente leitura.',
        }),
      ]);
      // O MES DO PAINEL VAI JUNTO (02/12/2026).
      //
      // DEFEITO RELATADO: "nao aparece nenhum botao pra mim no computador de
      // testes". O Painel mostrava dezembro com a pendencia da Maria; o botao
      // levava para #/triagem, que abre no mes guardado em sessionStorage —
      // novembro, de um teste anterior. A Triagem abria vazia, sem pendencia e
      // portanto sem botao nenhum, enquanto o Painel dizia que havia uma.
      //
      // Duas telas, dois meses, e nenhuma pista para o usuario. Aqui o mes do
      // painel e' gravado antes de navegar: a Triagem abre onde estavam as
      // pendencias que a pessoa acabou de ver.
      var irTriagem = C.el('a', {
        href: '#/triagem',
        classe: 'botao',
        texto: 'Ir para a triagem',
      });
      irTriagem.addEventListener('click', function () {
        try { sessionStorage.setItem('ponto.mes.operacao', estado.mes); } catch (e) { /* ignora */ }
      });
      var direita = C.el('div', { classe: 'admin-topo-acoes' }, [irTriagem]);
      return C.el('div', { classe: 'admin-topo' }, [esquerda, direita]);
    }

    function barraMes() {
      var entradaMes = C.el('input', {
        type: 'month',
        id: 'dash-mes',
        value: estado.mes,
        'aria-label': 'Mês de referência',
      });
      entradaMes.addEventListener('change', function () {
        try { sessionStorage.setItem('ponto.mes.operacao', entradaMes.value); } catch (e) { /* ignora */ }
        if (!entradaMes.value) {
          entradaMes.value = estado.mes;
          return;
        }
        estado.mes = entradaMes.value;
        carregar();
      });
      return C.el('div', { classe: 'admin-barra' }, [
        C.el('div', { classe: 'admin-filtro' }, [
          C.el('label', { for: 'dash-mes', texto: 'Mês' }),
          entradaMes,
        ]),
      ]);
    }

    // ---------------------------------------------------------- indicadores
    function cartaoIndicador(opcoes) {
      return C.el('div', {
        classe: 'dash-indicador' + (opcoes.variante ? ' dash-indicador-' + opcoes.variante : ''),
      }, [
        C.el('span', { classe: 'dash-indicador-valor', texto: String(opcoes.valor) }),
        C.el('span', { classe: 'dash-indicador-rotulo', texto: opcoes.rotulo }),
        opcoes.ajuda ? C.el('span', { classe: 'dash-indicador-ajuda', texto: opcoes.ajuda }) : null,
      ]);
    }

    function gradeIndicadores(resumo) {
      var backlog = resumo.backlog || {};
      var diaCorrente = resumo.dia_corrente || {};
      var tipos = backlog.por_tipo || {};
      var colaboradores = backlog.por_colaborador || [];

      var tiposAtivos = 0;
      Object.keys(tipos).forEach(function (k) {
        if (tipos[k] > 0) tiposAtivos++;
      });

      return C.el('div', { classe: 'dash-grade' }, [
        cartaoIndicador({
          valor: backlog.total || 0,
          rotulo: 'Pendências no backlog',
          ajuda: 'Dias encerrados e não decididos',
          variante: (backlog.total || 0) > 0 ? 'alerta' : 'ok',
        }),
        cartaoIndicador({
          valor: diaCorrente.total || 0,
          rotulo: 'Pendências de hoje',
          ajuda: 'Informativo. Não soma no backlog',
        }),
        cartaoIndicador({
          valor: tiposAtivos,
          rotulo: 'Tipos ativos',
          ajuda: 'Categorias com pelo menos uma pendência',
        }),
        cartaoIndicador({
          valor: colaboradores.length,
          rotulo: 'Colaboradores afetados',
          ajuda: 'Pessoas com pendência no período',
        }),
      ]);
    }

    // ---------------------------------------------------------- por tipo
    function cartaoPorTipo(resumo) {
      var tipos = (resumo.backlog && resumo.backlog.por_tipo) || {};
      var linhas = Object.keys(tipos)
        .filter(function (k) { return tipos[k] > 0; })
        .map(function (k) { return { tipo: k, total: tipos[k] }; });

      if (linhas.length === 0) {
        return C.cartao('Por tipo de pendência', [
          C.estadoVazio('Nenhuma pendência no período.'),
        ]);
      }

      var total = (resumo.backlog && resumo.backlog.total) || 1;

      var colunas = [
        {
          rotulo: 'Tipo',
          valor: function (linha) {
            return C.el('div', { classe: 'tabela-nome' }, [
              C.el('span', { classe: 'tabela-nome-forte', texto: rotuloTipo(linha.tipo) }),
              AJUDA_TIPO[linha.tipo]
                ? C.el('span', { classe: 'tabela-nome-fraco', texto: AJUDA_TIPO[linha.tipo] })
                : null,
            ]);
          },
        },
        {
          rotulo: 'Total',
          alinhamento: 'direita',
          valor: function (linha) {
            return String(linha.total);
          },
        },
        {
          rotulo: 'Fatia',
          alinhamento: 'direita',
          valor: function (linha) {
            var pct = Math.round((linha.total / total) * 100);
            return pct + '%';
          },
        },
      ];

      return C.cartao('Por tipo de pendência', [C.tabela(colunas, linhas)]);
    }

    // ---------------------------------------------------- por colaborador
    function cartaoPorColaborador(resumo) {
      var colaboradores = (resumo.backlog && resumo.backlog.por_colaborador) || [];
      if (colaboradores.length === 0) {
        return C.cartao('Por colaborador', [
          C.estadoVazio('Nenhum colaborador com pendência.'),
        ]);
      }

      var colunas = [
        {
          rotulo: 'Colaborador',
          valor: function (linha) {
            return linha.nome || ('Colaborador ' + linha.colaboradorId);
          },
        },
        {
          rotulo: 'Pendências',
          alinhamento: 'direita',
          valor: function (linha) {
            return String(linha.total);
          },
        },
        {
          rotulo: '',
          alinhamento: 'direita',
          valor: function (linha) {
            var link = C.el('a', {
              href: '#/triagem',
              classe: 'botao botao-texto',
              texto: 'Ver na triagem',
            });
            return link;
          },
        },
      ];

      return C.cartao('Por colaborador', [
        C.tabela(colunas, colaboradores),
        C.el('p', {
          classe: 'texto-pequeno margem-topo',
          texto: 'A filtragem por colaborador fica na tela de triagem.',
        }),
      ]);
    }

    // -------------------------------------------------------- dia corrente
    function cartaoDiaCorrente(resumo) {
      var dia = resumo.dia_corrente || {};
      if (!dia.total || dia.total === 0) {
        return C.cartao('Hoje', [
          C.estadoVazio('Nenhuma pendência no dia de hoje.'),
        ]);
      }

      var pendencias = dia.pendencias || [];
      var lista = C.el('div', { classe: 'dash-dia-lista' });
      pendencias.forEach(function (p) {
        lista.appendChild(C.el('div', { classe: 'dash-dia-item' }, [
          C.el('div', { classe: 'dash-dia-titulo' }, [
            C.el('span', {
              classe: 'dash-dia-nome',
              texto: p.colaboradorNome || 'Dia inteiro',
            }),
            C.selo(rotuloTipo(p.tipo), p.tipo === 'dia_sem_presenca' ? 'ambar' : 'azul'),
          ]),
          AJUDA_TIPO[p.tipo]
            ? C.el('p', { classe: 'dash-dia-ajuda', texto: AJUDA_TIPO[p.tipo] })
            : null,
        ]));
      });

      return C.cartao('Hoje, em andamento', [
        C.el('p', {
          classe: 'texto-pequeno margem-baixo',
          texto: dia.nota || 'Dia em andamento. Não soma no backlog de fechamento.',
        }),
        lista,
      ]);
    }

    // ---------------------------------------------------------- faixa
    function faixaEstado(resumo) {
      var total = (resumo.backlog && resumo.backlog.total) || 0;
      var ok = total === 0;
      return C.el('div', {
        classe: 'dash-faixa ' + (ok ? 'dash-faixa-ok' : 'dash-faixa-alerta'),
      }, [
        C.el('span', { classe: 'dash-faixa-icone', texto: ok ? '\u2713' : '\u26a0' }),
        C.el('div', { classe: 'dash-faixa-texto' }, [
          C.el('strong', {
            texto: ok ? 'Tudo decidido no período' : 'Há pendências abertas',
          }),
          C.el('span', {
            texto: ok
              ? 'Nenhum dia encerrado ficou sem decisão neste mês.'
              : total + (total === 1 ? ' pendência aguarda' : ' pendências aguardam') +
                ' decisão na triagem.',
          }),
        ]),
      ]);
    }

    // ---------------------------------------------------------- render
    function renderizar() {
      C.limpar(areaConteudo);

      if (estado.carregando) {
        areaConteudo.appendChild(C.carregando('Carregando o painel.'));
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
          C.aviso('erro', 'Falha ao carregar o painel', estado.erro),
          C.el('div', { classe: 'margem-topo' }, [tentar]),
        ]));
        return;
      }

      var resumo = estado.resumo;
      if (!resumo) {
        areaConteudo.appendChild(C.estadoVazio('Sem dados para o período.'));
        return;
      }

      areaConteudo.appendChild(faixaEstado(resumo));
      areaConteudo.appendChild(gradeIndicadores(resumo));
      areaConteudo.appendChild(C.el('div', { classe: 'dash-duas-colunas' }, [
        cartaoPorTipo(resumo),
        cartaoPorColaborador(resumo),
      ]));
      areaConteudo.appendChild(cartaoDiaCorrente(resumo));
    }

    async function carregar() {
      estado.carregando = true;
      estado.erro = null;
      renderizar();
      try {
        var dados = await Api.resumoTriagem(estado.mes, tokenAdmin);
        estado.resumo = dados || null;
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao carregar o painel.';
      } finally {
        estado.carregando = false;
      }
      renderizar();
    }

    area.appendChild(cabecalhoTela());
    area.appendChild(C.navAdmin('dashboard'));
    area.appendChild(barraMes());
    area.appendChild(areaConteudo);
    container.appendChild(area);
    carregar();

    return {
      destruir: function () {
        /* sem timers nesta tela */
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.dashboard = montar;
})(window);