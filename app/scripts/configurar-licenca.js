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

function sair(codigo, corpo) {
  console.log(JSON.stringify(corpo));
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
    }
  }

  sair(0, resultado);
})().catch((erro) => {
  sair(3, { ok: false, erro: 'ERRO_INTERNO', mensagem: erro.message });
});
