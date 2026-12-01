// ============================================================================
// Registro em evento_auditoria
//
// Trilha tecnica exigida pela Etapa 3 do roadmap: login, login_falha,
// salto_relogio e bloqueio_relogio.
//
// IMPORTANTE: registrar() NUNCA lanca excecao. Uma falha de auditoria
// nao pode derrubar a marcacao de ponto. Se o INSERT falhar, logamos no
// console e seguimos: perder um evento e ruim, perder a marcação e pior.
//
// Dentro de uma transacao, use registrarCom(banco, ...) para reaproveitar
// a conexao aberta. Fora dela, registrar() abre a propria transacao.
// ============================================================================

const { obterBanco, emTransacao } = require('../config/banco.js');

const TIPOS = {
  SALTO_RELOGIO: 'salto_relogio',
  CORRECAO_HORA: 'correcao_hora',
  AUTORIZACAO_ADMIN: 'autorizacao_admin',
  LOGIN: 'login',
  LOGIN_FALHA: 'login_falha',
  LOGOUT: 'logout',
  BLOQUEIO_RELOGIO: 'bloqueio_relogio',
  BACKUP: 'backup',
};

const TIPOS_VALIDOS = new Set(Object.values(TIPOS));

/**
 * Insere um evento usando uma conexao JA aberta.
 * Nao abre transacao: quem chama decide o escopo.
 */
function registrarCom(banco, tipo, detalhe, usuarioId = null) {
  if (!banco) return false;
  if (!TIPOS_VALIDOS.has(tipo)) {
    console.error('[auditoria] tipo invalido: ' + tipo);
    return false;
  }

  let textoDetalhe = null;
  if (detalhe !== null && detalhe !== undefined) {
    textoDetalhe = typeof detalhe === 'string' ? detalhe : JSON.stringify(detalhe);
    // O schema nao tem limite, mas detalhes gigantes nao servem para nada.
    if (textoDetalhe.length > 4000) textoDetalhe = textoDetalhe.slice(0, 4000) + '...';
  }

  try {
    banco
      .prepare(
        `INSERT INTO evento_auditoria (tipo, detalhe, usuario_id)
         VALUES (?, ?, ?)`
      )
      .run(tipo, textoDetalhe, usuarioId || null);
    return true;
  } catch (erro) {
    console.error('[auditoria] falha ao registrar ' + tipo + ': ' + erro.message);
    return false;
  }
}

/**
 * Registra um evento em transacao propria.
 * Use quando NAO houver transacao aberta.
 */
function registrar(tipo, detalhe, usuarioId = null) {
  try {
    return emTransacao((banco) => registrarCom(banco, tipo, detalhe, usuarioId));
  } catch (erro) {
    console.error('[auditoria] falha ao abrir transacao: ' + erro.message);
    return false;
  }
}

/**
 * Conta eventos de um tipo desde um instante (ISO ou texto SQLite).
 * Usado para decidir bloqueio por reincidencia.
 */
function contarDesde(banco, tipo, desdeISO) {
  if (!banco) return 0;
  try {
    const linha = banco
      .prepare(
        `SELECT COUNT(*) AS total
           FROM evento_auditoria
          WHERE tipo = ?
            AND criado_em >= ?`
      )
      .get(tipo, desdeISO);
    return linha ? linha.total : 0;
  } catch (erro) {
    console.error('[auditoria] falha ao contar: ' + erro.message);
    return 0;
  }
}

/**
 * Lista os eventos mais recentes, para a aba de auditoria da Etapa 5.
 */
function listar(banco, { tipo = null, usuarioId = null, limite = 100 } = {}) {
  if (!banco) return [];

  const condicoes = [];
  const parametros = [];

  if (tipo) {
    condicoes.push('tipo = ?');
    parametros.push(tipo);
  }
  if (usuarioId) {
    condicoes.push('usuario_id = ?');
    parametros.push(usuarioId);
  }

  const where = condicoes.length ? 'WHERE ' + condicoes.join(' AND ') : '';
  const teto = Math.min(Math.max(Number(limite) || 100, 1), 500);

  try {
    return banco
      .prepare(
        `SELECT e.id, e.tipo, e.detalhe, e.usuario_id, e.criado_em,
                c.nome AS usuario_nome
           FROM evento_auditoria e
           LEFT JOIN colaborador c ON c.id = e.usuario_id
           ${where}
          ORDER BY e.id DESC
          LIMIT ${teto}`
      )
      .all(...parametros);
  } catch (erro) {
    console.error('[auditoria] falha ao listar: ' + erro.message);
    return [];
  }
}

module.exports = {
  TIPOS,
  TIPOS_VALIDOS,
  registrar,
  registrarCom,
  contarDesde,
  listar,
};