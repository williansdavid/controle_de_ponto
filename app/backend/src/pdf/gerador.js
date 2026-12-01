// ============================================================================
// Escritor de PDF 1.4 em Node puro, sem dependencia externa
//
// Por que existe: o projeto nao usa nenhuma dependencia npm em nenhuma das
// etapas anteriores e nao vai comecar aqui. jsPDF resolveria, mas traria
// node_modules para o instalador da Etapa 8.
//
// O QUE ESTE MODULO FAZ:
//   - documentos de varias paginas
//   - texto Helvetica (base-14, sem embutir fonte) com acentos via WinAnsi
//   - retangulos preenchidos (cabecalho, faixa da tabela)
//   - linhas e grades da tabela
//   - rodape com numeracao "Pagina X de Y"
//   - TEXTO ROTACIONADO (v5) em qualquer angulo, via matriz de texto Tm
//   - OPACIDADE (v5) em texto e retangulo, via ExtGState com /ca
//
// O QUE NAO FAZ (e nao precisa):
//   - quebra automatica de paragrafo (cortamos por largura de coluna)
//   - imagens, links, fontes embutidas, cifra
//
// ---------------------------------------------------------------------------
// ACRESCIMO v5 (12/11/2026) — MARCA D'AGUA DIAGONAL NA ETAPA 13
//
// DOIS ACRESCIMOS, ambos aditivos. Nenhuma assinatura existente mudou.
//
// 1. TEXTO ROTACIONADO (textoRotacionado)
//
//    O PDF 1.4 gira conteudo pela matriz de texto Tm:
//        cos sen -sen cos tx ty  Tm
//    aplicada ANTES do Tj, dentro do bloco BT/ET. Sem Tm, todo texto sai
//    horizontal via Td — era a limitacao que impedia a marca d'agua.
//
//    POR QUE NAO USAR "q <matriz> cm ... Q": a matriz cm afeta o sistema de
//    coordenadas de DESENHO, e o texto ficaria rotacionado junto com a
//    posicao. Com Tm, o ponto (x, y) e o sistema de pagina continuam
//    previsiveis: voce pede o texto em (x, y) e ele aparece ali, girado.
//
// 2. OPACIDADE (ExtGState com /ca)
//
//    Marca d'agua diagonal sobre uma tabela de 22 linhas so funciona com
//    transparencia real. Sem alpha, a marca opaca COBRE o texto que deveria
//    apenas atravessar.
//
//    COMO FUNCIONA: PDF 1.4 declara recursos /ExtGState num dicionario de
//    pagina. Cada nivel de alpha vira um objeto:
//        << /Type /ExtGState /ca 0.07 /CA 0.07 >>
//    e o conteudo referencia antes de desenhar:
//        /GS1 gs
//
//    CACHE POR NIVEL: se 0.07 aparece 40 vezes no documento, criamos UM
//    objeto e referenciamos 40 vezes. O mapa _extGStates guarda
//    "alpha -> nome do recurso" e o toBuffer() materializa os objetos no
//    fim, quando o total de paginas ja e conhecido.
//
//    RESTRICAO DELIBERADA: alpha de TRAÇO (/CA) e de PREENCHIMENTO (/ca)
//    recebem o mesmo valor. Marca d'agua usa texto preenchido; separar os
//    dois nao traria ganho e complicaria a API.
//
// O QUE NAO FOI ALTERADO: a estrutura do arquivo PDF, o xref, a codificacao
// WinAnsi, a metrica de fonte e a formula do hash(). O hash continua sendo
// sha256 do buffer final — e como o buffer muda quando ha marca d'Agua, o
// hash muda junto. Isso e CORRETO: o hash identifica o arquivo emitido.
//
// ---------------------------------------------------------------------------
// ESTRUTURA DO ARQUIVO:
//   1 0 obj  Catalog
//   2 0 obj  Pages
//   3 0 obj  Font Helvetica
//   4 0 obj  Font Helvetica-Bold
//   5..      ExtGState (v5, um por nivel de alpha usado)
//   ..       par (Page, Contents) por pagina
//   xref     tabela de offsets
//   trailer  /Root /Size
//   %%EOF
//
// ATENCAO: o xref e a parte fragil. Cada offset precisa apontar para o
// byte exato do "N 0 obj". Um byte errado e o leitor nao abre. Por isso
// montamos tudo em buffer e calculamos os offsets AO FINAL, nunca durante.
//
// CORRECAO v4:
//   - larguraTexto com negrito subestimava a largura real do Helvetica-Bold
//     (0.55), o que fazia cortarTexto truncar a ultima letra em celulas
//     apertadas. O selo "Documento Parcial" saia como "Documento Partia".
//     Fator de negrito corrigido para 0.58.
//   - adicionado margemSeguranca em cortarTexto: o corte so acontece quando
//     o texto excede a largura por mais de 1pt, evitando truncamento por
//     arredondamento em textos que quase cabem.
// ============================================================================

