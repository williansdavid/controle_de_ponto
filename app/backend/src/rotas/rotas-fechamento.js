// ============================================================================
// Rotas de fechamento de periodo
//
// POST   /api/fechamento            fecha um mes, gera snapshot e hash
// GET    /api/fechamento/:mes       consulta o fechamento aberto e o snapshot
// DELETE /api/fechamento/:mes       reabre, com motivo obrigatorio
//
// ---------------------------------------------------------------------------
// ETAPA 12 (12/11/2026)
//
// O QUE E "MES FECHADO"
//
// Estado do periodo, nao data do calendario. Uma acao explicita do
// administrador, nunca automatica. Enquanto o mes nao e fechado, tudo que
// sai dele e PARCIAL — e o relatorio (Etapa 13) precisa dizer isso. Quando
// o administrador fecha, o snapshot congela os numeros e a emissao oficial
// passa a ser possivel.
//
// POR QUE NAO E AUTOMATICO POR VIRADA DE MES
//
// O administrador pode precisar lancar batida do mes anterior depois que o
// mes virou — um colaborador que esqueceu de bater no dia 28 e o RH so
// descobriu no dia 3. Fechar automaticamente tornaria essa correcao
// impossivel sem reabertura, num momento em que ninguem sabe que precisa
// reabrir.
//
// ---------------------------------------------------------------------------
// BLOQUEIO DE ESCRITA: ONDE ELE MORA
//
// O bloqueio NAO mora aqui. Mora em rotas-triagem.js, numa funcao
// exportada (exigirPeriodoAberto) que as rotas de escrita chamam. Este
// arquivo so CRIA e REMOVE o estado que faz o bloqueio existir.
//
// A separacao e proposital: fechamento sabe fechar e reabrir; triagem sabe
// recusar escrita em mes fechado. Cada um com seu escopo, sem importacao
// cruzada de regra.
//
// ---------------------------------------------------------------------------
// O QUE O SNAPSHOT GUARDA
//
// Uma linha por colaborador ativo, com os totais do mes calculados por
// calcularPeriodo(). Guarda NUMEROS, nao referencias — se o motor mudar, o
// fechamento de novembro continua dizendo o que dizia em novembro.
//
// Colaborador sem movimento no mes (nunca iniciou contagem) e incluido com
// zeros. Isso e proposital: a ausencia dele no snapshot obrigaria quem le
// a distinguir "nao trabalhou" de "nao existia", e essa distincao nao
// interessa ao relatorio.
//
// ---------------------------------------------------------------------------
// REGRAS DE NEGOCIO
//
//   - Fechar exige backlog de pendencias ZERADO no mes (409 BACKLOG_ABERTO
//     com a contagem). Pendencia aberta e dia sem decisao: fechar
//     congelaria um numero que ainda pode mudar.
//   - Rodar POST num mes ja fechado devolve 409 ja_fechado com a versao
//     vigente. Nao ha "fechar de novo" sem reabrir.
//   - Reabrir exige motivo (400 MOTIVO_OBRIGATORIO).
//   - O snapshot NAO e recalculado ao reabrir. Ele fica la, imutavel, como
//     prova do que foi fechado. O proximo fechamento e uma versao nova.
// ============================================================================
const fechamento = require('../dominio/fechamento.js');
const calculo = require('../dominio/calculo.js');
const escala = require('../dominio/escala.js');
const triagem = require('../dominio/triagem.js');
const periodo = require('../util/periodo.js');
const auditoria = require('../util/auditoria.js');

const { exigirSessaoAdmin } = require('../middleware/autenticacao.js');
/** Status que contam como pendencia aberta. */
const STATUS_PENDENTE = 'pendente';

/**
 * Responde um erro padronizado no envelope do projeto.
 */
function erro(res, status, codigo, mensagem, extras) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(Object.assign({
    ok: false,
    erro: codigo,
    mensagem,
  }, extras || {})));
}

/**
 * Responde sucesso.
 */
function ok(res, status, dados) {
  if (res.headersSent) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(Object.assign({ ok: true }, dados || {})));
}

