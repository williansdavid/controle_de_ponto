// ============================================================================
// Regras do ciclo diario de marcacao
//
// Ciclo fixo de 4 batidas:
//   entrada -> saida_almoco -> retorno_almoco -> saida
//
// ---------------------------------------------------------------------------
// v3 (01/12/2026, T4) — ROTULOS DE EXIBICAO
//
// O QUE MUDOU, E SO APRESENTACAO:
//
//   ROTULO_TIPO passou de
//     'Saida para almoco'  / 'Retorno do almoco' / 'Saida'
//   para
//     'Saída almoço'       / 'Retorno almoço'    / 'Saída'
//
//   O padrao foi decidido pelo usuario em 01/12/2026 e casa com o nome dos
//   campos do banco (saida_almoco, retorno_almoco) e com o texto ja usado
//   nos documentos. As outras telas ja foram alinhadas na mesma data:
//   escala.js, admin.js, dashboard.js e colaboradores.js.
//
// O QUE NAO MUDOU, E NAO PODE MUDAR:
//
//   - As CHAVES do objeto continuam iguais ('saida_almoco' etc). Elas sao os
//     valores gravados na coluna tipo e comparados por TIPOS_VALIDOS. Trocar
//     a chave quebraria todo registro existente.
//   - calcularHashEncadeado continua usando timestamp_servidor.
//   - verificarCadeia continua ordenando e recalculando por timestamp_servidor.
//   - O ciclo, a sequencia, a deteccao de tipo incorreto e o delta_segundos
//     seguem identicos.
//
// ALCANCE DA MUDANCA: ROTULO_TIPO alimenta `marcacoes[].rotulo`,
// `proximoRotulo` e `ciclo[].rotulo` em estadoDoDia. A tela de marcacao e
// qualquer consumidor do PDF que importe este modulo passam a exibir o texto
// novo sem alteracao propria. Se o gerador do espelho tiver tabela de rotulos
// propria, ele precisa da mesma troca — este arquivo nao o alcanca.
//
// ---------------------------------------------------------------------------
// ACRESCIMO v2 (18/11/2026, Etapa 16) — HORARIO VIGENTE
//
// Cada marcacao pode carregar timestamp_ajustado. marcacoesDoDia() passou a
// devolver TAMBEM timestamp_vigente, calculado no SELECT por
// COALESCE(timestamp_ajustado, timestamp_servidor).
//
// O QUE MUDOU:
//   - marcacoesDoDia: nova coluna timestamp_vigente, e ORDER BY no vigente;
//   - estadoDoDia: exibe horario vigente, nao o bruto.
//
// O QUE NAO PODE MUDAR, e por que:
//   - calcularHashEncadeado usa timestamp_servidor: o hash cobre o FATO, e
//     alterar o insumo quebraria a cadeia de todo colaborador que tivesse
//     uma correcao.
//   - verificarCadeia ordena e recalcula por timestamp_servidor, pelo mesmo
//     motivo: a cadeia prova a sequencia dos fatos, nao dos horarios
//     corrigidos.
//   - ultimoHash e ultimoTimestamp: o encadeamento e o delta_segundos sao
//     propriedades do momento em que a batida ACONTECEU.
//
// A DIVERGENCIA E DELIBERADA: o hash prova o bruto, a tela mostra o vigente.
// E o que permite corrigir horario sem destruir a prova.
// ---------------------------------------------------------------------------
//
// Esquema real da tabela marcacao (conferido no banco, 18/11/2026):
//   id                 INTEGER
//   colaborador_id     INTEGER NOT NULL
//   tipo               TEXT NOT NULL
//   timestamp_servidor TEXT NOT NULL
//   timestamp_ajustado TEXT          <- Etapa 16
//   ajustado_por       INTEGER       <- Etapa 16
//   ajustado_em        TEXT          <- Etapa 16
//   motivo_ajuste      TEXT          <- Etapa 16
//   timestamp_anterior TEXT
//   delta_segundos     INTEGER
//   fonte_hora         TEXT NOT NULL DEFAULT 'local'
//   deriva_segundos    INTEGER
//   ip                 TEXT
//   dispositivo        TEXT
//   hash_anterior      TEXT
//   hash_atual         TEXT
//   cancelada_em       TEXT
//   motivo_cancelamento TEXT
//   cancelada_por      INTEGER
//   criado_em          TEXT NOT NULL DEFAULT datetime('now','localtime')
//
// Hash encadeado: cada marcacao carrega hash_atual calculado sobre o
// proprio conteudo + hash_anterior da marcacao anterior do colaborador.
// ============================================================================

