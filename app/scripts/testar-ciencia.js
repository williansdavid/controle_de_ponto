// ============================================================================
// Teste da ciencia do espelho (via assinada) — Etapa 14
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000 e o re-seed v9 aplicado.
//
// ---------------------------------------------------------------------------
// v2 (17/11/2026) — PREPARACAO DE CENARIO (divida 45)
//
// SINTOMA OBSERVADO:
//
//   emissoes existentes no mes: 5
//   vias de ciencia existentes : 15
//   ...
//   FALHA Emissao oficial aceita no mes fechado :: veio 409 JA_EMITIDO_OFICIAL
//   FALHA Emissao oficial cria as suas 6 vias :: veio undefined
//   Falha no teste: Provided value cannot be bound to SQLite parameter 1.
//
// DUAS CAUSAS, e a segunda e minha:
//
// 1. EMISSAO OFICIAL RESIDUAL. Uma emissao oficial de versao 2, de execucao
//    anterior, fazia a rota recusar a nova emissao oficial — corretamente.
//    A suite presumia ausencia de oficial e nao preparava o cenario.
//
// 2. BIND DE undefined. Quando a emissao falhava, eOficial.id era undefined e
//    o codigo fazia banco.prepare(...).get(eOficial.id). O node:sqlite recusa
//    undefined com "Provided value cannot be bound to SQLite parameter 1" e a
//    suite ABORTAVA no meio, sem limpar, deixando residuo para a proxima
//    execucao. Uma falha virava duas.
//
// CORRECAO:
//   (a) limpeza de cenario no inicio, como na testar-relatorio v5;
//   (b) idValido() antes de qualquer id vindo de resposta HTTP ser usado em
//       query — falha de secao nao pode abortar a limpeza;
//   (c) as secoes que dependem de emissao oficial pulam com motivo explicito
//       quando ela nao foi criada, em vez de estourar.
//
// ---------------------------------------------------------------------------
// O QUE ESTA SUITE PROVA
//
// 1. A EMISSAO CRIA AS VIAS — uma linha 'pendente' por colaborador, na MESMA
//    transacao do INSERT em relatorio_emissao.
// 2. O REGISTRO DA VIA E POR COLABORADOR — cada folha e assinada sozinha.
// 3. NADA VOLTA A 'pendente' — 409 CIENCIA_JA_REGISTRADA.
// 4. SO ADMINISTRADOR REGISTRA — 403 SEM_PERMISSAO_ADMIN.
// 5. IDEMPOTENCIA — mesmo POST duas vezes: ja_registrado, registrado_em intacto.
// 6. VINCULO COM EMISSAO E FECHAMENTO — mes aberto grava fechamento NULL;
//    mes fechado grava o id do fechamento.
// 7. ISOLAMENTO ENTRE EMISSOES — reemitir cria NOVA emissao com as SUAS vias;
//    as da anterior permanecem.
// 8. O FECHAMENTO NAO DEPENDE DA CIENCIA — o mes fecha com vias pendentes.
//
// ---------------------------------------------------------------------------
// LIMPEZA
//
// ORDEM OBRIGATORIA no DELETE: ciencia_espelho ANTES de relatorio_emissao.
// A FK e RESTRICT; apagar a emissao primeiro estoura constraint.
//
// ---------------------------------------------------------------------------
// EXCECAO JUSTIFICADA — ACESSO DIRETO AO BANCO
//
//   1. preparar o cenario (apagar emissoes e vias do mes de teste);
//   2. conferir fechamento_periodo_id GRAVADO na linha;
//   3. ler as emissoes criadas para saber o que apagar;
//   4. apagar os PDFs em disco;
//   5. conferir registrado_em antes e depois do POST repetido.
//
// Nenhum uso para inferir comportamento da aplicacao.
//
// Uso: node testar-ciencia.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const { calendario } = require('../backend/src/compartilhado/calendario-cenarios.js');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

// Quantas vias o escopo 'consolidado' tem de criar (04/12/2026).
//
// Era 6 literal em nove assercoes. Passou a 5 quando o relatorio parou de
// incluir o administrador: administrador nao bate ponto e nao tem espelho,
// entao nao gera via de ciencia. Deixar o 6 fixo faria a suite exigir de
// volta o defeito que o dono mandou corrigir.
const VIAS_CONSOLIDADO = 5;
const ADMIN = 6;
const NAO_ADMIN = 1;
// v2 (01/12/2026) — 15s nao bastava: gerar o espelho de 8 paginas leva
// ~19s medidos. O teste abortava e reportava status 0 como se a rota nao
// respondesse. 90s da folga com um servidor ocupado.
const TIMEOUT_MS = 90000;

let passou = 0;
let falhou = 0;
let puladas = 0;

function verificar(descricao, condicao, detalhe = '') {
  if (condicao) {
    console.log('  OK   ' + descricao);
    passou++;
  } else {
    console.log('  FALHA ' + descricao + (detalhe ? ' :: ' + detalhe : ''));
    falhou++;
  }
}

function pular(descricao, motivo) {
  console.log('  --   ' + descricao + ' (pulada: ' + motivo + ')');
  puladas++;
}

/**
 * true quando o id e um inteiro positivo.
 * Guarda todo uso de id vindo de resposta HTTP. Sem isso, uma secao que falha
 * derruba as seguintes com erro de bind em vez de falhar de forma limpa.
 */
function idValido(id) {
  return Number.isInteger(id) && id > 0;
}

