// ============================================================================
// Gera um espelho em PDF COM ajuste de horario ativo, para conferencia visual
//
// ---------------------------------------------------------------------------
// POR QUE ESTE SCRIPT EXISTE
//
// A suite testar-relatorio passa 76/0, mas ela roda num banco SEM ajuste de
// horario: todas as suites cancelam os ajustes que criam ao final. Consequencia:
// o caminho do bloco de ajustes do espelho-pdf.js v7 (alturaBlocoAjustes > 0)
// nunca executa em teste automatizado.
//
// Este script cria o cenario que falta:
//   1. escolhe um dia com ciclo completo de um colaborador do seed;
//   2. corrige o horario da SAIDA pelo endpoint da Etapa 16;
//   3. emite o relatorio consolidado do mes;
//   4. baixa o PDF e salva em app/scripts/espelho-com-ajuste.pdf
//
// O QUE CONFERIR NO PDF (a lista esta no fim da execucao)
//   - asterisco no horario corrigido, em negrito e cor ambar;
//   - bloco "Horarios ajustados pelo administrador" entre os totais e a
//     assinatura, com "de -> para", autor e motivo;
//   - nota na capa: "Este periodo contem N horario(s) ajustado(s) ...";
//   - o bloco de ajustes e o bloco de assinatura na MESMA pagina, ou os dois
//     juntos numa pagina nova — nunca um sozinho.
//
// ---------------------------------------------------------------------------
// ATENCAO — O BANCO FICA SUJO
//
// Este script NAO limpa o que cria. O ajuste e a emissao permanecem no banco
// depois da execucao, de proposito: o PDF precisa deles. Rode re-seed.js
// depois de olhar o arquivo, antes de rodar qualquer suite.
//
// ---------------------------------------------------------------------------
// PRE-REQUISITOS
//   - servidor no ar em http://127.0.0.1:3000
//   - re-seed aplicado (banco limpo)
//   - espelho.js v4 e espelho-pdf.js v7 no disco — sem eles o PDF sai sem o bloco
//   - rotas-triagem.js v11 e rotas-calculo.js v4
//
// EXECUCAO
//   cd C:\sistema\Controle_de_Ponto\app\scripts
//   node gerar-pdf-com-ajuste.js
// ============================================================================

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { obterBanco } = require('../backend/src/config/banco.js');

const BASE = process.env.PONTO_BASE || 'http://127.0.0.1:3000';
const TIMEOUT_MS = 30000;

const ADMIN = 6;          // Willians David
const MES = '2026-11';    // competencia do seed
const ARQUIVO_SAIDA = path.join(__dirname, 'espelho-com-ajuste.pdf');

// ---------------------------------------------------------------------- HTTP
async function requisitar(metodo, caminho, corpo) {
  const opcoes = { method: metodo, headers: { Accept: 'application/json' } };
  if (corpo !== undefined) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }

  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TIMEOUT_MS);
  opcoes.signal = controle.signal;

  try {
    const resposta = await fetch(BASE + caminho, opcoes);
    const texto = await resposta.text();
    let json = null;
    try { json = texto ? JSON.parse(texto) : null; } catch (e) { /* binario */ }
    return { status: resposta.status, corpo: json, texto, resposta };
  } finally {
    clearTimeout(timer);
  }
}

