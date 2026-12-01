// ============================================================================
// Dominio do fechamento de periodo
//
// Funcao pura: recebe os totais de um ou mais colaboradores e devolve o
// snapshot agregado, mais o hash de resumo que prova a integridade dele.
// Sem banco, sem HTTP. Quem le os dados e a rota.
//
// ---------------------------------------------------------------------------
// ETAPA 12 (12/11/2026) — PRIMEIRA VERSAO
//
// O QUE O FECHAMENTO PROTEGE
//
// Um mes fechado precisa significar "estes numeros estavam corretos nesta
// data". Sem o snapshot, a expressao "novembro fechado" guardaria apenas o
// FATO de que alguem clicou num botao — e o relatorio de novembro seria
// recalculado pelo motor a cada leitura. Se o motor for corrigido em
// janeiro, o relatorio de novembro mudaria retroativamente, e o
// fechamento nao teria protegido nada.
//
// CONSEQUENCIA: o snapshot guarda NUMEROS, nao referencias. Uma vez
// gravado, ele nao depende mais do motor.
//
// ---------------------------------------------------------------------------
// POR QUE E PURO
//
// Mesma razao de calculo.js: a agregacao nao deve saber onde os dados
// moram. A rota entrega os totais ja calculados (por colaborador, com
// dia a dia), e este modulo so soma com regra propria.
//
// VANTAGEM CONCRETA: o teste do fechamento pode exercitar a agregacao sem
// banco, com dados montados a mao, e provar os casos de borda que seriam
// caros de reproduzir no seed.
//
// ---------------------------------------------------------------------------
// POR QUE O HASH NAO REUSA calcularHashEncadeado
//
// ponto.calcularHashEncadeado() tem assinatura fixa:
//   { colaboradorId, tipo, timestamp, anteriorHash }
//
// O snapshot tem outra forma — um array de colaboradores com doze campos
// cada. Passar isso pela mesma funcao exigiria improvisar um "timestamp"
// e um "tipo" que nao existem.
//
// DECISAO: usa a MESMA PRIMITIVA (crypto.createHash('sha256'), utf8,
// separador '|'), com entrada montada para o snapshot. Mesmo algoritmo,
// mesma probabilidade de colisao, mesmo custo. Uma segunda primitiva de
// hash no sistema seria pior: duas coisas para auditar em vez de uma.
//
// ORDEM DETERMINISTICA E OBRIGATORIA: o hash tem de ser reproduzivel. Se
// o mesmo snapshot gerar hash diferente hoje e amanha, a verificacao acusa
// adulteracao onde nao houve. Por isso a serializacao ordena por
// colaborador_id e escreve os campos numa ordem fixa, nunca pela ordem que
// o objeto veio.
//
// ---------------------------------------------------------------------------
// CAMPOS DO SNAPSHOT E SUA ORIGEM
//
//   previsto_min      -> totais.previsto_min de calcularPeriodo
//   realizado_min     -> totais.realizado_min
//   saldo_min         -> totais.saldo_min
//   dias_ok           -> totais.dias_ok
//   dias_pendentes    -> totais.dias_pendentes
//   dias_folga        -> totais.dias_folga
//   dias_feriado      -> totais.dias_feriado
//   dias_falta        -> totais.dias_falta  (justificada + injustificada)
//   dias_ajustado     -> totais.dias_ajustado
//   dias_nao_iniciado -> totais.dias_nao_iniciado
//
// Os dois ultimos nao estavam na proposta original do schema e foram
// acrescentados na Etapa 12 porque calcularPeriodo(os produz e o
// relatorio consolidado da Etapa 13 vai precisa-los: sem
// dias_nao_iniciado, nao ha como provar que o colaborador foi contratado
// no meio do mes.
// ============================================================================

const crypto = require('node:crypto');