/**
 * Le o parametro mes, aceitando :mes, query mes ou corpo mes.
 *
 * A rota GET recebe :mes. A POST recebe no corpo. A DELETE recebe :mes.
 */
function lerMes(req) {
  if (req.params && req.params.mes) return String(req.params.mes);
  if (req.query && req.query.mes) return String(req.query.mes);
  if (req.body && req.body.mes) return String(req.body.mes);
  return null;
}

/**
 * Devolve o id de quem esta executando a operacao, lido da SESSAO.
 *
 * A Etapa 10 resolvia o autor por id passado no corpo, porque o projeto nao
 * expunha o colaborador logado universalmente. Isso deixou de valer quando as
 * rotas de fechamento passaram a exigir sessao administrativa: agora existe um
 * mecanismo de identidade, e ele e a sessao. Confiar no corpo ao lado de uma
 * sessao validada apenas reintroduz a possibilidade de falsificar o autor.
 */
function lerAutorId(req) {
  // O AUTOR VEM DA SESSAO, NUNCA DO CORPO OU DA QUERY.
  //
  // Antes esta funcao aceitava req.body.autorId e req.query.autorId, com
  // fallback. Combinado com a ausencia de sessao nas rotas de fechamento,
  // permitia FECHAR UM MES sem nenhum login e gravar outra pessoa como
  // responsavel — testado e reproduzido em 01/12/2026: POST /api/fechamento
  // sem token gravou "Willians David" como fechadoPor.
  //
  // Agora a rota exige sessaoAdmin, e este e o unico autor possivel.
  return req.sessao ? Number(req.sessao.colaboradorId) : NaN;
}

/**
 * Busca o fechamento ABERTO de um mes.
 *
 * ABERTO = reaberto_em IS NULL. Se houver mais de um, o dado esta
 * corrompido e a leitura recusa em vez de pegar o primeiro — pegar o
 * primeiro esconderia a corrupcao.
 */
function fechamentoAberto(banco, mes) {
  const linhas = banco
    .prepare(
      `SELECT id, mes, versao, fechado_em, fechado_por, observacao,
              hash_resumo, reaberto_em, reaberto_por, motivo_reabertura
         FROM fechamento_periodo
        WHERE mes = ? AND reaberto_em IS NULL
        ORDER BY versao DESC`
    )
    .all(mes);

  if (linhas.length > 1) {
    const e = new Error('Mais de um fechamento aberto para ' + mes);
    e.codigo = 'FECHAMENTO_DUPLICADO';
    throw e;
  }

  return linhas[0] || null;
}

/**
 * Ultima versao de fechamento de um mes (aberto ou reaberto).
 */
function ultimaVersao(banco, mes) {
  const linha = banco
    .prepare('SELECT MAX(versao) AS v FROM fechamento_periodo WHERE mes = ?')
    .get(mes);
  return linha && Number.isInteger(linha.v) ? linha.v : 0;
}

/**
 * Conta pendencias abertas no mes, ate ontem.
 *
 * O dia corrente nunca conta (regra do roadmap): ele esta em aberto por
 * definicao e exigir backlog zero com hoje dentro inviabilizaria o
 * fechamento de qualquer mes que contenha o dia de hoje.
 */
function pendenciasAbertasNoMes(banco, mes) {
  const intervalo = periodo.intervaloDoMes(mes);
  if (!intervalo) return null;

  const limite = periodo.ontem();
  const ate = periodo.menorData(intervalo.ate, limite);

  // Mes enteramente no futuro nao tem o que contar.
  if (ate < intervalo.de) {
    return { total: 0, de: intervalo.de, ate: intervalo.ate };
  }

  const lista = triagem.pendenciasDoPeriodo(banco, intervalo.de, ate);
  return { total: lista.length, de: intervalo.de, ate, pendencias: lista };
}

