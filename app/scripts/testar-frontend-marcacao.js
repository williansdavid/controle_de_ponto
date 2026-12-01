// ============================================================================
// Teste da tela de marcacao — Etapa 8
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000.
//
// ---------------------------------------------------------------------------
// CORRECAO v3 (06/11/2026)
//
// A v2 usava 'elaine.ferreira' fixa. Na terceira execucao o ciclo dela ja
// estava completo (proximo: null), e o teste falhou em tres verificacoes
// que nao tinham defeito nenhum:
//
//   estado do login devolve proximo :: proximo: null
//   marcacao devolve 201 :: 409 CICLO_COMPLETO
//   marcacao volta a funcionar apos destravamento :: 409 CICLO_COMPLETO
//
// O backend estava certo: recusou marcar com o ciclo fechado. O defeito era
// do teste, que assumia um colaborador com batidas disponiveis.
//
// A v3 escolhe dinamicamente o colaborador:
//   1. Le GET /api/colaboradores.
//   2. Para cada um, tenta login com a senha padrao do seed.
//   3. Le o estado do dia e descarta quem tem cicloCompleto: true.
//   4. Descarta tambem quem marcou nos ultimos 60 s (evita MARCACAO_DUPLICADA).
//   5. Usa o primeiro elegivel.
//
// Se nenhum estiver elegivel, o teste PARA e explica como resolver
// (rodar re-seed.js), em vez de reportar falhas falsas.
//
// Outras correcoes da v3:
//   - A injecao de relogio e testada mesmo quando nao ha marcacao valida,
//     porque ela nao depende de janela de 60 s.
//   - O teste imprime QUAL colaborador escolheu e por que, para o operador
//     saber se o estado do seed esta interferindo.
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const FRONTEND = path.resolve(__dirname, '..', 'frontend');

const PASTA_DADOS_CANDIDATAS = [
  'C:\\sistema\\Controle_de_Ponto\\dados',
  path.resolve(__dirname, '..', '..', 'dados'),
  path.resolve(__dirname, '..', 'dados'),
  path.resolve(__dirname, '..', 'backend', 'dados'),
  'C:\\ProgramData\\SistemaPonto',
];

const SENHA_PADRAO = 'ponto123';

let passou = 0;
let falhou = 0;

function verificar(desc, cond, det = '') {
  if (cond) {
    console.log('  OK   ' + desc);
    passou++;
  } else {
    console.log('  FALHA ' + desc + (det ? ' :: ' + det : ''));
    falhou++;
  }
}

