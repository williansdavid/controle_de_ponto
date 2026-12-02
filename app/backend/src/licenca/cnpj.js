// ============================================================================
// CNPJ — normalizacao, validacao e formatacao
//
// Aceita o formato NUMERICO tradicional e o ALFANUMERICO, que a Receita
// Federal passou a emitir em 31/07/2026.
//
// ---------------------------------------------------------------------------
// O ALGORITMO (nao invente outro)
// ---------------------------------------------------------------------------
// Fonte: Nota Tecnica COCAD/SUARA/RFB n. 49/2024 e o manual de calculo do DV
// publicado pela Receita em gov.br/receitafederal > CNPJ Alfanumerico.
//
// Cada caractere vale: codigo ASCII menos 48.
//   digitos  0..9  ->  0..9      (por isso o CNPJ antigo continua valido)
//   letras   A..Z  -> 17..42     (A = 65 - 48 = 17)
//
// Pesos de 2 a 9, da DIREITA para a ESQUERDA, recomecando em 2 depois do 9.
// Em codigo, sem tabela fixa:
//   peso = ((tamanho - 1 - indice) % 8) + 2
//
// Soma, divide por 11:
//   resto 0 ou 1  ->  digito 0
//   senao         ->  digito 11 - resto
//
// O PRIMEIRO digito sai dos 12 caracteres da base.
// O SEGUNDO sai da base MAIS o primeiro digito (13 caracteres).
//
// ERRO CLASSICO: calcular os dois a partir dos mesmos 12 caracteres. O
// segundo depende do primeiro. O teste cobre isso com os CNPJs de referencia.
//
// ---------------------------------------------------------------------------
// CASOS DE REFERENCIA (conferidos contra a documentacao oficial)
// ---------------------------------------------------------------------------
//   12.ABC.345/01DE-35   ->  DV 35   (exemplo da Receita, alfanumerico)
//   11.222.333/0001-81   ->  DV 81   (exemplo numerico classico)
//   00.000.000/E08G-12   ->  DV 12   (primeiro CNPJ alfanumerico do pais,
//                                     filial do Banco do Brasil, 31/07/2026)
// ============================================================================

const TAMANHO = 14;
const TAMANHO_BASE = 12;

/**
 * Remove pontuacao, forca maiuscula.
 *
 * Precisa produzir o MESMO valor que public.cnpj_normalizar() no Supabase.
 * Se divergir, a consulta devolve 0 linhas e o cliente ve "licenca nao
 * encontrada" com o CNPJ certo — erro que parece de cobranca e e' de codigo.
 */
function normalizar(texto) {
  return String(texto == null ? '' : texto)
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase();
}

/**
 * Valor de um caractere no calculo do DV: ASCII - 48.
 * Caractere fora de 0-9/A-Z devolve NaN e o chamador trata como invalido.
 */
function valorCaractere(caractere) {
  const codigo = caractere.charCodeAt(0);
  const ehDigito = codigo >= 48 && codigo <= 57;
  const ehLetra = codigo >= 65 && codigo <= 90;
  if (!ehDigito && !ehLetra) return NaN;
  return codigo - 48;
}

/**
 * Um digito verificador a partir de uma sequencia de 12 ou 13 caracteres.
 * Funcao pura, exportada para o teste poder exercitar direto.
 */
function calcularDigito(sequencia) {
  let soma = 0;
  for (let i = 0; i < sequencia.length; i++) {
    const valor = valorCaractere(sequencia[i]);
    if (!Number.isFinite(valor)) return NaN;
    const peso = ((sequencia.length - 1 - i) % 8) + 2;
    soma += valor * peso;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/**
 * Os dois digitos verificadores de uma base de 12 caracteres.
 * Devolve string de 2 digitos, ou null se a base for invalida.
 */
function calcularDv(base) {
  const b = normalizar(base);
  if (b.length !== TAMANHO_BASE) return null;
  if (!/^[0-9A-Z]{12}$/.test(b)) return null;

  const primeiro = calcularDigito(b);
  if (!Number.isFinite(primeiro)) return null;

  const segundo = calcularDigito(b + String(primeiro));
  if (!Number.isFinite(segundo)) return null;

  return String(primeiro) + String(segundo);
}

/**
 * Validacao completa.
 *
 * @returns {{ valido: boolean, normalizado: string, motivo: string|null, erro: string|null }}
 *   motivo: por que e' invalido, em portugues, para mostrar na instalacao.
 */
function validar(entrada) {
  const bruto = String(entrada == null ? '' : entrada);
  const n = normalizar(bruto);

  if (n.length === 0) {
    return invalido(n, 'Informe o CNPJ.');
  }

  // Pontuacao no meio e' normal; caractere estranho nao e'.
  // Sem esta checagem, "11.111.111/0001-1X" viraria "1111111100011X" e o
  // erro apareceria como "tamanho errado", confundindo quem digita.
  const soValidos = bruto.replace(/[.\-\/\s]/g, '');
  if (/[^0-9A-Za-z]/.test(soValidos)) {
    return invalido(n, 'O CNPJ so pode ter numeros e letras (sem acento, sem simbolo).');
  }

  if (n.length !== TAMANHO) {
    return invalido(
      n,
      'O CNPJ deve ter 14 caracteres; foram informados ' + n.length + '.'
    );
  }

  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(n)) {
    // As duas ultimas posicoes sao SEMPRE numericas, inclusive no formato
    // alfanumerico (Nota Tecnica COCAD/SUARA/RFB 49/2024).
    return invalido(
      n,
      'As duas ultimas posicoes do CNPJ devem ser numeros (o digito verificador).'
    );
  }

  // CNPJ com todos os caracteres iguais passa no modulo 11 e nao existe.
  // "00000000000000" e' o exemplo: soma 0, resto 0, DV 00. Sem esta guarda,
  // qualquer digitacao de zeros seria aceita.
  if (/^(.)\1{13}$/.test(n)) {
    return invalido(n, 'Este numero nao e um CNPJ valido.');
  }

  const esperado = calcularDv(n.slice(0, TAMANHO_BASE));
  const informado = n.slice(TAMANHO_BASE);

  if (esperado !== informado) {
    return invalido(
      n,
      'Digito verificador incorreto: o CNPJ informado termina em ' +
        informado +
        ', mas o calculo resulta em ' +
        esperado +
        '. Confira os numeros digitados.'
    );
  }

  return { valido: true, normalizado: n, motivo: null, erro: null };
}

function invalido(normalizado, motivo) {
  return { valido: false, normalizado, motivo, erro: 'CNPJ_INVALIDO' };
}

/**
 * Formata para leitura: 00.000.000/0000-00.
 * Funciona tambem no alfanumerico: 12.ABC.345/01DE-35.
 * Devolve a entrada como veio se nao tiver 14 caracteres.
 */
function formatar(texto) {
  const n = normalizar(texto);
  if (n.length !== TAMANHO) return String(texto == null ? '' : texto);
  return (
    n.slice(0, 2) +
    '.' +
    n.slice(2, 5) +
    '.' +
    n.slice(5, 8) +
    '/' +
    n.slice(8, 12) +
    '-' +
    n.slice(12)
  );
}

/**
 * So os 8 primeiros caracteres (a raiz).
 * Util para relatorio de licenca: varias filiais compartilham a raiz, e o
 * dono costuma cobrar por matriz.
 */
function raiz(texto) {
  const n = normalizar(texto);
  return n.length === TAMANHO ? n.slice(0, 8) : '';
}

module.exports = {
  TAMANHO,
  normalizar,
  validar,
  calcularDv,
  calcularDigito,
  formatar,
  raiz,
};
