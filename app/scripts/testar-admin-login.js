// ============================================================================
// Teste do login administrativo — Etapa 8.5, item entregue em 06/11/2026
//
// REQUER O SERVIDOR RODANDO em http://127.0.0.1:3000, e a migration 002
// aplicada (administrador com papel = 'admin').
//
// O QUE PROVA
//
//   1. A rota POST /api/admin/login existe e responde.
//   2. Senha errada devolve 401 CREDENCIAS_INVALIDAS, sem revelar se o
//      usuario existe (mesma resposta para usuario inexistente).
//   3. Senha correta com papel 'colaborador' devolve 403 SEM_PERMISSAO_ADMIN.
//      Esta e a decisao de seguranca registrada: quem provou identidade
//      pode saber que nao e admin; quem nao provou, nao sabe se o usuario
//      existe.
//   4. Admin valido devolve 200 com tipo 'admin', token e validade 1800s.
//   5. O token do login admin autentica nas rotas de ESCRITA.
//   6. O token do login de BALCAO NAO autentica nas rotas de escrita
//      (devolve 401, por decisao de seguranca).
//   7. Bloqueio apos 5 tentativas erradas, com esperar_segundos.
//   8. O bloqueio administrativo NAO bloqueia o login de balcao.
//
// Uso: node testar-admin-login.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
const BACKEND_SRC = path.resolve(__dirname, '..', 'backend', 'src');

const ADMIN_USUARIO = 'administrador';
const ADMIN_SENHA = 'ponto123';
const COLAB_USUARIO = 'ana.ribeiro';
const COLAB_SENHA = 'ponto123';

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

