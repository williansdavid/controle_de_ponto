// ============================================================================
// Roteador de telas por hash de URL
//
// Cada tela e um modulo registrado com um nome e uma funcao de render.
// A funcao recebe o container e os parametros extraidos da rota.
//
// Formato: #/nome-da-tela  ou  #/nome-da-tela?chave=valor
//
// Por que hash e nao History API: o backend serve arquivos estaticos e nao
// faz fallback de rota. Com hash, um F5 em #/dashboard recarrega a mesma
// coisa, sem 404. History API exigiria configurar fallback no servidor,
// que esta fora do escopo da Etapa 6.
//
// CICLO DE VIDA: cada tela pode expor uma funcao 'destruir' no objeto de
// retorno. Ela e chamada antes de trocar de tela, para cancelar timers e
// fetches em andamento. Sem isso, um polling continua rodando depois de
// sair da tela.
//
// PADRAO: IIFE que expoe window.Roteador. O frontend nao usa modulo ES
// nem bundler — os scripts carregam na ordem do index.html e conversam
// por variavel global. Isso e deliberado: sem build, sem node_modules.
// ============================================================================

(function (global) {
  'use strict';

  var telas = {};
  var telaAtual = null;
  var container = null;

  /**
   * Registra uma tela.
   * definir: function(container, params) -> { destruir?: function }
   */
  function registrar(nome, definir) {
    telas[nome] = definir;
  }

  /**
   * Le a rota atual do hash.
   * "#/dashboard?mes=2026-11" -> { nome: 'dashboard', params: { mes: '2026-11' } }
   */
  function lerRota() {
    var bruto = (global.location.hash || '').replace(/^#\/?/, '');

    if (!bruto) {
      return { nome: 'inicio', params: {} };
    }

    var partes = bruto.split('?');
    var nome = partes[0];
    var params = {};

    if (partes[1]) {
      partes[1].split('&').forEach(function (par) {
        if (!par) return;
        var kv = par.split('=');
        params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
      });
    }

    return { nome: nome, params: params };
  }

  /**
   * Navega para uma tela. Muda o hash, que dispara render.
   */
  function ir(nome, params) {
    var query = '';

    if (params && Object.keys(params).length > 0) {
      query = '?' + Object.keys(params)
        .filter(function (k) {
          return params[k] !== null && params[k] !== undefined;
        })
        .map(function (k) {
          return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]);
        })
        .join('&');
    }

    var novo = '#/' + nome + query;

    if (global.location.hash === novo) {
      render();
    } else {
      global.location.hash = novo;
    }
  }

  /**
   * Renderiza a tela da rota atual.
   */
  async function render() {
    var rota = lerRota();

    // Destroi a tela anterior, se ela pediu limpeza
    if (telaAtual && typeof telaAtual.destruir === 'function') {
      try {
        telaAtual.destruir();
      } catch (e) {
        console.error('[roteador] falha ao destruir tela anterior:', e);
      }
    }
    telaAtual = null;

    if (!container) {
      container = document.getElementById('conteudo');
    }
    if (!container) return;

    var definir = telas[rota.nome];

    // Tela desconhecida cai na inicial
    if (!definir) {
      if (rota.nome !== 'inicio') {
        ir('inicio');
        return;
      }
      if (!telas.inicio) {
        container.textContent = 'Tela nao encontrada: ' + rota.nome;
        return;
      }
      definir = telas.inicio;
    }

    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }

    try {
      telaAtual = (await definir(container, rota.params)) || {};
    } catch (e) {
      console.error('[roteador] falha ao renderizar ' + rota.nome + ':', e);
      var Componentes = global.Componentes;
      if (Componentes) {
        container.appendChild(
          Componentes.aviso(
            'erro',
            'Falha ao abrir a tela',
            e && e.message ? e.message : 'Erro desconhecido.'
          )
        );
      } else {
        container.textContent = 'Falha ao abrir a tela: ' +
          (e && e.message ? e.message : 'erro desconhecido');
      }
    }

    global.scrollTo(0, 0);
  }

  /**
   * Liga o roteador ao hash da URL.
   */
  function iniciar(nomeInicial) {
    global.addEventListener('hashchange', render);

    if (!global.location.hash && nomeInicial) {
      global.location.hash = '#/' + nomeInicial;
    } else {
      render();
    }
  }

  /**
   * Lista as telas registradas.
   */
  function listar() {
    return Object.keys(telas);
  }

  global.Roteador = {
    registrar: registrar,
    ir: ir,
    iniciar: iniciar,
    render: render,
    lerRota: lerRota,
    listar: listar,
  };

})(window);