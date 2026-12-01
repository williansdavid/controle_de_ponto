// ============================================================================
// Desenha o espelho de ponto em PDF
//
// Visual baseado na referencia do usuario (relatorio de contas a pagar):
//   - cabecalho verde solido, full-width, 72pt
//   - titulo 18pt branco, subtitulo 10pt branco
//   - metadados a direita no cabecalho
//   - tabela com header verde, linhas alternadas, borda fina
//   - rodape "Pagina X de Y" com versao e estado
//
// ESTRUTURA: este arquivo NAO tem classe. Sao funcoes puras que recebem
// uma instancia de DocumentoPdf (vinda de gerador.js) e desenham nela.
//
// ---------------------------------------------------------------------------
// v11 (01/12/2026, T4) — NOMENCLATURA E ACENTUACAO
//
// 1. ROTULO_TIPO_CURTO ALINHADO AO PADRAO UNICO.
//    Este arquivo tinha uma SEGUNDA tabela de rotulos, independente da que
//    existe em dominio/ponto.js. As duas divergiam entre si e das telas:
//      dominio/ponto.js  -> 'Saida para almoco' / 'Retorno do almoco'
//      este arquivo      -> 'Saida almoco'      / 'Retorno almoco'
//      escala.js (v4)    -> 'Saída almoço'      / 'Retorno almoço'
//    Padrao decidido pelo usuario em 01/12/2026, e ja aplicado no backend
//    (dominio/ponto.js v3) e nas quatro telas administrativas:
//      'Entrada', 'Saída almoço', 'Retorno almoço', 'Saída'
//
//    AQUI O ROTULO CURTO APARECE NUMA COLUNA DE 84pt do bloco de ajustes,
//    com fonte 6,5pt. 'Retorno almoço' mede 47pt por larguraTexto, e cabe
//    nos 79pt uteis. Por isso a grafia completa entra sem abreviacao.
//
// 2. ACENTUACAO NORMALIZADA NO DOCUMENTO INTEIRO.
//    Verifiquei antes de mexer: codificarWinAnsi (gerador.js) TEM mapa para
//    í, ç, á, é, ó, ú, ã, õ, â, ê, ô, à e maiusculas. Nao havia barreira de
//    codificacao — o PDF sempre pode acentuar, e nao acentuava por descuido.
//
// 3. CABECALHOS DA TABELA DE DIAS CONTINUAM ABREVIADOS, E O MOTIVO E MEDIDA.
//    As colunas de horario tem 48pt. Com padding 2 e fonte 7,5pt negrito,
//    sobram 44pt uteis. Medindo por larguraTexto:
//      'Saída almoço'  -> 9 x 7,5 x 0,58 = 39,2pt  ... cabe
//      'Retorno almoço'-> 14 x 7,5 x 0,58 = 60,9pt ... NAO cabe
//    Como uma cabe e a outra nao, abreviar as duas mantem a tabela simetrica.
//    'S. Almo' e 'R. Almo' ficam. A coluna 'Saida' passa a 'Saída', que mede
//    21,8pt e cabe com folga.
//
// O QUE NAO MUDOU: geometria, alturas, quebras de pagina, calculo de hash,
// faixa ambar, bloco de assinatura, ordem tabela -> ajustes -> totais ->
// assinatura, e a segunda passada que desenha faixa e rodape.
//
// ---------------------------------------------------------------------------
// v10.1 (18/11/2026) — CORRECAO DE NOME NO MODULE.EXPORTS
//
// A constante declarada e ROTULO_TIPO_CURTO (com U). O module.exports das
// versoes v7 a v10 escrevia ROTULO_TIPO_CORTO (sem U), apontando para um
// simbolo inexistente. O arquivo nunca chegou a ser carregado antes: como o
// erro acontece na avaliacao do objeto de export, o require do rotas-relatorio
// falha e o servidor nao sobe:
//
//   ReferenceError: ROTULO_TIPO_CORTO is not defined
//
// GUARDA ADICIONADA: o fim do arquivo percorre o proprio module.exports e lanca
// erro nomeando qualquer chave que nao resolva para um valor definido.
//
// ---------------------------------------------------------------------------
// v10 (18/11/2026) — LINHA DE DIA EM 14PT E ALTURA HONESTA DA ASSINATURA
//
// DECISAO DE PRODUTO (18/11/2026): divida 66 fechada. A linha de dia vai de
// 15 para 14pt, e o colaborador com ajuste no mes deixa de ganhar pagina extra
// no cenario de referencia (8 paginas voltam a ser 7).
//
// A conta de 14pt NAO fechava sozinha. BLOCO_ASSINATURA.altura estava
// declarado como 88 desde a Etapa 14, e o bloco consome mais:
//
//   respiro antes da declaracao        14
//   3 linhas de declaracao x 9,5       28,5
//   respiro apos a declaracao          16
//   linha de assinatura -> nome        24
//   nome -> nota                       14
//   respiro final                      10
//   -------------------------------------
//   total real com estado parcial     106,5
//
// Ou seja: 18,5pt subdeclarados. Com a linha em 15pt isso nunca apareceu — a
// assinatura sempre ia para pagina nova, e o erro ficou escondido atras da
// quebra. Com 14pt ela passa a caber, e o bloco desceria ate y=73, DENTRO da
// faixa ambar que comeca em 64. Colisao.
//
// DUAS CORRECOES, E UMA REGRA
//
// 1. Vinte pontos de espaco branco interno do bloco foram compactados, sem
//    tocar em tamanho de fonte: respiroDeclaracao 14->8, respiroAssinatura
//    16->10, respiroAposLinha 24->20, respiroNome 14->10. Os valores agora
//    vivem como constantes em BLOCO_ASSINATURA.
//
// 2. altura: 90, reserva: 88. Consumo real 86,5 com estado parcial e 77 com
//    estado oficial. Declarado ACIMA do real e a direcao segura.
//
// A CONTA, COM 14PT E ESTADO PARCIAL
//
//   depois dos 30 dias de tabela ......... y = 245,9
//   bloco de ajustes (1 linha) ........... 38  -> 207,9  -> 199,9
//   linha de totais ...................... 20  -> 179,9
//   checagem: 179,9 - 90 = 89,9 >= 88 .... nao quebra
//   assinatura consome .................. 86,5 -> termina em 93,4
//   faixa ambar comeca em ............... 64
//   margem acima da faixa ............... 29,4
//
// Resultado: 7 paginas, e a assinatura na mesma folha da tabela.
//
// MARGEM DECLARADA: 9,4pt na checagem. Se a declaracao ganhar uma quarta
// linha, volta para 8 paginas. Comportamento seguro (quebra de pagina).
//
// ---------------------------------------------------------------------------
// v9 (18/11/2026) — SELO CENTRALIZADO PELO GERADOR, NAO POR MEDICAO
//
// O selo juntou "DOCUMENTO PARCIAL" e "Versao 1" num texto unico e passou a
// centralizar pelo alinhamento nativo do gerador, que usa a metrica real da
// fonte. larguraTexto e uma ESTIMATIVA de tabela de larguras e servia apenas
// para dimensionar o fundo.
//
// ---------------------------------------------------------------------------
// v8 (18/11/2026) — REVISAO DO BLOCO DE AJUSTES E DO SELO
//
// 1. BLOCO DE AJUSTES ANTES DOS TOTAIS. O ajuste explica um horario que a
//    tabela mostra; os totais sao a consequencia aritmetica.
// 2. NOTA DA CAPA COM QUEBRA DE LINHA REAL. doc.texto CORTA em larguraMax e
//    nao quebra linha.
// 3. CONCORDANCIA do aviso de ajustes: concordar(n, singular, plural).
//
// ---------------------------------------------------------------------------
// v7 (18/11/2026, Etapa 16.1) — SINALIZACAO DE AJUSTE DE HORARIO
//
// TRES ELEMENTOS, EM TRES LUGARES:
//   1. ASTERISCO NA CELULA do horario corrigido, em negrito e cor ambar.
//   2. BLOCO DE AJUSTES na folha do colaborador, uma linha por correcao.
//   3. NOTA NA CAPA, uma vez por documento.
//
// TEXTO: "ajustado pelo administrador", nao "corrigido".
//
// ---------------------------------------------------------------------------
// v6 (17/11/2026) — ESPELHO ASSINAVEL (ETAPA 14)
//
// 1. IDENTIFICACAO RASTREAVEL no cabecalho verde, uma linha em 6,5pt.
//    POR QUE NAO O hash_pdf: e o sha256 do BUFFER FINAL, e o buffer so existe
//    depois de desenhado. Imprimir o hash dentro do PDF que gera o hash e
//    circular.
// 2. BLOCO DE ASSINATURA ao fim da folha do colaborador.
//
// ---------------------------------------------------------------------------
// v5 (12/11/2026) — FAIXA AMBAR EM VEZ DE MARCA D'AGUA DIAGONAL
//
// A diagonal foi desenhada com ExtGState e /ca 0.070, mas o usuario NAO VIU a
// marca: cinza a 7% sobre branco. DECISAO (usuario, Profissional de Design):
// faixa horizontal ambar. desenharMarcaDagua fica exportada e sem uso.
//
// ---------------------------------------------------------------------------
// v4 — marca d'agua diagonal (substituida pela faixa na v5)
// v3 — removidos metodos de classe colados por engano
// ============================================================================
const { DocumentoPdf, A4, CORES, larguraTexto } = require('./gerador.js');
const espelho = require('../dominio/espelho.js');