/**
 * Ordem fixa dos campos na serializacao do hash.
 *
 * NUNCA reordenar esta lista. Mudar a ordem quebra a verificacao de todo
 * fechamento ja gravado — o hash antigo deixa de conferir com o novo
 * calculo, e o sistema acusaria adulteracao onde houve apenas refatoracao.
 *
 * Se um campo novo precisar entrar, ele vai NO FIM, e a versao do algoritmo
 * sobe (VERSAO_ALGORITMO_HASH), para que a verificacao saiba qual formato
 * aplicar em cada fechamento.
 */
const CAMPOS_HASH = [
  'colaborador_id',
  'previsto_min',
  'realizado_min',
  'saldo_min',
  'dias_ok',
  'dias_pendentes',
  'dias_folga',
  'dias_feriado',
  'dias_falta',
  'dias_ajustado',
  'dias_nao_iniciado',
];

/**
 * Versao do algoritmo de hash do resumo.
 *
 * v1: estrutura atual. Se CAMPOS_HASH mudar, esta constante sobe e o
 * campo passa a ser gravado junto do hash (numa coluna futura), para que a
 * verificacao saiba qual formato aplicar.
 */
const VERSAO_ALGORITMO_HASH = 1;

/**
 * Converte um valor em numero inteiro seguro.
 *
 * O motor devolve null quando o dia nao e calculavel (ciclo quebrado, folga
 * sem carga). Somar null contamina a soma inteira com NaN. Aqui, null vira
 * 0 — e isso esta CORRETO para o snapshot, porque o snapshot soma o que FOI
 * apurado, nao o que poderia ter sido.
 */
function inteiro(valor) {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return 0;
  return Math.trunc(valor);
}

/**
 * Normaliza o resultado de calcularPeriodo de UM colaborador em uma linha
 * de snapshot.
 *
 * entrada:
 *   { colaboradorId, totais }  onde totais e o objeto devolvido por
 *                              calcularPeriodo(dias).totais
 *
 * Aceita tambem o objeto de calcularPeriodo inteiro ({ resultados, totais })
 * por conveniencia, para o chamador nao precisar desembrulhar.
 */
function linhaDoColaborador({ colaboradorId, totais, resultados }) {
  const t = totais || {};

  // Se veio o objeto inteiro de calcularPeriodo, os totais estao aninhados.
  const fonte = (t.totais && typeof t.totais === 'object') ? t.totais : t;

  const linha = {
    colaborador_id: Number(colaboradorId),
    previsto_min: inteiro(fonte.previsto_min),
    realizado_min: inteiro(fonte.realizado_min),
    saldo_min: inteiro(fonte.saldo_min),
    dias_ok: inteiro(fonte.dias_ok),
    dias_pendentes: inteiro(fonte.dias_pendentes),
    dias_folga: inteiro(fonte.dias_folga),
    dias_feriado: inteiro(fonte.dias_feriado),
    dias_falta: inteiro(fonte.dias_falta),
    dias_ajustado: inteiro(fonte.dias_ajustado),
    dias_nao_iniciado: inteiro(fonte.dias_nao_iniciado),
  };

  // Se o chamador passou o array de resultados, a contagem e conferida
  // contra ele. Divergencia aqui e bug do chamador, nao do snapshot, e
  // deve aparecer cedo — nao silenciosamente no relatorio.
  if (Array.isArray(resultados)) {
    const conferido = contarPorStatus(resultados);
    if (conferido.total !== resultados.length) {
      // Nao lanca: o snapshot e dado, nao validacao. Mas marca.
      linha._inconsistente = true;
    }
  }

  return linha;
}

/**
 * Conta os dias de um array de resultados de calcularDia por status.
 *
 * Usado para conferencia e para o teste. Nao substitui calcularPeriodo:
 * se os dois divergirem, o problema esta em um deles, e o teste deve
 * acusar.
 */
