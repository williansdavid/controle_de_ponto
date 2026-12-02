/**
 * Listagem de batidas do periodo, para o administrador conferir e corrigir.
 *
 * POR QUE ESTA ROTA EXISTE (02/12/2026)
 *
 * Pergunta do dono, olhando a tela de marcacao da colaboradora:
 *
 *   "deveria aparecer a marcacao aqui? ou podemos criar uma tela especifica
 *    para o adm ver as marcacoes e ajustar o que parecer normal para o
 *    sistema — nesse caso seria algo considerado normal mas a funcionaria
 *    pode ter batido no horario errado"
 *
 * Ele descreveu o buraco com precisao. Antes desta rota, o administrador NAO
 * tinha onde ver as batidas:
 *
 *   - a tela Registros do menu era so' um grupo (Fechamento, Relatorios,
 *     Ciencia, Auditoria), nao uma tela;
 *   - /api/calculo/periodo devolve o dia CALCULADO (status, minutos), nao as
 *     batidas com id;
 *   - /api/calculo/dia devolve as batidas com id, mas de UM dia e de UM
 *     colaborador — conferir o mes exigiria abrir dia por dia, pessoa por
 *     pessoa;
 *   - /api/triagem/ajustes so' lista o que a triagem CRIOU, nao as batidas
 *     que a pessoa registrou.
 *
 * E sem id da marcacao nao ha como corrigir horario: POST
 * /api/triagem/ajuste-horario exige marcacaoId.
 *
 * O QUE ESTA ROTA ENTREGA
 *
 * Uma linha por batida ATIVA, com o que a tela precisa para mostrar o fato,
 * a correcao e o estado do dia:
 *
 *   id, colaborador, data, tipo, horario_servidor, horario_vigente,
 *   ajustado (e o horario original quando ajustado), criado_em
 *
 * Mais o calculo do dia (status e saldo) repetido em cada linha, porque e'
 * o que explica POR QUE aquela batida interessa: o administrador precisa
 * ver "este dia esta 'ok' com saldo -419" ao lado das quatro batidas.
 *
 * Read-only, como /api/calculo/*: a escrita continua nas rotas de triagem,
 * que ja' tem toda a validacao (ordem do ciclo, periodo fechado, dia ja'
 * decidido, cadeia de hash). Duplicar escrita aqui seria abrir uma segunda
 * porta para o mesmo risco.
 */
'use strict';

const periodo = require('../util/periodo.js');
const calculo = require('../dominio/calculo.js');
const escala = require('../dominio/escala.js');

/** Ordem canonica do ciclo, usada para apresentar as batidas do dia. */
const ORDEM_CICLO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

const SQL_HORARIO_VIGENTE =
  "COALESCE(timestamp_ajustado, timestamp_servidor)";

function horarioDeTexto(timestamp) {
  return timestamp ? String(timestamp).slice(11, 16) : null;
}

/** Inicio da contagem (primeira marcacao ativa), ou null. */
function inicioContagemDe(banco, colaboradorId) {
  const r = banco
    .prepare(
      `SELECT MIN(substr(timestamp_servidor, 1, 10)) AS inicio
         FROM marcacao
        WHERE colaborador_id = ?
          AND cancelada_em IS NULL`
    )
    .get(colaboradorId);
  return r && r.inicio ? r.inicio : null;
}

