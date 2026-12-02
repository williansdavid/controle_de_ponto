#!/usr/bin/env node
/**
 * medir-contraste-tema.js — WCAG nos dois temas
 *
 * CALCULA DE VERDADE. Le os tokens do tema.css, compoe as cores (hex ou
 * rgba sobre o fundo) e aplica a formula de luminancia relativa da WCAG 2.1:
 *
 *   L = 0.2126*R + 0.7152*G + 0.0722*B   (com R,G,B linearizados)
 *   contraste = (Lclaro + 0.05) / (Lescuro + 0.05)
 *
 * PISO (WCAG 1.4.3 e 1.4.11):
 *   4,5:1  texto normal (< 18,66px bold / 24px)
 *   3,0:1  texto grande, borda de componente e indicador de foco
 *
 * Um tema que "parece bom" e reprova aqui e' um tema que alguem vai reclamar
 * de nao conseguir ler. Por isso a medicao vem antes do print.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.resolve(__dirname, '..', '..');
const CSS = path.join(RAIZ, 'app', 'frontend', 'css', 'tema.css');

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

/* ---------------------------------------------------------------- parse */

/**
 * Extrai as declaracoes de um seletor, IGNORANDO o que esta' dentro de
 * @media.
 *
 * DUAS RAZOES PARA ISSO:
 *  1. o bloco de impressao redefine os mesmos tokens para papel claro; ler
 *     aquele bloco fazia o tema escuro medir cores do tema claro e reprovar
 *     por defeito do medidor, nao do CSS;
 *  2. percorrer por chaves e' legivel, enquanto uma regex com chaves de
 *     fechamento escapa vira adivinhacao.
 */
/**
 * Remove comentarios /* ... *\/ ANTES de qualquer busca por seletor.
 *
 * Sem isso o extrator achava ":root" dentro do comentario de cabecalho
 * ("...na mesma especificidade (:root)") e lia um bloco falso, deixando
 * todos os tokens do tema claro sem valor. O medidor reprovava o CSS por um
 * erro dele proprio — e um medidor que mente e' pior do que nao ter medidor.
 */
function removerComentarios(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function removerMedia(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const at = css.indexOf('@media', i);
    if (at === -1) { out += css.slice(i); break; }
    out += css.slice(i, at);
    let j = css.indexOf('{', at);
    if (j === -1) { break; }
    let prof = 0;
    let fim = -1;
    for (let k = j; k < css.length; k++) {
      if (css[k] === '{') prof++;
      else if (css[k] === '}') { prof--; if (prof === 0) { fim = k; break; } }
    }
    if (fim === -1) break;
    i = fim + 1;
  }
  return out;
}

