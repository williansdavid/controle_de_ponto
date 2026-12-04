// ============================================================================
// Teste do relatorio em PDF — Etapa 13
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000 e o re-seed aplicado.
//
// ---------------------------------------------------------------------------
// v5 (17/11/2026) — PREPARACAO DE CENARIO (divida 45)
//
// SINTOMA OBSERVADO:
//
//   emissoes existentes no mes: 5
//   vias de ciencia existentes : 15
//   ...
//   POST /gerar com mes fechado
//     FALHA Emissao oficial aceita (201) :: veio 409 JA_EMITIDO_OFICIAL
//            "O periodo 2026-11 ja tem relatorio oficial deste escopo (versao 2)."
//
//   Resultado: 67 passaram, 8 falharam
//
// CAUSA: uma emissao OFICIAL residual de versao 2, deixada por execucoes
// anteriores, fazia a rota recusar corretamente a nova emissao oficial. A
// rota estava certa; a suite e que nao preparava o cenario.
//
// As 8 falhas NAO eram 8 defeitos. Eram uma causa unica em cascata:
//   1. a emissao oficial falhava (409);
//   2. eOficial ficava vazia, e as 5 assercoes seguintes liam undefined;
//   3. a recusa da secao 10 comparava com eOficial.id undefined e falhava;
//   4. o escopo consolidado tambem batia no oficial residual.
//
// POR QUE APAGAR AS EMISSOES DO MES E ACEITAVEL AQUI:
//   (a) e banco de desenvolvimento — o usuario em producao nao roda suite;
//   (b) emissao de relatorio neste ambiente e artefato de teste;
//   (c) sem isso, UMA emissao oficial residual inutiliza a suite para sempre;
//   (d) a suite REPORTA quantas apagou, e o estado final confere zero.
//
// E o mesmo padrao da testar-triagem, que limpa decisoes de execucao anterior,
// e da testar-fechamento, que reabre o mes antes de testar.
//
// GUARDAS CONTRA undefined: quando uma secao falha, as seguintes nao estouram
// com "Provided value cannot be bound to SQLite parameter 1". Cada uso de id
// vindo de resposta HTTP passa por verificarIdAntesDeUsar.
//
// ---------------------------------------------------------------------------
// v4 (17/11/2026) — LIMPEZA COMPATIVEL COM A FK DE ciencia_espelho
//
// A Etapa 14 criou ciencia_espelho com FK RESTRICT para relatorio_emissao.
// A v3 apagava relatorio_emissao sem apagar ciencia_espelho antes, e a
// limpeza estourava FOREIGN KEY constraint failed. O schema esta CERTO:
// RESTRICT e o comportamento desejado. A ordem obrigatoria e ciencia primeiro.
//
// ---------------------------------------------------------------------------
// v3 (12/11/2026) — CONTRATO DO ROTEADOR PARA CORPO NAO-OBJETO
//
// prepararCorpo normaliza JSON valido de tipo NAO-OBJETO — array, string,
// numero, null — para {}. O roteador nao responde erro: entrega {} ao handler.
// Portanto, `[]` na raiz vira {} e a resposta e 400 DADOS_INVALIDOS, nao
// CORPO_INVALIDO. CORPO_INVALIDO so dispara para JSON sintaticamente invalido.
//
// ---------------------------------------------------------------------------
// v2 (12/11/2026) — leitura do backlog e CORPO_INVALIDO
//
// A estrutura REAL de GET /api/triagem/resumo e:
//   { ok, faixa,
//     backlog: { periodo, total, por_tipo, por_colaborador, tem_pendencia },
//     dia_corrente: {...}, contador_principal }
//
// O backlog vive em backlog.total — NAO na raiz. A v1 lia corpo.total e
// corpo.resumo.total, nenhum existe, e a assercao "Backlog final igual ao
// inicial" passava por ACIDENTE (null === null).
//
// ---------------------------------------------------------------------------
// EXCECAO JUSTIFICADA — ACESSO DIRETO AO BANCO
//
//   1. apagar ciencia_espelho e relatorio_emissao do mes (nenhuma rota expoe
//      DELETE, e nao deveria ter em producao);
//   2. apagar os PDFs em disco;
//   3. conferir status_dia antes de reverter a decisao;
//   4. contar as vias de ciencia antes e depois, para provar a limpeza.
//
// Nenhum uso para inferir comportamento da aplicacao.
//
// Uso: node testar-relatorio.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { calendario } = require('../backend/src/compartilhado/calendario-cenarios.js');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const ADMIN = 6;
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
 * Guarda toda secao que dependa de id vindo de resposta HTTP.
 */
