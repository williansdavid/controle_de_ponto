// ============================================================================
// Tela de colaboradores — Etapa 9, ajustada na T4
//
// Lista, cadastra, edita, troca senha e ativa/desativa colaboradores.
//
// ---------------------------------------------------------------------------
// v6 (01/12/2026, T4) — ACENTUACAO RESIDUAL
//
// Esta tela ja usava acento no corpo. Faltavam tres pontos:
//   1. O cabecalho do CSV exportado ('Usuario', 'Matricula', 'Situacao'),
//      que saia sem acento e chegava assim no Excel.
//   2. O rotulo 'Area administrativa' no cabecalho da tela.
//   3. Uma frase de comentario no botao de exportar (sem efeito em runtime).
//
// NADA DE REGRA MUDOU. As chamadas de API, o sugerirMatricula, os quatro
// modais, a validacao, o MATRICULA_EM_USO e o estado.enviando seguem
// identicos a v5.
//
// ---------------------------------------------------------------------------
// DECISOES DE IMPLEMENTACAO
//
// 1. A LISTAGEM NAO MOSTRA PAPEL. A API de leitura (/api/colaboradores)
//    deliberadamente nao devolve a coluna papel. O papel existe apenas em
//    buscarPorUsuarioParaLogin.
//
//    Consequencia pratica: a tela NAO consegue mostrar quem e admin na lista.
//    O formulario de CADASTRO pode definir papel, porque a rota
//    POST /api/colaboradores aceita papel. Mas a lista nao reflete o papel
//    atual de um colaborador existente.
//
//    Isso derruba a expectativa do caso TC-B01 do plano de testes, que espera
//    "Willians David identificado como administrador". O caso precisa ser
//    corrigido no roadmap, nao a tela.
//
// 2. A TELA VALIDA SESSAO ADMIN NO CARREGAMENTO.
//
// 3. O BOTAO "Salvar" FICA DESABILITADO durante o envio.
//
// 4. O PAPEL E SELECIONAVEL NO CADASTRO, mas nao na edicao.
//
// ---------------------------------------------------------------------------
// v5 (17/11/2026) — REDESENHO DA TABELA
//
//   a) Celula de identificacao com avatar, nome completo e @usuario em mono.
//   b) Matricula com "#" na frente, em mono tabular.
//   c) Situacao como selo-ponto, com ponto colorido.
//   d) Coluna de acoes com botoes de icone (lapis e chave).
//   e) Barra de ferramentas com busca (icone + atalho "/"), filtro de
//      situacao e botao Exportar a direita.
//   f) Atalho "/" no teclado foca a busca.
//
// EXPORTAR: o CSV e gerado NO CLIENTE, a partir de estado.colaboradores.
// Zero requisicao nova. BOM UTF-8 e separador ponto e virgula.
// ============================================================================
(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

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

  // ------------------------------------------------------------ MATRICULA
  var LARGURA_PADRAO = 3;

  function sugerirMatricula(colaboradores) {
    var lista = Array.isArray(colaboradores) ? colaboradores : [];
    var maior = 0;
    var largura = LARGURA_PADRAO;
    var encontrou = false;

    lista.forEach(function (c) {
      var bruto = c && c.matricula;
      if (typeof bruto !== 'string') return;
      var limpa = bruto.trim();
      if (!/^\d+$/.test(limpa)) return;
      var valor = Number(limpa);
      if (!Number.isFinite(valor)) return;
      if (!encontrou) {
        encontrou = true;
        maior = valor;
        largura = limpa.length;
        return;
      }
      if (valor > maior) {
        maior = valor;
        largura = limpa.length;
      } else if (valor === maior && limpa.length > largura) {
        largura = limpa.length;
      }
    });

    if (!encontrou) {
      return String(1).padStart(LARGURA_PADRAO, '0');
    }
    var proximo = maior + 1;
    var texto = String(proximo);
    if (texto.length >= largura) return texto;
    return texto.padStart(largura, '0');
  }

  // ----------------------------------------------------------- APRESENTACAO
  function corDoNome(nome) {
    var bruto = String(nome || '');
    var soma = 0;
    for (var i = 0; i < bruto.length; i++) {
      soma += bruto.charCodeAt(i);
    }
    return (soma % 6) + 1;
  }

  function avatarColaborador(nome) {
    return C.el('span', {
      classe: 'colab-avatar colab-avatar--' + corDoNome(nome),
      'aria-hidden': 'true',
      texto: C.iniciais(nome),
    });
  }

  function celulaIdentificacao(linha) {
    return C.el('div', { classe: 'colab-ident' }, [
      avatarColaborador(linha.nome),
      C.el('div', { classe: 'colab-nomes' }, [
        C.el('span', { classe: 'colab-linha-nome' }, [
          C.el('span', { classe: 'colab-nome', texto: linha.nome || '--' }),
          // v7 (01/12/2026) — selo de administrador (divida 78).
          // Antes a lista nao trazia `papel` e a tela nao tinha como marcar
          // quem tem acesso elevado. Agora marca.
          linha.papel === 'admin'
            ? C.el('span', {
                classe: 'selo-admin',
                texto: 'ADMIN',
                title: 'Conta de administrador: ve e altera tudo',
              })
            : null,
        ]),
        C.el('span', {
          classe: 'colab-usuario',
          texto: linha.usuario ? '@' + linha.usuario : '--',
        }),
      ]),
    ]);
  }

  function botaoAcao(nomeIcone, rotulo, aoClicar) {
    var btn = C.el('button', {
      classe: 'colab-acao',
      type: 'button',
      title: rotulo,
      'aria-label': rotulo,
    });
    var svg = C.icone(nomeIcone, 15);
    if (svg) btn.appendChild(svg);
    btn.addEventListener('click', aoClicar);
    return btn;
  }

  // -------------------------------------------------------------- FORMULARIO
  function formularioCadastro(matriculaSugerida) {
    var criarCampo = function (opcoes) {
      var entrada = C.el('input', {
        type: opcoes.tipo || 'text',
        id: opcoes.id,
        name: opcoes.id,
        placeholder: opcoes.placeholder || '',
        autocomplete: opcoes.autocomplete || 'off',
        autocapitalize: 'none',
        'aria-label': opcoes.rotulo,
      });
      if (opcoes.valor) entrada.value = opcoes.valor;

      var caixa = C.el('div', {
        classe: 'campo' + (opcoes.largo ? ' campo-largo' : ''),
      }, [
        C.el('label', {
          classe: 'campo-rotulo' + (opcoes.obrigatorio ? ' campo-obrigatorio' : ''),
          for: opcoes.id,
          texto: opcoes.rotulo,
        }),
        entrada,
      ]);
      if (opcoes.dica) {
        caixa.appendChild(C.el('span', { classe: 'campo-dica', texto: opcoes.dica }));
      }
      return { caixa: caixa, entrada: entrada };
    };

    var nome = criarCampo({
      id: 'col-nome',
      rotulo: 'Nome completo',
      placeholder: 'Ex.: Maria Silva Santos',
      obrigatorio: true,
      largo: true,
    });

    var matricula = criarCampo({
      id: 'col-matricula',
      rotulo: 'Matrícula',
      placeholder: 'Ex.: 007',
      obrigatorio: true,
      dica: 'Até 20 caracteres. Precisa ser única.',
    });

    if (matriculaSugerida) {
      matricula.entrada.value = matriculaSugerida;
      matricula.entrada.setAttribute('data-sugerida', '1');
      matricula.entrada.addEventListener('input', function () {
        if (matricula.entrada.getAttribute('data-sugerida') === '1') {
          matricula.entrada.removeAttribute('data-sugerida');
        }
      });
    }

    var usuario = criarCampo({
      id: 'col-usuario',
      rotulo: 'Usuário de acesso',
      placeholder: 'Ex.: maria.santos',
      obrigatorio: true,
      autocomplete: 'username',
      dica: '3 a 40 caracteres. Letras, números, ponto, hífen ou sublinhado.',
    });

    var cargo = criarCampo({
      id: 'col-cargo',
      rotulo: 'Cargo',
      placeholder: 'Ex.: Analista Administrativo',
    });

    var senha = criarCampo({
      id: 'col-senha',
      rotulo: 'Senha inicial',
      tipo: 'password',
      placeholder: 'Mínimo 8 caracteres',
      obrigatorio: true,
      autocomplete: 'new-password',
      dica: 'O colaborador pode trocar depois.',
    });

    var confirmacao = criarCampo({
      id: 'col-confirmacao',
      rotulo: 'Confirmar senha',
      tipo: 'password',
      placeholder: 'Digite de novo',
      obrigatorio: true,
      autocomplete: 'new-password',
    });

    var selectPapel = C.el('select', { id: 'col-papel', name: 'col-papel' }, [
      C.el('option', { value: 'colaborador', texto: 'Colaborador (bate ponto)' }),
      C.el('option', { value: 'admin', texto: 'Administrador (não bate ponto)' }),
    ]);
    var papel = {
      caixa: C.el('div', { classe: 'campo' }, [
        C.el('label', {
          classe: 'campo-rotulo',
          for: 'col-papel',
          texto: 'Papel de acesso',
        }),
        selectPapel,
        C.el('span', {
          classe: 'campo-dica',
          texto: 'Administrador entra na área restrita e não aparece nas listagens de ponto.',
        }),
      ]),
      entrada: selectPapel,
    };

    var selectAtivo = C.el('select', { id: 'col-ativo', name: 'col-ativo' }, [
      C.el('option', { value: '1', texto: 'Ativo' }),
      C.el('option', { value: '0', texto: 'Inativo' }),
    ]);
    var ativo = {
      caixa: C.el('div', { classe: 'campo' }, [
        C.el('label', {
          classe: 'campo-rotulo',
          for: 'col-ativo',
          texto: 'Situação',
        }),
        selectAtivo,
      ]),
      entrada: selectAtivo,
    };

    var erroGeral = C.el('div');

    var grade = C.el('div', { classe: 'formulario-grade' }, [
      nome.caixa,
      matricula.caixa,
      usuario.caixa,
      cargo.caixa,
      senha.caixa,
      confirmacao.caixa,
      papel.caixa,
      ativo.caixa,
    ]);

    var elemento = C.el('div', null, [erroGeral, grade]);

    function coletar() {
      return {
        nome: nome.entrada.value.trim(),
        matricula: matricula.entrada.value.trim(),
        usuario: usuario.entrada.value.trim(),
        cargo: cargo.entrada.value.trim() || null,
        senha: senha.entrada.value,
        confirmacao: confirmacao.entrada.value,
        papel: selectPapel.value,
        ativo: selectAtivo.value === '1',
      };
    }

    function validar(dados) {
      var erros = [];
      function limpar() {
        [nome, matricula, usuario, senha, confirmacao].forEach(function (c) {
          c.entrada.removeAttribute('aria-invalid');
          var existente = c.caixa.querySelector('.campo-erro');
          if (existente) existente.remove();
        });
      }
      function marcar(c, mensagem) {
        c.entrada.setAttribute('aria-invalid', 'true');
        c.caixa.appendChild(C.el('span', { classe: 'campo-erro', texto: mensagem }));
        erros.push(mensagem);
      }
      limpar();
      if (!dados.nome) marcar(nome, 'Informe o nome completo.');
      else if (dados.nome.length < 3) marcar(nome, 'Nome curto demais.');
      if (!dados.matricula) marcar(matricula, 'Informe a matrícula.');
      else if (!/^[A-Za-z0-9._-]{1,20}$/.test(dados.matricula)) {
        marcar(matricula, 'Matrícula deve ter de 1 a 20 caracteres alfanuméricos.');
      }
      if (!dados.usuario) marcar(usuario, 'Informe o usuário de acesso.');
      if (!dados.senha) marcar(senha, 'Informe a senha inicial.');
      else if (dados.senha !== dados.confirmacao) {
        marcar(confirmacao, 'A confirmação não confere.');
      }
      return erros.length === 0;
    }

    function aplicarSugestao(nova) {
      if (!nova) return;
      var marcado = matricula.entrada.getAttribute('data-sugerida') === '1';
      if (matricula.entrada.value.trim().length > 0 && !marcado) return;
      matricula.entrada.value = nova;
      matricula.entrada.setAttribute('data-sugerida', '1');
    }

    function limparErroGeral() {
      C.limpar(erroGeral);
    }

    function mostrarErro(mensagem) {
      C.limpar(erroGeral);
      erroGeral.appendChild(C.aviso('erro', 'Não foi possível salvar', mensagem));
    }

    function focarPrimeiro() {
      nome.entrada.focus();
    }

    return {
      elemento: elemento,
      coletar: coletar,
      validar: validar,
      mostrarErro: mostrarErro,
      limparErroGeral: limparErroGeral,
      focarPrimeiro: focarPrimeiro,
      aplicarSugestao: aplicarSugestao,
    };
  }

  function formularioSenha(colaborador) {
    function campo(id, rotulo, dica) {
      var entrada = C.el('input', {
        type: 'password',
        id: id,
        name: id,
        autocomplete: 'new-password',
        'aria-label': rotulo,
      });
      var caixa = C.el('div', { classe: 'campo' }, [
        C.el('label', {
          classe: 'campo-rotulo campo-obrigatorio',
          for: id,
          texto: rotulo,
        }),
        entrada,
      ]);
      if (dica) caixa.appendChild(C.el('span', { classe: 'campo-dica', texto: dica }));
      return { caixa: caixa, entrada: entrada };
    }

    var atual = campo('senha-atual', 'Senha atual (deixe vazio para redefinir)');
    var nova = campo('senha-nova', 'Nova senha', 'Mínimo 8 caracteres.');
    var confirma = campo('senha-confirma', 'Confirmar nova senha');

    var erroGeral = C.el('div');
    var elemento = C.el('div', null, [
      erroGeral,
      atual.caixa,
      nova.caixa,
      confirma.caixa,
    ]);

    function coletar() {
      return {
        senhaAtual: atual.entrada.value,
        senhaNova: nova.entrada.value,
        confirmacao: confirma.entrada.value,
      };
    }

    function validar(dados) {
      [atual, nova, confirma].forEach(function (c) {
        c.entrada.removeAttribute('aria-invalid');
        var existente = c.caixa.querySelector('.campo-erro');
        if (existente) existente.remove();
      });
      var ok = true;
      function marcar(c, msg) {
        c.entrada.setAttribute('aria-invalid', 'true');
        c.caixa.appendChild(C.el('span', { classe: 'campo-erro', texto: msg }));
        ok = false;
      }
      // O admin redefinindo a senha de outra pessoa NAO precisa da senha
      // atual dela (o manual promete isso e a rota passou a aceitar).
      if (!dados.senhaNova) marcar(nova, 'Informe a nova senha.');
      if (dados.senhaNova !== dados.confirmacao) {
        marcar(confirma, 'A confirmação não confere.');
      }
      return ok;
    }

    function mostrarErro(mensagem) {
      C.limpar(erroGeral);
      erroGeral.appendChild(C.aviso('erro', 'Não foi possível trocar a senha', mensagem));
    }

    return {
      elemento: elemento,
      coletar: coletar,
      validar: validar,
      mostrarErro: mostrarErro,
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
      filtro: '',
      somenteAtivos: false,
      carregando: true,
      erro: null,
      enviando: false,
    };

    var area = C.el('div');

    function cabecalhoTela() {
      var esquerda = C.el('div', { classe: 'admin-topo-titulo' }, [
        C.el('span', { classe: 'admin-topo-rotulo', texto: 'Área administrativa' }),
        C.el('h1', { texto: 'Colaboradores' }),
        C.el('p', {
          classe: 'admin-topo-descricao',
          texto: 'Cadastro, edição, senha e situação dos colaboradores.',
        }),
      ]);
      var voltar = C.el('a', {
        href: '#/admin',
        classe: 'botao botao-secundario',
      }, [
        C.icone('chevron-esq', 16),
        C.el('span', { texto: 'Voltar' }),
      ]);
      var botaoNovo = C.el('button', {
        classe: 'botao',
        type: 'button',
      }, [
        C.icone('mais', 16),
        C.el('span', { texto: 'Novo colaborador' }),
      ]);
      botaoNovo.addEventListener('click', abrirCadastro);
      var direita = C.el('div', { classe: 'admin-topo-acoes' }, [voltar, botaoNovo]);
      return C.el('div', { classe: 'admin-topo' }, [esquerda, direita]);
    }

    // ------------------------------------------------------- exportar (CSV)
    function exportarCsv() {
      var lista = filtrados();
      if (lista.length === 0) {
        C.toast('Nada para exportar com o filtro atual.', 'erro');
        return;
      }

      // v6: cabecalho do CSV acentuado.
      var linhas = [['Nome', 'Usuário', 'Matrícula', 'Cargo', 'Papel', 'Situação']];
      lista.forEach(function (c) {
        linhas.push([
          c.nome || '',
          c.usuario || '',
          c.matricula || '',
          c.cargo || '',
          c.papel === 'admin' ? 'Administrador' : 'Colaborador',
          c.ativo ? 'Ativo' : 'Inativo',
        ]);
      });

      var texto = linhas.map(function (linha) {
        return linha.map(function (celula) {
          var valor = String(celula).replace(/"/g, '""');
          return '"' + valor + '"';
        }).join(';');
      }).join('\r\n');

      var blob = new Blob(['\ufeff' + texto], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'colaboradores.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    }

    // ------------------------------------------------------ barra de ferramentas
    var entradaBusca = null;

    function barraBusca() {
      entradaBusca = C.el('input', {
        type: 'search',
        placeholder: 'Buscar por nome, usuário ou matrícula',
        'aria-label': 'Buscar colaborador',
        value: estado.filtro,
      });
      entradaBusca.addEventListener('input', function () {
        estado.filtro = entradaBusca.value;
        redesenharLista();
      });

      var caixaBusca = C.el('div', { classe: 'colab-busca' }, [
        C.icone('busca', 16),
        entradaBusca,
        C.el('span', {
          classe: 'colab-atalho',
          'aria-hidden': 'true',
          texto: '/',
        }),
      ]);

      var selectSituacao = C.el('select', { 'aria-label': 'Filtrar por situação' }, [
        C.el('option', { value: 'todos', texto: 'Todos' }),
        C.el('option', { value: 'ativos', texto: 'Somente ativos' }),
      ]);
      selectSituacao.value = estado.somenteAtivos ? 'ativos' : 'todos';
      selectSituacao.addEventListener('change', function () {
        estado.somenteAtivos = selectSituacao.value === 'ativos';
        redesenharLista();
      });

      var filtro = C.el('div', { classe: 'colab-filtro' }, [
        C.el('label', { texto: 'Situação' }),
        selectSituacao,
      ]);

      var esquerda = C.el('div', { classe: 'colab-toolbar-esq' }, [caixaBusca, filtro]);

      var exportar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
      }, [
        C.icone('download', 15),
        C.el('span', { texto: 'Exportar' }),
      ]);
      exportar.addEventListener('click', exportarCsv);

      return C.el('div', { classe: 'colab-toolbar' }, [esquerda, exportar]);
    }

    // ---------------------------------------------------------------- filtro
    function filtrados() {
      var termo = estado.filtro.trim().toLowerCase();
      return estado.colaboradores.filter(function (c) {
        if (estado.somenteAtivos && !c.ativo) return false;
        if (!termo) return true;
        var nome = String(c.nome || '').toLowerCase();
        var usuario = String(c.usuario || '').toLowerCase();
        var matricula = String(c.matricula || '').toLowerCase();
        return nome.indexOf(termo) !== -1 ||
               usuario.indexOf(termo) !== -1 ||
               matricula.indexOf(termo) !== -1;
      });
    }

    // ---------------------------------------------------------------- tabela
    var areaLista = C.el('div');

    function montarTabela(lista) {
      var tabela = C.el('table', { classe: 'tabela-colaboradores' });

      var thead = C.el('thead', null, [
        C.el('tr', null, [
          C.el('th', { texto: 'Colaborador' }),
          C.el('th', { texto: 'Matrícula' }),
          C.el('th', { texto: 'Cargo' }),
          C.el('th', { texto: 'Situação' }),
          C.el('th', { texto: 'Ações', style: 'text-align:right' }),
        ]),
      ]);

      var tbody = C.el('tbody');

      lista.forEach(function (linha) {
        var cargo = linha.cargo
          ? C.el('td', { classe: 'colab-cargo', texto: linha.cargo })
          : C.el('td', { classe: 'colab-cargo colab-cargo--vazio', texto: '—' });

        var editar = botaoAcao('lapis', 'Editar ' + (linha.nome || ''), function (evento) {
          evento.stopPropagation();
          abrirEdicao(linha);
        });

        var senha = botaoAcao('chave', 'Trocar senha de ' + (linha.nome || ''), function (evento) {
          evento.stopPropagation();
          abrirSenha(linha);
        });

        tbody.appendChild(C.el('tr', null, [
          C.el('td', null, [celulaIdentificacao(linha)]),
          C.el('td', null, [
            C.el('span', {
              classe: 'colab-matricula',
              texto: linha.matricula ? '#' + linha.matricula : '—',
            }),
          ]),
          cargo,
          C.el('td', null, [
            C.el('span', {
              classe: 'selo-ponto ' + (linha.ativo ? 'verde' : 'cinza'),
              texto: linha.ativo ? 'Ativo' : 'Inativo',
            }),
          ]),
          C.el('td', null, [
            C.el('div', { classe: 'colab-acoes' }, [editar, senha]),
          ]),
        ]));
      });

      tabela.appendChild(thead);
      tabela.appendChild(tbody);
      return tabela;
    }

    function redesenharLista() {
      C.limpar(areaLista);

      if (estado.carregando) {
        areaLista.appendChild(C.carregando('Carregando colaboradores.'));
        return;
      }

      if (estado.erro) {
        areaLista.appendChild(C.aviso('erro', 'Falha ao carregar', estado.erro));
        return;
      }

      var lista = filtrados();
      if (lista.length === 0) {
        areaLista.appendChild(C.estadoVazio(
          estado.filtro
            ? 'Nenhum colaborador corresponde à busca'
            : 'Nenhum colaborador cadastrado',
          estado.filtro
            ? 'Limpe a busca ou troque o filtro de situação.'
            : 'Use "Novo colaborador" para cadastrar o primeiro.'
        ));
        return;
      }

      areaLista.appendChild(montarTabela(lista));
    }

    // ----------------------------------------------------------------- modais
    function abrirCadastro() {
      var form = formularioCadastro(sugerirMatricula(estado.colaboradores));
      var corpo = C.el('div', null, [form.elemento]);

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;
      // Tamanho do modal: usa a largura da tela. O sistema nao e' mobile.
      fundo.setAttribute('data-tamanho', 'largo');

      titulo.textContent = 'Novo colaborador';
      C.limpar(corpoEl);
      corpoEl.appendChild(corpo);

      C.limpar(acoesEl);
      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      var salvar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Criar colaborador',
      });

      cancelar.addEventListener('click', function () {
        C.fecharModal(false);
      });

      salvar.addEventListener('click', async function () {
        if (estado.enviando) return;
        var dados = form.coletar();
        if (!form.validar(dados)) return;
        estado.enviando = true;
        salvar.disabled = true;
        salvar.textContent = 'Criando...';
        try {
          await Api.criarColaborador({
            nome: dados.nome,
            matricula: dados.matricula,
            usuario: dados.usuario,
            senha: dados.senha,
            cargo: dados.cargo,
            papel: dados.papel,
            ativo: dados.ativo,
          }, token);
          C.fecharModal(true);
          C.toast('Colaborador criado.', 'sucesso');
          await carregar();
        } catch (e) {
          form.mostrarErro(e.mensagem || 'Falha ao criar.');
          if (e.codigo === 'MATRICULA_EM_USO') {
            try {
              var atualizado = await Api.requisitar('/api/colaboradores', { token: token });
              estado.colaboradores = (atualizado && atualizado.colaboradores) || estado.colaboradores;
              redesenharLista();
            } catch (_) { /* mantem a lista anterior */ }
            form.aplicarSugestao(sugerirMatricula(estado.colaboradores));
          }
        } finally {
          estado.enviando = false;
          salvar.disabled = false;
          salvar.textContent = 'Criar colaborador';
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(salvar);

      // v8 (01/12/2026) — o cadastro NAO fecha por clique fora nem por ESC.
      // Sao 7 campos; um clique acidental no fundo apagava o formulario
      // inteiro. Para sair, so o botao Cancelar.
      fundo.dataset.fundoFecha = 'nao';
      // 'estreito' (400px) para 7 campos era apertado: nome e usuario
      // ficavam na mesma largura de uma confirmacao de "excluir?". Agora
      // 'largo' (920px), com o formulario em duas colunas acima de 1300px.
      fundo.dataset.tamanho = 'largo';
      fundo.hidden = false;
      salvar.focus();
    }

    function abrirEdicao(colaborador) {
      function campo(id, rotulo, valor, dica) {
        var entrada = C.el('input', {
          type: 'text',
          id: id,
          name: id,
          value: valor || '',
          'aria-label': rotulo,
        });
        var caixa = C.el('div', { classe: 'campo' }, [
          C.el('label', {
            classe: 'campo-rotulo campo-obrigatorio',
            for: id,
            texto: rotulo,
          }),
          entrada,
        ]);
        if (dica) caixa.appendChild(C.el('span', { classe: 'campo-dica', texto: dica }));
        return { caixa: caixa, entrada: entrada };
      }

      var nome = campo('edit-nome', 'Nome completo', colaborador.nome);
      var matricula = campo('edit-matricula', 'Matrícula', colaborador.matricula);
      var usuario = campo('edit-usuario', 'Usuário', colaborador.usuario);
      var cargo = campo('edit-cargo', 'Cargo', colaborador.cargo || '');

      var selectAtivo = C.el('select', { id: 'edit-ativo' }, [
        C.el('option', { value: '1', texto: 'Ativo' }),
        C.el('option', { value: '0', texto: 'Inativo' }),
      ]);
      selectAtivo.value = colaborador.ativo ? '1' : '0';
      var ativo = {
        caixa: C.el('div', { classe: 'campo' }, [
          C.el('label', { classe: 'campo-rotulo', for: 'edit-ativo', texto: 'Situação' }),
          selectAtivo,
        ]),
        entrada: selectAtivo,
      };

      var erroGeral = C.el('div');
      var grade = C.el('div', { classe: 'formulario-grade' }, [
        nome.caixa,
        matricula.caixa,
        usuario.caixa,
        cargo.caixa,
        ativo.caixa,
      ]);

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;
      // Tamanho do modal: usa a largura da tela. O sistema nao e' mobile.
      fundo.setAttribute('data-tamanho', 'largo');

      titulo.textContent = 'Editar colaborador';
      C.limpar(corpoEl);
      corpoEl.appendChild(erroGeral);
      corpoEl.appendChild(grade);

      C.limpar(acoesEl);
      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      var salvar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Salvar alterações',
      });

      cancelar.addEventListener('click', function () {
        C.fecharModal(false);
      });

      salvar.addEventListener('click', async function () {
        if (estado.enviando) return;
        estado.enviando = true;
        salvar.disabled = true;
        salvar.textContent = 'Salvando...';
        try {
          var resultado = await Api.atualizarColaborador(colaborador.id, {
            nome: nome.entrada.value.trim(),
            matricula: matricula.entrada.value.trim(),
            usuario: usuario.entrada.value.trim(),
            cargo: cargo.entrada.value.trim() || null,
            ativo: selectAtivo.value === '1',
          }, token);
          C.fecharModal(true);
          if (resultado.alteracoes && resultado.alteracoes.length > 0) {
            C.toast(
              resultado.alteracoes.length + ' alteração(ões) registrada(s).',
              'sucesso'
            );
          } else {
            C.toast('Nada a alterar.', 'sucesso');
          }
          await carregar();
        } catch (e) {
          C.limpar(erroGeral);
          erroGeral.appendChild(C.aviso(
            'erro',
            'Não foi possível salvar',
            e.mensagem || 'Falha ao editar.'
          ));
        } finally {
          estado.enviando = false;
          salvar.disabled = false;
          salvar.textContent = 'Salvar alterações';
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(salvar);
      fundo.hidden = false;
      nome.entrada.focus();
    }

    function abrirSenha(colaborador) {
      var form = formularioSenha(colaborador);

      var fundo = document.getElementById('modal-fundo');
      var titulo = document.getElementById('modal-titulo');
      var corpoEl = document.getElementById('modal-corpo');
      var acoesEl = document.getElementById('modal-acoes');
      if (!fundo) return;
      // Tamanho do modal: usa a largura da tela. O sistema nao e' mobile.
      fundo.setAttribute('data-tamanho', 'largo');

      titulo.textContent = 'Trocar senha de ' + colaborador.nome;
      C.limpar(corpoEl);
      corpoEl.appendChild(C.el('p', {
        classe: 'texto-pequeno margem-baixo',
        texto: 'Deixe a senha atual vazia para redefinir a senha do colaborador. A troca fica registrada na auditoria com o seu nome.',
      }));
      corpoEl.appendChild(form.elemento);

      C.limpar(acoesEl);
      var cancelar = C.el('button', {
        classe: 'botao botao-secundario',
        type: 'button',
        texto: 'Cancelar',
      });
      var trocar = C.el('button', {
        classe: 'botao',
        type: 'button',
        texto: 'Trocar senha',
      });

      cancelar.addEventListener('click', function () {
        C.fecharModal(false);
      });

      trocar.addEventListener('click', async function () {
        if (estado.enviando) return;
        var dados = form.coletar();
        if (!form.validar(dados)) return;
        estado.enviando = true;
        trocar.disabled = true;
        trocar.textContent = 'Trocando...';
        try {
          await Api.alterarSenha(
            colaborador.id,
            dados.senhaAtual,
            dados.senhaNova,
            dados.confirmacao,
            token
          );
          C.fecharModal(true);
          C.toast('Senha alterada.', 'sucesso');
        } catch (e) {
          form.mostrarErro(e.mensagem || 'Falha ao trocar a senha.');
        } finally {
          estado.enviando = false;
          trocar.disabled = false;
          trocar.textContent = 'Trocar senha';
        }
      });

      acoesEl.appendChild(cancelar);
      acoesEl.appendChild(trocar);
      fundo.hidden = false;
      trocar.focus();
    }

    // -------------------------------------------------------------- carregar
    async function carregar() {
      estado.carregando = true;
      estado.erro = null;
      redesenharLista();
      try {
        var dados = await Api.requisitar('/api/colaboradores', { token: token });
        estado.colaboradores = (dados && dados.colaboradores) || [];
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO') {
          voltarAoLogin('Sessão administrativa expirada. Entre novamente.');
          return;
        }
        estado.erro = e.mensagem || 'Falha ao carregar.';
      } finally {
        estado.carregando = false;
      }
      redesenharLista();
      redesenharNav();
    }

    var areaNav = C.el('div');

    function redesenharNav() {
      C.limpar(areaNav);
      areaNav.appendChild(C.navAdmin('colaboradores', {
        contagens: { colaboradores: estado.colaboradores.length },
      }));
    }

    // ------------------------------------------------- atalho de teclado "/"
    function aoTeclar(evento) {
      if (evento.key !== '/') return;
      var alvo = evento.target;
      var tag = alvo && alvo.tagName ? alvo.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (alvo && alvo.isContentEditable) return;
      if (!entradaBusca || !document.body.contains(entradaBusca)) return;
      evento.preventDefault();
      entradaBusca.focus();
      entradaBusca.select();
    }
    document.addEventListener('keydown', aoTeclar);

    // ------------------------------------------------------------- MONTAGEM
    area.appendChild(cabecalhoTela());
    area.appendChild(areaNav);
    area.appendChild(barraBusca());
    var cartao = C.cartao(null, [areaLista]);
    area.appendChild(cartao);
    container.appendChild(area);

    redesenharNav();
    carregar();

    return {
      destruir: function () {
        document.removeEventListener('keydown', aoTeclar);
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.colaboradores = montar;
  global.Telas.colaboradores_sugerirMatricula = sugerirMatricula;
})(window);