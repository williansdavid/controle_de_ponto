// ============================================================================
// Teste da cadeia de hash da trilha de ajustes
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000 e o banco com o
// re-seed v8 aplicado (tabela ajuste_hash presente).
//
// ---------------------------------------------------------------------------
// v4 (12/11/2026) — CADEIA LIDA DO BANCO, NAO DA LISTAGEM HTTP
//
// A v3 deu 17/2. As duas falhas tinham a MESMA causa: a suite deduzia o
// estado da cadeia a partir de GET /api/triagem/ajustes, e essa listagem
// NAO expoe os elos de cancelamento.
//
// PROVA: GET /api/triagem/ajustes filtra 'campo = marcacao_criada' por
// desenho (a tela mostra "Ajustes do periodo" = batidas criadas). O
// cancelamento aparece na tela como canceladaEm no proprio registro de
// ajuste, nao como uma linha separada.
//
// CONSEQUENCIA NAS ASSERCOES DA v3:
//
//   Falha 1 — "hash_anterior encadeia com o elo anterior":
//     esperado pego da ultima marcacao_criada listada (2cffa4cf...), mas o
//     ultimo elo real da cadeia era um CANCELAMENTO (adc0aaa8...). O hash
//     veio certo; a expectativa estava errada.
//
//   Falha 2 — "Cancelar acrescentou elo, nao substituiu":
//     a contagem veio da listagem, que nao inclui cancelamentos, entao o
//     numero ficou igual antes e depois do cancelamento. O elo FOI criado
//     (a secao 8 contou 8 elos na base contra 4 listados).
//
// CORRECAO DA v4:
//   1. O banco abre na secao 2 (antes abria so na 6).
//   2. O "hash esperado" vem de ajusteHash.ultimoElo(banco, colaborador).
//   3. A contagem de elos vem de SELECT COUNT(*) em ajuste_hash, separando
//      criacao de cancelamento pelo campo do ajuste correspondente.
//   4. A listagem HTTP continua sendo usada para conferir o que a TELA ve
//      (o ajuste criado aparece com elo), mas NAO para inferir a cadeia.
//
// ---------------------------------------------------------------------------
// v3 (12/11/2026) — CORRECAO DO CAMINHO DO JSON DE /api/calculo/dia
//
// A v2 lia calculo.corpo.detalhe.faltando. A rota NAO devolve isso.
//
// ESTRUTURA REAL de GET /api/calculo/dia (conferida em 12/11/2026):
//
//   { ok, colaborador: { id, nome },
//     calculo: { status, motivo, detalhe: { faltando: [...] } },
//     status_dia, pode_decidir, inicio_contagem }
//
// O 'faltando' vive em  calculo.calculo.detalhe.faltando. A v2 procurava
// em 'calculo.corpo.detalhe', que nao existe, e TODAS as secoes de criacao
// e cancelamento eram puladas — a suite terminava com "0 falharam" sem ter
// testado nada.
//
// ---------------------------------------------------------------------------
// v2 (12/11/2026) — VARREDURA DE CANDIDATOS E VERIFICACAO CONDICIONAL
//
// Tres candidatos em ordem de preferencia (Carla DU-2, Bruno DU-3, Diego
// DU-1). O primeiro com lacuna vira o alvo. Se nenhum tiver, as secoes
// dependentes pulam com mensagem explicita.
//
// ---------------------------------------------------------------------------
// EXCECAO JUSTIFICADA — ACESSO DIRETO AO BANCO
//
// A v4 abre o banco na secao 2 e mantem aberto ate a 8. A razao nao e mais
// so a adulteracao (secoes 6 e 7): e tambem a LEITURA DA CADEIA. A listagem
// HTTP e uma view de conveniencia da tela; a cadeia real e ajuste_hash.
//
// A leitura e sempre SELECT — a unica escrita fora das rotas sao as duas
// adulteracoes, ambas restauradas em try/finally.
//
// ---------------------------------------------------------------------------
// IDEMPOTENCIA
//
// Os elos NAO sao apagados — a cadeia cresce a cada execucao. As assercoes
// contam VARIACAO (antes vs depois), nunca valor absoluto.
//
// ---------------------------------------------------------------------------
// COBERTURA (criterios 4.6 do roadmap v10):
//   (a) criar ajuste grava elo com hash_anterior igual ao hash_atual anterior
//   (b) o primeiro ajuste de um colaborador tem hash_anterior nulo
//   (c) cancelar grava novo elo sem apagar o anterior
//   (d) verificar-cadeia-ajustes reporta integra para 6/6
//   (e) adulterar quebra a verificacao e o script aponta o ajuste_id
//   (f) re-seed continua consistente (verificado fora desta suite)
//   (g) testar-triagem, testar-calculo e testar-fechamento continuam verdes
//
// Uso: node testar-cadeia-ajustes.js
// ============================================================================

