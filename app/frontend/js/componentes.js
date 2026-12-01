// ============================================================================
// Componentes compartilhados de interface
//
// Nada aqui conhece regra de negocio. Sao apenas fabricas de DOM e
// utilitarios de apresentacao, usados por todas as telas.
//
// Padrao de DOM: sem innerHTML com dado do usuario. Todo texto entra por
// textContent, para nao abrir porta para injecao. innerHTML so e usado em
// templates estaticos, sem interpolacao.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v2 (11/11/2026) — navAdmin (divida 35)
//
// PROBLEMA: a barra de navegacao administrativa estava copiada em CINCO
// arquivos de tela — admin.js, colaboradores.js, escala.js, dashboard.js e
// triagem.js. Cada um montava os itens a sua maneira:
//
//   admin.js          funcao navegacao(ativo, colaboradores, admins)
//                     'texto:' nos itens sem contagem, filhos-array nos outros
//   colaboradores.js  inline; 'texto:' nos inativos, filhos-array no ativo
//   escala.js         inline; 'texto:' nos tres itens
//   dashboard.js      inline; filhos-array em todos, 5 itens
//   triagem.js        inline; filhos-array em todos, 5 itens
//
// Resultado pratico: a barra aparecia com 3 itens em tres telas e 5 em duas,
// com rotulos divergentes ('Visao geral' contra 'Inicio') e, na tela de
// triagem, os itens antigos renderizavam como TEXTO COLADO, porque o
// atributo 'texto' e textContent e apagava a estrutura. Foi esse o defeito
// visual que consumiu metade da Etapa 10.
//
// E toda tela nova exigia editar as anteriores, o que garantia que a
// inconsistencia voltaria na tela seguinte.
//
// CORRECAO: navAdmin(rotaAtiva, opcoes) aqui, e as telas consomem.
//
// POR QUE OS ROTULOS FICAM AQUI, E NAO EM CADA TELA:
// eram cinco copias da mesma lista. Com o mapa ITENS_ADMIN, um rotulo novo
// se muda em um lugar. O custo e que este arquivo passa a conhecer os nomes
// das rotas administrativas — aceitavel, porque e uma lista de NAVEGACAO,
// nao de regra de negocio.
//
// ORDEM E ROTULOS sao os mesmos da Etapa 10, quando as cinco telas foram
// unificadas: Inicio, Painel, Triagem, Colaboradores, Escalas. 'Inicio' e
// curto de proposito — cinco itens com o mais longo deles em 'Visao geral'
// estouram a largura em telas de 1280.
//
// ATENCAO AO CONTRATO DO el(): o atributo 'texto' vira textContent e APAGA
// os filhos. Por isso NENHUM item usa 'texto' quando tem contagem — sempre
// filhos-array com el('span'). Era exatamente essa mistura que quebrava.
// ============================================================================
(function (global) {
  'use strict';

  /**
   * Cria um elemento com atributos e filhos.
   * filhos aceita string (vira textNode) ou Node.
   */
  function el(tag, atributos, filhos) {
    var elemento = document.createElement(tag);
    var attrs = atributos || {};

    Object.keys(attrs).forEach(function (chave) {
      var valor = attrs[chave];
      if (valor === null || valor === undefined || valor === false) return;

      if (chave === 'classe' || chave === 'className') {
        elemento.className = valor;
      } else if (chave === 'texto') {
        elemento.textContent = String(valor);
      } else if (chave === 'html') {
        // Uso restrito a template estatico, sem dado de usuario
        elemento.innerHTML = valor;
      } else if (chave.indexOf('on') === 0 && typeof valor === 'function') {
        elemento.addEventListener(chave.slice(2).toLowerCase(), valor);
      } else if (chave === 'dataset' && typeof valor === 'object') {
        Object.keys(valor).forEach(function (k) {
          elemento.dataset[k] = valor[k];
        });
      } else if (valor === true) {
        elemento.setAttribute(chave, '');
      } else {
        elemento.setAttribute(chave, String(valor));
      }
    });

    var lista = Array.isArray(filhos) ? filhos : (filhos === undefined ? [] : [filhos]);

    lista.forEach(function (filho) {
      if (filho === null || filho === undefined || filho === false) return;
      if (typeof filho === 'string' || typeof filho === 'number') {
        elemento.appendChild(document.createTextNode(String(filho)));
      } else {
        elemento.appendChild(filho);
      }
    });

    return elemento;
  }

  /**
   * Limpa um elemento.
   */
  function limpar(elemento) {
    while (elemento && elemento.firstChild) {
      elemento.removeChild(elemento.firstChild);
    }
    return elemento;
  }

  // ---------------------------------------------------------------- toast
  var tempoToast = null;

  function toast(mensagem, tipo) {
    var area = document.getElementById('toast-area');
    if (!area) return;

    var classe = 'toast';
    if (tipo === 'sucesso') classe += ' toast-sucesso';
    if (tipo === 'erro') classe += ' toast-erro';

    // role=alert no erro e role=status no sucesso: o erro e anunciado na hora
    // (assertive), o sucesso espera a fala atual terminar (polite).
    var item = el('div', {
      classe: classe,
      texto: mensagem,
      role: tipo === 'erro' ? 'alert' : 'status',
    });
    area.appendChild(item);

    if (tempoToast) clearTimeout(tempoToast);
    tempoToast = setTimeout(function () {
      item.style.opacity = '0';
      item.style.transition = 'opacity 0.2s';
      setTimeout(function () {
        if (item.parentNode) item.parentNode.removeChild(item);
      }, 220);
    }, 3500);
  }

  // ---------------------------------------------------------------- modal
  var modalResolve = null;

  /**
   * Modal de confirmacao. Devolve Promise<boolean>.
   *
   * opcoes: { titulo, mensagem, confirmar, cancelar, perigo }
   */
  function confirmarModal(opcoes) {
    var op = opcoes || {};
    var fundo = document.getElementById('modal-fundo');
    var tituloEl = document.getElementById('modal-titulo');
    var corpoEl = document.getElementById('modal-corpo');
    var acoesEl = document.getElementById('modal-acoes');

    if (!fundo) return Promise.resolve(false);

    tituloEl.textContent = op.titulo || 'Confirmar';
    limpar(corpoEl);

    if (op.mensagem) {
      corpoEl.appendChild(el('p', { texto: op.mensagem }));
    }
    if (op.conteudo) {
      corpoEl.appendChild(op.conteudo);
    }

    limpar(acoesEl);

    var btnCancelar = el('button', {
      classe: 'botao botao-secundario',
      texto: op.cancelar || 'Cancelar',
      type: 'button',
    });
    var btnConfirmar = el('button', {
      classe: 'botao' + (op.perigo ? ' botao-perigo' : ''),
      texto: op.confirmar || 'Confirmar',
      type: 'button',
    });

    btnCancelar.addEventListener('click', function () {
      fecharModal(false);
    });
    btnConfirmar.addEventListener('click', function () {
      fecharModal(true);
    });

    acoesEl.appendChild(btnCancelar);
    acoesEl.appendChild(btnConfirmar);

    fundo.hidden = false;
    btnConfirmar.focus();

    return new Promise(function (resolve) {
      modalResolve = resolve;
    });
  }

  function fecharModal(resultado) {
    var fundo = document.getElementById('modal-fundo');
    if (fundo) {
      fundo.hidden = true;
      // Nao deixa a marca de "nao fecha no fundo" vazar para o proximo modal.
      delete fundo.dataset.fundoFecha;
      delete fundo.dataset.tamanho;
    }
    if (modalResolve) {
      modalResolve(Boolean(resultado));
      modalResolve = null;
    }
  }

  // Fecha o modal com ESC e clique no fundo — QUANDO O MODAL PERMITE.
  //
  // v2 (01/12/2026) — o modal de formulario (cadastro/edicao de colaborador)
  // nao deve fechar por clique acidental no fundo: a pessoa perde tudo o que
  // digitou por um clique fora. Quem abre pode marcar `fundoFecha = false`
  // no elemento #modal-fundo; nesse caso so os botoes fecham.
  //
  // O padrao continua true para os dialogos de confirmacao, que nao tem
  // nada a perder.
  function fundoFecha() {
    var fundo = document.getElementById('modal-fundo');
    if (!fundo) return false;
    return fundo.dataset.fundoFecha !== 'nao';
  }

  document.addEventListener('keydown', function (e) {
    var fundo = document.getElementById('modal-fundo');
    if (fundo && !fundo.hidden && e.key === 'Escape' && fundoFecha()) {
      fecharModal(false);
    }
  });

  document.addEventListener('click', function (e) {
    var fundo = document.getElementById('modal-fundo');
    if (fundo && e.target === fundo && fundoFecha()) {
      fecharModal(false);
    }
  });

  // ------------------------------------------------------------- mensagens
  /**
   * Bloco de aviso. tipo: 'erro' | 'alerta' | 'info'
   */
  function aviso(tipo, titulo, mensagem) {
    var classe = 'aviso aviso-' + (tipo || 'info');
    var wrapper = el('div', { classe: classe, role: 'alert' });

    if (titulo) {
      wrapper.appendChild(el('span', { classe: 'aviso-titulo', texto: titulo }));
    }
    if (mensagem) {
      wrapper.appendChild(document.createTextNode(mensagem));
    }

    return wrapper;
  }

  // ---------------------------------------------------------------- cartao
  function cartao(titulo, conteudo, destaque) {
    var classe = 'cartao' + (destaque ? ' cartao-destaque' : '');
    var caixa = el('div', { classe: classe });

    if (titulo) {
      caixa.appendChild(el('h2', { classe: 'cartao-titulo', texto: titulo }));
    }

    var filhos = Array.isArray(conteudo) ? conteudo : [conteudo];
    filhos.forEach(function (c) {
      if (c) caixa.appendChild(c);
    });

    return caixa;
  }

  /**
   * Selo de estado.
   * variante: 'verde' | 'cinza' | 'vermelho' | 'ambar'
   */
  function selo(texto, variante) {
    return el('span', {
      classe: 'selo selo-' + (variante || 'cinza'),
      texto: texto,
    });
  }

  // --------------------------------------------------------------- tabela
  /**
   * Tabela generica.
   * colunas: [{ chave, rotulo, alinhamento }]
   * linhas:  array de objetos
   * vazioMensagem: texto quando nao ha linhas
   */
  function tabela(colunas, linhas, vazioMensagem) {
    var area = el('div', { classe: 'tabela-area' });

    if (!linhas || linhas.length === 0) {
      area.appendChild(el('div', {
        classe: 'estado-vazio',
        texto: vazioMensagem || 'Nenhum registro encontrado.',
      }));
      return area;
    }

    var thead = el('thead');
    var trCabecalho = el('tr');
    colunas.forEach(function (c) {
      trCabecalho.appendChild(el('th', {
        texto: c.rotulo,
        classe: c.alinhamento === 'direita' ? 'numero' : '',
      }));
    });
    thead.appendChild(trCabecalho);

    var tbody = el('tbody');
    linhas.forEach(function (linha) {
      var tr = el('tr');
      colunas.forEach(function (c) {
        var valor = typeof c.valor === 'function' ? c.valor(linha) : linha[c.chave];
        var td = el('td', {
          classe: c.alinhamento === 'direita' ? 'numero'
               : c.alinhamento === 'centro' ? 'centralizado' : '',
        });

        if (valor instanceof Node) {
          td.appendChild(valor);
        } else {
          td.textContent = valor === null || valor === undefined ? '--' : String(valor);
        }

        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });

    area.appendChild(el('table', null, [thead, tbody]));
    return area;
  }

  // ------------------------------------------------------------ formatacao
  /**
   * dd/mm/aaaa a partir de YYYY-MM-DD.
   */
  function dataBr(iso) {
    if (!iso || typeof iso !== 'string') return '--';
    var partes = iso.slice(0, 10).split('-');
    if (partes.length !== 3) return iso;
    return partes[2] + '/' + partes[1] + '/' + partes[0];
  }

  /**
   * dd/mm/aaaa hh:mm a partir de 'YYYY-MM-DD HH:MM:SS'.
   *
   * Existe porque dataBr corta no dia e o administrador precisa ver a HORA
   * da decisao de triagem — saber que foi "11/11" nao basta para conferir
   * ordem de eventos. Segundos sao descartados: poluem sem informar.
   *
   * Defensiva: entrada sem hora devolve so a data; entrada invalida devolve
   * a string original, para a linha mostrar algo em vez de vazio.
   *
   * ATENCAO: a tela de triagem chegou a chamar dataHoraBr antes de ele
   * existir, e o TypeError derrubava o forEach deixando o bloco de decididos
   * vazio. Por isso a funcao agora e exportada e testada.
   */
  function dataHoraBr(valor) {
    if (!valor || typeof valor !== 'string') return '--';

    var bruto = valor.trim().replace('T', ' ');
    var partes = bruto.split(' ');

    if (partes.length === 0 || !partes[0]) return bruto;

    var somenteData = partes[0].split('-');
    if (somenteData.length !== 3) return bruto;

    var data = somenteData[2] + '/' + somenteData[1] + '/' + somenteData[0];

    if (partes.length < 2) return data;

    var hora = partes[1].split(':');
    if (hora.length < 2) return data;

    return data + ' ' + hora[0] + ':' + hora[1];
  }

  /**
   * mm/aaaa a partir de YYYY-MM.
   */
  function mesBr(mes) {
    if (!mes || typeof mes !== 'string') return '--';
    var partes = mes.split('-');
    if (partes.length !== 2) return mes;
    return partes[1] + '/' + partes[0];
  }

  /**
   * Minutos em HH:MM, com sinal quando negativo.
   */
  function minutosHhMm(minutos) {
    if (minutos === null || minutos === undefined || !Number.isFinite(minutos)) {
      return '--:--';
    }

    var sinal = minutos < 0 ? '-' : '';
    var abs = Math.abs(minutos);
    var h = Math.floor(abs / 60);
    var m = Math.round(abs % 60);

    return sinal +
      String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  /**
   * Mes corrente em YYYY-MM.
   */
  function mesAtual() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  }

  /**
   * Data de hoje em YYYY-MM-DD.
   */
  function hojeIso() {
    var d = new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  // ------------------------------------------------------ navegacao admin
  /**
   * Itens da navegacao administrativa, na ordem de exibicao.
   *
   * Fonte unica. Antes da v2 esta lista estava copiada em cinco arquivos.
   * 'Inicio' e deliberadamente curto: cinco abas precisam caber em 1280px.
   */
  var ITENS_ADMIN = [
    { rota: 'admin', rotulo: 'Inicio' },
    { rota: 'dashboard', rotulo: 'Painel' },
    { rota: 'triagem', rotulo: 'Triagem' },
    { rota: 'colaboradores', rotulo: 'Colaboradores' },
    { rota: 'escala', rotulo: 'Escalas' },
  ];

  /**
   * Barra de navegacao das telas administrativas.
   *
   * rotaAtiva: nome da rota atual, sem '#/' (ex.: 'triagem').
   * opcoes.contagens: objeto { colaboradores: 6 } — contagem opcional por
   *   rota, exibida como selo ao lado do rotulo. Rotas sem contagem ficam
   *   sem selo.
   *
   * CONTRATO: item com contagem NUNCA usa o atributo 'texto'. O el() trata
   * 'texto' como textContent e apagaria os filhos — foi assim que a barra
   * virou texto colado na tela de triagem.
   */
  function navAdmin(rotaAtiva, opcoes) {
    var op = opcoes || {};
    var contagens = op.contagens || {};

    function item(entrada) {
      var filhos = [el('span', { texto: entrada.rotulo })];
      var contagem = contagens[entrada.rota];

      if (contagem !== null && contagem !== undefined) {
        filhos.push(el('span', { classe: 'contagem', texto: String(contagem) }));
      }

      return el('a', {
        href: '#/' + entrada.rota,
        classe: 'admin-nav-item' + (entrada.rota === rotaAtiva ? ' ativo' : ''),
      }, filhos);
    }

    var filhos = ITENS_ADMIN.map(item);

    return el('nav', {
      classe: 'admin-nav',
      'aria-label': 'Secoes administrativas',
    }, filhos);
  }

  // ---------------------------------------------------------------- estados
  /**
   * Indicador de carregamento.
   *
   * role="status" + aria-live="polite": o leitor de tela anuncia "Carregando
   * colaboradores" quando o estado muda. Antes era so um spinner visual —
   * quem usa leitor ficava sem saber que a tela estava buscando dado, e nos
   * casos em que a lista demora 2 s isso le como tela travada.
   *
   * aria-busy=true marca a regiao como em transicao; o consumidor troca o
   * conteudo quando o dado chega.
   */
  function carregando(texto) {
    var caixa = el('div', {
      classe: 'carregando',
      role: 'status',
      'aria-live': 'polite',
      'aria-busy': 'true',
    }, [
      el('div', { classe: 'spinner', 'aria-hidden': 'true' }),
      el('p', { texto: texto || 'Carregando.' }),
    ]);
    return caixa;
  }

  function estadoVazio(texto) {
    return el('div', { classe: 'estado-vazio', texto: texto || 'Nada por aqui.' });
  }

  global.Componentes = {
    el: el,
    limpar: limpar,
    toast: toast,
    confirmarModal: confirmarModal,
    fecharModal: fecharModal,
    aviso: aviso,
    cartao: cartao,
    selo: selo,
    tabela: tabela,
    dataBr: dataBr,
    dataHoraBr: dataHoraBr,
    mesBr: mesBr,
    minutosHhMm: minutosHhMm,
    mesAtual: mesAtual,
    hojeIso: hojeIso,
    navAdmin: navAdmin,
    carregando: carregando,
    estadoVazio: estadoVazio,
  };
})(window);