function registrarRotasBatidas(roteador, obterBancoFn) {
  // Mesmo padrao das outras rotas administrativas: o middleware nasce aqui,
  // a partir do mesmo obterBanco que a rota usa.
  const { exigirSessaoAdmin } = require('../middleware/autenticacao.js');
  const sessaoAdmin = exigirSessaoAdmin(obterBancoFn);

  roteador.get('/api/batidas', sessaoAdmin, async (req, res) => {
    const q = req.query || {};
    const mes = q.mes;

    function erro(status, codigo, mensagem) {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({ ok: false, erro: codigo, mensagem }));
    }

    if (!mes) {
      erro(400, 'DADOS_INVALIDOS', 'Informe mes=YYYY-MM.');
      return;
    }

    const intervalo = periodo.intervaloDoMes(mes);
    if (!intervalo) {
      erro(400, 'DADOS_INVALIDOS', 'Mes deve estar em YYYY-MM, com mes entre 01 e 12.');
      return;
    }

    // Filtros opcionais: colaborador e tipo. O tipo aceita 'sistema', que
    // significa "as que o sistema registrou", em oposicao as lancadas pela
    // triagem — e' o recorte que o dono pediu ("o que parecer normal para o
    // sistema").
    const colaboradorId = q.colaboradorId ? Number(q.colaboradorId) : null;
    const tipo = q.tipo || null;

    if (colaboradorId !== null && (!Number.isInteger(colaboradorId) || colaboradorId <= 0)) {
      erro(400, 'DADOS_INVALIDOS', 'colaboradorId invalido.');
      return;
    }

    try {
      const banco = obterBancoFn();

      const filtroColab = colaboradorId ? 'AND m.colaborador_id = ?' : '';
      const filtroTipo = tipo && ORDEM_CICLO.includes(tipo) ? 'AND m.tipo = ?' : '';

      const params = [intervalo.de, intervalo.ate];
      if (colaboradorId) params.push(colaboradorId);
      if (tipo && ORDEM_CICLO.includes(tipo)) params.push(tipo);

      const linhas = banco
        .prepare(
          `SELECT m.id,
                  m.colaborador_id,
                  c.nome            AS colaborador_nome,
                  c.matricula       AS colaborador_matricula,
                  m.tipo,
                  m.timestamp_servidor,
                  m.timestamp_ajustado,
                  ${SQL_HORARIO_VIGENTE} AS timestamp_vigente,
                  m.motivo_ajuste,
                  m.ajustado_em,
                  m.cancelada_em,
                  m.criado_em
             FROM marcacao m
             JOIN colaborador c ON c.id = m.colaborador_id
            WHERE substr(m.timestamp_servidor, 1, 10) BETWEEN ? AND ?
              AND m.cancelada_em IS NULL
              ${filtroColab}
              ${filtroTipo}
            ORDER BY substr(m.timestamp_servidor, 1, 10) DESC,
                     c.nome ASC,
                     ${SQL_HORARIO_VIGENTE} ASC`
        )
        .all(...params);

      // ---------------------------------------------------------------------
      // Calculo do dia, uma vez por (colaborador, data). Repetido em cada
      // linha de proposito: a tela mostra a batida E o efeito dela juntos.
      // ---------------------------------------------------------------------
      const cacheDia = new Map();
      const cacheInicio = new Map();

      function diaDe(linha) {
        const data = String(linha.timestamp_servidor).slice(0, 10);
        const chave = linha.colaborador_id + '|' + data;
        if (cacheDia.has(chave)) return cacheDia.get(chave);

        if (!cacheInicio.has(linha.colaborador_id)) {
          cacheInicio.set(linha.colaborador_id, inicioContagemDe(banco, linha.colaborador_id));
        }
        const inicioContagem = cacheInicio.get(linha.colaborador_id);

        const resolucao = escala.resolver(banco, linha.colaborador_id, data);
        const marcacoes = banco
          .prepare(
            `SELECT tipo, timestamp_servidor, timestamp_ajustado,
                    ${SQL_HORARIO_VIGENTE} AS timestamp_vigente
               FROM marcacao
              WHERE colaborador_id = ?
                AND substr(timestamp_servidor, 1, 10) = ?
                AND cancelada_em IS NULL
              ORDER BY timestamp_vigente, id`
          )
          .all(linha.colaborador_id, data);

        const statusDia = banco
          .prepare(
            `SELECT status, motivo FROM status_dia
              WHERE colaborador_id = ? AND data = ?`
          )
          .get(linha.colaborador_id, data) || null;

        const resultado = calculo.calcularDia({
          data,
          escala: resolucao.encontrada ? resolucao.escala : null,
          marcacoes,
          statusDia,
          feriado: null,
          inicioContagem,
        });

        const dia = {
          status: resultado.status,
          motivo: resultado.motivo,
          saldo_min: resultado.saldo_min,
          previsto_min: resultado.previsto_min,
          realizado_min: resultado.realizado_min,
          total_batidas: marcacoes.length,
          status_dia: statusDia,
        };
        cacheDia.set(chave, dia);
        return dia;
      }

      const batidas = linhas.map((l) => {
        const dia = diaDe(l);
        const ajustado = Boolean(l.timestamp_ajustado);
        return {
          id: l.id,
          colaboradorId: l.colaborador_id,
          colaboradorNome: l.colaborador_nome,
          colaboradorMatricula: l.colaborador_matricula,
          data: String(l.timestamp_servidor).slice(0, 10),
          tipo: l.tipo,
          horario: horarioDeTexto(l.timestamp_vigente),
          horario_servidor: horarioDeTexto(l.timestamp_servidor),
          ajustado,
          motivo_ajuste: ajustado ? l.motivo_ajuste : null,
          ajustado_em: ajustado ? l.ajustado_em : null,
          criado_em: l.criado_em,
          dia,
        };
      });

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({
        ok: true,
        periodo: { de: intervalo.de, ate: intervalo.ate },
        total: batidas.length,
        batidas,
      }));
    } catch (e) {
      console.error('[batidas] falha:', e && e.message);
      erro(500, 'ERRO_INTERNO', 'Nao foi possivel listar as batidas.');
    }
  });
}

module.exports = { registrarRotasBatidas, ORDEM_CICLO };
