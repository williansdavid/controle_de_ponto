/**
 * calendario-cenarios.js — onde os cenarios do seed caem, em UMA fonte so'
 *
 * O DEFEITO QUE ORIGINOU ESTE ARQUIVO (02/12/2026)
 *
 * O seed colocava os cenarios nos 4 ultimos dias uteis (DU-1..DU-4) e as
 * suites recuavam a MESMA quantidade a partir de "hoje". Isso funciona 90% do
 * tempo e quebra sempre que os 4 dias uteis atravessam a virada do mes:
 *
 *   Rodando em 02/12/2026:
 *     DU-1 = 01/12 (Diego)     -> dezembro
 *     DU-2 = 30/11 (Carla)     -> NOVEMBRO
 *     DU-3 = 27/11 (Bruno)     -> NOVEMBRO
 *     DU-4 = 26/11 (todos ok)  -> NOVEMBRO
 *
 *   A suite de triagem consulta o mes de DU-1 (dezembro) porque e' o mes com
 *   "as 3 pendencias". So' uma das tres caiu la: backlog 1 em vez de 3, e as
 *   assercoes que procuram o colaborador sem marcacao falham. A suite de
 *   cadeia procura a lacuna da Carla (DU-2, novembro) numa consulta de
 *   dezembro: nao acha, e duas assercoes caem junto.
 *
 *   7 falhas, nenhuma no produto. Ja' tinham sido "aceitas" duas vezes como
 *   divida de teste. Aceitar de novo nao resolve: a versao que vai para o
 *   cliente precisa de uma bateria que possa rodar verde em QUALQUER dia.
 *
 * A CORRECAO
 *
 * Os cenarios passam a ser ancorados DENTRO de um mes, nao a N dias uteis
 * atras de hoje. redefine o par (mes, dia):
 *
 *   - o mes dos cenarios e' o mes de DU-1, que e' sempre o mes corrente
 *     quando hoje e' dia util, e o mes anterior quando hoje e' sabado ou
 *     domingo (nesses dias o recuo passa a virada);
 *   - dentro desse mes, os cenarios ocupam os 4 ultimos dias uteis
 *     ANTERIORES a hoje quando hoje pertence ao mes; senao, os 4 ultimos
 *     dias uteis do mes.
 *
 * Resultado: os 4 cenarios SEMPRE no mesmo mes, e as suites nao precisam
 * mais recuar nada — perguntam a este modulo qual e' o mes e qual e' a data
 * de cada cenario. Uma fonte, um calendario.
 *
 * Os dias de "colaborador_sem_marcacao" do mes anterior continuam vindo das
 * EXCECOES do seed, que nao tem relacao com estes cenarios.
 */
'use strict';

function doisDigitos(n) {
  return String(n).padStart(2, '0');
}

function formatarData(d) {
  return d.getFullYear() + '-' + doisDigitos(d.getMonth() + 1) + '-' + doisDigitos(d.getDate());
}

function ehDiaUtil(d) {
  const dow = d.getDay();
  return dow >= 1 && dow <= 5;
}

/** "YYYY-MM" -> "YYYY-MM" do mes anterior, com virada de ano. */
function mesAnterior(mes) {
  const [ano, m] = mes.split('-').map(Number);
  const absoluto = ano * 12 + (m - 1) - 1;
  const novoAno = Math.floor(absoluto / 12);
  const novoMes = ((absoluto % 12) + 12) % 12;
  return novoAno + '-' + doisDigitos(novoMes + 1);
}

/** Todos os dias uteis de um mes "YYYY-MM", em ordem crescente. */
function diasUteisDoMes(mes) {
  const [ano, m] = mes.split('-').map(Number);
  const total = new Date(ano, m, 0).getDate();
  const dias = [];
  for (let dia = 1; dia <= total; dia++) {
    const d = new Date(ano, m - 1, dia);
    if (ehDiaUtil(d)) dias.push(formatarData(d));
  }
  return dias;
}

/** Recua N dias uteis a partir de uma data (inclusive a propria data). */
function diasUteisAtras(quantidade, referencia) {
  const d = referencia ? new Date(referencia.getTime()) : new Date();
  let encontrados = 0;
  for (let i = 1; i <= 60; i++) {
    d.setDate(d.getDate() - 1);
    if (ehDiaUtil(d)) {
      encontrados++;
      if (encontrados === quantidade) return formatarData(d);
    }
  }
  throw new Error('Nao foi possivel encontrar ' + quantidade + ' dias uteis em 60 dias.');
}

