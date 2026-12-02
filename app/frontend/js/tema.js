// ============================================================================
// Tema claro / escuro
//
// PEDIDO DO DONO: "monte um css para poder escolher modo white ou dark".
//
// ---------------------------------------------------------------------------
// AS TRES DECISOES QUE IMPORTAM
// ---------------------------------------------------------------------------
//
// 1. O ATRIBUTO VAI NO <html>, NAO NO <body>, E ANTES DO PRIMEIRO PAINT.
//    Se o tema fosse aplicado no DOMContentLoaded, a pagina apareceria clara
//    e viraria escura na frente do usuario (FOUC — flash of unstyled content).
//    Por isso tema.js e' carregado no <head>, SEM defer, e aplica o atributo
//    na primeira linha executavel. O CSS ja' esta' pronto para os dois valores.
//
// 2. TRES ESTADOS, NAO DOIS: 'claro', 'escuro' e AUSENTE (nunca escolheu).
//    Ausente = segue o sistema operacional. Se eu gravasse "claro" por padrao,
//    quem usa Windows no modo escuro abriria o sistema no claro sem entender.
//
// 3. A ESCOLHA E' DO USUARIO E FICA GRAVADA. Preferencia de leitura nao e'
//    configuracao do sistema: quem escolheu escuro nao quer que a proxima
//    sessao decida por ele.
//
// ---------------------------------------------------------------------------
// ONDE A ESCOLHA E' GRAVADA: localStorage, NAO O BANCO
// ---------------------------------------------------------------------------
// Tema e' preferencia de DISPOSITIVO, nao do colaborador. O mesmo usuario no
// balcao (tela grande, sala clara) e no celular pode querer temas diferentes.
// Gravar no banco exigiria coluna nova, migration e uma rota — para uma
// preferencia que o navegador guarda de graca e sem rede.
// ============================================================================

