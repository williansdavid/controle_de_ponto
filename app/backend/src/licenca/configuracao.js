// ============================================================================
// Configuracao da licenca — arquivo licenca.ini
//
// ---------------------------------------------------------------------------
// DECISAO: O CNPJ FICA EM TEXTO PURO. NAO E CRIPTOGRAFADO.
// ---------------------------------------------------------------------------
// O plano anterior era AES-256-GCM com chave derivada do MachineGuid. Revisto
// depois de olhar o que a criptografia realmente protege aqui:
//
// 1. O CNPJ nao e segredo. E' dado publico: qualquer pessoa consulta o CNPJ
//    de qualquer empresa no site da Receita. Criptografar dado publico nao
//    protege nada.
//
// 2. Quem quer burlar tem caminho mais curto. O sistema pergunta o CNPJ ao
//    instalar; quem quer escapar digita um CNPJ qualquer. Criptografia no
//    arquivo nao impede isso em nenhum momento.
//
// 3. A protecao REAL e do lado do servidor: a tabela licencas_ponto do
//    Supabase so tem os CNPJs que voce cadastrou. CNPJ fora dela devolve
//    0 linhas e a administracao bloqueia. Nenhuma alteracao no arquivo do
//    cliente contorna isso.
//
// 4. O custo da criptografia e' alto. Chave derivada do MachineGuid quebra
//    quando: o Windows e' reinstalado, o disco e' clonado, a maquina e'
//    trocada, o MachineGuid muda por politica de dominio. Em todos esses
//    casos o CLIENTE QUE PAGA fica bloqueado e liga para voce. Trocar um
//    risco teorico por um chamado de suporte real e' mau negocio.
//
// Se um dia for necessario impedir a copia da pasta instalada para outra
// maquina, o caminho certo e' registrar a maquina no servidor (tabela
// licencas_ponto_maquinas, ja criada) e decidir la — nao esconder o CNPJ
// num arquivo que o cliente controla.
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

// ---------------------------------------------------------------------------
// URL e chave sao IGUAIS PARA TODOS e publicas por natureza (a chave
// publicavel do Supabase e' feita para ficar dentro do instalador).
// Por isso ficam aqui, no codigo, e nao no arquivo do cliente: menos coisa
// para instalar errado.
//
// PREENCHA ANTES DE GERAR O PACOTE. O CLI avisa se estiver vazio.
// ---------------------------------------------------------------------------
// Ordem de precedencia para a URL e a chave do Supabase (as duas sao iguais
// para todos os clientes e publicas por natureza):
//
//   1. variavel de ambiente  PONTO_SUPABASE_URL / PONTO_SUPABASE_CHAVE
//   2. constante abaixo, preenchida ANTES de gerar o pacote
//
// A variavel de ambiente existe para TRES casos concretos:
//   - testar a ligacao agora, sem editar codigo;
//   - apontar para o Supabase falso da bateria de testes;
//   - trocar a chave numa urgencia (chave vazada) sem regerar o pacote.
//
// Ela NAO substitui o preenchimento abaixo: o pacote que vai para o cliente
// nao tem variavel de ambiente definida, entao cai na constante.
const PADRAO = {
  url: process.env.PONTO_SUPABASE_URL || 'https://xcdmscuerflngkbqegpv.supabase.co',
  chave: process.env.PONTO_SUPABASE_CHAVE || 'sb_publishable_hbvdKt5pYIJdiH5ldPqJMw_dLuLOYez',
};

const NOME_ARQUIVO = 'licenca.ini';

/**
 * Parser de INI simples (secao + chave=valor + comentario com # ou ;).
 * Sem dependencia: o projeto nao tem nenhuma e nao vai ganhar uma por causa
 * de um arquivo de 3 linhas.
 */
function lerIni(texto) {
  const dados = {};
  let secao = 'geral';

  for (const linha of String(texto).split(/\r?\n/)) {
    const limpa = linha.trim();
    if (limpa === '' || limpa.startsWith('#') || limpa.startsWith(';')) continue;

    const mSecao = limpa.match(/^\[([^\]]+)\]$/);
    if (mSecao) {
      secao = mSecao[1].trim().toLowerCase();
      continue;
    }

    const mChave = limpa.match(/^([^=]+)=(.*)$/);
    if (mChave) {
      const chave = mChave[1].trim().toLowerCase();
      const valor = mChave[2].trim();
      dados[secao + '.' + chave] = valor;
    }
  }

  return dados;
}

function escreverIni(dados) {
  const porSecao = new Map();
  for (const [k, v] of Object.entries(dados)) {
    const ponto = k.indexOf('.');
    const secao = ponto === -1 ? 'geral' : k.slice(0, ponto);
    const chave = ponto === -1 ? k : k.slice(ponto + 1);
    if (!porSecao.has(secao)) porSecao.set(secao, []);
    porSecao.get(secao).push([chave, v]);
  }

  const linhas = [];
  for (const [secao, pares] of porSecao) {
    if (linhas.length) linhas.push('');
    linhas.push('[' + secao + ']');
    for (const [chave, valor] of pares) linhas.push(chave + '=' + valor);
  }
  return linhas.join('\n') + '\n';
}

