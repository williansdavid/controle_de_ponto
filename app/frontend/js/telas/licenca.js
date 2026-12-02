// ============================================================================
// Aviso de licenca bloqueada — tela e faixa
//
// DOIS MODOS DE USO
//
//   1. Tela cheia (TelasLicenca.aviso): quando o login administrativo devolve
//      402. A pessoa precisa entender o que aconteceu e ter o que fazer.
//
//   2. Faixa no topo (TelasLicenca.faixa): enquanto a licenca esta' negada mas
//      o sistema continua utilizavel por outro caminho.
//
// ---------------------------------------------------------------------------
// O BOTAO "CONSULTAR AGORA"
//
// O sistema guarda a resposta do servidor por 24h. Sem este botao, o cliente
// que instalou antes do CNPJ ser cadastrado ficaria bloqueado ate' o dia
// seguinte, lendo que o problema e' dele, quando ja' foi resolvido pelo
// fornecedor. Foi o que o dono relatou no teste.
//
// O botao forca consulta nova (POST /api/licenca/consultar) e, se liberar,
// recarrega a tela — a pessoa nao precisa sair e entrar de novo.
// ============================================================================

(function (global) {
  'use strict';

  var C = global.Componentes;
  var Api = global.Api;

  function el(tag, attrs, filhos) {
    return C.el(tag, attrs, filhos);
  }

  // ==========================================================================
  // CONTADOR DO INTERVALO MINIMO
  //
  // DEFEITO RELATADO (02/12/2026): "o contador do relogio de tempo em aguarde
  // para consultar de novo fica parado no clique".
  //
  // O servidor recusa consulta dentro de 60s e devolve esperarSegundos. O front
  // escrevia o texto UMA VEZ ("Aguarde 43 segundo(s)...") e nao tinha relogio
  // algum — o numero nunca mudava, e o botao voltava a ficar clicavel antes da
  // hora, para tomar 429 de novo. Parecia travado porque era texto estatico
  // fingindo de contador.
  //
  // Aqui o contador e' de verdade: um setInterval de 1s que decrementa ate' 0,
  // desabilita o botao enquanto espera e reabilita ao terminar. O horario-alvo
  // vem do relogio do SERVIDOR (esperarSegundos), nunca de um Date.now() local
  // deslocado.
  // ==========================================================================
  function criarContador(botao, aoTerminar) {
    var timer = null;
    var rotuloOriginal = botao ? botao.textContent : '';

    function parar() {
      if (timer) { global.clearInterval(timer); timer = null; }
    }

    function iniciar(segundos) {
      parar();
      if (!botao || !(segundos > 0)) { if (typeof aoTerminar === 'function') aoTerminar(); return; }

      var restantes = Math.ceil(segundos);
      botao.disabled = true;

      function pintar() {
        botao.textContent = 'Aguarde ' + restantes + 's';
      }
      pintar();

      timer = global.setInterval(function () {
        restantes -= 1;
        if (restantes <= 0) {
          parar();
          botao.disabled = false;
          botao.textContent = rotuloOriginal || 'Consultar agora';
          if (typeof aoTerminar === 'function') aoTerminar();
          return;
        }
        pintar();
      }, 1000);
    }

    // ativo() e' o que impede o finally de reabilitar o botao no meio da
    // contagem — foi o bug do "botao clicavel antes da hora".
    function ativo() { return timer !== null; }

    return { iniciar: iniciar, parar: parar, ativo: ativo };
  }


  /**
   * Tela cheia de bloqueio.
   *
   * @param {object} opcoes
   *   estado     'bloqueado' | 'desconhecido' | 'sem_chave' | 'offline'
   *   mensagem   texto vindo do servidor
   *   motivo     motivo informado pelo fornecedor (ex.: "Mensalidade em aberto")
   *   aoLiberar  chamada quando a consulta liberar a licenca
   *   aoVoltar   chamada para voltar ao login
   */
  function aviso(opcoes) {
    var o = opcoes || {};
    var estado = o.estado || 'bloqueado';

    var conteudo = el('div', { class: 'licenca-caixa' }, [
      el('div', { class: 'licenca-icone', 'aria-hidden': 'true' }, ['!']),

      el('h1', { class: 'licenca-titulo' }, [
        estado === 'offline'
          ? 'Não foi possível confirmar a licença'
          : 'Este sistema precisa de liberação',
      ]),

      el('p', { class: 'licenca-texto' }, [o.mensagem || '']),

      // Motivo informado pelo fornecedor: e' a unica parte que muda por
      // cliente, entao ganha destaque proprio.
      o.motivo
        ? el('p', { class: 'licenca-motivo' }, ['Motivo: ' + o.motivo])
        : null,

      // A frase que mais importa para quem esta' no balcao e pensa que o
      // sistema parou. Fica em destaque, nao em letra miuda.
      el('div', { class: 'licenca-ponto-ok' }, [
        el('strong', {}, ['A marcação de ponto continua funcionando normalmente.']),
        el('span', {}, ['Só a área administrativa fica indisponível até a liberação.']),
      ]),

      el('div', { class: 'licenca-acoes' }, [
        el('button', {
          type: 'button',
          class: 'licenca-botao licenca-botao--principal',
          id: 'licenca-consultar',
        }, ['Consultar agora']),

        el('button', {
          type: 'button',
          class: 'licenca-botao',
          id: 'licenca-voltar',
        }, ['Voltar ao login']),
      ]),

      el('p', { class: 'licenca-ajuda', id: 'licenca-status', role: 'status', 'aria-live': 'polite' }, [
        'Já cadastrou o CNPJ no servidor? Use "Consultar agora" para conferir sem esperar.',
      ]),
    ]);

    var raiz = el('div', { class: 'licenca-tela' }, [conteudo]);

    // --- acoes -------------------------------------------------------------
    var botao = raiz.querySelector('#licenca-consultar');
    var status = raiz.querySelector('#licenca-status');
    var voltar = raiz.querySelector('#licenca-voltar');

    var consultando = false;

    // O contador devolve o rotulo original ao terminar, entao precisa nascer
    // depois que o texto do botao ja' e' "Consultar agora".
    var contador = criarContador(botao);

    botao.addEventListener('click', async function () {
      if (consultando) return;
      consultando = true;

      botao.disabled = true;
      botao.textContent = 'Consultando...';
      status.textContent = 'Falando com o servidor de licença...';

      try {
        var r = await Api.consultarLicenca();

        if (r && r.bloqueia === false) {
          status.textContent = 'Licença liberada. Entrando...';
          botao.textContent = 'Liberada';
          if (typeof o.aoLiberar === 'function') {
            o.aoLiberar(r);
          } else {
            global.location.reload();
          }
          return;
        }

        // Continua bloqueado: explica exatamente o estado.
        if (r && r.estado === 'desconhecido') {
          status.textContent =
            'Este CNPJ ainda não está cadastrado no servidor. Confira o número ' +
            'com o fornecedor do sistema.';
        } else if (r && r.estado === 'bloqueado') {
          status.textContent = r.motivo
            ? 'Continua bloqueado: ' + r.motivo
            : 'Continua bloqueado. Procure o fornecedor do sistema.';
        } else if (r && r.estado === 'offline') {
          status.textContent =
            'Sem conexão com o servidor de licença agora. Tente de novo em instantes.';
        } else {
          status.textContent = (r && r.mensagem) || 'Continua bloqueado.';
        }
      } catch (e) {
        if (e && e.codigo === 'AGUARDE') {
          // O servidor diz quantos segundos faltam. Usar esse numero (e nao
          // uma mensagem parada) e' o que conserta o "contador parado".
          var faltam = Number(e.esperarSegundos) || 0;
          status.textContent = faltam > 0
            ? 'Aguarde ' + faltam + ' segundo(s) antes de consultar de novo.'
            : (e.mensagem || 'Aguarde antes de consultar de novo.');
          consultando = false;
          if (faltam > 0) {
            botao.disabled = false;
            contador.iniciar(faltam);
          }
          return;
        } else {
          status.textContent =
            'Não foi possível consultar agora. O sistema continua funcionando; ' +
            'tente de novo em instantes.';
        }
      } finally {
        consultando = false;
        // Nao reabilitar se o contador esta' rodando: e' justamente ele que
        // controla o botao durante a espera.
        if (!contador.ativo()) {
          botao.disabled = false;
          if (botao.textContent === 'Consultando...') {
            botao.textContent = 'Consultar agora';
          }
        }
      }
    });

    if (voltar) {
      voltar.addEventListener('click', function () {
        if (typeof o.aoVoltar === 'function') o.aoVoltar();
        else global.location.reload();
      });
    }

    // Foco no botao principal: quem esta' bloqueado precisa da acao, nao de
    // leitura. Tambem da' alvo imediato para quem usa teclado.
    setTimeout(function () {
      try { botao.focus(); } catch (_) { /* sem foco */ }
    }, 50);

    return raiz;
  }

  /**
   * Faixa fina para o topo, quando a licenca esta' negada mas a tela abriu
   * por outro caminho. Devolve null quando nao ha' nada a avisar.
   */
  function faixa(estadoLicenca, aoLiberar) {
    if (!estadoLicenca || !estadoLicenca.bloqueia) return null;

    var texto = estadoLicenca.mensagem || 'Licença do sistema pendente.';

    var raiz = el('div', { class: 'licenca-faixa', role: 'alert' }, [
      el('span', { class: 'licenca-faixa-texto' }, [texto]),
      el('button', {
        type: 'button',
        class: 'licenca-faixa-botao',
        id: 'licenca-faixa-consultar',
      }, ['Consultar agora']),
    ]);

    var botao = raiz.querySelector('#licenca-faixa-consultar');
    var contador = criarContador(botao);

    botao.addEventListener('click', async function () {
      if (contador.ativo()) return;
      botao.disabled = true;
      botao.textContent = 'Consultando...';
      try {
        var r = await Api.consultarLicenca();
        if (r && r.bloqueia === false) {
          if (typeof aoLiberar === 'function') aoLiberar(r);
          else global.location.reload();
          return;
        }
        botao.textContent = 'Ainda bloqueado';
        raiz.querySelector('.licenca-faixa-texto').textContent =
          (r && r.mensagem) || texto;
        contador.iniciar(3);
      } catch (e) {
        // Mesmo tratamento da tela cheia: a faixa tambem recebia 429 e
        // voltava clicavel em 3s fixos, antes da hora.
        if (e && e.codigo === 'AGUARDE') {
          var faltam = Number(e.esperarSegundos) || 0;
          raiz.querySelector('.licenca-faixa-texto').textContent =
            faltam > 0
              ? 'Aguarde ' + faltam + ' segundo(s) antes de consultar de novo.'
              : (e.mensagem || texto);
          if (faltam > 0) { botao.disabled = false; contador.iniciar(faltam); return; }
        }
        botao.textContent = 'Tentar de novo';
      } finally {
        if (!contador.ativo()) setTimeout(function () { botao.disabled = false; }, 3000);
      }
    });

    return raiz;
  }

  global.TelasLicenca = { aviso: aviso, faixa: faixa };
})(window);
