// ============================================================================
// Dominio da ciencia do espelho (via assinada) — Etapa 14
//
// DECISAO DE PRODUTO (17/11/2026): a ciencia do espelho e ASSINATURA FISICA na
// via impressa. O sistema NAO captura assinatura eletronica.
//
// POR QUE: nao existe forma de provar criptograficamente uma assinatura em
// papel. Fingir que existe seria pior do que nao ter registro nenhum. O
// sistema registra o que de fato pode provar:
//
//   (a) qual DOCUMENTO foi emitido     -> relatorio_emissao.id + hash_pdf
//   (b) QUEM registrou e QUANDO        -> registrado_por + registrado_em
//   (c) a qual FECHAMENTO se vincula   -> fechamento_periodo_id
//
// O ATO DE ASSINAR E DO MUNDO FISICO. O REGISTRO DO RECEBIMENTO E DO SISTEMA.
//
// ---------------------------------------------------------------------------
// POR QUE O BLOCO DE ASSINATURA NAO IMPRIME O hash_pdf
//
// O hash_pdf e o sha256 do BUFFER FINAL do PDF. O buffer so existe depois de
// desenhado. Imprimir o hash dentro do PDF que gera o hash e circular.
//
// O que a folha imprime e uma identificacao ANTERIOR a geracao: competencia,
// escopo, versao da emissao, versao e hash truncado do FECHAMENTO, e a data.
// Essa combinacao localiza UMA linha em relatorio_emissao; dela chega-se ao
// hash_pdf gravado. A folha assinada e rastreavel sem prometer o impossivel.
//
// ---------------------------------------------------------------------------
// REGRAS DE ESTADO
//
//   pendente   — a folha foi emitida e a via ainda nao voltou ao RH.
//   recebida   — a via assinada foi entregue e registrada.
//   dispensada — o colaborador nao precisou assinar (afastamento, desligamento).
//
// 'recebida' e 'dispensada' EXIGEM registrado_por, no banco (CHECK) e aqui.
// A linha mais perigosa do sistema seria uma via 'recebida' sem ninguem
// identificado como responsavel pelo registro: sem autor, nao prova nada.
//
// ---------------------------------------------------------------------------
// O FECHAMENTO NAO DEPENDE DA CIENCIA
//
// Reafirmacao da decisao de 17/11/2026: o mes esta fechado quando o
// administrador fecha. Criar dependencia da via assinada reabriria o contrato
// da Etapa 12 e travaria o fechamento pela ausencia de um papel.
//
// E registrar o recebimento NAO e escrita no periodo: e ato posterior ao
// fechamento por natureza. Por isso as rotas de ciencia NAO aplicam
// exigirPeriodoAberto.
// ============================================================================

const SITUACOES = ['pendente', 'recebida', 'dispensada'];

const ROTULO_SITUACAO = {
  pendente: 'Pendente',
  recebida: 'Recebida',
  dispensada: 'Dispensada',
};

/** Limite de tamanho da observacao. Guarda texto livre, nao ata. */
const LIMITE_OBSERVACAO = 500;

/**
 * Situacao valida?
 */
function situacaoValida(situacao) {
  return typeof situacao === 'string' && SITUACOES.includes(situacao);
}

/**
 * Rotulo humano da situacao. Cai no proprio valor quando desconhecida.
 */
function rotuloSituacao(situacao) {
  return ROTULO_SITUACAO[situacao] || situacao;
}

/**
 * Normaliza a observacao: trim, string vazia vira null, corta no limite.
 *
 * string vazia NAO e "sem observacao" para o banco: e texto presente e inutil.
 * Normalizar para null deixa a coluna limpa e a leitura honesta.
 */
function normalizarObservacao(observacao) {
  if (observacao === null || observacao === undefined) return null;
  const texto = String(observacao).trim();
  if (texto.length === 0) return null;
  return texto.length > LIMITE_OBSERVACAO
    ? texto.slice(0, LIMITE_OBSERVACAO)
    : texto;
}

/**
 * Valida os dados de um registro de ciencia. Lanca erro com codigo e status,
 * no mesmo padrao das rotas do projeto.
 */
function validarRegistro({ situacao, registradoPor, emissaoId, colaboradorId }) {
  if (!Number.isInteger(Number(emissaoId)) || Number(emissaoId) <= 0) {
    const e = new Error('emissaoId obrigatorio e valido.');
    e.codigo = 'DADOS_INVALIDOS';
    e.status = 400;
    throw e;
  }

  if (!Number.isInteger(Number(colaboradorId)) || Number(colaboradorId) <= 0) {
    const e = new Error('colaboradorId obrigatorio e valido.');
    e.codigo = 'DADOS_INVALIDOS';
    e.status = 400;
    throw e;
  }

  if (!situacaoValida(situacao)) {
    const e = new Error(
      'situacao deve ser uma de: ' + SITUACOES.join(', ') + '.'
    );
    e.codigo = 'SITUACAO_INVALIDA';
    e.status = 400;
    throw e;
  }

  // pendente e o unico estado que nao exige autor: ninguem registrou nada.
  if (situacao !== 'pendente') {
    const autor = Number(registradoPor);
    if (!Number.isInteger(autor) || autor <= 0) {
      const e = new Error(
        'registradoPor obrigatorio para situacao "' + situacao + '".'
      );
      e.codigo = 'AUTOR_OBRIGATORIO';
      e.status = 400;
      throw e;
    }
  }
}

