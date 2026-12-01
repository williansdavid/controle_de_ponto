// ============================================================================
// Area administrativa inicial, Etapa 9, ajustada na T4
//
// ESTA TELA E UM HUB, NAO UMA TELA DE DADOS.
//
// O login administrativo navega para #/admin quando o papel da conta e
// 'admin'. Esta e a porta de entrada da area.
//
// O QUE ELA FAZ
//
//   1. Valida a sessao administrativa no carregamento.
//   2. Mostra o nome do administrador e um contador de validade da sessao.
//   3. GRADE DE METRICAS (v4): quatro cartoes com os numeros do mes.
//   4. Cartoes de navegacao para as telas da area.
//
// ---------------------------------------------------------------------------
// v5 (01/12/2026, T4) — ACENTUACAO
//
// A tela estava toda sem acento ('Area administrativa', 'Visao geral',
// 'Pendencias abertas', 'Sessao administrativa expirada'), enquanto
// colaboradores.js ja usava acento. Duas telas vizinhas, dois padroes.
// Normalizado nesta versao, junto com dashboard.js, escala.js e o cabecalho
// de colaboradores.js.
//
// NADA DE REGRA MUDOU: guarda de sessao, contador, leitura de colaboradores,
// leitura de resumo e os quatro cartoes seguem identicos.
// ============================================================================
(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  /**
   * Le a sessao administrativa.
   */
  function lerSessaoAdmin() {
    try {
      var bruto = sessionStorage.getItem('ponto.sessao.admin');
      return bruto ? JSON.parse(bruto) : null;
    } catch (e) {
      return null;
    }
  }

  /**
   * Verifica se a sessao admin e valida AGORA.
   */
  function sessaoValida(sessao) {
    if (!sessao || !sessao.token || !sessao.expiraEm) return false;
    var expira = new Date(String(sessao.expiraEm).replace(' ', 'T') + 'Z').getTime();
    return Number.isFinite(expira) && expira > Date.now();
  }

  /**
   * Redireciona ao login, avisando o motivo.
   */
  function voltarAoLogin(motivo) {
    try {
      sessionStorage.removeItem('ponto.sessao.admin');
    } catch (e) { /* ignora */ }
    if (motivo) {
      C.toast(motivo, 'erro');
    }
    if (global.Roteador && typeof global.Roteador.ir === 'function') {
      global.Roteador.ir('login');
    }
  }

  /**
   * Cabecalho da area administrativa.
   */
  function cabecalho(titulo, descricao, acoes) {
    var esquerda = C.el('div', { classe: 'admin-topo-titulo' }, [
      C.el('span', { classe: 'admin-topo-rotulo', texto: 'Área administrativa' }),
      C.el('h1', { texto: titulo }),
      C.el('p', { classe: 'admin-topo-descricao', texto: descricao }),
    ]);
    var direita = C.el('div', { classe: 'admin-topo-acoes' });
    (acoes || []).forEach(function (no) {
      if (no) direita.appendChild(no);
    });
    return C.el('div', { classe: 'admin-topo' }, [esquerda, direita]);
  }

  /**
   * Cartao de metrica da grade superior.
   */
  function cartaoMetrica(opcoes) {
    var caixa = C.el('div', { classe: 'metrica-card' });

    var circulo = C.el('div', {
      classe: 'metrica-icone metrica-icone--' + (opcoes.cor || 'verde'),
      'aria-hidden': 'true',
    });
    var svg = C.icone(opcoes.icone, 17);
    if (svg) circulo.appendChild(svg);
    caixa.appendChild(circulo);

    caixa.appendChild(C.el('span', {
      classe: 'metrica-rotulo',
      texto: opcoes.rotulo,
    }));
    caixa.appendChild(C.el('span', {
      classe: 'metrica-valor' + (opcoes.carregando ? ' metrica-valor--vazio' : ''),
      texto: opcoes.carregando ? '\u2014' : String(opcoes.valor),
    }));
    if (opcoes.delta) {
      caixa.appendChild(C.el('span', {
        classe: 'metrica-delta',
        texto: opcoes.delta,
      }));
    }
    return caixa;
  }

  /**
   * Cartao de navegacao do hub.
   */
  function cartaoHub(opcoes) {
    var filhos = [];

    var caixaIcone = C.el('span', {
      classe: 'admin-hub-icone',
      'aria-hidden': 'true',
    });
    var svg = C.icone(opcoes.icone, 18);
    if (svg) {
      caixaIcone.appendChild(svg);
    } else {
      caixaIcone.textContent = opcoes.glifo || '';
    }
    filhos.push(caixaIcone);

    filhos.push(C.el('h2', { classe: 'admin-hub-titulo', texto: opcoes.titulo }));
    filhos.push(C.el('p', { classe: 'admin-hub-texto', texto: opcoes.texto }));
    if (opcoes.rodape) {
      filhos.push(C.el('span', { classe: 'admin-hub-rodape', texto: opcoes.rodape }));
    }

    return C.el('a', {
      href: '#/' + opcoes.rota,
      classe: 'admin-hub-cartao',
    }, filhos);
  }

  /**
   * Monta a tela.
   */
  function montar(container) {
    var sessao = lerSessaoAdmin();

    // --- guarda de sessao --------------------------------------------------
    if (!sessaoValida(sessao)) {
      voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
      return {
        destruir: function () { /* nada a limpar */ },
      };
    }

    var token = sessao.token;
    var nomeAdmin = sessao.colaborador && sessao.colaborador.nome
      ? sessao.colaborador.nome
      : 'administrador';

    var estado = {
      carregando: true,
      colaboradores: [],
      resumo: null,
      erro: null,
      erroResumo: null,
      contadorSessao: null,
    };

    var area = C.el('div');

    function pintarSessao(segundos) {
      if (!area.firstChild) return;
      var alvo = area.querySelector('.admin-sessao-tempo');
      if (!alvo) return;
      var minutos = Math.floor(segundos / 60);
      var resto = segundos % 60;
      var texto = (minutos > 0 ? minutos + 'min ' : '') + resto + 's';
      alvo.textContent = texto;
      alvo.classList.toggle('alerta', segundos <= 300);
    }

    function iniciarContadorSessao() {
      if (estado.contadorSessao) return;
      var expira = new Date(String(sessao.expiraEm).replace(' ', 'T') + 'Z').getTime();
      var restante = Math.max(0, Math.round((expira - Date.now()) / 1000));
      estado.contadorSessao = setInterval(function () {
        restante -= 1;
        if (restante <= 0) {
          clearInterval(estado.contadorSessao);
          estado.contadorSessao = null;
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        pintarSessao(restante);
      }, 1000);
      pintarSessao(restante);
    }

    // ------------------------------------------------------------ metricas
    function gradeMetricas() {
      var resumo = estado.resumo || {};
      var backlog = resumo.backlog || {};
      var hoje = resumo.dia_corrente || {};
      var porColaborador = backlog.por_colaborador || [];

      var ativos = 0;
      var totalCadastro = estado.colaboradores.length;
      estado.colaboradores.forEach(function (c) {
        if (c && c.ativo) ativos += 1;
      });

      var totalHoje = hoje.total || 0;

      var grade = C.el('div', { classe: 'metricas' });

      grade.appendChild(cartaoMetrica({
        icone: 'documento',
        cor: 'vermelho',
        rotulo: 'Pendências abertas',
        valor: backlog.total || 0,
        delta: totalHoje > 0
          ? '+' + totalHoje + ' hoje'
          : 'Nada novo hoje',
        carregando: estado.carregando,
      }));

      grade.appendChild(cartaoMetrica({
        icone: 'relogio',
        cor: 'ambar',
        rotulo: 'Pendências de hoje',
        valor: totalHoje,
        delta: 'Não somam no backlog',
        carregando: estado.carregando,
      }));

      grade.appendChild(cartaoMetrica({
        icone: 'usuario',
        cor: 'azul',
        rotulo: 'Colaboradores afetados',
        valor: porColaborador.length,
        delta: 'Com pendência no mês',
        carregando: estado.carregando,
      }));

      grade.appendChild(cartaoMetrica({
        icone: 'check-circulo',
        cor: 'verde',
        rotulo: 'Colaboradores ativos',
        valor: ativos,
        delta: totalCadastro + ' no cadastro',
        carregando: estado.carregando,
      }));

      return grade;
    }

    // ---------------------------------------------------------------- hub
    function gradeHub() {
      var grade = C.el('div', { classe: 'admin-hub-grade' });

      grade.appendChild(cartaoHub({
        rota: 'dashboard',
        icone: 'grafico',
        titulo: 'Painel de pendências',
        texto: 'Quantas pendências estão em aberto no mês e quem está afetado.',
        rodape: 'Leitura. As decisões ficam na triagem',
      }));

      grade.appendChild(cartaoHub({
        rota: 'triagem',
        icone: 'check-circulo',
        titulo: 'Triagem',
        texto: 'Decidir pendências, reverter decisão e cadastrar feriado por data.',
        rodape: 'Decisão, reversão e feriado',
      }));

      grade.appendChild(cartaoHub({
        rota: 'colaboradores',
        icone: 'usuario',
        titulo: 'Colaboradores',
        texto: 'Cadastrar, editar e desativar colaboradores. Definir papel de acesso e trocar senha.',
        rodape: estado.colaboradores.length > 0
          ? estado.colaboradores.length + ' colaborador' +
            (estado.colaboradores.length === 1 ? '' : 'es')
          : null,
      }));

      grade.appendChild(cartaoHub({
        rota: 'escala',
        icone: 'calendario',
        titulo: 'Escalas',
        texto: 'Consultar vigência por colaborador, criar vigência nova e exceção pontual por data.',
        rodape: 'Resolução por data com precedência de exceção',
      }));

      return grade;
    }

    // ---------------------------------------------------------- renderizar
    function renderizar() {
      C.limpar(area);

      var novoColaborador = C.el('a', {
        href: '#/colaboradores',
        classe: 'botao',
      }, [
        C.icone('mais', 16),
        C.el('span', { texto: 'Novo colaborador' }),
      ]);

      area.appendChild(cabecalho(
        'Visão geral',
        'Área restrita. As telas de painel, triagem, colaborador e escala ficam nos cartões abaixo.',
        [novoColaborador]
      ));

      area.appendChild(C.navAdmin('admin', {
        contagens: { colaboradores: estado.colaboradores.length },
      }));

      area.appendChild(gradeMetricas());
      area.appendChild(gradeHub());

      if (estado.erro) {
        area.appendChild(C.aviso(
          'alerta',
          'Não foi possível carregar os colaboradores',
          estado.erro
        ));
      }
      if (estado.erroResumo) {
        area.appendChild(C.aviso(
          'alerta',
          'Não foi possível carregar os números do mês',
          estado.erroResumo
        ));
      }

      // --- bloco de sessao --------------------------------------------------
      var sessaoBloco = C.el('div', { classe: 'admin-sessao' });
      sessaoBloco.appendChild(C.el('span', { texto: nomeAdmin + ' \u00b7 ' }));
      sessaoBloco.appendChild(C.el('span', { classe: 'admin-sessao-tempo', texto: '--' }));

      var rodape = C.el('div', { classe: 'espaco-entre margem-topo' }, [
        sessaoBloco,
        C.el('a', {
          href: '#/login',
          classe: 'botao botao-secundario',
          texto: 'Sair',
        }),
      ]);
      area.appendChild(rodape);
    }

    renderizar();

    // --- carrega os numeros ------------------------------------------------
    (async function carregar() {
      try {
        var dados = await Api.requisitar('/api/colaboradores', { token: token });
        estado.colaboradores = (dados && dados.colaboradores) || [];
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao ler os colaboradores.';
      }

      try {
        var resumo = await Api.resumoTriagem(C.mesAtual(), token);
        estado.resumo = resumo || null;
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erroResumo = e.mensagem || 'Falha ao ler o resumo do mês.';
      }

      estado.carregando = false;
      renderizar();
      iniciarContadorSessao();
    })();

    container.appendChild(area);

    return {
      destruir: function () {
        if (estado.contadorSessao) {
          clearInterval(estado.contadorSessao);
          estado.contadorSessao = null;
        }
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.admin = montar;
})(window);