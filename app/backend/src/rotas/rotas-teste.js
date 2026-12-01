// ============================================================================
// Rotas de teste — NAO registrar em producao
//
// Uso exclusivo da suite automatizada. Permite injetar uma referencia de
// horario oficial divergente para exercitar o caminho RELOGIO_DIVERGENTE,
// que de outra forma so seria alcancavel alterando o relogio da maquina.
//
// TRES TRAVAS:
//   1. registrarRotasTeste() nao e chamado quando NODE_ENV=production.
//      A rota simplesmente nao existe: cai no 404 generico do roteador.
//   2. Header X-Teste-Relogio precisa casar com o segredo gerado no boot.
//   3. A injecao expira em 30 s no proprio modulo relogio, mesmo que o
//      cliente desapareca.
//
// CORRECAO v2: o caminho de dados era calculado aqui com tres niveis de
// resolve, enquanto banco.js usa quatro. O segredo caia em pasta diferente
// da que o script de teste lia, e a falha era silenciosa. Agora usa
// PASTA_DADOS do proprio banco.js, fonte unica de verdade, e avisa no
// console quando nao consegue gravar.
//
// ---------------------------------------------------------------------------
// CORRECAO v3 (Etapa 8.5, 06/11/2026) — CONSUMO DUPLO DO STREAM
//
// O roteador passou a ler e interpretar o corpo JSON antes de chamar o
// handler (ver compartilhado/roteador.js). Como consequencia, a leitura
// manual que existia aqui — req.on('data') / req.on('end') — receberia um
// stream JA CONSUMIDO e devolveria string vazia.
//
// Sintoma que isso produziria: derivaSegundos ausente, resposta 400
// DADOS_INVALIDOS, e a injecao de relogio deixaria de funcionar. Isso
// derrubaria testar-marcacao.js (31 verificacoes) e
// testar-frontend-marcacao.js (50 verificacoes), que dependem dela para
// provar o caminho RELOGIO_DIVERGENTE.
//
// CORRECAO: usar req.body, que o roteador agora preenche. A funcao lerCorpo
// foi removida porque nao tem mais chamador. O limite de 5 KB que ela
// aplicava foi substituido pelo limite de 1 MB do roteador — mais generoso,
// mas irrelevante aqui: esta rota recebe dois campos numericos.
//
// POST   /api/ponto/_teste/relogio   { derivaSegundos, ttlMs? }
// DELETE /api/ponto/_teste/relogio
// ============================================================================

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const relogio = require('../seguranca/relogio.js');
const { PASTA_DADOS } = require('../config/banco.js');

const SEGREDO = crypto.randomBytes(24).toString('hex');
const ARQUIVO_SEGREDO = path.join(PASTA_DADOS, '.segredo-teste');

function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(corpo));
}

function autorizado(req) {
  const recebido = req.headers['x-teste-relogio'];
  if (typeof recebido !== 'string' || recebido.length !== SEGREDO.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(recebido), Buffer.from(SEGREDO));
  } catch (_) {
    return false;
  }
}

/**
 * Grava o segredo ao lado do banco, para o script de teste ler sem precisar
 * copiar do console. A falha aqui NAO e silenciosa: avisa no console.
 */
function gravarSegredo() {
  try {
    if (!fs.existsSync(PASTA_DADOS)) {
      fs.mkdirSync(PASTA_DADOS, { recursive: true });
    }
    fs.writeFileSync(ARQUIVO_SEGREDO, SEGREDO + '\n', { encoding: 'utf8', mode: 0o600 });
    console.log('[teste] Segredo gravado em ' + ARQUIVO_SEGREDO);
    return true;
  } catch (erro) {
    console.error('[teste] NAO foi possivel gravar o segredo em ' + ARQUIVO_SEGREDO);
    console.error('[teste] Motivo: ' + erro.message);
    console.error('[teste] O script de teste nao vai encontrar o arquivo. Copie do console.');
    return false;
  }
}

function registrarRotasTeste(roteador) {
  if (process.env.NODE_ENV === 'production') {
    return { registrado: false, segredo: null };
  }

  roteador.post('/api/ponto/_teste/relogio', async (req, res) => {
    if (!autorizado(req)) {
      responder(res, 404, { ok: false, erro: 'ROTA_NAO_ENCONTRADA' });
      return;
    }

    // Corpo ja interpretado pelo roteador (v3). Nunca vem undefined para
    // POST com Content-Type application/json; vem {} quando esta vazio.
    const corpo = req.body || {};

    const derivaSegundos = Number(corpo.derivaSegundos);
    if (!Number.isFinite(derivaSegundos)) {
      responder(res, 400, {
        ok: false, erro: 'DADOS_INVALIDOS',
        mensagem: 'derivaSegundos obrigatorio e numerico.',
      });
      return;
    }

    try {
      const referencia = Date.now() - derivaSegundos * 1000;
      const info = relogio.definirReferenciaParaTeste(referencia, corpo.ttlMs);

      const estado = await relogio.verificarAgora();

      responder(res, 200, {
        ok: true,
        injecao: { ativa: true, expiraEm: info.expiraEm, ttlMs: info.ttlMs },
        verificacao: {
          permite: estado.permite,
          deriva_segundos: estado.derivaSegundos,
          fonte: estado.fonte,
          motivo: estado.motivo,
        },
      });
    } catch (erro) {
      responder(res, 500, { ok: false, erro: 'ERRO_INTERNO', mensagem: erro.message });
    }
  });

  roteador.delete('/api/ponto/_teste/relogio', async (req, res) => {
    if (!autorizado(req)) {
      responder(res, 404, { ok: false, erro: 'ROTA_NAO_ENCONTRADA' });
      return;
    }

    relogio.limparReferenciaParaTeste();
    const estado = await relogio.verificarAgora();

    responder(res, 200, {
      ok: true,
      injecao: { ativa: false },
      verificacao: {
        permite: estado.permite,
        deriva_segundos: estado.derivaSegundos,
        fonte: estado.fonte,
      },
    });
  });

  gravarSegredo();

  return { registrado: true, segredo: SEGREDO };
}

module.exports = { registrarRotasTeste, ARQUIVO_SEGREDO };