async function pedir(metodo, caminho, corpo) {
  const controlador = new AbortController();
  const timer = setTimeout(() => controlador.abort(), TIMEOUT_MS);

  const temCorpo = corpo !== undefined;

  try {
    const r = await fetch(BASE + caminho, {
      method: metodo,
      headers: temCorpo ? { 'Content-Type': 'application/json' } : undefined,
      body: temCorpo ? JSON.stringify(corpo) : undefined,
      signal: controlador.signal,
    });

    const tipo = r.headers.get('content-type') || '';

    if (tipo.includes('application/json')) {
      return { status: r.status, corpo: await r.json().catch(() => null), buffer: null, tipo };
    }

    return {
      status: r.status,
      corpo: null,
      buffer: Buffer.from(await r.arrayBuffer()),
      tipo,
    };
  } catch (e) {
    if (e.name === 'AbortError') {
      return { status: 0, corpo: null, buffer: null, tipo: '', erro: 'TIMEOUT apos ' + TIMEOUT_MS + 'ms' };
    }
    return { status: 0, corpo: null, buffer: null, tipo: '', erro: e.message };
  } finally {
    clearTimeout(timer);
  }
}

function lerBacklog(resposta) {
  const c = resposta.corpo;

  if (!c || typeof c !== 'object') {
    return { total: null, origem: null, estrutura: 'resposta vazia ou nao-JSON' };
  }

  if (c.backlog && typeof c.backlog.total === 'number') {
    return { total: c.backlog.total, origem: 'backlog.total', estrutura: null };
  }

  if (typeof c.contador_principal === 'number') {
    return { total: c.contador_principal, origem: 'contador_principal', estrutura: null };
  }

  return {
    total: null,
    origem: null,
    estrutura: 'chaves disponiveis: ' + Object.keys(c).join(', '),
  };
}

function formatarData(d) {
  return (
    `${d.getFullYear()}-` +
    `${String(d.getMonth() + 1).padStart(2, '0')}-` +
    `${String(d.getDate()).padStart(2, '0')}`
  );
}

function abrirBanco() {
  const caminhoBanco = path.resolve(__dirname, '..', 'backend', 'src', 'config', 'banco.js');
  const { obterBanco, fecharBanco, PASTA_DADOS } = require(caminhoBanco);
  return { banco: obterBanco(), fecharBanco, PASTA_DADOS };
}

function contarCiencia(banco, mes) {
  const linha = banco
    .prepare(
      `SELECT COUNT(*) AS n FROM ciencia_espelho ce
         JOIN relatorio_emissao re ON re.id = ce.relatorio_emissao_id
        WHERE re.mes_referencia = ?`
    )
    .get(mes);
  return linha ? linha.n : 0;
}

/**
 * PREPARACAO DE CENARIO (v2).
 *
 * Apaga emissoes, vias e PDFs do mes. Uma unica emissao OFICIAL residual
 * faz a rota recusar a nova emissao oficial e a suite falha em cascata.
 *
 * ORDEM OBRIGATORIA: ciencia_espelho antes de relatorio_emissao (FK RESTRICT).
 */
function prepararCenario(banco, pastaRelatorios, mes) {
  const emissoes = banco
    .prepare('SELECT id, caminho_arquivo FROM relatorio_emissao WHERE mes_referencia = ?')
    .all(mes);

  let cienciaRemovida = 0;
  for (const e of emissoes) {
    const r = banco
      .prepare('DELETE FROM ciencia_espelho WHERE relatorio_emissao_id = ?')
      .run(e.id);
    cienciaRemovida += r && r.changes ? r.changes : 0;
  }

  let emissoesRemovidas = 0;
  for (const e of emissoes) {
    const r = banco.prepare('DELETE FROM relatorio_emissao WHERE id = ?').run(e.id);
    emissoesRemovidas += r && r.changes ? r.changes : 0;
  }

  let arquivosRemovidos = 0;
  for (const e of emissoes) {
    if (!e.caminho_arquivo) continue;
    const abs = path.join(pastaRelatorios, e.caminho_arquivo);
    try {
      if (fs.existsSync(abs)) {
        fs.unlinkSync(abs);
        arquivosRemovidos++;
      }
    } catch (erro) {
      console.error('  aviso: falha ao remover ' + e.caminho_arquivo + ': ' + erro.message);
    }
  }

  return { emissoesRemovidas, cienciaRemovida, arquivosRemovidos };
}

