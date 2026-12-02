// ============================================================================
// Tela de login — Etapa 7, ajustada na Etapa 8, 8.5, 16 e T3.1
//
// v8 (27/11/2026, T3.1 — MANUAL DO COLABORADOR NA TELA DE LOGIN)
//
// 1. O LINK "Diagnostico do sistema" SAIU DO RODAPE.
//    Ele apontava para #/verificacao, que e ferramenta de TI. Para o
//    colaborador, era uma porta de saida do fluxo: quem clicava ali saia da
//    identificacao e nao sabia voltar. Com o manual entrando no mesmo rodape,
//    os dois brigariam pelo mesmo espaco, e um deles e ruido.
//
// 2. ENTROU O LINK "Manual e duvidas", QUE ABRE /manual.html EM JANELA NOVA.
//    - target="_blank" com rel="noopener": abre em nova janela sem entregar
//      window.opener a pagina aberta.
//    - E uma ancora, nao um botao com window.open: o navegador trata nova
//      janela nativamente, e o clique com Ctrl ou com o botao do meio
//      continua funcionando como o usuario espera.
//    - A classe e 'login-link-verificacao', a MESMA que o link anterior usava.
//      Reaproveitar a classe existente evita mexer no login.css e garante que
//      o link nasce com o estilo certo no rodape.
//
// 3. A PAGINA PRECISA SER PUBLICA.
//    /manual.html nao pode exigir sessao: o colaborador abre o manual
//    justamente quando ainda nao conseguiu entrar. Por isso ela nao tem
//    nenhuma chamada a API e nenhum dado de colaborador. E o que permite o
//    link funcionar antes do login.
//
// 4. O RESTO NAO MUDOU. Nem uma linha de logica. A tentativa administrativa
//    primeiro, o fallback para o balcao com a mesma credencial, o contador de
//    bloqueio, o contador de sessao, o modo-login, o boot que reaproveita
//    sessao existente: tudo igual a v7.
//
// ---------------------------------------------------------------------------
// v7 (06/11/2026, Etapa 8.5 — item de login administrativo)
//
// A tela passou a distinguir o destino conforme o PAPEL da conta:
//
//   papel admin        -> #/admin   (area administrativa, sessao de 30 min)
//   papel colaborador  -> #/marcacao (balcao, sessao de 25 s)
//
// COMO A TELA DECIDE
//
// O usuario digita usuario e senha uma unica vez. A tela tenta primeiro o
// login ADMINISTRATIVO:
//
//   - 200: sessao admin criada. Guarda em 'ponto.sessao.admin' e navega
//          para #/admin.
//   - 403 SEM_PERMISSAO_ADMIN: a senha esta certa, mas a conta e de
//          colaborador. Cai no login de balcao com a MESMA senha, sem pedir
//          para digitar de novo.
//   - 401 CREDENCIAIS_INVALIDAS: tenta o login de balcao (a conta pode
//          existir la). Se tambem falhar, mostra a mensagem generica.
//   - 429 BLOQUEADO: mostra o contador, sem tentar o segundo caminho.
//
// POR QUE TENTAR ADMIN PRIMEIRO: o login administrativo valida o papel no
// servidor. Tentar balcao primeiro criaria sessao de 25 s que expiraria no
// meio da area administrativa, e o usuario veria "sessao expirada" sem
// motivo aparente.
//
// CUSTO DECLARADO: uma tentativa de login admin com senha errada conta no
// rate limit administrativo. Tentar 5 vezes com senha errada bloqueia o
// login admin por 60 s. Nao bloqueia o balcao, porque os contadores sao
// separados por prefixo.
//
// O RESTO NAO MUDOU: marca, contador de bloqueio, contador de sessao,
// mensagem generica de credencial, modo-login (tela cheia).
// ============================================================================
(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  var CHAVE_SESSAO = 'ponto.sessao';
  var CHAVE_SESSAO_ADMIN = 'ponto.sessao.admin';
  var CLASSE_MODO = 'modo-login';

  // Caminho do manual do colaborador. Relativo a raiz do frontend: o arquivo
  // fica em app/frontend/manual.html.
  var CAMINHO_MANUAL = '/manual.html';

  function guardarSessao(dados) {
    try {
      sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(dados));
    } catch (e) {
      console.warn('[login] nao foi possivel guardar a sessao:', e);
    }
  }

  function lerSessao() {
    try {
      var bruto = sessionStorage.getItem(CHAVE_SESSAO);
      return bruto ? JSON.parse(bruto) : null;
    } catch (e) {
      return null;
    }
  }

  function apagarSessao() {
    try {
      sessionStorage.removeItem(CHAVE_SESSAO);
    } catch (e) { /* ignora */ }
  }

  function guardarSessaoAdmin(dados) {
    try {
      sessionStorage.setItem(CHAVE_SESSAO_ADMIN, JSON.stringify(dados));
    } catch (e) {
      console.warn('[login] nao foi possivel guardar a sessao admin:', e);
    }
  }

  function lerSessaoAdmin() {
    try {
      var bruto = sessionStorage.getItem(CHAVE_SESSAO_ADMIN);
      return bruto ? JSON.parse(bruto) : null;
    } catch (e) {
      return null;
    }
  }

  function apagarSessaoAdmin() {
    try {
      sessionStorage.removeItem(CHAVE_SESSAO_ADMIN);
    } catch (e) { /* ignora */ }
  }

  /**
   * Contador decrescente. { elemento, iniciar, parar }
   */
  function criarContador(segundosIniciais, opcoes) {
    var config = opcoes || {};
    var restante = segundosIniciais;
    var intervalo = null;
    var encerrado = false;
    var area = C.el('div', { classe: 'contador-sessao' });
    var texto = C.el('span', { classe: 'contador-texto' });
    var barra = C.el('div', { classe: 'contador-barra' });
    var preenchimento = C.el('div', { classe: 'contador-preenchimento' });
    barra.appendChild(preenchimento);
    area.appendChild(texto);
    area.appendChild(barra);

    function formatar() {
      if (config.rotulo) return config.rotulo(restante);
      return 'Sessao valida por ' + restante + 's';
    }

    function pintar() {
      texto.textContent = formatar();
      var pct = segundosIniciais > 0 ? (restante / segundosIniciais) * 100 : 0;
      preenchimento.style.width = Math.max(0, Math.min(100, pct)) + '%';
      area.classList.remove('contador-alerta', 'contador-critico');
      if (restante <= 5) {
        area.classList.add('contador-critico');
      } else if (restante <= 10) {
        area.classList.add('contador-alerta');
      }
    }

    function parar() {
      if (intervalo) {
        clearInterval(intervalo);
        intervalo = null;
      }
    }

    function iniciar() {
      parar();
      encerrado = false;
      pintar();
      intervalo = setInterval(function () {
        restante -= 1;
        if (restante <= 0) {
          restante = 0;
          parar();
          pintar();
          if (!encerrado) {
            encerrado = true;
            if (config.aoExpirar) config.aoExpirar();
          }
          return;
        }
        pintar();
      }, 1000);
    }

    return { elemento: area, iniciar: iniciar, parar: parar };
  }

  function criarSimboloMarca() {
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('aria-hidden', 'true');
    var caminho = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    caminho.setAttribute('d', 'M12 3.2 20.4 12 12 20.8 3.6 12Z');
    caminho.setAttribute('stroke', '#ffffff');
    caminho.setAttribute('stroke-width', '2');
    caminho.setAttribute('stroke-linejoin', 'round');
    var ponto = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ponto.setAttribute('cx', '12');
    ponto.setAttribute('cy', '12');
    ponto.setAttribute('r', '2.1');
    ponto.setAttribute('fill', '#ffffff');
    svg.appendChild(caminho);
    svg.appendChild(ponto);
    return svg;
  }

  function montar(container) {
    document.body.classList.add(CLASSE_MODO);

    var estado = {
      enviando: false,
      contadorBloqueio: null,
      contadorSessao: null,
    };

    var avisoArea = C.el('div', { classe: 'login-aviso-area' });

    var campoUsuario = C.el('input', {
      type: 'text',
      id: 'login-usuario',
      name: 'usuario',
      autocomplete: 'username',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: 'false',
      placeholder: 'seu.usuario',
      'aria-label': 'Usuario',
    });

    var campoSenha = C.el('input', {
      type: 'password',
      id: 'login-senha',
      name: 'senha',
      autocomplete: 'current-password',
      placeholder: 'Sua senha',
      'aria-label': 'Senha',
    });

    var botaoEntrar = C.el('button', {
      classe: 'botao botao-grande botao-largo',
      type: 'submit',
      texto: 'Entrar',
    });

    // ---------------------------------------------------------------- v8
    // Manual do colaborador no rodape.
    //
    // Ancora, nao botao: nova janela nativa, Ctrl+clique preservado, e a
    // classe 'login-link-verificacao' ja tem estilo no login.css.
    //
    // O texto acompanha o padrao do arquivo, que nao usa acento nesta tela
    // ("Identificacao", "Usuario", "Diagnostico"). Corrigir a acentuacao da
    // tela inteira e decisao de outra rodada.
    // v9: o link ganhou peso de botao. Antes era texto de 12px em cinza
    // claro (--texto-tenue), que ninguem encontrava no rodape. O colaborador
    // precisa dele justamente quando NAO consegue entrar, entao ele tem que
    // ser encontravel sem procurar.
    //
    // O icone vem de C.icone (SVG inline): o projeto nao tem node_modules
    // nem fonte de icones, e o tamanho e controlado pela classe .icone no
    // login.css para nao depender do parametro numerico.
    var linkManual = C.el('a', {
      href: CAMINHO_MANUAL,
      target: '_blank',
      rel: 'noopener',
      classe: 'login-link-verificacao',
      title: 'Abre o manual em uma nova janela',
    });
    var iconeManual = C.icone('documento', 18);
    if (iconeManual) {
      iconeManual.setAttribute('class', 'icone');
      iconeManual.removeAttribute('width');
      iconeManual.removeAttribute('height');
      linkManual.appendChild(iconeManual);
    }
    linkManual.appendChild(document.createTextNode('Manual e duvidas'));

    function bloquearFim() {
      C.limpar(avisoArea);
      avisoArea.appendChild(
        C.aviso('info', 'Acesso liberado', 'Voce ja pode tentar entrar novamente.')
      );
      botaoEntrar.disabled = false;
      estado.contadorBloqueio = null;
      campoSenha.focus();
    }

    function mostrarBloqueio(segundosRestantes) {
      if (estado.contadorBloqueio) {
        estado.contadorBloqueio.parar();
        estado.contadorBloqueio = null;
      }
      C.limpar(avisoArea);
      var caixa = C.el('div', { classe: 'aviso aviso-erro' });
      caixa.appendChild(C.el('span', { classe: 'aviso-titulo', texto: 'Acesso bloqueado' }));
      caixa.appendChild(document.createTextNode(
        'Muitas tentativas seguidas. Aguarde o tempo abaixo para tentar de novo.'
      ));
      var contador = criarContador(segundosRestantes, {
        rotulo: function (s) {
          if (s <= 0) return 'Liberando...';
          return 'Tente novamente em ' + s + (s === 1 ? ' segundo' : ' segundos');
        },
        aoExpirar: bloquearFim,
      });
      caixa.appendChild(contador.elemento);
      avisoArea.appendChild(caixa);
      botaoEntrar.disabled = true;
      campoSenha.value = '';
      contador.iniciar();
      estado.contadorBloqueio = contador;
    }

    /**
     * Tela cheia de licenca bloqueada, com o botao "Consultar agora".
     *
     * Substitui o formulario de login no lugar (a pessoa nao tem o que digitar
     * — a senha esta' certa, o problema e' outro). Ao liberar, volta para o
     * login para ela entrar de novo, com a sessao limpa.
     */
    function mostrarLicencaBloqueada(erro) {
      if (estado.contadorBloqueio) {
        estado.contadorBloqueio.parar();
        estado.contadorBloqueio = null;
      }

      var dados = (erro && erro.dados) || {};
      var licenca = dados.licenca || {};

      if (!global.TelasLicenca || typeof global.TelasLicenca.aviso !== 'function') {
        // Sem a tela nova carregada, cai no aviso de sempre em vez de tela
        // branca. Nunca deixar o cliente sem mensagem.
        C.limpar(avisoArea);
        var caixa = C.el('div', { classe: 'aviso aviso-erro' });
        caixa.appendChild(C.el('span', {
          classe: 'aviso-titulo',
          texto: 'Sistema bloqueado',
        }));
        caixa.appendChild(document.createTextNode(
          (erro && erro.mensagem) || 'Este sistema precisa de liberacao.'
        ));
        avisoArea.appendChild(caixa);
        return;
      }

      var raiz = documentoPrincipal();
      var tela = global.TelasLicenca.aviso({
        estado: licenca.estado || (erro && erro.codigo),
        mensagem: (erro && erro.mensagem) || '',
        motivo: licenca.motivo || null,
        aoLiberar: function () {
          // Sessao limpa e de volta ao login: quem foi barrado nao tem sessao
          // valida, e reaproveitar estado antigo daria erro confuso.
          try { C.limpar(raiz); } catch (_) { /* ok */ }
          global.location.reload();
        },
        aoVoltar: function () {
          try { C.limpar(raiz); } catch (_) { /* ok */ }
          global.location.reload();
        },
      });

      C.limpar(raiz);
      raiz.appendChild(tela);
    }

    /** Onde a tela de licenca substitui o login: o mesmo container do form. */
    function documentoPrincipal() {
      return (avisoArea && avisoArea.parentNode) || document.body;
    }

    /**
     * Verifica se uma tela existe antes de navegar.
     */
    function telaExiste(nome) {
      return Boolean(global.Telas && typeof global.Telas[nome] === 'function');
    }

    function navegar(nome) {
      var Roteador = global.Roteador;
      if (!Roteador || typeof Roteador.ir !== 'function') return false;
      if (!telaExiste(nome)) {
        console.warn('[login] tela "' + nome + '" nao carregada; usando fallback.');
        return false;
      }
      Roteador.ir(nome);
      return true;
    }

    /**
     * Decide o destino apos a autenticacao.
     *
     * tipo === 'admin' -> area administrativa. A tela #/admin pertence a
     * Etapa 9; ate ela existir, o fallback e a verificacao, com aviso claro
     * em vez de tela em branco.
     */
    function aposLogin(dados, papel) {
      if (papel === 'admin') {
        if (navegar('admin')) return true;
        if (navegar('verificacao')) {
          C.toast('Login administrativo ok. A area administrativa entra na Etapa 9.', 'sucesso');
          return true;
        }
        mostrarSucesso(dados, papel);
        return false;
      }
      if (navegar('marcacao')) return true;
      mostrarSucesso(dados, papel);
      return false;
    }

    async function enviar() {
      if (estado.enviando) return;
      var usuario = campoUsuario.value.trim();
      var senha = campoSenha.value;

      if (!estado.contadorBloqueio) {
        C.limpar(avisoArea);
      }

      if (!usuario) {
        if (!estado.contadorBloqueio) {
          avisoArea.appendChild(C.aviso('alerta', 'Falta o usuario', 'Digite seu nome de usuario.'));
        }
        campoUsuario.focus();
        return;
      }

      if (!senha) {
        if (!estado.contadorBloqueio) {
          avisoArea.appendChild(C.aviso('alerta', 'Falta a senha', 'Digite sua senha.'));
        }
        campoSenha.focus();
        return;
      }

      estado.enviando = true;
      botaoEntrar.disabled = true;
      botaoEntrar.textContent = 'Entrando...';
      var bloqueado = false;

      try {
        // ---------------------------------------------------------------
        // 1) Tentativa administrativa
        // ---------------------------------------------------------------
        try {
          var admin = await Api.loginAdmin(usuario, senha);
          guardarSessaoAdmin({
            token: admin.token,
            tipo: admin.tipo || 'admin',
            validadeSegundos: admin.validadeSegundos,
            expiraEm: admin.expiraEm,
            colaborador: admin.colaborador,
            criadaEm: Date.now(),
          });
          aposLogin(
            { colaborador: admin.colaborador, validadeSegundos: admin.validadeSegundos },
            'admin'
          );
          return;
        } catch (eAdmin) {
          // ---------------------------------------------------------------
          // 402 LICENCA_BLOQUEADA: o sistema nao esta' liberado para este CNPJ.
          //
          // Tem que ser tratado ANTES do fallback para o balcao. Sem isto, a
          // tentativa de admin falhava, o codigo seguia para o login de
          // balcao com a mesma credencial, e a pessoa via "usuario ou senha
          // invalidos" — mensagem errada para um problema que nao e' de senha.
          // Foi o que o dono relatou no teste.
          // ---------------------------------------------------------------
          if (eAdmin.codigo === 'LICENCA_BLOQUEADA') {
            mostrarLicencaBloqueada(eAdmin);
            return;
          }

          if (eAdmin.codigo === 'BLOQUEADO') {
            bloqueado = true;
            var esperaAdmin = 60;
            if (Number.isFinite(eAdmin.esperar_segundos)) {
              esperaAdmin = eAdmin.esperar_segundos;
            } else if (eAdmin.dados && Number.isFinite(eAdmin.dados.esperar_segundos)) {
              esperaAdmin = eAdmin.dados.esperar_segundos;
            }
            mostrarBloqueio(esperaAdmin);
            return;
          }
          // 403 SEM_PERMISSAO_ADMIN: senha correta, conta de colaborador.
          // Segue para o balcao com a mesma credencial.
          // 401 CREDENCIAIS_INVALIDAS: talvez a conta seja de balcao.
          // Segue tambem. Qualquer outro erro segue para o balcao, que
          // devolvera a mensagem mais precisa.
        }

        // ---------------------------------------------------------------
        // 2) Tentativa de balcao
        // ---------------------------------------------------------------
        var dados = await Api.login(usuario, senha);
        guardarSessao({
          token: dados.token,
          validadeSegundos: dados.validadeSegundos,
          expiraEm: dados.expiraEm,
          colaborador: dados.colaborador,
          criadaEm: Date.now(),
        });
        aposLogin(dados, 'colaborador');

      } catch (e) {
        // Mesmo tratamento para o login de balcao: se a licenca bloqueia a
        // rota, a pessoa precisa saber disso e poder reconsultar.
        if (e.codigo === 'LICENCA_BLOQUEADA') {
          mostrarLicencaBloqueada(e);
          return;
        }

        if (e.codigo === 'BLOQUEADO') {
          var espera = 60;
          if (Number.isFinite(e.esperar_segundos)) {
            espera = e.esperar_segundos;
          } else if (e.dados && Number.isFinite(e.dados.esperar_segundos)) {
            espera = e.dados.esperar_segundos;
          }
          mostrarBloqueio(espera);
        } else if (e.codigo === 'CREDENCIAIS_INVALIDAS' || e.codigo === 'SEM_PERMISSAO_ADMIN') {
          avisoArea.appendChild(
            C.aviso('erro', 'Nao foi possivel entrar', 'Usuario ou senha invalidos.')
          );
          campoSenha.value = '';
          campoSenha.focus();
        } else {
          avisoArea.appendChild(
            C.aviso('erro', 'Falha ao entrar', e.mensagem || 'Erro desconhecido.')
          );
          campoSenha.value = '';
          campoSenha.focus();
        }
      } finally {
        estado.enviando = false;
        if (!estado.contadorBloqueio && !bloqueado) {
          botaoEntrar.disabled = false;
        }
        botaoEntrar.textContent = 'Entrar';
      }
    }

    function voltarAoFormulario() {
      apagarSessao();
      if (estado.contadorSessao) {
        estado.contadorSessao.parar();
        estado.contadorSessao = null;
      }
      renderizar();
    }

    function mostrarSucesso(dados, papel) {
      if (estado.contadorBloqueio) {
        estado.contadorBloqueio.parar();
        estado.contadorBloqueio = null;
      }

      var sucesso = C.el('div', { classe: 'login-sucesso' });
      var marca = C.el('div', { classe: 'login-sucesso-marca' });
      marca.appendChild(C.el('span', {
        classe: 'login-sucesso-icone',
        texto: '\u2713',
        'aria-hidden': 'true',
      }));
      sucesso.appendChild(marca);

      sucesso.appendChild(C.el('h2', {
        classe: 'login-sucesso-titulo',
        texto: 'Ola, ' + (dados.colaborador && dados.colaborador.nome
          ? dados.colaborador.nome
          : 'colaborador'),
      }));
      sucesso.appendChild(C.el('p', {
        classe: 'login-sucesso-texto',
        texto: papel === 'admin'
          ? 'Sessao administrativa iniciada.'
          : 'Identificacao confirmada.',
      }));

      var contador = criarContador(dados.validadeSegundos || 25, {
        rotulo: function (s) {
          if (s <= 0) return 'Sessao encerrada';
          return 'Sessao valida por ' + s + (s === 1 ? ' segundo' : ' segundos');
        },
        aoExpirar: function () {
          if (papel === 'admin') {
            apagarSessaoAdmin();
          } else {
            apagarSessao();
          }
          if (estado.contadorSessao) {
            estado.contadorSessao.parar();
            estado.contadorSessao = null;
          }
          C.toast('Sessao expirada. Entre novamente.', 'erro');
          renderizar();
        },
      });
      sucesso.appendChild(contador.elemento);

      var acoes = C.el('div', { classe: 'login-sucesso-acoes' });
      var botaoSair = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Sair agora',
      });
      botaoSair.addEventListener('click', voltarAoFormulario);
      acoes.appendChild(botaoSair);
      sucesso.appendChild(acoes);

      C.limpar(container);
      container.appendChild(C.el('div', { classe: 'login-pagina' }, [
        C.el('div', { classe: 'login-cartao login-cartao-sucesso' }, [sucesso]),
      ]));

      contador.iniciar();
      estado.contadorSessao = contador;
    }

    function renderizar() {
      C.limpar(container);

      var formulario = C.el('form', {
        classe: 'login-formulario',
        novalidate: true,
      }, [
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: 'login-usuario',
            texto: 'Usuario',
          }),
          campoUsuario,
        ]),
        C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: 'login-senha',
            texto: 'Senha',
          }),
          campoSenha,
        ]),
        botaoEntrar,
      ]);

      formulario.addEventListener('submit', function (e) {
        e.preventDefault();
        enviar();
      });

      campoSenha.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          enviar();
        }
      });

      var simbolo = C.el('div', { classe: 'login-marca-simbolo' });
      simbolo.appendChild(criarSimboloMarca());
      var marca = C.el('div', { classe: 'login-marca' }, [
        simbolo,
        C.el('span', { classe: 'login-marca-nome', texto: 'Controle de Ponto' }),
        C.el('span', { classe: 'login-marca-descricao', texto: 'Registro de jornada' }),
      ]);

      var cartao = C.el('div', { classe: 'login-cartao' }, [
        marca,
        C.el('h1', { classe: 'login-titulo', texto: 'Identificacao' }),
        C.el('p', {
          classe: 'login-subtitulo',
          texto: 'Informe seu usuario e senha para registrar o ponto.',
        }),
        avisoArea,
        formulario,
        // v8: o rodape agora leva ao manual, nao ao diagnostico.
        C.el('div', { classe: 'login-rodape' }, [linkManual]),
      ]);

      container.appendChild(C.el('div', { classe: 'login-pagina' }, [cartao]));
      setTimeout(function () { campoUsuario.focus(); }, 50);
    }

    // -------------------------------------------------------------------
    // Boot: se ja existe sessao valida, nao mostra o formulario.
    //
    // Ordem: primeiro ADMIN (30 min), depois BALCAO (25 s). Se as duas
    // existirem, o admin ganha, porque a sessao dele dura mais e a area
    // onde ele trabalha depende dela.
    // -------------------------------------------------------------------
    var sessaoAdminGuardada = lerSessaoAdmin();
    if (sessaoAdminGuardada && sessaoAdminGuardada.expiraEm && sessaoAdminGuardada.colaborador) {
      var expiraAdmin = new Date(String(sessaoAdminGuardada.expiraEm).replace(' ', 'T') + 'Z').getTime();
      if (Number.isFinite(expiraAdmin) && expiraAdmin > Date.now()) {
        if (navegar('admin') || navegar('verificacao')) {
          return {
            destruir: function () {
              if (estado.contadorBloqueio) estado.contadorBloqueio.parar();
              if (estado.contadorSessao) estado.contadorSessao.parar();
              document.body.classList.remove(CLASSE_MODO);
            },
          };
        }
      } else {
        apagarSessaoAdmin();
      }
    }

    var sessaoGuardada = lerSessao();
    if (sessaoGuardada && sessaoGuardada.expiraEm && sessaoGuardada.colaborador) {
      var expira = new Date(String(sessaoGuardada.expiraEm).replace(' ', 'T') + 'Z').getTime();
      if (Number.isFinite(expira) && expira > Date.now()) {
        if (navegar('marcacao')) {
          return {
            destruir: function () {
              if (estado.contadorBloqueio) estado.contadorBloqueio.parar();
              if (estado.contadorSessao) estado.contadorSessao.parar();
              document.body.classList.remove(CLASSE_MODO);
            },
          };
        }
        container.appendChild(C.el('div', { classe: 'login-pagina' }));
        mostrarSucesso({
          colaborador: sessaoGuardada.colaborador,
          validadeSegundos: Math.max(1, Math.round((expira - Date.now()) / 1000)),
        }, 'colaborador');
        return {
          destruir: function () {
            if (estado.contadorBloqueio) estado.contadorBloqueio.parar();
            if (estado.contadorSessao) estado.contadorSessao.parar();
            document.body.classList.remove(CLASSE_MODO);
          },
        };
      }
      apagarSessao();
    }

    renderizar();

    return {
      destruir: function () {
        if (estado.contadorBloqueio) estado.contadorBloqueio.parar();
        if (estado.contadorSessao) estado.contadorSessao.parar();
        document.body.classList.remove(CLASSE_MODO);
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.login = montar;
  global.LoginSessao = {
    guardar: guardarSessao,
    ler: lerSessao,
    apagar: apagarSessao,
    CHAVE: CHAVE_SESSAO,
    guardarAdmin: guardarSessaoAdmin,
    lerAdmin: lerSessaoAdmin,
    apagarAdmin: apagarSessaoAdmin,
    CHAVE_ADMIN: CHAVE_SESSAO_ADMIN,
  };
})(window);