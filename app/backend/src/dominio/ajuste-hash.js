// ============================================================================
// Dominio da cadeia de hash da trilha de ajustes
//
// Funcao pura para calculo e verificacao. A leitura do banco fica na rota
// e no script de verificacao; aqui so ha hash e comparacao.
//
// ---------------------------------------------------------------------------
// ETAPA 12.1 (12/11/2026) — DIVIDA 37
//
// O PROBLEMA QUE ESTE MODULO RESOLVE
//
// A rota POST /api/triagem/ajuste da Etapa 11 grava a batida em 'marcacao'
// sem preencher hash_atual, hash_anterior nem delta_segundos. A linha entra
// na tabela em qualquer ponto do encadeamento e nao se conecta a nada. A
// batida e calculada normalmente — o motor le 'marcacao' — mas NAO e
// verificavel pela cadeia de hash, que e o mecanismo de integridade do
// sistema. O re-seed verifica toda execucao: "Cadeias integras 6/6". Os
// ajustes ficavam fora dessa conta.
//
// POR QUE CADEIA SEPARADA, E NAO ENCADEAR EM 'marcacao'
//
// Encadear o ajuste na cadeia de marcacoes exigiria recalcular o hash de
// TODOS os registros seguintes do colaborador, porque a cadeia e sequencial
// por timestamp. Ou seja: reescrever historico.
//
// O valor probatorio de uma cadeia esta na imutabilidade. Se o sistema pode
// reescrever o hash de uma marcacao antiga para encaixar um ajuste
// retroativo, a cadeia nao prova nada — e a Etapa 4 teria sido trabalho
// perdido.
//
// SOLUCAO: uma cadeia PROPRIA para a trilha de ajustes. A cadeia original
// de marcacoes permanece intocada e verificavel. A trilha de ajustes ganha
// integridade propria, encadeada entre os ajustes do mesmo colaborador.
//
// ---------------------------------------------------------------------------
// O QUE ENTRA NO HASH, E POR QUE
//
//   ajusteId       — identidade do fato
//   colaboradorId  — de quem e a cadeia
//   campo          — 'marcacao_criada' ou 'marcacao_cancelada'
//   valorCorrigido — o que foi criado ('entrada@2026-11-10 08:00:00')
//   motivo         — por que o administrador agiu
//   autorId        — quem agiu
//   criadoEm       — quando foi registrado
//   hashAnterior   — elo com o ajuste anterior do mesmo colaborador
//
// CAMPO E VALOR CORRIGIDO SAO ESSENCIAIS. Uma criacao e um cancelamento da
// mesma batida diferem APENAS nesses dois campos. Sem eles, os dois fatos
// produziriam o mesmo hash, e a cadeia nao distinguiria "criei" de
// "cancelei". Com eles, cada um tem seu elo e a sequencia e auditavel.
//
// MOTIVO ENTRA NO HASH. Isso significa que corrigir um motivo exige novo
// elo — e nao edicao do elo antigo. E o comportamento desejado: o motivo
// de um ajuste e dado do fato, nao metadado editavel.
//
// ---------------------------------------------------------------------------
// ORDEM DA CADEIA: POR 'id', NAO POR 'criado_em'
//
// O id de 'ajuste' e AUTOINCREMENT, entao a ordem de insercao e a ordem
// cronologica REAL. 'criado_em' usa datetime('now','localtime'), com
// resolucao de segundo — dois ajustes no mesmo segundo empatariam, e a
// verificacao escolheria uma ordem arbitraria entre eles.
//
// CONSEQUENCIA: a verificacao percorre ORDER BY id, e a gravacao consulta
// o ultimo elo com ORDER BY id DESC LIMIT 1. Nunca por timestamp.
//
// ---------------------------------------------------------------------------
// ORIGEM DA CADEIA: hash_anterior NULO
//
// O primeiro ajuste de um colaborador tem hash_anterior = NULL. Nao e
// 'GENESIS' nem string vazia: e NULL, e o banco tem CHECK para isso. NULL
// significa "nao havia elo anterior" sem ambiguidade — string vazia poderia
// ser confundida com hash malformado.
//
// ---------------------------------------------------------------------------
// A CADEIA COMECA AGORA (decisao de produto, 12/11/2026)
//
// Ajustes gravados antes desta etapa NAO entram em ajuste_hash. Nao ha
// backfill. Motivo: hash de fato passado gerado depois nao prova nada sobre
// o fato — e repetiria o erro pelo qual a opcao A foi rejeitada.
//
// EFEITO PRATICO: em desenvolvimento, o re-seed apaga tudo, entao a cadeia
// nasce completa nas execucoes futuras. Em producao, os ajustes anteriores
// a 12.1 aparecem como "pre-cadeia" e a verificacao os ignora — eles nao
// tem elo, e nao ter elo e um estado valido.
// ============================================================================

