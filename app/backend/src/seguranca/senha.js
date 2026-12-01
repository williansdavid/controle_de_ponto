// ============================================================================
// Hash e verificacao de senha com scrypt nativo do Node
// Zero dependencia externa, zero binario compilado
//
// Formato do hash gravado no banco:
//   scrypt$<N>$<r>$<p>$<salt_hex>$<hash_hex>
//
// O prefixo "scrypt$" permite migrar de algoritmo no futuro comparando o
// prefixo antes de verificar.
//
// ---------------------------------------------------------------------------
// ACRESCIMO DA ETAPA 8.5 (06/11/2026)
//
// validarForca() nasce aqui porque a Etapa 9 exige "alteracao de senha com
// confirmacao dupla e indicacao de forca minima". A regra tem que viver no
// dominio, nao na tela — senao cada tela de senha reinventa a regra e a API
// aceita senha fraca vinda de qualquer outro cliente.
//
// A regra e deliberadamente simples: minimo de 8 caracteres, pelo menos uma
// letra e um numero, sem sequencia obvia. Nao exigimos simbolo especial
// porque o sistema e usado por operadores em balcao — exigir simbolo leva a
// "senha123!", que e pior na pratica do que uma senha longa sem simbolo.
// ============================================================================

const crypto = require('node:crypto');

// Parametros OWASP para scrypt
const CUSTO_N = 16384;      // 2^14, custo de CPU e memoria
const CUSTO_R = 8;          // tamanho do bloco
const CUSTO_P = 1;          // paralelismo
const TAMANHO_SALT = 16;    // bytes
const TAMANHO_HASH = 64;    // bytes
const VERSAO = 'scrypt';

// Politica de forca
const SENHA_MINIMO = 8;
const SENHA_MAXIMO = 128;

/** Sequencias obvias recusadas no inicio do valor (compara em minusculas). */
const SEQUENCIAS_OBVIAS = [
  '123456', '12345678', '87654321', 'abcdef', 'qwerty',
  'senha', 'password', 'admin', 'ponto123', '111111', '000000',
];

/**
 * Gera o hash de uma senha em texto puro.
 * Retorna a string completa no formato scrypt$...
 */
function gerarHash(senha) {
  if (typeof senha !== 'string') {
    throw new TypeError('Senha deve ser string.');
  }
  if (senha.length === 0) {
    throw new Error('Senha nao pode ser vazia.');
  }

  const salt = crypto.randomBytes(TAMANHO_SALT);

  const hash = crypto.scryptSync(senha, salt, TAMANHO_HASH, {
    N: CUSTO_N,
    r: CUSTO_R,
    p: CUSTO_P,
    maxmem: 64 * 1024 * 1024,
  });

  return [
    VERSAO,
    CUSTO_N,
    CUSTO_R,
    CUSTO_P,
    salt.toString('hex'),
    hash.toString('hex'),
  ].join('$');
}

/**
 * Verifica uma senha em texto puro contra o hash gravado.
 * Retorna true ou false. Nunca lanca excecao por senha errada.
 */
function verificarSenha(senha, hashGravado) {
  if (typeof senha !== 'string' || typeof hashGravado !== 'string') {
    return false;
  }

  const partes = hashGravado.split('$');

  // Espera exatamente: versao, N, r, p, salt, hash
  if (partes.length !== 6) {
    return false;
  }

  const [versao, nTexto, rTexto, pTexto, saltHex, hashHex] = partes;

  if (versao !== VERSAO) {
    return false;
  }

  const n = Number(nTexto);
  const r = Number(rTexto);
  const p = Number(pTexto);

  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) {
    return false;
  }

  let salt;
  let hashEsperado;
  try {
    salt = Buffer.from(saltHex, 'hex');
    hashEsperado = Buffer.from(hashHex, 'hex');
  } catch (_) {
    return false;
  }

  if (salt.length === 0 || hashEsperado.length === 0) {
    return false;
  }

  let hashCalculado;
  try {
    hashCalculado = crypto.scryptSync(senha, salt, hashEsperado.length, {
      N: n,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    });
  } catch (_) {
    return false;
  }

  // Comparacao em tempo constante para evitar timing attack
  if (hashCalculado.length !== hashEsperado.length) {
    return false;
  }

  return crypto.timingSafeEqual(hashCalculado, hashEsperado);
}

/**
 * Verifica se um hash gravado e do formato scrypt atual.
 * Usado para detectar hashes legados do seed (bcrypt) e exigir a troca no
 * primeiro acesso.
 */
function hashNecessitaMigracao(hashGravado) {
  if (typeof hashGravado !== 'string') return true;
  return !hashGravado.startsWith(`${VERSAO}$`);
}

/**
 * Valida a forca de uma senha nova.
 *
 * Devolve null quando a senha e aceitavel, ou a mensagem do primeiro
 * problema encontrado. A mensagem e escrita para o usuario final, nao para
 * o desenvolvedor.
 */
function validarForca(senha) {
  if (typeof senha !== 'string') {
    return 'A senha deve ser um texto.';
  }

  if (senha.length < SENHA_MINIMO) {
    return `A senha deve ter ao menos ${SENHA_MINIMO} caracteres.`;
  }

  if (senha.length > SENHA_MAXIMO) {
    return `A senha deve ter no maximo ${SENHA_MAXIMO} caracteres.`;
  }

  if (senha !== senha.trim()) {
    return 'A senha nao pode comecar nem terminar com espaco.';
  }

  if (!/[A-Za-z]/.test(senha)) {
    return 'A senha deve conter ao menos uma letra.';
  }

  if (!/[0-9]/.test(senha)) {
    return 'A senha deve conter ao menos um numero.';
  }

  const minuscula = senha.toLowerCase();

  for (const sequencia of SEQUENCIAS_OBVIAS) {
    if (minuscula.includes(sequencia)) {
      return 'A senha nao pode conter sequencias obvias como "123456" ou o nome do sistema.';
    }
  }

  // Caractere repetido em sequencia: aaaaaa, 1111111
  if (/(.)\1{3,}/.test(senha)) {
    return 'A senha nao pode repetir o mesmo caractere quatro vezes seguidas.';
  }

  return null;
}

/**
 * Mede a forca da senha numa escala de 0 a 4, para a barra visual da tela.
 * Nao e usado para aceitar ou recusar: quem decide e validarForca().
 */
function medirForca(senha) {
  if (typeof senha !== 'string' || senha.length === 0) {
    return { nivel: 0, rotulo: 'vazia' };
  }

  let pontos = 0;

  if (senha.length >= SENHA_MINIMO) pontos += 1;
  if (senha.length >= 12) pontos += 1;
  if (/[A-Z]/.test(senha) && /[a-z]/.test(senha)) pontos += 1;
  if (/[0-9]/.test(senha)) pontos += 1;
  if (/[^A-Za-z0-9]/.test(senha)) pontos += 1;

  const nivel = Math.min(4, pontos);
  const rotulos = ['muito fraca', 'fraca', 'razoavel', 'boa', 'forte'];

  return { nivel, rotulo: rotulos[nivel] };
}

module.exports = {
  gerarHash,
  verificarSenha,
  hashNecessitaMigracao,
  validarForca,
  medirForca,
  PARAMETROS: {
    N: CUSTO_N,
    r: CUSTO_R,
    p: CUSTO_P,
    tamanhoSalt: TAMANHO_SALT,
    tamanhoHash: TAMANHO_HASH,
    senhaMinimo: SENHA_MINIMO,
    senhaMaximo: SENHA_MAXIMO,
  },
};