/** Extrai as declaracoes de um seletor exato, no texto ja' sem @media. */
function blocoTokens(css, seletores) {
  const texto = removerMedia(removerComentarios(css));
  const tokens = {};

  for (const alvo of seletores) {
    const alvoLimpo = alvo.trim();
    let pos = 0;
    while (pos < texto.length) {
      const i = texto.indexOf(alvoLimpo, pos);
      if (i === -1) break;

      // precisa ser o seletor inteiro: "{...}" logo depois (com espacos)
      const depois = texto.slice(i + alvoLimpo.length);
      const m = depois.match(/^\s*\{/);
      if (!m) { pos = i + alvoLimpo.length; continue; }

      const abre = i + alvoLimpo.length + m[0].length - 1;
      let prof = 0;
      let fecha = -1;
      for (let k = abre; k < texto.length; k++) {
        if (texto[k] === '{') prof++;
        else if (texto[k] === '}') { prof--; if (prof === 0) { fecha = k; break; } }
      }
      if (fecha === -1) break;

      const corpo = texto.slice(abre + 1, fecha);
      for (const decl of corpo.split(';')) {
        const mm = decl.match(/^\s*(--[a-z0-9-]+)\s*:\s*(.+?)\s*$/i);
        if (mm) tokens[mm[1]] = mm[2];
      }
      pos = fecha + 1;
    }
  }

  return tokens;
}

/* ---------------------------------------------------------------- cores */

function hexParaRgb(hex) {
  let h = hex.replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length === 8) h = h.slice(0, 6); // ignora alfa no hex
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function rgbParaHex([r, g, b]) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** Compoe rgba sobre um fundo opaco. */
function compor(rgba, fundoHex) {
  const m = rgba.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (!m) return rgba;
  const a = m[4] === undefined ? 1 : Number(m[4]);
  const f = hexParaRgb(fundoHex);
  return rgbParaHex([
    Number(m[1]) * a + f[0] * (1 - a),
    Number(m[2]) * a + f[1] * (1 - a),
    Number(m[3]) * a + f[2] * (1 - a),
  ]);
}

/** Resolve o valor de um token, seguindo um nivel de var(). */
function cor(valor, tokens) {
  if (!valor) return null;
  let v = valor.trim();
  const mv = v.match(/^var\((--[a-z0-9-]+)\)$/i);
  if (mv) v = tokens[mv[1]];
  if (!v) return null;
  if (v.startsWith('#')) return v;
  if (v.startsWith('rgb')) return v;
  return null;
}

function linearizar(c) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminancia(hex) {
  const [r, g, b] = hexParaRgb(hex);
  return 0.2126 * linearizar(r) + 0.7152 * linearizar(g) + 0.0722 * linearizar(b);
}

function contraste(hexA, hexB) {
  const a = luminancia(hexA);
  const b = luminancia(hexB);
  const claro = Math.max(a, b);
  const escuro = Math.min(a, b);
  return (claro + 0.05) / (escuro + 0.05);
}

/* ------------------------------------------------------------------ main */

const css = fs.readFileSync(CSS, 'utf8');

const claro = blocoTokens(css, [':root', '[data-tema="claro"]']);
const escuro = blocoTokens(css, ['[data-tema="escuro"]']);

// O tema escuro herda o que nao redefine.
const temas = {
  claro,
  escuro: { ...claro, ...escuro },
};

console.log('tokens lidos: claro=' + Object.keys(claro).length +
  ' escuro=' + Object.keys(escuro).length + '\n');

/**
 * Pares que PRECISAM passar. Cada um tem um piso diferente:
 *   texto normal 4,5 · texto grande 3 · borda/componente 3 · meta (12px) 4,5
 */
const PARES = [
  ['texto forte sobre o fundo',        '--texto-forte',   '--plano-fundo',    4.5],
  ['texto forte sobre o cartao',       '--texto-forte',   '--plano-superficie', 4.5],
  ['texto medio sobre o cartao',       '--texto-medio',   '--plano-superficie', 4.5],
  ['texto fraco sobre o cartao',       '--texto-fraco',   '--plano-superficie', 4.5],
  ['texto tenue sobre o cartao',       '--texto-tenue',   '--plano-superficie', 4.5],
  ['texto forte sobre o plano sutil',  '--texto-forte',   '--plano-sutil',      4.5],
  ['texto medio sobre o plano sutil',  '--texto-medio',   '--plano-sutil',      4.5],
  ['texto/cor sobre cor-fundo',        '--cor-texto',     '--cor-fundo',        4.5],
  ['texto suave sobre superficie',     '--cor-texto-suave', '--cor-superficie', 4.5],
  ['texto suave AA sobre superficie',  '--cor-texto-suave-aa', '--cor-superficie', 4.5],
  ['texto forte sobre p2-elevado',     '--texto-forte',   '--p2-elevado',       4.5],
  ['texto forte sobre p3-flutuante',   '--texto-forte',   '--p3-flutuante',     4.5],
  ['texto medio sobre p3-flutuante',   '--texto-medio',   '--p3-flutuante',     4.5],
  // borda de componente: 3:1 (WCAG 1.4.11)
  ['borda forte sobre cartao',         '--linha-forte',   '--plano-superficie', 3.0],
  ['borda media sobre cartao',         '--linha-media',   '--plano-superficie', 3.0],
  ['cor-borda-forte sobre superficie', '--cor-borda-forte', '--cor-superficie', 3.0],
  ['p2-borda sobre p2-elevado',        '--p2-borda',      '--p2-elevado',       3.0],
  ['p1-borda sobre p1-superficie',     '--p1-borda',      '--p1-superficie',    3.0],
  // semanticos usados como TEXTO (mensagem de erro, aviso, link)
  ['verde 700 como texto no cartao',   '--verde-700',     '--plano-superficie', 4.5],
  ['vermelho 700 como texto no cartao', '--vermelho-700', '--plano-superficie', 4.5],
  ['ambar 700 como texto no cartao',   '--ambar-700',     '--plano-superficie', 4.5],
  ['azul 700 como texto no cartao',    '--azul-700',      '--plano-superficie', 4.5],
  // texto sobre o fundo do proprio semantico (chip/badge)
  ['texto sobre verde 100 (chip)',     '--verde-700',     '--verde-100',        4.5],
  ['texto sobre vermelho 100 (chip)',  '--vermelho-700',  '--vermelho-100',     4.5],
  ['texto sobre ambar 100 (chip)',     '--ambar-700',     '--ambar-100',        4.5],
  ['texto sobre azul 100 (chip)',      '--azul-700',      '--azul-100',         4.5],
  // licenca (a tela que o cliente ve' bloqueado)
  ['aviso de licenca: texto no alerta', '--licenca-alerta-texto', '--licenca-alerta-fundo', 4.5],
  ['aviso de licenca: texto no ok',    '--licenca-ok-texto', '--licenca-ok-fundo', 4.5],
  ['aviso de licenca: texto secundario no ok', '--licenca-ok-texto-2', '--licenca-ok-fundo', 4.5],
  ['botao principal do aviso',         '#ffffff',         '--licenca-acento',   4.5],
];

for (const [nomeTema, tokens] of Object.entries(temas)) {
  console.log('=== tema ' + nomeTema + ' ===');

  for (const [rotulo, tokenFrente, tokenFundo, piso] of PARES) {
    // O fundo de referencia para compor rgba e' o plano do proprio tema.
    const base = cor(tokens['--plano-fundo'], tokens) || '#ffffff';

    let frente = tokenFrente.startsWith('#') ? tokenFrente : cor(tokens[tokenFrente], tokens);
    let fundo = tokenFundo.startsWith('#') ? tokenFundo : cor(tokens[tokenFundo], tokens);

    if (!frente || !fundo) {
      checa(nomeTema + ': ' + rotulo, false, 'token nao resolvido');
      continue;
    }

    if (frente.startsWith('rgb')) frente = compor(frente, fundo);
    if (fundo.startsWith('rgb')) fundo = compor(fundo, base);

    const c = contraste(frente, fundo);
    const cTexto = c.toFixed(2);
    checa(
      nomeTema + ': ' + rotulo + ' (' + cTexto + ':1, piso ' + piso + ')',
      c >= piso,
      frente + ' sobre ' + fundo + ' = ' + cTexto
    );
  }
  console.log('');
}

/* ----------------------------------------------- os dois temas existem */

console.log('=== estrutura ===');
checa('tema.css define os dois temas',
  /\[data-tema="claro"\]/.test(css) && /\[data-tema="escuro"\]/.test(css));
checa('tema escuro redefine plano-fundo', '--plano-fundo' in escuro);
checa('tema escuro redefine todos os tokens de profundidade',
  ['--p0-fundo', '--p1-superficie', '--p2-elevado', '--p3-flutuante']
    .every((t) => t in escuro));
checa('tema escuro redefine os tokens --cor-*',
  ['--cor-fundo', '--cor-superficie', '--cor-texto', '--cor-borda']
    .every((t) => t in escuro));
checa('tema escuro liga color-scheme: dark', /color-scheme:\s*dark/.test(escuro ? css : ''));
checa('impressao forca o tema claro', /@media print/.test(css) && /color-scheme:\s*light/.test(css));
// O @media print usa !important de proposito (tem que vencer qualquer
// tema). Fora dele nao pode haver nenhum: !important em cor de componente e'
// o que torna o tema impossivel de manter — a licao do
// .relatorios-pagina .relatorios-seta, que exigiu !important e depois nao
// saia mais.
// Sem comentarios: contar "!important" citado em COMENTARIO da' falha falsa
// (foi o que aconteceu — 2 ocorrencias eram texto explicativo).
const foraDoPrint = removerComentarios(css.slice(0, css.indexOf('@media print')));
checa('nenhum !important fora do @media print',
  !/![ ]*important/.test(foraDoPrint),
  (foraDoPrint.match(/![ ]*important/g) || []).length + ' ocorrencia(s)');

console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