/**
 * Calcula os totais de UM colaborador para o mes inteiro.
 *
 * Usa calcularDia dia a dia. Reaproveita escala.resolver, que e a mesma
 * resolucao que a triagem usa — se divergirem, o snapshot mente.
 *
 * inicioContagem e respeitado: dia anterior a primeira marcacao vira
 * nao_iniciado, e nao falta. E o que impede um colaborador admitido no dia
 * 15 de fechar o mes com 14 faltas.
 */
function totaisDoColaborador(banco, colaboradorId, mes) {
  const intervalo = periodo.intervaloDoMes(mes);
  if (!intervalo) return null;

  const datas = periodo.listarDatas(intervalo.de, intervalo.ate);

  const marcacoesPorDia = new Map();
  const linhas = banco
    .prepare(
      `SELECT tipo, timestamp_servidor
         FROM marcacao
        WHERE colaborador_id = ?
          AND cancelada_em IS NULL
          AND substr(timestamp_servidor, 1, 7) = ?
        ORDER BY timestamp_servidor`
    )
    .all(colaboradorId, mes);

  for (const m of linhas) {
    const dia = m.timestamp_servidor.slice(0, 10);
    if (!marcacoesPorDia.has(dia)) marcacoesPorDia.set(dia, []);
    marcacoesPorDia.get(dia).push(m);
  }

  const decisoes = new Map();
  const statusLinhas = banco
    .prepare(
      `SELECT data, status, motivo, decidido_por, decidido_em
         FROM status_dia
        WHERE colaborador_id = ?
          AND substr(data, 1, 7) = ?`
    )
    .all(colaboradorId, mes);

  for (const s of statusLinhas) {
    decisoes.set(s.data, s);
  }

  const feriados = new Map();
  const feriadoLinhas = banco
    .prepare(
      `SELECT data, descricao, origem FROM feriado
        WHERE substr(data, 1, 7) = ?`
    )
    .all(mes);

  for (const f of feriadoLinhas) {
    feriados.set(f.data, f);
  }

  const inicioContagem = triagem.inicioDeContagemDe(banco, colaboradorId);

  const dias = datas.map((data) => {
    const resolucao = escala.resolver(banco, colaboradorId, data);

    return calculo.calcularDia({
      data,
      escala: resolucao.encontrada ? resolucao.escala : null,
      marcacoes: marcacoesPorDia.get(data) || [],
      statusDia: decisoes.get(data) || null,
      feriado: feriados.get(data) || null,
      inicioContagem,
    });
  });

  const periodoCalculado = calculo.calcularPeriodo(dias);

  return {
    colaboradorId,
    totais: periodoCalculado.totais,
    resultados: periodoCalculado.resultados,
  };
}

/**
 * Le o snapshot de um fechamento, reconstruido para verificacao.
 */
function snapshotDoFechamento(banco, fechamentoId) {
  const fechamentoLinha = banco
    .prepare(
      `SELECT id, mes, versao, hash_resumo, fechado_em, fechado_por,
              observacao, reaberto_em, reaberto_por, motivo_reabertura
         FROM fechamento_periodo
        WHERE id = ?`
    )
    .get(fechamentoId);

  if (!fechamentoLinha) return null;

  const linhas = banco
    .prepare(
      `SELECT colaborador_id, previsto_min, realizado_min, saldo_min,
              dias_ok, dias_pendentes, dias_folga, dias_feriado,
              dias_falta, dias_ajustado, dias_nao_iniciado
         FROM fechamento_snapshot
        WHERE fechamento_id = ?
        ORDER BY colaborador_id`
    )
    .all(fechamentoId);

  const reconstruido = fechamento.montarSnapshotDoBanco({
    mes: fechamentoLinha.mes,
    linhas,
  });

  const verificacao = fechamento.verificarHashResumo(
    reconstruido,
    fechamentoLinha.hash_resumo
  );

  // Nome do autor, resolvido por LEFT JOIN separado para nao inflar o SQL
  // principal. Fechamentos sem autor resolvido aparecem como null — o id
  // continua la para auditoria.
  const autor = banco
    .prepare('SELECT nome FROM colaborador WHERE id = ?')
    .get(fechamentoLinha.fechado_por);

  return {
    fechamento: {
      id: fechamentoLinha.id,
      mes: fechamentoLinha.mes,
      versao: fechamentoLinha.versao,
      fechadoEm: fechamentoLinha.fechado_em,
      fechadoPor: fechamentoLinha.fechado_por,
      fechadoPorNome: autor ? autor.nome : null,
      observacao: fechamentoLinha.observacao,
      hashResumo: fechamentoLinha.hash_resumo,
      reabertoEm: fechamentoLinha.reaberto_em,
      reabertoPor: fechamentoLinha.reaberto_por,
      motivoReabertura: fechamentoLinha.motivo_reabertura,
    },
    snapshot: {
      mes: reconstruido.mes,
      colaboradores: reconstruido.linhas.length,
      totais: reconstruido.totais,
      linhas: reconstruido.linhas,
    },
    integridade: {
      integra: verificacao.integra,
      esperado: verificacao.esperado,
      gravado: verificacao.gravado,
    },
  };
}

