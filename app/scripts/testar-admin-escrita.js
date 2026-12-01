// ============================================================================
// Teste do backend administrativo de escrita — Etapa 8.5
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000.
//
// ---------------------------------------------------------------------------
// CORRECAO v3 (06/11/2026)
//
// A v2 encerrou com 83 verificacoes passando e 2 falhando, ambas por defeito
// do PROPRIO TESTE, nao do codigo:
//
// 1. "auditoria usa usuario_id" verificava !txt.includes('autor_id'). Mas o
//    cabecalho de rotas-admin.js explica em comentario que a versao anterior
//    usava autor_id — e a palavra aparecia no comentario, derrubando a
//    verificacao. Agora o teste remove comentarios antes de comparar.
//
// 2. "carga liquida calculada (8h - 1h = 420 min)" esperava 420. Os horarios
//    enviados (08:00, 12:00, 13:00, 17:00) dao jornada bruta de 540 min e
//    intervalo de 60 min, logo carga liquida de 480 min. O valor 420 seria
//    correto para jornada bruta de 480 min. O comentario estava errado; o
//    codigo do dominio estava certo.
// ---------------------------------------------------------------------------

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const BACKEND_SRC = path.resolve(__dirname, '..', 'backend', 'src');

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

/**
 * Remove comentarios de linha (// ...) e de bloco (/* ... *\/) de um fonte JS.
 * Usado para verificar o CODIGO sem que a documentacao sobre o que mudou
 * interfira na comparacao.
 */
