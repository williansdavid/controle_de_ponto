// ============================================================================
// Rotas de auditoria da cadeia de hash de ajustes — Etapa 15 (divida 43)
//
//   GET /api/auditoria/cadeia                        todos os colaboradores
//   GET /api/auditoria/cadeia?colaboradorId=3        um colaborador
//   GET /api/auditoria/cadeia?colaboradorId=3&elos=1 inclui a lista de elos
//
// ---------------------------------------------------------------------------
// POR QUE ESTA ROTA EXISTE (divida 43)
//
// A auditoria da cadeia de ajustes dependia de verificar-cadeia-ajustes.js,
// que abre o banco direto, ou de SQL manual. Quem nao tem acesso ao servidor
// de banco nao consegue auditar nada.
//
// GET /api/triagem/ajustes NAO resolve: a query filtra
// campo='marcacao_criada' por desenho da tela, entao os elos de CANCELAMENTO
// nao aparecem nela. Metade da cadeia fica invisivel.
//
// Esta rota le ajuste_hash — a fonte de verdade — e expoe a cadeia COMPLETA,
// em ordem de id, com o veredito de integridade por colaborador.
//
// ---------------------------------------------------------------------------
// O QUE A ROTA DEVOLVE, E O QUE ELA NAO INVENTA
//
// O veredito de integridade (integra / quebrada, quantos elos, onde quebrou)
// vem de ajusteHash.verificarCadeia(banco, colaboradorId) — a MESMA funcao que
// roda no re-seed e no script de operacao. Nao ha segunda implementacao da
// verificacao: uma segunda seria pior, porque duas verdades sobre o mesmo fato
// divergem no dia em que uma delas for corrigida.
//
// A rota ACRESCENTA o que a funcao nao devolve: a lista de elos com os dados
// do ajuste correspondente, e para cada elo o check de encadeamento que pode
// ser feito por comparacao direta de colunas
//   (hash_anterior deste elo == hash_atual do elo anterior)
// sem recalcular hash. O recalculado continua sendo responsabilidade da
// funcao do dominio.
//
// ---------------------------------------------------------------------------
// POR QUE 'elos=1' E OPCIONAL
//
// Uma cadeia longa — o re-seed gera dezenas de elos ao longo de uma sessao de
// trabalho — produz uma resposta grande. O consumidor que so quer saber SE
// esta integra pede o resumo; quem esta investigando uma quebra pede os elos.
// Padrao: sem elos. O resumo sempre vem.
//
// ---------------------------------------------------------------------------
// POR QUE NAO HA ESCRITA NESTA ROTA
//
// Auditoria e leitura. Nenhum verbo POST/PUT/DELETE. A cadeia nao se corrige
// por HTTP: corrigir uma quebra e investigacao, nao operacao de tela.
// ============================================================================

const ajusteHash = require('../dominio/ajuste-hash.js');
const { obterBanco } = require('../config/banco.js');

const { exigirSessaoAdmin } = require('../middleware/autenticacao.js');
function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(corpo));
}

function erro(res, status, codigo, mensagem, extra = {}) {
  responder(res, status, { ok: false, erro: codigo, mensagem, ...extra });
}

/**
 * Lista os elos de um colaborador em ordem de id, com os dados do ajuste.
 *
 * ORDEM POR id, NAO POR criado_em: criado_em tem resolucao de segundo e tres
 * ajustes reais ja ficaram com o mesmo timestamp. Ordenar por criado_em
 * tornaria a leitura da cadeia arbitraria. Decisao de 12/11/2026.
 */
function lerElos(banco, colaboradorId) {
  return banco
    .prepare(
      `SELECT ah.id            AS elo_id,
              ah.ajuste_id,
              ah.hash_anterior,
              ah.hash_atual,
              ah.criado_em      AS elo_criado_em,
              a.campo,
              a.motivo,
              a.valor_corrigido,
              a.valor_original,
              a.marcacao_id,
              a.autor_id,
              autor.nome        AS autor_nome
         FROM ajuste_hash ah
         JOIN ajuste a      ON a.id = ah.ajuste_id
         LEFT JOIN colaborador autor ON autor.id = a.autor_id
        WHERE ah.colaborador_id = ?
        ORDER BY ah.id`
    )
    .all(colaboradorId);
}

/**
 * Monta o bloco de um colaborador: veredito do dominio + elos decorados.
 *
 * O check de encadeamento por comparacao de colunas e feito aqui; o check de
 * hash_atual recalculado vem do dominio, no array 'quebras'.
 */