const M = 40; // margem lateral

// Altura da linha de dia.
// v6: 15 (era 16). v10: 14 — divida 66 fechada em 18/11/2026.
const ALTURA_LINHA_DIA = 14;

// Larguras das colunas da tabela de dias.
// Soma obrigatoria: A4.largura - 2*M = 595.28 - 80 = 515.28
//
// v11: os rotulos de horario continuam abreviados por MEDIDA, nao por estilo.
// Com 48pt de coluna, padding 2 e fonte 7,5pt negrito, sobram 44pt uteis:
//   'Saída almoço'   = 9  x 7,5 x 0,58 = 39,2pt  -> caberia
//   'Retorno almoço' = 14 x 7,5 x 0,58 = 60,9pt  -> nao cabe
// Abreviar as duas mantem a tabela simetrica. 'Saida' -> 'Saída' cabe com
// folga (21,8pt) e por isso foi acentuada.
const COLUNAS_DIAS = [
  { chave: 'data',           rotulo: 'Dia',       largura: 56,    alinhamento: 'left'   },
  { chave: 'dia_semana',     rotulo: '',          largura: 26,    alinhamento: 'center' },
  { chave: 'entrada',        rotulo: 'Entrada',   largura: 48,    alinhamento: 'center' },
  { chave: 'saida_almoco',   rotulo: 'S. Almo',   largura: 48,    alinhamento: 'center' },
  { chave: 'retorno_almoco', rotulo: 'R. Almo',   largura: 48,    alinhamento: 'center' },
  { chave: 'saida',          rotulo: 'Saída',     largura: 48,    alinhamento: 'center' },
  { chave: 'intervalo',      rotulo: 'Int.',      largura: 42,    alinhamento: 'center' },
  { chave: 'realizado',      rotulo: 'Trab.',     largura: 52,    alinhamento: 'right'  },
  { chave: 'saldo',          rotulo: 'Saldo',     largura: 52,    alinhamento: 'right'  },
  { chave: 'status',         rotulo: 'Situação',  largura: 95.28, alinhamento: 'left'   },
];

// Cor ambar para o selo, para a faixa de parcial, para o horario ajustado e
// para o aviso de ajustes na capa.
const AMBAR = [180, 83, 9];

// v4 — parametros da marca d'agua (mantidos, sem uso desde a v5)
const MARCA = {
  texto: 'DOCUMENTO PARCIAL',
  angulo: 45,
  tamanho: 66,
  opacidade: 0.07,
  alturas: [0.62, 0.30],
};

// v5 — faixa de estado no rodape.
const FAIXA_PARCIAL = {
  altura: 20,
  yBase: 44,
  texto: 'DOCUMENTO PARCIAL  ·  EMITIDO COM PENDÊNCIAS ABERTAS',
  tamanho: 8.5,
};