const crypto = require('node:crypto');

/**
 * Versao do algoritmo de hash.
 *
 * v1: estrutura atual. Se a ordem dos campos mudar ou um campo novo entrar,
 * esta constante sobe — e a verificacao de elos antigos precisa considerar
 * o prefixo.
 */
const VERSAO_ALGORITMO_HASH = 1;

/**
 * Ordem fixa dos campos na serializacao.
 *
 * NUNCA reordenar. Mudar a ordem quebra a verificacao de todo elo ja
 * gravado — o hash antigo deixa de conferir com o novo calculo, e o
 * sistema acusaria adulteracao onde houve apenas refatoracao.
 *
 * Campo novo entra NO FIM, e a versao do algoritmo sobe.
 */
const CAMPOS_HASH = [
  'ajuste_id',
  'colaborador_id',
  'campo',
  'valor_corrigido',
  'motivo',
  'autor_id',
  'criado_em',
];

/**
 * Converte um valor para string estavel, com ausente virando string vazia.
 *
 * POR QUE NAO usar JSON.stringify: a ordem das chaves de um objeto JS nao
 * e garantida pela especificacao, e a serializacao precisa ser reproduzivel
 * em qualquer versao do Node. Concatenacao com '|' e ordem declarada e
 * reproduzivel por construcao — e e a mesma tecnica de ponto.js.
 */
function texto(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor);
}

/**
 * Serializa um registro de ajuste numa string deterministica.
 *
 * entrada: objeto com as chaves de CAMPOS_HASH em snake_case. Aceita tambem
 *          o formato com camelCase, porque a rota trabalha com ele antes de
 *          gravar.
 */
function serializarElo(registro) {
  if (!registro || typeof registro !== 'object') {
    const erro = new Error('Registro de ajuste invalido para hash.');
    erro.codigo = 'REGISTRO_INVALIDO';
    throw erro;
  }

  const mapa = {
    ajuste_id: registro.ajuste_id !== undefined ? registro.ajuste_id : registro.ajusteId,
    colaborador_id: registro.colaborador_id !== undefined
      ? registro.colaborador_id : registro.colaboradorId,
    campo: registro.campo,
    valor_corrigido: registro.valor_corrigido !== undefined
      ? registro.valor_corrigido : registro.valorCorrigido,
    motivo: registro.motivo,
    autor_id: registro.autor_id !== undefined ? registro.autor_id : registro.autorId,
    criado_em: registro.criado_em !== undefined ? registro.criado_em : registro.criadoEm,
  };

  return CAMPOS_HASH.map((c) => texto(mapa[c])).join('|');
}

/**
 * Calcula o hash de um elo.
 *
 * ESTRUTURA (mesma primitiva de ponto.calcularHashEncadeado: sha256, utf8,
 * separador '|'):
 *
 *   v1|sha256(<campos do ajuste>|<hash_anterior ou GENESIS>)
 *
 * POR QUE O PREFIXO 'v1': separa este formato dos hashes de marcacao. Se o
 * algoritmo mudar, o prefixo muda e os elos antigos continuam
 * identificaveis.
 *
 * POR QUE 'GENESIS' E NAO string vazia: o elo de origem precisa de uma
 * entrada distinta de "hash vazio", porque hash vazio e um valor que um
 * bug poderia produzir. 'GENESIS' e um literal que nao aparece naturalmente.
 *
 * entrada: { ajuste, anteriorHash }  onde 'ajuste' e o registro de ajuste
 *          e 'anteriorHash' e o hash_atual do elo anterior (null no primeiro).
 *
 * devolve: string hex de 64 caracteres.
 */
