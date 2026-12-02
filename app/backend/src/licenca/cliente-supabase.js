// ============================================================================
// Cliente de licenca (Supabase)
//
// Consulta o estado da licenca de UM CNPJ e guarda o resultado localmente,
// para o sistema continuar funcionando quando: a internet do cliente cair,
// o Supabase pausar o projeto (plano Free pausa apos 7 dias sem atividade)
// ou a consulta falhar por qualquer motivo.
//
// REGRA INVIOLAVEL — marcacao de ponto NUNCA e' bloqueada.
//   Portaria MTP 671/2021, art. 74, I e IV. O que se bloqueia e' a OPERACAO
//   ADMINISTRATIVA. Este modulo nao toca em rota de marcacao e nao pode
//   tocar: quem decide onde aplicar e' o middleware, nunca este arquivo.
//
// ZERO DEPENDENCIA: usa fetch nativo do Node (>= 22, que o projeto ja exige)
// e node:sqlite.
//
// ---------------------------------------------------------------------------
// ESTADOS DEVOLVIDOS POR consultar()
// ---------------------------------------------------------------------------
//   ok          licenca valida segundo o servidor
//   bloqueado   licenca negada pelo servidor; bloqueia administracao
//   sem_chave   SistemaPonto vazio no INI; trata como bloqueado
//   desconhecido servidor respondeu 0 linhas (CNPJ nao cadastrado)
//   offline     nao conseguiu falar com o servidor; usa o cache
//
// A decisao de bloquear cabe a bloquearAdministracao(estado), que e' uma
// funcao pura e testavel — nao uma condicao espalhada pelo codigo.
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

// ---------------------------------------------------------------------------
// Constantes de tempo
//
// CONSULTA_DIARIA_MS: o plano Free pausa um projeto apos 7 dias de baixa
// atividade. Uma consulta por mes deixaria o projeto pausado na maior parte
// do tempo e TODOS os clientes falhando. Uma por dia mantem o projeto ativo.
//
// TOLERANCIA_MS: quanto tempo o cache serve sem contato com o servidor. 45
// dias cobre ferias, obra, queda de internet prolongada — sem liberar para
// sempre um cliente que cancelou.
// ---------------------------------------------------------------------------
const CONSULTA_DIARIA_MS = 24 * 60 * 60 * 1000;
const TOLERANCIA_MS = 45 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 8000;

// ---------------------------------------------------------------------------
// Normalizacao de CNPJ
//
// Precisa produzir EXATAMENTE o mesmo valor que public.cnpj_normalizar() no
// banco. Se divergir, a consulta devolve 0 linhas e o cliente ve "licenca nao
// encontrada" com o CNPJ correto.
//
// CNPJ alfanumerico: a Receita Federal passou a emitir CNPJ com letras em
// 31/07/2026, formato AA.AAA.AAA/AAAA-DV (so o DV continua numerico). Uma
// normalizacao que remova tudo que nao for digito APAGA as letras e faz dois
// CNPJs distintos cairem no mesmo valor:
//   00.000.000/E08G-12  ->  0000000000812   (colide)
// Por isso: manter 0-9 e A-Z, em MAIUSCULA.
// ---------------------------------------------------------------------------
function normalizarCnpj(texto) {
  return String(texto == null ? '' : texto)
    .replace(/[^0-9A-Za-z]/g, '')
    .toUpperCase();
}

// ---------------------------------------------------------------------------
// Tabela de cache
//
// Fica no MESMO ponto.db, para nao criar um segundo arquivo para o dono
// perder de vista no backup. Criada no boot por garantirTabela().
// ---------------------------------------------------------------------------
function garantirTabela(banco) {
  banco.exec(`
    create table if not exists licenca_cache (
      cnpj          text primary key,
      estado        text not null,
      razao_social  text,
      motivo        text,
      consultado_em text not null,
      origem        text not null
    );
  `);
}

function lerCache(banco, cnpj) {
  const linha = banco
    .prepare('select * from licenca_cache where cnpj = ?')
    .get(normalizarCnpj(cnpj));
  return linha || null;
}

function gravarCache(banco, cnpj, resultado) {
  banco
    .prepare(`
      insert into licenca_cache (cnpj, estado, razao_social, motivo, consultado_em, origem)
      values (?, ?, ?, ?, ?, ?)
      on conflict(cnpj) do update set
        estado = excluded.estado,
        razao_social = excluded.razao_social,
        motivo = excluded.motivo,
        consultado_em = excluded.consultado_em,
        origem = excluded.origem
    `)
    .run(
      normalizarCnpj(cnpj),
      resultado.estado,
      resultado.razaoSocial || null,
      resultado.motivo || null,
      new Date().toISOString(),
      resultado.origem || 'servidor'
    );
}