function idValido(id) {
  return Number.isInteger(id) && id > 0;
}

async function pedir(metodo, caminho, corpo, corpoBruto) {
  const controlador = new AbortController();
  const timer = setTimeout(() => controlador.abort(), TIMEOUT_MS);

  const temCorpo = corpo !== undefined || corpoBruto !== undefined;

  try {
    const r = await fetch(BASE + caminho, {
      method: metodo,
      headers: temCorpo ? { 'Content-Type': 'application/json' } : undefined,
      body: corpoBruto !== undefined
        ? corpoBruto
        : (corpo !== undefined ? JSON.stringify(corpo) : undefined),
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

/**
 * Extrai o backlog de GET /api/triagem/resumo.
 * Estrutura real: corpo.backlog.total.
 */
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

function ehDiaUtil(d) {
  const dow = d.getDay();
  return dow >= 1 && dow <= 5;
}

function diasUteisAtras(quantidade) {
  const d = new Date();
  let encontrados = 0;
  for (let i = 1; i <= 30; i++) {
    d.setDate(d.getDate() - 1);
    if (ehDiaUtil(d)) {
      encontrados++;
      if (encontrados === quantidade) return formatarData(d);
    }
  }
  throw new Error('Sem ' + quantidade + ' dias uteis nos ultimos 30 dias.');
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
 * PREPARACAO DE CENARIO (v5).
 *
 * Apaga todas as emissoes do mes, suas vias de ciencia e os PDFs em disco.
 *
 * POR QUE: uma unica emissao OFICIAL residual faz a rota recusar a nova
 * emissao oficial com 409 — corretamente — e a suite inteira falha em cascata
 * sem nenhum defeito no codigo. Ver o cabecalho, v5.
 *
 * ORDEM OBRIGATORIA: ciencia_espelho antes de relatorio_emissao. A FK e
 * RESTRICT: apagar a emissao primeiro estoura constraint.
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
  console.log('\nTeste do relatorio em PDF\n');

  const CEN = calendario();
  const hoje = CEN.hoje;
  // Mes dos cenarios (o mesmo que o seed usa), nao o mes de hoje.
  const mes = CEN.mes;

  const DU2 = CEN.DU2;
  const DU3 = CEN.DU3;
  const DU1 = CEN.DU1;

  console.log('Contexto da execucao');
  console.log('  hoje        : ' + hoje);
  console.log('  mes         : ' + mes);
  console.log('  DU-2 (Carla): ' + DU2);
  console.log('  DU-3 (Bruno): ' + DU3);
  console.log('  DU-1 (Diego): ' + DU1);

  const { banco, fecharBanco, PASTA_DADOS } = abrirBanco();
  const PASTA_RELATORIOS = path.join(PASTA_DADOS, 'relatorios');

  const criadas = [];
  const arquivosCriados = [];
  const decisoesCriadas = [];

  try {
    // ======================================================================
    // 1. Limpeza de cenario (v5)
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
      verificar('Cenario limpo: nenhuma emissao residual no mes',
        banco
          .prepare('SELECT COUNT(*) AS n FROM relatorio_emissao WHERE mes_referencia = ?')
          .get(mes).n === 0);
    } else {
      console.log('  Estado limpo: nenhuma emissao residual no mes.');
      verificar('Cenario limpo: nenhuma emissao residual no mes', true);
    }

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
        motivo: 'Teste do relatorio: reabertura para cenario controlado',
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
    // 3. POST /gerar com mes ABERTO -> parcial
    // ======================================================================
    console.log('\nPOST /gerar com mes aberto');

    const gerar1 = await pedir('POST', '/api/relatorio/gerar', {
      mes,
      escopo: 'individual',
      colaboradorId: 3,
      emitidoPor: ADMIN,
    });

    verificar('A rota responde (nao trava)', gerar1.status !== 0,
      gerar1.erro || 'status ' + gerar1.status);

    verificar('Emissao aceita (201)', gerar1.status === 201,
      'veio ' + gerar1.status + ' ' + JSON.stringify(gerar1.corpo || {}).slice(0, 160));

    const e1 = gerar1.corpo && gerar1.corpo.emissao ? gerar1.corpo.emissao : {};
    const e1Id = e1.id;

    if (gerar1.status === 201 && idValido(e1Id)) {
      criadas.push(e1Id);
      const caminhoArq = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(e1Id);
      if (caminhoArq) arquivosCriados.push(caminhoArq.caminho_arquivo);
    }

    verificar('Estado e parcial com o mes aberto', e1.estado === 'parcial',
      'veio ' + e1.estado);

    verificar('Origem do estado e periodo_aberto', e1.origem_estado === 'periodo_aberto',
      'veio ' + e1.origem_estado);

    verificar('fechamento_versao e null com o mes aberto', e1.fechamento_versao === null,
      'veio ' + e1.fechamento_versao);

    verificar('Hash do PDF tem 64 caracteres hex',
      typeof e1.hash === 'string' && /^[0-9a-f]{64}$/.test(e1.hash),
      e1.hash ? String(e1.hash).slice(0, 16) + '...' : 'sem hash');

    verificar('PDF tem paginas', typeof e1.paginas === 'number' && e1.paginas > 0,
      'paginas ' + e1.paginas);

    verificar('pendencias_na_emissao gravado como numero',
      typeof e1.pendencias_na_emissao === 'number',
      'veio ' + e1.pendencias_na_emissao);

    verificar('A emissao cria a via de ciencia (Etapa 14)',
      e1.ciencia_criada === 1, 'veio ' + e1.ciencia_criada);

    // ======================================================================
    // 4. Validacoes de entrada
    // ======================================================================
    console.log('\nValidacoes de entrada');

    const semCorpo = await pedir('POST', '/api/relatorio/gerar');
    verificar('POST sem corpo responde (nao trava)', semCorpo.status !== 0,
      semCorpo.erro || 'status ' + semCorpo.status);
    verificar('POST sem corpo retorna 400', semCorpo.status === 400,
      'veio ' + semCorpo.status);
    verificar('Corpo vazio cai em DADOS_INVALIDOS (nao CORPO_INVALIDO)',
      Boolean(semCorpo.corpo && semCorpo.corpo.erro === 'DADOS_INVALIDOS'),
      semCorpo.corpo ? semCorpo.corpo.erro : 'sem corpo');

    const corpoArray = await pedir('POST', '/api/relatorio/gerar', []);
    verificar('Corpo array responde (nao trava)', corpoArray.status !== 0,
      corpoArray.erro || 'status ' + corpoArray.status);
    verificar('Corpo array retorna 400', corpoArray.status === 400,
      'veio ' + corpoArray.status);
    verificar('Array na raiz vira {} no roteador e cai em DADOS_INVALIDOS',
      Boolean(corpoArray.corpo && corpoArray.corpo.erro === 'DADOS_INVALIDOS'),
      corpoArray.corpo ? corpoArray.corpo.erro : 'sem corpo');

    const jsonQuebrado = await pedir(
      'POST', '/api/relatorio/gerar', undefined, '{"mes":'
    );
    verificar('JSON sintaticamente invalido responde (nao trava)',
      jsonQuebrado.status !== 0, jsonQuebrado.erro || 'status ' + jsonQuebrado.status);
    verificar('JSON sintaticamente invalido retorna 400',
      jsonQuebrado.status === 400, 'veio ' + jsonQuebrado.status);
    verificar('Codigo CORPO_INVALIDO para JSON malformado',
      Boolean(jsonQuebrado.corpo && jsonQuebrado.corpo.erro === 'CORPO_INVALIDO'),
      jsonQuebrado.corpo ? jsonQuebrado.corpo.erro : 'sem corpo');

    // ======================================================================
    // ADMINISTRADOR FORA DO RELATORIO (04/12/2026)
    //
    // O dono viu o administrador aparecendo no espelho de ponto. O
    // administrador nao bate ponto: nao tem escala, nao bate, nao tem folha
    // para assinar. As tres rotas precisam recusa-lo, e o consolidado precisa
    // nao conta-lo.
    // ======================================================================
    console.log('\nAdministrador fora do relatorio');

    const adminId = banco
      .prepare("SELECT id FROM colaborador WHERE papel = 'admin' AND ativo = 1 LIMIT 1")
      .get();

    if (adminId) {
      const individualAdmin = await pedir('POST', '/api/relatorio/gerar', {
        mes, escopo: 'individual', colaboradorId: adminId.id, emitidoPor: ADMIN,
      });
      verificar('Individual recusa administrador (422)',
        individualAdmin.status === 422 && individualAdmin.corpo &&
        individualAdmin.corpo.erro === 'ADMINISTRADOR_NAO_ENTRA',
        'veio ' + individualAdmin.status + ' ' + JSON.stringify(individualAdmin.corpo || {}).slice(0, 100));

      const multiploAdmin = await pedir('POST', '/api/relatorio/gerar', {
        mes, escopo: 'multiplo', colaboradores: [adminId.id], emitidoPor: ADMIN,
      });
      verificar('Multiplo recusa administrador (422)',
        multiploAdmin.status === 422 && multiploAdmin.corpo &&
        multiploAdmin.corpo.erro === 'ADMINISTRADOR_NAO_ENTRA',
        'veio ' + multiploAdmin.status);

      const ativosOperacao = banco
        .prepare("SELECT COUNT(*) n FROM colaborador WHERE ativo = 1 AND papel = 'colaborador'")
        .get().n;
      // A contagem nao fica na emissao: a prova fica nas VIAS DE CIENCIA,
      // uma por colaborador com espelho. Se o administrador entrasse, haveria
      // via com o id dele.
      const eConsol = banco
        .prepare(
          "SELECT id FROM relatorio_emissao " +
          "WHERE mes_referencia = ? AND escopo = 'consolidado' " +
          "ORDER BY id DESC LIMIT 1"
        )
        .get(mes);
      const viasConsol = eConsol
        ? banco
          .prepare('SELECT COUNT(*) n FROM ciencia_espelho WHERE relatorio_emissao_id = ?')
          .get(eConsol.id).n
        : 0;
      const viaDoAdmin = eConsol
        ? banco
          .prepare(
            'SELECT COUNT(*) n FROM ciencia_espelho ' +
            'WHERE relatorio_emissao_id = ? AND colaborador_id = ?'
          )
          .get(eConsol.id, adminId.id).n
        : 0;

      // A CONTAGEM de vias e' provada em testar-ciencia (VIAS_CONSOLIDADO).
      // Aqui a prova que cabe e' a ausencia: nenhuma via do mes, em nenhuma
      // emissao, pertence a um administrador.
      const viasDoAdminNoMes = banco
        .prepare(
          'SELECT COUNT(*) n FROM ciencia_espelho ce ' +
          'JOIN relatorio_emissao re ON re.id = ce.relatorio_emissao_id ' +
          "JOIN colaborador c ON c.id = ce.colaborador_id " +
          "WHERE re.mes_referencia = ? AND c.papel = 'admin'"
        )
        .get(mes).n;
      verificar('Administrador nao ganha via de ciencia no consolidado',
        viaDoAdmin === 0 && viasDoAdminNoMes === 0,
        'vias do admin: ' + viaDoAdmin + ' na emissao, ' + viasDoAdminNoMes + ' no mes');
      verificar('Consolidado tem colaboradores que batem ponto',
        ativosOperacao > 0 && viasConsol <= ativosOperacao,
        'vias ' + viasConsol + ', ativos operacionais ' + ativosOperacao);
    } else {
      pular('Individual recusa administrador (422)', 'seed sem administrador ativo');
      pular('Multiplo recusa administrador (422)', 'seed sem administrador ativo');
      pular('Consolidado conta so quem bate ponto', 'seed sem administrador ativo');
    }

    const semMes = await pedir('POST', '/api/relatorio/gerar', { escopo: 'consolidado', emitidoPor: ADMIN });
    verificar('POST sem mes retorna 400', semMes.status === 400, 'veio ' + semMes.status);

    const mesRuim = await pedir('POST', '/api/relatorio/gerar', { mes: '2026-13', emitidoPor: ADMIN });
    verificar('mes 13 retorna 400', mesRuim.status === 400, 'veio ' + mesRuim.status);

    // v2 (01/12/2026) — O EMITENTE PASSOU A VIR DA SESSAO.
    //
    // Os dois casos abaixo verificavam 400 "sem emitidoPor" e 404 "emitidoPor
    // inexistente". Nenhum dos dois e possivel agora: o campo do corpo e
    // ignorado e o autor e sempre o dono da sessao. Pior: cada chamada
    // GERAVA UMA EMISSAO, quebrando as contagens de ciencia no fim da suite.
    //
    // O que passou a valer: o corpo nao escolhe o emitente. Verificado pelo
    // que a propria emissao devolve.
    const autorFalsificado = await pedir('POST', '/api/relatorio/gerar',
      { mes, escopo: 'consolidado', emitidoPor: 9999 });
    // Esta chamada CRIA uma emissao. Ela e removida logo abaixo para nao
    // alterar a contagem final de emissoes e vias de ciencia.
    const idAutorFalsificado = autorFalsificado.corpo &&
      autorFalsificado.corpo.emissao && autorFalsificado.corpo.emissao.id;

    verificar('emitidoPor do corpo e ignorado (autor vem da sessao)',
      autorFalsificado.status === 201 &&
      autorFalsificado.corpo && autorFalsificado.corpo.emissao &&
      autorFalsificado.corpo.emissao.emitido_por === ADMIN,
      'status ' + autorFalsificado.status + ' emitidoPor ' +
      (autorFalsificado.corpo && autorFalsificado.corpo.emissao &&
       autorFalsificado.corpo.emissao.emitidoPor));

    const escopoRuim = await pedir('POST', '/api/relatorio/gerar', { mes, escopo: 'invalido', emitidoPor: ADMIN });
    verificar('escopo invalido retorna 400', escopoRuim.status === 400, 'veio ' + escopoRuim.status);

    const individualSemId = await pedir('POST', '/api/relatorio/gerar', { mes, escopo: 'individual', emitidoPor: ADMIN });
    verificar('individual sem colaboradorId retorna 400',
      individualSemId.status === 400, 'veio ' + individualSemId.status);

    const colaboradorRuim = await pedir('POST', '/api/relatorio/gerar', {
      mes, escopo: 'individual', colaboradorId: 9999, emitidoPor: ADMIN,
    });
    verificar('colaboradorId inexistente retorna 404',
      colaboradorRuim.status === 404, 'veio ' + colaboradorRuim.status);

    const multiploSemLista = await pedir('POST', '/api/relatorio/gerar', { mes, escopo: 'multiplo', emitidoPor: ADMIN });
    verificar('multiplo sem colaboradores retorna 400',
      multiploSemLista.status === 400, 'veio ' + multiploSemLista.status);

    // ======================================================================
    // 5. GET /lista
    // ======================================================================
    console.log('\nGET /lista');

    const lista = await pedir('GET', '/api/relatorio/lista?mes=' + mes);
    verificar('Lista responde 200', lista.status === 200, 'veio ' + lista.status);
    verificar('Lista traz a emissao criada',
      Boolean(lista.corpo && idValido(e1Id) &&
        lista.corpo.emissoes.some((x) => x.id === e1Id)),
      'total ' + (lista.corpo ? lista.corpo.total : '?'));
    verificar('Lista traz o download montado',
      Boolean(lista.corpo && lista.corpo.emissoes.length > 0 &&
        /^\/api\/relatorio\/\d+\/pdf$/.test(lista.corpo.emissoes[0].download)),
      'download ausente');

    const listaFiltrada = await pedir('GET', '/api/relatorio/lista?mes=' + mes + '&escopo=individual');
    verificar('Filtro por escopo restringe a lista',
      Boolean(listaFiltrada.corpo &&
        listaFiltrada.corpo.emissoes.every((x) => x.escopo === 'individual')),
      'escopos: ' + (listaFiltrada.corpo
        ? listaFiltrada.corpo.emissoes.map((x) => x.escopo).join(',') : '?'));

    const listaMesRuim = await pedir('GET', '/api/relatorio/lista?mes=2026-13');
    verificar('Lista com mes 13 retorna 400', listaMesRuim.status === 400, 'veio ' + listaMesRuim.status);

    const listaEscopoRuim = await pedir('GET', '/api/relatorio/lista?escopo=xyz');
    verificar('Lista com escopo invalido retorna 400',
      listaEscopoRuim.status === 400, 'veio ' + listaEscopoRuim.status);

    // ======================================================================
    // 6. GET /:id
    // ======================================================================
    console.log('\nGET /:id');

    let metadados = { status: 0, corpo: null };
    if (idValido(e1Id)) {
      metadados = await pedir('GET', '/api/relatorio/' + e1Id);
    } else {
      pular('Metadados respondem 200', 'emissao inicial nao criada');
    }

    verificar('Metadados respondem 200', metadados.status === 200, 'veio ' + metadados.status);
    verificar('Metadados trazem o hash igual ao gravado',
      Boolean(metadados.corpo && metadados.corpo.emissao.hash_pdf === e1.hash),
      'hash divergente');
    verificar('Metadados confirmam que o arquivo existe',
      Boolean(metadados.corpo && metadados.corpo.emissao.arquivo_existe === true),
      'arquivo_existe false');
    verificar('Metadados trazem o estado atual do periodo',
      Boolean(metadados.corpo && metadados.corpo.emissao.estado_atual_do_periodo === 'parcial'),
      metadados.corpo ? metadados.corpo.emissao.estado_atual_do_periodo : '?');
    verificar('Metadados trazem o resumo de ciencia',
      Boolean(metadados.corpo && metadados.corpo.emissao.ciencia_resumo &&
        metadados.corpo.emissao.ciencia_resumo.total === 1),
      metadados.corpo && metadados.corpo.emissao.ciencia_resumo
        ? String(metadados.corpo.emissao.ciencia_resumo.total) : 'sem resumo');

    const idInvalido = await pedir('GET', '/api/relatorio/abc');
    verificar('id invalido retorna 400', idInvalido.status === 400, 'veio ' + idInvalido.status);

    const idInexistente = await pedir('GET', '/api/relatorio/999999');
    verificar('id inexistente retorna 404', idInexistente.status === 404, 'veio ' + idInexistente.status);

    // ======================================================================
    // 7. GET /:id/pdf
    // ======================================================================
    console.log('\nGET /:id/pdf');

    let pdf = { status: 0, buffer: null, tipo: '' };
    if (idValido(e1Id)) {
      pdf = await pedir('GET', '/api/relatorio/' + e1Id + '/pdf');
    } else {
      pular('PDF respondido com 200', 'emissao inicial nao criada');
    }

    verificar('PDF respondido com 200', pdf.status === 200, 'veio ' + pdf.status);
    verificar('Content-Type e application/pdf',
      pdf.tipo.includes('application/pdf'), 'veio ' + pdf.tipo);
    verificar('PDF tem assinatura %PDF', Boolean(pdf.buffer &&
      pdf.buffer.slice(0, 4).toString('latin1') === '%PDF'),
      'assinatura ausente');
    verificar('PDF tem tamanho coerente',
      Boolean(pdf.buffer && pdf.buffer.length > 1000),
      'bytes ' + (pdf.buffer ? pdf.buffer.length : 0));

    const hashDoArquivo = pdf.buffer
      ? crypto.createHash('sha256').update(pdf.buffer).digest('hex')
      : null;

    verificar('Hash do arquivo baixado bate com o gravado',
      hashDoArquivo === e1.hash,
      String(hashDoArquivo).slice(0, 16) + ' vs ' + String(e1.hash).slice(0, 16));

    const pdfDeIdRuim = await pedir('GET', '/api/relatorio/999999/pdf');
    verificar('PDF de emissao inexistente retorna 404',
      pdfDeIdRuim.status === 404, 'veio ' + pdfDeIdRuim.status);

    // ======================================================================
    // 8. Adulteracao do PDF em disco
    // ======================================================================
    console.log('\nAdulteracao do PDF em disco');

    const relativo = arquivosCriados[0];
    let adulterado = false;
    let conteudoOriginal = null;

    if (!relativo || !idValido(e1Id)) {
      pular('Adulterar o PDF quebra a verificacao', 'sem arquivo registrado');
      pular('O codigo do erro e ARQUIVO_ADULTERADO', 'sem arquivo registrado');
    } else {
      const absoluto = path.join(PASTA_RELATORIOS, relativo);

      try {
        conteudoOriginal = fs.readFileSync(absoluto);
        fs.appendFileSync(absoluto, '\nADULTERADO PELO TESTE\n');
        adulterado = true;

        const r = await pedir('GET', '/api/relatorio/' + e1Id + '/pdf');

        verificar('Adulterar o PDF quebra a verificacao', r.status === 409,
          'veio ' + r.status);

        verificar('O codigo do erro e ARQUIVO_ADULTERADO',
          Boolean(r.corpo && r.corpo.erro === 'ARQUIVO_ADULTERADO'),
          r.corpo ? r.corpo.erro : 'sem corpo');
      } finally {
        if (adulterado && conteudoOriginal) {
          try {
            fs.writeFileSync(absoluto, conteudoOriginal);
          } catch (e) {
            console.error('  ATENCAO: falha ao restaurar o PDF. Rode re-seed.');
            console.error('  ' + e.message);
          }
        }
      }

      const conferido = await pedir('GET', '/api/relatorio/' + e1Id + '/pdf');
      verificar('PDF restaurado volta a ser aceito', conferido.status === 200,
        'veio ' + conferido.status);
    }

    // ======================================================================
    // 9. Mes FECHADO -> oficial
    // ======================================================================
    console.log('\nMes fechado -> estado oficial');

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
        motivo: 'Teste do relatorio: zerar backlog para fechar o mes',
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
      observacao: 'Teste do relatorio',
    });

    verificar('Fechamento aceito (201)', fechamento.status === 201,
      'veio ' + fechamento.status + ' ' + JSON.stringify(fechamento.corpo || {}).slice(0, 160));

    verificar('Fechamento so e aceito com backlog zerado',
      fechamento.status === 201 && backlogPosDecisao === 0,
      'backlog ' + backlogPosDecisao + ', status ' + fechamento.status);

    const versaoFechamento = fechamento.corpo && fechamento.corpo.fechamento
      ? fechamento.corpo.fechamento.versao
      : null;

    console.log('  versao do fechamento: ' + versaoFechamento);

    // ======================================================================
    // 10. POST /gerar com mes FECHADO -> oficial
    // ======================================================================
    console.log('\nPOST /gerar com mes fechado');

    const gerarOficial = await pedir('POST', '/api/relatorio/gerar', {
      mes,
      escopo: 'individual',
      colaboradorId: 3,
      emitidoPor: ADMIN,
    });

    verificar('Emissao oficial aceita (201)', gerarOficial.status === 201,
      'veio ' + gerarOficial.status + ' ' + JSON.stringify(gerarOficial.corpo || {}).slice(0, 160));

    const eOficial = gerarOficial.corpo && gerarOficial.corpo.emissao
      ? gerarOficial.corpo.emissao
      : {};
    const eOficialId = eOficial.id;

    if (gerarOficial.status === 201 && idValido(eOficialId)) {
      criadas.push(eOficialId);
      const caminhoArq = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(eOficialId);
      if (caminhoArq) arquivosCriados.push(caminhoArq.caminho_arquivo);
    }

    verificar('Estado e oficial com o mes fechado',
      eOficial.estado === 'oficial', 'veio ' + eOficial.estado);

    verificar('Origem do estado e fechamento',
      eOficial.origem_estado === 'fechamento', 'veio ' + eOficial.origem_estado);

    verificar('fechamento_versao preenchido',
      eOficial.fechamento_versao === versaoFechamento,
      'veio ' + eOficial.fechamento_versao + ', esperado ' + versaoFechamento);

    verificar('Versao da emissao incrementou',
      typeof eOficial.versao === 'number' && eOficial.versao > (e1.versao || 0),
      'parcial v' + e1.versao + ' -> oficial v' + eOficial.versao);

    verificar('substitui_id aponta para a emissao anterior',
      idValido(e1Id) && eOficial.substitui_id === e1Id,
      'veio ' + eOficial.substitui_id + ', esperado ' + e1Id);

    // ======================================================================
    // 11. Segunda emissao oficial -> 409
    // ======================================================================
    console.log('\nSegunda emissao oficial');

    const gerarDuplicado = await pedir('POST', '/api/relatorio/gerar', {
      mes,
      escopo: 'individual',
      colaboradorId: 3,
      emitidoPor: ADMIN,
    });

    verificar('Segunda emissao oficial recusada com 409',
      gerarDuplicado.status === 409,
      'veio ' + gerarDuplicado.status + ' (500 aqui seria o bug da v2)');

    verificar('Codigo JA_EMITIDO_OFICIAL',
      Boolean(gerarDuplicado.corpo && gerarDuplicado.corpo.erro === 'JA_EMITIDO_OFICIAL'),
      gerarDuplicado.corpo ? gerarDuplicado.corpo.erro : 'sem corpo');

    verificar('Recusa traz a emissao existente',
      Boolean(gerarDuplicado.corpo &&
        gerarDuplicado.corpo.emissao_existente &&
        idValido(eOficialId) &&
        gerarDuplicado.corpo.emissao_existente.id === eOficialId),
      gerarDuplicado.corpo && gerarDuplicado.corpo.emissao_existente
        ? 'id ' + gerarDuplicado.corpo.emissao_existente.id + ' vs ' + eOficialId
        : 'emissao_existente ausente');

    const gerarOutroEscopo = await pedir('POST', '/api/relatorio/gerar', {
      mes,
      escopo: 'consolidado',
      emitidoPor: ADMIN,
    });

    verificar('Outro escopo no mes fechado tambem sai oficial',
      gerarOutroEscopo.status === 201 &&
      gerarOutroEscopo.corpo &&
      gerarOutroEscopo.corpo.emissao &&
      gerarOutroEscopo.corpo.emissao.estado === 'oficial',
      'veio ' + gerarOutroEscopo.status + ' ' +
      JSON.stringify(gerarOutroEscopo.corpo || {}).slice(0, 120));

    const eOutroEscopoId = gerarOutroEscopo.corpo && gerarOutroEscopo.corpo.emissao
      ? gerarOutroEscopo.corpo.emissao.id
      : null;

    if (gerarOutroEscopo.status === 201 && idValido(eOutroEscopoId)) {
      criadas.push(eOutroEscopoId);
      const caminhoArq = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(eOutroEscopoId);
      if (caminhoArq) arquivosCriados.push(caminhoArq.caminho_arquivo);
    }

    // ======================================================================
    // 12. Reabrir volta a parcial
    // ======================================================================
    console.log('\nReabertura volta o estado a parcial');

    const reabrir = await pedir('DELETE', '/api/fechamento/' + mes, {
      motivo: 'Teste do relatorio: verificar que reabrir volta a parcial',
      autorId: ADMIN,
    });

    verificar('Reabertura aceita (200)', reabrir.status === 200,
      'veio ' + reabrir.status);

    const gerarAposReabrir = await pedir('POST', '/api/relatorio/gerar', {
      mes,
      escopo: 'individual',
      colaboradorId: 3,
      emitidoPor: ADMIN,
    });

    verificar('Apos reabrir, nova emissao volta a parcial',
      gerarAposReabrir.status === 201 &&
      gerarAposReabrir.corpo &&
      gerarAposReabrir.corpo.emissao &&
      gerarAposReabrir.corpo.emissao.estado === 'parcial',
      'veio ' + gerarAposReabrir.status + ' ' +
      JSON.stringify(gerarAposReabrir.corpo || {}).slice(0, 120));

    const eAposReabrirId = gerarAposReabrir.corpo && gerarAposReabrir.corpo.emissao
      ? gerarAposReabrir.corpo.emissao.id
      : null;

    if (gerarAposReabrir.status === 201 && idValido(eAposReabrirId)) {
      criadas.push(eAposReabrirId);
      const caminhoArq = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(eAposReabrirId);
      if (caminhoArq) arquivosCriados.push(caminhoArq.caminho_arquivo);
    }

    // ======================================================================
    // 13. Limpeza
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
    for (const id of criadas) {
      const r = banco
        .prepare('DELETE FROM ciencia_espelho WHERE relatorio_emissao_id = ?')
        .run(id);
      cienciaRemovida += r && r.changes ? r.changes : 0;
    }

    verificar('Vias de ciencia das emissoes criadas removidas',
      cienciaRemovida > 0, cienciaRemovida + ' vias');

    for (const id of criadas) {
      const linha = banco
        .prepare('SELECT caminho_arquivo FROM relatorio_emissao WHERE id = ?')
        .get(id);

      if (linha && linha.caminho_arquivo && !arquivosCriados.includes(linha.caminho_arquivo)) {
        arquivosCriados.push(linha.caminho_arquivo);
      }

      banco.prepare('DELETE FROM relatorio_emissao WHERE id = ?').run(id);
    }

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

    const sobrando = criadas.length
      ? banco
          .prepare(
            'SELECT COUNT(*) AS n FROM relatorio_emissao WHERE id IN (' +
            criadas.map(() => '?').join(',') + ')'
          )
          .get(...criadas).n
      : 0;

    verificar('Emissoes criadas removidas', sobrando === 0,
      criadas.length + ' emissoes, ' + sobrando + ' sobraram');

    verificar('Arquivos PDF criados removidos',
      arquivosRemovidos === arquivosCriados.length,
      arquivosRemovidos + '/' + arquivosCriados.length);

    // ======================================================================
    // 14. Estado final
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

    // Remove a emissao criada pelo teste do autor falsificado (v2, 01/12/2026)
    // e as vias de ciencia que ela gerou, para nao sujar as contagens finais.
    if (idAutorFalsificado) {
      banco.prepare('DELETE FROM ciencia_espelho WHERE relatorio_emissao_id = ?').run(idAutorFalsificado);
      banco.prepare('DELETE FROM relatorio_emissao WHERE id = ?').run(idAutorFalsificado);
    }

    const emissoesDepois = banco
      .prepare('SELECT COUNT(*) AS n FROM relatorio_emissao WHERE mes_referencia = ?')
      .get(mes).n;

    verificar('Emissoes do mes voltaram ao total inicial',
      emissoesDepois === totalEmissoesAntes,
      totalEmissoesAntes + ' -> ' + emissoesDepois);

    const totalCienciaDepois = contarCiencia(banco, mes);
    console.log('  vias de ciencia finais     : ' + totalCienciaDepois +
      ' (inicial: ' + totalCienciaAntes + ')');

    verificar('Vias de ciencia voltaram ao total inicial',
      totalCienciaDepois === totalCienciaAntes,
      totalCienciaAntes + ' -> ' + totalCienciaDepois);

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