// ============================================================================
// Sessao efemera para marcacao de ponto E sessao administrativa longa
//
// ---------------------------------------------------------------------------
// DOIS TIPOS DE SESSAO, DUAS DURACOES
//
//   ponto — 25 segundos, uso unico, consumida na marcacao
//   admin — 30 minutos, renovavel a cada requisicao valida
//
// ---------------------------------------------------------------------------
// CORRECAO DA ETAPA 8.5 (06/11/2026)
//
// A versao anterior usava uma unica constante VALIDADE_SEGUNDOS para os dois
// tipos. O TIPO_ADMIN existia e o middleware o aceitava, mas a sessao admin
// NASCIA E MORRIA EM 25 SEGUNDOS — nao havia caminho para duracao longa.
//
// Consequencia pratica encontrada na Etapa 8.5: a suite de teste das rotas
// administrativas de escrita nao cabia em 25 segundos, porque cada criacao
// de colaborador exige hashing scrypt. O caminho de sucesso do criterio de
// aceite era impossivel de verificar.
//
// A correcao separa as duracoes por tipo, conforme a DECISAO DE SEGURANCA
// registrada no roadmap desde 05/11/2026:
//
//   Colaborador: 25 segundos, uso unico. O uso e bater ponto em terminal
//                compartilhado; a sessao deve morrer assim que a batida
//                acontece.
//   Administrador: 30 minutos de inatividade, renovavel a cada requisicao
//                valida. Precisa operar dashboard, triagem, cadastro e
//                emissao de PDF sem relogin a cada clique.
//
// ---------------------------------------------------------------------------
// ESQUEMA REAL DA TABELA sessao
//   id             TEXT
//   colaborador_id INTEGER NOT NULL
//   tipo           TEXT NOT NULL DEFAULT 'ponto'
//   criado_em      TEXT NOT NULL DEFAULT datetime('now','localtime')
//   expira_em      TEXT NOT NULL
//
// Datas gravadas no formato do default do schema (YYYY-MM-DD HH:MM:SS, UTC)
// para comparacao de texto ordenada.
// ============================================================================

const crypto = require('node:crypto');

// ------------------------------------------------------------------- duracoes

/** Sessao de ponto: 25 segundos (20 visiveis + 5 de folga de rede).       */
const VALIDADE_PONTO_SEGUNDOS = 25;

/** Sessao administrativa: 30 minutos de inatividade.                      */
const VALIDADE_ADMIN_SEGUNDOS = 30 * 60;

/**
 * Teto absoluto da sessao administrativa, independente de renovacao.
 * Sem isso, uma sessao renovada a cada clique duraria para sempre. 8 horas
 * cobre um turno completo de trabalho e forca nova autenticacao no dia
 * seguinte, o que e o comportamento desejado em terminal compartilhado.
 */
const TETO_ADMIN_SEGUNDOS = 8 * 60 * 60;

const TIPO_PONTO = 'ponto';
const TIPO_ADMIN = 'admin';

/**
 * Compatibilidade: codigo antigo importa VALIDADE_SEGUNDOS esperando a
 * duracao da sessao de ponto. Mantido apontando para o valor correto.
 */
const VALIDADE_SEGUNDOS = VALIDADE_PONTO_SEGUNDOS;

function validadeDoTipo(tipo) {
  return tipo === TIPO_ADMIN ? VALIDADE_ADMIN_SEGUNDOS : VALIDADE_PONTO_SEGUNDOS;
}

// --------------------------------------------------------------------- datas

/**
 * Formata uma data no padrao do SQLite (YYYY-MM-DD HH:MM:SS) em UTC.
 */
