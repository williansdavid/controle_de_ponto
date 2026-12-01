// ============================================================================
// Teste das telas administrativas — Etapa 9
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000, e o banco com o seed
// aplicado (rode `node re-seed.js` — versao 5 ou superior, que gera os
// cenarios em dias uteis).
//
// CORRECAO v2 (09/11/2026):
//
//  1. SENHAS DE TESTE. A v1 usava 'Teste2026senha' e 'Teste2026admin'. A
//     politica do senha.js recusa qualquer senha que contenha uma das
//     sequencias obvias, e a lista inclui 'senha' e 'admin'. As duas eram
//     recusadas com SENHA_FRACA e o teste falhava em cascata. Agora usa
//     SENHA_TESTE, que nao contem nenhuma palavra da lista.
//
//  2. VERIFICACAO DO RODAPE. A v1 procurava a string 'Etapa 8 - marcacao'
//     no app.js e falhava se encontrasse. Mas o PROPRIO COMENTARIO de
//     cabecalho do app.js cita essa string ao explicar a correcao, o que
//     gerava falso positivo. A verificacao passou a olhar o mapa ROTULOS e
//     a funcao atualizarRodape, que sao o criterio real.
//
//  3. ABORTO EM ID NULO. A v1 seguia adiante quando o colaborador de teste
//     nao era criado, e as chamadas seguintes usavam 'null' na URL,
//     produzindo falhas em cascata com mensagem enganosa. Agora o teste
//     aborta com mensagem clara.
//
// Uso: node testar-frontend-admin.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const FRONTEND = path.resolve(__dirname, '..', 'frontend');
const BACKEND_SRC = path.resolve(__dirname, '..', 'backend', 'src');

const ADMIN_USUARIO = 'willians.david';
const ADMIN_SENHA = 'ponto123';
const COLAB_USUARIO = 'ana.ribeiro';
const COLAB_SENHA = 'ponto123';

/**
 * Senha que passa na politica de forca do senha.js.
 *
 * Requisitos: minimo 8 caracteres, ao menos uma letra e um numero, sem
 * nenhuma sequencia da lista SEQUENCIAS_OBVIAS ('123456', 'abcdef', 'qwerty',
 * 'senha', 'password', 'admin', 'ponto123', '111111', '000000', ...) e sem
 * o mesmo caractere repetido quatro vezes seguidas.
 *
 * 'Qp7lumZt' atende a todos.
 */
const SENHA_TESTE = 'Qp7lumZt';

const SUFIXO = String(Date.now()).slice(-6);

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

function lerArquivoFront(relativo) {
  const completo = path.join(FRONTEND, relativo);

  if (!fs.existsSync(completo)) return null;

  const conteudo = fs.readFileSync(completo, 'utf8');

  if (relativo.endsWith('.js')) {
    try {
      new vm.Script(conteudo, { filename: relativo });
    } catch (e) {
      console.log('    sintaxe invalida em ' + relativo + ': ' + e.message);
      return null;
    }
  }

  return conteudo;
}

async function pegar(caminho, token) {
  const cabecalhos = {};

  if (token) cabecalhos.Authorization = 'Bearer ' + token;

  const r = await fetch(BASE + caminho, { headers: cabecalhos });

  return { status: r.status, corpo: await r.json().catch(() => null) };
}

async function enviar(metodo, caminho, corpo, token) {
  const cabecalhos = { 'Content-Type': 'application/json' };

  if (token) cabecalhos.Authorization = 'Bearer ' + token;

  const r = await fetch(BASE + caminho, {
    method: metodo,
    headers: cabecalhos,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });

  return { status: r.status, corpo: await r.json().catch(() => null) };
}