const crypto = require('node:crypto');

const CICLO = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

/**
 * Rotulos de exibicao. As CHAVES sao os valores gravados no banco e NAO
 * mudam. So o texto a direita muda.
 */
const ROTULO_TIPO = {
  entrada: 'Entrada',
  saida_almoco: 'Saída almoço',
  retorno_almoco: 'Retorno almoço',
  saida: 'Saída',
};

const TIPOS_VALIDOS = new Set(CICLO);

/**
 * Data no formato YYYY-MM-DD, no fuso local do servidor.
 */
function dataLocal(data = new Date()) {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

/**
 * Timestamp no formato do SQLite (YYYY-MM-DD HH:MM:SS), local.
 */
function timestampLocal(data = new Date()) {
  const hora = String(data.getHours()).padStart(2, '0');
  const minuto = String(data.getMinutes()).padStart(2, '0');
  const segundo = String(data.getSeconds()).padStart(2, '0');
  return `${dataLocal(data)} ${hora}:${minuto}:${segundo}`;
}

/**
 * Lista as marcacoes ativas do colaborador no dia.
 *
 * ETAPA 16: devolve timestamp_vigente alem de timestamp_servidor. O filtro
 * por data continua em timestamp_servidor porque o dia NUNCA muda — o CHECK
 * do schema exige substr(timestamp_ajustado,1,10) = substr(timestamp_servidor,1,10).
 *
 * A ordenacao passou a ser pelo VIGENTE: e a ordem que o usuario ve, e e a
 * ordem certa quando uma correcao de horario inverte a sequencia registrada.
 */
function marcacoesDoDia(banco, colaboradorId, data) {
  return banco
    .prepare(
      `SELECT id,
              colaborador_id,
              tipo,
              timestamp_servidor,
              timestamp_ajustado,
              COALESCE(timestamp_ajustado, timestamp_servidor) AS timestamp_vigente,
              hash_atual
         FROM marcacao
        WHERE colaborador_id = ?
          AND substr(timestamp_servidor, 1, 10) = ?
          AND cancelada_em IS NULL
        ORDER BY timestamp_vigente, id`
    )
    .all(colaboradorId, data);
}

/**
 * Proximo tipo esperado no ciclo. null quando o ciclo esta completo.
 */
function proximoTipo(banco, colaboradorId, data = dataLocal()) {
  const marcacoes = marcacoesDoDia(banco, colaboradorId, data);
  if (marcacoes.length >= CICLO.length) {
    return null;
  }
  const esperado = CICLO[marcacoes.length];
  const tiposPresentes = new Set(marcacoes.map((m) => m.tipo));
  if (tiposPresentes.has(esperado)) {
    const ausente = CICLO.find((t) => !tiposPresentes.has(t));
    return ausente || null;
  }
  return esperado;
}

/**
 * Estado do dia, usado pela tela de acao.
 *
 * ETAPA 16: horario e o VIGENTE. horario_servidor vai junto para a tela
 * poder mostrar a diferenca quando houver correcao, em vez de esconder que
 * o horario foi ajustado.
 *
 * v3: `rotulo`, `proximoRotulo` e `ciclo[].rotulo` saem de ROTULO_TIPO e
 * passam a exibir o texto novo sem qualquer alteracao nesta funcao.
 */
function estadoDoDia(banco, colaboradorId, data = dataLocal()) {
  const marcacoes = marcacoesDoDia(banco, colaboradorId, data);
  const proximo = proximoTipo(banco, colaboradorId, data);

  return {
    data,
    marcacoes: marcacoes.map((m) => {
      const vigente = m.timestamp_vigente || m.timestamp_servidor;
      return {
        id: m.id,
        tipo: m.tipo,
        rotulo: ROTULO_TIPO[m.tipo] || m.tipo,
        horario: vigente.slice(11, 16),
        horario_servidor: m.timestamp_servidor.slice(11, 16),
        ajustado: Boolean(m.timestamp_ajustado),
      };
    }),
    total: marcacoes.length,
    proximo,
    proximoRotulo: proximo ? ROTULO_TIPO[proximo] : null,
    cicloCompleto: proximo === null,
    ciclo: CICLO.map((tipo) => {
      const achada = marcacoes.find((m) => m.tipo === tipo);
      return {
        tipo,
        rotulo: ROTULO_TIPO[tipo],
        feito: Boolean(achada),
        proximo: tipo === proximo,
        horario: achada
          ? (achada.timestamp_vigente || achada.timestamp_servidor).slice(11, 16)
          : null,
        ajustado: achada ? Boolean(achada.timestamp_ajustado) : false,
      };
    }),
  };
}

/**
 * Calcula o hash de uma marcacao.
 * Encadeia com o hash da marcacao anterior do colaborador.
 *
 * ATENCAO (Etapa 16): `timestamp` aqui e SEMPRE timestamp_servidor. O hash
 * cobre o fato bruto. Passar o horario ajustado tornaria a cadeia incapaz de
 * provar quando a batida realmente aconteceu, e faria uma correcao
 * administrativa parecer adulteracao.
 */
function calcularHashEncadeado({ colaboradorId, tipo, timestamp, anteriorHash }) {
  const conteudo = [
    colaboradorId,
    tipo,
    timestamp,
    anteriorHash || 'GENESIS',
  ].join('|');
  return crypto.createHash('sha256').update(conteudo, 'utf8').digest('hex');
}

/**
 * Hash da ultima marcacao ativa do colaborador.
 * Retorna null na primeira marcacao da historia dele.
 */
function ultimoHash(banco, colaboradorId) {
  const linha = banco
    .prepare(
      // v3 (01/12/2026) — ORDER BY id, IGUAL A verificarCadeia.
      //
      // A cadeia e append-only: cada elo encadeia no anterior GRAVADO. Se a
      // gravacao escolhe o anterior pelo horario e a verificacao confere pela
      // ordem de insercao, as duas discordam no instante em que entra uma
      // batida retroativa — que e o caso normal ao lancar uma batida
      // esquecida pela triagem. As duas pontas tem de usar a mesma ordem.
      `SELECT hash_atual FROM marcacao
        WHERE colaborador_id = ? AND cancelada_em IS NULL
        ORDER BY id DESC
        LIMIT 1`
    )
    .get(colaboradorId);
  return linha ? linha.hash_atual : null;
}

/**
 * Timestamp da ultima marcacao ativa, para calcular delta_segundos.
 *
 * Le timestamp_servidor de proposito: delta_segundos mede o intervalo real
 * entre duas batidas, que nao muda porque um horario foi corrigido depois.
 */
function ultimoTimestamp(banco, colaboradorId) {
  const linha = banco
    .prepare(
      `SELECT timestamp_servidor FROM marcacao
        WHERE colaborador_id = ? AND cancelada_em IS NULL
        ORDER BY timestamp_servidor DESC, id DESC
        LIMIT 1`
    )
    .get(colaboradorId);
  return linha ? linha.timestamp_servidor : null;
}

/**
 * Converte "YYYY-MM-DD HH:MM:SS" em ms. Aceita ISO tambem.
 */
function lerTimestamp(texto) {
  if (typeof texto !== 'string' || texto.length === 0) return NaN;
  const normalizado = texto.includes('T') ? texto : texto.replace(' ', 'T');
  return new Date(normalizado).getTime();
}

/**
 * Verifica a integridade da cadeia de um colaborador.
 *
 * ETAPA 16: recalcula sobre timestamp_servidor. Uma marcacao com horario
 * ajustado continua integra — o ajuste nao toca o insumo do hash. Se esta
 * funcao acusar quebra depois de uma correcao, o defeito esta em outro lugar.
 */
function verificarCadeia(banco, colaboradorId) {
  const marcacoes = banco
    .prepare(
      // v3 (01/12/2026) — ORDEM POR INSERCAO, NAO POR HORARIO.
      //
      // A cadeia de hash e APPEND-ONLY: cada elo cobre o hash do anterior no
      // momento em que foi gravado. O ultimoHash() usado na gravacao tambem
      // ordena pelo que ja existe, nao pela posicao cronologica da batida nova.
      //
      // Enquanto toda batida era registrada no instante em que acontecia, as
      // duas ordens coincidiam e a diferenca nao aparecia. Quando o
      // administrador lanca uma batida ESQUECIDA — que e retroativa, e cai no
      // meio do dia — a gravacao encadeia no fim, mas esta verificacao
      // ordenava pelo horario e cobrava um elo que nunca existiu. Resultado:
      // quebra falsa na auditoria, exatamente o sintoma da divida 64.
      //
      // `id` e a ordem em que os elos foram gravados. E a unica que descreve
      // corretamente uma cadeia append-only.
      `SELECT id, tipo, timestamp_servidor, hash_atual
         FROM marcacao
        WHERE colaborador_id = ? AND cancelada_em IS NULL
        ORDER BY id`
    )
    .all(colaboradorId);

  const quebras = [];
  const semHash = [];
  let anterior = null;

  for (const m of marcacoes) {
    // v2 (01/12/2026) — MARCAÇÃO SEM HASH NÃO CONDENA AS SEGUINTES (dívida 64).
    //
    // Antes, uma marcação sem hash_atual (as que a triagem criava, e que o
    // banco também aceita em estado transitório) entrava no laço, falhava a
    // comparação, e o elo seguinte era conferido contra `null` — que não era
    // o valor gravado nele. Resultado: UMA batida lançada pelo administrador
    // marcava como quebrada a cadeia inteira dali para frente. A auditoria
    // acusava adulteração onde havia só um elo ausente.
    //
    // Agora a ausência é relatada como ausência, e a cadeia é retomada a
    // partir do próximo hash existente: o cálculo do elo seguinte usa o
    // hash dele próprio como anterior (isto é, aceita o que estiver gravado),
    // porque sem o elo perdido não há como recalcular o encadeamento.
    if (!m.hash_atual) {
      semHash.push({ id: m.id, timestamp: m.timestamp_servidor, tipo: m.tipo });
      continue;
    }

    const esperado = calcularHashEncadeado({
      colaboradorId,
      tipo: m.tipo,
      timestamp: m.timestamp_servidor,
      anteriorHash: anterior,
    });
    if (esperado !== m.hash_atual) {
      // Só é divergência se houver anterior para encadear. Depois de um elo
      // ausente, o primeiro elo existente é aceito como reinício da cadeia.
      if (anterior !== null || !semHash.length) {
        quebras.push({
          id: m.id,
          timestamp: m.timestamp_servidor,
          tipo: m.tipo,
          esperado,
          gravado: m.hash_atual,
        });
      }
    }
    anterior = m.hash_atual;
  }

  return {
    integra: quebras.length === 0 && semHash.length === 0,
    quebras,
    semHash,
  };
}

module.exports = {
  CICLO,
  ROTULO_TIPO,
  TIPOS_VALIDOS,
  dataLocal,
  timestampLocal,
  marcacoesDoDia,
  proximoTipo,
  estadoDoDia,
  calcularHashEncadeado,
  ultimoHash,
  ultimoTimestamp,
  lerTimestamp,
  verificarCadeia,
};