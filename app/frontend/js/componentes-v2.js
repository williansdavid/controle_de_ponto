// ============================================================================
// Componentes v2 — extensao de Componentes (design v2)
//
// POR QUE UM ARQUIVO DE EXTENSAO, E NAO UMA NOVA VERSAO DO componentes.js
//   O componentes.js atual e consumido pelas oito telas. Reescreve-lo inteiro,
//   mesmo preservando tudo, e risco sem retorno: qualquer linha perdida na
//   transcricao quebra uma tela que hoje funciona.
//   Este arquivo apenas ACRESCENTA e SOBRESCREVE referencias em
//   window.Componentes. Rollback = apagar a tag <script>.
//
// ORDEM DE CARGA (index.html):
//   api.js -> componentes.js -> componentes-v2.js -> roteador.js -> telas/*.js
//   Precisa vir DEPOIS de componentes.js e ANTES das telas, porque as telas
//   capturam a referencia em `var C = global.Componentes;` no momento da carga.
//   Como o objeto e mutado no lugar (nao substituido), a referencia continua
//   valida mesmo se a ordem inverter — mas manter a ordem correta e o certo.
//
// O QUE ESTE ARQUIVO ACRESCENTA
//   icone(nome)            svg inline, traco Lucide, aria-hidden
//   diaSemana(iso)         "Segunda-feira" a partir de "YYYY-MM-DD"
//   iniciais(nome)         "WS" a partir de "Willians Souza"
//   mesExtenso(mes)        "Novembro 2026"
//   mesExtensoLongo(mes)   "Novembro de 2026"
//   somarMes(mes, delta)   "2026-11" + 1 -> "2026-12"
//   timelineCiclo(...)     as quatro etapas do ciclo com conectores
//   esqueleto(quantidade)  cards de carregamento com shimmer
//
// O QUE ESTE ARQUIVO SOBRESCREVE
//   navAdmin       aceita contadores; adiciona badge; mantem retrocompat
//   estadoVazio    card com icone, titulo e subtitulo
//   toast          icone e borda esquerda colorida
//   carregando     mantido, mas as telas novas usam esqueleto()
//
// ---------------------------------------------------------------------------
// v7 (25/11/2026) — AUDITORIA NA BARRA
//
//   ITENS_ADMIN passa de OITO para NOVE. ROTAS_NEUTRAS ganha 'auditoria'.
//   Nenhum icone novo, nenhuma assinatura alterada, nenhuma tela existente
//   afetada: navAdmin(rota) e navAdmin(rota, { contagens }) continuam
//   funcionando exatamente como antes.
//
//   ORDEM FINAL: Inicio, Painel, Triagem, Colaboradores, Escalas, Fechamento,
//   Relatorios, Ciencia, Auditoria. Sao nove itens.
//
//   A DECISAO DE NAO AGRUPAR — REGISTRADA COM O CUSTO
//
//   O v6 declarou que a decisao de agrupar alguma tela como aba interna ficaria
//   para quando as nove existissem, medidas no navegador. A decisao foi tomada:
//   nove itens diretos, sem agrupamento. O custo declarado e que a barra passa
//   a ser o elemento mais apertado da interface em 1280px.
//
//   O CRITERIO DE ACEITE NAO E ESTETICO: e que nenhum item fique inacessivel
//   por overflow. Se a barra cortar, a correcao e em admin-v2.css (overflow-x
//   ou padding lateral reduzido), nao a volta para oito.
//
//   POR QUE AUDITORIA ENTRA COMO ITEM E NAO COMO BOTAO DENTRO DE RELATORIOS:
//   Auditoria nao depende de emissao. Ela responde "a trilha de ajuste deste
//   periodo esta integra?", pergunta que existe mesmo em mes sem nenhuma
//   emissao. Botao dentro de Relatorios criaria dependencia que o dominio nao
//   tem — a cadeia de ajuste nasce da triagem, nao da emissao.
//
// ---------------------------------------------------------------------------
// v6 (18/11/2026) — RELATORIOS E CIENCIA NA BARRA
//
//   ITENS_ADMIN passa de cinco para OITO. ROTAS_NEUTRAS ganha 'relatorios' e
//   'ciencia'. Nenhum icone novo, nenhuma assinatura alterada, nenhuma tela
//   existente afetada: navAdmin(rota) e navAdmin(rota, { contagens }) continuam
//   funcionando exatamente como antes.
//
//   ORDEM FINAL: Inicio, Painel, Triagem, Colaboradores, Escalas, Fechamento,
//   Relatorios, Ciencia. Sao oito itens.
//
//   CIENCIA COMO ITEM DE MENU — DECISAO REVISTA A PEDIDO, COM O CUSTO DECLARADO
//
//   A recomendacao anterior era nao dar item de menu a Ciencia, porque ela so
//   existe a partir de uma emissao e um item de menu abriria uma tela sem
//   contexto. A decisao foi revista pelo usuario em 18/11/2026.
//
//   O que muda na pratica: #/ciencia sem o parametro ?emissao=N cai no estado
//   "Nenhuma emissao selecionada", que a tela ja implementa com aviso e botao
//   para Relatorios. Nao e tela quebrada — e tela que orienta. O custo real e
//   um clique a mais em quem entra por ali em vez de entrar pela emissao.
//
// ---------------------------------------------------------------------------
// v5 (18/11/2026) — ITEM DE FECHAMENTO NA BARRA
//   ITENS_ADMIN passa de cinco para seis. ROTAS_NEUTRAS ganha 'fechamento'.
//
// ---------------------------------------------------------------------------
// v4 (17/11/2026) — QUATRO ICONES NOVOS
//
//   lapis     editar linha de tabela
//   chave     trocar senha
//   download  exportar
//   busca     campo de busca
//
//   Adicionados para a tela de colaboradores, que usava botoes de texto
//   ("Editar", "Senha") nas linhas da tabela. Texto em coluna de acoes alarga
//   a ultima celula e obriga o olho a ler duas palavras por linha quando o
//   padrao da tabela e icone. Nenhum icone existente foi alterado.
//
// NADA DE REGRA DE NEGOCIO AQUI. So fabrica de DOM e formatacao.
// ============================================================================
(function (global) {
  'use strict';
  var C = global.Componentes;
  if (!C) return;
  var el = C.el;
  // ---------------------------------------------------------------------------
  // ICONES
  //
  // SVG inline, viewBox 24x24, stroke="currentColor", sem preenchimento.
  // Traco no estilo Lucide: stroke-width 2, linecap e linejoin arredondados.
  // aria-hidden="true" porque todo icone aqui acompanha texto visivel — um
  // leitor de tela que anunciasse "imagem" ao lado de "Decidir" so atrapalharia.
  //
  // Construido com createElementNS, nao innerHTML: o padrao do projeto proibe
  // innerHTML com dado variavel. O path e estatico, mas manter o padrao evita
  // que a proxima pessoa use a mesma funcao para conteudo dinamico.
  // ---------------------------------------------------------------------------
  var SVG_NS = 'http://www.w3.org/2000/svg';
  function criarSvg(caminhos, tamanho) {
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var t = tamanho || 18;
    svg.setAttribute('width', String(t));
    svg.setAttribute('height', String(t));
    caminhos.forEach(function (def) {
      var no = document.createElementNS(SVG_NS, def[0]);
      var attrs = def[1];
      Object.keys(attrs).forEach(function (k) {
        no.setAttribute(k, attrs[k]);
      });
      svg.appendChild(no);
    });
    return svg;
  }
  var ICONES = {
    relogio: function () {
      return criarSvg([
        ['circle', { cx: '12', cy: '12', r: '10' }],
        ['polyline', { points: '12 6 12 12 16 14' }],
      ]);
    },
    grafico: function () {
      return criarSvg([
        ['line', { x1: '12', y1: '20', x2: '12', y2: '10' }],
        ['line', { x1: '18', y1: '20', x2: '18', y2: '4' }],
        ['line', { x1: '6', y1: '20', x2: '6', y2: '16' }],
      ]);
    },
    mais: function () {
      return criarSvg([
        ['line', { x1: '12', y1: '5', x2: '12', y2: '19' }],
        ['line', { x1: '5', y1: '12', x2: '19', y2: '12' }],
      ]);
    },
    calendario: function () {
      return criarSvg([
        ['rect', { x: '3', y: '4', width: '18', height: '18', rx: '2' }],
        ['line', { x1: '16', y1: '2', x2: '16', y2: '6' }],
        ['line', { x1: '8', y1: '2', x2: '8', y2: '6' }],
        ['line', { x1: '3', y1: '10', x2: '21', y2: '10' }],
      ]);
    },
    'chevron-esq': function () {
      return criarSvg([['polyline', { points: '15 18 9 12 15 6' }]]);
    },
    'chevron-dir': function () {
      return criarSvg([['polyline', { points: '9 18 15 12 9 6' }]]);
    },
    'chevron-baixo': function () {
      return criarSvg([['polyline', { points: '6 9 12 15 18 9' }]]);
    },
    usuario: function () {
      return criarSvg([
        ['path', { d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' }],
        ['circle', { cx: '12', cy: '7', r: '4' }],
      ]);
    },
    documento: function () {
      return criarSvg([
        ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
        ['polyline', { points: '14 2 14 8 20 8' }],
        ['line', { x1: '16', y1: '13', x2: '8', y2: '13' }],
        ['line', { x1: '16', y1: '17', x2: '8', y2: '17' }],
      ]);
    },
    'check-circulo': function () {
      return criarSvg([
        ['path', { d: 'M22 11.08V12a10 10 0 1 1-5.93-9.14' }],
        ['polyline', { points: '22 4 12 14.01 9 11.01' }],
      ]);
    },
    info: function () {
      return criarSvg([
        ['circle', { cx: '12', cy: '12', r: '10' }],
        ['line', { x1: '12', y1: '16', x2: '12', y2: '12' }],
        ['line', { x1: '12', y1: '8', x2: '12.01', y2: '8' }],
      ]);
    },
    alvo: function () {
      return criarSvg([
        ['circle', { cx: '12', cy: '12', r: '10' }],
        ['circle', { cx: '12', cy: '12', r: '6' }],
        ['circle', { cx: '12', cy: '12', r: '2' }],
      ]);
    },
    sair: function () {
      return criarSvg([
        ['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }],
        ['polyline', { points: '16 17 21 12 16 7' }],
        ['line', { x1: '21', y1: '12', x2: '9', y2: '12' }],
      ]);
    },
    // --- v4: icones de acao -------------------------------------------------
    lapis: function () {
      return criarSvg([
        ['path', {
          d: 'M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z',
        }],
        ['path', { d: 'm15 5 4 4' }],
      ]);
    },
    chave: function () {
      return criarSvg([
        ['circle', { cx: '7.5', cy: '15.5', r: '5.5' }],
        ['path', { d: 'm21 2-9.6 9.6' }],
        ['path', { d: 'm15.5 7.5 3 3' }],
      ]);
    },
    download: function () {
      return criarSvg([
        ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
        ['polyline', { points: '7 10 12 15 17 10' }],
        ['line', { x1: '12', y1: '15', x2: '12', y2: '3' }],
      ]);
    },
    busca: function () {
      return criarSvg([
        ['circle', { cx: '11', cy: '11', r: '8' }],
        ['line', { x1: '21', y1: '21', x2: '16.65', y2: '16.65' }],
      ]);
    },

    // --- icones do menu administrativo (v10, 01/12/2026) ------------------
    // O menu tinha nove itens todos com `icone: null`, e por isso parecia
    // uma lista de links em vez de um sistema. Estes seis completam os nove
    // (Inicio usa 'casa', Painel usa 'grafico', Triagem usa 'alvo'). Traco
    // unico de 2px, 24x24, mesmo peso visual dos existentes.
    casa: function () {
      return criarSvg([
        ['path', { d: 'M3 10.5 12 3l9 7.5' }],
        ['path', { d: 'M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5' }],
        ['path', { d: 'M9.5 21v-6h5v6' }],
      ]);
    },
    pessoas: function () {
      return criarSvg([
        ['circle', { cx: '9', cy: '8', r: '3.2' }],
        ['path', { d: 'M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5' }],
        ['path', { d: 'M16 5.2a3 3 0 0 1 0 5.6' }],
        ['path', { d: 'M18 20c0-2.5-1-4.2-2.5-5.2' }],
      ]);
    },
    escala: function () {
      return criarSvg([
        ['rect', { x: '3', y: '5', width: '18', height: '16', rx: '2' }],
        ['line', { x1: '3', y1: '10', x2: '21', y2: '10' }],
        ['line', { x1: '8', y1: '3', x2: '8', y2: '7' }],
        ['line', { x1: '16', y1: '3', x2: '16', y2: '7' }],
        ['line', { x1: '7.5', y1: '14', x2: '11', y2: '14' }],
        ['line', { x1: '7.5', y1: '17.5', x2: '14', y2: '17.5' }],
      ]);
    },
    fechar: function () {
      return criarSvg([
        ['rect', { x: '4', y: '3', width: '16', height: '18', rx: '2' }],
        ['path', { d: 'M8 12.5l2.7 2.7L16.5 9' }],
      ]);
    },
    relatorio: function () {
      return criarSvg([
        ['path', { d: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z' }],
        ['polyline', { points: '14 3 14 8 19 8' }],
        ['line', { x1: '9', y1: '13', x2: '15', y2: '13' }],
        ['line', { x1: '9', y1: '17', x2: '13', y2: '17' }],
      ]);
    },
    assinatura: function () {
      return criarSvg([
        ['path', { d: 'M3 17c2.5-1 3.5-7 5-7s1 5 2.5 5 2-3 3.5-3' }],
        ['line', { x1: '3', y1: '20.5', x2: '21', y2: '20.5' }],
        ['circle', { cx: '18.5', cy: '6.5', r: '2.5' }],
      ]);
    },
    escudo: function () {
      return criarSvg([
        ['path', { d: 'M12 2.5 20 6v6c0 5-3.4 8.3-8 9.5C7.4 20.3 4 17 4 12V6z' }],
        ['path', { d: 'M8.8 12.2l2.3 2.3 4.1-4.4' }],
      ]);
    },
  };
  /**
   * Devolve um <svg> com aria-hidden. Nome desconhecido devolve null, para o
   * chamador decidir — nunca um svg vazio, que renderiza como espaco fantasma.
   */
  function icone(nome, tamanho) {
    var fabrica = ICONES[nome];
    if (!fabrica) return null;
    return fabrica(tamanho);
  }
  // ---------------------------------------------------------------------------
  // FORMATACAO
  // ---------------------------------------------------------------------------
  /**
   * "2026-11-16" -> "Segunda-feira".
   *
   * POR QUE O T12:00:00 E OBRIGATORIO
   *   new Date('2026-11-16') sem hora e interpretado como UTC meia-noite. Em
   *   fuso de Brasilia (UTC-3) isso vira 15/11 as 21h — domingo. O dia da
   *   semana sairia errado em TODAS as datas. Ancorar ao meio-dia local deixa
   *   12 horas de folga para qualquer fuso entre UTC-11 e UTC+12.
   */
  function diaSemana(iso) {
    if (!iso || typeof iso !== 'string') return '';
    var d = new Date(iso.slice(0, 10) + 'T12:00:00');
    if (isNaN(d.getTime())) return '';
    var nomes = [
      'Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira',
      'Quinta-feira', 'Sexta-feira', 'Sábado',
    ];
    return nomes[d.getDay()] || '';
  }
  /**
   * "Willians David" -> "WD". "Pendencia do dia" -> "PD".
   * Duas primeiras palavras, primeira letra de cada, maiuscula.
   */
  function iniciais(nome) {
    var bruto = String(nome || '').trim();
    if (!bruto) return '--';
    var partes = bruto.split(/\s+/).filter(function (p) { return p.length > 0; });
    if (partes.length === 0) return '--';
    if (partes.length === 1) {
      return partes[0].slice(0, 2).toUpperCase();
    }
    return (partes[0].charAt(0) + partes[1].charAt(0)).toUpperCase();
  }
  var MESES = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
  ];
  /** "2026-11" -> "Novembro 2026" */
  function mesExtenso(mes) {
    if (!mes || typeof mes !== 'string') return '--';
    var partes = mes.split('-');
    if (partes.length !== 2) return mes;
    var indice = parseInt(partes[1], 10) - 1;
    if (indice < 0 || indice > 11) return mes;
    return MESES[indice] + ' ' + partes[0];
  }
  /** "2026-11" -> "Novembro de 2026" */
  function mesExtensoLongo(mes) {
    if (!mes || typeof mes !== 'string') return '--';
    var partes = mes.split('-');
    if (partes.length !== 2) return mes;
    var indice = parseInt(partes[1], 10) - 1;
    if (indice < 0 || indice > 11) return mes;
    return MESES[indice] + ' de ' + partes[0];
  }
  /**
   * "2026-11" + 1 -> "2026-12"; "2026-01" - 1 -> "2025-12".
   * Aceita delta negativo. Sempre devolve "YYYY-MM".
   */
  function somarMes(mes, delta) {
    if (!mes || typeof mes !== 'string') return mes;
    var partes = mes.split('-');
    if (partes.length !== 2) return mes;
    var ano = parseInt(partes[0], 10);
    var m = parseInt(partes[1], 10);
    if (!isFinite(ano) || !isFinite(m)) return mes;
    // Converte para indice absoluto de mes, soma, converte de volta.
    var absoluto = ano * 12 + (m - 1) + (delta || 0);
    var novoAno = Math.floor(absoluto / 12);
    var novoMes = (absoluto % 12 + 12) % 12;
    return novoAno + '-' + String(novoMes + 1).padStart(2, '0');
  }
  // ---------------------------------------------------------------------------
  // TIMELINE DO CICLO
  //
  // Mostra as quatro etapas do ciclo na ordem fixa, registradas em verde solido,
  // faltantes em circulo tracejado vermelho. O conector entre etapas carrega o
  // estado do percurso:
  //
  //   as duas pontas registradas          -> linha solida verde
  //   origem registrada, destino faltante -> tracejada verde (caminho parou aqui)
  //   origem faltante                     -> tracejada vermelha (nao chegou)
  //
  // PONTA REGISTRADA E DESTINO FALTANTE E O CASO MAIS INFORMATIVO: mostra
  // exatamente onde o ciclo foi interrompido. Por isso o tracejado verde, e nao
  // vermelho — nao houve erro, houve interrupcao depois de um registro valido.
  // ---------------------------------------------------------------------------
  var ORDEM_CICLO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];
  var ROTULO_ETAPA = {
    entrada: 'Entrada',
    saida_almoco: 'Saída almoço',
    retorno_almoco: 'Retorno almoço',
    saida: 'Saída',
  };
  /**
   * horarios aceita:
   *   { entrada: '08:00', saida_almoco: '12:00' }        (mapa direto)
   *   [{ tipo: 'entrada', timestamp: '2026-11-16 08:00:00' }]  (lista de marcacoes)
   * Sem horario, mostra so o circulo — nunca inventa hora.
   */
  function normalizarHorarios(horarios) {
    var mapa = {};
    if (!horarios) return mapa;
    if (Array.isArray(horarios)) {
      horarios.forEach(function (m) {
        if (!m || !m.tipo) return;
        var bruto = m.timestamp || m.hora || '';
        var texto = String(bruto);
        // 'YYYY-MM-DD HH:MM:SS' -> 'HH:MM'
        var achado = texto.match(/(\d{2}:\d{2})/);
        if (achado) mapa[m.tipo] = achado[1];
      });
      return mapa;
    }
    if (typeof horarios === 'object') {
      Object.keys(horarios).forEach(function (tipo) {
        var valor = horarios[tipo];
        if (!valor) return;
        var texto = String(valor);
        var achado = texto.match(/(\d{2}:\d{2})/);
        if (achado) mapa[tipo] = achado[1];
      });
    }
    return mapa;
  }
  function timelineCiclo(registrados, faltando, horarios) {
    var mapaReg = {};
    (registrados || []).forEach(function (t) { mapaReg[t] = true; });
    var mapaFalta = {};
    (faltando || []).forEach(function (t) { mapaFalta[t] = true; });
    var mapaHora = normalizarHorarios(horarios);
    var linha = el('div', {
      classe: 'triagem-ciclo',
      role: 'list',
      'aria-label': 'Ciclo de batidas do dia',
    });
    ORDEM_CICLO.forEach(function (tipo, indice) {
      var registrada = Boolean(mapaReg[tipo]);
      var faltante = Boolean(mapaFalta[tipo]);
      // Etapa fora do ciclo conhecido e ignorada: nao inventa etapa.
      var etapa = el('div', {
        classe: 'triagem-ciclo-etapa' + (faltante && !registrada ? ' faltante' : ''),
        role: 'listitem',
      });
      var marca = el('span', {
        classe: 'triagem-ciclo-marca',
        'aria-label': registrada
          ? ROTULO_ETAPA[tipo] + ' registrada'
          : ROTULO_ETAPA[tipo] + ' faltante',
      });
      if (registrada) {
        var check = icone('check-circulo', 13);
        if (check) marca.appendChild(check);
      }
      etapa.appendChild(marca);
      etapa.appendChild(el('span', {
        classe: 'triagem-ciclo-rotulo',
        texto: ROTULO_ETAPA[tipo],
      }));
      etapa.appendChild(el('span', {
        classe: 'triagem-ciclo-hora',
        texto: registrada ? (mapaHora[tipo] || '—') : '—',
      }));
      linha.appendChild(etapa);
      // Conector depois de cada etapa, menos na ultima.
      if (indice < ORDEM_CICLO.length - 1) {
        var proximo = ORDEM_CICLO[indice + 1];
        var proximoReg = Boolean(mapaReg[proximo]);
        var proximoFalta = Boolean(mapaFalta[proximo]);
        var classeConector = 'triagem-ciclo-conector';
        if (registrada && proximoReg) {
          // solido verde: caminho completo entre dois pontos registrados
        } else if (registrada && proximoFalta) {
          classeConector += ' de-registrado-para-faltante';
        } else {
          classeConector += ' para-faltante';
        }
        linha.appendChild(el('span', {
          classe: classeConector,
          'aria-hidden': 'true',
        }));
      }
    });
    return linha;
  }
  // ---------------------------------------------------------------------------
  // NAVEGACAO ADMINISTRATIVA — v7
  //
  // RETROCOMPATIBILIDADE E OBRIGATORIA AQUI.
  //   As telas administrativas chamam navAdmin(rota).
  //   A tela de colaboradores chama navAdmin(rota, { contagens: { colaboradores: 6 } })
  //   A triagem chama navAdmin(rota, { triagem: 4, colaboradores: 6 })
  //
  // O segundo argumento e normalizado: se tiver a chave 'contagens', usa ela;
  // caso contrario, usa o proprio objeto como mapa de contagens.
  // Sem essa normalizacao, o badge apareceria em telas que nao o pediram.
  // ---------------------------------------------------------------------------
  var ITENS_ADMIN = [
    // v10 (01/12/2026) — cada item ganhou icone. O menu tinha nove itens com
    // `icone: null`, e por isso parecia lista de links em vez de sistema.
    { rota: 'admin', rotulo: 'Início', icone: 'casa' },
    { rota: 'dashboard', rotulo: 'Painel', icone: 'grafico' },
    { rota: 'triagem', rotulo: 'Triagem', icone: 'alvo' },
    // v11 (02/12/2026): BATIDAS. A Triagem so' mostra o que esta pendente; o
    // dia com as quatro batidas fora de hora vira 'ok' e some dela. Sem esta
    // tela, o administrador nao tinha onde sequer VER as batidas — e sem id
    // nao ha como corrigir horario.
    { rota: 'batidas', rotulo: 'Batidas', icone: 'documento' },
    { rota: 'colaboradores', rotulo: 'Colaboradores', icone: 'pessoas' },
    { rota: 'escala', rotulo: 'Escalas', icone: 'escala' },
    // v5 (18/11/2026): fechamento entra como SEXTO item.
    { rota: 'fechamento', rotulo: 'Fechamento', icone: 'fechar' },
    // v6 (18/11/2026): relatorios como SETIMO e ciencia como OITAVO.
    //
    // CIENCIA como item de menu foi decisao do usuario em 18/11/2026, revista
    // sobre a recomendacao anterior de deixa-la apenas como botao dentro de
    // Relatorios. O custo declarado: #/ciencia sem ?emissao=N abre no estado
    // "Nenhuma emissao selecionada", que orienta em vez de quebrar.
    { rota: 'relatorios', rotulo: 'Relatórios', icone: 'relatorio' },
    { rota: 'ciencia', rotulo: 'Ciência', icone: 'assinatura' },
    // v7 (25/11/2026): auditoria como NONO item.
    //
    // POR QUE ITEM PROPRIO E NAO BOTAO DENTRO DE RELATORIOS: auditoria nao
    // depende de emissao. A pergunta dela ("a trilha de ajuste deste periodo
    // esta integra?") existe mesmo em mes sem nenhuma emissao, porque a cadeia
    // de ajuste nasce da triagem. Amarrar a auditoria a uma emissao criaria
    // dependencia que o dominio nao tem.
    //
    // CUSTO DECLARADO: a barra passa a ser o elemento mais apertado da
    // interface em 1280px. O criterio de aceite e nenhum item inacessivel por
    // overflow. Se cortar, corrige-se em admin-v2.css, nao se volta ao oito.
    { rota: 'auditoria', rotulo: 'Auditoria', icone: 'escudo' },
  ];
  // Rotas cujo badge e NEUTRO (cinza). As demais usam o verde de alerta/contagem.
  // Contagem de cadastro e de documento nao e trabalho pendente: pinta-la de
  // verde ao lado de "Triagem 4" faria o olho ler as duas como a mesma coisa.
  var ROTAS_NEUTRAS = {
    colaboradores: true,
    escala: true,
    admin: true,
    dashboard: true,
    fechamento: true,
    relatorios: true,
    ciencia: true,
    auditoria: true,
    batidas: true,
  };
  function navAdmin(rotaAtiva, opcoes) {
    var op = opcoes || {};
    var contagens = op.contagens && typeof op.contagens === 'object' ? op.contagens : op;
    function item(entrada) {
      var filhos = [el('span', { texto: entrada.rotulo })];
      if (entrada.icone) {
        var ic = icone(entrada.icone, 16);
        if (ic) filhos.unshift(ic);
      }
      var contagem = contagens[entrada.rota];
      if (contagem !== null && contagem !== undefined && contagem !== '') {
        filhos.push(el('span', {
          classe: 'contagem' + (ROTAS_NEUTRAS[entrada.rota] ? ' neutra' : ''),
          texto: String(contagem),
        }));
      }
      return el('a', {
        href: '#/' + entrada.rota,
        classe: 'admin-nav-item' + (entrada.rota === rotaAtiva ? ' ativo' : ''),
        'aria-current': entrada.rota === rotaAtiva ? 'page' : null,
      }, filhos);
    }
    // v11 (01/12/2026) — O MENU GANHOU CABECALHO E GRUPOS.
    //
    // Antes era uma lista plana de nove links. Nove itens sem agrupamento e
    // sem rotulo de secao obrigam a pessoa a ler todos para achar um, e o
    // menu nao comunicava "este e um sistema de ponto" — parecia um site.
    //
    // Agora: identidade no topo (marca + nome do sistema) e dois grupos com
    // rotulo — OPERACAO (o dia a dia) e REGISTROS (o que vira documento).
    // Os mesmos nove itens, na mesma ordem, nenhuma rota mudou.
    var GRUPOS = [
      { titulo: 'Operação', rotas: ['admin', 'dashboard', 'triagem', 'colaboradores', 'escala'] },
      { titulo: 'Registros', rotas: ['batidas', 'fechamento', 'relatorios', 'ciencia', 'auditoria'] },
    ];

    var porRota = {};
    ITENS_ADMIN.forEach(function (i) { porRota[i.rota] = i; });

    var filhos = [];

    // --- identidade ------------------------------------------------------
    filhos.push(el('div', { classe: 'admin-nav-marca' }, [
      el('span', { classe: 'admin-nav-marca-icone' }, [
        icone('relogio', 18) || el('span'),
      ]),
      el('div', { classe: 'admin-nav-marca-texto' }, [
        el('strong', { texto: 'Controle de Ponto' }),
        el('span', { texto: 'Área administrativa' }),
      ]),
    ]));

    // --- grupos ----------------------------------------------------------
    GRUPOS.forEach(function (g) {
      var itens = g.rotas.map(function (r) { return porRota[r]; })
        .filter(Boolean);
      if (itens.length === 0) return;

      filhos.push(el('div', { classe: 'admin-nav-grupo' }, [
        el('div', { classe: 'admin-nav-grupo-titulo', texto: g.titulo }),
        el('div', { classe: 'admin-nav-grupo-itens' }, itens.map(item)),
      ]));
    });

    // Itens que nao entraram em nenhum grupo (defesa para o futuro).
    var usadas = GRUPOS.reduce(function (a, g) { return a.concat(g.rotas); }, []);
    var soltos = ITENS_ADMIN.filter(function (i) { return usadas.indexOf(i.rota) === -1; });
    if (soltos.length) {
      filhos.push(el('div', { classe: 'admin-nav-grupo' }, soltos.map(item)));
    }

    return el('nav', {
      classe: 'admin-nav',
      'aria-label': 'Seções administrativas',
    }, filhos);
  }
  // ---------------------------------------------------------------------------
  // ESTADO VAZIO — v2
  //
  // Assinatura antiga: estadoVazio('texto')          -> titulo era o texto
  // Assinatura nova:   estadoVazio(titulo, subtitulo)
  //
  // Mantida a compatibilidade: um argumento so continua funcionando e vira o
  // titulo.
  // ---------------------------------------------------------------------------
  function estadoVazio(titulo, subtitulo) {
    var caixa = el('div', { classe: 'estado-vazio' });
    var circulo = el('div', { classe: 'estado-vazio-icone', 'aria-hidden': 'true' });
    var doc = icone('documento', 28);
    if (doc) circulo.appendChild(doc);
    caixa.appendChild(circulo);
    caixa.appendChild(el('p', {
      classe: 'estado-vazio-titulo',
      texto: titulo || 'Nada por aqui.',
    }));
    if (subtitulo) {
      caixa.appendChild(el('p', {
        classe: 'estado-vazio-subtitulo',
        texto: subtitulo,
      }));
    }
    return caixa;
  }
  // ---------------------------------------------------------------------------
  // TOAST — v2
  //
  // Acrescenta icone e borda esquerda colorida. A assinatura e a mesma:
  // toast(mensagem, tipo). O comportamento de 3,5 s e o mesmo.
  // ---------------------------------------------------------------------------
  var tempoToast = null;
  function toast(mensagem, tipo) {
    var area = document.getElementById('toast-area');
    if (!area) return;
    var classe = 'toast';
    var nomeIcone = 'info';
    if (tipo === 'sucesso') { classe += ' toast-sucesso'; nomeIcone = 'check-circulo'; }
    if (tipo === 'erro') { classe += ' toast-erro'; nomeIcone = 'info'; }
    var item = el('div', { classe: classe, role: tipo === 'erro' ? 'alert' : 'status' });
    var ic = icone(nomeIcone, 18);
    if (ic) item.appendChild(ic);
    item.appendChild(el('span', { texto: String(mensagem || '') }));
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
  // ---------------------------------------------------------------------------
  // ESQUELETO DE CARREGAMENTO
  //
  // Substitui o spinner nas telas que tem estrutura de card. O spinner continua
  // existindo em C.carregando para quem preferir.
  //
  //   esqueleto(3, 'card')   tres blocos altos
  //   esqueleto(4, 'linha')  quatro blocos de linha de pendencia
  // ---------------------------------------------------------------------------
  function esqueleto(quantidade, formato) {
    var n = quantidade || 3;
    var classeBloco = formato === 'linha'
      ? 'triagem-esqueleto-linha'
      : 'triagem-esqueleto-card';
    var area = el('div', {
      classe: formato === 'linha' ? null : 'triagem-esqueleto',
      'aria-hidden': 'true',
    });
    for (var i = 0; i < n; i++) {
      area.appendChild(el('div', { classe: 'esqueleto ' + classeBloco }));
    }
    return area;
  }
  // ---------------------------------------------------------------------------
  // EXPORTACAO — acrescenta e sobrescreve, nunca substitui o objeto
  // ---------------------------------------------------------------------------
  C.icone = icone;
  C.diaSemana = diaSemana;
  C.iniciais = iniciais;
  C.mesExtenso = mesExtenso;
  C.mesExtensoLongo = mesExtensoLongo;
  C.somarMes = somarMes;
  C.timelineCiclo = timelineCiclo;
  C.esqueleto = esqueleto;
  C.navAdmin = navAdmin;
  C.estadoVazio = estadoVazio;
  C.toast = toast;
  C.ORDEM_CICLO = ORDEM_CICLO;
  C.ROTULO_ETAPA = ROTULO_ETAPA;
})(window);