function montarCadeia(banco, colaborador, incluirElos) {
  const verificacao = ajusteHash.verificarCadeia(banco, colaborador.id);

  // Mapa ajusteId -> motivo, para marcar o elo exato que o dominio apontou.
  const quebrasPorAjuste = new Map();
  const quebras = Array.isArray(verificacao.quebras) ? verificacao.quebras : [];
  for (const q of quebras) {
    if (q && q.ajusteId !== undefined && q.ajusteId !== null) {
      quebrasPorAjuste.set(Number(q.ajusteId), q.motivo || 'quebra');
    }
  }

  const bloco = {
    colaborador_id: colaborador.id,
    colaborador_nome: colaborador.nome,
    colaborador_matricula: colaborador.matricula,
    integra: verificacao.integra === true,
    elos: typeof verificacao.elos === 'number' ? verificacao.elos : 0,
    quebras: quebras.map((q) => ({
      ajuste_id: q.ajusteId !== undefined ? q.ajusteId : null,
      elo_id: q.eloId !== undefined ? q.eloId : null,
      motivo: q.motivo || 'desconhecido',
      detalhe: q.detalhe !== undefined ? q.detalhe : null,
    })),
  };

  if (!incluirElos) return bloco;

  const linhas = lerElos(banco, colaborador.id);
  let anteriorHashAtual = null;

  bloco.lista_elos = linhas.map((l, indice) => {
    // Encadeamento: o primeiro elo tem hash_anterior NULL; os demais devem
    // declarar exatamente o hash_atual do elo imediatamente anterior.
    const encadeia = indice === 0
      ? l.hash_anterior === null
      : l.hash_anterior === anteriorHashAtual;

    const motivoQuebra = quebrasPorAjuste.get(Number(l.ajuste_id)) || null;

    anteriorHashAtual = l.hash_atual;

    return {
      ordem: indice + 1,
      elo_id: l.elo_id,
      ajuste_id: l.ajuste_id,
      campo: l.campo,
      marcacao_id: l.marcacao_id,
      motivo: l.motivo,
      valor_original: l.valor_original,
      valor_corrigido: l.valor_corrigido,
      autor_id: l.autor_id,
      autor_nome: l.autor_nome || null,
      criado_em: l.elo_criado_em,
      hash_anterior: l.hash_anterior,
      hash_atual: l.hash_atual,
      encadeia_com_anterior: encadeia,
      quebra_apontada_pelo_dominio: motivoQuebra,
      elo_integro: encadeia && motivoQuebra === null,
    };
  });

  return bloco;
}

function registrarRotasAuditoria(roteador, obterBancoFn) {
  const sessaoAdmin = exigirSessaoAdmin(obterBancoFn);

  const pegarBanco = obterBancoFn || obterBanco;

  roteador.get('/api/auditoria/cadeia', sessaoAdmin, async (req, res) => {
    const q = req.query || {};
    const temColaborador = q.colaboradorId !== undefined && q.colaboradorId !== '';
    const incluirElos = q.elos === '1' || q.elos === 'true';

    try {
      const banco = pegarBanco();

      if (temColaborador) {
        const id = Number(q.colaboradorId);

        if (!Number.isInteger(id) || id <= 0) {
          erro(res, 400, 'DADOS_INVALIDOS',
            'colaboradorId deve ser um inteiro positivo.');
          return;
        }

        const colaborador = banco
          .prepare('SELECT id, nome, matricula FROM colaborador WHERE id = ?')
          .get(id);

        if (!colaborador) {
          erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador nao encontrado.');
          return;
        }

        const cadeia = montarCadeia(banco, colaborador, incluirElos);

        responder(res, 200, {
          ok: true,
          escopo: 'colaborador',
          gerado_em: new Date().toISOString(),
          inclui_elos: incluirElos,
          resumo: {
            colaboradores_verificados: 1,
            cadeias_integras: cadeia.integra ? 1 : 0,
            cadeias_quebradas: cadeia.integra ? 0 : 1,
            total_elos: cadeia.elos,
          },
          cadeias: [cadeia],
        });
        return;
      }

      const colaboradores = banco
        .prepare('SELECT id, nome, matricula FROM colaborador ORDER BY id')
        .all();

      const cadeias = colaboradores.map((c) => montarCadeia(banco, c, incluirElos));

      const integras = cadeias.filter((c) => c.integra).length;
      const totalElos = cadeias.reduce((soma, c) => soma + c.elos, 0);

      responder(res, 200, {
        ok: true,
        escopo: 'todos',
        gerado_em: new Date().toISOString(),
        inclui_elos: incluirElos,
        resumo: {
          colaboradores_verificados: cadeias.length,
          cadeias_integras: integras,
          cadeias_quebradas: cadeias.length - integras,
          total_elos: totalElos,
        },
        cadeias,
      });
    } catch (e) {
      console.error('[auditoria:cadeia] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });
}

module.exports = { registrarRotasAuditoria, lerElos, montarCadeia };