function dormir(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/* Token de admin: GET /api/colaboradores passou a exigir sessao. */
let TOKEN = null;

async function pegar(caminho) {
  const cabecalhos = TOKEN ? { Authorization: 'Bearer ' + TOKEN } : {};
  const r = await fetch(BASE + caminho, { headers: cabecalhos });
  const tipo = r.headers.get('content-type') || '';
  const corpo = tipo.includes('json') ? await r.json().catch(() => null)
    : { _texto: true, conteudo: await r.text().catch(() => '') };
  return { status: r.status, tipo, corpo };
}

async function enviar(caminho, corpo, token) {
  const cabecalhos = { 'Content-Type': 'application/json' };
  if (token) cabecalhos.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + caminho, {
    method: 'POST',
    headers: cabecalhos,
    body: JSON.stringify(corpo || {}),
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

async function enviarCmHeader(caminho, corpo, headerNome, headerValor, metodo) {
  const cabecalhos = {
    'Content-Type': 'application/json',
    [headerNome]: headerValor,
  };
  const r = await fetch(BASE + caminho, {
    method: metodo || 'POST',
    headers: cabecalhos,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  return { status: r.status, corpo: await r.json().catch(() => null) };
}

function lerSegredo() {
  for (const pasta of PASTA_DADOS_CANDIDATAS) {
    const arquivo = path.join(pasta, '.segredo-teste');
    try {
      if (fs.existsSync(arquivo)) {
        const valor = fs.readFileSync(arquivo, 'utf8').trim();
        if (valor) return { segredo: valor, caminho: arquivo };
      }
    } catch (_) { /* tenta a proxima */ }
  }
  return null;
}

/**
 * Hora local 'HH:MM:SS' do momento atual, para comparar com o horario
 * da ultima marcacao. Usado apenas para estimar a janela de 60 s antes
 * do primeiro login.
 */
function segundosDesde(horarioHm) {
  if (typeof horarioHm !== 'string') return null;
  const m = /^(\d{2}):(\d{2})$/.exec(horarioHm);
  if (!m) return null;

  const agora = new Date();
  const alvo = new Date(
    agora.getFullYear(), agora.getMonth(), agora.getDate(),
    Number(m[1]), Number(m[2]), 0
  );

  const diff = Math.round((agora.getTime() - alvo.getTime()) / 1000);
  return diff < 0 ? diff + 86400 : diff;
}

/**
 * Escolhe um colaborador elegivel para o teste de marcacao.
 *
 * Elegivel = login funciona E ciclo do dia nao esta completo E a ultima
 * marcacao tem mais de 60 s (para nao colidir com MARCACAO_DUPLICADA).
 */
async function escolherColaborador() {
  const lista = await pegar('/api/colaboradores');

  if (!lista.corpo || !Array.isArray(lista.corpo.colaboradores)) {
    // Alguns backends devolvem 'dados' em vez de 'colaboradores'
    const alternativo = lista.corpo && (lista.corpo.dados || lista.corpo.itens);
    if (!Array.isArray(alternativo)) return null;
    lista.corpo.colaboradores = alternativo;
  }

  const candidatos = [];
  const descartados = [];

  for (const c of lista.corpo.colaboradores) {
    if (c.ativo !== undefined && c.ativo !== 1) {
      descartados.push({ nome: c.nome, motivo: 'inativo' });
      continue;
    }
    if (!c.usuario) {
      descartados.push({ nome: c.nome, motivo: 'sem usuario' });
      continue;
    }

    const login = await enviar('/api/ponto/login', {
      usuario: c.usuario,
      senha: SENHA_PADRAO,
    });

    if (login.status !== 200) {
      descartados.push({ nome: c.nome, motivo: 'login falhou (' + login.status + ')' });
      continue;
    }

    const estado = await pegar('/api/ponto/estado?colaboradorId=' + c.id);
    const dia = estado.corpo && estado.corpo.estado;

    if (!dia) {
      descartados.push({ nome: c.nome, motivo: 'estado vazio' });
      continue;
    }

    if (dia.cicloCompleto) {
      descartados.push({ nome: c.nome, motivo: 'ciclo completo hoje' });
      continue;
    }

    // Ultima marcacao dentro da janela de 60 s?
    const ultima = Array.isArray(dia.marcacoes) && dia.marcacoes.length > 0
      ? dia.marcacoes[dia.marcacoes.length - 1]
      : null;

    let segundosUltima = null;
    if (ultima && ultima.horario) {
      segundosUltima = segundosDesde(ultima.horario);
    }

    if (segundosUltima !== null && segundosUltima >= 0 && segundosUltima < 62) {
      descartados.push({
        nome: c.nome,
        motivo: 'marcou ha ' + segundosUltima + 's',
      });
      continue;
    }

    candidatos.push({
      id: c.id,
      nome: c.nome,
      usuario: c.usuario,
      total: dia.total,
      proximo: dia.proximo,
      proximoRotulo: dia.proximoRotulo,
      segundosUltima,
    });
  }

  return { candidatos, descartados, total: lista.corpo.colaboradores.length };
}

async function main() {
  console.log('\nTeste da tela de marcacao — Etapa 8\n');

  /* Login de admin: a leitura de /api/colaboradores exige sessao desde o
   * fechamento das rotas administrativas. */
  {
    const r = await fetch(BASE + '/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json().catch(() => null);
    TOKEN = j && j.token ? j.token : null;
    if (!TOKEN) console.log('AVISO: login admin falhou (' + r.status + ')');
  }

  // =========================================================================
  // 1. Arquivos da etapa
  // =========================================================================
  console.log('Arquivos da etapa');

  for (const rel of ['js/telas/marcacao.js', 'css/marcacao.css']) {
    const completo = path.join(FRONTEND, rel);
    verificar('Existe: ' + rel, fs.existsSync(completo), completo);
  }

  const caminhoJs = path.join(FRONTEND, 'js/telas/marcacao.js');
  if (fs.existsSync(caminhoJs)) {
    try {
      new vm.Script(fs.readFileSync(caminhoJs, 'utf8'), { filename: 'marcacao.js' });
      verificar('Sintaxe valida: js/telas/marcacao.js', true);
    } catch (e) {
      verificar('Sintaxe valida: js/telas/marcacao.js', false, e.message);
    }
  }

  const indexTxt = fs.readFileSync(path.join(FRONTEND, 'index.html'), 'utf8');
  verificar('index.html carrega js/telas/marcacao.js',
    indexTxt.includes('/js/telas/marcacao.js'));
  verificar('index.html carrega css/marcacao.css',
    indexTxt.includes('/css/marcacao.css'));
  verificar('marcacao.js vem antes de app.js',
    indexTxt.indexOf('/js/telas/marcacao.js') < indexTxt.indexOf('/js/app.js'));

  const css = await pegar('/css/marcacao.css');
  verificar('GET /css/marcacao.css devolve 200', css.status === 200);

  const jsM = await pegar('/js/telas/marcacao.js');
  verificar('GET /js/telas/marcacao.js devolve 200', jsM.status === 200);
  verificar('marcacao.js expoe Telas.marcacao',
    jsM.corpo._texto && jsM.corpo.conteudo.includes('global.Telas.marcacao = montar'));

  const appJs = await pegar('/js/app.js');
  verificar('app.js registra a rota marcacao',
    appJs.corpo._texto && appJs.corpo.conteudo.includes("'marcacao'"));

  // =========================================================================
  // 2. Escolha do colaborador elegivel
  // =========================================================================
  console.log('\nEscolha do colaborador para o teste');

  const escolha = await escolherColaborador();

  if (!escolha) {
    verificar('GET /api/colaboradores devolve lista', false);
    console.log('\nNao foi possivel ler a lista de colaboradores.');
    process.exitCode = 1;
    return;
  }

  console.log('    Colaboradores avaliados: ' + escolha.total);
  if (escolha.descartados.length > 0) {
    escolha.descartados.forEach((d) => {
      console.log('      - ' + d.nome + ': ' + d.motivo);
    });
  }

  verificar('existe colaborador elegivel para testar', escolha.candidatos.length > 0,
    escolha.candidatos.length === 0 ? 'todos com ciclo completo ou marcacao recente' : '');

  if (escolha.candidatos.length === 0) {
    console.log('\nNenhum colaborador disponivel para o teste de marcacao.');
    console.log('Todos ja completaram o ciclo hoje ou marcaram ha menos de 60 s.');
    console.log('\nPara resolver:');
    console.log('  cd C:\\sistema\\Controle_de_Ponto\\app\\scripts');
    console.log('  node re-seed.js');
    console.log('\nO re-seed apaga os dados de teste e recoloca os cenarios do zero.');
    console.log('A injecao de relogio NAO depende de colaborador, entao ela sera testada.\n');
  }

  const alvo = escolha.candidatos[0];

  if (alvo) {
    console.log('    Escolhido: ' + alvo.nome + ' (' + alvo.usuario + ', id ' + alvo.id + ')');
    console.log('    Batidas hoje: ' + alvo.total + ', proximo: ' +
      (alvo.proximo || 'nenhum') + ' (' + (alvo.proximoRotulo || '-') + ')');
  }

  // =========================================================================
  // 3. Contrato do estado do dia
  // =========================================================================
  console.log('\nContrato de GET /api/ponto/estado');

  if (alvo) {
    const est = await pegar('/api/ponto/estado?colaboradorId=' + alvo.id);
    verificar('status 200', est.status === 200, 'status ' + est.status);

    const dia = est.corpo && est.corpo.estado;
    verificar('devolve objeto estado', dia && typeof dia === 'object');

    if (dia) {
      verificar('estado.data existe', typeof dia.data === 'string');
      verificar('estado.marcacoes e array', Array.isArray(dia.marcacoes));
      verificar('estado.total e numero', Number.isInteger(dia.total));
      verificar('estado.ciclo e array de 4',
        Array.isArray(dia.ciclo) && dia.ciclo.length === 4,
        'ciclo: ' + (Array.isArray(dia.ciclo) ? dia.ciclo.length : 'N/A'));
      verificar('estado.cicloCompleto e booleano',
        typeof dia.cicloCompleto === 'boolean');

      verificar('cada item do ciclo tem tipo/rotulo/feito/proximo',
        Array.isArray(dia.ciclo) && dia.ciclo.every((it) =>
          typeof it.tipo === 'string' &&
          typeof it.rotulo === 'string' &&
          typeof it.feito === 'boolean' &&
          typeof it.proximo === 'boolean'
        ));

      if (dia.marcacoes.length > 0) {
        verificar('cada marcacao tem tipo/rotulo/horario',
          dia.marcacoes.every((m) =>
            typeof m.tipo === 'string' &&
            typeof m.rotulo === 'string' &&
            /^\d{2}:\d{2}$/.test(m.horario)));
      }

      const apontados = dia.ciclo ? dia.ciclo.filter((i) => i.proximo).length : -1;
      verificar('no maximo um item e o proximo', apontados <= 1, 'proximos: ' + apontados);

      if (!dia.cicloCompleto) {
        verificar('se ciclo nao completo, existe proximo',
          dia.ciclo && dia.ciclo.some((i) => i.proximo));
      }
    }
  } else {
    console.log('    (pulado: sem colaborador elegivel)');
  }

  // =========================================================================
  // 4. Marcacao valida
  // =========================================================================
  console.log('\nMarcacao valida');

  let marcacaoOk = false;
  let janelaSegundos = 60;

  if (alvo) {
    const login2 = await enviar('/api/ponto/login', {
      usuario: alvo.usuario,
      senha: SENHA_PADRAO,
    });
    verificar('novo login devolve 200', login2.status === 200);

    const proximoAgora = login2.corpo && login2.corpo.estado.proximo;
    verificar('estado do login devolve proximo', typeof proximoAgora === 'string',
      'proximo: ' + proximoAgora);

    if (typeof proximoAgora === 'string') {
      const marcou = await enviar(
        '/api/ponto/marcar', { tipo: proximoAgora }, login2.corpo.token
      );
      verificar('marcacao devolve 201', marcou.status === 201,
        'status ' + marcou.status + ' ' + JSON.stringify(marcou.corpo).slice(0, 140));

      if (marcou.status === 201) {
        marcacaoOk = true;
        verificar('marcacao devolve objeto marcacao',
          marcou.corpo.marcacao && typeof marcou.corpo.marcacao === 'object');
        verificar('marcacao.tipo confere',
          marcou.corpo.marcacao && marcou.corpo.marcacao.tipo === proximoAgora);
        verificar('marcacao.horario em HH:MM',
          marcou.corpo.marcacao && /^\d{2}:\d{2}$/.test(marcou.corpo.marcacao.horario));
        verificar('marcacao devolve relogio.fonte',
          marcou.corpo.relogio && typeof marcou.corpo.relogio.fonte === 'string');
      }
    }
  } else {
    console.log('    (pulado: sem colaborador elegivel)');
  }

  // =========================================================================
  // 5. Dupla marcacao < 60 s
  // =========================================================================
  console.log('\nDupla marcacao em menos de 60 s');

  if (marcacaoOk && alvo) {
    const login3 = await enviar('/api/ponto/login', {
      usuario: alvo.usuario,
      senha: SENHA_PADRAO,
    });
    const respDupla = await enviar(
      '/api/ponto/marcar',
      { tipo: login3.corpo.estado.proximo },
      login3.corpo.token
    );

    verificar('devolve 409', respDupla.status === 409, 'status ' + respDupla.status);
    verificar('codigo MARCACAO_DUPLICADA',
      respDupla.corpo && respDupla.corpo.erro === 'MARCACAO_DUPLICADA',
      respDupla.corpo ? respDupla.corpo.erro : 'sem corpo');
    verificar('devolve esperar_segundos maior que zero',
      respDupla.corpo && Number.isFinite(respDupla.corpo.esperar_segundos) &&
      respDupla.corpo.esperar_segundos > 0,
      respDupla.corpo ? 'esperar: ' + respDupla.corpo.esperar_segundos : 'sem corpo');

    if (respDupla.corpo && Number.isFinite(respDupla.corpo.esperar_segundos)) {
      janelaSegundos = respDupla.corpo.esperar_segundos + 3;
      console.log('    janela efetiva informada pelo backend: ' +
        respDupla.corpo.esperar_segundos + 's');
    }
  } else {
    console.log('    (pulado: a marcacao valida nao passou)');
  }

  // =========================================================================
  // 6. Divergencia de relogio -> RELOGIO_DIVERGENTE
  //
  // Nao depende de colaborador com ciclo aberto: a injecao produz 409
  // RELOGIO_DIVERGENTE antes da checagem de ciclo. Por isso roda sempre.
  // =========================================================================
  console.log('\nBloqueio por relogio divergente');

  const localizado = lerSegredo();

  if (!localizado) {
    console.log('    ATENCAO: arquivo .segredo-teste nao encontrado.');
    PASTA_DADOS_CANDIDATAS.forEach((p) => console.log('      ' + p));
    falhou++;
  } else {
    console.log('    segredo encontrado em ' + localizado.caminho);

    if (marcacaoOk) {
      console.log('    aguardando ' + janelaSegundos + 's da janela de dupla marcacao...');
      await dormir(janelaSegundos * 1000);
    }

    const injetar = await enviarCmHeader(
      '/api/ponto/_teste/relogio',
      { derivaSegundos: 600, ttlMs: 60000 },
      'X-Teste-Relogio',
      localizado.segredo
    );

    verificar('injecao de relogio devolve 200', injetar.status === 200,
      'status ' + injetar.status + ' ' + JSON.stringify(injetar.corpo).slice(0, 140));

    if (injetar.status === 200) {
      verificar('injecao reporta marcacao negada',
        injetar.corpo.verificacao && injetar.corpo.verificacao.permite === false,
        'permite: ' + (injetar.corpo.verificacao && injetar.corpo.verificacao.permite));

      const alvoBloqueio = alvo || escolha.candidatos[0] ||
        (escolha.descartados[0] && null);

      // Precisa de UM colaborador valido para logar, mesmo com ciclo completo:
      // o bloqueio de relogio vem antes da checagem de ciclo no backend.
      const usuarioParaBloqueio = alvo
        ? alvo.usuario
        : (escolha.descartados.length > 0 ? null : null);

      _ = usuarioParaBloqueio; // referencia defensiva

      // Se nao ha alvo elegivel, tenta o primeiro colaborador com login valido
      let usuarioBloqueio = alvo && alvo.usuario;

      if (!usuarioBloqueio) {
        const listaRapida = await pegar('/api/colaboradores');
        const arr = listaRapida.corpo && (listaRapida.corpo.colaboradores ||
          listaRapida.corpo.dados || listaRapida.corpo.itens);

        if (Array.isArray(arr)) {
          for (const c of arr) {
            if (!c.usuario) continue;
            const teste = await enviar('/api/ponto/login', {
              usuario: c.usuario,
              senha: SENHA_PADRAO,
            });
            if (teste.status === 200) { usuarioBloqueio = c.usuario; break; }
          }
        }
      }

      if (usuarioBloqueio) {
        const login4 = await enviar('/api/ponto/login', {
          usuario: usuarioBloqueio,
          senha: SENHA_PADRAO,
        });
        verificar('login durante injecao devolve 200', login4.status === 200,
          'status ' + login4.status);

        if (login4.status === 200) {
          const marcarBloq = await enviar(
            '/api/ponto/marcar',
            { tipo: login4.corpo.estado.proximo || 'entrada' },
            login4.corpo.token
          );

          verificar('marcacao com deriva devolve 409', marcarBloq.status === 409,
            'status ' + marcarBloq.status + ' ' +
            JSON.stringify(marcarBloq.corpo).slice(0, 140));
          verificar('codigo RELOGIO_DIVERGENTE',
            marcarBloq.corpo && marcarBloq.corpo.erro === 'RELOGIO_DIVERGENTE',
            marcarBloq.corpo ? marcarBloq.corpo.erro : 'sem corpo');
        }
      } else {
        console.log('    (pulado: nenhum colaborador com login valido)');
      }
    }

    const limpar = await enviarCmHeader(
      '/api/ponto/_teste/relogio', null,
      'X-Teste-Relogio', localizado.segredo, 'DELETE'
    );
    verificar('destravamento devolve 200', limpar.status === 200, 'status ' + limpar.status);
    verificar('destravamento reporta marcacao liberada',
      limpar.corpo && limpar.corpo.verificacao && limpar.corpo.verificacao.permite === true,
      limpar.corpo ? 'permite: ' + limpar.corpo.verificacao.permite : 'sem corpo');

    // Depois de destravar, a marcacao volta a funcionar — mas APENAS se houver
    // colaborador com ciclo aberto. Caso contrario, registra como pulado.
    if (alvo && marcacaoOk) {
      const login5 = await enviar('/api/ponto/login', {
        usuario: alvo.usuario,
        senha: SENHA_PADRAO,
      });

      if (login5.status === 200 && login5.corpo.estado.proximo) {
        const marcarDepois = await enviar(
          '/api/ponto/marcar',
          { tipo: login5.corpo.estado.proximo },
          login5.corpo.token
        );
        verificar('marcacao volta a funcionar apos destravamento',
          marcarDepois.status === 201,
          'status ' + marcarDepois.status + ' ' +
          JSON.stringify(marcarDepois.corpo).slice(0, 140));
      } else {
        console.log('    (pulado: colaborador sem proximo passo apos o ciclo)');
      }
    }
  }

  // =========================================================================
  // 7. Codigos de erro tratados pela tela
  // =========================================================================
  console.log('\nCodigos de erro tratados pela tela');

  const conteudoMarcacao = jsM.corpo._texto ? jsM.corpo.conteudo : '';

  ['TIPO_INCORRETO', 'MARCACAO_DUPLICADA', 'RELOGIO_DIVERGENTE',
   'NAO_AUTENTICADO', 'CICLO_COMPLETO'].forEach((codigo) => {
    verificar('tela traduz ' + codigo, conteudoMarcacao.includes("'" + codigo + "'"));
  });

  verificar('tela usa Api.estadoDoDia', conteudoMarcacao.includes('Api.estadoDoDia'));
  verificar('tela usa Api.marcar', conteudoMarcacao.includes('Api.marcar'));
  verificar('tela usa Api.relogio', conteudoMarcacao.includes('Api.relogio'));
  verificar('tela bloqueia duplo clique (estado.enviando)',
    conteudoMarcacao.includes('estado.enviando'));
  verificar('tela redireciona ao expirar sessao', conteudoMarcacao.includes("ir('login')"));

  // =========================================================================
  // Resumo
  // =========================================================================
  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam');
  if (falhou > 0) {
    console.log('(O servidor esta rodando em ' + BASE + '?)\n');
  }
  console.log('');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error('\nFalha no teste: ' + e.message);
  console.error('O servidor esta rodando em ' + BASE + '?');
  process.exitCode = 1;
});