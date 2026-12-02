// ============================================================================
// configurar-licenca.js — CLI para o instalador
//
// USO
//   node app/scripts/configurar-licenca.js --cnpj "11.222.333/0001-81"
//   node app/scripts/configurar-licenca.js --cnpj ... --consultar
//   node app/scripts/configurar-licenca.js --mostrar
//
// Onde --consultar e' opcional: grava o CNPJ e ja' confere com o servidor,
// para o instalador poder dizer na hora se o cliente esta liberado. Sem
// internet a gravacao continua valida; a consulta acontece no proximo boot.
//
// CODIGOS DE SAIDA (o .ps1 decide pelo codigo, nao pelo texto)
//   0  gravado com sucesso
//   1  erro de uso (argumento ausente)
//   2  CNPJ invalido (a mensagem explica o que corrigir)
//   3  falha ao gravar
//
// A saida e' JSON de uma linha, para o PowerShell ler com ConvertFrom-Json.
// ============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const cnpj = require('../backend/src/licenca/cnpj.js');
const conf = require('../backend/src/licenca/configuracao.js');

// Raiz da instalacao: app/scripts -> app -> raiz
const RAIZ = path.resolve(__dirname, '..', '..');

function argumento(nome) {
  const i = process.argv.indexOf(nome);
  if (i === -1 || i === process.argv.length - 1) return null;
  return process.argv[i + 1];
}

function jaTem(nome) {
  return process.argv.includes(nome);
}

// ---------------------------------------------------------------------------
// O PROCESSO FECHA O BANCO ANTES DE SAIR
//
// RELATO DO DONO (Windows, PowerShell 7.6, Node 26):
//   {"ok":true,...,"estado":"ok"}
//   Assertion failed: !(handle->flags & UV_HANDLE_CLOSING),
//                     file src\win\async.c, line 76
//
// O JSON saia certo e o processo ainda abortava DEPOIS de imprimir. Causa: o
// --consultar abre o SQLite de verdade (obterBanco) e chama process.exit()
// com a conexao aberta; no Windows o libuv aborta ao encerrar com handle de
// arquivo do SQLite pendente.
//
// Nao e' cosmetico: codigo de saida errado faz o instalador (.ps1), que
// decide por $LASTEXITCODE, tratar sucesso como falha e desfazer a instalacao.
//
// Correcao: fechar o banco e so' entao sair. close() e' idempotente aqui,
// porque fecharBanco() zera a instancia e a segunda chamada nao faz nada.
// ---------------------------------------------------------------------------
const bancoAberto = { instancia: null };

function sair(codigo, corpo) {
  console.log(JSON.stringify(corpo));
  try {
    if (bancoAberto.instancia) {
      bancoAberto.instancia.close();
      bancoAberto.instancia = null;
    }
  } catch (_) {
    // ja' fechado, ou nunca abriu: sair mesmo assim
  }
  process.exitCode = codigo;
  // deixa o libuv encerrar naturalmente quando nao ha' handle pendente
  process.exit(codigo);
}