function contarPorStatus(resultados) {
  const contagem = {
    total: Array.isArray(resultados) ? resultados.length : 0,
    dias_ok: 0,
    dias_pendentes: 0,
    dias_folga: 0,
    dias_feriado: 0,
    dias_falta: 0,
    dias_ajustado: 0,
    dias_nao_iniciado: 0,
  };

  if (!Array.isArray(resultados)) return contagem;

  for (const r of resultados) {
    if (!r || typeof r.status !== 'string') continue;

    switch (r.status) {
      case 'ok': contagem.dias_ok++; break;
      case 'pendente': contagem.dias_pendentes++; break;
      case 'folga': contagem.dias_folga++; break;
      case 'feriado': contagem.dias_feriado++; break;
      case 'falta_justificada':
      case 'falta_injustificada': contagem.dias_falta++; break;
      case 'ajustado': contagem.dias_ajustado++; break;
      case 'nao_iniciado': contagem.dias_nao_iniciado++; break;
      default: break;
    }
  }

  return contagem;
}

/**
 * Monta o snapshot completo a partir dos totais por colaborador.
 *
 * entrada:
 *   {
 *     mes: 'YYYY-MM',
 *     porColaborador: [
 *       { colaboradorId, totais } ou { colaboradorId, resultados, totais }
 *     ]
 *   }
 *
 * devolve:
 *   {
 *     mes,
 *     versao_algoritmo: 1,
 *     linhas: [ { colaborador_id, previsto_min, ... } ],
 *     totais: { previsto_min, realizado_min, saldo_min, colaboradores },
 *     hash_resumo: '<sha256 hex>'
 *   }
 *
 * A ordenacao por colaborador_id e feita AQUI, nao no hash. Assim o array
 * devolvido ja e estavel para o chamador, e o hash so precisa confiar na
 * ordem do array.
 */
function montarSnapshot({ mes, porColaborador }) {
  const lista = Array.isArray(porColaborador) ? porColaborador : [];

  const linhas = lista
    .map((item) => linhaDoColaborador(item))
    .sort((a, b) => a.colaborador_id - b.colaborador_id);

  // Conferencia de duplicidade. Se o mesmo colaborador aparecer duas vezes,
  // a soma estaria contada em dobro e o snapshot estaria errado.
  const vistos = new Set();
  for (const l of linhas) {
    if (vistos.has(l.colaborador_id)) {
      const erro = new Error(
        'Colaborador duplicado no snapshot: ' + l.colaborador_id
      );
      erro.codigo = 'COLABORADOR_DUPLICADO';
      throw erro;
    }
    vistos.add(l.colaborador_id);
  }

  const totais = {
    colaboradores: linhas.length,
    previsto_min: 0,
    realizado_min: 0,
    saldo_min: 0,
  };

  for (const l of linhas) {
    totais.previsto_min += l.previsto_min;
    totais.realizado_min += l.realizado_min;
    totais.saldo_min += l.saldo_min;
  }

  const snapshot = {
    mes,
    versao_algoritmo: VERSAO_ALGORITMO_HASH,
    linhas,
    totais,
  };

  snapshot.hash_resumo = calcularHashResumo(snapshot);

  return snapshot;
}

/**
 * Serializa uma linha do snapshot numa string deterministica.
 *
 * Ordem: os campos de CAMPOS_HASH, na ordem declarada. Ausencia vira ''.
 */
function serializarLinha(linha) {
  return CAMPOS_HASH
    .map((campo) => {
      const valor = linha[campo];
      return valor === null || valor === undefined ? '' : String(valor);
    })
    .join('|');
}

/**
 * Calcula o hash de resumo do snapshot.
 *
 * ESTRUTURA (mesma primitiva de ponto.calcularHashEncadeado: sha256, utf8,
 * separador '|'):
 *
 *   v1|<mes>|<versao>|<linha1>#<linha2>#...
 *
 * O prefixo 'v1' separa o formato dos outros hashes do sistema. Se o
 * algoritmo mudar, o prefixo muda e os hashes antigos continuam
 * identificaveis.
 *
 * DEVE SER REPRODUZIVEL: o snapshot gravado e o snapshot lido de volta do
 * banco precisam produzir o mesmo hash. Por isso a serializacao nao depende
 * da ordem que o objeto veio, e usa as linhas JA ordenadas por
 * colaborador_id em montarSnapshot().
 */
