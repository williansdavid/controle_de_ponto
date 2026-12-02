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
// O ARQUIVO recebe os padroes (fica completo e legivel para o dono), mas
// ler() NAO os trata como configuracao: url/chave resolvidas ficam vazias e
// consultar() devolve sem_chave, que bloqueia a administracao. Foi medido:
// tratar o texto de exemplo como configuracao abria a administracao de um
// pacote nao ativado.
// O arquivo NAO recebe mais o texto de exemplo: ele congelaria a
// configuracao e impediria a troca por variavel de ambiente ou por padrao
// novo do pacote (medido: com o exemplo gravado, PONTO_SUPABASE_URL era
// ignorada). O arquivo guarda so' o que varia por instalacao — o CNPJ.
const textoArquivo = fs.readFileSync(caminho, 'utf8');
checa('arquivo NAO congela url/chave de exemplo',
  !/SEU-PROJETO/.test(textoArquivo) && !/SUA_CHAVE/.test(textoArquivo),
  textoArquivo);
checa('arquivo guarda o CNPJ (o que varia por instalacao)',
  /cnpj=11222333000181/.test(textoArquivo), textoArquivo);
checa('ler() nao trata os padroes como configuracao',
  lido.url === '' && lido.chave === '',
  JSON.stringify({ url: lido.url, chave: lido.chave }));
checa('padroes crus ficam disponiveis para diagnostico',
  /SEU-PROJETO/.test(lido.url_bruta) && /SUA_CHAVE/.test(lido.chave_bruta));

/* ---------------------------------------------------------------------- */
/* 4. configurado=false enquanto os padroes do pacote nao forem trocados  */
/* ---------------------------------------------------------------------- */
checa('com CNPJ mas chave de exemplo: NAO esta configurado',
  lido.configurado === false,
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
