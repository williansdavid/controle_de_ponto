// ============================================================================
// Tela de auditoria — v1 (Etapa 17)
//
// AQUI SE LE A CADEIA DE INTEGRIDADE DA TRILHA DE AJUSTE. Nada e corrigido,
// nada e recalculado: a tela mostra o veredito que o dominio ja emitiu.
//
// ---------------------------------------------------------------------------
// ESCOPO DESTA TELA — ajuste_hash, NAO marcacao
//
// A rota GET /api/auditoria/cadeia (Etapa 15, divida 43) verifica a cadeia de
// AJUSTES: um elo por registro de ajuste, gravado por gravarElo na mesma
// transacao da escrita. Todo elo nasce com hash_anterior preenchido.
//
// A cadeia de MARCACAO e outro objeto, com outro verificador, e NAO e exposta
// por esta rota. A tela nao a exibe e nao a infere — a divida 64 trata dela e
// exige etapa propria (17.1).
//
// Se um dia a rota passar a devolver a cadeia de marcacao, ela NAO pode ser
// exibida como quebra antes de a 64 estar fechada: marcacao criada por
// POST /api/triagem/ajuste tem hash_atual NULL por construcao, e o verificador
// atual transforma esse NULL em quebra falsa de tudo que vem depois.
//
// ---------------------------------------------------------------------------
// POR QUE A TELA NAO RECALCULA O HASH
//
// O veredito de integridade vem de ajusteHash.verificarCadeia — a MESMA funcao
// que o re-seed usa. Duas implementacoes da mesma verificacao divergem no dia
// em que uma for corrigida, e ai a auditoria passa a mentir com autoridade.
// A tela le: integra, elos, quebras, elo_integro, encadeia_com_anterior.
//
// ---------------------------------------------------------------------------
// POR QUE OS ELOS SAO CARREGADOS SOB DEMANDA
//
// O panorama traz uma linha por colaborador. ?elos=1 anexa lista_elos a cada
// cadeia, e um mes com ajustes reais produz payload grande para uma tabela que
// o administrador abre uma vez.
//
// Decisao: o panorama carrega SEM elos, e a expansao de UM colaborador faz uma
// segunda chamada com colaboradorId + elos=1. O resultado fica em cache por
// colaborador: reabrir a mesma cadeia nao repete a requisicao.
//
// ---------------------------------------------------------------------------
// POR QUE NAO EXISTE BOTAO "CORRIGIR CADEIA"
//
// A cadeia nao se corrige por HTTP — e o que da sentido a ela. Um botao de
// reparo transformaria a prova de adulteracao num recurso de conveniencia.
// A tela aponta a quebra; a decisao e fora do sistema.
//
// ---------------------------------------------------------------------------
// DEPENDENCIAS DE CARGA (index.html)
//   api.js, componentes.js, componentes-v2.js, roteador.js, telas/*.js, app.js
//   Usa C.el, C.limpar, C.icone, C.aviso, C.esqueleto, C.estadoVazio,
//   C.navAdmin, C.iniciais e C.dataHoraBr.
//
//   NAO usa C.toast: esta tela nao escreve nada. Sem escrita, sem toast.
// ============================================================================
(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  // ---------------------------------------------------------------------------
  // ROTULOS — texto que o usuario le, com acento
  // ---------------------------------------------------------------------------
  var ROTULO_CAMPO = {
    marcacao_criada: 'Batida criada',
    marcacao_cancelada: 'Batida cancelada',
    marcacao_editada: 'Horário corrigido',
  };

  function rotuloCampo(campo) {
    return ROTULO_CAMPO[campo] || String(campo || '').replace(/_/g, ' ');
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

  /**
   * Hash truncado do meio.
   *
   * A comparacao visual entre hash_anterior e hash_atual e o que denuncia
   * elo adulterado. Mostrar so o inicio perderia a cauda, que e onde a
   * diferenca costuma aparecer.
   */
  function hashCurto(hash) {
    if (!hash || typeof hash !== 'string') return '—';
    if (hash.length <= 18) return hash;
    return hash.slice(0, 8) + '…' + hash.slice(-6);
  }

  function iniciais(nome) {
    if (C.iniciais) return C.iniciais(nome);
    return '--';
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

    // v2 (01/12/2026) — /api/auditoria/cadeia passou a exigir sessao admin.
    var tokenAdmin = sessao.token;

    var estado = {
      carregando: true,
      erro: null,
      colaboradorId: '',      // filtro: '' = todos
      colaboradores: [],
      panorama: null,         // resposta crua de Api.auditoriaCadeia({})
      expandidos: {},         // colaboradorId -> true
      elos: {},               // colaboradorId -> { carregando, erro, lista }
    };

    var area = C.el('div', { classe: 'auditoria-pagina' });

    // =========================================================================
    // LEITURA DA RESPOSTA
    // =========================================================================
    function listaDeCadeias() {
      if (!estado.panorama) return [];
      return Array.isArray(estado.panorama.cadeias) ? estado.panorama.cadeias : [];
    }

    function nomeDoColaborador(c) {
      if (!c) return '--';
      if (c.colaborador_nome) return c.colaborador_nome;
      if (c.colaborador_id) return 'Colaborador ' + c.colaborador_id;
      return '--';
    }

    /**
     * Resumo: servidor primeiro, calculo local como rede de seguranca.
     *
     * Mesmo criterio da tela de ciencia. Se o servidor devolver um campo, ele
     * manda. Se faltar, a tela conta a partir da lista que veio na MESMA
     * resposta — nunca exibe zero como se fosse afirmacao.
     */
    function resumoDoPanorama() {
      var servidor = estado.panorama && estado.panorama.resumo
        ? estado.panorama.resumo
        : null;
      var calculado = { integras: 0, quebradas: 0, elos: 0, verificados: 0 };
      listaDeCadeias().forEach(function (c) {
        calculado.verificados += 1;
        if (c.integra) calculado.integras += 1;
        else calculado.quebradas += 1;
        calculado.elos += Number(c.elos) || 0;
      });
      function numero(doServidor, doCalculo) {
        return typeof doServidor === 'number' ? doServidor : doCalculo;
      }
      if (!servidor || typeof servidor !== 'object') return calculado;
      return {
        verificados: numero(servidor.colaboradores_verificados, calculado.verificados),
        integras: numero(servidor.cadeias_integras, calculado.integras),
        quebradas: numero(servidor.cadeias_quebradas, calculado.quebradas),
        elos: numero(servidor.total_elos, calculado.elos),
      };
    }

    function quebrasDaCadeia(c) {
      if (!c) return [];
      if (Array.isArray(c.quebras)) return c.quebras;
      if (typeof c.quebras === 'number') {
        return c.quebras > 0
          ? [{ ordem: '—', motivo: c.quebras + ' quebra(s) sem detalhe na resposta.' }]
          : [];
      }
      return [];
    }

    // =========================================================================
    // CABECALHO
    // =========================================================================
    function cabecalhoTela() {
      var esquerda = C.el('div', { classe: 'auditoria-cabecalho-texto' }, [
        C.el('span', { classe: 'auditoria-sobrelinha', texto: 'Área administrativa' }),
        C.el('h1', { classe: 'auditoria-titulo', texto: 'Auditoria da cadeia' }),
        C.el('p', {
          classe: 'auditoria-descricao',
          texto: 'Integridade da trilha de ajuste: cada elo encadeia no anterior. ' +
            'A tela lê o veredito do domínio, não recalcula.',
        }),
      ]);

      var atualizar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        disabled: estado.carregando ? 'disabled' : null,
        title: estado.carregando ? 'Carregando…' : 'Verificar novamente',
      }, [
        C.icone('relogio', 18),
        C.el('span', { texto: 'Verificar novamente' }),
      ]);
      atualizar.addEventListener('click', function () {
        if (estado.carregando) return;
        recarregar();
      });

      var direita = C.el('div', { classe: 'auditoria-cabecalho-acoes' }, [atualizar]);
      return C.el('div', { classe: 'auditoria-cabecalho' }, [esquerda, direita]);
    }

    // =========================================================================
    // NAV
    // =========================================================================
    var areaNav = C.el('div');

    function atualizarNav() {
      C.limpar(areaNav);
      areaNav.appendChild(C.navAdmin('auditoria', {}));
    }

    // =========================================================================
    // FILTRO
    // =========================================================================
    var areaFiltro = C.el('div');

    function caixaDeCadeias() {
      var mapa = {};
      listaDeCadeias().forEach(function (c) {
        mapa[String(c.colaborador_id)] = c;
      });
      return mapa;
    }

    function barraFiltro() {
      var mapa = caixaDeCadeias();
      var opcoes = [C.el('option', { value: '', texto: 'Todos os colaboradores' })];

      // Ordem alfabetica pelo nome que a resposta trouxe. Colaborador presente
      // na cadeia mas ausente de /colaboradores aparece pelo nome da cadeia.
      var vistos = {};
      listaDeCadeias()
        .slice()
        .sort(function (a, b) {
          return String(nomeDoColaborador(a))
            .localeCompare(String(nomeDoColaborador(b)));
        })
        .forEach(function (c) {
          var chave = String(c.colaborador_id);
          if (vistos[chave]) return;
          vistos[chave] = true;
          opcoes.push(C.el('option', {
            value: chave,
            texto: nomeDoColaborador(c) +
              (Number(c.elos) === 0 ? ' (sem elos)' : ''),
          }));
        });

      var select = C.el('select', {
        id: 'auditoria-colaborador',
        'aria-label': 'Filtrar por colaborador',
      }, opcoes);
      select.value = estado.colaboradorId || '';
      select.addEventListener('change', function () {
        estado.colaboradorId = select.value;
        estado.expandidos = {};
        recarregar();
      });

      var caixa = C.el('div', { classe: 'auditoria-filtro-colaborador' }, [
        C.icone('usuario', 18),
        select,
      ]);

      var elos = C.el('span', {
        classe: 'auditoria-filtro-nota',
        texto: estado.colaboradorId
          ? 'Cadeia de 1 colaborador. O resumo reflete só esta cadeia.'
          : 'Panorama de todos os colaboradores verificados pelo domínio.',
      });

      var barra = C.el('div', { classe: 'auditoria-filtros' }, [caixa, elos]);
      if (estado.carregando) {
        barra.appendChild(C.el('span', {
          classe: 'auditoria-carregando',
          texto: 'Verificando…',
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
    // FAIXA DE VEREDITO
    // =========================================================================
    function faixaVeredito() {
      var r = resumoDoPanorama();

      if (r.quebradas > 0) {
        return C.el('div', { classe: 'auditoria-faixa auditoria-faixa--quebra' }, [
          C.el('span', { classe: 'auditoria-faixa-icone', 'aria-hidden': 'true' }, [
            C.icone('info', 18),
          ]),
          C.el('div', { classe: 'auditoria-faixa-texto' }, [
            C.el('strong', {
              texto: r.quebradas === 1
                ? '1 cadeia quebrada'
                : r.quebradas + ' cadeias quebradas',
            }),
            C.el('span', {
              texto: 'Uma cadeia quebrada significa que um elo em ajuste_hash não ' +
                'corresponde ao que o domínio recalcula. Não reabra nem reemita ' +
                'documento do período antes de investigar: a próxima emissão ' +
                'carregaria número sobre trilha divergente.',
            }),
          ]),
        ]);
      }

      if (r.elos === 0) {
        return C.el('div', { classe: 'auditoria-faixa auditoria-faixa--neutra' }, [
          C.el('span', { classe: 'auditoria-faixa-icone', 'aria-hidden': 'true' }, [
            C.icone('info', 18),
          ]),
          C.el('div', { classe: 'auditoria-faixa-texto' }, [
            C.el('strong', { texto: 'Nenhum elo na trilha de ajuste' }),
            C.el('span', {
              texto: 'Nenhuma batida foi criada, cancelada ou corrigida por ' +
                'administrador no período auditado. Cadeia vazia é íntegra — ' +
                'não há elo para divergir.',
            }),
          ]),
        ]);
      }

      return C.el('div', { classe: 'auditoria-faixa auditoria-faixa--ok' }, [
        C.el('span', { classe: 'auditoria-faixa-icone', 'aria-hidden': 'true' }, [
          C.icone('check-circulo', 18),
        ]),
        C.el('div', { classe: 'auditoria-faixa-texto' }, [
          C.el('strong', {
            texto: r.integras === 1
              ? '1 cadeia íntegra'
              : r.integras + ' cadeias íntegras',
          }),
          C.el('span', {
            texto: 'O hash recalculado pelo domínio corresponde ao gravado em ' +
              'todos os ' + r.elos + ' elo(s) da trilha de ajuste.',
          }),
        ]),
      ]);
    }

    // =========================================================================
    // CARDS DE RESUMO
    // =========================================================================
    function cardResumo(opcoes) {
      var caixa = C.el('div', { classe: 'auditoria-card' });
      var circulo = C.el('div', {
        classe: 'auditoria-card-icone' + (opcoes.cor ? ' ' + opcoes.cor : ''),
        'aria-hidden': 'true',
      });
      var ic = C.icone(opcoes.icone, 22);
      if (ic) circulo.appendChild(ic);
      caixa.appendChild(circulo);
      caixa.appendChild(C.el('div', { classe: 'auditoria-card-corpo' }, [
        C.el('span', { classe: 'auditoria-card-rotulo', texto: opcoes.rotulo }),
        C.el('span', { classe: 'auditoria-card-valor', texto: String(opcoes.valor) }),
        C.el('span', { classe: 'auditoria-card-legenda', texto: opcoes.legenda }),
      ]));
      return caixa;
    }

    function gradeResumo() {
      var r = resumoDoPanorama();
      return C.el('div', { classe: 'auditoria-resumo' }, [
        cardResumo({
          icone: 'usuario',
          cor: 'azul',
          rotulo: 'Colaboradores verificados',
          valor: r.verificados,
          legenda: 'Cada cadeia é verificada isoladamente.',
        }),
        cardResumo({
          icone: 'check-circulo',
          cor: r.integras > 0 ? 'verde' : 'cinza',
          rotulo: 'Cadeias íntegras',
          valor: r.integras,
          legenda: 'Hash recalculado igual ao gravado.',
        }),
        cardResumo({
          icone: 'info',
          cor: r.quebradas > 0 ? 'vermelho' : 'cinza',
          rotulo: 'Cadeias quebradas',
          valor: r.quebradas,
          legenda: r.quebradas > 0
            ? 'Investigar antes de qualquer emissão.'
            : 'Nenhuma divergência encontrada.',
        }),
        cardResumo({
          icone: 'chave',
          cor: 'cinza',
          rotulo: 'Elos na trilha',
          valor: r.elos,
          legenda: 'Uma linha por fato: criação, cancelamento ou correção.',
        }),
      ]);
    }

    // =========================================================================
    // TABELA DE CADEIAS
    // =========================================================================
    var areaTabela = C.el('div');

    function seloIntegridade(integra) {
      return C.el('span', {
        classe: 'selo-ponto ' + (integra ? 'verde' : 'vermelho'),
        texto: integra ? 'Íntegra' : 'Quebrada',
      });
    }

    function botaoElos(c) {
      var chave = String(c.colaborador_id);
      var aberto = Boolean(estado.expandidos[chave]);
      var total = Number(c.elos) || 0;
      var botao = C.el('button', {
        classe: 'botao botao-secundario botao-pequeno',
        type: 'button',
        disabled: total === 0 ? 'disabled' : null,
        title: total === 0
          ? 'Esta cadeia não tem elos'
          : (aberto ? 'Ocultar os elos' : 'Ver os elos'),
      }, [
        C.icone(aberto ? 'chevron-baixo' : 'chevron-dir', 15),
        C.el('span', { texto: aberto ? 'Ocultar elos' : 'Ver elos' }),
      ]);
      botao.addEventListener('click', function () {
        if (total === 0) return;
        alternarElos(c);
      });
      return botao;
    }

    function linhaCabecalho() {
      var linha = C.el('tr');
      [
        { texto: 'Colaborador', alinhamento: 'left' },
        { texto: 'Integridade', alinhamento: 'left' },
        { texto: 'Elos', alinhamento: 'right' },
        { texto: 'Quebras', alinhamento: 'right' },
        { texto: '', alinhamento: 'right' },
      ].forEach(function (c) {
        linha.appendChild(C.el('th', {
          classe: c.alinhamento === 'right' ? 'numero' : null,
          texto: c.texto,
        }));
      });
      return linha;
    }

    function linhaCadeia(c) {
      var total = Number(c.elos) || 0;
      var quebras = quebrasDaCadeia(c);
      var tr = C.el('tr', { classe: c.integra ? null : 'auditoria-linha-quebrada' });

      // --- colaborador ---------------------------------------------------
      var celulaNome = C.el('td');
      celulaNome.appendChild(C.el('div', { classe: 'auditoria-ident' }, [
        C.el('span', {
          classe: 'auditoria-avatar',
          'aria-hidden': 'true',
          texto: iniciais(nomeDoColaborador(c)),
        }),
        C.el('span', {
          classe: 'auditoria-nome',
          texto: nomeDoColaborador(c),
        }),
        c.colaborador_matricula
          ? C.el('span', {
            classe: 'auditoria-matricula',
            texto: '#' + c.colaborador_matricula,
          })
          : null,
      ]));
      tr.appendChild(celulaNome);

      // --- integridade ---------------------------------------------------
      var celulaIntegridade = C.el('td');
      celulaIntegridade.appendChild(seloIntegridade(Boolean(c.integra)));
      if (!c.integra && quebras.length > 0) {
        celulaIntegridade.appendChild(C.el('span', {
          classe: 'auditoria-quebra-nota',
          texto: quebras.length === 1
            ? '1 quebra apontada'
            : quebras.length + ' quebras apontadas',
        }));
      }
      tr.appendChild(celulaIntegridade);

      // --- elos -----------------------------------------------------------
      tr.appendChild(C.el('td', { classe: 'numero', texto: String(total) }));

      // --- quebras --------------------------------------------------------
      tr.appendChild(C.el('td', {
        classe: 'numero',
        texto: String(quebras.length),
      }));

      // --- acao -----------------------------------------------------------
      tr.appendChild(C.el('td', { classe: 'numero' }, [botaoElos(c)]));

      return tr;
    }

    function tabelaElos(c) {
      var chave = String(c.colaborador_id);
      var entrada = estado.elos[chave];
      var caixa = C.el('div', { classe: 'auditoria-elos' });

      if (!entrada || entrada.carregando) {
        caixa.appendChild(C.esqueleto(2, 'linha'));
        return caixa;
      }

      if (entrada.erro) {
        var tentar = C.el('button', {
          classe: 'botao botao-secundario botao-pequeno',
          type: 'button',
          texto: 'Tentar de novo',
        });
        tentar.addEventListener('click', function () {
          delete estado.elos[chave];
          carregarElos(c.colaborador_id);
        });
        caixa.appendChild(C.aviso('erro', 'Falha ao carregar os elos', entrada.erro));
        caixa.appendChild(C.el('div', { classe: 'margem-topo' }, [tentar]));
        return caixa;
      }

      if (entrada.lista.length === 0) {
        caixa.appendChild(C.el('p', {
          classe: 'texto-pequeno',
          texto: 'O servidor informou ' + (Number(c.elos) || 0) +
            ' elo(s) nesta cadeia, mas não devolveu a lista. ' +
            'Verifique o parâmetro elos=1 na rota de auditoria.',
        }));
        return caixa;
      }

      var tabela = C.el('table', { classe: 'auditoria-tabela-elos' });
      var thead = C.el('thead');
      var linha = C.el('tr');
      [
        { texto: 'Ordem', alinhamento: 'right' },
        { texto: 'Fato', alinhamento: 'left' },
        { texto: 'Marcação', alinhamento: 'right' },
        { texto: 'De → Para', alinhamento: 'left' },
        { texto: 'Autor', alinhamento: 'left' },
        { texto: 'Criado em', alinhamento: 'left' },
        { texto: 'Hash anterior', alinhamento: 'left' },
        { texto: 'Hash atual', alinhamento: 'left' },
        { texto: 'Encadeia', alinhamento: 'left' },
        { texto: 'Elo', alinhamento: 'left' },
      ].forEach(function (col) {
        linha.appendChild(C.el('th', {
          classe: col.alinhamento === 'right' ? 'numero' : null,
          texto: col.texto,
        }));
      });
      thead.appendChild(linha);
      tabela.appendChild(thead);

      var tbody = C.el('tbody');
      entrada.lista.forEach(function (elo) {
        var tr = C.el('tr', {
          classe: elo.elo_integro === false ? 'auditoria-elo-quebrado' : null,
        });

        tr.appendChild(C.el('td', {
          classe: 'numero',
          texto: elo.ordem === null || elo.ordem === undefined
            ? '—'
            : String(elo.ordem),
        }));

        tr.appendChild(C.el('td', {
          texto: rotuloCampo(elo.campo) +
            (elo.motivo ? ' · ' + elo.motivo : ''),
        }));

        tr.appendChild(C.el('td', {
          classe: 'numero',
          texto: elo.marcacao_id ? '#' + elo.marcacao_id : '—',
        }));

        tr.appendChild(C.el('td', {
          texto: (elo.valor_original || '—') + ' → ' + (elo.valor_corrigido || '—'),
        }));

        tr.appendChild(C.el('td', {
          texto: elo.autor_nome || (elo.autor_id ? '#' + elo.autor_id : '—'),
        }));

        tr.appendChild(C.el('td', { texto: dataHoraBr(elo.criado_em) }));

        var celulaAnterior = C.el('td');
        var codigoAnterior = C.el('code', {
          classe: 'auditoria-hash',
          texto: hashCurto(elo.hash_anterior),
        });
        codigoAnterior.setAttribute('title', elo.hash_anterior || 'primeiro elo da cadeia');
        celulaAnterior.appendChild(codigoAnterior);
        tr.appendChild(celulaAnterior);

        var celulaAtual = C.el('td');
        var codigoAtual = C.el('code', {
          classe: 'auditoria-hash',
          texto: hashCurto(elo.hash_atual),
        });
        codigoAtual.setAttribute('title', elo.hash_atual || '');
        celulaAtual.appendChild(codigoAtual);
        tr.appendChild(celulaAtual);

        tr.appendChild(C.el('td', {}, [
          C.el('span', {
            classe: 'selo-ponto ' + (elo.encadeia_com_anterior === false ? 'vermelho' : 'verde'),
            texto: elo.encadeia_com_anterior === false ? 'Não' : 'Sim',
          }),
        ]));

        tr.appendChild(C.el('td', {}, [
          C.el('span', {
            classe: 'selo-ponto ' + (elo.elo_integro === false ? 'vermelho' : 'verde'),
            texto: elo.elo_integro === false ? 'Quebrado' : 'Íntegro',
          }),
        ]));

        tbody.appendChild(tr);
      });

      tabela.appendChild(tbody);
      caixa.appendChild(tabela);
      return caixa;
    }

    function linhaExpansao(c) {
      var tr = C.el('tr', { classe: 'auditoria-linha-expansao' });
      var td = C.el('td');
      td.setAttribute('colspan', '5');
      td.appendChild(tabelaElos(c));
      tr.appendChild(td);
      return tr;
    }

    function tabelaCadeias() {
      var lista = listaDeCadeias();
      if (lista.length === 0) {
        return C.estadoVazio(
          estado.colaboradorId
            ? 'Nenhuma cadeia para este colaborador'
            : 'Nenhuma cadeia verificada',
          estado.colaboradorId
            ? 'O servidor não devolveu cadeia para o colaborador selecionado.'
            : 'Não há colaborador com trilha de ajuste para auditar no momento.'
        );
      }

      var areaTabelaLocal = C.el('div', { classe: 'auditoria-tabela-area' });
      var tabela = C.el('table', { classe: 'auditoria-tabela' });
      var thead = C.el('thead');
      thead.appendChild(linhaCabecalho());
      tabela.appendChild(thead);

      var tbody = C.el('tbody');
      lista.forEach(function (c) {
        tbody.appendChild(linhaCadeia(c));
        if (estado.expandidos[String(c.colaborador_id)]) {
          tbody.appendChild(linhaExpansao(c));
        }
      });
      tabela.appendChild(tbody);

      areaTabelaLocal.appendChild(tabela);
      return areaTabelaLocal;
    }

    function redesenharTabela() {
      C.limpar(areaTabela);
      if (estado.carregando) {
        areaTabela.appendChild(C.esqueleto(3, 'linha'));
        return;
      }
      if (estado.erro) return;
      areaTabela.appendChild(tabelaCadeias());
    }

    // =========================================================================
    // EXPANSAO — uma chamada por colaborador, com cache
    // =========================================================================
    function alternarElos(c) {
      var chave = String(c.colaborador_id);
      if (estado.expandidos[chave]) {
        delete estado.expandidos[chave];
        redesenharTabela();
        return;
      }
      estado.expandidos[chave] = true;
      if (estado.elos[chave] && estado.elos[chave].lista) {
        redesenharTabela();
        return;
      }
      carregarElos(c.colaborador_id);
    }

    async function carregarElos(colaboradorId) {
      var chave = String(colaboradorId);
      estado.elos[chave] = { carregando: true, erro: null, lista: [] };
      redesenharTabela();
      try {
        var resposta = await Api.auditoriaCadeia({
          colaboradorId: colaboradorId,
          elos: true,
        }, tokenAdmin);
        var lista = [];
        if (resposta && Array.isArray(resposta.cadeias)) {
          resposta.cadeias.forEach(function (c) {
            if (Array.isArray(c.lista_elos)) {
              lista = lista.concat(c.lista_elos);
            }
          });
        }
        estado.elos[chave] = { carregando: false, erro: null, lista: lista };
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SEM_PERMISSAO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.elos[chave] = {
          carregando: false,
          erro: e.mensagem || 'Falha ao carregar os elos desta cadeia.',
          lista: [],
        };
      }
      redesenharTabela();
    }

    // =========================================================================
    // CONTEUDO
    // =========================================================================
    var areaConteudo = C.el('div');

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
        tentar.addEventListener('click', recarregar);
        areaConteudo.appendChild(C.el('div', null, [
          C.aviso('erro', 'Falha ao auditar a cadeia', estado.erro),
          C.el('div', { classe: 'margem-topo' }, [tentar]),
        ]));
        return;
      }

      areaConteudo.appendChild(faixaVeredito());
      areaConteudo.appendChild(gradeResumo());

      var cartao = C.el('div', { classe: 'auditoria-cartao' });
      cartao.appendChild(C.el('h2', {
        classe: 'auditoria-cartao-titulo',
        texto: 'Cadeias por colaborador',
      }));

      var geradoEm = estado.panorama && estado.panorama.gerado_em
        ? dataHoraBr(estado.panorama.gerado_em)
        : null;
      cartao.appendChild(C.el('p', {
        classe: 'auditoria-cartao-texto',
        texto: 'Um elo por registro de ajuste, na ordem em que foi gravado. ' +
          'A verificação é a mesma do domínio — a tela não reinterpreta o hash.' +
          (geradoEm ? ' Verificado em ' + geradoEm + '.' : ''),
      }));

      cartao.appendChild(areaTabela);
      areaConteudo.appendChild(cartao);
    }

    // =========================================================================
    // CARREGAR
    // =========================================================================
    async function carregar() {
      estado.carregando = true;
      estado.erro = null;
      redesenharFiltro();
      redesenhar();
      try {
        var resposta = await Api.auditoriaCadeia(
          estado.colaboradorId ? { colaboradorId: estado.colaboradorId } : {},
          tokenAdmin
        );
        estado.panorama = resposta || null;
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SEM_PERMISSAO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao auditar a cadeia de ajustes.';
      } finally {
        estado.carregando = false;
      }
      redesenharFiltro();
      redesenhar();
      redesenharTabela();
    }

    /**
     * Recarrega o panorama e descarta o cache de elos.
     *
     * O cache e por colaborador e nao tem invalidacao: se um ajuste novo for
     * gravado em outra aba, a lista expandida continuaria a antiga. Como esta
     * tela existe para afirmar integridade, dado velho apresentado como atual
     * e pior que uma requisicao extra.
     */
    function recarregar() {
      estado.elos = {};
      carregar();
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
    carregar();

    return {
      destruir: function () {
        // Nenhum timer nesta tela.
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.auditoria = montar;
})(window);