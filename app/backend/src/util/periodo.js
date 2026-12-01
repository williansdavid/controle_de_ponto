// ============================================================================
// Utilitarios de periodo (mes, intervalo, validacao)
//
// ---------------------------------------------------------------------------
// POR QUE ESTE ARQUIVO EXISTE (Etapa 12)
//
// rotas-triagem.js tem, internamente, RE_MES, intervaloDoMes(), ontem() e
// hoje(). A Etapa 12 precisa das mesmas coisas em rotas-fechamento.js. Se
// cada rota repetir a implementacao, teremos tres copias da mesma regra —
// e a terceira sempre diverge.
//
// Este modulo centraliza o que e puro: validacao de mes, calculo de
// intervalo e derivacao do mes a partir de uma data. O que depende de
// "agora" (ontem, hoje) tambem esta aqui, mas isolado, porque depende do
// relogio e nao do argumento.
//
// REGRA: nada aqui acessa banco. So string e Date.
// ---------------------------------------------------------------------------
// MES E SEMPRE 'YYYY-MM'
//
// O regex e estrito de proposito: 01 a 12, dois digitos. A v2 das rotas de
// triagem aceitava mes 13 a 99; a v3 corrigiu com este mesmo padrao. Nao
// repetir o erro aqui.
// ============================================================================

const RE_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Verifica se o texto e um mes valido ('YYYY-MM', mes de 01 a 12).
 */
function mesValido(mes) {
  return typeof mes === 'string' && RE_MES.test(mes);
}

/**
 * Verifica se o texto e uma data valida ('YYYY-MM-DD') e existe no calendario.
 *
 * A checagem de existencia e necessaria porque 2026-02-30 passa no regex.
 */
function dataValida(texto) {
  if (typeof texto !== 'string' || !RE_DATA.test(texto)) return false;

  const [a, m, d] = texto.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;

  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a &&
         dt.getUTCMonth() === m - 1 &&
         dt.getUTCDate() === d;
}

/**
 * Intervalo de um mes 'YYYY-MM'.
 * Devolve { de: 'YYYY-MM-01', ate: 'YYYY-MM-<ultimo dia>' } ou null se o
 * mes for invalido.
 */
function intervaloDoMes(mes) {
  if (!mesValido(mes)) return null;

  const [ano, m] = mes.split('-').map(Number);

  // new Date(Date.UTC(ano, m, 0)) devolve o ultimo dia do mes m,
  // porque o dia 0 e o ultimo dia do mes anterior.
  const ultimo = new Date(Date.UTC(ano, m, 0)).getUTCDate();

  if (!Number.isFinite(ultimo) || ultimo < 28 || ultimo > 31) return null;

  return {
    de: mes + '-01',
    ate: mes + '-' + String(ultimo).padStart(2, '0'),
    dias: ultimo,
  };
}

/**
 * Extrai o mes ('YYYY-MM') de uma data ('YYYY-MM-DD' ou timestamp).
 * Devolve null se o texto nao comecar com um mes valido.
 */
function mesDe(data) {
  if (typeof data !== 'string' || data.length < 7) return null;

  const mes = data.slice(0, 7);
  return mesValido(mes) ? mes : null;
}

/**
 * Data local (YYYY-MM-DD) a partir de um Date.
 * O parametro existe para teste; em producao e chamado sem argumento.
 */
function dataLocal(data = new Date()) {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return ano + '-' + mes + '-' + dia;
}

/**
 * Data de hoje, no fuso local.
 */
function hoje() {
  return dataLocal();
}

/**
 * Data de ontem, no fuso local. Limite do backlog de pendencias: o dia
 * corrente nunca soma no fechamento.
 */
function ontem() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return dataLocal(d);
}

/**
 * Lista todas as datas de um intervalo, inclusive as pontas.
 * Devolve array de 'YYYY-MM-DD'.
 */
function listarDatas(de, ate) {
  const datas = [];
  const atual = new Date(de + 'T00:00:00Z');
  const fim = new Date(ate + 'T00:00:00Z');

  if (Number.isNaN(atual.getTime()) || Number.isNaN(fim.getTime())) return datas;
  if (atual > fim) return datas;

  while (atual <= fim) {
    datas.push(dataLocalUTC(atual));
    atual.setUTCDate(atual.getUTCDate() + 1);
  }

  return datas;
}

/**
 * Data 'YYYY-MM-DD' a partir de um Date lido em UTC.
 * Separado de dataLocal porque aqui o Date ja foi construido com T00:00:00Z.
 */
function dataLocalUTC(data) {
  const ano = data.getUTCFullYear();
  const mes = String(data.getUTCMonth() + 1).padStart(2, '0');
  const dia = String(data.getUTCDate()).padStart(2, '0');
  return ano + '-' + mes + '-' + dia;
}

/**
 * Menor entre duas datas 'YYYY-MM-DD'. Comparacao lexicografica e valida
 * para ISO 8601 com largura fixa.
 */
function menorData(a, b) {
  return a < b ? a : b;
}

/**
 * Maior entre duas datas 'YYYY-MM-DD'.
 */
function maiorData(a, b) {
  return a > b ? a : b;
}

module.exports = {
  RE_MES,
  RE_DATA,
  mesValido,
  dataValida,
  intervaloDoMes,
  mesDe,
  dataLocal,
  dataLocalUTC,
  hoje,
  ontem,
  listarDatas,
  menorData,
  maiorData,
};