// ============================================================================
// Rotas do gerador de espelho de ponto em PDF e da ciencia (via assinada)
//
// POST /api/relatorio/gerar           { mes, escopo, colaboradorId?, colaboradores?, emitidoPor }
// GET  /api/relatorio/lista           ?mes=YYYY-MM[&escopo=]
// GET  /api/relatorio/:id             metadados de uma emissao
// GET  /api/relatorio/:id/pdf         download do arquivo
// GET  /api/relatorio/:id/ciencia     vias assinadas da emissao + estado do periodo
// POST /api/relatorio/:id/ciencia     registra a via de UM colaborador
//
// ---------------------------------------------------------------------------
// v4 (17/11/2026) — CIENCIA DO ESPELHO (ETAPA 14)
//
// TRES MUDANCAS:
//
// 1. A GERACAO PASSA `identificacao` AO PDF
//
//    O PDF imprime no cabecalho de cada folha: emissao, escopo, versao do
//    fechamento, hash truncado do fechamento e data. Sem isso, a via assinada
//    nao se vincula a documento nenhum (decisao de produto de 17/11/2026).
//
//    O QUE NAO E IMPRESSO: o hash_pdf. Ele e o sha256 do BUFFER FINAL, e o
//    buffer so existe depois de desenhado — imprimir seria circular. A folha
//    imprime a identificacao ANTERIOR a geracao; o hash_pdf fica gravado em
//    relatorio_emissao e e conferido no download.
//
// 2. A EMISSAO CRIA AS LINHAS DE CIENCIA
//
//    Na MESMA transacao do INSERT em relatorio_emissao, ciencia.garantirLinhas
//    cria uma linha 'pendente' por colaborador incluido, vinculada a emissao e
//    ao fechamento vigente. E idempotente (INSERT OR IGNORE), entao reemitir
//    nao duplica nem apaga situacao ja registrada.
//
//    POR QUE NA MESMA TRANSACAO: emissao gravada sem linhas de ciencia deixaria
//    um PDF impresso sem registro de quem deve assinar. Mesmo principio da
//    Etapa 12.1, onde o elo de hash entra na transacao do ajuste.
//
// 3. ROTAS DE CIENCIA
//
//    GET  /api/relatorio/:id/ciencia  — lista as vias com resumo por situacao e
//         devolve estado_atual_do_periodo, versao_fechamento e hash_pdf na
//         MESMA resposta. Isso FECHA A DIVIDA 46: o frontend deixa de precisar
//         de duas requisicoes para saber estado + versao + hash oficial.
//
//    POST /api/relatorio/:id/ciencia  — registra a via de UM colaborador.
//         Corpo: { colaboradorId, situacao, observacao?, registradoPor }
//
//         DECISAO (17/11/2026, adotada por ausencia de resposta): uma via por
//         vez. Cada folha e assinada individualmente; as vias chegam ao RH em
//         ordem imprevisivel, e um endpoint de lote obrigaria a esperar a
//         ultima para registrar a primeira.
//
//         DECISAO: so papel='admin' registra. E ato de RH, e o autor fica
//         gravado em registrado_por — exigido por CHECK no banco para toda
//         situacao diferente de 'pendente'.
//
//    TRANSICOES PERMITIDAS (o que o banco nao expressa, a rota expressa):
//      pendente   -> recebida      aceito
//      pendente   -> dispensada    aceito
//      X          -> X             aceito, idempotente (200 'ja registrado')
//      recebida   -> dispensada    aceito (correcao de fato), com auditoria
//      dispensada -> recebida      aceito (correcao de fato), com auditoria
//      X          -> pendente      RECUSADO 409 CIENCIA_JA_REGISTRADA
//
//    POR QUE NAO VOLTAR A 'pendente': neste projeto nada se apaga. 'pendente'
//    significa "ninguem registrou nada ainda"; voltar a ele apagaria o fato de
//    que alguem registrou. Corrigir uma situacao e mudar para outra situacao
//    registrada, nunca desfazer.
//
//    PERIODO_FECHADO NAO SE APLICA: registrar o recebimento da via e ato
//    POSTERIOR ao fechamento por natureza. Aplicar exigirPeriodoAberto aqui
//    impediria o uso normal do sistema. Decisao H de 17/11/2026.
//
// ---------------------------------------------------------------------------
// v3 (12/11/2026) — TRES CORRECOES
//
// 1. CONSUMO DUPLO DO STREAM (a que travava o POST /gerar). A rota chamava
//    lerCorpo(req) sobre um stream que o roteador JA tinha consumido para
//    preencher req.body. A Promise nunca resolvia, a rota nunca respondia e o
//    cliente ficava pendurado ate o timeout. Corrigido com req.body.
//
// 2. ESTADO VEM DO FECHAMENTO, NAO DO BACKLOG. Mes fechado -> 'oficial';
//    qualquer outro caso -> 'parcial'. Backlog zerado NAO torna o documento
//    oficial: oficialidade e ato administrativo (decisao A, 12/11/2026).
//
// 3. COLISAO DE OFICIAL TRATADA (era 500). 409 JA_EMITIDO_OFICIAL checado
//    ANTES de gerar o PDF, em vez de estourar idx_relatorio_oficial_unico.
//
// ---------------------------------------------------------------------------
// v2 (05/11/2026)
//   - rota /lista atribuia o resultado a 'responser' sem const
//   - parseSelecionados protege JSON.parse com try/catch
//
// ARMAZENAMENTO:
//   dados/relatorios/YYYY-MM/<escopo>-<timestamp>-v<N>.pdf
//   hash sha256 em relatorio_emissao.hash_pdf.
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const espelho = require('../dominio/espelho.js');
const ciencia = require('../dominio/ciencia.js');
const triagem = require('../dominio/triagem.js');
const { gerarEspelhoPdf } = require('../pdf/espelho-pdf.js');
const auditoria = require('../util/auditoria.js');
const { obterBanco, emTransacao, PASTA_DADOS } = require('../config/banco.js');

