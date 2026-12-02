// ============================================================================
// Servidor HTTP do sistema de controle de ponto
//
// Node puro, sem Express, sem dependencia externa.
//
// Uso:
//   node src/servidor.js
//   node src/servidor.js --porta 3000
//
// Em NODE_ENV=production as rotas de teste NAO sao registradas e o segredo
// de inducao nao e gerado.
//
// ---------------------------------------------------------------------------
// ETAPA 15 (17/11/2026) — ROTAS DE AUDITORIA (divida 43)
//
// Acrescentado registrarRotasAuditoria. A cadeia de hash de ajustes existia
// para auditoria, mas so era legivel por verificar-cadeia-ajustes.js, que
// abre o banco direto, ou por SQL manual. Quem nao tem acesso ao servidor de
// banco nao conseguia auditar nada.
//
// GET /api/auditoria/cadeia expoe a cadeia completa por colaborador, com o
// veredito de integridade vindo da MESMA funcao do dominio que roda no
// re-seed — nao ha segunda implementacao da verificacao.
//
// Como toda rota de registro, se esta chamada faltar, o roteador responde 404
// e o erro parece de rota nao implementada, quando e de registro ausente.
// Foi o que aconteceu com registrarRotasFechamento na Etapa 12.
//
// ---------------------------------------------------------------------------
// ETAPA 12 (12/11/2026) — ROTAS DE FECHAMENTO
//
// Acrescentado registrarRotasFechamento. Sem esta chamada, as rotas
// /api/fechamento existem no arquivo mas NAO sao servidas.
// ============================================================================
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const { criarRoteador } = require('./compartilhado/roteador.js');
const { obterBanco, fecharBanco } = require('./config/banco.js');
const { registrarRotasPonto } = require('./rotas/rotas-ponto.js');
const { registrarRotasAdmin } = require('./rotas/rotas-admin.js');
const { registrarRotasCalculo } = require('./rotas/rotas-calculo.js');
const { registrarRotasBatidas } = require('./rotas/rotas-batidas.js');
const { registrarRotasTriagem } = require('./rotas/rotas-triagem.js');
const { registrarRotasFechamento } = require('./rotas/rotas-fechamento.js');
const { registrarRotasRelatorio, garantirPastaRelatorios, PASTA_RELATORIOS } = require('./rotas/rotas-relatorio.js');
const { registrarRotasAuditoria } = require('./rotas/rotas-auditoria.js');
const { registrarRotasTeste } = require('./rotas/rotas-teste.js');
const { registrarRotasLicenca } = require('./rotas/rotas-licenca.js');
const sessao = require('./seguranca/sessao.js');
const { sincronizar: sincronizarBanco } = require('./banco/migracoes.js');
const licenca = require('./licenca/middleware.js');
const licencaConf = require('./licenca/configuracao.js');

// Raiz da instalacao: onde fica licenca.ini e a pasta dados/.
const RAIZ_INSTALACAO = path.resolve(__dirname, '..', '..', '..');

const PORTA_PADRAO = 3000;
const HOST_PADRAO = '127.0.0.1';
const PASTA_PUBLICA = path.resolve(__dirname, '..', '..', 'frontend');

const TIPOS_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

function lerPorta(argv) {
  const indice = argv.indexOf('--porta');
  if (indice !== -1 && argv[indice + 1]) {
    const valor = Number(argv[indice + 1]);
    if (Number.isInteger(valor) && valor > 0 && valor < 65536) return valor;
  }
  return PORTA_PADRAO;
}

/**
 * Host de escuta.
 *
 * --host 0.0.0.0 libera o acesso de outras maquinas da rede. O padrao
 * continua 127.0.0.1: em instalacao de uma maquina so, expor a rede sem
 * necessidade e superficie de ataque a toa.
 *
 * QUEM PRECISA DE 0.0.0.0: instalacao em servidor com estacoes acessando pelo
 * navegador. Nesse caso a escolha precisa ser explicita, com o firewall do
 * Windows liberado para a porta — e isso e decisao de instalacao, nao default.
 */
function lerHost(argv) {
  const indice = argv.indexOf('--host');
  if (indice !== -1 && argv[indice + 1]) {
    const valor = String(argv[indice + 1]).trim();
    if (valor.length > 0) return valor;
  }
  return HOST_PADRAO;
}