(function (global) {
  'use strict';

  var CHAVE = 'ponto.tema';
  var VALORES = ['claro', 'escuro'];

  // -------------------------------------------------------------- leitura
  function lerGravado() {
    try {
      var v = global.localStorage.getItem(CHAVE);
      return VALORES.indexOf(v) === -1 ? null : v;
    } catch (_) {
      // localStorage bloqueado (modo privado antigo, politica do navegador):
      // seguir sem gravar e' melhor do que quebrar a tela.
      return null;
    }
  }

  function gravar(valor) {
    try {
      global.localStorage.setItem(CHAVE, valor);
    } catch (_) { /* sem persistencia; o tema vale nesta sessao */ }
  }

  /** O que o sistema operacional pede. */
  function prefereEscuro() {
    try {
      return Boolean(
        global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches
      );
    } catch (_) {
      return false;
    }
  }

  /** Tema que deve estar ativo agora. */
  function atual() {
    var raiz = document.documentElement;
    var aplicado = raiz.getAttribute('data-tema');
    if (VALORES.indexOf(aplicado) !== -1) return aplicado;
    return prefereEscuro() ? 'escuro' : 'claro';
  }

  /** Aplica no <html>. Sem atributo = segue o sistema. */
  function aplicar(tema, animar) {
    var raiz = document.documentElement;

    if (animar) {
      raiz.classList.add('tema-animando');
      global.setTimeout(function () {
        raiz.classList.remove('tema-animando');
      }, 250);
    }

    raiz.setAttribute('data-tema', tema);

    // O navegador usa color-scheme para pintar barra de rolagem, campo de
    // data e o fundo do canvas antes do CSS. Sem isso, o escuro fica com
    // barra de rolagem branca.
    raiz.style.colorScheme = tema === 'escuro' ? 'dark' : 'light';

    atualizarBotoes(tema);
    return tema;
  }

  function alternar() {
    var novo = atual() === 'escuro' ? 'claro' : 'escuro';
    gravar(novo);
    aplicar(novo, true);
    return novo;
  }

  // ------------------------------------------------------------- controles
  var SELETOR = '.botao-tema, [data-acao="alternar-tema"]';

  function atualizarBotoes(tema) {
    var botoes = document.querySelectorAll(SELETOR);
    for (var i = 0; i < botoes.length; i++) {
      var b = botoes[i];
      var destino = tema === 'escuro' ? 'claro' : 'escuro';
      b.setAttribute(
        'aria-label',
        destino === 'escuro' ? 'Mudar para o tema escuro' : 'Mudar para o tema claro'
      );
      b.setAttribute('title', destino === 'escuro' ? 'Modo escuro' : 'Modo claro');
      b.setAttribute('aria-pressed', tema === 'escuro' ? 'true' : 'false');
    }
  }

  function ligarBotoes() {
    document.addEventListener('click', function (ev) {
      var alvo = ev.target;
      while (alvo && alvo !== document) {
        if (alvo.matches && alvo.matches(SELETOR)) {
          ev.preventDefault();
          alternar();
          return;
        }
        alvo = alvo.parentNode;
      }
    });

    atualizarBotoes(atual());
  }

  // --------------------------------------------------------- API publica
  var Tema = {
    CHAVE: CHAVE,
    atual: atual,
    aplicar: aplicar,
    alternar: alternar,
    prefereEscuro: prefereEscuro,
    atualizarBotoes: atualizarBotoes,

    /**
     * Cria o botao pronto, para qualquer barra de topo usar.
     * SVG inline: sem icone de fonte, sem requisicao extra, sem flash de
     * icone ausente.
     */
    criarBotao: function () {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'botao-tema';
      b.setAttribute('data-acao', 'alternar-tema');
      b.setAttribute('aria-label', 'Alternar tema');
      b.innerHTML =
        // lua (visivel no claro)
        '<svg class="icone-lua" viewBox="0 0 24 24" fill="none" ' +
        'stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
        'stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>' +
        // sol (visivel no escuro)
        '<svg class="icone-sol" viewBox="0 0 24 24" fill="none" ' +
        'stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
        'stroke-linejoin="round" aria-hidden="true">' +
        '<circle cx="12" cy="12" r="4"/>' +
        '<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41' +
        'M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
      return b;
    },

    /** Injeta o botao num container (barra do topo). */
    montarEm: function (container) {
      if (!container) return null;
      if (container.querySelector('.botao-tema')) return container.querySelector('.botao-tema');
      var b = Tema.criarBotao();
      container.appendChild(b);
      atualizarBotoes(atual());
      return b;
    },

    /**
     * Botao FLUTUANTE, para as telas em que a barra do topo nao existe.
     *
     * DEFEITO MEDIDO em 02/12/2026: o botao era montado so' no
     * #topo-direita, e o modo-login esconde a barra inteira. Resultado: nas
     * telas de login, marcacao e aviso de licenca — justamente onde a pessoa
     * ainda nao tem sessao — nao havia como trocar de tema.
     *
     * Fica no canto superior direito, fixo, com z-index abaixo do modal e
     * acima do conteudo. Criado uma vez; se o container da barra aparecer
     * depois, o flutuante continua valido (o de barra tem precedencia visual
     * porque esta' dentro do fluxo).
     */
    montarFlutuante: function () {
      if (document.getElementById('tema-flutuante')) return null;

      var host = document.createElement('div');
      host.id = 'tema-flutuante';
      host.className = 'tema-flutuante';
      host.appendChild(Tema.criarBotao());
      document.body.appendChild(host);
      atualizarBotoes(atual());
      return host;
    },

    /** Decide onde montar, conforme a tela. */
    sincronizar: function () {
      // A BARRA OCULTA CONTA COMO AUSENTE.
      //
      // DEFEITO MEDIDO: app.js monta o botao dentro de #topo-direita mesmo
      // na tela de login, mas body.modo-login esconde .topo inteiro. Testar
      // so' a existencia do elemento dizia "ja' tem botao" e nenhum botao
      // visivel aparecia. offsetParent === null e' o que distingue
      // "existe" de "esta' na tela".
      var noTopo = document.querySelector('#topo-direita .botao-tema');
      var visivel = Boolean(noTopo && noTopo.offsetParent !== null);
      var flutuante = document.getElementById('tema-flutuante');

      if (visivel && flutuante) {
        flutuante.parentNode.removeChild(flutuante);
        return;
      }
      if (!visivel && !flutuante) {
        Tema.montarFlutuante();
      }
    },
  };

  // --------------------------------------------------- aplicacao imediata
  // ESTA LINHA E' O QUE EVITA O FLASH. O atributo e' definido antes de o
  // navegador pintar qualquer pixel, porque este arquivo esta' no <head>.
  aplicar(lerGravado() || (prefereEscuro() ? 'escuro' : 'claro'), false);

  // Se o usuario NUNCA escolheu, acompanha mudanca do sistema em tempo real
  // (Windows agenda troca automatica claro/escuro ao anoitecer).
  try {
    var mq = global.matchMedia('(prefers-color-scheme: dark)');
    var aoMudarSistema = function () {
      if (lerGravado()) return;      // escolha explicita manda
      aplicar(prefereEscuro() ? 'escuro' : 'claro', true);
    };
    if (mq.addEventListener) mq.addEventListener('change', aoMudarSistema);
    else if (mq.addListener) mq.addListener(aoMudarSistema);
  } catch (_) { /* sem matchMedia: fica no tema aplicado */ }

  function iniciar() {
    ligarBotoes();
    Tema.sincronizar();

    // A barra do topo e' remontada a cada navegacao (app.js montarTopo) e o
    // modo-login mostra/esconde conforme a tela. Observar o body e' mais
    // confiavel do que cacar cada ponto que muda a tela — e nao depende de
    // nenhuma tela lembrar de chamar a troca de tema.
    if (global.MutationObserver) {
      var agendado = null;
      var observador = new MutationObserver(function () {
        if (agendado) return;
        agendado = global.setTimeout(function () {
          agendado = null;
          Tema.sincronizar();
          atualizarBotoes(atual());
        }, 60);
      });
      observador.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }

  global.Tema = Tema;
})(window);