(async () => {
  if (jaTem('--ajuda') || jaTem('-h')) {
    sair(0, {
      ok: true,
      uso: [
        '--cnpj <cnpj>    grava o CNPJ da instalacao',
        '--consultar      confere no servidor logo apos gravar',
        '--url <url>      substitui a URL do Supabase (teste/diagnostico)',
        '--chave <chave>  substitui a chave publicavel (teste/diagnostico)',
        '--mostrar        mostra a configuracao atual',
        '--finalizar      volta ao estado nao ativado (fim dos testes)',
        '--verificar      diz se o pacote pode ser gerado (nao grava nada)',
        '--onde           mostra onde ficam o banco e o arquivo da licenca',
      ],
    });
  }

  // --finalizar: os testes apontaram a licenca para o Supabase falso e
  // esqueceram de voltar. Devolve o pacote ao estado "nao ativado", que e' o
  // seguro: administracao 402, marcacao normal. Nunca deixar o ambiente com
  // uma url de teste gravada e' o ponto — um pacote gerado daqui levaria a
  // url do laboratorio para o cliente.
  if (jaTem('--finalizar')) {
    const c = conf.ler(RAIZ);
    try {
      conf.gravar(RAIZ, { url: conf.PADRAO.url, chave: conf.PADRAO.chave });
    } catch (erro) {
      sair(3, { ok: false, erro: 'FALHA_AO_GRAVAR', mensagem: erro.message });
    }
    const d = conf.ler(RAIZ);
    sair(0, {
      ok: true,
      cnpj: d.cnpj ? cnpj.formatar(d.cnpj) : '',
      configurado: d.configurado,
      url: d.url === '' ? '(nao configurado)' : d.url,
      mensagem: d.configurado
        ? 'ATENCAO: continua configurado.'
        : 'Pacote de volta ao estado nao ativado (administracao 402, marcacao normal).',
    });
  }

  // --verificar: responde "este pacote pode ir para o cliente?"
  // Nao grava nada. Serve antes de gerar o ZIP e depois de qualquer mexida.
  if (jaTem('--verificar')) {
    const c = conf.ler(RAIZ);
    const problemas = [];

    if (!c.padroesSubstituidos) {
      problemas.push(
        'A URL/chave do Supabase ainda sao as de exemplo. Preencha em ' +
        'app/backend/src/licenca/configuracao.js (const PADRAO) ou defina ' +
        'PONTO_SUPABASE_URL e PONTO_SUPABASE_CHAVE.'
      );
    }
    if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(c.url_bruta || '')) {
      problemas.push('URL em formato inesperado: ' + (c.url_bruta || '(vazia)') +
        ' (esperado https://<projeto>.supabase.co)');
    }
    if (!/^sb_publishable_/.test(c.chave_bruta || '') &&
        !/^eyJ/.test(c.chave_bruta || '')) {
      problemas.push('Chave nao parece publicavel (sb_publishable_...) nem anon (eyJ...). ' +
        'Nunca use sb_secret_ no pacote: ela ignora RLS e da acesso total.');
    }
    if (/^sb_secret_/.test(c.chave_bruta || '')) {
      problemas.push('GRAVE: a chave e uma SECRET KEY. Ela ignora RLS. ' +
        'Use a publishable.');
    }

    sair(problemas.length ? 2 : 0, {
      ok: problemas.length === 0,
      pronto_para_pacote: problemas.length === 0,
      url: c.padroesSubstituidos ? c.url : '(exemplo - NAO configurada)',
      chave: c.padroesSubstituidos ? 'definida' : '(exemplo - NAO configurada)',
      problemas,
    });
  }

  // --onde: responde "onde ficam os arquivos" com caminho ABSOLUTO.
  // Existe porque o dono instalou, testou e nao achou o banco nem o arquivo
  // da licenca. Adivinhar caminho de instalacao e' o tipo de coisa que se
  // resolve com um comando, nao com documentacao que ninguem le.
  if (jaTem('--onde')) {
    const conf = require('../backend/src/licenca/configuracao.js');
    const caminhoLic = conf.caminhoArquivo(RAIZ);
    const pastaDados = path.join(RAIZ, 'dados');
    const caminhoBanco = path.join(pastaDados, 'ponto.db');

    const existe = (p) => {
      try { return fs.existsSync(p); } catch (_) { return false; }
    };
    const tamanho = (p) => {
      try { return existe(p) ? fs.statSync(p).size : 0; } catch (_) { return 0; }
    };
    const mb = (b) => (b / 1048576).toFixed(2) + ' MB';

    const c = conf.ler(RAIZ);

    sair(0, {
      ok: true,
      raiz: RAIZ,
      arquivos: {
        banco: {
          caminho: caminhoBanco,
          existe: existe(caminhoBanco),
          tamanho: existe(caminhoBanco) ? mb(tamanho(caminhoBanco)) : null,
          // Os dois arquivos abaixo acompanham o banco. Copiar so' o .db com o
          // servidor no ar pode perder transacao que ainda esta no WAL.
          wal: existe(caminhoBanco + '-wal') ? caminhoBanco + '-wal' : null,
          shm: existe(caminhoBanco + '-shm') ? caminhoBanco + '-shm' : null,
        },
        licenca: {
          caminho: caminhoLic,
          existe: existe(caminhoLic),
          cnpj: c.cnpj ? cnpj.formatar(c.cnpj) : null,
          configura: c.configurado,
        },
      },
      backupDeDesinstalacao: existe(RAIZ + '-dados-backup')
        ? RAIZ + '-dados-backup'
        : null,
      dica: 'Para alterar o CNPJ: node app/scripts/configurar-licenca.js ' +
            '--cnpj "00.000.000/0000-00" --consultar',
    });
  }

  if (jaTem('--mostrar')) {
    const c = conf.ler(RAIZ);
    sair(0, {
      ok: true,
      cnpj: c.cnpj ? cnpj.formatar(c.cnpj) : '',
      configurado: c.configurado,
      existe: c.existe,
      url: c.url === conf.PADRAO.url ? '(padrao do pacote - nao configurado)' : c.url,
      chave: c.chave === conf.PADRAO.chave ? '(padrao do pacote - nao configurado)' : 'definida',
    });
  }

  const informado = argumento('--cnpj');

  if (!informado) {
    sair(1, {
      ok: false,
      erro: 'ARGUMENTO_AUSENTE',
      mensagem: 'Informe --cnpj "00.000.000/0000-00".',
    });
  }

  const v = cnpj.validar(informado);

  if (!v.valido) {
    sair(2, {
      ok: false,
      erro: 'CNPJ_INVALIDO',
      mensagem: v.motivo,
      recebido: informado,
    });
  }

  // --url e --chave existem para dois casos:
  //   1. ambiente de teste, apontando para o Supabase falso (ferramentas/);
  //   2. o dono corrigir a chave sem regerar o pacote.
  // Em producao normal, os dois ficam vazios e valem os padroes do pacote.
  const url = argumento('--url');
  const chave = argumento('--chave');

  let caminho;
  try {
    caminho = conf.gravar(RAIZ, {
      cnpj: v.normalizado,
      ...(url ? { url } : {}),
      ...(chave ? { chave } : {}),
    });
  } catch (erro) {
    sair(3, {
      ok: false,
      erro: 'FALHA_AO_GRAVAR',
      mensagem: erro.message,
    });
  }

  const resultado = {
    ok: true,
    cnpj: cnpj.formatar(v.normalizado),
    arquivo: caminho.split(path.sep).join('/'),
  };

  // Consulta opcional ao servidor. Falha aqui NAO invalida a gravacao: o
  // instalador do cliente pode estar sem internet no momento da instalacao,
  // e a licenca sera' conferida no primeiro boot.
  if (jaTem('--consultar')) {
    const lic = require('../backend/src/licenca/cliente-supabase.js');

    // Banco minimo so para o cache da consulta. Se o ponto.db ainda nao
    // existe (instalacao nova), grava num banco em memoria: o cache sera'
    // criado de verdade no primeiro boot.
    let banco = null;
    let temporario = false;
    try {
      const { obterBanco } = require('../backend/src/config/banco.js');
      banco = obterBanco();
      bancoAberto.instancia = banco;
    } catch (_) {
      const { DatabaseSync } = require('node:sqlite');
      banco = new DatabaseSync(':memory:');
      temporario = true;
    }

    try {
      const c = conf.ler(RAIZ);
      const r = await lic.consultar(banco, { url: c.url, chave: c.chave, cnpj: v.normalizado });
      resultado.consulta = {
        estado: r.estado,
        origem: r.origem,
        bloqueia: r.bloqueia,
        mensagem: lic.mensagemEstado({ ...r, cnpj: cnpj.formatar(v.normalizado) }),
      };
    } catch (erro) {
      resultado.consulta = {
        estado: 'offline',
        bloqueia: false,
        mensagem: 'Nao foi possivel consultar agora: ' + erro.message,
      };
    } finally {
      if (temporario && banco) { try { banco.close(); } catch (_) { /* ok */ } }
      // O banco real fica aberto de proposito: sair() fecha antes de encerrar.
      // Fechar aqui e' inofensivo, mas deixar um caminho so' de fechamento
      // evita a chance de dois fechamentos divergirem no futuro.
    }
  }

  sair(0, resultado);
})().catch((erro) => {
  sair(3, { ok: false, erro: 'ERRO_INTERNO', mensagem: erro.message });
});