function formatarDataSqlite(data) {
  return data.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Converte o texto de data do SQLite para timestamp em ms.
 */
function lerDataSqlite(texto) {
  if (typeof texto !== 'string' || texto.length === 0) return NaN;
  const normalizado = texto.includes('T') ? texto : texto.replace(' ', 'T') + 'Z';
  return new Date(normalizado).getTime();
}

// ------------------------------------------------------------------ criacao

/**
 * Cria uma sessao e devolve o token.
 *
 * A duracao depende do tipo:
 *   ponto -> 25 s
 *   admin -> 30 min
 *
 * Para admin, o teto absoluto de 8 horas e gravado em uma coluna sombra
 * derivada de criado_em. Como a tabela nao tem coluna propria para isso,
 * o teto e verificado em validarSessao comparando criado_em com o TETO.
 */
function criarSessao(banco, colaboradorId, tipo = TIPO_PONTO) {
  if (!banco) throw new Error('Conexao de banco obrigatoria.');
  if (!Number.isInteger(colaboradorId) || colaboradorId <= 0) {
    throw new Error('Colaborador invalido.');
  }
  if (tipo !== TIPO_PONTO && tipo !== TIPO_ADMIN) {
    throw new Error(`Tipo de sessao invalido: ${tipo}`);
  }

  const segundos = validadeDoTipo(tipo);
  const token = crypto.randomBytes(32).toString('hex');
  const expiraEm = formatarDataSqlite(new Date(Date.now() + segundos * 1000));

  banco
    .prepare(
      `INSERT INTO sessao (id, colaborador_id, tipo, expira_em)
       VALUES (?, ?, ?, ?)`
    )
    .run(token, colaboradorId, tipo, expiraEm);

  return { token, expiraEm, validadeSegundos: segundos, tipo };
}

/**
 * Atalho explicito para a sessao administrativa.
 * Existe para que o codigo que cria sessao admin nao precise passar o tipo
 * manualmente e para que a intencao fique legivel na chamada.
 */
function criarSessaoAdmin(banco, colaboradorId) {
  return criarSessao(banco, colaboradorId, TIPO_ADMIN);
}

// ----------------------------------------------------------------- validacao

/**
 * Busca uma sessao valida sem consumi-la.
 *
 * Para admin:
 *   - se expirou, apaga e devolve null
 *   - se passou do teto absoluto (8 h desde criado_em), apaga e devolve null
 *   - caso contrario, RENOVA expira_em para agora + 30 min
 *
 * A renovacao so acontece na validacao, ou seja, quando a requisicao chegou
 * com o token. Sessao ociosa expira naturalmente no prazo.
 */
function validarSessao(banco, token, tipo = TIPO_PONTO) {
  if (!banco || typeof token !== 'string' || token.length === 0) {
    return null;
  }

  const registro = banco
    .prepare(
      `SELECT s.id, s.colaborador_id, s.tipo, s.criado_em, s.expira_em,
              c.nome, c.ativo
         FROM sessao s
         JOIN colaborador c ON c.id = s.colaborador_id
        WHERE s.id = ?`
    )
    .get(token);

  if (!registro) return null;
  if (registro.tipo !== tipo) return null;
  if (registro.ativo !== 1) return null;

  const agora = Date.now();
  const expira = lerDataSqlite(registro.expira_em);
  if (!Number.isFinite(expira) || expira <= agora) {
    banco.prepare('DELETE FROM sessao WHERE id = ?').run(token);
    return null;
  }

  // Teto absoluto: vale apenas para admin
  if (tipo === TIPO_ADMIN) {
    const criado = lerDataSqlite(registro.criado_em);
    if (Number.isFinite(criado) && agora - criado > TETO_ADMIN_SEGUNDOS * 1000) {
      banco.prepare('DELETE FROM sessao WHERE id = ?').run(token);
      return null;
    }

    // Renovacao deslizante
    const novoExpira = formatarDataSqlite(
      new Date(agora + VALIDADE_ADMIN_SEGUNDOS * 1000)
    );
    banco
      .prepare('UPDATE sessao SET expira_em = ? WHERE id = ?')
      .run(novoExpira, token);

    registro.expira_em = novoExpira;
  }

  return registro;
}

// ------------------------------------------------------------------- consumo

/**
 * Consome a sessao. Devolve o registro consumido ou null.
 * O DELETE e o que garante o uso unico.
 *
 * REGRA: sessao de ponto e SEMPRE de uso unico. Sessao admin NAO e consumida
 * por esta funcao — o admin precisa de varias requisicoes seguidas.
 * Chamar consumirSessao com TIPO_ADMIN devolve null de proposito, para que
 * um erro de programacao apareca em vez de derrubar a sessao do administrador
 * no meio do trabalho.
 */
function consumirSessao(banco, token, tipo = TIPO_PONTO) {
  if (tipo === TIPO_ADMIN) {
    // Sessao administrativa nao e consumida. Use validarSessao.
    return null;
  }

  const registro = validarSessao(banco, token, tipo);
  if (!registro) return null;

  const resultado = banco.prepare('DELETE FROM sessao WHERE id = ?').run(token);
  if (resultado.changes !== 1) {
    // Outra requisicao consumiu o token primeiro
    return null;
  }

  return registro;
}

/**
 * Encerra uma sessao explicitamente (logout administrativo).
 * Devolve true quando havia algo para remover.
 */
function encerrarSessao(banco, token) {
  if (!banco || typeof token !== 'string' || token.length === 0) return false;
  const resultado = banco.prepare('DELETE FROM sessao WHERE id = ?').run(token);
  return resultado.changes > 0;
}

/**
 * Remove sessoes vencidas. Usada na manutencao periodica.
 */
function limparSessoesVencidas(banco) {
  if (!banco) return 0;
  const agora = formatarDataSqlite(new Date());
  const resultado = banco
    .prepare('DELETE FROM sessao WHERE expira_em <= ?')
    .run(agora);
  return resultado.changes;
}

/**
 * Conta sessoes ativas.
 */
function contarSessoesAtivas(banco) {
  if (!banco) return 0;
  const agora = formatarDataSqlite(new Date());
  const linha = banco
    .prepare('SELECT COUNT(*) AS total FROM sessao WHERE expira_em > ?')
    .get(agora);
  return linha.total;
}

module.exports = {
  criarSessao,
  criarSessaoAdmin,
  validarSessao,
  consumirSessao,
  encerrarSessao,
  limparSessoesVencidas,
  contarSessoesAtivas,
  formatarDataSqlite,
  lerDataSqlite,
  validadeDoTipo,
  VALIDADE_SEGUNDOS,
  VALIDADE_PONTO_SEGUNDOS,
  VALIDADE_ADMIN_SEGUNDOS,
  TETO_ADMIN_SEGUNDOS,
  TIPO_PONTO,
  TIPO_ADMIN,
};