// ---------------------------------------------------------------------------
// v6 — bloco de assinatura. v10: respiros viraram constantes e a altura ficou
// honesta.
//
// CONSUMO REAL: respiroDeclaracao + (linhas x alturaLinhaDeclaracao) +
// respiroAssinatura + respiroAposLinha + respiroNome + respiroFinal.
//   3 linhas (estado parcial) = 86,5
//   2 linhas (estado oficial) = 77,0
//
// altura 90 fica ACIMA dos dois. Direcao segura: a checagem de quebra usa 90,
// entao se o bloco crescer ela dispara e joga para pagina nova. Nunca sobrepoe.
//
// reserva 88 e o piso de y exigido antes de desenhar: garante termino acima da
// faixa ambar (topo em 84) e do rodape (y=26).
// ---------------------------------------------------------------------------
const BLOCO_ASSINATURA = {
  reserva: 88,
  altura: 90,
  larguraAssinatura: 240,
  larguraData: 140,
  tamanhoDeclaracao: 7.5,
  alturaLinhaDeclaracao: 9.5,
  respiroDeclaracao: 8,      // v10: era 14
  respiroAssinatura: 10,     // v10: era 16
  respiroAposLinha: 20,      // v10: era 24
  respiroNome: 10,           // v10: era 14
  respiroFinal: 10,
  tamanhoRotulo: 7,
  tamanhoNome: 8,
  tamanhoNota: 7,
  nota:
    'A via assinada deve ser devolvida ao RH. O sistema registra o recebimento da via, não a assinatura.',
};

// v7 — bloco de ajustes de horario.
// Soma das colunas: 58 + 84 + 96 + 110 + 167.28 = 515.28
const BLOCO_AJUSTES = {
  tamanhoTitulo: 7,
  tamanho: 6.5,
  alturaTitulo: 13,
  alturaHeader: 9,
  alturaLinha: 10,
  respiroFinal: 6,
  maximoLinhas: 12,
  titulo: 'Horários ajustados pelo administrador',
  legenda: 'O horário original é preservado no sistema. A correção está registrada com autor e motivo.',
  colunas: [
    { chave: 'data',   rotulo: 'Dia',          largura: 58      },
    { chave: 'tipo',   rotulo: 'Batida',       largura: 84      },
    { chave: 'horas',  rotulo: 'De -> Para',   largura: 96      },
    { chave: 'autor',  rotulo: 'Ajustado por', largura: 110     },
    { chave: 'motivo', rotulo: 'Motivo',       largura: 167.28  },
  ],
};

// ---------------------------------------------------------------------------
// v9 — SELO DE ESTADO DA CAPA
//
// CENTRALIZACAO: pelo alinhamento nativo do gerador, no centro geometrico do
// retangulo. A larguraMedida serve APENAS para dimensionar o fundo.
// ---------------------------------------------------------------------------
const SELO = {
  tamanho: 9,
  altura: 18,
  paddingLateral: 18,
  minimoLargura: 150,
  maximoLargura: 240,
  offsetBase: 5,
  offsetTexto: 6,
  separador: ' · ',
};

// Texto da versao dentro do selo. Caixa alta para casar com o estado.
const ROTULO_VERSAO = 'VERSÃO';

// v8 — notas da capa.
const NOTAS_CAPA = {
  tamanho: 7.5,
  alturaLinha: 10,
  respiro: 6,
  pisoY: 132,
  deslocamento: 30,
};

// ---------------------------------------------------------------------------
// v7 — rotulo curto do tipo de batida, usado no bloco de ajustes.
//
// v11: ALINHADO AO PADRAO UNICO. As chaves sao os valores gravados no banco e
// NAO mudam; so o texto a direita muda. A mesma troca foi feita em
// dominio/ponto.js (ROTULO_TIPO) e em escala.js (ROTULO_HORARIO). Eram tres
// tabelas independentes dizendo o mesmo nome de tres jeitos.
//
// ATENCAO ao nome: e CURTO, com U. O module.exports das versoes anteriores
// escrevia CORTO e apontava para nada — ver nota v10.1 no cabecalho.
// ---------------------------------------------------------------------------
const ROTULO_TIPO_CURTO = {
  entrada: 'Entrada',
  saida_almoco: 'Saída almoço',
  retorno_almoco: 'Retorno almoço',
  saida: 'Saída',
};

const TIPOS_HORARIO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

/**
 * dd/mm a partir de YYYY-MM-DD.
 */
function formatarDataBr(data) {
  const [a, m, d] = String(data).split('-');
  return `${d}/${m}`;
}

/**
 * v8 — concordancia de numero.
 */