async function main() {
  console.log('\nTeste da ciencia do espelho (via assinada)\n');

  const CEN = calendario();
  const hoje = CEN.hoje;
  // Mes dos cenarios (o mesmo que o seed usa), nao o mes de hoje.
  const mes = CEN.mes;

  console.log('Contexto da execucao');
  console.log('  hoje        : ' + hoje);
  console.log('  mes         : ' + mes);
  console.log('  admin       : ' + ADMIN + ' (Administrador)');
  console.log('  nao-admin   : ' + NAO_ADMIN + ' (Ana Paula Ribeiro)');

  const { banco, fecharBanco, PASTA_DADOS } = abrirBanco();
  const PASTA_RELATORIOS = path.join(PASTA_DADOS, 'relatorios');

  const emissoesCriadas = [];
  const arquivosCriados = [];
  const decisoesCriadas = [];

  try {
    // ======================================================================
    // 1. Limpeza de cenario (v2)
    // ======================================================================
    console.log('\nLimpeza de cenario');

    const emissoesResiduais = banco
      .prepare('SELECT COUNT(*) AS n FROM relatorio_emissao WHERE mes_referencia = ?')
      .get(mes);
    const residuaisAntes = emissoesResiduais ? emissoesResiduais.n : 0;

    if (residuaisAntes > 0) {
      console.log('  Emissoes residuais encontradas: ' + residuaisAntes);
      const limpeza = prepararCenario(banco, PASTA_RELATORIOS, mes);
      console.log('  removidas: ' + limpeza.emissoesRemovidas + ' emissao(oes), ' +
        limpeza.cienciaRemovida + ' via(s) de ciencia, ' +
        limpeza.arquivosRemovidos + ' PDF(s) em disco');
    } else {
      console.log('  Estado limpo: nenhuma emissao residual no mes.');
    }

    verificar('Cenario limpo: nenhuma emissao residual no mes',
      banco
        .prepare('SELECT COUNT(*) AS n FROM relatorio_emissao WHERE mes_referencia = ?')
        .get(mes).n === 0);

    // ======================================================================
    // 2. Estado de partida
    // ======================================================================
    console.log('\nEstado de partida');

    const resumoInicial = await pedir('GET', '/api/triagem/resumo?mes=' + mes);
    verificar('Resumo do mes consultavel', resumoInicial.status === 200,
      'status ' + resumoInicial.status);

    const bIni = lerBacklog(resumoInicial);
    const backlogInicial = bIni.total;

    if (backlogInicial === null) {
      console.log('  ESTRUTURA RECEBIDA: ' + bIni.estrutura);
    } else {
      console.log('  backlog inicial: ' + backlogInicial + ' (lido de ' + bIni.origem + ')');
    }

    verificar('Backlog inicial legivel', backlogInicial !== null,
      bIni.estrutura || 'nao foi possivel ler o backlog');

    const fechamentoInicial = await pedir('GET', '/api/fechamento/' + mes);
    const mesJaFechado = Boolean(
      fechamentoInicial.corpo &&
      fechamentoInicial.corpo.fechamento &&
      !fechamentoInicial.corpo.fechamento.reaberto_em
    );

    if (mesJaFechado) {
      console.log('  ATENCAO: o mes ' + mes + ' esta FECHADO. Reabrindo para o teste.');
      await pedir('DELETE', '/api/fechamento/' + mes, {
        motivo: 'Teste da ciencia: reabertura para cenario controlado',
        autorId: ADMIN,
      });
    } else {
      console.log('  Estado limpo: mes nao esta fechado.');
      verificar('Mes de partida nao esta fechado', true);
    }

    const totalEmissoesAntes = banco
      .prepare('SELECT COUNT(*) AS n FROM relatorio_emissao WHERE mes_referencia = ?')
      .get(mes).n;
    console.log('  emissoes existentes no mes: ' + totalEmissoesAntes);

    const totalCienciaAntes = contarCiencia(banco, mes);
    console.log('  vias de ciencia existentes : ' + totalCienciaAntes);

    // ======================================================================
    // 3. Emissao em mes ABERTO cria as vias
    // ======================================================================
    console.log('\nEmissao em mes aberto cria as vias');

    const gerar1 = await pedir('POST', '/api/relatorio/gerar', {
      mes,
      escopo: 'consolidado',
      emitidoPor: ADMIN,
    });

    verificar('A rota responde (nao trava)', gerar1.status !== 0,
      gerar1.erro || 'status ' + gerar1.status);

    verificar('Emissao aceita (201)', gerar1.status === 201,
      'veio ' + gerar1.status + ' ' + JSON.stringify(gerar1.corpo || {}).slice(0, 160));

    const e1 = gerar1.corpo && gerar1.corpo.emissao ? gerar1.corpo.emissao : {};
    const e1Id = e1.id;

    if (gerar1.status === 201 && idValido(e1Id)) {
      emissoesCriadas.push(e1Id);
      const arq = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(e1Id);
      if (arq) arquivosCriados.push(arq.caminho_arquivo);
    }

    verificar('Estado e parcial com o mes aberto', e1.estado === 'parcial',
      'veio ' + e1.estado);

    verificar('Uma via de ciencia por colaborador foi criada',
      e1.ciencia_criada === e1.colaboradores_incluidos,
      'ciencia_criada ' + e1.ciencia_criada + ' vs colaboradores ' + e1.colaboradores_incluidos);

    verificar('Foram criadas ' + VIAS_CONSOLIDADO + ' vias', e1.ciencia_criada === VIAS_CONSOLIDADO, 'veio ' + e1.ciencia_criada);

    // ======================================================================
    // 4. GET /ciencia
    // ======================================================================
    console.log('\nGET /ciencia');

    let ciencia1 = { status: 0, corpo: null };
    if (idValido(e1Id)) {
      ciencia1 = await pedir('GET', '/api/relatorio/' + e1Id + '/ciencia');
    } else {
      pular('GET ciencia responde 200', 'emissao inicial nao criada');
    }

    verificar('GET ciencia responde 200', ciencia1.status === 200,
      'veio ' + ciencia1.status);

    const c1 = ciencia1.corpo || {};
    const vias1 = c1.ciencia && Array.isArray(c1.ciencia.vias) ? c1.ciencia.vias : [];
    const res1 = c1.ciencia && c1.ciencia.resumo ? c1.ciencia.resumo : {};

    verificar('Traz as ' + VIAS_CONSOLIDADO + ' vias', vias1.length === VIAS_CONSOLIDADO, 'veio ' + vias1.length);
    verificar('Resumo conta ' + VIAS_CONSOLIDADO + ' pendentes', res1.pendentes === VIAS_CONSOLIDADO, 'veio ' + res1.pendentes);
    verificar('Resumo marca completa false', res1.completa === false,
      'veio ' + res1.completa);
    verificar('Todas as vias estao pendentes',
      vias1.every((v) => v.situacao === 'pendente'),
      vias1.map((v) => v.situacao).join(','));
    verificar('Cada via traz o nome do colaborador',
      vias1.every((v) => typeof v.colaborador_nome === 'string' && v.colaborador_nome.length > 0));

    verificar('Traz estado_atual_do_periodo (divida 46)',
      c1.periodo && c1.periodo.estado_atual_do_periodo === 'parcial',
      c1.periodo ? c1.periodo.estado_atual_do_periodo : 'sem periodo');

    verificar('Traz versao_fechamento null com o mes aberto',
      c1.periodo && c1.periodo.versao_fechamento === null,
      c1.periodo ? c1.periodo.versao_fechamento : 'sem periodo');

    verificar('Traz hash_pdf da emissao',
      Boolean(c1.emissao && typeof c1.emissao.hash_pdf === 'string' && c1.emissao.hash_pdf.length === 64),
      c1.emissao ? String(c1.emissao.hash_pdf).slice(0, 16) : 'sem emissao');

    // ======================================================================
    // 5. Validacoes de registro
    // ======================================================================
    console.log('\nValidacoes de registro');

    if (!idValido(e1Id)) {
      pular('Validacoes de registro', 'emissao inicial nao criada');
    } else {
      const situacaoRuim = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 3, situacao: 'assinada', registradoPor: ADMIN,
      });
      verificar('Situacao invalida retorna 400', situacaoRuim.status === 400,
        'veio ' + situacaoRuim.status);
      verificar('Codigo SITUACAO_INVALIDA',
        Boolean(situacaoRuim.corpo && situacaoRuim.corpo.erro === 'SITUACAO_INVALIDA'),
        situacaoRuim.corpo ? situacaoRuim.corpo.erro : 'sem corpo');

      const semAutor = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 3, situacao: 'recebida',
      });
      verificar('Recebida sem registradoPor retorna 400', semAutor.status === 400,
        'veio ' + semAutor.status);
      verificar('Codigo AUTOR_OBRIGATORIO',
        Boolean(semAutor.corpo && semAutor.corpo.erro === 'AUTOR_OBRIGATORIO'),
        semAutor.corpo ? semAutor.corpo.erro : 'sem corpo');

      const semColaborador = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        situacao: 'recebida', registradoPor: ADMIN,
      });
      verificar('Sem colaboradorId retorna 400', semColaborador.status === 400,
        'veio ' + semColaborador.status);

      const autorNaoAdmin = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 3, situacao: 'recebida', registradoPor: NAO_ADMIN,
      });
      verificar('Colaborador comum nao registra (403)', autorNaoAdmin.status === 403,
        'veio ' + autorNaoAdmin.status);
      verificar('Codigo SEM_PERMISSAO_ADMIN',
        Boolean(autorNaoAdmin.corpo && autorNaoAdmin.corpo.erro === 'SEM_PERMISSAO_ADMIN'),
        autorNaoAdmin.corpo ? autorNaoAdmin.corpo.erro : 'sem corpo');
    }

    const emissaoRuim = await pedir('POST', '/api/relatorio/999999/ciencia', {
      colaboradorId: 3, situacao: 'recebida', registradoPor: ADMIN,
    });
    verificar('Emissao inexistente retorna 404', emissaoRuim.status === 404,
      'veio ' + emissaoRuim.status);

    // ======================================================================
    // 6. Colaborador fora da emissao
    // ======================================================================
    console.log('\nColaborador fora da emissao');

    const gerarIndividual = await pedir('POST', '/api/relatorio/gerar', {
      mes, escopo: 'individual', colaboradorId: 1, emitidoPor: ADMIN,
    });

    verificar('Emissao individual aceita (201)', gerarIndividual.status === 201,
      'veio ' + gerarIndividual.status);

    const eIndividual = gerarIndividual.corpo && gerarIndividual.corpo.emissao
      ? gerarIndividual.corpo.emissao
      : {};
    const eIndividualId = eIndividual.id;

    if (gerarIndividual.status === 201 && idValido(eIndividualId)) {
      emissoesCriadas.push(eIndividualId);
      const arq = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(eIndividualId);
      if (arq) arquivosCriados.push(arq.caminho_arquivo);
    }

    verificar('Emissao individual cria 1 via', eIndividual.ciencia_criada === 1,
      'veio ' + eIndividual.ciencia_criada);

    if (idValido(eIndividualId)) {
      const foraDaEmissao = await pedir(
        'POST', '/api/relatorio/' + eIndividualId + '/ciencia',
        { colaboradorId: 2, situacao: 'recebida', registradoPor: ADMIN }
      );

      verificar('Colaborador fora da emissao retorna 404',
        foraDaEmissao.status === 404, 'veio ' + foraDaEmissao.status);

      verificar('Codigo COLABORADOR_FORA_DA_EMISSAO',
        Boolean(foraDaEmissao.corpo && foraDaEmissao.corpo.erro === 'COLABORADOR_FORA_DA_EMISSAO'),
        foraDaEmissao.corpo ? foraDaEmissao.corpo.erro : 'sem corpo');
    } else {
      pular('Colaborador fora da emissao retorna 404', 'emissao individual nao criada');
      pular('Codigo COLABORADOR_FORA_DA_EMISSAO', 'emissao individual nao criada');
    }

    // ======================================================================
    // 7. Registro pendente -> recebida
    // ======================================================================
    console.log('\nRegistro pendente -> recebida');

    if (!idValido(e1Id)) {
      pular('Registro pendente -> recebida', 'emissao inicial nao criada');
    } else {
      const registrar = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 3,
        situacao: 'recebida',
        observacao: 'Via entregue ao RH em ' + hoje,
        registradoPor: ADMIN,
      });

      verificar('Registro aceito (200)', registrar.status === 200,
        'veio ' + registrar.status + ' ' + JSON.stringify(registrar.corpo || {}).slice(0, 160));

      const reg1 = registrar.corpo && registrar.corpo.ciencia ? registrar.corpo.ciencia : {};

      verificar('alterado true', reg1.alterado === true, 'veio ' + reg1.alterado);
      verificar('Situacao virou recebida', reg1.situacao === 'recebida', 'veio ' + reg1.situacao);
      verificar('situacao_anterior pendente', reg1.situacao_anterior === 'pendente',
        'veio ' + reg1.situacao_anterior);
      verificar('Autor resolvido pelo nome',
        reg1.registrado_por_nome === 'Administrador', 'veio ' + reg1.registrado_por_nome);
      verificar('Observacao gravada',
        typeof reg1.observacao === 'string' && reg1.observacao.includes('Via entregue'),
        reg1.observacao);

      const resReg = registrar.corpo && registrar.corpo.resumo_emissao
        ? registrar.corpo.resumo_emissao
        : {};

      verificar('Resumo passa a 1 recebida', resReg.recebidas === 1, 'veio ' + resReg.recebidas);
      verificar('Resumo passa a ' + (VIAS_CONSOLIDADO - 1) + ' pendentes', resReg.pendentes === VIAS_CONSOLIDADO - 1, 'veio ' + resReg.pendentes);
      verificar('Resumo continua incompleto', resReg.completa === false,
        'veio ' + resReg.completa);
    }

    // ======================================================================
    // 8. Idempotencia
    // ======================================================================
    console.log('\nIdempotencia');

    if (!idValido(e1Id)) {
      pular('Idempotencia', 'emissao inicial nao criada');
    } else {
      const antesDoRepetido = banco
        .prepare(
          `SELECT registrado_em FROM ciencia_espelho
            WHERE relatorio_emissao_id = ? AND colaborador_id = 3`
        )
        .get(e1Id);

      const repetido = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 3,
        situacao: 'recebida',
        observacao: 'Outra observacao qualquer',
        registradoPor: ADMIN,
      });

      verificar('Segundo POST responde 200', repetido.status === 200,
        'veio ' + repetido.status);

      verificar('Segundo POST marca ja_registrado',
        Boolean(repetido.corpo && repetido.corpo.ja_registrado === true),
        repetido.corpo ? String(repetido.corpo.ja_registrado) : 'sem corpo');

      verificar('Segundo POST marca alterado false',
        Boolean(repetido.corpo && repetido.corpo.ciencia && repetido.corpo.ciencia.alterado === false),
        repetido.corpo && repetido.corpo.ciencia
          ? String(repetido.corpo.ciencia.alterado) : 'sem ciencia');

      const depoisDoRepetido = banco
        .prepare(
          `SELECT registrado_em FROM ciencia_espelho
            WHERE relatorio_emissao_id = ? AND colaborador_id = 3`
        )
        .get(e1Id);

      verificar('registrado_em NAO muda no segundo POST',
        Boolean(antesDoRepetido && depoisDoRepetido &&
          antesDoRepetido.registrado_em === depoisDoRepetido.registrado_em),
        (antesDoRepetido ? antesDoRepetido.registrado_em : '?') + ' -> ' +
        (depoisDoRepetido ? depoisDoRepetido.registrado_em : '?'));
    }

    // ======================================================================
    // 9. Recusa de voltar a pendente
    // ======================================================================
    console.log('\nRecusa de voltar a pendente');

    if (!idValido(e1Id)) {
      pular('Recusa de voltar a pendente', 'emissao inicial nao criada');
    } else {
      const voltar = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 3, situacao: 'pendente', registradoPor: ADMIN,
      });

      verificar('Voltar a pendente retorna 409', voltar.status === 409,
        'veio ' + voltar.status);

      verificar('Codigo CIENCIA_JA_REGISTRADA',
        Boolean(voltar.corpo && voltar.corpo.erro === 'CIENCIA_JA_REGISTRADA'),
        voltar.corpo ? voltar.corpo.erro : 'sem corpo');

      verificar('Recusa informa a situacao atual',
        Boolean(voltar.corpo && voltar.corpo.situacao_atual === 'recebida'),
        voltar.corpo ? voltar.corpo.situacao_atual : 'sem corpo');
    }

    // ======================================================================
    // 10. Transicoes entre situacoes registradas
    // ======================================================================
    console.log('\nTransicoes entre situacoes registradas');

    if (!idValido(e1Id)) {
      pular('Transicoes entre situacoes registradas', 'emissao inicial nao criada');
    } else {
      const dispensar = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 3,
        situacao: 'dispensada',
        observacao: 'Colaborador afastado nesta competencia',
        registradoPor: ADMIN,
      });

      verificar('recebida -> dispensada aceito', dispensar.status === 200,
        'veio ' + dispensar.status);

      verificar('Situacao virou dispensada',
        Boolean(dispensar.corpo && dispensar.corpo.ciencia &&
          dispensar.corpo.ciencia.situacao === 'dispensada'),
        dispensar.corpo && dispensar.corpo.ciencia ? dispensar.corpo.ciencia.situacao : '?');

      verificar('situacao_anterior recebida',
        Boolean(dispensar.corpo && dispensar.corpo.ciencia &&
          dispensar.corpo.ciencia.situacao_anterior === 'recebida'),
        dispensar.corpo && dispensar.corpo.ciencia
          ? dispensar.corpo.ciencia.situacao_anterior : '?');

      const revogar = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 3,
        situacao: 'recebida',
        observacao: 'Via localizada no arquivo do RH',
        registradoPor: ADMIN,
      });

      verificar('dispensada -> recebida aceito', revogar.status === 200,
        'veio ' + revogar.status);

      verificar('Voltou a recebida',
        Boolean(revogar.corpo && revogar.corpo.ciencia &&
          revogar.corpo.ciencia.situacao === 'recebida'),
        revogar.corpo && revogar.corpo.ciencia ? revogar.corpo.ciencia.situacao : '?');
    }

    // ======================================================================
    // 11. Observacao longa
    // ======================================================================
    console.log('\nObservacao longa');

    if (!idValido(e1Id)) {
      pular('Observacao longa', 'emissao inicial nao criada');
    } else {
      const observacaoLonga = 'x'.repeat(600);

      const truncada = await pedir('POST', '/api/relatorio/' + e1Id + '/ciencia', {
        colaboradorId: 4,
        situacao: 'recebida',
        observacao: observacaoLonga,
        registradoPor: ADMIN,
      });

      verificar('Registro com observacao longa aceito', truncada.status === 200,
        'veio ' + truncada.status);

      verificar('Observacao cortada em 500 caracteres',
        Boolean(truncada.corpo && truncada.corpo.ciencia &&
          truncada.corpo.ciencia.observacao &&
          truncada.corpo.ciencia.observacao.length === 500),
        truncada.corpo && truncada.corpo.ciencia && truncada.corpo.ciencia.observacao
          ? String(truncada.corpo.ciencia.observacao.length) : 'sem observacao');
    }

    // ======================================================================
    // 12. Mes FECHADO — vinculo com o fechamento
    // ======================================================================
    console.log('\nMes fechado e vinculo com o fechamento');

    const listaPendencias = await pedir('GET', '/api/triagem/pendencias?mes=' + mes);
    const pendencias = listaPendencias.corpo && Array.isArray(listaPendencias.corpo.pendencias)
      ? listaPendencias.corpo.pendencias
      : [];

    console.log('  pendencias a decidir: ' + pendencias.length);

    for (const p of pendencias) {
      const decidir = await pedir('POST', '/api/triagem/decidir', {
        colaboradorId: p.colaboradorId,
        data: p.data,
        status: p.tipo === 'colaborador_sem_marcacao' ? 'falta_justificada' : 'ajustado',
        motivo: 'Teste da ciencia: zerar backlog para fechar o mes',
        autorId: ADMIN,
      });
      if (decidir.status === 200 || decidir.status === 201) {
        decisoesCriadas.push({ colaboradorId: p.colaboradorId, data: p.data });
      }
    }

    const resumoPosDecisao = await pedir('GET', '/api/triagem/resumo?mes=' + mes);
    const bPos = lerBacklog(resumoPosDecisao);
    const backlogPosDecisao = bPos.total;

    console.log('  backlog apos decidir: ' + backlogPosDecisao +
      (bPos.origem ? ' (lido de ' + bPos.origem + ')' : ''));

    verificar('Backlog zerado antes de fechar', backlogPosDecisao === 0,
      bPos.estrutura || ('backlog ' + backlogPosDecisao));

    const fechamento = await pedir('POST', '/api/fechamento', {
      mes,
      autorId: ADMIN,
      observacao: 'Teste da ciencia',
    });

    verificar('Fechamento aceito (201)', fechamento.status === 201,
      'veio ' + fechamento.status + ' ' + JSON.stringify(fechamento.corpo || {}).slice(0, 160));

    const versaoFechamento = fechamento.corpo && fechamento.corpo.fechamento
      ? fechamento.corpo.fechamento.versao
      : null;

    console.log('  versao do fechamento: ' + versaoFechamento);

    if (!idValido(e1Id)) {
      pular('Fechamento nao depende da ciencia', 'emissao inicial nao criada');
      pular('estado_atual_do_periodo vira oficial', 'emissao inicial nao criada');
    } else {
      const cienciaAposFechar = await pedir('GET', '/api/relatorio/' + e1Id + '/ciencia');
      const resAposFechar = cienciaAposFechar.corpo && cienciaAposFechar.corpo.ciencia
        ? cienciaAposFechar.corpo.ciencia.resumo
        : {};

      verificar('O mes fechou com vias ainda pendentes (fechamento nao depende da ciencia)',
        Boolean(resAposFechar.pendentes > 0),
        'pendentes ' + resAposFechar.pendentes);

      verificar('Apos fechar, estado_atual_do_periodo vira oficial',
        Boolean(cienciaAposFechar.corpo && cienciaAposFechar.corpo.periodo &&
          cienciaAposFechar.corpo.periodo.estado_atual_do_periodo === 'oficial'),
        cienciaAposFechar.corpo && cienciaAposFechar.corpo.periodo
          ? cienciaAposFechar.corpo.periodo.estado_atual_do_periodo : '?');

      verificar('Apos fechar, versao_fechamento preenchida',
        Boolean(cienciaAposFechar.corpo && cienciaAposFechar.corpo.periodo &&
          cienciaAposFechar.corpo.periodo.versao_fechamento === versaoFechamento),
        'veio ' + (cienciaAposFechar.corpo && cienciaAposFechar.corpo.periodo
          ? cienciaAposFechar.corpo.periodo.versao_fechamento : '?'));
    }

    // Emissao NOVA no mes fechado: oficial, com as SUAS vias.
    const gerarOficial = await pedir('POST', '/api/relatorio/gerar', {
      mes, escopo: 'consolidado', emitidoPor: ADMIN,
    });

    verificar('Emissao oficial aceita no mes fechado', gerarOficial.status === 201,
      'veio ' + gerarOficial.status + ' ' + JSON.stringify(gerarOficial.corpo || {}).slice(0, 160));

    const eOficial = gerarOficial.corpo && gerarOficial.corpo.emissao
      ? gerarOficial.corpo.emissao
      : {};
    const eOficialId = eOficial.id;

    if (gerarOficial.status === 201 && idValido(eOficialId)) {
      emissoesCriadas.push(eOficialId);
      const arq = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(eOficialId);
      if (arq) arquivosCriados.push(arq.caminho_arquivo);
    }

    verificar('Emissao oficial sai como oficial', eOficial.estado === 'oficial',
      'veio ' + eOficial.estado);

    verificar('Emissao oficial cria as suas ' + VIAS_CONSOLIDADO + ' vias', eOficial.ciencia_criada === VIAS_CONSOLIDADO,
      'veio ' + eOficial.ciencia_criada);

    if (idValido(eOficialId)) {
      const cienciaOficial = await pedir('GET', '/api/relatorio/' + eOficialId + '/ciencia');
      const viasOficial = cienciaOficial.corpo && cienciaOficial.corpo.ciencia &&
        Array.isArray(cienciaOficial.corpo.ciencia.vias)
        ? cienciaOficial.corpo.ciencia.vias
        : [];

      verificar('A nova emissao tem ' + VIAS_CONSOLIDADO + ' vias pendentes',
        viasOficial.length === VIAS_CONSOLIDADO && viasOficial.every((v) => v.situacao === 'pendente'),
        'vias ' + viasOficial.length);

      const fechamentoGravado = banco
        .prepare(
          `SELECT fechamento_periodo_id FROM ciencia_espelho
            WHERE relatorio_emissao_id = ? LIMIT 1`
        )
        .get(eOficialId);

      verificar('No mes fechado, a via grava fechamento_periodo_id',
        Boolean(fechamentoGravado && fechamentoGravado.fechamento_periodo_id !== null),
        fechamentoGravado ? String(fechamentoGravado.fechamento_periodo_id) : 'sem linha');
    } else {
      pular('A nova emissao tem ' + VIAS_CONSOLIDADO + ' vias pendentes', 'emissao oficial nao criada');
      pular('No mes fechado, a via grava fechamento_periodo_id', 'emissao oficial nao criada');
    }

    if (idValido(e1Id)) {
      const cienciaParcialDepois = await pedir('GET', '/api/relatorio/' + e1Id + '/ciencia');
      const viasParcialDepois = cienciaParcialDepois.corpo && cienciaParcialDepois.corpo.ciencia
        ? cienciaParcialDepois.corpo.ciencia.vias
        : [];

      verificar('A emissao anterior mantem as suas ' + VIAS_CONSOLIDADO + ' vias',
        viasParcialDepois.length === VIAS_CONSOLIDADO, 'veio ' + viasParcialDepois.length);

      const fechamentoParcialGravado = banco
        .prepare(
          `SELECT fechamento_periodo_id FROM ciencia_espelho
            WHERE relatorio_emissao_id = ? LIMIT 1`
        )
        .get(e1Id);

      verificar('No mes aberto, a via grava fechamento_periodo_id NULL',
        Boolean(fechamentoParcialGravado && fechamentoParcialGravado.fechamento_periodo_id === null),
        fechamentoParcialGravado
          ? String(fechamentoParcialGravado.fechamento_periodo_id) : 'sem linha');
    } else {
      pular('A emissao anterior mantem as suas ' + VIAS_CONSOLIDADO + ' vias', 'emissao inicial nao criada');
      pular('No mes aberto, a via grava fechamento_periodo_id NULL', 'emissao inicial nao criada');
    }

    // ======================================================================
    // 13. Reabertura devolve o periodo a parcial
    // ======================================================================
    console.log('\nReabertura devolve o periodo a parcial');

    const reabrir = await pedir('DELETE', '/api/fechamento/' + mes, {
      motivo: 'Teste da ciencia: verificar que reabrir volta a parcial',
      autorId: ADMIN,
    });

    verificar('Reabertura aceita (200)', reabrir.status === 200, 'veio ' + reabrir.status);

    if (idValido(eOficialId)) {
      const cienciaPosReabrir = await pedir('GET', '/api/relatorio/' + eOficialId + '/ciencia');

      verificar('Apos reabrir, estado_atual_do_periodo volta a parcial',
        Boolean(cienciaPosReabrir.corpo && cienciaPosReabrir.corpo.periodo &&
          cienciaPosReabrir.corpo.periodo.estado_atual_do_periodo === 'parcial'),
        cienciaPosReabrir.corpo && cienciaPosReabrir.corpo.periodo
          ? cienciaPosReabrir.corpo.periodo.estado_atual_do_periodo : '?');

      verificar('Apos reabrir, versao_fechamento volta a null',
        Boolean(cienciaPosReabrir.corpo && cienciaPosReabrir.corpo.periodo &&
          cienciaPosReabrir.corpo.periodo.versao_fechamento === null),
        cienciaPosReabrir.corpo && cienciaPosReabrir.corpo.periodo
          ? String(cienciaPosReabrir.corpo.periodo.versao_fechamento) : '?');
    } else {
      pular('Apos reabrir, estado_atual_do_periodo volta a parcial', 'emissao oficial nao criada');
      pular('Apos reabrir, versao_fechamento volta a null', 'emissao oficial nao criada');
    }

    // ======================================================================
    // 14. Limpeza
    // ======================================================================
    console.log('\nDevolvendo ao estado de partida');

    let revertidas = 0;
    for (const d of decisoesCriadas) {
      const r = await pedir(
        'DELETE',
        '/api/triagem/decidir?colaboradorId=' + d.colaboradorId + '&data=' + d.data
      );
      if (r.status === 200 || r.status === 204) revertidas++;
    }

    verificar('Decisoes do teste revertidas sem falhas',
      revertidas === decisoesCriadas.length,
      revertidas + '/' + decisoesCriadas.length);

    // ORDEM OBRIGATORIA: ciencia_espelho ANTES de relatorio_emissao.
    let cienciaRemovida = 0;
    for (const id of emissoesCriadas) {
      const r = banco
        .prepare('DELETE FROM ciencia_espelho WHERE relatorio_emissao_id = ?')
        .run(id);
      cienciaRemovida += r && r.changes ? r.changes : 0;
    }

    verificar('Vias de ciencia das emissoes criadas removidas',
      cienciaRemovida > 0, cienciaRemovida + ' vias');

    let emissaoRemovidas = 0;
    for (const id of emissoesCriadas) {
      const linha = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(id);

      if (linha && linha.caminho_arquivo && !arquivosCriados.includes(linha.caminho_arquivo)) {
        arquivosCriados.push(linha.caminho_arquivo);
      }

      const r = banco.prepare('DELETE FROM relatorio_emissao WHERE id = ?').run(id);
      emissaoRemovidas += r && r.changes ? r.changes : 0;
    }

    verificar('Emissoes criadas removidas',
      emissaoRemovidas === emissoesCriadas.length,
      emissaoRemovidas + '/' + emissoesCriadas.length);

    let arquivosRemovidos = 0;
    for (const rel of arquivosCriados) {
      const abs = path.join(PASTA_RELATORIOS, rel);
      try {
        if (fs.existsSync(abs)) {
          fs.unlinkSync(abs);
          arquivosRemovidos++;
        }
      } catch (e) {
        console.error('  ATENCAO: falha ao remover ' + rel + ': ' + e.message);
      }
    }

    verificar('Arquivos PDF criados removidos',
      arquivosRemovidos === arquivosCriados.length,
      arquivosRemovidos + '/' + arquivosCriados.length);

    // ======================================================================
    // 15. Estado final
    // ======================================================================
    console.log('\nEstado final');

    const resumoFinal = await pedir('GET', '/api/triagem/resumo?mes=' + mes);
    const bFin = lerBacklog(resumoFinal);
    const backlogFinal = bFin.total;

    console.log('  backlog final: ' + backlogFinal + ' (inicial: ' + backlogInicial + ')');

    verificar('Backlog final legivel', backlogFinal !== null,
      bFin.estrutura || 'nao foi possivel ler o backlog');

    verificar('Backlog final igual ao inicial',
      backlogFinal !== null && backlogInicial !== null && backlogFinal === backlogInicial,
      backlogInicial + ' -> ' + backlogFinal);

    const emissoesDepois = banco
      .prepare('SELECT COUNT(*) AS n FROM relatorio_emissao WHERE mes_referencia = ?')
      .get(mes).n;

    verificar('Emissoes do mes voltaram ao total inicial',
      emissoesDepois === totalEmissoesAntes,
      totalEmissoesAntes + ' -> ' + emissoesDepois);

    const cienciaDepois = contarCiencia(banco, mes);

    verificar('Vias de ciencia voltaram ao total inicial',
      cienciaDepois === totalCienciaAntes,
      totalCienciaAntes + ' -> ' + cienciaDepois);

    const fechamentoFinal = await pedir('GET', '/api/fechamento/' + mes);
    const aindaFechado = Boolean(
      fechamentoFinal.corpo &&
      fechamentoFinal.corpo.fechamento &&
      !fechamentoFinal.corpo.fechamento.reaberto_em
    );

    verificar('Mes deixado aberto (estado parcial)',
      aindaFechado === false, aindaFechado ? 'esta fechado' : 'ok');
  } finally {
    try { fecharBanco(); } catch (_) { /* ja fechado */ }
  }

  console.log('\nResultado: ' + passou + ' passaram, ' +
    falhou + ' falharam' +
    (puladas > 0 ? ', ' + puladas + ' pulada(s)' : '') + '\n');

  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((erro) => {
  console.error('\nFalha no teste: ' + erro.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});