const path = require('node:path');

const { calendario } = require('../backend/src/compartilhado/calendario-cenarios.js');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';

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

async function pegar(caminho) {
  try {
    const r = await fetch(BASE + caminho);
    return { status: r.status, corpo: await r.json().catch(() => null), erro: null };
  } catch (e) {
    return { status: 0, corpo: null, erro: e.message };
  }
}

async function enviar(metodo, caminho, corpo) {
  try {
    const r = await fetch(BASE + caminho, {
      method: metodo,
      headers: { 'Content-Type': 'application/json' },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    return { status: r.status, corpo: await r.json().catch(() => null), erro: null };
  } catch (e) {
    return { status: 0, corpo: null, erro: e.message };
  }
}

function formatarData(d) {
  const a = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return a + '-' + m + '-' + dia;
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

/**
 * Extrai o array 'faltando' de uma resposta de /api/calculo/dia.
 * Caminho correto: corpo.calculo.detalhe.faltando (v3).
 */
function faltandoDoCalculo(corpo) {
  if (!corpo || typeof corpo !== 'object') return [];

  const viaCalculo = corpo.calculo &&
    corpo.calculo.detalhe &&
    Array.isArray(corpo.calculo.detalhe.faltando)
    ? corpo.calculo.detalhe.faltando
    : null;

  if (viaCalculo) return viaCalculo;

  const viaRaiz = corpo.detalhe && Array.isArray(corpo.detalhe.faltando)
    ? corpo.detalhe.faltando
    : null;

  return viaRaiz || [];
}

/**
 * Abre o banco pelo mesmo caminho da aplicacao.
 * EXCECAO JUSTIFICADA — ver cabecalho.
 */
function abrirBanco() {
  const caminhoBanco = path.resolve(__dirname, '..', 'backend', 'src', 'config', 'banco.js');
  const { obterBanco, fecharBanco } = require(caminhoBanco);
  return { banco: obterBanco(), fecharBanco };
}

/**
 * Conta os elos de um colaborador na cadeia, separando por campo do ajuste.
 *
 * LENTE DO BANCO (v4): e a UNICA fonte que enxerga criacao E cancelamento.
 * A listagem HTTP filtra 'campo = marcacao_criada' por desenho.
 */
function contarElos(banco, colaboradorId) {
  const linha = banco
    .prepare(
      `SELECT SUM(CASE WHEN a.campo = 'marcacao_criada' THEN 1 ELSE 0 END) AS criacao,
              SUM(CASE WHEN a.campo = 'marcacao_cancelada' THEN 1 ELSE 0 END) AS cancelada,
              COUNT(*) AS total
         FROM ajuste_hash h
         JOIN ajuste a ON a.id = h.ajuste_id
        WHERE h.colaborador_id = ?`
    )
    .get(colaboradorId);

  return {
    criacao: linha && linha.criacao ? linha.criacao : 0,
    cancelada: linha && linha.cancelada ? linha.cancelada : 0,
    total: linha && linha.total ? linha.total : 0,
  };
}

const ADMIN = 6;

/** Horarios usados ao lancar as batidas faltantes dos candidatos. */
const HORAS_POR_TIPO = {
  entrada: '08:00',
  saida_almoco: '11:00',
  retorno_almoco: '11:30',
  saida: '14:00',
};

async function main() {
  console.log('\nTeste da cadeia de hash de ajustes\n');

  const hoje = formatarData(new Date());
  // Mes dos CENARIOS do seed (DU-1..DU-4), nao o mes de hoje. Os dois
  // coincidem em dia normal e divergem na virada do mes: rodando em 01/12,
  // DU-1 e 30/11 e os cenarios ficam em novembro, enquanto hoje.slice(0,7)
  // daria 2026-12 — consulta no mes errado, backlog sempre 0.
  const mes = calendario().mes;

  const CEN = calendario();
  const CANDIDATOS = [
    { colaboradorId: 3, nome: 'Carla Menezes Souza', data: CEN.DU2, rotulo: 'DU-2' },
    { colaboradorId: 2, nome: 'Bruno Costa Lima', data: CEN.DU3, rotulo: 'DU-3' },
    { colaboradorId: 4, nome: 'Diego Almeida', data: CEN.DU1, rotulo: 'DU-1' },
  ];

  console.log('Contexto da execucao');
  console.log('  hoje : ' + hoje);
  console.log('  mes  : ' + mes);
  for (const c of CANDIDATOS) {
    console.log('  ' + c.rotulo.padEnd(5) + ' ' + c.nome + ': ' + c.data);
  }

  const { banco, fecharBanco } = abrirBanco();
  const ajusteHash = require('../backend/src/dominio/ajuste-hash.js');

  try {
    // ========================================================================
    // 1. Procurar um candidato com lacuna no ciclo
    // ========================================================================
    console.log('\nProcurar candidato com batida faltando');

    let alvo = null;
    let faltando = [];

    for (const c of CANDIDATOS) {
      const calculo = await pegar(
        '/api/calculo/dia?colaboradorId=' + c.colaboradorId + '&data=' + c.data
      );

      const lista = faltandoDoCalculo(calculo.corpo);

      const status = calculo.corpo && calculo.corpo.calculo
        ? calculo.corpo.calculo.status : '?';

      console.log('  ' + c.nome + ' (' + c.rotulo + '): status=' + status + ', ' +
        (lista.length > 0 ? 'faltando ' + lista.join(', ') : 'ciclo completo'));

      if (lista.length > 0) {
        alvo = c;
        faltando = lista;
        break;
      }
    }

    if (alvo) {
      console.log('\n  ALVO: ' + alvo.nome + ' (' + alvo.rotulo + ') — falta ' +
        faltando.join(', '));
    } else {
      console.log('\n  AVISO: nenhum candidato tem lacuna no ciclo.');
      console.log('  As secoes de criacao e cancelamento serao puladas.');
      console.log('  Para reabrir lacuna, rode: node re-seed.js');
    }

    const colaboradorAlvo = alvo ? alvo.colaboradorId : null;
    const dataAlvo = alvo ? alvo.data : null;

    // ========================================================================
    // 2. Estado inicial da cadeia — LIDO DO BANCO
    // ========================================================================
    console.log('\nEstado inicial da cadeia (banco)');

    let elosAntes = { criacao: 0, cancelada: 0, total: 0 };

    if (!alvo) {
      pular('Estado inicial consultavel', 'sem candidato com lacuna');
    } else {
      elosAntes = contarElos(banco, colaboradorAlvo);

      verificar('Estado inicial consultado no banco', true);

      console.log('  elos do alvo antes — criacao: ' + elosAntes.criacao +
        ', cancelamento: ' + elosAntes.cancelada +
        ', total: ' + elosAntes.total);

      const integraAntes = ajusteHash.verificarCadeia(banco, colaboradorAlvo);

      verificar('Cadeia do alvo integra antes do teste',
        integraAntes.integra === true,
        'integra=' + integraAntes.integra +
        ' quebras=' + integraAntes.quebras.length);
    }

    // ========================================================================
    // 3. Criar ajuste grava elo na cadeia
    // ========================================================================
    console.log('\nCriar ajuste grava elo na cadeia');

    let marcacaoCriada = null;
    let ajusteCriadoId = null;
    let hashCriacao = null;

    if (!alvo) {
      pular('Ajuste aceito (201)', 'sem candidato com lacuna');
      pular('Resposta traz o elo da cadeia', 'sem candidato com lacuna');
      pular('hash_anterior encadeia com o ultimo elo da cadeia', 'sem candidato com lacuna');
      pular('Primeiro elo tem hash_anterior null', 'sem candidato com lacuna');
    } else {
      // EXPECTATIVA VINDA DO BANCO (correcao da v4): o ultimo elo real da
      // cadeia, nao a ultima marcacao_criada da listagem.
      const ultimoAntes = ajusteHash.ultimoElo(banco, colaboradorAlvo);
      const esperadoAnterior = ultimoAntes ? ultimoAntes.hash_atual : null;

      const tipo = faltando[0];

      const criar = await enviar('POST', '/api/triagem/ajuste', {
        colaboradorId: colaboradorAlvo,
        data: dataAlvo,
        tipo,
        hora: HORAS_POR_TIPO[tipo] || '08:00',
        motivo: 'Teste da cadeia de ajustes',
        autorId: ADMIN,
      });

      verificar('Ajuste aceito (201)', criar.status === 201,
        'veio ' + criar.status + ' ' + JSON.stringify(criar.corpo || {}).slice(0, 140));

      marcacaoCriada = criar.corpo && criar.corpo.ajuste
        ? criar.corpo.ajuste.marcacaoId : null;
      ajusteCriadoId = criar.corpo && criar.corpo.ajuste
        ? criar.corpo.ajuste.ajusteId : null;
      hashCriacao = criar.corpo && criar.corpo.cadeia
        ? criar.corpo.cadeia.hashAtual : null;

      verificar('Resposta traz o elo da cadeia',
        typeof hashCriacao === 'string' && hashCriacao.length === 64,
        hashCriacao ? hashCriacao.slice(0, 16) + '...' : 'sem cadeia');

      verificar('hash_anterior encadeia com o ultimo elo da cadeia',
        criar.corpo && criar.corpo.cadeia &&
        criar.corpo.cadeia.hashAnterior === esperadoAnterior,
        criar.corpo && criar.corpo.cadeia
          ? 'veio ' + String(criar.corpo.cadeia.hashAnterior).slice(0, 18) +
            ', esperado ' + String(esperadoAnterior).slice(0, 18)
          : 'sem cadeia');

      if (elosAntes.total === 0) {
        verificar('Primeiro elo tem hash_anterior null',
          criar.corpo && criar.corpo.cadeia &&
          criar.corpo.cadeia.hashAnterior === null,
          criar.corpo && criar.corpo.cadeia
            ? String(criar.corpo.cadeia.hashAnterior) : 'sem cadeia');
      } else {
        console.log('  (o alvo ja tinha ' + elosAntes.total +
          ' elo(s): assercao de primeiro elo nao se aplica)');
      }
    }

    // ========================================================================
    // 4. A cadeia cresceu — CONTADA NO BANCO, e aparece na listagem
    // ========================================================================
    console.log('\nA cadeia cresceu (banco) e aparece na listagem');

    if (!alvo) {
      pular('A cadeia cresceu com o novo ajuste (banco)', 'sem candidato com lacuna');
      pular('O ajuste criado aparece com elo na listagem', 'sem candidato com lacuna');
      pular('O elo do ajuste criado tem o hashAtual devolvido pelo POST',
        'sem candidato com lacuna');
    } else {
      const elosDepois = contarElos(banco, colaboradorAlvo);

      console.log('  elos do alvo depois — criacao: ' + elosDepois.criacao +
        ', cancelamento: ' + elosDepois.cancelada +
        ', total: ' + elosDepois.total);

      verificar('A cadeia cresceu com o novo ajuste (banco)',
        elosDepois.total > elosAntes.total,
        'antes ' + elosAntes.total + ', depois ' + elosDepois.total);

      verificar('O crescimento veio de um elo de CRIACAO',
        elosDepois.criacao > elosAntes.criacao,
        'criacao antes ' + elosAntes.criacao + ', depois ' + elosDepois.criacao);

      // A listagem HTTP: confirma que a TELA ve o ajuste com elo.
      const ajustesDepois = await pegar(
        '/api/triagem/ajustes?mes=' + mes +
        '&incluirCancelados=1&colaboradorId=' + colaboradorAlvo
      );

      const listaDepois = (ajustesDepois.corpo && ajustesDepois.corpo.ajustes) || [];
      const novo = listaDepois.find((a) => a.ajusteId === ajusteCriadoId);

      verificar('O ajuste criado aparece com elo na listagem',
        Boolean(novo && novo.ajusteHashId !== null),
        novo ? 'ajusteHashId ' + novo.ajusteHashId : 'nao encontrado');

      verificar('O elo do ajuste criado tem o hashAtual devolvido pelo POST',
        Boolean(novo) && novo.hashAtual === hashCriacao,
        novo ? String(novo.hashAtual).slice(0, 18) + ' vs ' +
          String(hashCriacao).slice(0, 18) : 'nao encontrado');
    }

    // ========================================================================
    // 5. Cancelar grava NOVO elo, sem apagar o anterior
    // ========================================================================
    console.log('\nCancelar grava novo elo');

    if (!alvo || marcacaoCriada === null) {
      pular('Cancelamento aceito (200)', 'sem ajuste criado nesta execucao');
      pular('Cancelamento traz elo proprio', 'sem ajuste criado nesta execucao');
      pular('Criacao e cancelamento tem hashAtual diferente', 'sem ajuste criado nesta execucao');
      pular('Cancelar acrescentou elo no banco, nao substituiu',
        'sem ajuste criado nesta execucao');
      pular('O elo da criacao continua na cadeia', 'sem ajuste criado nesta execucao');
      pular('Cadeia continua integra apos o cancelamento',
        'sem ajuste criado nesta execucao');
    } else {
      const elosAntesCancelamento = contarElos(banco, colaboradorAlvo);

      const cancelar = await enviar(
        'DELETE',
        '/api/triagem/ajuste?marcacaoId=' + marcacaoCriada +
        '&motivo=' + encodeURIComponent('Teste da cadeia: cancelamento') +
        '&autorId=' + ADMIN
      );

      verificar('Cancelamento aceito (200)', cancelar.status === 200,
        'veio ' + cancelar.status + ' ' + JSON.stringify(cancelar.corpo || {}).slice(0, 140));

      const hashCancelamento = cancelar.corpo && cancelar.corpo.cadeia
        ? cancelar.corpo.cadeia.hashAtual : null;

      verificar('Cancelamento traz elo proprio',
        typeof hashCancelamento === 'string' && hashCancelamento.length === 64,
        hashCancelamento ? 'elo ' +
          (cancelar.corpo.cadeia.eloId || '?') : 'sem cadeia');

      verificar('Criacao e cancelamento tem hashAtual diferente',
        hashCriacao !== null && hashCancelamento !== null &&
        hashCriacao !== hashCancelamento,
        'criacao ' + String(hashCriacao).slice(0, 18) +
        ', cancelamento ' + String(hashCancelamento).slice(0, 18));

      const elosAposCancelamento = contarElos(banco, colaboradorAlvo);

      console.log('  elos apos cancelamento — criacao: ' + elosAposCancelamento.criacao +
        ', cancelamento: ' + elosAposCancelamento.cancelada +
        ', total: ' + elosAposCancelamento.total);

      verificar('Cancelar acrescentou elo no banco, nao substituiu',
        elosAposCancelamento.total === elosAntesCancelamento.total + 1 &&
        elosAposCancelamento.cancelada === elosAntesCancelamento.cancelada + 1,
        'total ' + elosAntesCancelamento.total + ' -> ' +
        elosAposCancelamento.total +
        ' | cancelamento ' + elosAntesCancelamento.cancelada + ' -> ' +
        elosAposCancelamento.cancelada);

      // O elo de criacao continua na base, intocado.
      const eloCriacao = banco
        .prepare('SELECT id, hash_atual FROM ajuste_hash WHERE ajuste_id = ?')
        .get(ajusteCriadoId);

      verificar('O elo da criacao continua na cadeia',
        Boolean(eloCriacao) && eloCriacao.hash_atual === hashCriacao,
        eloCriacao ? 'elo ' + eloCriacao.id : 'nao encontrado');

      const integraApos = ajusteHash.verificarCadeia(banco, colaboradorAlvo);

      verificar('Cadeia continua integra apos o cancelamento',
        integraApos.integra === true,
        'integra=' + integraApos.integra +
        ' quebras=' + integraApos.quebras.length);
    }

    // ========================================================================
    // 6. Adulterar o MOTIVO quebra a verificacao
    //
    // EXCECAO JUSTIFICADA — escrita direta no banco. Ver cabecalho.
    // ========================================================================
    console.log('\nAdulteracao do motivo (acesso direto ao banco)');

    let motivoAlvo = null;
    let motivoOriginal = null;
    let motivoAdulterado = false;

    try {
      const colaboradorAdulteracao = colaboradorAlvo !== null
        ? colaboradorAlvo
        : (banco
            .prepare('SELECT colaborador_id FROM ajuste_hash ORDER BY id LIMIT 1')
            .get() || {}).colaborador_id;

      if (!colaboradorAdulteracao) {
        console.log('  (nenhum elo na cadeia: nada a adulterar)');
        pular('Adulterar o motivo quebra a cadeia', 'sem elos');
        pular('A quebra aponta o ajuste_id correto', 'sem elos');
        pular('O motivo da quebra e hash_atual_divergente', 'sem elos');
      } else {
        motivoAlvo = banco
          .prepare(
            `SELECT h.id AS eloId, h.ajuste_id, a.motivo
               FROM ajuste_hash h
               JOIN ajuste a ON a.id = h.ajuste_id
              WHERE h.colaborador_id = ?
              ORDER BY h.id DESC
              LIMIT 1`
          )
          .get(colaboradorAdulteracao);

        if (!motivoAlvo) {
          console.log('  (colaborador sem elos: nada a adulterar)');
          pular('Adulterar o motivo quebra a cadeia', 'sem elos');
          pular('A quebra aponta o ajuste_id correto', 'sem elos');
          pular('O motivo da quebra e hash_atual_divergente', 'sem elos');
        } else {
          motivoOriginal = motivoAlvo.motivo;

          banco
            .prepare('UPDATE ajuste SET motivo = ? WHERE id = ?')
            .run(motivoOriginal + ' [ADULTERADO]', motivoAlvo.ajuste_id);

          motivoAdulterado = true;

          const r = ajusteHash.verificarCadeia(banco, colaboradorAdulteracao);

          verificar('Adulterar o motivo quebra a cadeia',
            r.integra === false,
            'integra=' + r.integra);

          verificar('A quebra aponta o ajuste_id correto',
            r.quebras.some((q) => q.ajusteId === motivoAlvo.ajuste_id),
            'quebras: ' + r.quebras.map((q) => q.ajusteId).join(', '));

          verificar('O motivo da quebra e hash_atual_divergente',
            r.quebras.some((q) =>
              q.ajusteId === motivoAlvo.ajuste_id && q.motivo === 'hash_atual_divergente'),
            r.quebras.map((q) => q.motivo).join(', '));
        }
      }
    } finally {
      if (motivoAdulterado && motivoAlvo && motivoOriginal !== null) {
        try {
          banco
            .prepare('UPDATE ajuste SET motivo = ? WHERE id = ?')
            .run(motivoOriginal, motivoAlvo.ajuste_id);
        } catch (e) {
          console.error('  ATENCAO: falha ao restaurar o motivo. Rode node re-seed.js.');
          console.error('  ' + e.message);
        }
      }
    }

    // ========================================================================
    // 7. Adulterar o HASH_ANTERIOR quebra a verificacao
    // ========================================================================
    console.log('\nAdulteracao do hash_anterior (acesso direto ao banco)');

    let eloAlvo = null;
    let hashAnteriorOriginal = null;
    let hashAdulterado = false;

    try {
      eloAlvo = banco
        .prepare(
          `SELECT id, ajuste_id, colaborador_id, hash_anterior
             FROM ajuste_hash
            WHERE hash_anterior IS NOT NULL
            ORDER BY id ASC
            LIMIT 1`
        )
        .get();

      if (!eloAlvo) {
        console.log('  (nenhum elo com hash_anterior preenchido: pulado)');
        pular('Adulterar o hash_anterior quebra a cadeia', 'nenhum elo encadeado');
        pular('A quebra aponta o elo adulterado', 'nenhum elo encadeado');
      } else {
        hashAnteriorOriginal = eloAlvo.hash_anterior;

        banco
          .prepare('UPDATE ajuste_hash SET hash_anterior = ? WHERE id = ?')
          .run('f'.repeat(64), eloAlvo.id);

        hashAdulterado = true;

        const r = ajusteHash.verificarCadeia(banco, eloAlvo.colaborador_id);

        verificar('Adulterar o hash_anterior quebra a cadeia',
          r.integra === false,
          'integra=' + r.integra);

        verificar('A quebra aponta o elo adulterado',
          r.quebras.some((q) => q.ajusteId === eloAlvo.ajuste_id),
          'quebras: ' + r.quebras.map((q) => q.ajusteId).join(', '));
      }
    } finally {
      if (hashAdulterado && eloAlvo && hashAnteriorOriginal !== null) {
        try {
          banco
            .prepare('UPDATE ajuste_hash SET hash_anterior = ? WHERE id = ?')
            .run(hashAnteriorOriginal, eloAlvo.id);
        } catch (e) {
          console.error('  ATENCAO: falha ao restaurar o hash_anterior. Rode node re-seed.js.');
          console.error('  ' + e.message);
        }
      }
    }

    // ========================================================================
    // 8. Estado final — todas as cadeias integras apos a restauracao
    // ========================================================================
    console.log('\nEstado final da cadeia');

    const resumo = ajusteHash.verificarTodos(banco);

    verificar('Todas as cadeias integras apos a restauracao',
      resumo.quebradas === 0,
      resumo.integradas + '/' + resumo.total + ' integras, ' +
      resumo.quebradas + ' quebradas');

    verificar('Os seis colaboradores foram verificados',
      resumo.total === 6,
      'veio ' + resumo.total);

    const totalElosBase = resumo.porColaborador.reduce((s, c) => s + c.elos, 0);
    console.log('  total de elos na base: ' + totalElosBase);

    if (alvo) {
      const final = contarElos(banco, colaboradorAlvo);
      console.log('  elos do alvo no fim — criacao: ' + final.criacao +
        ', cancelamento: ' + final.cancelada +
        ', total: ' + final.total);
    }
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