function calcularHashElo({ ajuste, anteriorHash }) {
  const corpo = serializarElo(ajuste);
  const elo = anteriorHash === null || anteriorHash === undefined
    ? 'GENESIS'
    : String(anteriorHash);

  const conteudo = 'v' + VERSAO_ALGORITMO_HASH + '|' + corpo + '|' + elo;
  return crypto.createHash('sha256').update(conteudo, 'utf8').digest('hex');
}

/**
 * Le o ultimo elo de um colaborador.
 *
 * ORDEM POR 'id', NAO POR 'criado_em'. Explicado no cabecalho: id e
 * AUTOINCREMENT, logo e a ordem cronologica real; criado_em empata no
 * mesmo segundo.
 *
 * Devolve o array [hash_atual, ajuste_id] do ultimo elo, ou null se o
 * colaborador nao tem nenhum elo ainda.
 */
function ultimoElo(banco, colaboradorId) {
  const linha = banco
    .prepare(
      `SELECT hash_atual, ajuste_id
         FROM ajuste_hash
        WHERE colaborador_id = ?
        ORDER BY id DESC
        LIMIT 1`
    )
    .get(colaboradorId);

  return linha || null;
}

/**
 * Devolve o hash_anterior que o proximo elo do colaborador deve receber.
 *
 * null quando nao ha elo anterior (origem da cadeia).
 */
function proximoHashAnterior(banco, colaboradorId) {
  const ultimo = ultimoElo(banco, colaboradorId);
  return ultimo ? ultimo.hash_atual : null;
}

/**
 * Grava um novo elo na cadeia do colaborador.
 *
 * USADO DENTRO DE TRANSACAO. A rota chama esta funcao com o 'b' da
 * transacao, nunca com o banco da requisicao — porque o INSERT em
 * ajuste_hash precisa falhar junto com o INSERT em ajuste e o INSERT em
 * marcacao. Se gravar fora da transacao, um ajuste sem elo sobreviveria a
 * um rollback, e a cadeia passaria a ter buraco.
 *
 * ORDEM DE CHAMADA NA ROTA:
 *   1. INSERT marcacao       -> marcacaoId
 *   2. INSERT ajuste         -> ajusteId   (e de onde vem o criado_em)
 *   3. gravarElo(...)                      (esta funcao)
 *   4. auditoria.registrarCom
 *
 * O 'criado_em' precisa vir do banco, nao do relogio da aplicacao: o
 * default do schema e datetime('now','localtime'), e o hash tem de cobrir
 * exatamente o que ficou gravado. Ler o registro depois do INSERT e o
 * caminho seguro.
 *
 * entrada:
 *   banco           — o 'b' da transacao
 *   ajusteId        — id do registro em 'ajuste'
 *
 * devolve: { id, hashAnterior, hashAtual }
 */
function gravarElo(banco, ajusteId) {
  const ajuste = banco
    .prepare(
      `SELECT id, colaborador_id, autor_id, motivo, campo,
              valor_original, valor_corrigido, criado_em
         FROM ajuste
        WHERE id = ?`
    )
    .get(ajusteId);

  if (!ajuste) {
    const erro = new Error('Ajuste nao encontrado para encadear: ' + ajusteId);
    erro.codigo = 'AJUSTE_NAO_ENCONTRADO';
    throw erro;
  }

  const hashAnterior = proximoHashAnterior(banco, ajuste.colaborador_id);

  const hashAtual = calcularHashElo({
    ajuste: {
      ajuste_id: ajuste.id,
      colaborador_id: ajuste.colaborador_id,
      campo: ajuste.campo,
      valor_corrigido: ajuste.valor_corrigido,
      motivo: ajuste.motivo,
      autor_id: ajuste.autor_id,
      criado_em: ajuste.criado_em,
    },
    anteriorHash: hashAnterior,
  });

  const inseriu = banco
    .prepare(
      `INSERT INTO ajuste_hash
         (ajuste_id, colaborador_id, hash_anterior, hash_atual)
       VALUES (?, ?, ?, ?)`
    )
    .run(ajuste.id, ajuste.colaborador_id, hashAnterior, hashAtual);

  return {
    id: Number(inseriu.lastInsertRowid),
    hashAnterior,
    hashAtual,
  };
}