/**
 * Idade do cache em milissegundos. null quando nao ha cache.
 */
function idadeCacheMs(cache) {
  if (!cache || !cache.consultado_em) return null;
  const t = Date.parse(cache.consultado_em);
  if (!Number.isFinite(t)) return null;
  return Date.now() - t;
}

/**
 * Decide se ja' e' hora de consultar o servidor.
 * Separada para poder ser testada sem rede.
 */
function precisaConsultar(cache, agora = Date.now()) {
  if (!cache) return true;
  const t = Date.parse(cache.consultado_em);
  if (!Number.isFinite(t)) return true;
  return agora - t >= CONSULTA_DIARIA_MS;
}

// ---------------------------------------------------------------------------
// Chamada HTTP
//
// ATENCAO — a chave publicavel do Supabase NAO e' um JWT.
//
// Se ela for enviada em "Authorization: Bearer sb_publishable_...", a
// plataforma tenta interpreta-la como JWT e responde 401 "Invalid JWT".
// A chave vai SOMENTE no header "apikey".
//
// Formato da chamada a funcao no PostgREST:
//   POST /rest/v1/rpc/licenca_ponto
//   {"p_cnpj": "..."}
// Usa POST porque o parametro e' nomeado; GET funcionaria com ?p_cnpj= mas
// deixaria o CNPJ no log de acesso do servidor.
// ---------------------------------------------------------------------------
async function consultarServidor(config) {
  const url = String(config.url).replace(/\/+$/, '') + '/rest/v1/rpc/licenca_ponto';

  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), TIMEOUT_MS);

  try {
    const resposta = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: config.chave,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ p_cnpj: normalizarCnpj(config.cnpj) }),
      signal: controle.signal,
    });

    if (!resposta.ok) {
      const corpo = await resposta.text().catch(() => '');
      return {
        estado: 'offline',
        origem: 'erro_http',
        detalhe: 'HTTP ' + resposta.status + ' ' + corpo.slice(0, 300),
      };
    }

    const linhas = await resposta.json();
    if (!Array.isArray(linhas)) {
      return { estado: 'offline', origem: 'resposta_invalida', detalhe: 'nao e array' };
    }
    if (linhas.length === 0) {
      return { estado: 'desconhecido', origem: 'servidor' };
    }

    const linha = linhas[0];
    return {
      estado: linha.estado === 'ok' ? 'ok' : 'bloqueado',
      razaoSocial: linha.razao_social || null,
      motivo: linha.motivo || null,
      origem: 'servidor',
    };
  } catch (erro) {
    return {
      estado: 'offline',
      origem: 'rede',
      detalhe: erro && erro.message ? erro.message : String(erro),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Consulta completa: servidor quando devido, cache quando possivel.
 *
 * @param {object} banco       conexao node:sqlite
 * @param {object} config      { url, chave, cnpj }
 * @param {object} [opcoes]    { forcar: bool, agora: number, consultar: fn }
 * @returns {Promise<object>}  { estado, origem, razaoSocial, motivo, idadeCacheMs, bloqueia }
 */
async function consultar(banco, config, opcoes = {}) {
  garantirTabela(banco);

  const cnpj = normalizarCnpj(config.cnpj);
  const agora = opcoes.agora || Date.now();
  const consultarFn = opcoes.consultar || consultarServidor;

  // Sem chave configurada nao ha o que consultar: o instalador nao foi
  // liberado. Nao e' falha de rede — nao adianta tentar do cache, porque
  // nunca houve cache de um cliente que nunca falou com o servidor.
  if (!config.url || !config.chave) {
    return { estado: 'sem_chave', origem: 'config', bloqueia: true };
  }

  // CNPJ vazio: nao ha como identificar o cliente.
  if (!cnpj) {
    return { estado: 'desconhecido', origem: 'config', bloqueia: true };
  }

  const cache = lerCache(banco, cnpj);

  if (!opcoes.forcar && !precisaConsultar(cache, agora)) {
    // Dentro da janela de 24h: responde do cache, sem rede.
    const estado = cache.estado;
    return {
      estado,
      origem: 'cache',
      razaoSocial: cache.razao_social,
      motivo: cache.motivo,
      idadeCacheMs: idadeCacheMs(cache),
      bloqueia: bloquearAdministracao(estado),
    };
  }

  // try/catch defensivo: consultarServidor() ja' devolve 'offline' em vez de
  // lancar, mas a funcao pode ser substituida (teste, versao futura com outro
  // transporte). Uma excecao aqui derrubaria a rota inteira por causa de uma
  // consulta de licenca — e licenca indisponivel nunca deve derrubar nada.
  let resultado;
  try {
    resultado = await consultarFn({ ...config, cnpj });
  } catch (erro) {
    resultado = {
      estado: 'offline',
      origem: 'excecao',
      detalhe: erro && erro.message ? erro.message : String(erro),
    };
  }

  if (resultado.estado === 'offline' || resultado.estado === 'desconhecido') {
    // Servidor inacessivel OU CNPJ nao encontrado. Em nenhum dos dois casos
    // se bloqueia por falta de resposta: o sistema nao pode parar porque o
    // fornecedor esta fora do ar.
    //
    // Mas cache vencido tem limite: passados 45 dias sem conseguir falar com
    // o servidor, bloqueia. Sem esse teto, um cliente que parou de pagar
    // ficaria liberado para sempre bastando desligar a internet.
    const idade = idadeCacheMs(cache);
    if (cache && idade !== null && idade <= TOLERANCIA_MS) {
      return {
        estado: cache.estado,
        origem: 'cache_expirado',
        razaoSocial: cache.razao_social,
        motivo: cache.motivo,
        idadeCacheMs: idade,
        detalhe: resultado.detalhe,
        bloqueia: bloquearAdministracao(cache.estado),
      };
    }
    return {
      estado: resultado.estado,
      origem: resultado.origem,
      detalhe: resultado.detalhe,
      idadeCacheMs: idade,
      bloqueia: true,
    };
  }

  gravarCache(banco, cnpj, resultado);

  return {
    estado: resultado.estado,
    origem: resultado.origem,
    razaoSocial: resultado.razaoSocial,
    motivo: resultado.motivo,
    idadeCacheMs: 0,
    bloqueia: bloquearAdministracao(resultado.estado),
  };
}

// ---------------------------------------------------------------------------
// DECISAO — funcao pura, sem I/O
//
// Este e' o unico lugar do sistema que diz se a administracao para. Tudo o
// que decide bloqueio passa por aqui, entao mudar a regra e' mudar este
// switch — e o teste unitario cobre a lista inteira sem precisar de banco
// nem de rede.
//
// 'ok'         libera
// 'offline'    libera (servidor fora do ar nao e' divida do cliente)
// os demais    bloqueia a administracao; a marcacao de ponto continua
// ---------------------------------------------------------------------------
function bloquearAdministracao(estado) {
  switch (estado) {
    case 'ok':
      return false;
    case 'offline':
      return false;
    case 'bloqueado':
    case 'sem_chave':
    case 'desconhecido':
      return true;
    default:
      // Estado desconhecido: falha fechada. Bloquear a administracao e'
      // reversivel; liberar sem saber nao e'.
      return true;
  }
}

// ---------------------------------------------------------------------------
// Mensagem para a tela do administrador
//
// Em portugues, dita para quem precisa resolver: o dono do sistema do
// cliente. Cada estado tem uma acao diferente a tomar, entao a mensagem
// precisa dizer QUAL.
// ---------------------------------------------------------------------------
function mensagemEstado(resultado) {
  switch (resultado.estado) {
    case 'ok':
      return 'Licenca em dia.';
    case 'bloqueado':
      return (
        'A licenca deste sistema esta bloqueada' +
        (resultado.motivo ? ': ' + resultado.motivo : '.') +
        ' A marcacao de ponto continua funcionando normalmente; apenas as telas de administracao ficam indisponiveis.'
      );
    case 'sem_chave':
      return 'Este sistema ainda nao foi ativado. Procure o fornecedor do sistema para receber o codigo de liberacao. A marcacao de ponto continua funcionando.';
    case 'desconhecido':
      return 'Nao encontramos a licenca para o CNPJ ' + (resultado.cnpj || 'informado') + '. Confira o CNPJ cadastrado na instalacao; se estiver correto, procure o fornecedor.';
    case 'offline':
      return 'Nao foi possivel confirmar a licenca agora (sem conexao com o servidor). O sistema continua funcionando.';
    default:
      return 'Estado de licenca nao reconhecido.';
  }
}

module.exports = {
  CONSULTA_DIARIA_MS,
  TOLERANCIA_MS,
  garantirTabela,
  normalizarCnpj,
  precisaConsultar,
  consultar,
  consultarServidor,
  bloquearAdministracao,
  mensagemEstado,
  lerCache,
};