const A4 = { largura: 595.28, altura: 841.89 };

const CORES = {
  verde: [22, 101, 52],
  branco: [255, 255, 255],
  cinzaEscuro: [20, 20, 20],
  cinzaMedio: [90, 90, 90],
  cinzaClaro: [150, 150, 150],
  linhaAlternada: [245, 245, 245],
  borda: [210, 210, 210],
  vermelho: [153, 27, 27],
  // v5 — marca d'agua. Cinza neutro, sem temperatura, para nao competir
  // com o verde institucional nem com o ambar do selo de parcial.
  marcaDagua: [110, 110, 110],
};

/**
 * Fatores de largura por caractere para Helvetica.
 *
 * SUPERESTIMA de proposito (0.52 normal, 0.58 negrito). Um texto que sobra
 * alguns decimos de ponto dentro da celula e visualmente aceitavel; um texto
 * cortado na ultima letra nao e.
 */
const FATOR_LARGURA_NORMAL = 0.52;
const FATOR_LARGURA_NEGRITO = 0.58;

/**
 * Codifica texto para WinAnsi (cp1252), que cobre portugues.
 * Caracteres fora da tabela viram '?'.
 */
function codificarWinAnsi(texto) {
  const mapa = {
    'á': 0xe1, 'à': 0xe0, 'â': 0xe2, 'ã': 0xe3, 'ä': 0xe4,
    'Á': 0xc1, 'À': 0xc0, 'Â': 0xc2, 'Ã': 0xc3, 'Ä': 0xc4,
    'é': 0xe9, 'è': 0xe8, 'ê': 0xea, 'ë': 0xeb,
    'É': 0xc9, 'È': 0xc8, 'Ê': 0xca, 'Ë': 0xcb,
    'í': 0xed, 'ì': 0xec, 'î': 0xee, 'ï': 0xef,
    'Í': 0xcd, 'Ì': 0xcc, 'Î': 0xce, 'Ï': 0xcf,
    'ó': 0xf3, 'ò': 0xf2, 'ô': 0xf4, 'õ': 0xf5, 'ö': 0xf6,
    'Ó': 0xd3, 'Ò': 0xd2, 'Ô': 0xd4, 'Õ': 0xd5, 'Ö': 0xd6,
    'ú': 0xfa, 'ù': 0xf9, 'û': 0xfb, 'ü': 0xfc,
    'Ú': 0xda, 'Ù': 0xd9, 'Û': 0xdb, 'Ü': 0xdc,
    'ç': 0xe7, 'Ç': 0xc7,
    'ñ': 0xf1, 'Ñ': 0xd1,
    'º': 0xba, 'ª': 0xaa, '°': 0xb0,
    '–': 0x96, '—': 0x97, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94,
    '·': 0xb7, '•': 0x95,
  };

  const bytes = [];
  for (const ch of texto) {
    const cp = ch.codePointAt(0);
    if (cp < 128) {
      bytes.push(cp);
    } else if (mapa[ch] !== undefined) {
      bytes.push(mapa[ch]);
    } else {
      bytes.push(0x3f); // '?'
    }
  }
  return Buffer.from(bytes);
}