const { exigirSessaoAdmin } = require('../middleware/autenticacao.js');
const PASTA_RELATORIOS = path.join(PASTA_DADOS, 'relatorios');

const ESCOPOS = ['consolidado', 'individual', 'multiplo'];
const RE_MES_ESTRITO = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MAXIMO_COLABORADORES = 200;

function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(corpo));
}

function erro(res, status, codigo, mensagem, extra = {}) {
  responder(res, status, { ok: false, erro: codigo, mensagem, ...extra });
}

function mesValido(mes) {
  return typeof mes === 'string' && RE_MES_ESTRITO.test(mes);
}

function colaboradorAtivo(banco, id) {
  const c = banco
    .prepare('SELECT id, nome, ativo FROM colaborador WHERE id = ?')
    .get(id);
  return c && c.ativo === 1 ? c : null;
}

function administradorAtivo(banco, id) {
  const c = banco
    .prepare("SELECT id, nome, ativo, papel FROM colaborador WHERE id = ?")
    .get(id);
  return c && c.ativo === 1 && c.papel === 'admin' ? c : null;
}

/**
 * Garante que a pasta de relatorios existe.
 */
function garantirPastaRelatorios() {
  if (!fs.existsSync(PASTA_RELATORIOS)) {
    fs.mkdirSync(PASTA_RELATORIOS, { recursive: true });
  }
}

/**
 * Nome de arquivo seguro: sem acento, sem espaco, sem caractere especial.
 */