async function main() {
  console.log('\nTeste das telas administrativas — Etapa 9\n');

  // =========================================================================
  // 1. Arquivos da entrega
  // =========================================================================
  console.log('Arquivos da entrega');

  const adminCss = lerArquivoFront('css/admin.css');
  verificar('Existe: css/admin.css', Boolean(adminCss));

  if (adminCss) {
    verificar('admin.css nao redefine :root (consome base.css)',
      !/:root\s*\{/.test(adminCss));
    verificar('admin.css tem grade do hub', adminCss.includes('admin-hub-grade'));
    verificar('admin.css tem bloco de vigencia', adminCss.includes('escala-vigencia'));
    verificar('admin.css tem badge de papel', adminCss.includes('papel-badge'));
  }

  const adminJs = lerArquivoFront('js/telas/admin.js');
  verificar('Existe: js/telas/admin.js', Boolean(adminJs));

  if (adminJs) {
    verificar('admin.js expoe Telas.admin', adminJs.includes('Telas.admin'));
    verificar('admin.js valida sessao admin', adminJs.includes('ponto.sessao.admin'));
    verificar('admin.js navega ao login sem sessao', adminJs.includes("ir('login')"));
  }

  const colaboradoresJs = lerArquivoFront('js/telas/colaboradores.js');
  verificar('Existe: js/telas/colaboradores.js', Boolean(colaboradoresJs));

  if (colaboradoresJs) {
    verificar('colaboradores.js expoe Telas.colaboradores',
      colaboradoresJs.includes('Telas.colaboradores'));
    verificar('colaboradores.js usa Api.criarColaborador',
      colaboradoresJs.includes('Api.criarColaborador'));
    verificar('colaboradores.js usa Api.atualizarColaborador',
      colaboradoresJs.includes('Api.atualizarColaborador'));
    verificar('colaboradores.js usa Api.alterarSenha',
      colaboradoresJs.includes('Api.alterarSenha'));
    verificar('colaboradores.js tem campo de papel',
      colaboradoresJs.includes('col-papel'));
    verificar('colaboradores.js bloqueia duplo envio',
      colaboradoresJs.includes('estado.enviando'));
  }

  const escalaJs = lerArquivoFront('js/telas/escala.js');
  verificar('Existe: js/telas/escala.js', Boolean(escalaJs));

  if (escalaJs) {
    verificar('escala.js expoe Telas.escala', escalaJs.includes('Telas.escala'));
    verificar('escala.js usa Api.criarEscala', escalaJs.includes('Api.criarEscala'));
    verificar('escala.js usa Api.listarEscalas', escalaJs.includes('Api.listarEscalas'));
    verificar('escala.js usa Api.escalaVigente', escalaJs.includes('Api.escalaVigente'));
    verificar('escala.js alterna semanal e excecao',
      escalaJs.includes('semanal') && escalaJs.includes('excecao'));
    verificar('escala.js mostra conflito de sobreposicao',
      escalaJs.includes('sobreposicao'));
  }

  const indexHtml = lerArquivoFront('index.html');
  verificar('Existe: index.html', Boolean(indexHtml));

  if (indexHtml) {
    verificar('index.html carrega css/admin.css', indexHtml.includes('/css/admin.css'));
    verificar('index.html carrega telas/admin.js', indexHtml.includes('/js/telas/admin.js'));
    verificar('index.html carrega telas/colaboradores.js',
      indexHtml.includes('/js/telas/colaboradores.js'));
    verificar('index.html carrega telas/escala.js', indexHtml.includes('/js/telas/escala.js'));

    const posAdminJs = indexHtml.indexOf('/js/telas/admin.js');
    const posAppJs = indexHtml.indexOf('/js/app.js');

    verificar('telas administrativas vem ANTES de app.js',
      posAdminJs > 0 && posAppJs > 0 && posAdminJs < posAppJs);
  }

  const appJs = lerArquivoFront('js/app.js');
  verificar('Existe: js/app.js', Boolean(appJs));

  if (appJs) {
    verificar('app.js registra a rota admin', appJs.includes("registrar('admin'"));
    verificar('app.js registra a rota colaboradores',
      appJs.includes("registrar('colaboradores'"));
    verificar('app.js registra a rota escala', appJs.includes("registrar('escala'"));

    // O criterio real do rodape dinamico e o mapa ROTULOS + a funcao
    // atualizarRodape. A v1 verificava a AUSENCIA da string antiga, o que
    // gerava falso positivo: o proprio comentario de cabecalho do app.js
    // cita 'Etapa 8 - marcacao' ao explicar a correcao.
    verificar('app.js tem mapa de rotulos do rodape',
      appJs.includes('var ROTULOS') && appJs.includes('atualizarRodape'));
    verificar('app.js mapeia a rota admin no rodape',
      /admin:\s*'Area administrativa'|admin:\s*'Administra/.test(appJs));
    verificar('app.js mapeia a rota colaboradores no rodape',
      /colaboradores:\s*'Colaboradores'/.test(appJs));
    // A assercao antiga procurava a string de UMA linha
    //   addEventListener('hashchange', atualizarRodape)
    // mas o handler passou a fazer duas coisas (rodape + topo), em tres
    // linhas. O criterio certo nao e o texto exato: e que exista um listener
    // de hashchange que CHAME atualizarRodape dentro dele.
    const blocoHash = appJs.slice(
      appJs.indexOf("addEventListener('hashchange'"),
      appJs.indexOf("addEventListener('hashchange'") + 200
    );
    verificar('app.js chama atualizarRodape no hashchange',
      appJs.includes("addEventListener('hashchange'") &&
      blocoHash.includes('atualizarRodape'),
      'bloco: ' + blocoHash.replace(/\s+/g, ' ').slice(0, 90));
  }

  // =========================================================================
  // 2. Autenticacao administrativa
  // =========================================================================
  console.log('\nAutenticacao administrativa');

  const loginAdmin = await enviar('POST', '/api/admin/login', {
    usuario: ADMIN_USUARIO,
    senha: ADMIN_SENHA,
  });

  verificar('login admin devolve 200', loginAdmin.status === 200,
    'status ' + loginAdmin.status);

  const tokenAdmin = loginAdmin.corpo && loginAdmin.corpo.token;
  verificar('login admin devolve token', typeof tokenAdmin === 'string');
  verificar('login admin devolve tipo admin',
    loginAdmin.corpo && loginAdmin.corpo.tipo === 'admin');

  const loginColab = await enviar('POST', '/api/admin/login', {
    usuario: COLAB_USUARIO,
    senha: COLAB_SENHA,
  });

  verificar('colaborador sem papel admin recebe 403', loginColab.status === 403,
    'status ' + loginColab.status);

  if (!tokenAdmin) {
    console.log('\nABORTADO: sem token admin, nao ha como testar cadastro e escala.');
    console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
    process.exitCode = 1;
    return;
  }

  // =========================================================================
  // 3. Contratos que a tela consome
  // =========================================================================
  console.log('\nContratos que a tela consome');

  // desde 01/12 a rota exige sessao administrativa (sessaoAdmin)
  const lista = await pegar('/api/colaboradores', tokenAdmin);
  verificar('GET /api/colaboradores devolve 200', lista.status === 200);

  const totalColabs = lista.corpo && lista.corpo.colaboradores
    ? lista.corpo.colaboradores.length
    : -1;

  verificar('lista tem os colaboradores do seed', totalColabs >= 6,
    'total ' + totalColabs);

  // =========================================================================
  // 4. Criacao de colaborador (colaborador)
  // =========================================================================
  console.log('\nCadastro de colaborador pela API (o que a tela chama)');

  const novoColab = {
    nome: 'Teste Interface Colab ' + SUFIXO,
    matricula: 'T' + SUFIXO,
    usuario: 'teste.if.colab' + SUFIXO,
    senha: SENHA_TESTE,
    cargo: 'Analista de Teste',
    papel: 'colaborador',
    ativo: true,
  };

  const criarColab = await enviar('POST', '/api/colaboradores', novoColab, tokenAdmin);

  verificar('POST /api/colaboradores devolve 201', criarColab.status === 201,
    'status ' + criarColab.status + ' ' + JSON.stringify(criarColab.corpo || {}).slice(0, 200));

  const idColab = criarColab.corpo && criarColab.corpo.colaborador
    ? criarColab.corpo.colaborador.id
    : null;

  // --- aborto explicito se o colaborador nao foi criado ------------------
  if (!idColab) {
    console.log('\nABORTADO: o colaborador de teste nao foi criado.');
    console.log('Os testes de detalhe, escala e sobreposicao dependem dele.');
    console.log('Verifique a mensagem de erro do POST acima.');
    console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam\n');
    process.exitCode = 1;
    return;
  }

  {
    // A rota de detalhe exige sessao administrativa desde 01/12 (sessaoAdmin).
    // Antes o teste chamava sem token e passava porque a rota estava aberta.
    const detalhe = await pegar('/api/colaboradores/' + idColab, tokenAdmin);

    verificar('GET detalhe confirma o registro', detalhe.status === 200);
    verificar('registro gravado tem o mesmo nome',
      detalhe.corpo && detalhe.corpo.colaborador.nome === novoColab.nome);
    verificar('registro gravado tem o mesmo usuario',
      detalhe.corpo && detalhe.corpo.colaborador.usuario === novoColab.usuario);
    verificar('registro NAO expoe senha_hash',
      detalhe.corpo && !JSON.stringify(detalhe.corpo).includes('senha_hash'));
  }

  // =========================================================================
  // 5. Criacao de colaborador ADMIN pelo cadastro
  // =========================================================================
  console.log('\nCadastro de administrador pela API');

  const novoAdmin = {
    nome: 'Teste Interface Admin ' + SUFIXO,
    matricula: 'U' + SUFIXO,
    usuario: 'teste.if.admin' + SUFIXO,
    senha: SENHA_TESTE,
    cargo: 'Administrador de Teste',
    papel: 'admin',
    ativo: true,
  };

  const criarAdmin = await enviar('POST', '/api/colaboradores', novoAdmin, tokenAdmin);

  verificar('POST com papel admin devolve 201', criarAdmin.status === 201,
    'status ' + criarAdmin.status + ' ' + JSON.stringify(criarAdmin.corpo || {}).slice(0, 200));

  const idAdmin = criarAdmin.corpo && criarAdmin.corpo.colaborador
    ? criarAdmin.corpo.colaborador.id
    : null;

  if (idAdmin) {
    const loginNovo = await enviar('POST', '/api/admin/login', {
      usuario: novoAdmin.usuario,
      senha: novoAdmin.senha,
    });

    verificar('novo admin autentica em /api/admin/login', loginNovo.status === 200,
      'status ' + loginNovo.status);
    verificar('novo admin recebe token', Boolean(loginNovo.corpo && loginNovo.corpo.token));
    verificar('novo admin recebe tipo admin',
      loginNovo.corpo && loginNovo.corpo.tipo === 'admin');
  }

  // =========================================================================
  // 6. Escala — vigencia semanal
  // =========================================================================
  console.log('\nEscala: vigencia semanal pela API');

  const vigencia = {
    tipo: 'trabalho',
    dia_semana: 3,
    hora_entrada: '08:00',
    hora_saida_almoco: '12:00',
    hora_retorno_almoco: '13:00',
    hora_saida: '17:00',
    vigencia_inicio: '2026-01-05',
    vigencia_fim: null,
  };

  const criarVig = await enviar(
    'POST',
    '/api/colaboradores/' + idColab + '/escala',
    vigencia,
    tokenAdmin
  );

  verificar('POST escala semanal devolve 201', criarVig.status === 201,
    'status ' + criarVig.status + ' ' + JSON.stringify(criarVig.corpo || {}).slice(0, 200));

  if (criarVig.status === 201 && criarVig.corpo && criarVig.corpo.escala) {
    const e = criarVig.corpo.escala;

    verificar('vigencia tem tipo trabalho', e.tipo === 'trabalho');
    verificar('vigencia tem carga liquida calculada',
      Number.isFinite(e.carga_liquida_min) && e.carga_liquida_min === 480,
      'carga: ' + e.carga_liquida_min);
    verificar('vigencia tem intervalo calculado',
      Number.isFinite(e.intervalo_min) && e.intervalo_min === 60,
      'intervalo: ' + e.intervalo_min);
    verificar('vigencia semanal tem dia_semana', e.dia_semana === 3);
    verificar('vigencia semanal nao tem data_especifica',
      e.data_especifica === null || e.data_especifica === undefined);
  }

  // =========================================================================
  // 7. Escala — excecao pontual
  // =========================================================================
  console.log('\nEscala: excecao pontual pela API');

  const excecao = {
    tipo: 'trabalho',
    data_especifica: '2026-01-10',
    hora_entrada: '09:00',
    hora_saida_almoco: '12:00',
    hora_retorno_almoco: '13:00',
    hora_saida: '15:00',
    vigencia_inicio: '2026-01-05',
    vigencia_fim: null,
  };

  const criarExc = await enviar(
    'POST',
    '/api/colaboradores/' + idColab + '/escala',
    excecao,
    tokenAdmin
  );

  verificar('POST excecao pontual devolve 201', criarExc.status === 201,
    'status ' + criarExc.status + ' ' + JSON.stringify(criarExc.corpo || {}).slice(0, 200));

  if (criarExc.status === 201 && criarExc.corpo && criarExc.corpo.escala) {
    const e = criarExc.corpo.escala;

    verificar('excecao tem dia_semana nulo',
      e.dia_semana === null || e.dia_semana === undefined);
    verificar('excecao tem data_especifica preenchida',
      e.data_especifica === '2026-01-10');
  }

  // =========================================================================
  // 8. Resolucao por data
  // =========================================================================
  console.log('\nResolucao por data');

  {
    const porData = await pegar(
      '/api/escalas/vigente?colaboradorId=' + idColab + '&data=2026-01-10',
      tokenAdmin
    );

    verificar('resolucao devolve 200', porData.status === 200);
    verificar('resolucao encontra a excecao',
      porData.corpo && porData.corpo.encontrada === true);
    verificar('resolucao devolve a hora da excecao',
      porData.corpo && porData.corpo.escala &&
      porData.corpo.escala.hora_entrada === '09:00',
      'entrada: ' + (porData.corpo && porData.corpo.escala
        ? porData.corpo.escala.hora_entrada : 'sem escala'));

    const outraData = await pegar(
      '/api/escalas/vigente?colaboradorId=' + idColab + '&data=2026-01-07',
      tokenAdmin
    );

    verificar('resolucao em outro dia usa a vigencia semanal',
      outraData.corpo && outraData.corpo.encontrada === true &&
      outraData.corpo.escala && outraData.corpo.escala.hora_entrada === '08:00',
      'entrada: ' + (outraData.corpo && outraData.corpo.escala
        ? outraData.corpo.escala.hora_entrada : 'sem escala'));

    const diaSemVigencia = await pegar(
      '/api/escalas/vigente?colaboradorId=' + idColab + '&data=2026-01-06',
      tokenAdmin
    );

    verificar('dia sem vigencia devolve encontrada false',
      diaSemVigencia.corpo && diaSemVigencia.corpo.encontrada === false);
  }

  // =========================================================================
  // 9. Sobreposicao
  // =========================================================================
  console.log('\nRecusa de sobreposicao');

  {
    const sobreposta = {
      tipo: 'trabalho',
      dia_semana: 3,
      hora_entrada: '10:00',
      hora_saida_almoco: '14:00',
      hora_retorno_almoco: '15:00',
      hora_saida: '19:00',
      vigencia_inicio: '2026-02-01',
      vigencia_fim: null,
    };

    const resultado = await enviar(
      'POST',
      '/api/colaboradores/' + idColab + '/escala',
      sobreposta,
      tokenAdmin
    );

    verificar('vigencia sobreposta devolve 409', resultado.status === 409,
      'status ' + resultado.status + ' ' + JSON.stringify(resultado.corpo || {}).slice(0, 200));
    verificar('codigo VIGENCIA_SOBREPOSTA',
      resultado.corpo && resultado.corpo.erro === 'VIGENCIA_SOBREPOSTA');
    verificar('resposta traz o registro em conflito',
      resultado.corpo && resultado.corpo.conflito);
  }

  // =========================================================================
  // 10. Limpeza
  // =========================================================================
  console.log('\nLimpeza do ambiente');

  try {
    const banco = require(path.join(BACKEND_SRC, 'config', 'banco.js'));
    const obter = banco.obterBanco || banco.banco || banco;
    const conexao = typeof obter === 'function' ? obter() : obter;

    if (conexao && typeof conexao.prepare === 'function') {
      [idColab, idAdmin].filter(Boolean).forEach(function (id) {
        conexao.prepare('DELETE FROM escala WHERE colaborador_id = ?').run(id);
        conexao.prepare('DELETE FROM marcacao WHERE colaborador_id = ?').run(id);
        conexao.prepare('DELETE FROM sessao WHERE colaborador_id = ?').run(id);
        conexao.prepare('DELETE FROM evento_auditoria WHERE usuario_id = ?').run(id);
        conexao.prepare('DELETE FROM colaborador WHERE id = ?').run(id);
      });

      const depois = await pegar('/api/colaboradores', tokenAdmin);
      const total = depois.corpo && depois.corpo.colaboradores
        ? depois.corpo.colaboradores.length
        : -1;

      verificar('lista voltou ao tamanho do seed (>= 6)', total >= 6, 'total: ' + total);
    }
  } catch (e) {
    console.log('    aviso: falha na limpeza: ' + e.message);
  }

  // =========================================================================
  // Resumo
  // =========================================================================
  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam');

  if (falhou > 0) {
    console.log('(Servidor em ' + BASE + '? Banco com seed? Rode node re-seed.js.)\n');
  }

  console.log('');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error('\nFalha no teste: ' + e.message);
  console.error(e.stack);
  process.exitCode = 1;
});