/**
 * Escapa texto para sintaxe de string PDF.
 */
function escaparPdf(texto) {
  return texto
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Estima largura de texto em pontos, para Helvetica.
 */
function larguraTexto(texto, tamanho, negrito = false) {
  const fator = negrito ? FATOR_LARGURA_NEGRITO : FATOR_LARGURA_NORMAL;
  return String(texto).length * tamanho * fator;
}

/**
 * Corta texto para caber numa largura, com reticencias.
 *
 * MARGEM DE SEGURANCA: so corta quando o texto excede a largura por mais
 * de MARGEM_CORTE pontos.
 */
const MARGEM_CORTE = 1.5;

function cortarTexto(texto, larguraMax, tamanho, negrito = false) {
  const bruto = String(texto);
  const largura = larguraTexto(bruto, tamanho, negrito);
  if (largura <= larguraMax + MARGEM_CORTE) return bruto;

  let resultado = bruto;
  while (
    resultado.length > 1 &&
    larguraTexto(resultado + '...', tamanho, negrito) > larguraMax
  ) {
    resultado = resultado.slice(0, -1);
  }
  return resultado + '...';
}

/**
 * Numero com no maximo 2 casas, sem -0.
 */
function num(n) {
  const v = Math.round(n * 100) / 100;
  return Object.is(v, -0) ? 0 : v;
}

/**
 * Converte angulo em graus para radianos.
 */
function radianos(graus) {
  return (graus * Math.PI) / 180;
}

/**
 * Construtor de documento PDF.
 */
class DocumentoPdf {
  constructor() {
    this._paginas = [];
    this._atual = null;
    this.paginaAtualNumero = 1;

    // v5 — mapa de alpha usado -> nome do recurso ExtGState ("GS1", "GS2"...).
    // A materializacao em objeto acontece no toBuffer(), quando o documento
    // inteiro ja foi desenhado e so os niveis EFETIVAMENTE usados entram.
    this._extGStates = new Map();
    this._proximoGs = 1;

    this.novaPagina();
  }

  /**
   * Abre nova pagina e a torna corrente.
   */
  novaPagina() {
    this._atual = { conteudo: [], gsUsados: new Set() };
    this._paginas.push(this._atual);
    this.paginaAtualNumero = this._paginas.length;
    return this;
  }

  /**
   * Seleciona pagina existente para desenho (usado no rodape final).
   */
  selecionarPagina(indice) {
    if (!Number.isInteger(indice) || indice < 0 || indice >= this._paginas.length) {
      throw new RangeError(`Pagina ${indice} nao existe. Total: ${this._paginas.length}.`);
    }
    this._atual = this._paginas[indice];
    this.paginaAtualNumero = indice + 1;
    return this;
  }

  get paginaAtual() {
    return this._atual;
  }

  get totalPaginas() {
    return this._paginas.length;
  }

  // -------------------------------------------------------------- primitivas

  _corTripla(cor) {
    return cor.map((c) => (c / 255).toFixed(3)).join(' ');
  }

  /**
   * Registra um nivel de alpha e devolve o nome do recurso ("GS1").
   *
   * CACHE: o mesmo alpha reaproveita o mesmo recurso. Tambem marca a pagina
   * atual como usuaria do recurso, para o /Resources dela so declarar o que
   * realmente desenha.
   */
  _registrarAlpha(alpha) {
    const valor = Math.max(0, Math.min(1, Number(alpha)));

    let nome = this._extGStates.get(valor);
    if (!nome) {
      nome = 'GS' + this._proximoGs++;
      this._extGStates.set(valor, nome);
    }

    if (this._atual.gsUsados) this._atual.gsUsados.add(nome);
    return nome;
  }

  /**
   * Prefixo "q /GSn gs" quando ha opacidade, ou string vazia.
   *
   * POR QUE q/Q: o estado grafico (gs) GRUDA no fluxo de conteudo. Sem
   * salvar e restaurar, todos os desenhos seguintes herdariam o alpha. O
   * par q/Q isola o efeito no desenho que o pediu.
   */
  _prefixoOpacidade(alpha) {
    if (alpha === undefined || alpha === null) return { abre: '', fecha: '' };
    if (!(alpha < 1)) return { abre: '', fecha: '' };
    const nome = this._registrarAlpha(alpha);
    return { abre: `q\n/${nome} gs\n`, fecha: 'Q' };
  }

  /**
   * Retangulo preenchido.
   */
  retangulo(x, y, largura, altura, cor, opacidade = null) {
    const gs = this._prefixoOpacidade(opacidade);
    this._atual.conteudo.push(
      `${gs.abre}${this._corTripla(cor)} rg\n` +
      `${num(x)} ${num(y)} ${num(largura)} ${num(altura)} re f` +
      (gs.fecha ? `\n${gs.fecha}` : '')
    );
    return this;
  }

  /**
   * Linha.
   */
  linha(x1, y1, x2, y2, cor = CORES.borda, espessura = 0.5) {
    this._atual.conteudo.push(
      `${this._corTripla(cor)} RG\n${num(espessura)} w\n` +
      `${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S`
    );
    return this;
  }

  /**
   * Texto. x,y e a base da linha (origem PDF: embaixo a esquerda).
   * alinhamento: 'left' | 'center' | 'right'
   */
  texto(txt, x, y, {
    tamanho = 10,
    negrito = false,
    cor = CORES.cinzaEscuro,
    alinhamento = 'left',
    larguraMax = null,
    opacidade = null,
  } = {}) {
    let conteudo = String(txt ?? '');

    if (larguraMax !== null && larguraMax > 0) {
      conteudo = cortarTexto(conteudo, larguraMax, tamanho, negrito);
    }

    let xFinal = x;
    if (alinhamento === 'right') {
      xFinal = x - larguraTexto(conteudo, tamanho, negrito);
    } else if (alinhamento === 'center') {
      xFinal = x - larguraTexto(conteudo, tamanho, negrito) / 2;
    }

    const fonte = negrito ? '/F2' : '/F1';
    const gs = this._prefixoOpacidade(opacidade);

    this._atual.conteudo.push(
      `${gs.abre}${this._corTripla(cor)} rg\n` +
      `BT\n${fonte} ${num(tamanho)} Tf\n` +
      `${num(xFinal)} ${num(y)} Td\n` +
      `(${escaparPdf(conteudo)}) Tj\nET` +
      (gs.fecha ? `\n${gs.fecha}` : '')
    );
    return this;
  }

  /**
   * Texto rotacionado (v5).
   *
   * x, y — ponto de ANCORAGEM, no sistema de coordenadas da pagina.
   * anguloGraus — sentido anti-horario (positivo = sobe para a direita).
   * alinhamento — onde o texto fica em relacao ao ponto, ANTES de girar.
   *
   * COMO FUNCIONA: usa Tm (matriz de texto) em vez de Td.
   *
   *   cos  sen  -sen  cos  tx  ty  Tm
   *
   * Os quatro primeiros sao a matriz de rotacao 2x2; tx/ty sao a translacao.
   * Ao contrario de cm (que transforma o sistema de coordenadas inteiro),
   * Tm afeta SOMENTE o texto que vem depois — a posicao continua sendo
   * interpretada no sistema normal da pagina, o que torna o ponto de
   * ancoragem previsivel para quem chama.
   *
   * ALINHAMENTO: calculado sobre a largura estimada e aplicado como
   * deslocamento LOCAL (em unidades do texto, antes da rotacao). Por isso
   * centralizar um texto girado nao exige trigonometria no chamador.
   */
  textoRotacionado(txt, x, y, anguloGraus, {
    tamanho = 10,
    negrito = false,
    cor = CORES.cinzaEscuro,
    alinhamento = 'left',
    larguraMax = null,
    opacidade = null,
  } = {}) {
    let conteudo = String(txt ?? '');

    if (larguraMax !== null && larguraMax > 0) {
      conteudo = cortarTexto(conteudo, larguraMax, tamanho, negrito);
    }

    const largura = larguraTexto(conteudo, tamanho, negrito);

    // Deslocamento LOCAL aplicado na matriz, nao na pagina.
    let deslocamento = 0;
    if (alinhamento === 'center') deslocamento = -largura / 2;
    else if (alinhamento === 'right') deslocamento = -largura;

    const rad = radianos(anguloGraus);
    const cos = Math.cos(rad);
    const sen = Math.sin(rad);

    // Deslocamento local (dx=deslocamento, dy=0) rotacionado para a pagina:
    //   dxPagina = deslocamento * cos
    //   dyPagina = deslocamento * sen
    const tx = x + deslocamento * cos;
    const ty = y + deslocamento * sen;

    const fonte = negrito ? '/F2' : '/F1';
    const gs = this._prefixoOpacidade(opacidade);

    this._atual.conteudo.push(
      `${gs.abre}${this._corTripla(cor)} rg\n` +
      `BT\n${fonte} ${num(tamanho)} Tf\n` +
      `${num(cos)} ${num(sen)} ${num(-sen)} ${num(cos)} ${num(tx)} ${num(ty)} Tm\n` +
      `(${escaparPdf(conteudo)}) Tj\nET` +
      (gs.fecha ? `\n${gs.fecha}` : '')
    );
    return this;
  }

  /**
   * Celula de tabela: fundo opcional, borda e texto.
   * x,y e o canto INFERIOR esquerdo da celula.
   * Suporta quebra por '\n' no texto.
   */
  celula({
    x, y, largura, altura,
    texto: txt = '',
    fundo = null,
    corTexto = CORES.cinzaEscuro,
    tamanho = 8.5,
    negrito = false,
    alinhamento = 'left',
    padding = 4,
  }) {
    if (fundo) {
      this.retangulo(x, y, largura, altura, fundo);
    }

    // Borda
    this.linha(x, y, x + largura, y, CORES.borda, 0.4);
    this.linha(x, y + altura, x + largura, y + altura, CORES.borda, 0.4);
    this.linha(x, y, x, y + altura, CORES.borda, 0.4);
    this.linha(x + largura, y, x + largura, y + altura, CORES.borda, 0.4);

    const larguraUtil = Math.max(largura - padding * 2, 1);
    const linhas = String(txt ?? '').split('\n');

    // Centraliza verticalmente o bloco de linhas
    const alturaLinha = tamanho + 2;
    const alturaBloco = linhas.length * alturaLinha;
    let yTexto = y + (altura - alturaBloco) / 2 + (alturaLinha - tamanho) + 1;

    for (const l of linhas) {
      let xTexto = x + padding;
      if (alinhamento === 'right') xTexto = x + largura - padding;
      if (alinhamento === 'center') xTexto = x + largura / 2;

      this.texto(l, xTexto, yTexto, {
        tamanho,
        negrito,
        cor: corTexto,
        alinhamento,
        larguraMax: larguraUtil,
      });

      yTexto -= alturaLinha;
    }

    return this;
  }

  // ---------------------------------------------------------------- montagem

  /**
   * Serializa em Buffer.
   */
  toBuffer() {
    const objetos = [];
    const numPaginas = this._paginas.length;

    // Faixa de ids: 1..4 reservados; ExtGState em seguida; depois paginas.
    const idsExtGState = new Map();
    let cursor = 5;

    for (const [alpha, nome] of this._extGStates) {
      idsExtGState.set(nome, cursor++);
    }

    const primeiroPaginaObj = cursor;
    const idsPagina = [];
    const idsConteudo = [];

    let c = primeiroPaginaObj;
    for (let i = 0; i < numPaginas; i++) {
      idsPagina.push(c++);
      idsConteudo.push(c++);
    }

    objetos.push({ num: 1, corpo: '<< /Type /Catalog /Pages 2 0 R >>' });

    objetos.push({
      num: 2,
      corpo:
        `<< /Type /Pages /Kids [${idsPagina.map((n) => `${n} 0 R`).join(' ')}] ` +
        `/Count ${numPaginas} >>`,
    });

    objetos.push({
      num: 3,
      corpo: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    });

    objetos.push({
      num: 4,
      corpo: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    });

    // ExtGState — um objeto por nivel de alpha efetivamente usado
    for (const [alpha, nome] of this._extGStates) {
      const a = Number(alpha).toFixed(3);
      objetos.push({
        num: idsExtGState.get(nome),
        corpo: `<< /Type /ExtGState /ca ${a} /CA ${a} >>`,
      });
    }

    for (let i = 0; i < numPaginas; i++) {
      const pagina = this._paginas[i];

      // /Resources declara SÓ os ExtGState que esta pagina usa.
      let blocoGs = '';
      if (pagina.gsUsados && pagina.gsUsados.size > 0) {
        const pares = [...pagina.gsUsados]
          .map((nome) => `/${nome} ${idsExtGState.get(nome)} 0 R`)
          .join(' ');
        blocoGs = ` /ExtGState << ${pares} >>`;
      }

      objetos.push({
        num: idsPagina[i],
        corpo:
          `<< /Type /Page /Parent 2 0 R ` +
          `/MediaBox [0 0 ${A4.largura.toFixed(2)} ${A4.altura.toFixed(2)}] ` +
          `/Resources << /Font << /F1 3 0 R /F2 4 0 R >>${blocoGs} >> ` +
          `/Contents ${idsConteudo[i]} 0 R >>`,
      });

      const stream = pagina.conteudo.join('\n');

      const streamBuf = Buffer.concat([
        Buffer.from(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n`, 'latin1'),
        Buffer.from(stream, 'latin1'),
        Buffer.from('\nendstream', 'latin1'),
      ]);

      objetos.push({ num: idsConteudo[i], corpo: streamBuf });
    }

    objetos.sort((a, b) => a.num - b.num);

    const partes = [];
    let offset = 0;

    const cabecalho = Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1');
    partes.push(cabecalho);
    offset += cabecalho.length;

    const offsets = {};

    for (const obj of objetos) {
      const prefixo = Buffer.from(`${obj.num} 0 obj\n`, 'latin1');
      const sufixo = Buffer.from('\nendobj\n', 'latin1');
      const corpoBuf = Buffer.isBuffer(obj.corpo)
        ? obj.corpo
        : Buffer.from(obj.corpo, 'latin1');

      offsets[obj.num] = offset;
      partes.push(prefixo);
      offset += prefixo.length;

      partes.push(corpoBuf);
      offset += corpoBuf.length;

      partes.push(sufixo);
      offset += sufixo.length;
    }

    const totalObjetos = objetos.length + 1;
    const xrefInicio = offset;

    let xref = `xref\n0 ${totalObjetos}\n`;
    xref += '0000000000 65535 f \n';
    for (const obj of objetos) {
      xref += String(offsets[obj.num]).padStart(10, '0') + ' 00000 n \n';
    }

    const xrefBuf = Buffer.from(xref, 'latin1');
    partes.push(xrefBuf);

    const trailerBuf = Buffer.from(
      `trailer\n<< /Size ${totalObjetos} /Root 1 0 R >>\n` +
      `startxref\n${xrefInicio}\n%%EOF\n`,
      'latin1'
    );
    partes.push(trailerBuf);

    return Buffer.concat(partes);
  }

  /**
   * Hash sha256 do PDF, para gravar em relatorio_emissao.
   */
  hash() {
    const crypto = require('node:crypto');
    return crypto.createHash('sha256').update(this.toBuffer()).digest('hex');
  }
}

module.exports = {
  DocumentoPdf,
  A4,
  CORES,
  codificarWinAnsi,
  larguraTexto,
  cortarTexto,
  FATOR_LARGURA_NORMAL,
  FATOR_LARGURA_NEGRITO,
  MARGEM_CORTE,
};