function semComentarios(texto) {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

async function pegar(caminho) {
  const r = await fetch(BASE + caminho);
  const tipo = r.headers.get('content-type') || '';
  const corpo = tipo.includes('json') ? await r.json().catch(() => null)
    : { _texto: true, conteudo: await r.text().catch(() => '') };
  return { status: r.status, tipo, corpo };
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

/**
 * Abre o banco do sistema para criar a sessao admin.
 * Usa o modulo real do backend em vez de reimplementar o caminho.
 */
function abrirBanco() {
  const caminhoBanco = path.join(BACKEND_SRC, 'config', 'banco.js');
  if (!fs.existsSync(caminhoBanco)) return null;

  try {
    const moduloBanco = require(caminhoBanco);
    const obter = moduloBanco.obterBanco || moduloBanco.banco || moduloBanco;
    const banco = typeof obter === 'function' ? obter() : obter;
    if (banco && typeof banco.prepare === 'function') return banco;
  } catch (e) {
    console.error('    aviso: nao foi possivel abrir o banco via config/banco.js: ' + e.message);
  }

  return null;
}

function criarSessaoAdminNoBanco(banco, colaboradorId) {
  const caminhoModulo = path.join(BACKEND_SRC, 'seguranca', 'sessao.js');
  if (!fs.existsSync(caminhoModulo)) return null;

  try {
    const sessao = require(caminhoModulo);
    return sessao.criarSessaoAdmin(banco, colaboradorId) || null;
  } catch (e) {
    console.error('    aviso: falha ao criar sessao admin: ' + e.message);
    return null;
  }
}

/**
 * Remove o colaborador de teste e tudo o que depende dele.
 *
 * Ordem importa pelas FKs:
 *   1. escala       — CASCADE cobriria, mas explicitamos
 *   2. marcacao     — RESTRICT, tem que sair antes do colaborador
 *   3. status_dia, ajuste — RESTRICT
 *   4. sessao       — CASCADE
 *   5. evento_auditoria — sem FK de colaborador; limpamos por detalhe
 *   6. colaborador  — por ultimo
 */
function limparColaboradorDeTeste(banco, id) {
  if (!banco || !id) return { removido: false };

  try {
    banco.prepare('DELETE FROM escala WHERE colaborador_id = ?').run(id);
    banco.prepare('DELETE FROM marcacao WHERE colaborador_id = ?').run(id);
    banco.prepare('DELETE FROM status_dia WHERE colaborador_id = ?').run(id);
    banco.prepare('DELETE FROM ajuste WHERE colaborador_id = ?').run(id);
    banco.prepare('DELETE FROM sessao WHERE colaborador_id = ?').run(id);

    banco
      .prepare('DELETE FROM evento_auditoria WHERE detalhe LIKE ?')
      .run('%(alvo id ' + id + ')%');

    const resultado = banco.prepare('DELETE FROM colaborador WHERE id = ?').run(id);

    return { removido: resultado.changes > 0 };
  } catch (e) {
    console.error('    aviso: falha ao limpar colaborador ' + id + ': ' + e.message);
    return { removido: false, erro: e.message };
  }
}

const SUFIXO = String(Date.now()).slice(-6);
const NOVO_USUARIO = 'teste.escrita' + SUFIXO;
const NOVA_MATRICULA = 'X' + SUFIXO;
const SENHA_INICIAL = 'Teste2026inicial';
const SENHA_NOVA = 'Teste2026alterada';

async function main() {
  console.log('\nTeste do backend administrativo de escrita — Etapa 8.5\n');

  let banco = null;
  let idNovo = null;

  try {
    // =======================================================================
    // 1. Arquivos da etapa
    // =======================================================================
    console.log('Arquivos da etapa');

    const arquivos = [
      ['backend/src/dominio/colaborador.js', path.join(BACKEND_SRC, 'dominio', 'colaborador.js')],
      ['backend/src/dominio/escala.js', path.join(BACKEND_SRC, 'dominio', 'escala.js')],
      ['backend/src/seguranca/sessao.js', path.join(BACKEND_SRC, 'seguranca', 'sessao.js')],
      ['backend/src/seguranca/senha.js', path.join(BACKEND_SRC, 'seguranca', 'senha.js')],
      ['backend/src/rotas/rotas-admin.js', path.join(BACKEND_SRC, 'rotas', 'rotas-admin.js')],
    ];

    for (const [nome, completo] of arquivos) {
      verificar('Existe: ' + nome, fs.existsSync(completo), completo);
      if (fs.existsSync(completo)) {
        try {
          new vm.Script(fs.readFileSync(completo, 'utf8'), { filename: nome });
          verificar('Sintaxe valida: ' + nome, true);
        } catch (e) {
          verificar('Sintaxe valida: ' + nome, false, e.message);
        }
      }
    }

    const caminhoRotas = path.join(BACKEND_SRC, 'rotas', 'rotas-admin.js');
    if (fs.existsSync(caminhoRotas)) {
      const txt = fs.readFileSync(caminhoRotas, 'utf8');
      const codigo = semComentarios(txt);

      verificar('rota POST /api/colaboradores registrada',
        /roteador\.post\('\/api\/colaboradores'/.test(codigo));
      verificar('rota PUT /api/colaboradores/:id registrada',
        /roteador\.put\('\/api\/colaboradores\/:id'/.test(codigo));
      verificar('rota PUT /api/colaboradores/:id/senha registrada',
        /roteador\.put\('\/api\/colaboradores\/:id\/senha'/.test(codigo));
      verificar('rota POST /api/colaboradores/:id/escala registrada',
        /roteador\.post\('\/api\/colaboradores\/:id\/escala'/.test(codigo));
      verificar('rotas de escrita usam exigirSessaoAdmin',
        (codigo.match(/sessaoAdmin/g) || []).length >= 5);

      // Verificacao sobre o CODIGO, nao sobre a documentacao.
      verificar('auditoria grava em usuario_id (coluna real do schema)',
        codigo.includes('usuario_id'));
      verificar('auditoria NAO usa autor_id no codigo',
        !/\bautor_id\s*[,:)]/.test(codigo));
      verificar('auditoria NAO usa colaborador_id em evento_auditoria',
        !/INSERT INTO evento_auditoria[^;]*colaborador_id/.test(codigo));
    }

    const caminhoSessao = path.join(BACKEND_SRC, 'seguranca', 'sessao.js');
    if (fs.existsSync(caminhoSessao)) {
      const txt = fs.readFileSync(caminhoSessao, 'utf8');
      verificar('sessao.js expoe criarSessaoAdmin', txt.includes('criarSessaoAdmin'));
      verificar('sessao admin tem duracao propria (30 min)',
        txt.includes('VALIDADE_ADMIN_SEGUNDOS'));
      verificar('sessao de ponto mantem 25 segundos',
        txt.includes('VALIDADE_PONTO_SEGUNDOS'));
    }

    const caminhoEscala = path.join(BACKEND_SRC, 'dominio', 'escala.js');
    if (fs.existsSync(caminhoEscala)) {
      const txt = fs.readFileSync(caminhoEscala, 'utf8');
      const codigo = semComentarios(txt);

      verificar("escala so grava tipo 'trabalho' ou 'folga'",
        codigo.includes("'trabalho'") && codigo.includes("'folga'") &&
        !codigo.includes("tipo = 'excecao'") && !codigo.includes("tipo = 'vigencia'"));
      verificar('escala nao preenche dia_semana em excecao pontual',
        /dia_semana = null/.test(codigo));
    }

    // =======================================================================
    // 2. Preparacao: sessao admin e sessao de colaborador
    // =======================================================================
    console.log('\nSessoes para o teste');

    banco = abrirBanco();
    verificar('banco aberto para criar sessao admin', Boolean(banco));

    if (!banco) {
      console.log('\nSem acesso ao banco, o teste nao consegue emitir sessao admin.');
      console.log('Verifique config/banco.js e o caminho de PASTA_DADOS.');
      process.exitCode = 1;
      return;
    }

    const lista = await pegar('/api/colaboradores');
    const colaboradores = lista.corpo && lista.corpo.colaboradores;

    if (!Array.isArray(colaboradores) || colaboradores.length === 0) {
      console.log('\nNenhum colaborador no banco. Rode node re-seed.js.');
      process.exitCode = 1;
      return;
    }

    const admin = colaboradores.find((c) => c.usuario === 'willians.david') || colaboradores[0];
    const sessaoAdmin = criarSessaoAdminNoBanco(banco, admin.id);

    verificar('sessao admin criada', Boolean(sessaoAdmin && sessaoAdmin.token));
    verificar('sessao admin tem validade de 30 minutos',
      Boolean(sessaoAdmin) && sessaoAdmin.validadeSegundos === 1800,
      sessaoAdmin ? 'validade: ' + sessaoAdmin.validadeSegundos : 'sem sessao');

    if (!sessaoAdmin) {
      console.log('\nSem sessao admin nao e possivel testar as rotas de escrita.');
      process.exitCode = 1;
      return;
    }

    const tokenAdmin = sessaoAdmin.token;

    const loginColab = await enviar('POST', '/api/ponto/login', {
      usuario: admin.usuario,
      senha: 'ponto123',
    });

    const tokenColab = loginColab.corpo && loginColab.corpo.token;
    verificar('sessao de colaborador obtida para o teste de recusa',
      typeof tokenColab === 'string');

    // =======================================================================
    // 3. Sem sessao -> 401
    // =======================================================================
    console.log('\nRotas de escrita sem sessao devolvem 401');

    const semSessao = [
      ['POST', '/api/colaboradores', { nome: 'X', matricula: 'Y', usuario: 'zzz', senha: 'abcdefg1' }],
      ['PUT', '/api/colaboradores/1', { nome: 'Alterado' }],
      ['PUT', '/api/colaboradores/1/senha', { senhaAtual: 'a', senhaNova: 'b' }],
      ['POST', '/api/colaboradores/1/escala', { dia_semana: 1 }],
    ];

    for (const [metodo, caminho, corpo] of semSessao) {
      const r = await enviar(metodo, caminho, corpo, null);
      verificar(`${metodo} ${caminho} sem sessao -> 401`, r.status === 401,
        'status ' + r.status);
    }

    // =======================================================================
    // 4. Com sessao de colaborador -> 401
    // =======================================================================
    console.log('\nRotas de escrita com sessao de colaborador sao recusadas');

    for (const [metodo, caminho, corpo] of semSessao) {
      const r = await enviar(metodo, caminho, corpo, tokenColab);
      verificar(`${metodo} ${caminho} com sessao de colaborador -> 401`,
        r.status === 401, 'status ' + r.status);
    }

    // =======================================================================
    // 5. Criar colaborador
    // =======================================================================
    console.log('\nCriacao de colaborador');

    const novo = {
      nome: 'Colaborador Teste Escrita',
      matricula: NOVA_MATRICULA,
      usuario: NOVO_USUARIO,
      senha: SENHA_INICIAL,
      cargo: 'Analista de Teste',
    };

    const criado = await enviar('POST', '/api/colaboradores', novo, tokenAdmin);

    verificar('POST /api/colaboradores devolve 201', criado.status === 201,
      'status ' + criado.status + ' ' + JSON.stringify(criado.corpo).slice(0, 200));

    if (criado.status === 201 && criado.corpo && criado.corpo.colaborador) {
      const c = criado.corpo.colaborador;
      idNovo = c.id;

      verificar('registro gravado tem o mesmo nome', c.nome === novo.nome, 'nome: ' + c.nome);
      verificar('registro gravado tem a mesma matricula', c.matricula === novo.matricula,
        'matricula: ' + c.matricula);
      verificar('registro gravado tem o mesmo usuario (normalizado)',
        c.usuario === novo.usuario.toLowerCase(), 'usuario: ' + c.usuario);
      verificar('registro gravado tem o mesmo cargo', c.cargo === novo.cargo,
        'cargo: ' + c.cargo);
      verificar('registro gravado esta ativo', c.ativo === 1, 'ativo: ' + c.ativo);
      verificar('resposta NAO expoe senha_hash',
        !JSON.stringify(criado.corpo).includes('senha_hash'));

      const detalhe = await pegar('/api/colaboradores/' + idNovo);
      verificar('GET /api/colaboradores/:id confirma o registro',
        detalhe.status === 200 &&
        detalhe.corpo.colaborador.nome === novo.nome &&
        detalhe.corpo.colaborador.matricula === novo.matricula &&
        detalhe.corpo.colaborador.usuario === novo.usuario.toLowerCase());
      verificar('GET /api/colaboradores/:id NAO expoe senha_hash',
        !JSON.stringify(detalhe.corpo).includes('senha_hash'));
    }

    if (!idNovo) {
      console.log('\nSem colaborador criado, o restante do teste nao pode prosseguir.');
      return;
    }

    // =======================================================================
    // 6. Duplicidade
    // =======================================================================
    console.log('\nRecusa de duplicidade');

    const dupUsuario = await enviar('POST', '/api/colaboradores', {
      nome: 'Outro Nome Qualquer',
      matricula: 'Z' + SUFIXO,
      usuario: NOVO_USUARIO,
      senha: SENHA_INICIAL,
    }, tokenAdmin);

    verificar('usuario duplicado devolve 409', dupUsuario.status === 409,
      'status ' + dupUsuario.status);
    verificar('codigo do usuario duplicado e USUARIO_EM_USO',
      dupUsuario.corpo && dupUsuario.corpo.erro === 'USUARIO_EM_USO',
      dupUsuario.corpo ? dupUsuario.corpo.erro : 'sem corpo');

    const dupMatricula = await enviar('POST', '/api/colaboradores', {
      nome: 'Outro Nome Qualquer 2',
      matricula: NOVA_MATRICULA,
      usuario: 'outro.usuario' + SUFIXO,
      senha: SENHA_INICIAL,
    }, tokenAdmin);

    verificar('matricula duplicada devolve 409', dupMatricula.status === 409,
      'status ' + dupMatricula.status);
    verificar('codigo da matricula duplicada e MATRICULA_EM_USO',
      dupMatricula.corpo && dupMatricula.corpo.erro === 'MATRICULA_EM_USO',
      dupMatricula.corpo ? dupMatricula.corpo.erro : 'sem corpo');
    verificar('codigos de duplicidade sao DISTINTOS',
      dupUsuario.corpo && dupMatricula.corpo &&
      dupUsuario.corpo.erro !== dupMatricula.corpo.erro);

    // =======================================================================
    // 7. Politica de senha
    // =======================================================================
    console.log('\nPolitica de senha');

    const fraca = await enviar('POST', '/api/colaboradores', {
      nome: 'Colaborador Senha Fraca',
      matricula: 'W' + SUFIXO,
      usuario: 'fraco' + SUFIXO,
      senha: '123456',
    }, tokenAdmin);

    verificar('senha fraca devolve 400', fraca.status === 400, 'status ' + fraca.status);
    verificar('codigo da senha fraca e SENHA_FRACA',
      fraca.corpo && fraca.corpo.erro === 'SENHA_FRACA',
      fraca.corpo ? fraca.corpo.erro : 'sem corpo');

    // =======================================================================
    // 8. Atualizacao
    // =======================================================================
    console.log('\nAtualizacao de colaborador');

    const atualizado = await enviar('PUT', '/api/colaboradores/' + idNovo, {
      cargo: 'Coordenador de Teste',
    }, tokenAdmin);

    verificar('PUT /api/colaboradores/:id devolve 200', atualizado.status === 200,
      'status ' + atualizado.status);
    verificar('cargo foi atualizado',
      atualizado.corpo && atualizado.corpo.colaborador &&
      atualizado.corpo.colaborador.cargo === 'Coordenador de Teste',
      atualizado.corpo && atualizado.corpo.colaborador
        ? 'cargo: ' + atualizado.corpo.colaborador.cargo : 'sem corpo');
    verificar('alteracoes registradas na resposta',
      atualizado.corpo && Array.isArray(atualizado.corpo.alteracoes) &&
      atualizado.corpo.alteracoes.length > 0);

    // =======================================================================
    // 9. Escala
    // =======================================================================
    console.log('\nEscala: criacao por vigencia semanal');

    const escalaSegunda = await enviar('POST', '/api/colaboradores/' + idNovo + '/escala', {
      dia_semana: 1,
      hora_entrada: '08:00',
      hora_saida_almoco: '12:00',
      hora_retorno_almoco: '13:00',
      hora_saida: '17:00',
      vigencia_inicio: '2026-01-01',
    }, tokenAdmin);

    verificar('POST escala devolve 201', escalaSegunda.status === 201,
      'status ' + escalaSegunda.status + ' ' + JSON.stringify(escalaSegunda.corpo).slice(0, 200));

    if (escalaSegunda.status === 201 && escalaSegunda.corpo.escala) {
      const e = escalaSegunda.corpo.escala;
      verificar("tipo gravado e 'trabalho'", e.tipo === 'trabalho', 'tipo: ' + e.tipo);
      // Jornada 08:00-17:00 = 540 min brutos; intervalo 12:00-13:00 = 60 min;
      // carga liquida = 540 - 60 = 480 min (8 horas efetivas).
      verificar('carga liquida calculada (540 - 60 = 480 min)',
        e.carga_liquida_min === 480, 'carga: ' + e.carga_liquida_min);
      verificar('intervalo calculado (60 min)', e.intervalo_min === 60,
        'intervalo: ' + e.intervalo_min);
      verificar('dia_semana preenchido na vigencia semanal', e.dia_semana === 1,
        'dia_semana: ' + e.dia_semana);
      verificar('data_especifica nula na vigencia semanal',
        e.data_especifica === null, 'data_especifica: ' + e.data_especifica);
    }

    console.log('\nEscala: resolucao por data');

    const vigente = await pegar(
      '/api/escalas/vigente?colaboradorId=' + idNovo + '&data=2026-11-09'
    );

    verificar('resolucao por data encontra a vigencia',
      vigente.status === 200 && vigente.corpo.encontrada === true,
      'encontrada: ' + (vigente.corpo && vigente.corpo.encontrada));
    verificar('resolucao devolve a hora de entrada correta',
      vigente.corpo && vigente.corpo.escala &&
      vigente.corpo.escala.hora_entrada === '08:00',
      vigente.corpo && vigente.corpo.escala
        ? 'entrada: ' + vigente.corpo.escala.hora_entrada : 'sem escala');

    const semEscala = await pegar(
      '/api/escalas/vigente?colaboradorId=' + idNovo + '&data=2026-11-10'
    );

    verificar('dia sem vigencia devolve encontrada:false',
      semEscala.status === 200 && semEscala.corpo.encontrada === false,
      'encontrada: ' + (semEscala.corpo && semEscala.corpo.encontrada));

    console.log('\nEscala: excecao pontual');

    const excecao = await enviar('POST', '/api/colaboradores/' + idNovo + '/escala', {
      data_especifica: '2026-11-11',
      hora_entrada: '10:00',
      hora_saida_almoco: '14:00',
      hora_retorno_almoco: '15:00',
      hora_saida: '19:00',
    }, tokenAdmin);

    verificar('excecao pontual aceita (201)', excecao.status === 201,
      'status ' + excecao.status + ' ' + JSON.stringify(excecao.corpo).slice(0, 200));

    if (excecao.status === 201 && excecao.corpo.escala) {
      const e = excecao.corpo.escala;
      verificar('excecao tem dia_semana NULO (CHECK do schema)',
        e.dia_semana === null, 'dia_semana: ' + e.dia_semana);
      verificar('excecao tem data_especifica preenchida',
        e.data_especifica === '2026-11-11', 'data: ' + e.data_especifica);

      const resolvidaExcecao = await pegar(
        '/api/escalas/vigente?colaboradorId=' + idNovo + '&data=2026-11-11'
      );

      verificar('excecao tem precedencia sobre a vigencia semanal',
        resolvidaExcecao.corpo && resolvidaExcecao.corpo.origem === 'excecao',
        resolvidaExcecao.corpo ? 'origem: ' + resolvidaExcecao.corpo.origem : 'sem corpo');
    }

    console.log('\nEscala: recusa de sobreposicao');

    const sobreposta = await enviar('POST', '/api/colaboradores/' + idNovo + '/escala', {
      dia_semana: 1,
      hora_entrada: '09:00',
      hora_saida_almoco: '13:00',
      hora_retorno_almoco: '14:00',
      hora_saida: '18:00',
      vigencia_inicio: '2026-06-01',
    }, tokenAdmin);

    verificar('vigencia sobreposta devolve 409', sobreposta.status === 409,
      'status ' + sobreposta.status + ' ' + JSON.stringify(sobreposta.corpo).slice(0, 200));
    verificar('codigo da sobreposicao e VIGENCIA_SOBREPOSTA',
      sobreposta.corpo && sobreposta.corpo.erro === 'VIGENCIA_SOBREPOSTA',
      sobreposta.corpo ? sobreposta.corpo.erro : 'sem corpo');
    verificar('resposta da sobreposicao traz o registro em conflito',
      sobreposta.corpo && sobreposta.corpo.conflito &&
      typeof sobreposta.corpo.conflito === 'object');

    const escalaTerca = await enviar('POST', '/api/colaboradores/' + idNovo + '/escala', {
      dia_semana: 2,
      hora_entrada: '08:00',
      hora_saida_almoco: '12:00',
      hora_retorno_almoco: '13:00',
      hora_saida: '17:00',
      vigencia_inicio: '2026-01-01',
    }, tokenAdmin);

    verificar('vigencia em outro dia da semana e aceita (201)',
      escalaTerca.status === 201, 'status ' + escalaTerca.status);

    // =======================================================================
    // 10. Troca de senha
    // =======================================================================
    console.log('\nTroca de senha');

    const semSenhaAtual = await enviar('PUT', '/api/colaboradores/' + idNovo + '/senha', {
      senhaNova: SENHA_NOVA,
      confirmacao: SENHA_NOVA,
    }, tokenAdmin);

    verificar('troca sem senha atual devolve 400', semSenhaAtual.status === 400,
      'status ' + semSenhaAtual.status);

    const senhaAtualErrada = await enviar('PUT', '/api/colaboradores/' + idNovo + '/senha', {
      senhaAtual: 'SenhaErrada123',
      senhaNova: SENHA_NOVA,
      confirmacao: SENHA_NOVA,
    }, tokenAdmin);

    verificar('senha atual errada devolve 403', senhaAtualErrada.status === 403,
      'status ' + senhaAtualErrada.status);
    verificar('codigo da senha atual errada e SENHA_ATUAL_INCORRETA',
      senhaAtualErrada.corpo && senhaAtualErrada.corpo.erro === 'SENHA_ATUAL_INCORRETA',
      senhaAtualErrada.corpo ? senhaAtualErrada.corpo.erro : 'sem corpo');

    const trocada = await enviar('PUT', '/api/colaboradores/' + idNovo + '/senha', {
      senhaAtual: SENHA_INICIAL,
      senhaNova: SENHA_NOVA,
      confirmacao: SENHA_NOVA,
    }, tokenAdmin);

    verificar('troca de senha com dados validos devolve 200',
      trocada.status === 200, 'status ' + trocada.status + ' ' +
      JSON.stringify(trocada.corpo).slice(0, 160));

    const loginNova = await enviar('POST', '/api/ponto/login', {
      usuario: NOVO_USUARIO,
      senha: SENHA_NOVA,
    });

    verificar('login aceita a senha nova', loginNova.status === 200,
      'status ' + loginNova.status);

    const loginAntiga = await enviar('POST', '/api/ponto/login', {
      usuario: NOVO_USUARIO,
      senha: SENHA_INICIAL,
    });

    verificar('login recusa a senha antiga (401)', loginAntiga.status === 401,
      'status ' + loginAntiga.status);

    // =======================================================================
    // 11. Auditoria — colunas reais: tipo, detalhe, usuario_id
    // =======================================================================
    console.log('\nAuditoria das escritas');

    try {
      const eventos = banco
        .prepare(
          `SELECT tipo, detalhe, usuario_id
             FROM evento_auditoria
            WHERE detalhe LIKE ?
            ORDER BY id`
        )
        .all('%(alvo id ' + idNovo + ')%');

      verificar('eventos de auditoria gravados para o colaborador de teste',
        eventos.length > 0, 'eventos: ' + eventos.length);

      verificar("todos os eventos usam o tipo aceito pelo CHECK ('autorizacao_admin')",
        eventos.length > 0 && eventos.every((e) => e.tipo === 'autorizacao_admin'),
        'tipos: ' + [...new Set(eventos.map((e) => e.tipo))].join(','));

      const detalhes = eventos.map((e) => e.detalhe).join('\n');

      verificar('auditoria registra colaborador_criado',
        detalhes.includes('colaborador_criado'));
      verificar('auditoria registra colaborador_atualizado',
        detalhes.includes('colaborador_atualizado'));
      verificar('auditoria registra escala_criada',
        detalhes.includes('escala_criada'));
      verificar('auditoria registra senha_trocada',
        detalhes.includes('senha_trocada'));

      verificar('todo evento tem autor identificado (usuario_id)',
        eventos.length > 0 && eventos.every((e) => e.usuario_id !== null),
        'sem autor: ' + eventos.filter((e) => e.usuario_id === null).length);

      verificar('autor registrado e o administrador que executou',
        eventos.length > 0 && eventos.every((e) => e.usuario_id === admin.id),
        'ids: ' + [...new Set(eventos.map((e) => e.usuario_id))].join(','));
    } catch (e) {
      verificar('consulta de evento_auditoria funciona', false, e.message);
    }
  } finally {
    // =======================================================================
    // Limpeza: remove o colaborador de teste e tudo que depende dele
    // =======================================================================
    console.log('\nLimpeza do ambiente');

    if (banco && idNovo) {
      const limpeza = limparColaboradorDeTeste(banco, idNovo);
      verificar('colaborador de teste removido do banco', limpeza.removido,
        limpeza.erro || '');

      const depois = await pegar('/api/colaboradores');
      const total = depois.corpo && depois.corpo.colaboradores
        ? depois.corpo.colaboradores.length : -1;

      verificar('lista de colaboradores voltou ao tamanho anterior ao teste',
        total === 6, 'total: ' + total);
    } else {
      console.log('    (nada a limpar: nenhum colaborador foi criado)');
    }

    // =======================================================================
    // Resumo
    // =======================================================================
    console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam');
    if (falhou > 0) {
      console.log('(O servidor esta rodando em ' + BASE + '?)\n');
    }
    console.log('');
    process.exitCode = falhou === 0 ? 0 : 1;
  }
}

main().catch((e) => {
  console.error('\nFalha no teste: ' + e.message);
  console.error(e.stack);
  process.exitCode = 1;
});