// -------------------------------------------------------------------- rotas

function registrarRotasFechamento(roteador, obterBanco) {
  const sessaoAdmin = exigirSessaoAdmin(obterBanco);

  /**
   * POST /api/fechamento
   *
   * corpo: { mes: 'YYYY-MM', autorId: <int>, observacao?: string }
   */
  roteador.post('/api/fechamento', sessaoAdmin, async (req, res) => {
    const banco = obterBanco();

    const mes = lerMes(req);
    if (!periodo.mesValido(mes)) {
      return erro(res, 400, 'MES_INVALIDO', 'Informe um mes valido (YYYY-MM).');
    }

    const autorId = lerAutorId(req);
    if (autorId === null) {
      return erro(res, 400, 'AUTOR_OBRIGATORIO', 'Informe autorId de quem esta fechando.');
    }

    const autor = banco
      .prepare("SELECT id, nome, papel FROM colaborador WHERE id = ? AND ativo = 1")
      .get(autorId);

    if (!autor) {
      return erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador autor nao encontrado.');
    }

    if (autor.papel !== 'admin') {
      return erro(res, 403, 'SEM_PERMISSAO_ADMIN',
        'Apenas administrador pode fechar periodo.');
    }

    // Mes nao pode estar no futuro: nao ha o que fechar.
    const mesAtual = periodo.mesDe(periodo.hoje());
    if (mes > mesAtual) {
      return erro(res, 400, 'MES_FUTURO', 'Nao e possivel fechar um mes futuro.');
    }

    const observacao = typeof req.body.observacao === 'string'
      ? req.body.observacao.trim() || null
      : null;

    try {
      banco.exec('BEGIN IMMEDIATE');

      // Ja fechado?
      const aberto = fechamentoAberto(banco, mes);
      if (aberto) {
        banco.exec('ROLLBACK');
        return erro(res, 409, 'JA_FECHADO',
          'O mes ' + mes + ' ja esta fechado (versao ' + aberto.versao + ').',
          { versao: aberto.versao, fechadoEm: aberto.fechado_em });
      }

      // Backlog zerado?
      const pendencias = pendenciasAbertasNoMes(banco, mes);
      if (pendencias === null) {
        banco.exec('ROLLBACK');
        return erro(res, 400, 'MES_INVALIDO', 'Mes invalido para contagem de pendencias.');
      }

      if (pendencias.total > 0) {
        banco.exec('ROLLBACK');
        return erro(res, 409, 'BACKLOG_ABERTO',
          'Existem ' + pendencias.total + ' pendencia(s) em aberto no mes.',
          {
            total: pendencias.total,
            periodo: { de: pendencias.de, ate: pendencias.ate },
            pendentes: pendencias.pendencias.slice(0, 20).map((p) => ({
              data: p.data,
              colaboradorId: p.colaboradorId,
              colaboradorNome: p.colaboradorNome,
              tipo: p.tipo,
            })),
          });
      }

      // Snapshot — so' quem bate ponto (corrigido em 04/12/2026).
      // O snapshot e' o retrato operacional do mes; administrador nao tem
      // jornada e entraria com totais zerados, inflando a contagem de
      // colaboradores do periodo fechado.
      const colaboradores = banco
        .prepare(
          "SELECT id, nome FROM colaborador " +
          "WHERE ativo = 1 AND papel = 'colaborador' ORDER BY id"
        )
        .all();

      const porColaborador = colaboradores.map((c) => {
        const r = totaisDoColaborador(banco, c.id, mes);
        return {
          colaboradorId: c.id,
          totais: r.totais,
        };
      });

      const snapshot = fechamento.montarSnapshot({ mes, porColaborador });

      const versao = ultimaVersao(banco, mes) + 1;

      const inserirFechamento = banco.prepare(
        `INSERT INTO fechamento_periodo
           (mes, versao, fechado_por, observacao, hash_resumo)
         VALUES (?, ?, ?, ?, ?)`
      );

      const resultadoInsert = inserirFechamento.run(
        mes,
        versao,
        autorId,
        observacao,
        snapshot.hash_resumo
      );

      const fechamentoId = Number(resultadoInsert.lastInsertRowid);

      const inserirSnapshot = banco.prepare(
        `INSERT INTO fechamento_snapshot
           (fechamento_id, colaborador_id, previsto_min, realizado_min,
            saldo_min, dias_ok, dias_pendentes, dias_folga, dias_feriado,
            dias_falta, dias_ajustado, dias_nao_iniciado)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (const l of snapshot.linhas) {
        inserirSnapshot.run(
          fechamentoId,
          l.colaborador_id,
          l.previsto_min,
          l.realizado_min,
          l.saldo_min,
          l.dias_ok,
          l.dias_pendentes,
          l.dias_folga,
          l.dias_feriado,
          l.dias_falta,
          l.dias_ajustado,
          l.dias_nao_iniciado
        );
      }

      auditoria.registrar(banco, {
        tipo: 'fechamento_periodo',
        usuarioId: autorId,
        detalhe: JSON.stringify({
          mes,
          versao,
          colaboradores: snapshot.linhas.length,
          hash_resumo: snapshot.hash_resumo,
        }),
      });

      banco.exec('COMMIT');

      return ok(res, 201, {
        fechamento: {
          id: fechamentoId,
          mes,
          versao,
          fechadoPor: autorId,
          fechadoPorNome: autor.nome,
          observacao,
          hashResumo: snapshot.hash_resumo,
        },
        snapshot: {
          colaboradores: snapshot.linhas.length,
          totais: snapshot.totais,
        },
      });
    } catch (e) {
      try { banco.exec('ROLLBACK'); } catch (_) { /* ja encerrada */ }

      if (e.codigo === 'FECHAMENTO_DUPLICADO') {
        return erro(res, 409, 'JA_FECHADO', e.message);
      }

      console.error('[fechamento-criar] falha:', e);
      return erro(res, 500, 'ERRO_INTERNO', 'Falha ao fechar o periodo.');
    }
  });

  /**
   * GET /api/fechamento/:mes
   *
   * Devolve o fechamento ABERTO do mes, o snapshot e a verificacao de
   * integridade. Se o mes nao esta fechado, devolve estado 'parcial'.
   */
  roteador.get('/api/fechamento/:mes', sessaoAdmin, (req, res) => {
    const banco = obterBanco();

    const mes = lerMes(req);
    if (!periodo.mesValido(mes)) {
      return erro(res, 400, 'MES_INVALIDO', 'Informe um mes valido (YYYY-MM).');
    }

    let aberto;
    try {
      aberto = fechamentoAberto(banco, mes);
    } catch (e) {
      if (e.codigo === 'FECHAMENTO_DUPLICADO') {
        return erro(res, 500, 'FECHAMENTO_DUPLICADO', e.message);
      }
      throw e;
    }

    if (!aberto) {
      // Nao fechado: o mes existe, mas em estado parcial.
      const ultima = banco
        .prepare(
          `SELECT id, versao, fechado_em, reaberto_em, motivo_reabertura
             FROM fechamento_periodo
            WHERE mes = ?
            ORDER BY versao DESC
            LIMIT 1`
        )
        .get(mes);

      return ok(res, 200, {
        mes,
        estado: 'parcial',
        fechamento: null,
        ultimo_fechamento: ultima || null,
      });
    }

    const dados = snapshotDoFechamento(banco, aberto.id);

    if (!dados) {
      return erro(res, 404, 'NAO_ENCONTRADO', 'Fechamento nao encontrado.');
    }

    return ok(res, 200, {
      mes,
      estado: 'consolidado',
      ...dados,
    });
  });

  /**
   * DELETE /api/fechamento/:mes
   *
   * corpo: { motivo: string, autorId: int }
   *
   * Reabre o mes. Nao apaga o fechamento: preenche reaberto_em.
   * O snapshot permanece intacto como prova do que foi fechado.
   */
  roteador.delete('/api/fechamento/:mes', sessaoAdmin, async (req, res) => {
    const banco = obterBanco();

    const mes = lerMes(req);
    if (!periodo.mesValido(mes)) {
      return erro(res, 400, 'MES_INVALIDO', 'Informe um mes valido (YYYY-MM).');
    }

    const autorId = lerAutorId(req);
    if (autorId === null) {
      return erro(res, 400, 'AUTOR_OBRIGATORIO', 'Informe autorId de quem esta reabrindo.');
    }

    const motivo = req.body && typeof req.body.motivo === 'string'
      ? req.body.motivo.trim()
      : '';

    if (motivo.length === 0) {
      return erro(res, 400, 'MOTIVO_OBRIGATORIO',
        'A reabertura exige motivo: ele fica na auditoria com o seu nome.');
    }

    const autor = banco
      .prepare("SELECT id, nome, papel FROM colaborador WHERE id = ? AND ativo = 1")
      .get(autorId);

    if (!autor) {
      return erro(res, 404, 'NAO_ENCONTRADO', 'Colaborador autor nao encontrado.');
    }

    if (autor.papel !== 'admin') {
      return erro(res, 403, 'SEM_PERMISSAO_ADMIN',
        'Apenas administrador pode reabrir periodo.');
    }

    let aberto;
    try {
      aberto = fechamentoAberto(banco, mes);
    } catch (e) {
      if (e.codigo === 'FECHAMENTO_DUPLICADO') {
        return erro(res, 500, 'FECHAMENTO_DUPLICADO', e.message);
      }
      throw e;
    }

    if (!aberto) {
      return erro(res, 409, 'NAO_FECHADO', 'O mes ' + mes + ' nao esta fechado.');
    }

    try {
      banco.exec('BEGIN IMMEDIATE');

      banco
        .prepare(
          `UPDATE fechamento_periodo
              SET reaberto_em = datetime('now', 'localtime'),
                  reaberto_por = ?,
                  motivo_reabertura = ?
            WHERE id = ? AND reaberto_em IS NULL`
        )
        .run(autorId, motivo, aberto.id);

      auditoria.registrar(banco, {
        tipo: 'reabertura_periodo',
        usuarioId: autorId,
        detalhe: JSON.stringify({
          mes,
          versao: aberto.versao,
          motivo,
          hash_resumo: aberto.hash_resumo,
        }),
      });

      banco.exec('COMMIT');

      return ok(res, 200, {
        reaberto: {
          mes,
          versao: aberto.versao,
          reabertoPor: autorId,
          reabertoPorNome: autor.nome,
          motivo,
          hashResumo: aberto.hash_resumo,
        },
      });
    } catch (e) {
      try { banco.exec('ROLLBACK'); } catch (_) { /* ja encerrada */ }
      console.error('[fechamento-reabrir] falha:', e);
      return erro(res, 500, 'ERRO_INTERNO', 'Falha ao reabrir o periodo.');
    }
  });
}

module.exports = {
  registrarRotasFechamento,
  // Exportado para rotas-triagem.js consumir o bloqueio sem duplicar SQL.
  fechamentoAberto,
};