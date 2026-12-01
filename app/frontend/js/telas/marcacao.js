// ============================================================================
// Tela de marcacao de ponto — Etapa 8, ajustada na T3.1
//
// PONTO DE ENTRADA DO COLABORADOR. Depois do login, e a tela onde ele passa
// 25 segundos: ver o relogio, conferir as batidas do dia e clicar uma vez.
//
// ---------------------------------------------------------------------------
// v4 (27/11/2026, T3.1) — SAIDA ANTECIPADA SEM MARCACAO
//
// O PROBLEMA: quem abria a tela e desistia — entrou no usuario errado, so
// queria conferir as batidas do dia, ou o colega ao lado ja tinha marcado —
// ficava preso ate o contador de 25 s zerar. No balcao isso e fila.
//
// A CORRECAO: botao "Sair sem registrar" na area do contador, que encerra a
// sessao na hora e volta para a identificacao.
//
// ONDE O BOTAO FICA, E POR QUE
//   Dentro de areaSessao, logo abaixo do contador "Tempo para registrar".
//   Nao e acao de marcacao — e acao de SAIDA. Colocar ao lado do botao grande
//   convidaria o clique errado: os dois teriam o mesmo peso visual e um deles
//   apaga a sessao. Na area do contador, o contexto ja e "tempo que resta",
//   e a leitura natural e "sair agora".
//
// SEM CONFIRMACAO, DE PROPOSITO
//   Um modal aqui custaria mais um clique para quem quer sair rapido, que e
//   exatamente quem o botao atende. O custo do clique acidental e baixo:
//   a sessao do balcao dura 25 s, e refazer e digitar usuario e senha. Se o
//   uso real mostrar clique acidental com frequencia, um confirmarModal entra
//   numa linha — a decisao esta declarada para poder ser revista com dado.
//
// O BOTAO DESAPARECE SOZINHO QUANDO NAO FAZ SENTIDO
//   - durante o envio da marcacao: desabilitado;
//   - depois de registrar: iniciarRetornoAoLogin() limpa areaSessao para
//     escrever "Voltando ao inicio...", e o botao vai junto. Nao ha como sair
//     "sem registrar" quando ja registrou.
//
// NENHUM CSS NOVO. As classes botao, botao-secundario e botao-pequeno ja
// existem em design-v2.css. A classe marcacao-sair entra so como gancho, para
// quem quiser ajustar espacamento em marcacao.css sem tocar no JS.
//
// ---------------------------------------------------------------------------
// v3 (06/11/2026)
//
// 1. TEMPO DE CONFIRMACAO. O teste visual mostrou que 6 segundos de espera
//    era desconfortavel no balcao — a pessoa ja viu o registro e quer sair.
//    Agora: 1,5 s (1500 ms) de confirmacao, depois retorno ao login.
//    O bloco verde e a lista continuam atualizados durante esse tempo;
//    a contagem passou a mostrar decimos para nao piscar.
//
// 2. CODIGO CICLO_COMPLETO TRADUZIDO. O backend devolve 409 CICLO_COMPLETO
//    quando as quatro batidas ja foram feitas — caso encontrado na
//    execucao do teste v3. A v2 nao traduzia esse codigo e caia na
//    mensagem generica. Agora ha traducao e o botao reflete o estado.
//
// ---------------------------------------------------------------------------
// CONTRATO CONSUMIDO (confirmado em dominio/ponto.js:103)
//
//   GET /api/ponto/estado?colaboradorId=N devolve:
//     { data, marcacoes: [{ id, tipo, rotulo, horario }], total,
//       proximo, proximoRotulo, cicloCompleto,
//       ciclo: [{ tipo, rotulo, feito, proximo }] }
//
//   POST /api/ponto/marcar  (token no header Authorization)
//     body { tipo }  ->  201 { marcacao, estado, relogio, decisao }
//                     ->  409 { erro, mensagem, ...extras }
//                     ->  401 { erro: 'NAO_AUTENTICADO' } sessao expirada
//
// ---------------------------------------------------------------------------
// DECISOES QUE PERMANECEM
//
// 1. O BACKEND JA ENTREGA O CICLO MONTADO. A tela nao recalcula nada.
// 2. RELOGIO VEM DO SERVIDOR (horario_ntp). Fonte declarada sempre visivel.
// 3. DUPLO CLIQUE bloqueado por estado.enviando + desabilitar do botao.
// 4. CICLO COMPLETO nao remove o botao: desabilita com mensagem.
// 5. SESSAO EXPIRADA limpa e volta ao login em qualquer 401.
// 6. FONTE UNICA DE VERDADE: apos a marcacao, a tela usa o 'estado'
//    devolvido pela propria resposta.
// 7. CONFIRMACAO E ESTADO, NAO EVENTO. O bloco verde fica na tela ate
//    o retorno ao login — nao e toast efemero.
// ============================================================================
(function (global) {
  'use strict';

  var Api = global.Api;
  var C = global.Componentes;

  // 1500 ms: 1,5 segundo de confirmacao antes de voltar ao login.
  // Longo o bastante para ler, curto o bastante para nao travar a fila.
  var MS_CONFIRMACAO = 1500;

  var TRADUCAO_ERRO = {
    TIPO_INCORRETO: {
      titulo: 'Ordem fora de sequencia',
      texto: 'A proxima batida do dia nao e esta. Atualize a tela e tente o passo indicado.',
    },
    MARCACAO_DUPLICADA: {
      titulo: 'Marcacao muito recente',
      texto: 'Ja existe uma batida registrada ha poucos segundos. Aguarde e tente novamente.',
    },
    RELOGIO_DIVERGENTE: {
      titulo: 'Relogio do computador fora do horario',
      texto: 'O horario do sistema diverge do horario oficial. A marcacao esta bloqueada ' +
             'ate o administrador liberar. Avise a administracao.',
    },
    CICLO_COMPLETO: {
      titulo: 'Jornada ja concluida',
      texto: 'As quatro batidas de hoje ja foram registradas. Nao ha mais o que marcar.',
    },
    NAO_AUTENTICADO: {
      titulo: 'Sessao expirada',
      texto: 'O tempo de identificacao terminou. Entre novamente.',
    },
    SESSAO_EXPIRADA: {
      titulo: 'Sessao expirada',
      texto: 'O tempo de identificacao terminou. Entre novamente.',
    },
  };

  function traduzirErro(codigo) {
    return TRADUCAO_ERRO[codigo] || null;
  }

  function interpretarHorario(horario) {
    if (!horario || typeof horario !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(horario.trim());
    if (!m) return null;
    return new Date(
      Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      Number(m[4]), Number(m[5]), Number(m[6])
    );
  }

  function doisDigitos(n) {
    return String(n).padStart(2, '0');
  }

  function formatarDataLonga(iso) {
    if (!iso || typeof iso !== 'string') return '';
    var partes = iso.slice(0, 10).split('-');
    if (partes.length !== 3) return iso;
    var d = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
    var dias = ['domingo', 'segunda-feira', 'terca-feira', 'quarta-feira',
                'quinta-feira', 'sexta-feira', 'sabado'];
    var meses = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho',
                 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
    return dias[d.getDay()] + ', ' + d.getDate() + ' de ' + meses[d.getMonth()] +
           ' de ' + d.getFullYear();
  }

  function montar(container) {
    var estado = {
      sessao: null,
      colaborador: null,
      dia: null,
      relogioBase: null,
      relogioLocal: null,
      fonteRelogio: null,
      intervaloRelogio: null,
      enviando: false,
      timeoutRetorno: null,
      confirmacao: null,
      saindo: false,
      retornoAtivo: false,
    };

    var areaSaudacao = C.el('div', { classe: 'marcacao-saudacao' });
    var areaRelogio = C.el('div', { classe: 'marcacao-relogio' });
    var areaConfirmacao = C.el('div', { classe: 'marcacao-confirmacao-area' });
    var areaAviso = C.el('div', { classe: 'marcacao-aviso' });

    var botaoMarcar = C.el('button', {
      classe: 'marcacao-botao',
      type: 'button',
      disabled: true,
    });

    // --- v4: saida antecipada ------------------------------------------
    // Vive em areaSessao, junto do contador. Ver o cabecalho do arquivo
    // para a razao de nao ficar ao lado do botao de marcar.
    var botaoSair = C.el('button', {
      classe: 'botao botao-secundario botao-pequeno marcacao-sair',
      type: 'button',
      texto: 'Sair sem registrar',
      title: 'Encerra a identificacao sem registrar batida',
    });

    var areaEtapas = C.el('div', { classe: 'marcacao-etapas' });
    var areaContagem = C.el('span', { classe: 'marcacao-lista-contagem', texto: '--/4' });
    var areaTotal = C.el('div', { classe: 'marcacao-total' });
    var areaSessao = C.el('div', { classe: 'marcacao-sessao' });

    // -------------------------------------------------------------- sessao
    function lerSessao() {
      var LoginSessao = global.LoginSessao;
      if (!LoginSessao) return null;
      return LoginSessao.ler();
    }

    function encerrarSessao(motivo) {
      if (estado.saindo) return;
      estado.saindo = true;

      if (estado.timeoutRetorno) {
        clearTimeout(estado.timeoutRetorno);
        estado.timeoutRetorno = null;
      }
      if (estado.intervaloRelogio) {
        clearInterval(estado.intervaloRelogio);
        estado.intervaloRelogio = null;
      }

      var LoginSessao = global.LoginSessao;
      if (LoginSessao) LoginSessao.apagar();

      if (motivo) {
        try { sessionStorage.setItem('ponto.aviso-login', motivo); } catch (e) { /* ignora */ }
      }

      if (global.Roteador && typeof global.Roteador.ir === 'function') {
        global.Roteador.ir('login');
      }
    }

    /**
     * v4: sai sem registrar.
     *
     * Sem motivo e sem aviso: o colaborador nao errou nada, so nao queria
     * marcar. Gravar 'ponto.aviso-login' aqui faria a tela de login abrir
     * com uma mensagem de erro para quem fez a coisa certa.
     */
    function sairSemMarcar() {
      if (estado.enviando) return;
      if (estado.confirmacao) return;
      encerrarSessao(null);
    }

    /**
     * v4: sincroniza o estado do botao de saida.
     *
     * Chamado no fim de desenharBotao(), que e o unico ponto por onde todo
     * redesenho passa. Evita duplicar a regra em cada chamador.
     */
    function atualizarBotaoSair() {
      botaoSair.disabled = Boolean(estado.enviando || estado.confirmacao);
    }

    // ------------------------------------------------------------- relogio
    function criarContadorSessao(segundosIniciais, opcoes) {
      var config = opcoes || {};
      var restante = segundosIniciais;
      var intervalo = null;
      var area = C.el('div', { classe: 'contador-sessao' });
      var texto = C.el('span', { classe: 'contador-texto' });
      var barra = C.el('div', { classe: 'contador-barra' });
      var preenchimento = C.el('div', { classe: 'contador-preenchimento' });
      barra.appendChild(preenchimento);
      area.appendChild(texto);
      area.appendChild(barra);

      function pintar() {
        texto.textContent = config.rotulo
          ? config.rotulo(restante)
          : 'Sessao: ' + restante + 's';
        var pct = segundosIniciais > 0 ? (restante / segundosIniciais) * 100 : 0;
        preenchimento.style.width = Math.max(0, Math.min(100, pct)) + '%';
        area.classList.remove('contador-alerta', 'contador-critico');
        if (restante <= 5) area.classList.add('contador-critico');
        else if (restante <= 10) area.classList.add('contador-alerta');
      }

      function iniciar() {
        pintar();
        intervalo = setInterval(function () {
          restante -= 1;
          if (restante <= 0) {
            restante = 0;
            clearInterval(intervalo);
            intervalo = null;
            pintar();
            if (config.aoExpirar) config.aoExpirar();
            return;
          }
          pintar();
        }, 1000);
      }

      function parar() {
        if (intervalo) {
          clearInterval(intervalo);
          intervalo = null;
        }
      }

      return { elemento: area, iniciar: iniciar, parar: parar };
    }

    function desenharRelogio() {
      C.limpar(areaRelogio);
      if (!estado.relogioLocal) {
        areaRelogio.appendChild(C.el('div', { classe: 'marcacao-hora', texto: '--:--' }));
        return;
      }
      var r = estado.relogioLocal;
      var fonteOk = estado.fonteRelogio === 'ntp' || estado.fonteRelogio === 'cache';
      areaRelogio.appendChild(C.el('div', { classe: 'marcacao-hora' }, [
        document.createTextNode(doisDigitos(r.getHours()) + ':' + doisDigitos(r.getMinutes())),
        C.el('span', {
          classe: 'marcacao-hora-segundos',
          texto: ':' + doisDigitos(r.getSeconds()),
        }),
      ]));
      areaRelogio.appendChild(C.el('div', { classe: 'marcacao-fonte' }, [
        C.el('span', {
          classe: 'marcacao-fonte-ponto' + (fonteOk ? '' : ' indisponivel'),
          'aria-hidden': 'true',
        }),
        C.el('span', {
          texto: fonteOk
            ? 'Horario oficial'
            : 'Horario do servidor (sem confirmacao NTP)',
        }),
      ]));
    }

    function iniciarRelogio(base, fonte) {
      estado.relogioBase = base;
      estado.relogioLocal = new Date(base.getTime());
      estado.fonteRelogio = fonte;
      if (estado.intervaloRelogio) clearInterval(estado.intervaloRelogio);
      desenharRelogio();
      estado.intervaloRelogio = setInterval(function () {
        if (!estado.relogioLocal) return;
        estado.relogioLocal = new Date(estado.relogioLocal.getTime() + 1000);
        desenharRelogio();
      }, 1000);
    }

    async function buscarRelogio() {
      try {
        var dados = await Api.relogio(false);
        var rel = dados && dados.relogio;
        if (rel && rel.horario_ntp) {
          var base = interpretarHorario(rel.horario_ntp);
          if (base) {
            iniciarRelogio(base, rel.fonte || 'ntp');
            return;
          }
        }
        iniciarRelogio(new Date(), 'indisponivel');
      } catch (e) {
        iniciarRelogio(new Date(), 'indisponivel');
      }
    }

    // ------------------------------------------------------------- botoes
    function desenharBotao() {
      C.limpar(botaoMarcar);
      var completo = estado.dia && estado.dia.cicloCompleto;
      var rotulo = C.el('span', { classe: 'marcacao-botao-rotulo' });
      var acao = C.el('span', { classe: 'marcacao-botao-acao' });

      if (estado.confirmacao) {
        rotulo.textContent = 'Registrado';
        acao.textContent = estado.confirmacao.rotulo + ' as ' + estado.confirmacao.horario;
        botaoMarcar.disabled = true;
        botaoMarcar.classList.add('marcacao-botao-feito');
      } else if (completo) {
        rotulo.textContent = 'Jornada concluida';
        acao.textContent = 'Ciclo completo';
        botaoMarcar.disabled = true;
        botaoMarcar.classList.remove('marcacao-botao-feito');
      } else if (estado.enviando) {
        rotulo.textContent = 'Registrando';
        acao.textContent = 'Aguarde...';
        botaoMarcar.disabled = true;
        botaoMarcar.classList.remove('marcacao-botao-feito');
      } else {
        rotulo.textContent = 'Proxima batida';
        acao.textContent = estado.dia && estado.dia.proximoRotulo
          ? estado.dia.proximoRotulo
          : 'Carregando...';
        botaoMarcar.disabled = !estado.dia || !estado.dia.proximo;
        botaoMarcar.classList.remove('marcacao-botao-feito');
      }

      botaoMarcar.appendChild(rotulo);
      botaoMarcar.appendChild(acao);

      // v4: o botao de saida acompanha o mesmo estado.
      atualizarBotaoSair();
    }

    // ------------------------------------------------------------- etapas
    function desenharEtapas() {
      C.limpar(areaEtapas);
      if (!estado.dia || !Array.isArray(estado.dia.ciclo)) {
        areaEtapas.appendChild(C.el('div', {
          classe: 'estado-vazio',
          texto: 'Carregando as batidas do dia.',
        }));
        return;
      }

      var marcacaoPorTipo = {};
      (estado.dia.marcacoes || []).forEach(function (m) {
        marcacaoPorTipo[m.tipo] = m;
      });

      estado.dia.ciclo.forEach(function (item, indice) {
        var registrada = marcacaoPorTipo[item.tipo];
        var classe = 'marcacao-etapa';
        var recemFeita = estado.confirmacao && estado.confirmacao.tipo === item.tipo;
        if (item.feito) classe += ' feita';
        else if (item.proximo) classe += ' proxima';
        else classe += ' pendente';
        if (recemFeita) classe += ' recem-feita';

        var marca = C.el('div', { classe: 'marcacao-etapa-marca' });
        if (item.feito) {
          marca.appendChild(C.el('span', { texto: '\u2713', 'aria-hidden': 'true' }));
        } else {
          marca.textContent = String(indice + 1);
        }

        var rotulo = C.el('div', { classe: 'marcacao-etapa-rotulo', texto: item.rotulo });

        var horario;
        if (registrada && registrada.horario) {
          horario = C.el('div', {
            classe: 'marcacao-etapa-horario',
            texto: registrada.horario,
          });
        } else {
          horario = C.el('div', { classe: 'marcacao-etapa-horario vazio' });
        }

        areaEtapas.appendChild(C.el('div', { classe: classe }, [marca, rotulo, horario]));
      });

      areaContagem.textContent = (estado.dia.total || 0) + '/4';

      C.limpar(areaTotal);
      areaTotal.appendChild(C.el('span', { texto: 'Batidas registradas hoje' }));
      areaTotal.appendChild(C.el('span', {
        classe: 'marcacao-total-valor',
        texto: (estado.dia.total || 0) + ' de 4',
      }));
    }

    // ------------------------------------------------------------ mensagens
    function limparAviso() {
      C.limpar(areaAviso);
    }

    function desenharConfirmacao() {
      C.limpar(areaConfirmacao);
      if (!estado.confirmacao) return;
      var conf = estado.confirmacao;
      var icone = C.el('div', { classe: 'marcacao-confirmacao-icone' }, [
        C.el('span', { texto: '\u2713', 'aria-hidden': 'true' }),
      ]);
      var corpo = C.el('div', { classe: 'marcacao-confirmacao-corpo' }, [
        C.el('span', { classe: 'marcacao-confirmacao-titulo', texto: 'Ponto registrado' }),
        C.el('span', {
          classe: 'marcacao-confirmacao-detalhe',
          texto: conf.rotulo + ' as ' + conf.horario,
        }),
      ]);
      areaConfirmacao.appendChild(
        C.el('div', { classe: 'marcacao-confirmacao', role: 'status' }, [icone, corpo])
      );
    }

    function mostrarConcluido() {
      C.limpar(areaAviso);
      var icone = C.el('span', {
        classe: 'marcacao-concluido-icone',
        texto: '\u2713',
        'aria-hidden': 'true',
      });
      var texto = C.el('p', { classe: 'marcacao-concluido-texto' });
      texto.appendChild(document.createTextNode(
        'Jornada completa. As quatro batidas do dia foram registradas.'
      ));
      texto.appendChild(document.createElement('br'));
      texto.appendChild(document.createTextNode(
        'O fechamento e o calculo do saldo ficam com a administracao.'
      ));
      areaAviso.appendChild(C.el('div', { classe: 'marcacao-concluido' }, [icone, texto]));
    }

    function mostrarErro(codigo, mensagemServidor, extras) {
      C.limpar(areaAviso);
      var traducao = traduzirErro(codigo);

      if (codigo === 'RELOGIO_DIVERGENTE') {
        var caixa = C.el('div', { classe: 'marcacao-bloqueio' });
        caixa.appendChild(C.el('span', {
          classe: 'marcacao-bloqueio-titulo',
          texto: traducao ? traducao.titulo : 'Marcacao bloqueada',
        }));
        caixa.appendChild(C.el('p', {
          classe: 'marcacao-bloqueio-texto',
          texto: traducao ? traducao.texto : (mensagemServidor || 'Marcacao bloqueada.'),
        }));
        if (extras && Number.isFinite(extras.deriva_segundos)) {
          caixa.appendChild(C.el('p', {
            classe: 'marcacao-bloqueio-texto',
            texto: 'Diferenca detectada: ' + Math.abs(extras.deriva_segundos) + ' segundos.',
          }));
        }
        caixa.appendChild(C.el('span', {
          classe: 'marcacao-bloqueio-codigo',
          texto: codigo,
        }));
        areaAviso.appendChild(caixa);
        return;
      }

      if (codigo === 'MARCACAO_DUPLICADA') {
        var espera = extras && Number.isFinite(extras.esperar_segundos)
          ? extras.esperar_segundos
          : null;
        areaAviso.appendChild(C.aviso(
          'alerta',
          traducao ? traducao.titulo : 'Marcacao recente',
          Number.isFinite(espera) && espera > 0
            ? 'Aguarde ' + espera + (espera === 1 ? ' segundo' : ' segundos') +
              ' antes de registrar outra batida.'
            : (traducao ? traducao.texto : (mensagemServidor || 'Aguarde alguns segundos.'))
        ));
        return;
      }

      if (traducao) {
        areaAviso.appendChild(C.aviso('erro', traducao.titulo, traducao.texto));
      } else {
        areaAviso.appendChild(C.aviso(
          'erro',
          'Nao foi possivel registrar',
          mensagemServidor || 'Erro desconhecido.'
        ));
      }
    }

    // ------------------------------------------------------------- estado
    function aplicarEstadoDia(dia) {
      estado.dia = dia;

      C.limpar(areaSaudacao);
      if (estado.colaborador) {
        areaSaudacao.appendChild(C.el('h1', {
          classe: 'marcacao-nome',
          texto: estado.colaborador.nome,
        }));
      }
      if (dia && dia.data) {
        areaSaudacao.appendChild(C.el('p', {
          classe: 'marcacao-data',
          texto: formatarDataLonga(dia.data),
        }));
      }

      desenharEtapas();
      desenharBotao();
      desenharConfirmacao();

      if (estado.confirmacao) {
        C.limpar(areaAviso);
        if (dia && dia.cicloCompleto) mostrarConcluido();
        return;
      }

      if (dia && dia.cicloCompleto) {
        mostrarConcluido();
      } else {
        limparAviso();
      }
    }

    async function carregarEstadoDia() {
      try {
        var dados = await Api.estadoDoDia(estado.colaborador.id);
        var dia = dados && dados.estado;
        if (!dia) {
          limparAviso();
          areaAviso.appendChild(C.aviso(
            'erro',
            'Nao foi possivel ler o dia',
            'O servidor respondeu sem o estado do dia.'
          ));
          return;
        }
        aplicarEstadoDia(dia);
      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SESSAO_EXPIRADA') {
          encerrarSessao('Sessao expirada. Entre novamente.');
          return;
        }
        limparAviso();
        areaAviso.appendChild(C.aviso(
          'erro',
          'Falha ao carregar o dia',
          e.mensagem || 'Erro desconhecido.'
        ));
      }
    }

    // ------------------------------------------------------------- marcar
    async function marcar() {
      if (estado.enviando) return;
      if (estado.confirmacao) return;
      if (!estado.dia || !estado.dia.proximo) return;

      if (!estado.sessao || !estado.sessao.token) {
        encerrarSessao('Sessao expirada. Entre novamente.');
        return;
      }

      var tipo = estado.dia.proximo;
      var rotuloTipo = estado.dia.proximoRotulo;

      estado.enviando = true;
      desenharBotao();
      limparAviso();

      try {
        var dados = await Api.marcar(estado.sessao.token, tipo);
        estado.sessao = null;

        var horarioMarcado =
          (dados && dados.marcacao && dados.marcacao.horario) ||
          (estado.relogioLocal
            ? doisDigitos(estado.relogioLocal.getHours()) + ':' +
              doisDigitos(estado.relogioLocal.getMinutes())
            : '--:--');

        estado.confirmacao = {
          tipo: tipo,
          rotulo: (dados && dados.marcacao && dados.marcacao.rotulo) || rotuloTipo || 'Batida',
          horario: horarioMarcado,
        };

        if (dados && dados.estado) {
          aplicarEstadoDia(dados.estado);
          if (!Array.isArray(dados.estado.ciclo)) {
            await carregarEstadoDia();
          }
        } else {
          await carregarEstadoDia();
        }

        // Confirmacao curta: 1,5 s e volta ao login.
        iniciarRetornoAoLogin();

        // Ressincroniza o relogio antes de sair (nao bloqueia a saida).
        buscarRelogio().catch(function () { /* silencioso */ });

      } catch (e) {
        if (e.codigo === 'NAO_AUTENTICADO' || e.codigo === 'SESSAO_EXPIRADA') {
          encerrarSessao('Sessao expirada. Entre novamente.');
          return;
        }

        mostrarErro(e.codigo, e.mensagem, e.dados || e);

        if (e.codigo === 'TIPO_INCORRETO') {
          estado.sessao = null;
          iniciarRetornoAoLogin('A sessao sera encerrada.');
        } else if (e.codigo === 'CICLO_COMPLETO') {
          estado.sessao = null;
          iniciarRetornoAoLogin('Jornada completa.');
        }
      } finally {
        estado.enviando = false;
        desenharBotao();
      }
    }

    /**
     * Mostra a confirmacao por 1,5 s e volta ao login.
     *
     * Nao ha contagem de segundos na interface: o tempo e curto demais para
     * numeros, e a barra de progresso some e volta em menos de dois segundos
     * — o que gera ruido visual. Em vez disso, uma linha discreta informa o
     * que vai acontecer.
     *
     * v4: C.limpar(areaSessao) tambem remove o botao "Sair sem registrar",
     * que ja nao faz sentido depois de registrar.
     */
    function iniciarRetornoAoLogin(prefixo) {
      if (estado.retornoAtivo) return;
      estado.retornoAtivo = true;
      C.limpar(areaSessao);
      areaSessao.appendChild(C.el('span', {
        classe: 'texto-pequeno',
        texto: prefixo || 'Voltando ao inicio...',
      }));
      estado.timeoutRetorno = setTimeout(function () {
        estado.timeoutRetorno = null;
        encerrarSessao(null);
      }, MS_CONFIRMACAO);
    }

    // ------------------------------------------------------------- montagem
    async function carregarTela() {
      estado.sessao = lerSessao();
      if (!estado.sessao || !estado.sessao.token || !estado.sessao.colaborador) {
        encerrarSessao('Entre novamente para registrar o ponto.');
        return;
      }
      estado.colaborador = estado.sessao.colaborador;

      container.appendChild(C.el('div', { classe: 'marcacao-pagina' }, [
        C.el('section', { classe: 'marcacao-acao' }, [
          areaSaudacao,
          areaConfirmacao,
          areaRelogio,
          botaoMarcar,
          areaAviso,
          areaSessao,
        ]),
        C.el('section', { classe: 'marcacao-lista' }, [
          C.el('h2', { classe: 'marcacao-lista-titulo' }, [
            C.el('span', { texto: 'Batidas de hoje' }),
            areaContagem,
          ]),
          areaEtapas,
          areaTotal,
        ]),
      ]));

      botaoMarcar.addEventListener('click', marcar);

      // v4: saida antecipada.
      botaoSair.addEventListener('click', sairSemMarcar);

      var validade = Number(estado.sessao.validadeSegundos) || 25;
      var contador = criarContadorSessao(validade, {
        rotulo: function (s) {
          if (s <= 0) return 'Sessao encerrada';
          return 'Sessao: ' + s + 's';
        },
        aoExpirar: function () {
          encerrarSessao('Sessao expirada. Entre novamente.');
        },
      });

      areaSessao.appendChild(C.el('span', {
        classe: 'texto-pequeno',
        texto: 'Tempo para registrar',
      }));
      areaSessao.appendChild(contador.elemento);
      // v4: o botao entra depois do contador, na mesma area.
      areaSessao.appendChild(botaoSair);

      contador.iniciar();
      estado.contadorSessao = contador;

      await Promise.all([buscarRelogio(), carregarEstadoDia()]);
    }

    var promessa = carregarTela();

    return {
      destruir: function () {
        if (estado.intervaloRelogio) {
          clearInterval(estado.intervaloRelogio);
          estado.intervaloRelogio = null;
        }
        if (estado.contadorSessao) {
          estado.contadorSessao.parar();
          estado.contadorSessao = null;
        }
        if (estado.timeoutRetorno) {
          clearTimeout(estado.timeoutRetorno);
          estado.timeoutRetorno = null;
        }
        if (promessa && typeof promessa.catch === 'function') {
          promessa.catch(function () { /* silencioso na saida */ });
        }
      },
    };
  }

  global.Telas = global.Telas || {};
  global.Telas.marcacao = montar;
})(window);