async function baixarBinario(caminho) {
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TIMEOUT_MS);
  try {
    const resposta = await fetch(BASE + caminho, { signal: controle.signal });
    if (!resposta.ok) {
      let detalhe = null;
      try { detalhe = await resposta.json(); } catch (_) { /* binario */ }
      throw new Error('Download falhou (HTTP ' + resposta.status + '): ' +
        JSON.stringify(detalhe));
    }
    const buffer = Buffer.from(await resposta.arrayBuffer());
    return buffer;
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------- helpers
function dataLocal(d) {
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

function hojeLocal() {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return dataLocal(d);
}

function horaParaMinutos(hhmm) {
  const p = String(hhmm).split(':');
  if (p.length < 2) return null;
  const h = Number(p[0]);
  const m = Number(p[1]);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  return h * 60 + m;
}

function minutosParaHora(min) {
  if (!Number.isFinite(min) || min < 0 || min > 1439) return null;
  return String(Math.floor(min / 60)).padStart(2, '0') + ':' +
    String(min % 60).padStart(2, '0');
}

function formatarDataBr(data) {
  const [a, m, d] = String(data).split('-');
  return `${d}/${m}/${a}`;
}

// ============================================================================
async function principal() {
  console.log('Gerar espelho em PDF com ajuste de horario ativo');
  console.log();

  const HOJE = hojeLocal();
  const banco = obterBanco();

  // ------------------------------------------------------------------------
  console.log('1) Verificando o servidor');
  // ------------------------------------------------------------------------
  const saude = await requisitar('GET', '/api/ponto/relogio');
  if (saude.status !== 200) {
    console.log('   O servidor nao respondeu em ' + BASE + '. Suba o servidor e rode de novo.');
    process.exitCode = 1;
    return;
  }
  console.log('   Servidor no ar.');
  console.log();

  // ------------------------------------------------------------------------
  console.log('2) Escolhendo o cenario');
  // ------------------------------------------------------------------------
  // Dia ENCERRADO, no mes do seed, com ciclo completo de 4 batidas.
  const candidato = banco.prepare(
    `SELECT colaborador_id AS colaboradorId,
            substr(timestamp_servidor, 1, 10) AS data,
            COUNT(*) AS batidas
       FROM marcacao
      WHERE cancelada_em IS NULL
        AND substr(timestamp_servidor, 1, 10) < ?
        AND substr(timestamp_servidor, 1, 7) = ?
      GROUP BY colaborador_id, substr(timestamp_servidor, 1, 10)
     HAVING COUNT(*) = 4
      ORDER BY substr(timestamp_servidor, 1, 10) ASC, colaborador_id ASC
      LIMIT 1`
  ).get(HOJE, MES);

  if (!candidato) {
    console.log('   Nenhum dia com ciclo completo no mes ' + MES + '.');
    console.log('   Rode node re-seed.js antes.');
    process.exitCode = 1;
    return;
  }

  const colaboradorId = candidato.colaboradorId;
  const data = candidato.data;

  const colaborador = banco
    .prepare('SELECT id, nome, matricula FROM colaborador WHERE id = ?')
    .get(colaboradorId);

  console.log('   Colaborador : ' + colaborador.nome + ' (id ' + colaboradorId + ')');
  console.log('   Data        : ' + formatarDataBr(data) + ' (ciclo completo)');
  console.log();

  // ------------------------------------------------------------------------
  console.log('3) Corrigindo o horario da SAIDA');
  // ------------------------------------------------------------------------
  const saida = banco.prepare(
    `SELECT id, tipo, timestamp_servidor, timestamp_ajustado
       FROM marcacao
      WHERE colaborador_id = ?
        AND substr(timestamp_servidor, 1, 10) = ?
        AND tipo = 'saida'
        AND cancelada_em IS NULL`
  ).get(colaboradorId, data);

  if (!saida) {
    console.log('   Saida nao encontrada. Rode re-seed.js e tente de novo.');
    process.exitCode = 1;
    return;
  }

  const horarioServidor = String(saida.timestamp_ajustado || saida.timestamp_servidor).slice(11, 16);
  const minutosOriginais = horaParaMinutos(horarioServidor);
  const horarioNovo = minutosParaHora(minutosOriginais - 30);

  console.log('   Marcacao    : ' + saida.id + ' (saida)');
  console.log('   Registrado  : ' + horarioServidor);
  console.log('   Corrigido   : ' + horarioNovo + '  (30 minutos antes)');
  console.log();

  const correcao = await requisitar('POST', '/api/triagem/ajuste-horario', {
    marcacaoId: saida.id,
    horario: horarioNovo,
    motivo: 'Colaborador esqueceu de bater a saida e registrou 30 minutos depois',
    autorId: ADMIN,
  });

  if (correcao.status !== 200) {
    console.log('   FALHA na correcao (HTTP ' + correcao.status + ')');
    console.log('   ' + JSON.stringify(correcao.corpo));
    process.exitCode = 1;
    return;
  }

  console.log('   Correcao aceita.');
  console.log('   horario_servidor : ' + correcao.corpo.marcacao.horario_servidor);
  console.log('   horario_vigente  : ' + correcao.corpo.marcacao.horario_vigente);
  console.log('   elo da cadeia    : ' + correcao.corpo.cadeia.eloId);
  console.log();

  // ------------------------------------------------------------------------
  console.log('4) Emitindo o relatorio de ' + MES);
  // ------------------------------------------------------------------------
  const emissao = await requisitar('POST', '/api/relatorio/gerar', {
    mes: MES,
    escopo: 'consolidado',
    emitidoPor: ADMIN,
  });

  if (emissao.status !== 201) {
    console.log('   FALHA na emissao (HTTP ' + emissao.status + ')');
    console.log('   ' + JSON.stringify(emissao.corpo));
    console.log();
    console.log('   Se o codigo for JA_EMITIDO_OFICIAL, ja existe emissao oficial do mes.');
    console.log('   Rode node re-seed.js e execute este script de novo.');
    process.exitCode = 1;
    return;
  }

  const dados = emissao.corpo.emissao;
  console.log('   Emissao id       : ' + dados.id);
  console.log('   Estado           : ' + dados.estado);
  console.log('   Paginas          : ' + dados.paginas);
  console.log('   Colaboradores    : ' + dados.colaboradores_incluidos);
  console.log();

  // ------------------------------------------------------------------------
  console.log('5) Baixando o PDF');
  // ------------------------------------------------------------------------
  const buffer = await baixarBinario('/api/relatorio/' + dados.id + '/pdf');
  fs.writeFileSync(ARQUIVO_SAIDA, buffer);

  console.log('   Arquivo  : ' + ARQUIVO_SAIDA);
  console.log('   Tamanho  : ' + (buffer.length / 1024).toFixed(1) + ' KB');
  console.log();

  // ------------------------------------------------------------------------
  console.log('=== O QUE CONFERIR NO PDF ===');
  console.log();
  console.log('1. Na folha de ' + colaborador.nome + ':');
  console.log('   o horario da SAIDA em ' + formatarDataBr(data) + ' aparece como');
  console.log('   "' + horarioNovo + '*" — com asterisco, em NEGRITO e cor AMBAR.');
  console.log();
  console.log('2. Logo abaixo da linha TOTAIS DO MES, antes do bloco de assinatura:');
  console.log('   o bloco "Horarios ajustados pelo administrador", com uma linha:');
  console.log('     ' + formatarDataBr(data).slice(0, 5) + ' | Saida | ' +
    horarioServidor + ' -> ' + horarioNovo + ' | Willians David | Colaborador esqueceu...');
  console.log();
  console.log('3. Na CAPA, em ambar, abaixo das notas:');
  console.log('   "Este periodo contem 1 horario ajustado(s) pelo administrador em 1 dia(s)."');
  console.log();
  console.log('4. O bloco de ajustes e o bloco de assinatura estao na MESMA pagina,');
  console.log('   ou os dois juntos numa pagina nova. Nunca um sozinho.');
  console.log();
  console.log('5. Nada colidindo com a faixa ambar do rodape nem com o bloco de assinatura.');
  console.log();
  console.log('=== DEPOIS DE OLHAR ===');
  console.log();
  console.log('Rode node re-seed.js antes de executar qualquer suite.');
  console.log('Este script deixa o ajuste e a emissao no banco, de proposito.');
  console.log();
}

principal().catch((e) => {
  console.error('\nFalha na execucao:', e && e.message ? e.message : e);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});