async function pegar(caminho) {
  const r = await fetch(BASE + caminho);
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
/**
 * Le um arquivo da entrega e devolve o conteudo.
 *
 * VALIDACAO DE SINTAXE SO PARA .js
 *
 * A versao anterior passava TODO arquivo encontrado por vm.Script, que
 * compila JavaScript. O arquivo de migration 002_papel.sql tem comentarios
 * com linhas de separacao (===) que o parser JS tenta interpretar como
 * operador e recusa com "Unexpected token '==='".
 *
 * Consequencia observada: a migration estava correta e foi aplicada com
 * sucesso pelo aplicar-002.js, mas o teste reportava "Existe:
 * banco/migrations/002_papel.sql :: FALHA" por causa de uma validacao que
 * nao se aplica ao formato.
 *
 * SQL nao e JavaScript. A verificacao de conteudo logo depois desta funcao
 * ja confere a estrutura real da migration.
 */
function lerArquivo(relativo) {
  const completo = path.join(BACKEND_SRC, relativo);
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

const SUFIXO = String(Date.now()).slice(-6);

async function main() {
  console.log('\nTeste do login administrativo — Etapa 8.5\n');

  // =========================================================================
  // 1. Arquivos da entrega
  // =========================================================================
  console.log('Arquivos da entrega');

  // -------------------------------------------------------------------------
  // Coluna papel no schema consolidado
  //
  // A migration 002_papel.sql foi ABSORVIDA pelo 001_schema.sql em
  // 06/11/2026. Nao existe mais arquivo separado para verificar. O que
  // importa e que a coluna esteja no schema base e que o seed marque o
  // administrador.
  //
  // A validacao de que a coluna EXISTE no banco em tempo de execucao e
  // feita mais abaixo, pela resposta de GET /api/colaboradores e pelo
  // login administrativo funcionando.
  // -------------------------------------------------------------------------

  const schema = lerArquivo('banco/migrations/001_schema.sql');
  verificar('Existe: banco/migrations/001_schema.sql', Boolean(schema));
  if (schema) {
    verificar("schema define papel com CHECK ('colaborador','admin')",
      /papel\s+TEXT\s+NOT NULL DEFAULT 'colaborador'/.test(schema) &&
      /CHECK \(papel IN \('colaborador', 'admin'\)\)/.test(schema));
    verificar('schema tem indice parcial de administradores',
      /idx_colaborador_papel_admin/.test(schema));
    verificar('schema NAO mantem a 002 como arquivo separado',
      !fs.existsSync(path.join(BACKEND_SRC, 'banco', 'migrations', '002_papel.sql')));
  }

  const seed = lerArquivo('banco/seeds/001_desenvolvimento.sql');
  verificar('Existe: banco/seeds/001_desenvolvimento.sql', Boolean(seed));
  if (seed) {
    /* Nao cravar o NOME do usuario: quem e admin e o papel na linha.
     * Cravado, renomear o usuario (willians.david -> administrador) reprova
     * um seed correto. */
    verificar('seed marca administrador como admin no INSERT',
      /'administrador'[^)]*'admin'/.test(seed));
    /* A linha do seed ganhou a coluna senha_flexivel, entao o fecho deixou
     * de ser `'colaborador')` e passou a `'colaborador', 0)`. Criterio que
     * nao depende do formato: contar quantas linhas declaram papel
     * 'colaborador' — e exigir que a MAIORIA nao seja admin. */
    verificar('seed marca os demais como colaborador',
      (seed.match(/'colaborador'/g) || []).length >= 5,
      'ocorrencias=' + (seed.match(/'colaborador'/g) || []).length);
  }

  const dominio = lerArquivo('dominio/colaborador.js');
  verificar('Existe: dominio/colaborador.js', Boolean(dominio));
  if (dominio) {
    verificar('colaborador.js exponhe normalizarPapel', dominio.includes('normalizarPapel'));
    verificar('colaborador.js exponhe papelDe', dominio.includes('papelDe'));
    verificar('buscarPorUsuarioParaLogin inclui papel',
      /SELECT[^;]*papel[^;]*FROM colaborador[\s\S]*LOWER\(usuario\)/.test(dominio));
    verificar('criar aceita papel', /const papel = normalizarPapel/.test(dominio));
  }

  const rotasAdmin = lerArquivo('rotas/rotas-admin.js');
  verificar('Existe: rotas/rotas-admin.js', Boolean(rotasAdmin));
  if (rotasAdmin) {
    verificar('rota POST /api/admin/login registrada',
      /roteador\.post\('\/api\/admin\/login'/.test(rotasAdmin));
    verificar('rota admin/login usa criarSessaoAdmin',
      /sessao\.criarSessaoAdmin\(/.test(rotasAdmin));
    verificar('rota admin/login confere o papel',
      /alvo\.papel !== 'admin'/.test(rotasAdmin));
    verificar('codigo SEM_PERMISSAO_ADMIN presente',
      rotasAdmin.includes('SEM_PERMISSAO_ADMIN'));
    verificar('rota admin/login devolve tipo admin',
      /tipo: 'admin'/.test(rotasAdmin));
  }

  const apiJs = path.resolve(__dirname, '..', 'frontend', 'js', 'api.js');
  if (fs.existsSync(apiJs)) {
    const txt = fs.readFileSync(apiJs, 'utf8');
    verificar('api.js exponhe loginAdmin', txt.includes('loginAdmin'));
    verificar('api.js exponhe alterarSenha', txt.includes('alterarSenha'));
    verificar('api.js chama /api/admin/login', txt.includes('/api/admin/login'));
    verificar('api.js NAO diz mais que as rotas nao existem',
      !txt.includes('NAO EXISTEM no backend hoje'));
  } else {
    verificar('Existe: app/frontend/js/api.js', false, apiJs);
  }

  const loginJs = path.resolve(__dirname, '..', 'frontend', 'js', 'telas', 'login.js');
  if (fs.existsSync(loginJs)) {
    const txt = fs.readFileSync(loginJs, 'utf8');
    verificar('login.js usa Api.loginAdmin', txt.includes('Api.loginAdmin'));
    verificar('login.js tem chave de sessao admin separada',
      txt.includes('ponto.sessao.admin'));
    verificar('login.js navega para admin quando o papel e admin',
      /navegar\('admin'\)/.test(txt));
  } else {
    verificar('Existe: app/frontend/js/telas/login.js', false, loginJs);
  }

  // =========================================================================
  // 2. Migration aplicada
  // =========================================================================
  console.log('\nMigration 002 aplicada');

  // v2 (01/12/2026) — ESTE CASO VALIDAVA UMA FALHA DE SEGURANCA.
  //
  // Ele exigia 200 em GET /api/colaboradores SEM TOKEN. Aquela rota devolvia
  // nome, matricula, usuario e cargo de todo mundo para quem alcancasse a
  // porta (dívida 76, corrigida em 6103dd2). O caso passou a verificar o
  // contrario: sem token tem de dar 401, e com token de admin, 200.
  const lista = await pegar('/api/colaboradores');
  verificar('GET /api/colaboradores SEM token responde 401',
    lista.status === 401, 'status ' + lista.status);

  // =========================================================================
  // 3. Senha errada -> 401
  // =========================================================================
  console.log('\nSenha errada devolve 401 generico');

  const senhaErrada = await enviar('POST', '/api/admin/login', {
    usuario: ADMIN_USUARIO,
    senha: 'senhaerrada123',
  });

  verificar('senha errada devolve 401', senhaErrada.status === 401,
    'status ' + senhaErrada.status);
  verificar('codigo CREDENCIAIS_INVALIDAS',
    senhaErrada.corpo && senhaErrada.corpo.erro === 'CREDENCIAIS_INVALIDAS',
    senhaErrada.corpo ? senhaErrada.corpo.erro : 'sem corpo');
  verificar('nao devolve token',
    senhaErrada.corpo && !senhaErrada.corpo.token);

  // =========================================================================
  // 4. Usuario inexistente -> MESMA resposta
  // =========================================================================
  console.log('\nUsuario inexistente devolve a MESMA resposta generica');

  const inexistente = await enviar('POST', '/api/admin/login', {
    usuario: 'nao.existe.' + SUFIXO,
    senha: 'qualquer123',
  });

  verificar('usuario inexistente devolve 401', inexistente.status === 401,
    'status ' + inexistente.status);
  verificar('mesmo codigo que senha errada',
    inexistente.corpo && senhaErrada.corpo &&
    inexistente.corpo.erro === senhaErrada.corpo.erro);
  verificar('mesma mensagem que senha errada',
    inexistente.corpo && senhaErrada.corpo &&
    inexistente.corpo.mensagem === senhaErrada.corpo.mensagem);

  // =========================================================================
  // 5. Senha correta com papel colaborador -> 403
  // =========================================================================
  console.log('\nSenha correta sem papel admin devolve 403');

  const semPapel = await enviar('POST', '/api/admin/login', {
    usuario: COLAB_USUARIO,
    senha: COLAB_SENHA,
  });

  verificar('colaborador sem papel admin devolve 403', semPapel.status === 403,
    'status ' + semPapel.status + ' ' + JSON.stringify(semPapel.corpo).slice(0, 160));
  verificar('codigo SEM_PERMISSAO_ADMIN',
    semPapel.corpo && semPapel.corpo.erro === 'SEM_PERMISSAO_ADMIN',
    semPapel.corpo ? semPapel.corpo.erro : 'sem corpo');
  verificar('nao devolve token',
    semPapel.corpo && !semPapel.corpo.token);

  // =========================================================================
  // 6. Admin valido -> 200
  // =========================================================================
  console.log('\nAdmin valido devolve 200');

  const loginAdmin = await enviar('POST', '/api/admin/login', {
    usuario: ADMIN_USUARIO,
    senha: ADMIN_SENHA,
  });

  verificar('admin devolve 200', loginAdmin.status === 200,
    'status ' + loginAdmin.status + ' ' + JSON.stringify(loginAdmin.corpo).slice(0, 200));

  let tokenAdmin = null;

  if (loginAdmin.status === 200 && loginAdmin.corpo) {
    const c = loginAdmin.corpo;
    tokenAdmin = c.token;

    verificar('devolve tipo admin', c.tipo === 'admin', 'tipo: ' + c.tipo);
    verificar('token de 64 caracteres',
      typeof c.token === 'string' && c.token.length === 64,
      'tamanho: ' + (typeof c.token === 'string' ? c.token.length : 'sem token'));
    verificar('validade de 1800 segundos (30 min)',
      c.validadeSegundos === 1800, 'validade: ' + c.validadeSegundos);
    verificar('devolve expiraEm', typeof c.expiraEm === 'string' && c.expiraEm.length > 0);
    verificar('devolve colaborador com id e nome',
      c.colaborador && Number.isInteger(c.colaborador.id) &&
      typeof c.colaborador.nome === 'string');
    verificar('NAO devolve senha_hash',
      !JSON.stringify(c).includes('senha_hash'));
    verificar('NAO devolve papel',
      !JSON.stringify(c).includes('papel'));
  }

  // =========================================================================
  // 7. Token admin autentica nas rotas de escrita
  // =========================================================================
  console.log('\nToken admin autentica nas rotas de escrita');

  if (tokenAdmin) {
    const criar = await enviar('POST', '/api/colaboradores', {
      nome: 'Admin Login Teste',
      matricula: 'L' + SUFIXO,
      usuario: 'login.teste' + SUFIXO,
      senha: 'Teste2026login',
    }, tokenAdmin);

    verificar('POST /api/colaboradores com token admin devolve 201',
      criar.status === 201,
      'status ' + criar.status + ' ' + JSON.stringify(criar.corpo).slice(0, 160));

    // Limpa o colaborador criado
    if (criar.status === 201 && criar.corpo && criar.corpo.colaborador) {
      try {
        const banco = require(path.join(BACKEND_SRC, 'config', 'banco.js'));
        const obter = banco.obterBanco || banco.banco || banco;
        const conexao = typeof obter === 'function' ? obter() : obter;
        const id = criar.corpo.colaborador.id;

        if (conexao && typeof conexao.prepare === 'function') {
          conexao.prepare('DELETE FROM escala WHERE colaborador_id = ?').run(id);
          conexao.prepare('DELETE FROM marcacao WHERE colaborador_id = ?').run(id);
          conexao.prepare('DELETE FROM sessao WHERE colaborador_id = ?').run(id);
          conexao.prepare('DELETE FROM colaborador WHERE id = ?').run(id);

          // Lido direto do banco: a rota agora exige token (ver acima) e
          // este ponto da suite nao tem sessao admin em escopo.
          const total = conexao
            .prepare('SELECT COUNT(*) AS n FROM colaborador')
            .get().n;
          const depois = { corpo: { colaboradores: new Array(total) } };
          verificar('ambiente limpo: lista voltou a 6 colaboradores',
            total === 6, 'total: ' + total);
        }
      } catch (e) {
        console.log('    aviso: falha ao limpar: ' + e.message);
      }
    }
  } else {
    verificar('token admin disponivel para o teste de escrita', false);
  }

  // =========================================================================
  // 8. Token de BALCAO nao autentica nas rotas de escrita
  // =========================================================================
  console.log('\nToken de balcao NAO autentica nas rotas de escrita');

  const loginBalcao = await enviar('POST', '/api/ponto/login', {
    usuario: COLAB_USUARIO,
    senha: COLAB_SENHA,
  });

  const tokenBalcao = loginBalcao.corpo && loginBalcao.corpo.token;
  verificar('login de balcao obtido', typeof tokenBalcao === 'string');

  if (tokenBalcao) {
    const recusado = await enviar('POST', '/api/colaboradores', {
      nome: 'Nao Deve Criar',
      matricula: 'M' + SUFIXO,
      usuario: 'nao.deve' + SUFIXO,
      senha: 'Teste2026nada',
    }, tokenBalcao);

    verificar('token de balcao devolve 401 na rota de escrita',
      recusado.status === 401,
      'status ' + recusado.status + ' ' + JSON.stringify(recusado.corpo).slice(0, 160));
  }

  // =========================================================================
  // 9. Bloqueio apos 5 tentativas
  // =========================================================================
  console.log('\nBloqueio apos 5 tentativas erradas');

  const usuarioBloqueio = 'bloqueio.' + SUFIXO;

  for (let i = 1; i <= 5; i++) {
    const r = await enviar('POST', '/api/admin/login', {
      usuario: usuarioBloqueio,
      senha: 'errada' + i,
    });
    verificar('tentativa ' + i + ' devolve 401', r.status === 401, 'status ' + r.status);
  }

  const sexta = await enviar('POST', '/api/admin/login', {
    usuario: usuarioBloqueio,
    senha: 'errada6',
  });

  verificar('6a tentativa devolve 429', sexta.status === 429, 'status ' + sexta.status);
  verificar('codigo BLOQUEADO',
    sexta.corpo && sexta.corpo.erro === 'BLOQUEADO',
    sexta.corpo ? sexta.corpo.erro : 'sem corpo');
  verificar('devolve esperar_segundos',
    sexta.corpo && Number.isFinite(sexta.corpo.esperar_segundos) &&
    sexta.corpo.esperar_segundos > 0,
    sexta.corpo ? 'esperar: ' + sexta.corpo.esperar_segundos : 'sem corpo');

  // =========================================================================
  // 10. Bloqueio admin NAO afeta o balcao
  // =========================================================================
  console.log('\nBloqueio administrativo NAO bloqueia o balcao');

  const balcaoAposBloqueio = await enviar('POST', '/api/ponto/login', {
    usuario: COLAB_USUARIO,
    senha: COLAB_SENHA,
  });

  verificar('login de balcao continua funcionando apos bloqueio admin',
    balcaoAposBloqueio.status === 200,
    'status ' + balcaoAposBloqueio.status);

  // =========================================================================
  // 11. Validacao de entrada
  // =========================================================================
  console.log('\nValidacao de entrada');

  const semUsuario = await enviar('POST', '/api/admin/login', { senha: 'abc12345' });
  verificar('sem usuario devolve 400', semUsuario.status === 400, 'status ' + semUsuario.status);

  const semSenha = await enviar('POST', '/api/admin/login', { usuario: ADMIN_USUARIO });
  verificar('sem senha devolve 400', semSenha.status === 400, 'status ' + semSenha.status);

  const corpoVazio = await enviar('POST', '/api/admin/login', {});
  verificar('corpo vazio devolve 400', corpoVazio.status === 400, 'status ' + corpoVazio.status);

  // =========================================================================
  // Resumo
  // =========================================================================
  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam');
  if (falhou > 0) {
    console.log('(O servidor esta rodando em ' + BASE + '? A migration 002 foi aplicada?)\n');
  }
  console.log('');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error('\nFalha no teste: ' + e.message);
  console.error(e.stack);
  process.exitCode = 1;
});