/**
 * testar-cnpj.js — normalizacao e digito verificador do CNPJ
 *
 * Prova o algoritmo contra os casos de referencia OFICIAIS e cobre os erros
 * de digitacao que vao acontecer na instalacao do cliente.
 *
 * Fonte do algoritmo: Nota Tecnica COCAD/SUARA/RFB n. 49/2024 e o manual de
 * calculo do DV publicado pela Receita em gov.br > CNPJ Alfanumerico.
 *
 * Nao precisa de servidor nem de banco.
 */
'use strict';

const cnpj = require('../backend/src/licenca/cnpj.js');

let ok = 0;
let falhas = 0;

function checa(nome, condicao, detalhe) {
  if (condicao) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (detalhe ? ' :: ' + detalhe : '')); }
}

/* ========================================================================= */
/* 1. Casos de referencia oficial                                            */
/* ========================================================================= */
console.log('--- casos de referencia ---');

checa('12.ABC.345/01DE-35 e valido (exemplo da Receita)',
  cnpj.validar('12.ABC.345/01DE-35').valido === true,
  cnpj.validar('12.ABC.345/01DE-35').motivo);

checa('DV de 12ABC34501DE e 35',
  cnpj.calcularDv('12ABC34501DE') === '35', cnpj.calcularDv('12ABC34501DE'));

checa('11.222.333/0001-81 e valido (exemplo numerico classico)',
  cnpj.validar('11.222.333/0001-81').valido === true,
  cnpj.validar('11.222.333/0001-81').motivo);

checa('DV de 112223330001 e 81',
  cnpj.calcularDv('112223330001') === '81', cnpj.calcularDv('112223330001'));

checa('00.000.000/E08G-12 e valido (1o CNPJ alfanumerico do pais)',
  cnpj.validar('00.000.000/E08G-12').valido === true,
  cnpj.validar('00.000.000/E08G-12').motivo);

checa('DV de 00000000E08G e 12',
  cnpj.calcularDv('00000000E08G') === '12', cnpj.calcularDv('00000000E08G'));

/* ========================================================================= */
/* 2. CNPJ numerico real continua valido                                     */
/* ========================================================================= */
console.log('\n--- CNPJ numerico ---');

checa('aceita sem mascara', cnpj.validar('11222333000181').valido === true);
checa('aceita minuscula nas letras', cnpj.validar('12.abc.345/01de-35').valido === true);
checa('aceita espacos em volta', cnpj.validar('  11.222.333/0001-81  ').valido === true);

/* ========================================================================= */
/* 3. Erros de digitacao — cada um com mensagem propria                      */
/* ========================================================================= */
console.log('\n--- rejeicoes ---');

const dvErrado = cnpj.validar('11.222.333/0001-82');
checa('rejeita DV errado', dvErrado.valido === false);
checa('mensagem de DV errado diz o DV certo',
  /termina em 82/.test(dvErrado.motivo) && /resulta em 81/.test(dvErrado.motivo),
  dvErrado.motivo);

const curto = cnpj.validar('112223330001');
checa('rejeita tamanho curto', curto.valido === false);
checa('mensagem de tamanho diz quantos vieram', /12/.test(curto.motivo), curto.motivo);

const longo = cnpj.validar('112223330001811');
checa('rejeita tamanho longo', longo.valido === false);

const letraNoDv = cnpj.validar('12.ABC.345/01DE-3A');
checa('rejeita letra no digito verificador', letraNoDv.valido === false);
checa('mensagem explica que as 2 ultimas sao numericas',
  /ultimas posicoes/.test(letraNoDv.motivo), letraNoDv.motivo);

checa('rejeita todos os zeros (passa no modulo 11 mas nao existe)',
  cnpj.validar('00.000.000/0000-00').valido === false,
  JSON.stringify(cnpj.validar('00.000.000/0000-00')));

checa('rejeita todos iguais (11.111.111/1111-11)',
  cnpj.validar('11.111.111/1111-11').valido === false);