function servirEstatico(req, res) {
  if (typeof req.caminho !== 'string') {
    res.statusCode = 404;
    res.end('Nao encontrado');
    return;
  }

  let relativo;
  try {
    relativo = decodeURIComponent(req.caminho);
  } catch (_) {
    res.statusCode = 400;
    res.end('Caminho invalido');
    return;
  }

  if (relativo === '/' || relativo === '') relativo = '/index.html';

  const destino = path.resolve(PASTA_PUBLICA, '.' + relativo);

  if (!destino.startsWith(PASTA_PUBLICA)) {
    res.statusCode = 403;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Acesso negado');
    return;
  }

  let arquivo = destino;

  if (!fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
    const index = path.join(PASTA_PUBLICA, 'index.html');
    if (fs.existsSync(index)) {
      arquivo = index;
    } else {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          ok: false,
          erro: 'FRONTEND_AUSENTE',
          mensagem: 'Frontend nao encontrado em ' + PASTA_PUBLICA,
        })
      );
      return;
    }
  }

  const extensao = path.extname(arquivo).toLowerCase();
  const tipo = TIPOS_MIME[extensao] || 'application/octet-stream';

  try {
    const conteudo = fs.readFileSync(arquivo);
    res.statusCode = 200;
    res.setHeader('Content-Type', tipo);
    res.setHeader('Cache-Control', 'no-cache');
    res.end(conteudo);
  } catch (erro) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Falha ao ler o arquivo.');
  }
}

