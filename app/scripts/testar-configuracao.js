/**
 * testar-configuracao.js — leitura/escrita do licenca.ini
 *
 * Usa pasta temporaria; nunca toca na instalacao real. Roda em qualquer
 * ordem, sem servidor e sem base semeada.
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const conf = require('../backend/src/licenca/configuracao.js');

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'ponto-lic-'));
process.env.PONTO_LICENCA_INI = path.join(pasta, 'licenca.ini');

/* ---------------------------------------------------------------------- */
/* 1. Parser INI                                                          */
/* ---------------------------------------------------------------------- */
const texto = [
  '# comentario com cerquilha',
  '; comentario com ponto e virgula',
  '',
  '[licenca]',
  'cnpj=11.222.333/0001-81',
  'URL = https://x.supabase.co',
  '',
  '[outra]',
  'chave=abc',
].join('\n');

const dados = conf.lerIni(texto);
checa('le chave da secao', dados['licenca.cnpj'] === '11.222.333/0001-81', JSON.stringify(dados));
checa('normaliza nome da secao e da chave para minuscula', dados['licenca.url'] === 'https://x.supabase.co');
checa('ignora comentarios', !Object.keys(dados).some((k) => k.includes('comentario')));
checa('le mais de uma secao', dados['outra.chave'] === 'abc');

/* ---------------------------------------------------------------------- */
/* 2. Arquivo ausente                                                     */
/* ---------------------------------------------------------------------- */
const vazio = conf.ler(pasta);
checa('arquivo ausente nao lanca', vazio.configurado === false);
checa('arquivo ausente marca existe=false', vazio.existe === false);
checa('arquivo ausente devolve cnpj vazio', vazio.cnpj === '');

/* ---------------------------------------------------------------------- */
/* 3. Gravar e ler de volta                                               */
/* ---------------------------------------------------------------------- */
const caminho = conf.gravar(pasta, { cnpj: '11222333000181' });
checa('gravar devolve o caminho', typeof caminho === 'string' && caminho.endsWith('licenca.ini'));
checa('arquivo foi criado', fs.existsSync(caminho));

const lido = conf.ler(pasta);
checa('le o CNPJ gravado', lido.cnpj === '11222333000181', lido.cnpj);
checa('arquivo passa a existir', lido.existe === true);
// O ARQUIVO nao congela url/chave: valor de exemplo gravado seria lido como
// configuracao e impediria a troca por variavel de ambiente (medido: com o
// exemplo no arquivo, PONTO_SUPABASE_URL era ignorada). O arquivo guarda so'
// o que varia por instalacao — o CNPJ.
const textoArquivo = fs.readFileSync(caminho, 'utf8');
checa('arquivo NAO congela url/chave de exemplo',
  !/SEU-PROJETO/.test(textoArquivo) && !/SUA_CHAVE/.test(textoArquivo),
  textoArquivo);
checa('arquivo guarda o CNPJ (o que varia por instalacao)',
  /cnpj=11222333000181/.test(textoArquivo), textoArquivo);

// O PADRAO do pacote agora tem valores REAIS (projeto xcdmscuerflngkbqegpv).
// "Nao configurado" so' acontece quando o pacote ainda tem os marcadores de
// exemplo, e isso e' controlado por variavel de ambiente. Por isso o teste
// recarrega o modulo com env — a constante e' lida na carga.
function lerComEnv(env) {
  const antes = {
    u: process.env.PONTO_SUPABASE_URL,
    c: process.env.PONTO_SUPABASE_CHAVE,
  };
  const alvo = require.resolve('../backend/src/licenca/configuracao.js');
  delete require.cache[alvo];

  if (env.url === undefined) delete process.env.PONTO_SUPABASE_URL;
  else process.env.PONTO_SUPABASE_URL = env.url;
  if (env.chave === undefined) delete process.env.PONTO_SUPABASE_CHAVE;
  else process.env.PONTO_SUPABASE_CHAVE = env.chave;

  try {
    const mod = require('../backend/src/licenca/configuracao.js');
    return mod;
  } finally {
    if (antes.u === undefined) delete process.env.PONTO_SUPABASE_URL;
    else process.env.PONTO_SUPABASE_URL = antes.u;
    if (antes.c === undefined) delete process.env.PONTO_SUPABASE_CHAVE;
    else process.env.PONTO_SUPABASE_CHAVE = antes.c;
    delete require.cache[alvo];
  }
}

// 1. Arquivo com valores de exemplo + PADRAO real: o exemplo do ARQUIVO e'
//    ignorado e vale o PADRAO. E' o caso do licenca.ini que o dono tinha em
//    C:\sistema\Controle_de_Ponto antes do git pull.
const pacoteReal = lerComEnv({});
const comExemplo = fs.readFileSync(caminho, 'utf8');
fs.writeFileSync(caminho, comExemplo.split('\n').map((l) =>
  l.startsWith('url=') ? 'url=https://SEU-PROJETO.supabase.co'
  : l.startsWith('chave=') ? 'chave=sb_publishable_SUA_CHAVE_AQUI'
  : l).join('\n'), 'utf8');