const comAcento = cnpj.validar('11.222.333/0001-8Ç');
checa('rejeita caractere estranho', comAcento.valido === false);
checa('mensagem de caractere estranho e clara',
  /numeros e letras/.test(comAcento.motivo), comAcento.motivo);

checa('rejeita vazio', cnpj.validar('').valido === false);
checa('rejeita null', cnpj.validar(null).valido === false);
checa('rejeita undefined', cnpj.validar(undefined).valido === false);

/* ========================================================================= */
/* 4. Normalizacao e formatacao                                             */
/* ========================================================================= */
console.log('\n--- normalizacao/formatacao ---');

checa('normaliza mascara', cnpj.normalizar('11.222.333/0001-81') === '11222333000181');
checa('normaliza alfanumerico mantendo letras',
  cnpj.normalizar('00.000.000/E08G-12') === '00000000E08G12',
  cnpj.normalizar('00.000.000/E08G-12'));
checa('normaliza para maiuscula', cnpj.normalizar('12.abc.345/01de-35') === '12ABC34501DE35');
checa('dois CNPJs parecidos nao colidem na normalizacao',
  cnpj.normalizar('00.000.000/E08G-12') !== cnpj.normalizar('00.000.000/0000-12'));

checa('formata numerico', cnpj.formatar('11222333000181') === '11.222.333/0001-81');
checa('formata alfanumerico', cnpj.formatar('12ABC34501DE35') === '12.ABC.345/01DE-35',
  cnpj.formatar('12ABC34501DE35'));
checa('formata o que ja estava formatado', cnpj.formatar('11.222.333/0001-81') === '11.222.333/0001-81');
checa('nao formata o que nao tem 14', cnpj.formatar('123') === '123');

checa('raiz de 8 posicoes', cnpj.raiz('11.222.333/0001-81') === '11222333');
checa('raiz de alfanumerico', cnpj.raiz('12.ABC.345/01DE-35') === '12ABC345');

/* ========================================================================= */
/* 5. O erro classico: os dois DVs em paralelo                              */
/* ========================================================================= */
console.log('\n--- erro classico ---');

checa('calcularDigito(base de 12) da o PRIMEIRO dv',
  cnpj.calcularDigito('12ABC34501DE') === 3,
  'veio ' + cnpj.calcularDigito('12ABC34501DE'));

checa('calcularDigito(base de 13) da o SEGUNDO dv',
  cnpj.calcularDigito('12ABC34501DE3') === 5,
  'veio ' + cnpj.calcularDigito('12ABC34501DE3'));

checa('o segundo dv NAO sai da base de 12 (prova de que a ordem importa)',
  cnpj.calcularDigito('12ABC34501DE') !== cnpj.calcularDigito('12ABC34501DE3'));

/* ========================================================================= */
/* 6. Consistencia entre as funcoes                                         */
/* ========================================================================= */
console.log('\n--- consistencia ---');

checa('validar() concorda com calcularDv() em 200 CNPJs gerados', (() => {
  // Gera bases deterministicas, calcula o DV e valida o CNPJ completo.
  const letras = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let testados = 0;
  for (let i = 0; i < 200; i++) {
    let base = '';
    let semente = i * 7919 + 13;
    for (let j = 0; j < 12; j++) {
      semente = (semente * 31 + 17) % 36;
      base += letras[semente];
    }
    const dv = cnpj.calcularDv(base);
    if (!dv) return false;
    const r = cnpj.validar(base + dv);
    if (!r.valido) {
      console.log('      falhou em ' + base + dv + ': ' + r.motivo);
      return false;
    }
    testados++;
  }
  return testados === 200;
})());

checa('calcularDv devolve null para base de tamanho errado',
  cnpj.calcularDv('1122') === null);
checa('calcularDv devolve null para base com simbolo',
  cnpj.calcularDv('11222333000!') === null);

console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
process.exit(falhas ? 1 : 0);
