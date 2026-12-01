// ============================================================================
// Tela de verificacao de contrato — Etapa 6
//
// Objetivo: provar que o frontend consegue falar com o backend e que as
// rotas devolvem o envelope esperado {ok, ...dados}.
//
// Ela NAO e uma tela de produto. E uma ferramenta de diagnostico que fica
// no sistema como atalho de suporte: quando algo parece quebrado, abrir
// #/verificacao mostra em segundos se a API esta respondendo.
//
// O QUE VERIFICA:
//   1. GET /api/calculo/dia        grupo calculo
//   2. GET /api/triagem/resumo     grupo triagem
//   3. GET /api/relatorio/lista    grupo relatorio
//   4. GET /api/calculo/periodo?mes=2026-13  DEVE devolver 400 (RE_MES estrito)
//   5. GET /api/calculo/periodo?mes=2026-12  DEVE devolver 200
//
// O item 5 e o criterio de aceite da correcao do RE_MES, verificado
// diretamente pela interface.
// ============================================================================

(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  var COLABORADOR_TESTE = 1;

  function criarItem(nome, descricao) {
    var item = C.el('div', { classe: 'verificacao-item aguardando' }, [
      C.el('div', { classe: 'verificacao-nome' }, [
        C.el('span', { texto: nome }),
        C.selo('aguardando', 'ambar'),
      ]),
      C.el('div', { classe: 'verificacao-detalhe', texto: descricao }),
    ]);

    return item;
  }

  function marcarItem(item, ok, detalhe) {
    item.className = 'verificacao-item ' + (ok ? 'ok' : 'falha');
    var seloEl = item.querySelector('.selo');
    if (seloEl) {
      seloEl.className = 'selo ' + (ok ? 'selo-verde' : 'selo-vermelho');
      seloEl.textContent = ok ? 'ok' : 'falha';
    }
    var detalheEl = item.querySelector('.verificacao-detalhe');
    if (detalheEl && detalhe) {
      detalheEl.textContent = detalhe;
    }
  }

  async function verificarRota(item, chamada) {
    var inicio = performance.now();
    try {
      var dados = await chamada();
      var ms = Math.round(performance.now() - inicio);
      marcarItem(item, true, 'HTTP 200 em ' + ms + 'ms, envelope ok:true');
      return { ok: true, dados: dados };
    } catch (e) {
      var ms = Math.round(performance.now() - inicio);
      marcarItem(item, false, e.codigo + ' (' + ms + 'ms): ' + e.mensagem);
      return { ok: false, erro: e };
    }
  }

  async function verificarRejeicao(item, chamada, codigoEsperado, statusEsperado) {
    var inicio = performance.now();
    try {
      var dados = await chamada();
      var ms = Math.round(performance.now() - inicio);
      marcarItem(item, false,
        'DEVERIA ser rejeitado, mas a rota respondeu 200 (' + ms + 'ms). ' +
        'A correcao do RE_MES nao foi aplicada.');
      return { ok: false, dados: dados };
    } catch (e) {
      var ms = Math.round(performance.now() - inicio);
      var acertouCodigo = e.codigo === codigoEsperado;
      var acertouStatus = !statusEsperado || e.status === statusEsperado;

      marcarItem(item, acertouCodigo && acertouStatus,
        'Rejeitado com ' + e.codigo + ' / HTTP ' + e.status +
        ' (' + ms + 'ms) - esperado ' + codigoEsperado + ' / HTTP ' + statusEsperado);

      return { ok: acertouCodigo && acertouStatus, erro: e };
    }
  }

  async function montarTela(container) {
    var cancelado = false;
    var controlador = new AbortController();

    // v2 (01/12/2026) — A TELA PASSOU A EXIGIR SESSÃO ADMIN.
    //
    // As rotas que ela exercita (/api/calculo/*, /api/triagem/resumo,
    // /api/relatorio/lista) passaram a exigir sessão administrativa: eram
    // leituras abertas expondo jornada e backlog de qualquer pessoa que
    // alcançasse a porta. Sem a sessão, cada cartão mostraria 401 e a tela
    // de diagnóstico acusaria "API quebrada" quando o problema seria a
    // ausência de login.
    var sessaoDiag = null;
    try {
      var brutoDiag = sessionStorage.getItem('ponto.sessao.admin');
      sessaoDiag = brutoDiag ? JSON.parse(brutoDiag) : null;
    } catch (e) { sessaoDiag = null; }
    var tokenDiag = (sessaoDiag && sessaoDiag.token) || null;

    if (!tokenDiag) {
      container.appendChild(C.el('h1', { texto: 'Verificacao de contrato' }));
      container.appendChild(C.el('p', {
        classe: 'texto-pequeno',
        texto: 'Esta tela exige sessão administrativa: as rotas que ela ' +
               'verifica não respondem sem login. Entre como administrador ' +
               'e volte a abrir #/verificacao.',
      }));
      return { destruir: function () { /* nada */ } };
    }

    container.appendChild(C.el('h1', { texto: 'Verificacao de contrato' }));
    container.appendChild(C.el('p', {
      classe: 'texto-pequeno',
      texto: 'Diagnostico da ligacao entre o frontend e a API. ' +
             'Cada cartao confirma uma rota real do backend.',
    }));

    // ------------------------------------------------ grupo 1: chamadas reais
    var gradeChamadas = C.el('div', { classe: 'verificacao-grade' });

    var itemCalculo = criarItem('Calculo', 'GET /api/calculo/dia');
    var itemTriagem = criarItem('Triagem', 'GET /api/triagem/resumo');
    var itemRelatorio = criarItem('Relatorio', 'GET /api/relatorio/lista');

    gradeChamadas.appendChild(itemCalculo);
    gradeChamadas.appendChild(itemTriagem);
    gradeChamadas.appendChild(itemRelatorio);

    var corpoChamadas = C.el('div', { classe: 'cartao' }, [
      C.el('h2', { classe: 'cartao-titulo', texto: 'Chamadas reais por grupo' }),
      gradeChamadas,
    ]);

    // ------------------------------------------------ grupo 2: RE_MES
    var gradeReMes = C.el('div', { classe: 'verificacao-grade' });

    var itemMesInvalido = criarItem('RE_MES estrito', 'GET /api/calculo/periodo?mes=2026-13');
    var itemMesValido = criarItem('Mes valido', 'GET /api/calculo/periodo?mes=2026-12');

    gradeReMes.appendChild(itemMesInvalido);
    gradeReMes.appendChild(itemMesValido);

    var corpoReMes = C.el('div', { classe: 'cartao cartao-destaque' }, [
      C.el('h2', { classe: 'cartao-titulo', texto: 'Correcao do RE_MES (Etapa 6)' }),
      C.el('p', {
        classe: 'texto-pequeno',
        texto: 'O mes 13 deve ser rejeitado com HTTP 400. Se responder 200, ' +
               'a correcao do rotas-calculo.js nao foi aplicada.',
      }),
      gradeReMes,
    ]);

    // ------------------------------------------------ saida bruta
    var saida = C.el('pre', { classe: 'retorno', texto: '(aguardando)' });
    var corpoSaida = C.el('div', { classe: 'cartao' }, [
      C.el('h2', { classe: 'cartao-titulo', texto: 'Retorno bruto da ultima chamada' }),
      saida,
    ]);

    // ------------------------------------------------ botao
    var botaoRodar = C.el('button', {
      classe: 'botao',
      texto: 'Rodar verificacao',
      type: 'button',
    });

    var botaoLimpar = C.el('button', {
      classe: 'botao botao-secundario',
      texto: 'Limpar saida',
      type: 'button',
    });

    botaoLimpar.addEventListener('click', function () {
      saida.textContent = '(aguardando)';
    });

    var barra = C.el('div', { classe: 'espaco-entre margem-baixo' }, [
      C.el('span', { classe: 'texto-pequeno', texto: 'Verificacao sob demanda' }),
      C.el('div', { classe: 'espaco-entre' }, [botaoLimpar, botaoRodar]),
    ]);

    container.appendChild(barra);
    container.appendChild(corpoChamadas);
    container.appendChild(corpoReMes);
    container.appendChild(corpoSaida);

    // ------------------------------------------------ execucao
    async function rodar() {
      botaoRodar.disabled = true;
      botaoRodar.textContent = 'Verificando...';

      var hoje = C.hojeIso();
      var mes = C.mesAtual();

      // Grupo calculo
      var r1 = await verificarRota(itemCalculo, function () {
        return Api.calculoDia(COLABORADOR_TESTE, hoje, tokenDiag);
      });
      if (cancelado) return;
      saida.textContent = 'GET /api/calculo/dia\n\n' + JSON.stringify(r1, null, 2).slice(0, 3000);

      // Grupo triagem
      var r2 = await verificarRota(itemTriagem, function () {
        return Api.resumoTriagem(mes, tokenDiag);
      });
      if (cancelado) return;
      saida.textContent = 'GET /api/triagem/resumo\n\n' + JSON.stringify(r2, null, 2).slice(0, 3000);

      // Grupo relatorio
      var r3 = await verificarRota(itemRelatorio, function () {
        return Api.listaRelatorios(mes, null, tokenDiag);
      });
      if (cancelado) return;
      saida.textContent = 'GET /api/relatorio/lista\n\n' + JSON.stringify(r3, null, 2).slice(0, 3000);

      // RE_MES estrito
      var r4 = await verificarRejeicao(itemMesInvalido, function () {
        return Api.calculoPeriodo(COLABORADOR_TESTE, '2026-13', tokenDiag);
      }, 'DADOS_INVALIDOS', 400);
      if (cancelado) return;
      saida.textContent =
        'GET /api/calculo/periodo?mes=2026-13 (deve falhar)\n\n' +
        JSON.stringify(r4, null, 2).slice(0, 3000);

      // Mes valido
      var r5 = await verificarRota(itemMesValido, function () {
        return Api.calculoPeriodo(COLABORADOR_TESTE, '2026-12', tokenDiag);
      });
      if (cancelado) return;

      var todosOk = r1.ok && r2.ok && r3.ok && r4.ok && r5.ok;

      saida.textContent =
        'GET /api/calculo/periodo?mes=2026-12 (deve passar)\n\n' +
        JSON.stringify(r5, null, 2).slice(0, 3000);

      C.toast(
        todosOk ? 'Todas as verificacoes passaram.' : 'Alguma verificacao falhou.',
        todosOk ? 'sucesso' : 'erro'
      );

      botaoRodar.disabled = false;
      botaoRodar.textContent = 'Rodar verificacao';
    }

    botaoRodar.addEventListener('click', rodar);

    // Roda uma vez ao abrir
    rodar();

    return {
      destruir: function () {
        cancelado = true;
        controlador.abort();
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.verificacao = montarTela;

})(window);