function slug(texto) {
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

/**
 * Parse defensivo de colaboradores_selecionados.
 */
function parseSelecionados(texto) {
  if (!texto) return null;
  try {
    const valor = JSON.parse(texto);
    return Array.isArray(valor) ? valor : null;
  } catch (_) {
    return null;
  }
}

/**
 * Estado do periodo (v3, ampliado na v4).
 *
 * MES FECHADO: existe linha em fechamento_periodo com mes = ? e
 * reaberto_em IS NULL. E o mesmo criterio do indice unico parcial
 * idx_fechamento_aberto_unico.
 *
 * v4: passou a trazer hash_resumo, porque o cabecalho do PDF imprime o hash
 * truncado do fechamento — e a identificacao da folha assinada depende dele.
 */
function estadoDoPeriodo(banco, mes) {
  const fechado = banco
    .prepare(
      `SELECT id, versao, hash_resumo FROM fechamento_periodo
        WHERE mes = ? AND reaberto_em IS NULL
        ORDER BY versao DESC
        LIMIT 1`
    )
    .get(mes);

  return fechado
    ? { estado: 'oficial', fechamento: fechado }
    : { estado: 'parcial', fechamento: null };
}

/**
 * Emissao oficial ja existente do mesmo escopo (v3).
 */
function oficialJaEmitido(banco, mes, escopo, colaboradorId) {
  const linha = banco
    .prepare(
      `SELECT id, versao, emitido_em
         FROM relatorio_emissao
        WHERE mes_referencia = ?
          AND escopo = ?
          AND estado = 'oficial'
          AND ((colaborador_id IS NULL AND ? IS NULL) OR colaborador_id = ?)
        ORDER BY versao DESC
        LIMIT 1`
    )
    .get(mes, escopo, colaboradorId, colaboradorId);
  return linha || null;
}

/**
 * Proxima versao para (mes, escopo, colaboradorId).
 */
function proximaVersao(banco, mes, escopo, colaboradorId) {
  const linha = banco
    .prepare(
      `SELECT MAX(versao) AS maior
         FROM relatorio_emissao
        WHERE mes_referencia = ?
          AND escopo = ?
          AND ((colaborador_id IS NULL AND ? IS NULL) OR colaborador_id = ?)`
    )
    .get(mes, escopo, colaboradorId, colaboradorId);
  return (linha && linha.maior ? linha.maior : 0) + 1;
}

/**
 * Ultima emissao do mesmo escopo, para preencher substitui_id.
 */
function ultimaEmissaoId(banco, mes, escopo, colaboradorId) {
  const linha = banco
    .prepare(
      `SELECT id FROM relatorio_emissao
        WHERE mes_referencia = ?
          AND escopo = ?
          AND ((colaborador_id IS NULL AND ? IS NULL) OR colaborador_id = ?)
        ORDER BY versao DESC
        LIMIT 1`
    )
    .get(mes, escopo, colaboradorId, colaboradorId);
  return linha ? linha.id : null;
}

/**
 * Resolve a lista de colaboradores a incluir, conforme o escopo.
 */
function resolverAlvos(banco, { escopo, colaboradorId, colaboradores }) {
  if (!ESCOPOS.includes(escopo)) {
    const e = new Error(`escopo deve ser um de: ${ESCOPOS.join(', ')}.`);
    e.codigo = 'ESCOPO_INVALIDO';
    e.status = 400;
    throw e;
  }

  if (escopo === 'consolidado') {
    // SO' QUEM BATE PONTO (corrigido em 04/12/2026, a pedido do dono).
    //
    // O relatorio trazia o administrador porque a consulta filtrava apenas
    // ativo = 1. O proprio dominio/colaborador.js ja' registrava a regra:
    // "o administrador nao bate ponto e nao aparece nas listagens de
    // operacao". O relatorio e' a ultima listagem de operacao que faltava
    // obedecer.
    //
    // O CRITERIO E' O PAPEL, NAO A MARCAÇÃO. Filtrar por "tem batida no mes"
    // deixaria de fora quem tem direito a folha em branco (admitido no meio
    // do mes, mes inteiro de ferias): o relatorio precisa mostrar a linha
    // zerada dele para o gestor ver que nao houve batida nenhuma. Papel e'
    // atributo da pessoa, nao do mes.
    const todos = banco
      .prepare(
        "SELECT id, nome FROM colaborador " +
        "WHERE ativo = 1 AND papel = 'colaborador' ORDER BY nome"
      )
      .all();

    if (todos.length === 0) {
      const e = new Error('Nenhum colaborador ativo para incluir.');
      e.codigo = 'SEM_COLABORADORES';
      e.status = 409;
      throw e;
    }

    return { ids: todos.map((c) => c.id), colaboradorIdPrincipal: null };
  }

  if (escopo === 'individual') {
    const id = Number(colaboradorId);
    if (!Number.isInteger(id) || id <= 0) {
      const e = new Error('colaboradorId obrigatorio e valido para escopo individual.');
      e.codigo = 'DADOS_INVALIDOS';
      e.status = 400;
      throw e;
    }
    if (!colaboradorAtivo(banco, id)) {
      const e = new Error('Colaborador nao encontrado ou inativo.');
      e.codigo = 'NAO_ENCONTRADO';
      e.status = 404;
      throw e;
    }
    if (administradorAtivo(banco, id)) {
      const e = new Error(
        'Administrador nao bate ponto e nao entra no relatorio. ' +
        'Escolha um colaborador.'
      );
      e.codigo = 'ADMINISTRADOR_NAO_ENTRA';
      e.status = 422;
      throw e;
    }
    return { ids: [id], colaboradorIdPrincipal: id };
  }

  // multiplo
  if (!Array.isArray(colaboradores) || colaboradores.length === 0) {
    const e = new Error('colaboradores obrigatorio (array de ids) para escopo multiplo.');
    e.codigo = 'DADOS_INVALIDOS';
    e.status = 400;
    throw e;
  }

  const ids = Array.from(
    new Set(
      colaboradores
        .map((x) => Number(x))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  );

  if (ids.length === 0) {
    const e = new Error('Nenhum id valido em colaboradores.');
    e.codigo = 'DADOS_INVALIDOS';
    e.status = 400;
    throw e;
  }

  if (ids.length > MAXIMO_COLABORADORES) {
    const e = new Error(`No maximo ${MAXIMO_COLABORADORES} colaboradores por emissao.`);
    e.codigo = 'DADOS_INVALIDOS';
    e.status = 400;
    throw e;
  }

  for (const id of ids) {
    if (!colaboradorAtivo(banco, id)) {
      const e = new Error(`Colaborador ${id} nao encontrado ou inativo.`);
      e.codigo = 'NAO_ENCONTRADO';
      e.status = 404;
      throw e;
    }
    if (administradorAtivo(banco, id)) {
      const e = new Error(
        `O id ${id} e' administrador: administrador nao bate ponto e nao ` +
        'entra no relatorio. Remova-o da selecao.'
      );
      e.codigo = 'ADMINISTRADOR_NAO_ENTRA';
      e.status = 422;
      throw e;
    }
  }

  return { ids, colaboradorIdPrincipal: null };
}

/**
 * Conta pendencias do mes ate D-1, com a mesma regra da Etapa 5.
 */
function contarPendencias(banco, mes) {
  const [ano, m] = mes.split('-').map(Number);
  const ultimoDia = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const ateMes = `${mes}-${String(ultimoDia).padStart(2, '0')}`;

  const ontemData = new Date();
  ontemData.setDate(ontemData.getDate() - 1);
  const ateEncerrado =
    `${ontemData.getFullYear()}-` +
    `${String(ontemData.getMonth() + 1).padStart(2, '0')}-` +
    `${String(ontemData.getDate()).padStart(2, '0')}`;

  const de = `${mes}-01`;
  const ate = ateMes > ateEncerrado ? ateEncerrado : ateMes;

  if (de > ate) return 0;

  const resumo = triagem.resumoDoPeriodo(banco, de, ate);
  return resumo.total;
}

/**
 * Tipo de evento de auditoria para o registro de ciencia (v4).
 *
 * DEFENSIVO DE PROPOSITO: se auditoria.TIPOS ja expoe CIENCIA_REGISTRADA, usa
 * ele; caso contrario cai em AUTORIZACAO_ADMIN — que existe desde a Etapa 6 e
 * e o tipo usado por toda acao administrativa com autor. O identificador da
 * acao concreta ('ciencia_registrada') vai no DETALHE, que e texto livre.
 *
 * Assim a rota funciona com a versao de auditoria.js que estiver no disco, sem
 * exigir que ela ja conheca o tipo novo. O CHECK do schema ja aceita
 * 'ciencia_registrada' para quando a constante existir.
 */
function tipoEventoCiencia() {
  return (auditoria.TIPOS && auditoria.TIPOS.CIENCIA_REGISTRADA)
    || auditoria.TIPOS.AUTORIZACAO_ADMIN;
}

function registrarRotasRelatorio(roteador, obterBancoFn) {
  const sessaoAdmin = exigirSessaoAdmin(obterBancoFn);

  const pegarBanco = obterBancoFn || obterBanco;

  // ------------------------------------------------------------------------
  // GET /api/relatorio/lista
  // ATENCAO: registrada ANTES de /:id. O roteador testa na ordem de registro;
  // se inverter, 'lista' casa como :id e vira Number('lista') = NaN.
  // ------------------------------------------------------------------------
  roteador.get('/api/relatorio/lista', sessaoAdmin, async (req, res) => {
    const q = req.query || {};
    const mes = q.mes;
    const escopo = q.escopo;

    if (mes && !mesValido(mes)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'mes deve estar em YYYY-MM, com mes entre 01 e 12.');
      return;
    }
    if (escopo && !ESCOPOS.includes(escopo)) {
      erro(res, 400, 'DADOS_INVALIDOS', `escopo deve ser um de: ${ESCOPOS.join(', ')}.`);
      return;
    }

    try {
      const banco = pegarBanco();

      const condicoes = [];
      const parametros = [];
      if (mes) { condicoes.push('r.mes_referencia = ?'); parametros.push(mes); }
      if (escopo) { condicoes.push('r.escopo = ?'); parametros.push(escopo); }
      const where = condicoes.length ? 'WHERE ' + condicoes.join(' AND ') : '';

      const emissoes = banco
        .prepare(
          `SELECT r.id, r.mes_referencia, r.colaborador_id, r.escopo,
                  r.colaboradores_selecionados, r.versao, r.estado,
                  r.pendencias_na_emissao, r.caminho_arquivo, r.hash_pdf,
                  r.emitido_por, r.emitido_em, r.substitui_id,
                  c.nome AS emitido_por_nome
             FROM relatorio_emissao r
             LEFT JOIN colaborador c ON c.id = r.emitido_por
             ${where}
            ORDER BY r.id DESC
            LIMIT 200`
        )
        .all(...parametros);

      const emissoesFormatadas = emissoes.map((e) => ({
        id: e.id,
        mes_referencia: e.mes_referencia,
        colaborador_id: e.colaborador_id,
        escopo: e.escopo,
        colaboradores_selecionados: parseSelecionados(e.colaboradores_selecionados),
        versao: e.versao,
        estado: e.estado,
        pendencias_na_emissao: e.pendencias_na_emissao,
        caminho_arquivo: e.caminho_arquivo,
        hash_pdf: e.hash_pdf,
        emitido_por: e.emitido_por,
        emitido_por_nome: e.emitido_por_nome || null,
        emitido_em: e.emitido_em,
        substitui_id: e.substitui_id,
        download: `/api/relatorio/${e.id}/pdf`,
        ciencia: `/api/relatorio/${e.id}/ciencia`,
      }));

      responder(res, 200, {
        ok: true,
        emissoes: emissoesFormatadas,
        total: emissoesFormatadas.length,
      });
    } catch (e) {
      console.error('[relatorio:lista] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // POST /api/relatorio/gerar
  // ------------------------------------------------------------------------
  roteador.post('/api/relatorio/gerar', sessaoAdmin, async (req, res) => {
    // v3 — req.body vem do roteador. Sem lerCorpo: o stream ja foi consumido.
    const corpo = req.body;

    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      erro(res, 400, 'CORPO_INVALIDO',
        'Corpo JSON obrigatorio. Envie Content-Type: application/json com um objeto.');
      return;
    }

    const mes = corpo.mes;
    const escopo = typeof corpo.escopo === 'string' ? corpo.escopo : 'consolidado';
    // O EMITENTE VEM DA SESSAO, NUNCA DO CORPO (ver rotas-triagem.js).
    const emitidoPor = req.sessao ? Number(req.sessao.colaboradorId) : NaN;

    if (!mesValido(mes)) {
      erro(res, 400, 'DADOS_INVALIDOS', 'mes deve estar em YYYY-MM, com mes entre 01 e 12.');
      return;
    }

    if (!Number.isInteger(emitidoPor) || emitidoPor <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'emitidoPor obrigatorio (id do administrador).');
      return;
    }

    try {
      const banco = pegarBanco();

      if (!colaboradorAtivo(banco, emitidoPor)) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Administrador (emitidoPor) nao encontrado ou inativo.');
        return;
      }

      let alvos;
      try {
        alvos = resolverAlvos(banco, {
          escopo,
          colaboradorId: corpo.colaboradorId,
          colaboradores: corpo.colaboradores,
        });
      } catch (e) {
        erro(res, e.status || 400, e.codigo || 'DADOS_INVALIDOS', e.message);
        return;
      }

      // v3 — estado pelo FECHAMENTO, nao pelo backlog
      const periodo = estadoDoPeriodo(banco, mes);

      // v3 — colisao de oficial tratada ANTES de gerar o PDF
      if (periodo.estado === 'oficial') {
        const jaEmitido = oficialJaEmitido(
          banco, mes, escopo, alvos.colaboradorIdPrincipal
        );

        if (jaEmitido) {
          erro(res, 409, 'JA_EMITIDO_OFICIAL',
            `O periodo ${mes} ja tem relatorio oficial deste escopo (versao ${jaEmitido.versao}). ` +
            'Para reemitir, reabra o periodo.',
            {
              emissao_existente: {
                id: jaEmitido.id,
                versao: jaEmitido.versao,
                emitido_em: jaEmitido.emitido_em,
                download: `/api/relatorio/${jaEmitido.id}/pdf`,
                ciencia: `/api/relatorio/${jaEmitido.id}/ciencia`,
              },
              mes,
              escopo,
            });
          return;
        }
      }

      const dados = espelho.montarEspelho(banco, mes, alvos.ids);

      if (dados.espelhos.length === 0) {
        erro(res, 409, 'SEM_DADOS', 'Nenhum colaborador com dados para o periodo.');
        return;
      }

      const pendencias = contarPendencias(banco, mes);
      const versao = proximaVersao(banco, mes, escopo, alvos.colaboradorIdPrincipal);
      const substituiId = ultimaEmissaoId(banco, mes, escopo, alvos.colaboradorIdPrincipal);

      const agora = new Date();

      const dataHoraEmissao = agora.toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      // v4 — identificacao passada ao PDF. Nao inclui hash_pdf (circularidade).
      const identificacao = {
        emissaoVersao: versao,
        escopo,
        fechamentoVersao: periodo.fechamento ? periodo.fechamento.versao : null,
        fechamentoHash: periodo.fechamento ? periodo.fechamento.hash_resumo : null,
        emitidoEm: dataHoraEmissao,
      };

      const doc = gerarEspelhoPdf(dados, {
        estado: periodo.estado,
        versao,
        emitidoEm: agora,
        emitidoPor: String(emitidoPor),
        identificacao,
      });

      const buffer = doc.toBuffer();
      const hash = crypto.createHash('sha256').update(buffer).digest('hex');

      garantirPastaRelatorios();

      const pastaMes = path.join(PASTA_RELATORIOS, mes);
      if (!fs.existsSync(pastaMes)) {
        fs.mkdirSync(pastaMes, { recursive: true });
      }

      const carimbo =
        `${agora.getFullYear()}${String(agora.getMonth() + 1).padStart(2, '0')}${String(agora.getDate()).padStart(2, '0')}` +
        `-${String(agora.getHours()).padStart(2, '0')}${String(agora.getMinutes()).padStart(2, '0')}${String(agora.getSeconds()).padStart(2, '0')}`;

      const nomeArquivo = `${slug(escopo)}-${carimbo}-v${versao}.pdf`;
      const caminhoRelativo = path.join(mes, nomeArquivo);
      const caminhoAbsoluto = path.join(PASTA_RELATORIOS, caminhoRelativo);

      fs.writeFileSync(caminhoAbsoluto, buffer);

      let cienciaCriada = 0;

      const emissaoId = emTransacao((b) => {
        const resultado = b.prepare(
          `INSERT INTO relatorio_emissao
             (mes_referencia, colaborador_id, escopo, colaboradores_selecionados,
              versao, estado, pendencias_na_emissao, caminho_arquivo, hash_pdf,
              emitido_por, substitui_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          mes,
          alvos.colaboradorIdPrincipal,
          escopo,
          escopo === 'multiplo' ? JSON.stringify(alvos.ids) : null,
          versao,
          periodo.estado,
          pendencias,
          caminhoRelativo,
          hash,
          emitidoPor,
          substituiId
        );

        const novoId = resultado.lastInsertRowid;

        // v4 — uma linha 'pendente' de ciencia por colaborador, na MESMA
        // transacao. Emissao sem linhas de ciencia seria um PDF impresso sem
        // registro de quem deve assinar.
        cienciaCriada = ciencia.garantirLinhas(
          b,
          novoId,
          alvos.ids,
          periodo.fechamento ? periodo.fechamento.id : null
        );

        auditoria.registrarCom(
          b,
          auditoria.TIPOS.AUTORIZACAO_ADMIN,
          {
            acao: 'relatorio_emitido',
            mes,
            escopo,
            versao,
            estado: periodo.estado,
            origem_estado: periodo.fechamento ? 'fechamento' : 'periodo_aberto',
            fechamento_versao: periodo.fechamento ? periodo.fechamento.versao : null,
            pendencias,
            colaboradores: alvos.ids.length,
            ciencia_criada: cienciaCriada,
            hash,
          },
          emitidoPor
        );

        return novoId;
      });

      responder(res, 201, {
        ok: true,
        emissao: {
          id: Number(emissaoId),
          mes,
          escopo,
          versao,
          estado: periodo.estado,
          origem_estado: periodo.fechamento ? 'fechamento' : 'periodo_aberto',
          fechamento_versao: periodo.fechamento ? periodo.fechamento.versao : null,
          pendencias_na_emissao: pendencias,
          colaboradores_incluidos: alvos.ids.length,
          paginas: doc.totalPaginas,
          tamanho_bytes: buffer.length,
          hash,
          substitui_id: substituiId,
          emitido_por: emitidoPor,
          ciencia_criada: cienciaCriada,
        },
        download: `/api/relatorio/${emissaoId}/pdf`,
        ciencia: `/api/relatorio/${emissaoId}/ciencia`,
      });
    } catch (e) {
      console.error('[relatorio:gerar] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // GET /api/relatorio/:id/ciencia
  //
  // Registrada ANTES de GET /:id por clareza de leitura. Nao ha conflito de
  // regex: o padrao de :id usa ([^/]+), que nao atravessa a barra de /ciencia.
  //
  // v4 — esta rota FECHA A DIVIDA 46: devolve estado_atual_do_periodo,
  // versao_fechamento e hash_pdf junto com as vias, em UMA chamada.
  // ------------------------------------------------------------------------
  roteador.get('/api/relatorio/:id/ciencia', sessaoAdmin, async (req, res) => {
    const id = Number(req.params && req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'id invalido.');
      return;
    }

    try {
      const banco = pegarBanco();

      const emissao = banco
        .prepare(
          `SELECT id, mes_referencia, escopo, versao, estado, hash_pdf,
                  caminho_arquivo, colaborador_id, emitido_em
             FROM relatorio_emissao WHERE id = ?`
        )
        .get(id);

      if (!emissao) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Emissao nao encontrada.');
        return;
      }

      const { linhas, resumo } = ciencia.consultarPorEmissao(banco, id);
      const periodo = estadoDoPeriodo(banco, emissao.mes_referencia);

      responder(res, 200, {
        ok: true,
        emissao: {
          id: emissao.id,
          mes_referencia: emissao.mes_referencia,
          escopo: emissao.escopo,
          versao: emissao.versao,
          estado: emissao.estado,
          hash_pdf: emissao.hash_pdf,
          emitido_em: emissao.emitido_em,
          download: `/api/relatorio/${emissao.id}/pdf`,
        },
        periodo: {
          estado_atual_do_periodo: periodo.estado,
          versao_fechamento: periodo.fechamento ? periodo.fechamento.versao : null,
          hash_fechamento: periodo.fechamento ? periodo.fechamento.hash_resumo : null,
        },
        ciencia: {
          resumo,
          vias: linhas.map((l) => ({
            id: l.id,
            colaborador_id: l.colaborador_id,
            colaborador_nome: l.colaborador_nome,
            colaborador_matricula: l.colaborador_matricula,
            situacao: l.situacao,
            situacao_rotulo: ciencia.rotuloSituacao(l.situacao),
            observacao: l.observacao,
            registrado_por: l.registrado_por,
            registrado_por_nome: l.registrado_por_nome || null,
            registrado_em: l.registrado_em,
          })),
        },
      });
    } catch (e) {
      console.error('[relatorio:ciencia-get] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // POST /api/relatorio/:id/ciencia
  //
  // Corpo: { colaboradorId, situacao, observacao?, registradoPor }
  //
  // NAO aplica exigirPeriodoAberto: o recebimento da via e POSTERIOR ao
  // fechamento por natureza (decisao H de 17/11/2026).
  // ------------------------------------------------------------------------
  roteador.post('/api/relatorio/:id/ciencia', sessaoAdmin, async (req, res) => {
    const id = Number(req.params && req.params.id);
    const corpo = req.body;

    if (!Number.isInteger(id) || id <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'id invalido.');
      return;
    }

    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      erro(res, 400, 'CORPO_INVALIDO',
        'Corpo JSON obrigatorio com colaboradorId, situacao e registradoPor.');
      return;
    }

    const colaboradorId = Number(corpo.colaboradorId);
    const registradoPor = Number(corpo.registradoPor);
    const situacao = typeof corpo.situacao === 'string'
      ? corpo.situacao.trim().toLowerCase()
      : 'recebida';

    let observacao;
    try {
      ciencia.validarRegistro({
        situacao,
        registradoPor,
        emissaoId: id,
        colaboradorId,
      });
      observacao = ciencia.normalizarObservacao(corpo.observacao);
    } catch (e) {
      erro(res, e.status || 400, e.codigo || 'DADOS_INVALIDOS', e.message);
      return;
    }

    try {
      const banco = pegarBanco();

      const emissao = banco
        .prepare(
          `SELECT id, mes_referencia, escopo, versao, estado
             FROM relatorio_emissao WHERE id = ?`
        )
        .get(id);

      if (!emissao) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Emissao nao encontrada.');
        return;
      }

      const autor = administradorAtivo(banco, registradoPor);
      if (!autor) {
        erro(res, 403, 'SEM_PERMISSAO_ADMIN',
          'Apenas administrador ativo pode registrar o recebimento da via.');
        return;
      }

      const atual = banco
        .prepare(
          `SELECT id, situacao FROM ciencia_espelho
            WHERE relatorio_emissao_id = ? AND colaborador_id = ?`
        )
        .get(id, colaboradorId);

      if (!atual) {
        erro(res, 404, 'COLABORADOR_FORA_DA_EMISSAO',
          `O colaborador ${colaboradorId} nao faz parte da emissao ${id}.`,
          { emissao_id: id, colaborador_id: colaboradorId });
        return;
      }

      // Idempotencia: mesma situacao, nada a fazer.
      if (atual.situacao === situacao) {
        responder(res, 200, {
          ok: true,
          ja_registrado: true,
          ciencia: {
            id: atual.id,
            emissao_id: id,
            colaborador_id: colaboradorId,
            situacao: atual.situacao,
            situacao_rotulo: ciencia.rotuloSituacao(atual.situacao),
            alterado: false,
          },
        });
        return;
      }

      // Nada volta a 'pendente': pendente significa "ninguem registrou nada".
      if (situacao === 'pendente') {
        erro(res, 409, 'CIENCIA_JA_REGISTRADA',
          `A via do colaborador ${colaboradorId} ja foi registrada como "${atual.situacao}". ` +
          'Nao e possivel voltar a pendente: o registro existe. Corrija para outra situacao registrada.',
          {
            situacao_atual: atual.situacao,
            situacao_solicitada: situacao,
          });
        return;
      }

      const resultado = emTransacao((b) => {
        b.prepare(
          `UPDATE ciencia_espelho
              SET situacao = ?, observacao = ?, registrado_por = ?,
                  registrado_em = datetime('now', 'localtime')
            WHERE id = ?`
        ).run(situacao, observacao, registradoPor, atual.id);

        auditoria.registrarCom(
          b,
          tipoEventoCiencia(),
          {
            acao: 'ciencia_registrada',
            emissao_id: id,
            mes: emissao.mes_referencia,
            escopo: emissao.escopo,
            emissao_versao: emissao.versao,
            colaborador_id: colaboradorId,
            situacao_anterior: atual.situacao,
            situacao_nova: situacao,
            observacao,
          },
          registradoPor
        );

        return b
          .prepare(
            `SELECT ce.*, c.nome AS colaborador_nome,
                    a.nome AS registrado_por_nome
               FROM ciencia_espelho ce
               JOIN colaborador c ON c.id = ce.colaborador_id
               LEFT JOIN colaborador a ON a.id = ce.registrado_por
              WHERE ce.id = ?`
          )
          .get(atual.id);
      });

      const { resumo } = ciencia.consultarPorEmissao(banco, id);

      responder(res, 200, {
        ok: true,
        ja_registrado: false,
        ciencia: {
          id: resultado.id,
          emissao_id: id,
          colaborador_id: resultado.colaborador_id,
          colaborador_nome: resultado.colaborador_nome,
          situacao: resultado.situacao,
          situacao_rotulo: ciencia.rotuloSituacao(resultado.situacao),
          observacao: resultado.observacao,
          registrado_por: resultado.registrado_por,
          registrado_por_nome: resultado.registrado_por_nome,
          registrado_em: resultado.registrado_em,
          situacao_anterior: atual.situacao,
          alterado: true,
        },
        resumo_emissao: resumo,
      });
    } catch (e) {
      console.error('[relatorio:ciencia-post] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // GET /api/relatorio/:id
  // ------------------------------------------------------------------------
  roteador.get('/api/relatorio/:id', sessaoAdmin, async (req, res) => {
    const id = Number(req.params && req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'id invalido.');
      return;
    }

    try {
      const banco = pegarBanco();

      const emissao = banco
        .prepare(
          `SELECT r.*, c.nome AS emitido_por_nome
             FROM relatorio_emissao r
             LEFT JOIN colaborador c ON c.id = r.emitido_por
            WHERE r.id = ?`
        )
        .get(id);

      if (!emissao) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Emissao nao encontrada.');
        return;
      }

      const caminhoAbsoluto = path.join(PASTA_RELATORIOS, emissao.caminho_arquivo);
      const existe = fs.existsSync(caminhoAbsoluto);
      const periodo = estadoDoPeriodo(banco, emissao.mes_referencia);

      const cienciaResumo = banco
        .prepare(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN situacao = 'recebida' THEN 1 ELSE 0 END) AS recebidas,
                  SUM(CASE WHEN situacao = 'dispensada' THEN 1 ELSE 0 END) AS dispensadas,
                  SUM(CASE WHEN situacao = 'pendente' THEN 1 ELSE 0 END) AS pendentes
             FROM ciencia_espelho WHERE relatorio_emissao_id = ?`
        )
        .get(id);

      responder(res, 200, {
        ok: true,
        emissao: {
          id: emissao.id,
          mes_referencia: emissao.mes_referencia,
          colaborador_id: emissao.colaborador_id,
          escopo: emissao.escopo,
          colaboradores_selecionados: parseSelecionados(emissao.colaboradores_selecionados),
          versao: emissao.versao,
          estado: emissao.estado,
          pendencias_na_emissao: emissao.pendencias_na_emissao,
          caminho_arquivo: emissao.caminho_arquivo,
          hash_pdf: emissao.hash_pdf,
          emitido_por: emissao.emitido_por,
          emitido_por_nome: emissao.emitido_por_nome || null,
          emitido_em: emissao.emitido_em,
          substitui_id: emissao.substitui_id,
          arquivo_existe: existe,
          estado_atual_do_periodo: periodo.estado,
          versao_fechamento: periodo.fechamento ? periodo.fechamento.versao : null,
          ciencia_resumo: {
            total: cienciaResumo.total,
            pendentes: cienciaResumo.pendentes || 0,
            recebidas: cienciaResumo.recebidas || 0,
            dispensadas: cienciaResumo.dispensadas || 0,
          },
          download: `/api/relatorio/${emissao.id}/pdf`,
          ciencia: `/api/relatorio/${emissao.id}/ciencia`,
        },
      });
    } catch (e) {
      console.error('[relatorio:id] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });

  // ------------------------------------------------------------------------
  // GET /api/relatorio/:id/pdf
  // ------------------------------------------------------------------------
  roteador.get('/api/relatorio/:id/pdf', sessaoAdmin, async (req, res) => {
    const id = Number(req.params && req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      erro(res, 400, 'DADOS_INVALIDOS', 'id invalido.');
      return;
    }

    try {
      const banco = pegarBanco();

      const emissao = banco
        .prepare(
          `SELECT id, caminho_arquivo, hash_pdf, mes_referencia, escopo, versao, estado
             FROM relatorio_emissao WHERE id = ?`
        )
        .get(id);

      if (!emissao) {
        erro(res, 404, 'NAO_ENCONTRADO', 'Emissao nao encontrada.');
        return;
      }

      const caminhoAbsoluto = path.join(PASTA_RELATORIOS, emissao.caminho_arquivo);

      if (!fs.existsSync(caminhoAbsoluto)) {
        erro(res, 404, 'ARQUIVO_AUSENTE',
          'O arquivo PDF nao esta mais em disco. O registro da emissao existe, mas o PDF foi removido.');
        return;
      }

      const buffer = fs.readFileSync(caminhoAbsoluto);
      const hashAtual = crypto.createHash('sha256').update(buffer).digest('hex');

      if (emissao.hash_pdf && hashAtual !== emissao.hash_pdf) {
        console.error(`[relatorio:pdf] HASH DIVERGENTE id=${id}`);
        erro(res, 409, 'ARQUIVO_ADULTERADO',
          'O hash do arquivo em disco nao corresponde ao registrado na emissao. O arquivo foi modificado.');
        return;
      }

      const nomeArquivo =
        `espelho-ponto-${emissao.mes_referencia}-${emissao.escopo}-` +
        `v${emissao.versao}-${emissao.estado}.pdf`;

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
      res.setHeader('Content-Length', buffer.length);
      res.setHeader('X-Hash-Sha256', emissao.hash_pdf || '');
      res.end(buffer);
    } catch (e) {
      console.error('[relatorio:pdf] falha:', e);
      erro(res, 500, 'ERRO_INTERNO', e.message);
    }
  });
}

module.exports = {
  registrarRotasRelatorio,
  PASTA_RELATORIOS,
  garantirPastaRelatorios,
  contarPendencias,
  proximaVersao,
  parseSelecionados,
  estadoDoPeriodo,
  oficialJaEmitido,
  administradorAtivo,
  ESCOPOS,
};