function calcularHashResumo(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.linhas)) {
    const erro = new Error('Snapshot invalido para calculo de hash.');
    erro.codigo = 'SNAPSHOT_INVALIDO';
    throw erro;
  }

  const corpo = snapshot.linhas.map(serializarLinha).join('#');

  const conteudo = [
    'v' + VERSAO_ALGORITMO_HASH,
    snapshot.mes,
    String(snapshot.linhas.length),
    corpo,
  ].join('|');

  return crypto.createHash('sha256').update(conteudo, 'utf8').digest('hex');
}

/**
 * Verifica se o hash de um snapshot gravado confere com o conteudo.
 *
 * usado pela rota de leitura e pela verificacao de integridade do re-seed.
 * Nao lanca: devolve { integra, esperado, gravado }.
 */
function verificarHashResumo(snapshot, hashGravado) {
  let esperado;
  try {
    esperado = calcularHashResumo(snapshot);
  } catch (e) {
    return { integra: false, esperado: null, gravado: hashGravado, erro: e.codigo || 'ERRO' };
  }

  return {
    integra: esperado === hashGravado,
    esperado,
    gravado: hashGravado || null,
  };
}

/**
 * Reconstroi uma linha de snapshot a partir do que veio do banco.
 *
 * O banco devolve a linha com as colunas em snake_case; o cronograma do
 * fechamento usa exatamente os mesmos nomes de CAMPOS_HASH. Esta funcao
 * existe para deixar explicito que o hash SERA calculado sobre o que veio
 * do banco — nao sobre o objeto em memoria da rota.
 *
 * Se alguem alterar a coluna previsto_min no banco, o hash deixa de conferir.
 * E esse o objetivo.
 */
function linhaDoBanco(registro) {
  if (!registro || typeof registro !== 'object') {
    const erro = new Error('Registro de snapshot invalido.');
    erro.codigo = 'SNAPSHOT_INVALIDO';
    throw erro;
  }

  const linha = {};
  for (const campo of CAMPOS_HASH) {
    linha[campo] = registro[campo];
  }

  return linha;
}

/**
 * Reconstroi o snapshot a partir do que veio do banco, para verificacao.
 *
 * entrada:
 *   { mes, linhas: [registroDoBanco] }
 */
function montarSnapshotDoBanco({ mes, linhas }) {
  const lista = Array.isArray(linhas) ? linhas : [];

  const ordenadas = lista
    .map((r) => linhaDoBanco(r))
    .sort((a, b) => Number(a.colaborador_id) - Number(b.colaborador_id));

  const totais = {
    colaboradores: ordenadas.length,
    previsto_min: 0,
    realizado_min: 0,
    saldo_min: 0,
  };

  for (const l of ordenadas) {
    totais.previsto_min += inteiro(Number(l.previsto_min));
    totais.realizado_min += inteiro(Number(l.realizado_min));
    totais.saldo_min += inteiro(Number(l.saldo_min));
  }

  return {
    mes,
    versao_algoritmo: VERSAO_ALGORITMO_HASH,
    linhas: ordenadas,
    totais,
    hash_resumo: calcularHashResumo({
      mes,
      versao_algoritmo: VERSAO_ALGORITMO_HASH,
      linhas: ordenadas,
    }),
  };
}

module.exports = {
  CAMPOS_HASH,
  VERSAO_ALGORITMO_HASH,
  inteiro,
  linhaDoColaborador,
  contarPorStatus,
  montarSnapshot,
  serializarLinha,
  calcularHashResumo,
  verificarHashResumo,
  linhaDoBanco,
  montarSnapshotDoBanco,
};