/**
 * Onde o arquivo mora.
 *
 * Na raiz da instalacao, ao lado de dados/ — e' o que o dono vai procurar
 * quando precisar conferir. Aceita override por variavel de ambiente, que e'
 * o que permite testar sem escrever na instalacao real.
 */
function caminhoArquivo(raiz) {
  if (process.env.PONTO_LICENCA_INI) return process.env.PONTO_LICENCA_INI;
  return path.join(raiz, NOME_ARQUIVO);
}

/**
 * Le a configuracao. Nunca lanca: arquivo ausente devolve os padroes com
 * configurado=false, porque um erro aqui nao pode derrubar o servidor.
 */
function ler(raiz) {
  const caminho = caminhoArquivo(raiz);

  let bruto = {};
  let existe = false;

  try {
    if (fs.existsSync(caminho)) {
      bruto = lerIni(fs.readFileSync(caminho, 'utf8'));
      existe = true;
    }
  } catch (erro) {
    return {
      ...PADRAO,
      cnpj: '',
      caminho,
      existe: false,
      configurado: false,
      erro: 'Falha ao ler ' + caminho + ': ' + erro.message,
    };
  }

  // Um valor de EXEMPLO gravado no arquivo nao conta como configuracao: cai
  // no PADRAO (que pode vir da variavel de ambiente). Sem isso, o
  // licenca.ini gravado por configurar-licenca.js guarda
  // "https://SEU-PROJETO.supabase.co" e ele venceria a variavel de ambiente —
  // a troca de chave por ambiente nao funcionaria com o arquivo ja' existente.
  const ehExemplo = (v) =>
    !v || v.includes('SEU-PROJETO') || v.includes('SUA_CHAVE');

  const url = ehExemplo(bruto['licenca.url']) ? PADRAO.url : bruto['licenca.url'];
  const chave = ehExemplo(bruto['licenca.chave']) ? PADRAO.chave : bruto['licenca.chave'];
  const cnpj = bruto['licenca.cnpj'] || '';

  // "Configurado" significa: tem CNPJ E os padroes do pacote foram
  // substituidos. Sem isso o sistema sobe, mas a licenca cai em sem_chave e
  // a administracao bloqueia — que e' o comportamento correto para instalacao
  // que ainda nao foi liberada.
  const padroesSubstituidos =
    !url.includes('SEU-PROJETO') && !chave.includes('SUA_CHAVE');

  // PACOTE NAO ATIVADO -> url e chave VAZIAS.
  //
  // MEDIDO: devolver o texto de exemplo ("https://SEU-PROJETO.supabase.co")
  // como se fosse configuracao fazia o sistema tentar consultar um servidor
  // que nao existe, cair em 'offline' e — como offline NAO bloqueia — a
  // administracao abria. Um pacote nao liberado funcionava para sempre, e
  // qualquer copia entregue por engano tambem.
  //
  // Vazio leva consultar() a devolver 'sem_chave', que e' o estado correto
  // para "este sistema ainda nao foi ativado": bloqueia a administracao.
  return {
    url: padroesSubstituidos ? url : '',
    chave: padroesSubstituidos ? chave : '',
    url_bruta: url,
    chave_bruta: chave,
    cnpj,
    caminho,
    existe,
    configurado: Boolean(cnpj) && padroesSubstituidos,
    padroesSubstituidos,
  };
}

/**
 * Grava a configuracao. Cria o arquivo com os padroes do pacote quando o
 * chamador nao informa url/chave, para o arquivo do cliente ficar completo
 * e legivel.
 */
function gravar(raiz, valores) {
  const caminho = caminhoArquivo(raiz);
  const atual = lerIni(fs.existsSync(caminho) ? fs.readFileSync(caminho, 'utf8') : '');

  if (valores.cnpj !== undefined) atual['licenca.cnpj'] = valores.cnpj;
  if (valores.url) atual['licenca.url'] = valores.url;
  if (valores.chave) atual['licenca.chave'] = valores.chave;

  // Nao grava valor de EXEMPLO no arquivo: se ficar gravado, congela e
  // impede a troca por variavel de ambiente ou por padrao novo do pacote.
  const exemplo = (v) => !v || v.includes('SEU-PROJETO') || v.includes('SUA_CHAVE');
  if (exemplo(atual['licenca.url'])) delete atual['licenca.url'];
  if (exemplo(atual['licenca.chave'])) delete atual['licenca.chave'];

  atual['licenca.criado_em'] = atual['licenca.criado_em'] || new Date().toISOString();

  fs.writeFileSync(caminho, escreverIni(atual), { encoding: 'utf8', mode: 0o600 });
  return caminho;
}

module.exports = {
  PADRAO,
  NOME_ARQUIVO,
  lerIni,
  escreverIni,
  caminhoArquivo,
  ler,
  gravar,
};