async function iniciar() {
  const porta = lerPorta(process.argv);
  const host = lerHost(process.argv);

  console.log('\nControle de Ponto, servidor\n');

  const banco = obterBanco();
  console.log('Banco aberto.');

  // Atualizacao de banco existente (divida 63). Roda ANTES de registrar as
  // rotas: uma rota que le coluna nova responderia 500 permanente se o banco
  // fosse de uma versao anterior. Ver banco/migracoes.js.
  const migracao = sincronizarBanco(banco);
  if (migracao.feitas.length) {
    console.log('\nBanco atualizado para o schema atual:');
    migracao.feitas.forEach((f) => console.log('  + ' + f));
  } else {
    console.log('Banco em dia com o schema.');
  }
  if (migracao.avisos.length) {
    console.log('AVISO no banco (nao alterado):');
    migracao.avisos.forEach((a) => console.log('  ! ' + a));
  }
  if (migracao.falhas.length) {
    console.error('\nFALHA ao atualizar o banco. O servidor vai continuar, mas');
    console.error('rotas que dependem do que nao foi criado vao responder erro:');
    migracao.falhas.forEach((f) => console.error('  ! ' + f));
  }

  console.log('Frontend: ' + PASTA_PUBLICA);

  garantirPastaRelatorios();
  console.log('Relatorios: ' + PASTA_RELATORIOS);

  if (!fs.existsSync(PASTA_PUBLICA)) {
    console.log('AVISO: pasta do frontend nao existe ainda.');
  } else if (!fs.existsSync(path.join(PASTA_PUBLICA, 'index.html'))) {
    console.log('AVISO: index.html ainda nao existe. A API funciona, a tela nao.');
  }

  const removidas = sessao.limparSessoesVencidas(banco);
  if (removidas > 0) {
    console.log('Sessoes vencidas removidas no start: ' + removidas);
  }

  const roteador = criarRoteador();

  registrarRotasPonto(roteador, obterBanco);
  registrarRotasAdmin(roteador, obterBanco, RAIZ_INSTALACAO);
  // Rotas da licenca ficam FORA da trava: a tela precisa conseguir
  // reconsultar justamente quando a licenca esta' negada.
  registrarRotasLicenca(roteador, obterBanco, RAIZ_INSTALACAO);
  registrarRotasCalculo(roteador, obterBanco);
  // Listagem das batidas para o administrador conferir e corrigir. Fica ao
  // lado de calculo porque as duas leem o mesmo estado e nao escrevem nada.
  registrarRotasBatidas(roteador, obterBanco);
  registrarRotasTriagem(roteador, obterBanco);
  registrarRotasFechamento(roteador, obterBanco);
  registrarRotasRelatorio(roteador, obterBanco);
  registrarRotasAuditoria(roteador, obterBanco);

  const teste = registrarRotasTeste(roteador);

  // ---------------------------------------------------------------------------
  // LICENCA — consulta no boot e a cada 24h
  //
  // O plano Free do Supabase pausa o projeto apos 7 dias de baixa atividade.
  // Uma consulta por dia mantem o projeto acordado e custa uma requisicao.
  // A primeira acontece agora, sem bloquear o start: se a rede estiver fora,
  // o servidor sobe e a licenca entra como 'offline', que NAO bloqueia.
  // ---------------------------------------------------------------------------
  const confLic = licencaConf.ler(RAIZ_INSTALACAO);
  if (!confLic.configurado) {
    console.log('\nLicenca: NAO CONFIGURADA.');
    if (!confLic.existe) {
      console.log('  Arquivo ausente: ' + confLic.caminho);
    } else if (!confLic.cnpj) {
      console.log('  Arquivo sem CNPJ: ' + confLic.caminho);
    } else {
      console.log('  O pacote ainda tem a URL/chave de exemplo (configuracao.js).');
    }
    console.log('  A administracao vai responder 402 ate a licenca ser configurada.');
    console.log('  A marcacao de ponto continua funcionando normalmente.');
  } else {
    console.log('\nLicenca: CNPJ ' + confLic.cnpj + ' (consultando...)');
  }

  const intervaloLicenca = licenca.iniciarAtualizacaoPeriodica(
    obterBanco(),
    RAIZ_INSTALACAO
  );

  const servidor = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');

    if (req.url && req.url.startsWith('/api/')) {
      await roteador.processar(req, res);
      return;
    }

    try {
      const url = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost'));
      req.caminho = url.pathname;
    } catch (_) {
      req.caminho = '/';
    }

    servirEstatico(req, res);
  });

  servidor.listen(porta, host, () => {
    console.log('\nServidor em http://' + host + ':' + porta);

    if (host !== '127.0.0.1' && host !== 'localhost') {
      console.log('ATENCAO: escutando fora do loopback. Verifique o firewall do Windows.');
    }

    console.log('\nRotas registradas:');
    for (const linha of roteador.listar()) {
      console.log('  ' + linha);
    }

    if (teste.registrado) {
      console.log('\n=== ROTAS DE TESTE ATIVAS (nao usar em producao) ===');
      console.log('Segredo X-Teste-Relogio: ' + teste.segredo);
      console.log('=====================================================');
    } else {
      console.log('\nRotas de teste desativadas (NODE_ENV=production).');
    }

    // Mostra em que pe' ficou a licenca, sem esperar a proxima consulta.
    setTimeout(() => {
      const e = licenca.estado();
      if (!e) return;
      const rotulo = {
        ok: 'LIBERADA',
        bloqueado: 'BLOQUEADA',
        sem_chave: 'SEM CHAVE',
        desconhecido: 'CNPJ NAO ENCONTRADO',
        offline: 'SEM CONTATO COM O SERVIDOR (administracao liberada)',
      }[e.estado] || e.estado;
      console.log('Licenca: ' + rotulo + (e.origem ? ' [' + e.origem + ']' : ''));
      if (e.bloqueia) {
        console.log('  A administracao responde 402. Marcacao de ponto: normal.');
      }
    }, 1500).unref();

    console.log('\nPronto. Ctrl+C para encerrar.\n');
  });

  const intervalo = setInterval(() => {
    try {
      sessao.limparSessoesVencidas(banco);
    } catch (erro) {
      console.error('[sessao] falha na limpeza periodica: ' + erro.message);
    }
  }, 60 * 1000);

  intervalo.unref();

  let encerrando = false;

  function encerrar(sinal) {
    if (encerrando) return;
    encerrando = true;

    console.log('\nRecebido ' + sinal + '. Encerrando...');

    clearInterval(intervalo);
    clearInterval(intervaloLicenca);

    servidor.close(() => {
      try { fecharBanco(); } catch (_) { /* ja fechado */ }
      console.log('Encerrado.');
      process.exit(0);
    });

    setTimeout(() => process.exit(1), 3000).unref();
  }

  process.on('SIGINT', () => encerrar('SIGINT'));
  process.on('SIGTERM', () => encerrar('SIGTERM'));
}

iniciar().catch((erro) => {
  console.error('\nFalha ao iniciar o servidor:');
  console.error(erro);
  process.exit(1);
});