const lidoExemplo = pacoteReal.ler(pasta);
checa('exemplo no ARQUIVO e ignorado: vale o PADRAO do pacote',
  lidoExemplo.url === pacoteReal.PADRAO.url && lidoExemplo.chave === pacoteReal.PADRAO.chave,
  JSON.stringify({ url: lidoExemplo.url, chave: lidoExemplo.chave }));
checa('com PADRAO real, o pacote fica configurado mesmo com exemplo no arquivo',
  lidoExemplo.configurado === true);

// 2. PADRAO de exemplo (pacote nao ativado) -> configurado=false.
//    Sem isso o pacote entregue por engano abriria a administracao: a
//    consulta cairia em 'offline', que NAO bloqueia.
const pacoteSemAtivar = lerComEnv({
  url: 'https://SEU-PROJETO.supabase.co',
  chave: 'sb_publishable_SUA_CHAVE_AQUI',
});
const lidoSemAtivar = pacoteSemAtivar.ler(pasta);
checa('PADRAO de exemplo (pacote nao ativado): configurado=false',
  lidoSemAtivar.configurado === false,
  'configurado=' + lidoSemAtivar.configurado);
checa('pacote nao ativado resolve url vazia (leva a sem_chave)',
  lidoSemAtivar.url === '' && lidoSemAtivar.chave === '',
  JSON.stringify({ url: lidoSemAtivar.url, chave: lidoSemAtivar.chave }));

// volta o arquivo ao estado que o resto do arquivo espera
fs.writeFileSync(caminho, comExemplo, 'utf8');

/* ---------------------------------------------------------------------- */
/* 4. configurado=false enquanto os padroes do pacote nao forem trocados  */
/* ---------------------------------------------------------------------- */
// Com o PADRAO do pacote ja' preenchido, um arquivo so' com CNPJ herda a
// url/chave reais e FICA configurado. "Nao configurado" e' o caso do
// PADRAO de exemplo, coberto acima com lerComEnv.
checa('com CNPJ e PADRAO real: configurado', lido.configurado === true,
  'configurado=' + lido.configurado + ' padroes=' + lido.padroesSubstituidos);

/* ---------------------------------------------------------------------- */
/* 5. Com os padroes substituidos, fica configurado                       */
/* ---------------------------------------------------------------------- */
conf.gravar(pasta, {
  cnpj: '11222333000181',
  url: 'https://abcd.supabase.co',
  chave: 'sb_publishable_realkey',
});
const pronto = conf.ler(pasta);
checa('CNPJ + url + chave reais: configurado', pronto.configurado === true);
checa('mantem o CNPJ ao regravar url/chave', pronto.cnpj === '11222333000181');

/* ---------------------------------------------------------------------- */
/* 6. nao perde o criado_em ao regravar                                   */
/* ---------------------------------------------------------------------- */
const antes = fs.readFileSync(caminho, 'utf8');
checa('grava criado_em', /criado_em=/.test(antes));
conf.gravar(pasta, { cnpj: '11222333000182' });
const depois = fs.readFileSync(caminho, 'utf8');
const criado1 = (antes.match(/criado_em=(\S+)/) || [])[1];
const criado2 = (depois.match(/criado_em=(\S+)/) || [])[1];
checa('regravar preserva criado_em', criado1 === criado2, criado1 + ' vs ' + criado2);

/* ---------------------------------------------------------------------- */
/* 7. ida e volta do INI preserva valores com caractere especial          */
/* ---------------------------------------------------------------------- */
const redondo = conf.lerIni(conf.escreverIni({
  'licenca.cnpj': '00.000.000/E08G-12',
  'licenca.url': 'https://x.supabase.co/v1',
}));
checa('escrever+ler preserva CNPJ alfanumerico',
  redondo['licenca.cnpj'] === '00.000.000/E08G-12', redondo['licenca.cnpj']);
checa('escrever+ler preserva URL com caminho',
  redondo['licenca.url'] === 'https://x.supabase.co/v1');

/* ---------------------------------------------------------------------- */
/* 8. arquivo corrompido nao derruba                                      */
/* ---------------------------------------------------------------------- */
fs.writeFileSync(caminho, '\u0000\u0001lixo binario\u0002', 'utf8');
const corrompido = conf.ler(pasta);
checa('arquivo corrompido devolve objeto sem lancar', typeof corrompido === 'object');
checa('arquivo corrompido nao fica configurado', corrompido.configurado === false);

/* ---------------------------------------------------------------------- */
/* 9. PONTO_LICENCA_INI manda o caminho                                   */
/* ---------------------------------------------------------------------- */
const outro = path.join(pasta, 'custom.ini');
process.env.PONTO_LICENCA_INI = outro;
checa('respeita PONTO_LICENCA_INI', conf.caminhoArquivo('/qualquer') === outro);

console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
fs.rmSync(pasta, { recursive: true, force: true });
process.exit(falhas ? 1 : 0);