/**
 * Verifica a integridade da cadeia de ajustes de um colaborador.
 *
 * Percorre os elos em ORDER BY id, recalcula cada hash com o hash_anterior
 * que ele mesmo declara, e compara com o hash_atual gravado.
 *
 * A verificação usa o hash_anterior GRAVADO, nao o hash_atual do elo
 * anterior. Isso porque ha duas falhas possiveis:
 *
 *   A) o conteudo do ajuste foi alterado     -> hash recalculado diverge
 *   B) o elo anterior foi removido/adulterado -> o hash_anterior declarado
 *      aponta para um elo que nao existe ou que nao fecha
 *
 * Verificar com o hash gravado pega A. Comparar o hash_anterior do elo N
 * com o hash_atual do elo N-1 pega B. As duas checagens acontecem — A logo
 * depois do calculo, B comparando com o elo anterior ja validado.
 *
 * devolve: { integra, elos, quebras }  onde quebras e um array de
 *          { ajusteId, motivo, esperado, gravado }
 */
function verificarCadeia(banco, colaboradorId) {
  const elos = banco
    .prepare(
      `SELECT h.id, h.ajuste_id, h.colaborador_id, h.hash_anterior,
              h.hash_atual, a.campo, a.valor_corrigido, a.motivo,
              a.autor_id, a.criado_em
         FROM ajuste_hash h
         JOIN ajuste a ON a.id = h.ajuste_id
        WHERE h.colaborador_id = ?
        ORDER BY h.id`
    )
    .all(colaboradorId);

  const quebras = [];
  let hashAnteriorEsperado = null;

  for (const elo of elos) {
    // B) O hash_anterior declarado tem de ser o hash_atual do elo anterior.
    if (elo.hash_anterior !== hashAnteriorEsperado) {
      quebras.push({
        ajusteId: elo.ajuste_id,
        motivo: 'hash_anterior_desconectado',
        esperado: hashAnteriorEsperado,
        gravado: elo.hash_anterior,
      });
    }

    // A) O hash_atual tem de conferir com o conteudo do ajuste.
    const esperado = calcularHashElo({
      ajuste: {
        ajuste_id: elo.ajuste_id,
        colaborador_id: elo.colaborador_id,
        campo: elo.campo,
        valor_corrigido: elo.valor_corrigido,
        motivo: elo.motivo,
        autor_id: elo.autor_id,
        criado_em: elo.criado_em,
      },
      anteriorHash: elo.hash_anterior,
    });

    if (esperado !== elo.hash_atual) {
      quebras.push({
        ajusteId: elo.ajuste_id,
        motivo: 'hash_atual_divergente',
        esperado,
        gravado: elo.hash_atual,
      });
    }

    // Para o proximo elo, o elo esperado e o hash_atual GRAVADO — se o
    // proprio elo esta adulterado, a quebra seguinte aparece no elo N+1,
    // nao aqui.
    hashAnteriorEsperado = elo.hash_atual;
  }

  return {
    integra: quebras.length === 0,
    elos: elos.length,
    quebras,
  };
}

/**
 * Resumo da integridade de todos os colaboradores.
 *
 * Usado pelo re-seed e pelo script verificar-cadeia-ajustes.js.
 *
 * devolve: { total, integras, quebradas, porColaborador: [{colaboradorId,
 *           nome, integra, elos, quebras}] }
 */
function verificarTodos(banco) {
  const colaboradores = banco
    .prepare('SELECT id, nome FROM colaborador ORDER BY id')
    .all();

  const porColaborador = [];
  let integras = 0;
  let quebradas = 0;

  for (const c of colaboradores) {
    const r = verificarCadeia(banco, c.id);

    porColaborador.push({
      colaboradorId: c.id,
      nome: c.nome,
      integra: r.integra,
      elos: r.elos,
      quebras: r.quebras,
    });

    if (r.integra) integras++;
    else quebradas++;
  }

  return {
    total: colaboradores.length,
    integras,
    quebradas,
    porColaborador,
  };
}

/**
 * Conta elos de um colaborador. Usado no resumo do re-seed.
 */
function contarElos(banco, colaboradorId) {
  const linha = banco
    .prepare('SELECT COUNT(*) AS n FROM ajuste_hash WHERE colaborador_id = ?')
    .get(colaboradorId);

  return linha ? linha.n : 0;
}

module.exports = {
  VERSAO_ALGORITMO_HASH,
  CAMPOS_HASH,
  serializarElo,
  calcularHashElo,
  ultimoElo,
  proximoHashAnterior,
  gravarElo,
  verificarCadeia,
  verificarTodos,
  contarElos,
};