function concordar(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

/**
 * Quebra um texto em linhas que caibam em larguraMax.
 *
 * Usa larguraTexto do gerador para medir de verdade. Nao existia no gerador
 * uma funcao de wrap; escrever aqui evita alterar o gerador por causa de um
 * bloco so.
 */
function quebrarLinhas(texto, larguraMax, tamanho, negrito) {
  const palavras = String(texto).split(/\s+/).filter(Boolean);
  const linhas = [];
  let atual = '';
  for (const palavra of palavras) {
    const tentativa = atual ? atual + ' ' + palavra : palavra;
    if (larguraTexto(tentativa, tamanho, negrito) <= larguraMax || !atual) {
      atual = tentativa;
    } else {
      linhas.push(atual);
      atual = palavra;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

/**
 * v7 — corta um texto em larguraMax, com reticencias, medindo de verdade.
 *
 * POR QUE MEDIR: a coluna Motivo tem 167pt em 6,5pt, o que da cerca de 48
 * caracteres. Cortar por numero de caracteres produziria sobreposicao com "W"
 * e espaco vazio com "i". A Etapa 13 registrou exatamente esse defeito.
 */
function truncar(texto, larguraMax, tamanho, negrito) {
  const bruto = String(texto === null || texto === undefined ? '' : texto);
  if (larguraTexto(bruto, tamanho, negrito) <= larguraMax) return bruto;
  let corte = bruto.length;
  while (corte > 0 && larguraTexto(bruto.slice(0, corte) + '...', tamanho, negrito) > larguraMax) {
    corte--;
  }
  return corte > 0 ? bruto.slice(0, corte) + '...' : '';
}

/**
 * v8 — desenha um paragrafo com quebra de linha real. Devolve o y final.
 *
 * POR QUE NAO doc.texto DIRETO: doc.texto CORTA o excedente em larguraMax e
 * NAO quebra linha. As notas da capa sao longas e terminavam truncadas em
 * "...e " — defeito que existia desde a Etapa 14 e so ficou visivel quando a
 * terceira nota entrou.
 */
function desenharParagrafo(doc, texto, y, opcoes) {
  const config = opcoes || {};
  const tamanho = config.tamanho || NOTAS_CAPA.tamanho;
  const cor = config.cor || CORES.cinzaMedio;
  const alturaLinha = config.alturaLinha || NOTAS_CAPA.alturaLinha;
  const larguraMax = config.larguraMax || (A4.largura - 2 * M);
  const linhas = quebrarLinhas(texto, larguraMax, tamanho, false);
  let atual = y;
  for (const linha of linhas) {
    doc.texto(linha, M, atual, {
      tamanho,
      cor,
      larguraMax,
    });
    atual -= alturaLinha;
  }
  return atual;
}

/**
 * Marca d'agua diagonal (v4) — MANTIDA, SEM USO DESDE A v5.
 */
function desenharMarcaDagua(doc) {
  const centroX = A4.largura / 2;
  for (const fracao of MARCA.alturas) {
    const y = A4.altura * fracao;
    doc.textoRotacionado(MARCA.texto, centroX, y, MARCA.angulo, {
      tamanho: MARCA.tamanho,
      negrito: true,
      cor: CORES.marcaDagua,
      alinhamento: 'center',
      opacidade: MARCA.opacidade,
    });
  }
}

/**
 * Faixa ambar de estado no rodape (v5).
 */
function desenharFaixaParcial(doc) {
  const { altura, yBase, texto, tamanho } = FAIXA_PARCIAL;
  doc.retangulo(0, yBase, A4.largura, altura, AMBAR);
  doc.texto(texto, A4.largura / 2, yBase + (altura - tamanho) / 2 + 1, {
    tamanho,
    negrito: true,
    cor: CORES.branco,
    alinhamento: 'center',
  });
}

/**
 * Moldura verde do topo. Devolve o y do fim do cabecalho.
 */
function desenharCabecalho(doc, { titulo, subtitulo = null, metaDireita = null, identificacao = null }) {
  const pageW = A4.largura;
  const pageH = A4.altura;
  doc.retangulo(0, pageH - 72, pageW, 72, CORES.verde);
  doc.texto('CONTROLE DE PONTO', M, pageH - 26, {
    tamanho: 9,
    negrito: true,
    cor: CORES.branco,
  });
  doc.texto(titulo, M, pageH - 46, {
    tamanho: 17,
    negrito: true,
    cor: CORES.branco,
    larguraMax: pageW - 2 * M - 150,
  });
  if (subtitulo) {
    doc.texto(subtitulo, M, pageH - 58, {
      tamanho: 9.5,
      cor: CORES.branco,
      larguraMax: pageW - 2 * M - 150,
    });
  }
  if (identificacao) {
    doc.texto(identificacao, M, pageH - 68, {
      tamanho: 6.5,
      cor: CORES.branco,
      larguraMax: pageW - 2 * M,
    });
  }
  if (metaDireita) {
    doc.texto(metaDireita, pageW - M, pageH - 28, {
      tamanho: 9,
      cor: CORES.branco,
      alinhamento: 'right',
    });
  }
  return pageH - 72;
}

/**
 * Selo retangular de estado. Devolve a largura desenhada.
 *
 * v9 — O CONTEUDO INTEIRO FICA DENTRO DO FUNDO, CENTRALIZADO PELO GERADOR.
 * larguraTexto serve SO para dimensionar o fundo; a centralizacao usa a
 * metrica real da fonte, via alinhamento: 'center'.
 */
function desenharSelo(doc, x, y, texto, cor, opcoes) {
  const config = opcoes || {};
  const versao = Number.isInteger(config.versao) ? config.versao : null;
  const textoCompleto = versao !== null
    ? String(texto) + SELO.separador + ROTULO_VERSAO + ' ' + versao
    : String(texto);
  const larguraMedida = larguraTexto(textoCompleto, SELO.tamanho, true);
  const largura = Math.min(
    Math.max(larguraMedida + SELO.paddingLateral * 2, SELO.minimoLargura),
    SELO.maximoLargura
  );
  const yBase = y - SELO.offsetBase;
  const centroX = x + largura / 2;
  const yTexto = yBase + SELO.offsetTexto;
  doc.retangulo(x, yBase, largura, SELO.altura, cor);
  doc.texto(textoCompleto, centroX, yTexto, {
    tamanho: SELO.tamanho,
    negrito: true,
    cor: CORES.branco,
    alinhamento: 'center',
    larguraMax: largura - 6,
  });
  return largura;
}

/**
 * Quatro cards de resumo do colaborador.
 */
function desenharResumoColaborador(doc, y, totais) {
  const largura = (A4.largura - 2 * M) / 4;
  const alturaRotulo = 16;
  const alturaValor = 24;
  const itens = [
    { rotulo: 'Dias trabalhados', valor: String(totais.dias_trabalhados) },
    { rotulo: 'Previsto',         valor: espelho.formatarMinutos(totais.previsto_min) },
    { rotulo: 'Trabalhado',       valor: espelho.formatarMinutos(totais.realizado_min) },
    { rotulo: 'Saldo',            valor: espelho.formatarMinutos(totais.saldo_min) },
  ];
  let x = M;
  for (const item of itens) {
    doc.celula({
      x,
      y: y - alturaRotulo,
      largura,
      altura: alturaRotulo,
      texto: item.rotulo,
      fundo: CORES.verde,
      corTexto: CORES.branco,
      tamanho: 8,
      negrito: true,
      alinhamento: 'center',
      padding: 3,
    });
    doc.celula({
      x,
      y: y - alturaRotulo - alturaValor,
      largura,
      altura: alturaValor,
      texto: item.valor,
      tamanho: 12,
      negrito: true,
      alinhamento: 'center',
      padding: 5,
    });
    x += largura;
  }
  return y - alturaRotulo - alturaValor;
}

/**
 * Cabecalho da tabela de dias.
 */
function desenharHeaderTabela(doc, y) {
  const altura = 18;
  let x = M;
  for (const c of COLUNAS_DIAS) {
    doc.celula({
      x,
      y: y - altura,
      largura: c.largura,
      altura,
      texto: c.rotulo,
      fundo: CORES.verde,
      corTexto: CORES.branco,
      tamanho: 7.5,
      negrito: true,
      alinhamento: 'center',
      padding: 2,
    });
    x += c.largura;
  }
  return y - altura;
}

/**
 * Uma linha de dia na tabela.
 *
 * v7: horario corrigido recebe asterisco, negrito e cor ambar. O asterisco
 * sozinho e invisivel em 7,5pt; a cor e o peso fazem o olho encontrar.
 */
function desenharLinhaDia(doc, y, dia, indice) {
  const altura = ALTURA_LINHA_DIA;
  const fundo = indice % 2 === 0 ? CORES.linhaAlternada : null;
  const ajustados = Array.isArray(dia.horarios_ajustados) ? dia.horarios_ajustados : [];
  const valores = {
    data: formatarDataBr(dia.data),
    dia_semana: dia.dia_semana,
    entrada: dia.entrada || '--:--',
    saida_almoco: dia.saida_almoco || '--:--',
    retorno_almoco: dia.retorno_almoco || '--:--',
    saida: dia.saida || '--:--',
    intervalo: dia.intervalo_min !== null && dia.intervalo_min !== undefined
      ? espelho.formatarMinutos(dia.intervalo_min)
      : '--',
    realizado: espelho.formatarMinutos(dia.realizado_min),
    saldo: espelho.formatarMinutos(dia.saldo_min),
    status: dia.status_rotulo,
  };
  let x = M;
  for (const c of COLUNAS_DIAS) {
    const ehSaldo = c.chave === 'saldo';
    const ehStatus = c.chave === 'status';
    const ehHorario = TIPOS_HORARIO.indexOf(c.chave) !== -1;
    const ajustado = ehHorario && ajustados.indexOf(c.chave) !== -1;
    if (ajustado) {
      valores[c.chave] = String(valores[c.chave]) + '*';
    }
    let corTexto = CORES.cinzaEscuro;
    if (ehSaldo && typeof dia.saldo_min === 'number' && dia.saldo_min !== 0) {
      corTexto = dia.saldo_min < 0 ? CORES.vermelho : CORES.verde;
    }
    if (ehStatus && dia.pendente) {
      corTexto = CORES.vermelho;
    }
    if (ajustado) {
      corTexto = AMBAR;
    }
    doc.celula({
      x,
      y: y - altura,
      largura: c.largura,
      altura,
      texto: String(valores[c.chave] ?? ''),
      fundo,
      corTexto,
      tamanho: 7.5,
      negrito: ehSaldo || ajustado || (ehStatus && dia.pendente === true),
      alinhamento: c.alinhamento,
      padding: 3,
    });
    x += c.largura;
  }
  return y - altura;
}

/**
 * Linha final de totais do mes.
 */
function desenharTotaisTabela(doc, y, totais) {
  const altura = 20;
  const larguraRotulo = COLUNAS_DIAS
    .slice(0, 7)
    .reduce((soma, c) => soma + c.largura, 0);
  doc.celula({
    x: M,
    y: y - altura,
    largura: larguraRotulo,
    altura,
    texto: 'TOTAIS DO MÊS',
    fundo: CORES.verde,
    corTexto: CORES.branco,
    tamanho: 8,
    negrito: true,
    alinhamento: 'right',
    padding: 4,
  });
  let x = M + larguraRotulo;
  const restantes = [
    { texto: espelho.formatarMinutos(totais.realizado_min), largura: 52,    alinhamento: 'right' },
    { texto: espelho.formatarMinutos(totais.saldo_min),     largura: 52,    alinhamento: 'right' },
    { texto: '',                                            largura: 95.28, alinhamento: 'left'  },
  ];
  for (const r of restantes) {
    doc.celula({
      x,
      y: y - altura,
      largura: r.largura,
      altura,
      texto: r.texto,
      fundo: CORES.verde,
      corTexto: CORES.branco,
      tamanho: 8,
      negrito: true,
      alinhamento: r.alinhamento,
      padding: 3,
    });
    x += r.largura;
  }
  return y - altura;
}

/**
 * v7 — altura que o bloco de ajustes vai ocupar.
 *
 * Exportada porque desenharPaginaColaborador precisa saber ANTES de decidir se
 * quebra pagina.
 */
function alturaBlocoAjustes(lista) {
  const n = Array.isArray(lista) ? lista.length : 0;
  if (n === 0) return 0;
  const linhas = Math.min(n, BLOCO_AJUSTES.maximoLinhas);
  const temResumo = n > BLOCO_AJUSTES.maximoLinhas ? 1 : 0;
  return BLOCO_AJUSTES.alturaTitulo
    + BLOCO_AJUSTES.alturaHeader
    + (linhas + temResumo) * BLOCO_AJUSTES.alturaLinha
    + BLOCO_AJUSTES.respiroFinal;
}

/**
 * v7 — desenha o bloco de ajustes de horario.
 *
 * Uma linha por correcao: dia, batida, de -> para, autor, motivo.
 * Acima de maximoLinhas, mostra maximoLinhas - 1 e resume o restante.
 *
 * Devolve o y final.
 */
function desenharBlocoAjustes(doc, y, lista) {
  const n = Array.isArray(lista) ? lista.length : 0;
  if (n === 0) return y;
  const {
    tamanhoTitulo,
    tamanho,
    alturaTitulo,
    alturaHeader,
    alturaLinha,
    respiroFinal,
    maximoLinhas,
    titulo,
    legenda,
    colunas,
  } = BLOCO_AJUSTES;

  const larguraTotal = A4.largura - 2 * M;

  doc.texto(titulo, M, y - 8, {
    tamanho: tamanhoTitulo,
    negrito: true,
    cor: AMBAR,
  });
  const xLegenda = M + larguraTexto(titulo, tamanhoTitulo, true) + 8;
  const espacoLegenda = larguraTotal - (xLegenda - M);
  if (espacoLegenda > 80) {
    doc.texto(truncar(legenda, espacoLegenda, tamanho, false),
      xLegenda, y - 8, { tamanho, cor: CORES.cinzaMedio });
  }
  y -= alturaTitulo;

  let x = M;
  for (const c of colunas) {
    doc.celula({
      x,
      y: y - alturaHeader,
      largura: c.largura,
      altura: alturaHeader,
      texto: c.rotulo,
      fundo: CORES.linhaAlternada,
      corTexto: CORES.cinzaMedio,
      tamanho,
      negrito: true,
      alinhamento: 'left',
      padding: 2,
    });
    x += c.largura;
  }
  y -= alturaHeader;

  const mostrar = n > maximoLinhas ? maximoLinhas - 1 : n;

  for (let i = 0; i < mostrar; i++) {
    const a = lista[i];
    const valores = {
      data: formatarDataBr(a.data),
      tipo: ROTULO_TIPO_CURTO[a.tipo] || a.tipo,
      horas: `${a.de} -> ${a.para}`,
      autor: a.autor || '--',
      motivo: a.motivo || '--',
    };
    const fundo = i % 2 === 0 ? CORES.linhaAlternada : null;
    let xc = M;
    for (const c of colunas) {
      doc.celula({
        x: xc,
        y: y - alturaLinha,
        largura: c.largura,
        altura: alturaLinha,
        texto: truncar(valores[c.chave], c.largura - 5, tamanho, false),
        fundo,
        corTexto: c.chave === 'horas' ? AMBAR : CORES.cinzaEscuro,
        tamanho,
        negrito: c.chave === 'horas',
        alinhamento: 'left',
        padding: 2,
      });
      xc += c.largura;
    }
    y -= alturaLinha;
  }

  if (n > maximoLinhas) {
    const restantes = n - mostrar;
    doc.texto(
      `... e mais ${restantes} ajuste(s). O detalhe completo está no relatório de auditoria do sistema.`,
      M + 2,
      y - alturaLinha + 3,
      { tamanho, cor: CORES.cinzaMedio, larguraMax: larguraTotal }
    );
    y -= alturaLinha;
  }

  return y - respiroFinal;
}

/**
 * Bloco de assinatura da folha do colaborador.
 *
 * v10: os respiros viraram constantes de BLOCO_ASSINATURA, para que a altura
 * declarada e a real nao possam divergir sem ninguem notar — foi o que
 * aconteceu por cinco versoes, com 18,5pt de diferenca.
 *
 * Devolve o y final.
 */
function desenharBlocoAssinatura(doc, y, entrada, { estado, identificacao }) {
  const {
    larguraAssinatura,
    larguraData,
    tamanhoDeclaracao,
    alturaLinhaDeclaracao,
    respiroDeclaracao,
    respiroAssinatura,
    respiroAposLinha,
    respiroNome,
    respiroFinal,
    tamanhoRotulo,
    tamanhoNome,
    tamanhoNota,
    nota,
  } = BLOCO_ASSINATURA;

  const periodoLabel = identificacao && identificacao.competencia
    ? identificacao.competencia
    : String(entrada.mes || '').split('-').reverse().join('/');
  const emissao = identificacao && Number.isInteger(identificacao.emissaoVersao)
    ? `emissão ${identificacao.emissaoVersao}`
    : 'emissão não identificada';
  const fechamento = identificacao && Number.isInteger(identificacao.fechamentoVersao)
    ? `fechamento v${identificacao.fechamentoVersao}`
    : 'período sem fechamento';
  const estadoTexto = estado === 'oficial' ? 'estado oficial' : 'estado parcial';

  let declaracao =
    `Declaro que recebi e conferi o Espelho de Ponto da competência ${periodoLabel}, ` +
    `${emissao}, vinculada ao ${fechamento}, ${estadoTexto}.`;

  if (estado !== 'oficial') {
    declaracao +=
      ' O documento é PARCIAL: havia pendências abertas na data da emissão, ' +
      'e a versão oficial só existe após o fechamento do período.';
  }

  const larguraTexto_ = A4.largura - 2 * M;
  const linhas = quebrarLinhas(declaracao, larguraTexto_, tamanhoDeclaracao, false);

  y -= respiroDeclaracao;
  for (const linha of linhas) {
    doc.texto(linha, M, y, {
      tamanho: tamanhoDeclaracao,
      cor: CORES.cinzaEscuro,
      larguraMax: larguraTexto_,
    });
    y -= alturaLinhaDeclaracao;
  }

  y -= respiroAssinatura;
  const yLinha = y;

  doc.retangulo(M, yLinha, larguraAssinatura, 0.6, CORES.cinzaEscuro);
  doc.retangulo(
    A4.largura - M - larguraData,
    yLinha,
    larguraData,
    0.6,
    CORES.cinzaEscuro
  );
  doc.texto('Assinatura do colaborador', M, yLinha - 9, {
    tamanho: tamanhoRotulo,
    cor: CORES.cinzaMedio,
  });
  doc.texto('Data do recebimento', A4.largura - M - larguraData, yLinha - 9, {
    tamanho: tamanhoRotulo,
    cor: CORES.cinzaMedio,
  });

  y = yLinha - respiroAposLinha;

  const matricula = entrada.colaborador.matricula
    ? `  ·  Matrícula ${entrada.colaborador.matricula}`
    : '';
  doc.texto(`Nome: ${entrada.colaborador.nome}${matricula}`, M, y, {
    tamanho: tamanhoNome,
    negrito: true,
    cor: CORES.cinzaEscuro,
    larguraMax: larguraTexto_,
  });
  y -= respiroNome;

  doc.texto(nota, M, y, {
    tamanho: tamanhoNota,
    cor: CORES.cinzaMedio,
    larguraMax: larguraTexto_,
  });

  return y - respiroFinal;
}

/**
 * Pagina de capa com resumo geral e lista de colaboradores.
 */
function desenharCapa(doc, dados, { estado, versao, dataEmissao }) {
  const pageW = A4.largura;
  const periodoLabel = String(dados.mes).split('-').reverse().join('/');

  let y = desenharCabecalho(doc, {
    titulo: 'Espelho de Ponto',
    subtitulo: `Competência ${periodoLabel}`,
    metaDireita: `Emitido em ${dataEmissao}`,
  });
  y -= 26;

  const corSelo = estado === 'oficial' ? CORES.verde : AMBAR;
  desenharSelo(
    doc,
    M,
    y,
    estado === 'oficial' ? 'DOCUMENTO OFICIAL' : 'DOCUMENTO PARCIAL',
    corSelo,
    { versao }
  );
  y -= 34;

  doc.texto('Resumo do período', M, y, {
    tamanho: 11,
    negrito: true,
    cor: CORES.cinzaEscuro,
  });
  y -= 8;

  const larguraCard = (pageW - 2 * M) / 4;
  const alturaRotulo = 16;
  const alturaValor = 30;
  const cards = [
    { rotulo: 'Colaboradores',     valor: String(dados.resumo.colaboradores) },
    { rotulo: 'Horas previstas',   valor: espelho.formatarMinutos(dados.resumo.previsto_min) },
    { rotulo: 'Horas trabalhadas', valor: espelho.formatarMinutos(dados.resumo.realizado_min) },
    { rotulo: 'Saldo do período',  valor: espelho.formatarMinutos(dados.resumo.saldo_min) },
  ];
  let x = M;
  for (const c of cards) {
    doc.celula({
      x,
      y: y - alturaRotulo,
      largura: larguraCard,
      altura: alturaRotulo,
      texto: c.rotulo,
      fundo: CORES.linhaAlternada,
      tamanho: 8,
      negrito: true,
      alinhamento: 'center',
      padding: 3,
    });
    doc.celula({
      x,
      y: y - alturaRotulo - alturaValor,
      largura: larguraCard,
      altura: alturaValor,
      texto: c.valor,
      tamanho: 13,
      negrito: true,
      alinhamento: 'center',
      padding: 7,
    });
    x += larguraCard;
  }
  y -= alturaRotulo + alturaValor + 26;

  doc.texto('Colaboradores incluídos', M, y, {
    tamanho: 11,
    negrito: true,
    cor: CORES.cinzaEscuro,
  });
  y -= 10;

  const alturaLinha = 16;
  const larguraNome = 300;
  const larguraCargo = 110;
  const larguraPend = pageW - 2 * M - larguraNome - larguraCargo;
  const cabecalhos = [
    { texto: 'Nome',        largura: larguraNome,  alinhamento: 'left'  },
    { texto: 'Cargo',       largura: larguraCargo, alinhamento: 'left'  },
    { texto: 'Pendências',  largura: larguraPend,  alinhamento: 'right' },
  ];
  let xi = M;
  for (const c of cabecalhos) {
    doc.celula({
      x: xi,
      y: y - alturaLinha,
      largura: c.largura,
      altura: alturaLinha,
      texto: c.texto,
      fundo: CORES.verde,
      corTexto: CORES.branco,
      tamanho: 8,
      negrito: true,
      alinhamento: c.alinhamento,
      padding: 4,
    });
    xi += c.largura;
  }
  y -= alturaLinha;

  for (let i = 0; i < dados.espelhos.length; i++) {
    // v8 — piso 150 (era 90): reserva as tres notas da capa antes da faixa.
    if (y - alturaLinha < 150) {
      const restantes = dados.espelhos.length - i;
      doc.texto(`... e mais ${restantes} colaborador(es)`, M + 4, y - alturaLinha + 5, {
        tamanho: 8,
        cor: CORES.cinzaMedio,
      });
      break;
    }
    const e = dados.espelhos[i];
    const fundo = i % 2 === 0 ? CORES.linhaAlternada : null;
    const temPendencia = e.totais.pendencias > 0;
    const textoPend = temPendencia
      ? `${e.totais.pendencias} pendência(s)`
      : 'sem pendências';
    const celulas = [
      {
        texto: e.colaborador.nome,
        largura: larguraNome,
        alinhamento: 'left',
        cor: CORES.cinzaEscuro,
        negrito: false,
      },
      {
        texto: e.colaborador.cargo || '--',
        largura: larguraCargo,
        alinhamento: 'left',
        cor: CORES.cinzaMedio,
        negrito: false,
      },
      {
        texto: textoPend,
        largura: larguraPend,
        alinhamento: 'right',
        cor: temPendencia ? CORES.vermelho : CORES.cinzaEscuro,
        negrito: temPendencia,
      },
    ];
    let xc = M;
    for (const c of celulas) {
      doc.celula({
        x: xc,
        y: y - alturaLinha,
        largura: c.largura,
        altura: alturaLinha,
        texto: c.texto,
        fundo,
        corTexto: c.cor,
        tamanho: 8.5,
        negrito: c.negrito,
        alinhamento: c.alinhamento,
        padding: 4,
      });
      xc += c.largura;
    }
    y -= alturaLinha;
  }

  // --------------------------------------------------------------------- v8
  // NOTAS DA CAPA — quebra de linha real, empilhamento por altura medida.
  let yNotas = Math.max(y - NOTAS_CAPA.deslocamento, NOTAS_CAPA.pisoY);
  yNotas = desenharParagrafo(
    doc,
    'A capa consolida o período e não é assinada. Cada colaborador assina a sua própria folha, ' +
      'que traz o demonstrativo de horários e a identificação da emissão.',
    yNotas,
    { cor: CORES.cinzaMedio }
  );
  yNotas -= NOTAS_CAPA.respiro;

  if (estado === 'parcial') {
    yNotas = desenharParagrafo(
      doc,
      'Documento emitido com pendências abertas. O estado oficial só é emitido quando não há ' +
        'pendências no período.',
      yNotas,
      { cor: CORES.vermelho }
    );
    yNotas -= NOTAS_CAPA.respiro;
  }

  // v7/v8 — aviso de ajustes de horario no periodo, com concordancia correta.
  const ajustesDias = dados.resumo.ajustes_dias || 0;
  const ajustesTipos = dados.resumo.ajustes_tipos || 0;
  if (ajustesTipos > 0) {
    desenharParagrafo(
      doc,
      `Este período contém ${concordar(ajustesTipos, 'horário ajustado', 'horários ajustados')} ` +
        `pelo administrador em ${concordar(ajustesDias, 'dia', 'dias')}. ` +
        'Os horários corrigidos aparecem marcados com * e detalhados no rodapé da folha do colaborador.',
      yNotas,
      { cor: AMBAR }
    );
  }
}

/**
 * Pagina de um colaborador, com resumo, tabela de dias, ajustes, totais e
 * bloco de assinatura. Pode gerar paginas de continuacao se o mes nao couber.
 */
function desenharPaginaColaborador(doc, entrada, { versao, estado, periodoLabel, identificacao }) {
  const tituloBase = entrada.colaborador.nome;
  const matricula = entrada.colaborador.matricula
    ? `  ·  Matrícula ${entrada.colaborador.matricula}`
    : '';
  const metaDireita = `Versão ${versao}  ·  ${estado === 'oficial' ? 'Oficial' : 'Parcial'}`;

  const linhaIdentificacao = identificacao
    ? [
        `Emissão ${identificacao.emissaoVersao}`,
        identificacao.escopo,
        Number.isInteger(identificacao.fechamentoVersao)
          ? `Fechamento v${identificacao.fechamentoVersao}`
          : 'Período sem fechamento',
        identificacao.fechamentoHash
          ? `hash ${String(identificacao.fechamentoHash).slice(0, 16)}`
          : null,
        identificacao.emitidoEm || null,
      ].filter(Boolean).join('  ·  ')
    : null;

  let y = desenharCabecalho(doc, {
    titulo: tituloBase,
    subtitulo: `Competência ${periodoLabel}${matricula}`,
    metaDireita,
    identificacao: linhaIdentificacao,
  });
  y -= 22;

  y = desenharResumoColaborador(doc, y, entrada.totais);
  y -= 24;

  y = desenharHeaderTabela(doc, y);

  for (let i = 0; i < entrada.dias.length; i++) {
    if (y - ALTURA_LINHA_DIA < 90) {
      doc.novaPagina();
      y = desenharCabecalho(doc, {
        titulo: `${tituloBase} (continuação)`,
        subtitulo: `Competência ${periodoLabel}${matricula}`,
        metaDireita,
        identificacao: linhaIdentificacao,
      });
      y -= 22;
      y = desenharHeaderTabela(doc, y);
    }
    y = desenharLinhaDia(doc, y, entrada.dias[i], i);
  }

  // --------------------------------------------------------------------- v8
  // AJUSTES ANTES DOS TOTAIS.
  const listaAjustes = (entrada.ajustes && entrada.ajustes.lista) || [];
  if (listaAjustes.length > 0) {
    const alturaAjustes = alturaBlocoAjustes(listaAjustes);
    if (y - alturaAjustes - 20 < BLOCO_ASSINATURA.reserva) {
      doc.novaPagina();
      y = desenharCabecalho(doc, {
        titulo: `${tituloBase} (ajustes)`,
        subtitulo: `Competência ${periodoLabel}${matricula}`,
        metaDireita,
        identificacao: linhaIdentificacao,
      });
      y -= 22;
    }
    y = desenharBlocoAjustes(doc, y, listaAjustes);
    y -= 8;
  }

  if (y - 20 < BLOCO_ASSINATURA.reserva) {
    doc.novaPagina();
    y = desenharCabecalho(doc, {
      titulo: `${tituloBase} (totais)`,
      subtitulo: `Competência ${periodoLabel}${matricula}`,
      metaDireita,
      identificacao: linhaIdentificacao,
    });
    y -= 22;
  }
  y = desenharTotaisTabela(doc, y, entrada.totais);

  // v6 — bloco de assinatura. Se nao couber, vai para pagina propria com
  // cabecalho completo: a folha assinada precisa se identificar sozinha.
  if (y - BLOCO_ASSINATURA.altura < BLOCO_ASSINATURA.reserva) {
    doc.novaPagina();
    y = desenharCabecalho(doc, {
      titulo: `${tituloBase} (assinatura)`,
      subtitulo: `Competência ${periodoLabel}${matricula}`,
      metaDireita,
      identificacao: linhaIdentificacao,
    });
    y -= 22;
  }
  desenharBlocoAssinatura(doc, y, entrada, { estado, identificacao });
}

/**
 * Gera o PDF do espelho de ponto.
 *
 * dados: saida de espelho.montarEspelho
 * opcoes: {
 *   estado, versao, emitidoEm, emitidoPor,
 *   identificacao: { emissaoVersao, escopo, fechamentoVersao, fechamentoHash,
 *                    competencia, emitidoEm }
 * }
 */
function gerarEspelhoPdf(dados, opcoes = {}) {
  const estado = opcoes.estado
    || (dados.resumo.pendencias > 0 ? 'parcial' : 'oficial');
  const versao = opcoes.versao || 1;
  const emitidoEm = opcoes.emitidoEm instanceof Date ? opcoes.emitidoEm : new Date();
  const dataEmissao = emitidoEm.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const periodoLabel = String(dados.mes).split('-').reverse().join('/');

  const identificacao = opcoes.identificacao
    ? {
        emissaoVersao: opcoes.identificacao.emissaoVersao,
        escopo: opcoes.identificacao.escopo || 'consolidado',
        fechamentoVersao:
          opcoes.identificacao.fechamentoVersao !== undefined
            ? opcoes.identificacao.fechamentoVersao
            : null,
        fechamentoHash: opcoes.identificacao.fechamentoHash || null,
        competencia: periodoLabel,
        emitidoEm: opcoes.identificacao.emitidoEm || dataEmissao,
      }
    : null;

  const doc = new DocumentoPdf();
  desenharCapa(doc, dados, { estado, versao, dataEmissao });

  for (const entrada of dados.espelhos) {
    doc.novaPagina();
    desenharPaginaColaborador(doc, entrada, {
      versao,
      estado,
      periodoLabel,
      identificacao,
    });
  }

  // ---------------------------------------------------------------- v5
  // FAIXA DE ESTADO + RODAPE — SEGUNDA PASSADA, OBRIGATORIAMENTE
  //
  // As paginas de continuacao sao criadas dentro de desenharPaginaColaborador.
  // Uma faixa desenhada durante a construcao nao cobriria as continuacoes.
  const total = doc.totalPaginas;
  for (let i = 0; i < total; i++) {
    doc.selecionarPagina(i);
    if (estado !== 'oficial') {
      desenharFaixaParcial(doc);
    }
    doc.texto('Controle de Ponto, espelho de ponto', M, 26, {
      tamanho: 8,
      cor: CORES.cinzaClaro,
    });
    doc.texto(
      `Versão ${versao}  ·  ${estado === 'oficial' ? 'Oficial' : 'Parcial'}  ·  ` +
      `${dataEmissao}  ·  Página ${i + 1} de ${total}`,
      A4.largura - M,
      26,
      { tamanho: 8, cor: CORES.cinzaClaro, alinhamento: 'right' }
    );
  }
  doc.selecionarPagina(total - 1);
  return doc;
}

const EXPORTS = {
  gerarEspelhoPdf,
  desenharCapa,
  desenharPaginaColaborador,
  desenharCabecalho,
  desenharSelo,
  desenharResumoColaborador,
  desenharHeaderTabela,
  desenharLinhaDia,
  desenharTotaisTabela,
  desenharBlocoAjustes,
  desenharFaixaParcial,
  desenharBlocoAssinatura,
  desenharMarcaDagua,
  desenharParagrafo,
  quebrarLinhas,
  truncar,
  concordar,
  alturaBlocoAjustes,
  COLUNAS_DIAS,
  AMBAR,
  MARCA,
  FAIXA_PARCIAL,
  BLOCO_ASSINATURA,
  BLOCO_AJUSTES,
  SELO,
  ROTULO_VERSAO,
  NOTAS_CAPA,
  ALTURA_LINHA_DIA,
  ROTULO_TIPO_CURTO,
  TIPOS_HORARIO,
};

// ---------------------------------------------------------------------------
// GUARDA DE EXPORTACAO (v10.1)
//
// O erro da v10 foi de digitacao: o objeto de export citava um simbolo que nao
// existia, e a falha aparecia como "ReferenceError: X is not defined" num
// numero de linha, sem dizer que o problema era o NOME no export.
//
// Esta guarda percorre o proprio objeto e, se algum valor nao estiver definido,
// lanca um erro que NOMEIA a chave. Custa alguns microssegundos no carregamento
// e transforma um erro opaco em diagnostico direto.
// ---------------------------------------------------------------------------
Object.keys(EXPORTS).forEach((chave) => {
  if (EXPORTS[chave] === undefined) {
    throw new Error(
      'espelho-pdf: export "' + chave + '" aponta para um simbolo nao definido. ' +
      'Verifique se a constante ou funcao existe com exatamente esse nome.'
    );
  }
});

module.exports = EXPORTS;