/**
 * Monta as linhas 'pendente' de uma emissao, uma por colaborador.
 *
 * PURO: nao toca banco. Recebe a lista de colaboradores que a emissao cobre e
 * devolve os objetos prontos para insercao.
 *
 * POR QUE UMA LINHA POR COLABORADOR, mesmo na emissao consolidada: cada folha
 * e assinada individualmente. Uma linha unica para o lote nao diria quem
 * entregou a via.
 */
function montarLinhasPendentes(emissaoId, colaboradorIds, fechamentoPeriodoId) {
  const vistos = new Set();
  const linhas = [];

  for (const bruto of colaboradorIds || []) {
    const id = Number(bruto);
    if (!Number.isInteger(id) || id <= 0) continue;
    if (vistos.has(id)) continue;
    vistos.add(id);

    linhas.push({
      relatorio_emissao_id: Number(emissaoId),
      fechamento_periodo_id: fechamentoPeriodoId
        ? Number(fechamentoPeriodoId)
        : null,
      colaborador_id: id,
      situacao: 'pendente',
      observacao: null,
      registrado_por: null,
    });
  }

  return linhas;
}

/**
 * Garante que a emissao tem uma linha de ciencia por colaborador.
 *
 * IDEMPOTENTE: usa INSERT OR IGNORE sobre o UNIQUE (emissao, colaborador).
 * Chamar duas vezes nao cria duplicata nem sobrescreve situacao ja registrada
 * — reemitir um PDF NAO PODE apagar o registro de uma via ja recebida.
 *
 * Recebe o objeto de banco/transacao. Espelha o padrao de
 * ajusteHash.gravarElo(b, ajusteId): persistencia explicita no dominio.
 */
function garantirLinhas(banco, emissaoId, colaboradorIds, fechamentoPeriodoId) {
  const linhas = montarLinhasPendentes(
    emissaoId,
    colaboradorIds,
    fechamentoPeriodoId
  );

  if (linhas.length === 0) return 0;

  const inserir = banco.prepare(
    `INSERT OR IGNORE INTO ciencia_espelho
       (relatorio_emissao_id, fechamento_periodo_id, colaborador_id,
        situacao, observacao, registrado_por)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  let criadas = 0;
  for (const l of linhas) {
    const r = inserir.run(
      l.relatorio_emissao_id,
      l.fechamento_periodo_id,
      l.colaborador_id,
      l.situacao,
      l.observacao,
      l.registrado_por
    );
    if (r && r.changes > 0) criadas++;
  }

  return criadas;
}

/**
 * Le a ciencia de uma emissao, com o nome do colaborador e do autor.
 *
 * Devolve { linhas, resumo } — o resumo conta por situacao, para a tela nao
 * precisar reduzir no cliente.
 */
function consultarPorEmissao(banco, emissaoId) {
  const linhas = banco
    .prepare(
      `SELECT ce.id, ce.relatorio_emissao_id, ce.fechamento_periodo_id,
              ce.colaborador_id, ce.situacao, ce.observacao,
              ce.registrado_por, ce.registrado_em,
              c.nome AS colaborador_nome,
              c.matricula AS colaborador_matricula,
              a.nome AS registrado_por_nome
         FROM ciencia_espelho ce
         JOIN colaborador c ON c.id = ce.colaborador_id
         LEFT JOIN colaborador a ON a.id = ce.registrado_por
        WHERE ce.relatorio_emissao_id = ?
        ORDER BY c.nome`
    )
    .all(emissaoId);

  const resumo = {
    total: linhas.length,
    pendentes: 0,
    recebidas: 0,
    dispensadas: 0,
  };

  for (const l of linhas) {
    if (l.situacao === 'recebida') resumo.recebidas++;
    else if (l.situacao === 'dispensada') resumo.dispensadas++;
    else resumo.pendentes++;
  }

  // "Completa" e o que libera o arquivamento da emissao: nenhuma via pendente.
  resumo.completa = resumo.total > 0 && resumo.pendentes === 0;

  return { linhas, resumo };
}

module.exports = {
  SITUACOES,
  ROTULO_SITUACAO,
  LIMITE_OBSERVACAO,
  situacaoValida,
  rotuloSituacao,
  normalizarObservacao,
  validarRegistro,
  montarLinhasPendentes,
  garantirLinhas,
  consultarPorEmissao,
};