/**
 * O calendario dos cenarios do seed.
 *
 * REGRA (e o porque de nao ser "N dias uteis atras de hoje"):
 *
 *   Os cenarios ocupam os ULTIMOS 4 DIAS UTEIS DO MES QUE NAO PASSARAM.
 *   Se o mes corrente ainda nao tem 4 dias uteis, os cenarios vao para os 4
 *   ultimos dias uteis do mes anterior.
 *
 * Por que: os 4 cenarios precisam estar no MESMO mes, porque as suites
 * consultam /api/triagem?mes=X e esperam ver os tres tipos de pendencia
 * juntos. Recuar N dias uteis de "hoje" atravessa a virada do mes em 4 dias
 * por mes, e nesses dias o backlog aparece partido.
 *
 * Nao ha cenario no futuro: o filtro e' por data <= hoje, e como a lista so'
 * tem dias uteis, sabado e domingo nunca entram.
 *
 * @param {Date} [agora] referencia; padrao "agora". Receber Date permite que o
 *   seed e as suites usem o MESMO instante (duas chamadas a new Date() na
 *   virada da meia-noite poderiam cair em dias diferentes).
 *
 * @returns {{
 *   mes: string, mesAnterior: string, hoje: string,
 *   DU4: string, DU3: string, DU2: string, DU1: string,
 *   datas: string[], usouMesAnterior: boolean
 * }}
 */
function calendario(agora) {
  const ref = agora ? new Date(agora.getTime()) : new Date();
  const hoje = formatarData(ref);
  const mesCorrente = hoje.slice(0, 7);

  // ESTRITAMENTE ANTERIORES A HOJE (04/12/2026).
  //
  // Era `d <= hoje`, e isso punha o cenario DU-1 EM HOJE. Duas consequencias:
  //
  // 1. A triagem so' conta pendencia em dia ENCERRADO (data < hoje), porque
  //    o dia corrente ainda pode receber batida. O cenario de hoje nao
  //    aparecia e o backlog vinha 2 em vez de 3.
  // 2. O proprio re-seed recusa semear marcacao no dia corrente
  //    (`Marcacoes hoje: esperado 0`), entao o seed produzia um estado que
  //    ele mesmo reprovava.
  //
  // Decisao do dono (04/12/2026): o seed NAO semeia hoje. Os cenarios ocupam
  // os ultimos 4 dias uteis JA' ENCERRADOS; se o mes ainda nao tem 4, eles
  // vao para o mes anterior inteiro. Custo aceito: nos primeiros 4 dias uteis
  // do mes o mes corrente fica sem cenario — que e' a verdade dele, nao um
  // defeito.
  const uteisCorrentes = diasUteisDoMes(mesCorrente).filter((d) => d < hoje);

  let mes = mesCorrente;
  let ultimos = uteisCorrentes.slice(-4);
  let usouMesAnterior = false;

  if (ultimos.length < 4) {
    // Inicio de mes (menos de 4 dias uteis ja' ocorridos): usa o mes anterior
    // inteiro. Acontece nos primeiros dias de TODO mes, inclusive quando o
    // dia 1 cai em sexta e o 2 e' sabado.
    mes = mesAnterior(mesCorrente);
    ultimos = diasUteisDoMes(mes).slice(-4);
    usouMesAnterior = true;
  }

  if (ultimos.length < 4) {
    // Mes anterior sem 4 dias uteis nao existe no calendario gregoriano
    // (o menor mes tem 20 dias uteis). Se chegar aqui, o calculo esta'
    // errado e e' melhor falhar alto do que semear cenario em data errada.
    throw new Error('Nao foi possivel determinar 4 dias uteis para os cenarios em ' + hoje);
  }

  return {
    mes,
    mesAnterior: mesAnterior(mes),
    hoje,
    DU4: ultimos[0],
    DU3: ultimos[1],
    DU2: ultimos[2],
    DU1: ultimos[3],
    datas: ultimos,
    usouMesAnterior,
  };
}

module.exports = {
  calendario,
  diasUteisAtras,
  diasUteisDoMes,
  mesAnterior,
  formatarData,
  ehDiaUtil,
  doisDigitos,
};
