// ============================================================================
// Regras de colaborador
//
// Nunca expoe senha_hash fora de buscarPorUsuarioParaLogin.
// Toda leitura administrativa passa por listar() ou buscar().
//
// ETAPA 7: acrescenta validacao de formato de usuario e resolucao
// case-insensitive no login.
//
// ACRESCIMO DA ETAPA 8.5 (06/11/2026): criar(), atualizar(), trocarSenha(),
// matriculaEmUso(), buscarComSenha().
//
// ---------------------------------------------------------------------------
// ACRESCIMO DA ETAPA 8.5 — ITEM DE LOGIN ADMINISTRATIVO (06/11/2026)
//
// Migration 002 acrescentou a coluna papel ('colaborador' | 'admin').
// Este arquivo passa a conhecer e validar esse campo.
//
// TRES DECISOES REGISTRADAS:
//
// 1. PAPEL NAO SAI NAS ROTAS DE LEITURA. listar() e buscar() NAO incluem
//    papel no SELECT. Motivo: o administrador nao bate ponto e nao aparece
//    nas listagens de operacao. Expor o papel ali convidaria a interface a
//    tratar administrador como colaborador, que e justamente o que nao deve
//    acontecer. A coluna serve ao login administrativo e ao cadastro da
//    Etapa 9.
//
// 2. buscarPorUsuarioParaLogin() PASSA A DEVOLVER papel. E a unica funcao
//    que a rota POST /api/admin/login consulta, e ela precisa saber o papel
//    para recusar quem nao e administrador.
//
// 3. criar() ACEITA papel, com default 'colaborador'. Decisao de produto da
//    Etapa 8.5: a Etapa 9 precisa poder criar administrador pela interface.
//    Toda criacao de admin grava o papel no evento de auditoria, para a
//    Etapa 12 revisar quem criou quem.
//
// 4. atualizar() NAO altera papel. Trocar papel e operacao sensivel e fica
//    de fora desta etapa: um erro de edicao nao pode promover ninguem a
//    administrador. Fica registrado como divida para a Etapa 12, junto com
//    a revisao de permissao.
//
// CORRECAO DE TYPO: o parametro era ignograrId em usuarioEmUso. Corrigido
// para ignorarId. A assinatura externa nao muda.
// ============================================================================

const senhaSeguranca = require('../seguranca/senha.js');

/**
 * Formato aceito para nome de usuario.
 * 3 a 40 caracteres, letras sem acento, numeros, ponto, hifen e sublinhado.
 */
const RE_USUARIO = /^[a-z0-9._-]{3,40}$/i;

/** Formato de matricula: 1 a 20 caracteres alfanumericos.               */
const RE_MATRICULA = /^[A-Za-z0-9._-]{1,20}$/;

/** Papeis aceitos pelo CHECK da migration 002.                          */
const PAPEIS_VALIDOS = ['colaborador', 'admin'];

const PAPEL_PADRAO = 'colaborador';

/**
 * Normaliza o usuario digitado: sem espacos nas pontas, minusculo.
 */
function normalizarUsuario(bruto) {
  if (typeof bruto !== 'string') return '';
  return bruto.trim().toLowerCase();
}

/**
 * Normaliza e valida um papel. Devolve null quando invalido.
 */
function normalizarPapel(bruto) {
  if (bruto === undefined || bruto === null || bruto === '') return PAPEL_PADRAO;
  const papel = String(bruto).trim().toLowerCase();
  return PAPEIS_VALIDOS.includes(papel) ? papel : null;
}

/**
 * Valida os campos de um colaborador novo ou editado.
 * Devolve null quando esta tudo certo, ou a mensagem do primeiro erro.
 */
function validar({ nome, usuario, cargo = null }) {
  if (typeof nome !== 'string' || nome.trim().length < 3) {
    return 'Nome deve ter ao menos 3 caracteres.';
  }
  if (nome.trim().length > 120) {
    return 'Nome deve ter no maximo 120 caracteres.';
  }
  const usuarioNormalizado = normalizarUsuario(usuario);
  if (!usuarioNormalizado) {
    return 'Usuario obrigatorio.';
  }
  if (!RE_USUARIO.test(usuarioNormalizado)) {
    return 'Usuario deve ter de 3 a 40 caracteres, usando apenas letras, numeros, ponto, hifen e sublinhado.';
  }
  if (cargo !== null && typeof cargo === 'string' && cargo.trim().length > 60) {
    return 'Cargo deve ter no maximo 60 caracteres.';
  }
  return null;
}

/**
 * Valida a matricula. Devolve null ou a mensagem de erro.
 */
function validarMatricula(matricula) {
  if (typeof matricula !== 'string') {
    return 'Matricula obrigatoria.';
  }
  const limpa = matricula.trim();
  if (limpa.length === 0) {
    return 'Matricula obrigatoria.';
  }
  if (!RE_MATRICULA.test(limpa)) {
    return 'Matricula deve ter de 1 a 20 caracteres, usando apenas letras, numeros, ponto, hifen e sublinhado.';
  }
  return null;
}

// ------------------------------------------------------------------ leitura

/**
 * Lista colaboradores, opcionalmente filtrando por ativo.
 *
 * NAO inclui papel, por decisao registrada no cabecalho.
 */
function listar(banco, { somenteAtivos = false } = {}) {
  // v2 (01/12/2026) — A LISTA PASSOU A DEVOLVER `papel` (divida 78).
  //
  // Antes a coluna era omitida de proposito, e a consequencia estava anotada
  // na tela de colaboradores: "a tela NAO consegue mostrar quem e admin".
  // O caso TC-B01 do plano de testes esperava ver o administrador
  // identificado, e nao dava — sem o papel, a administracao nao distingue
  // as duas contas com o mesmo formulario.
  //
  // `papel` nao e credencial: diz o que a pessoa PODE fazer, nao a senha.
  // Expor ao administrador autenticado e o minimo para ele gerenciar quem
  // tem acesso elevado. A rota passou a exigir sessao admin antes disto.
  const sql = somenteAtivos
    ? `SELECT id, nome, matricula, usuario, cargo, papel, ativo, criado_em
         FROM colaborador
        WHERE ativo = 1
        ORDER BY nome`
    : `SELECT id, nome, matricula, usuario, cargo, papel, ativo, criado_em
         FROM colaborador
        ORDER BY nome`;

  return banco.prepare(sql).all();
}

/**
 * Busca um colaborador por id, sem senha_hash e sem papel.
 */
function buscar(banco, id) {
  return banco
    .prepare(
      `SELECT id, nome, matricula, usuario, cargo, ativo, criado_em, atualizado_em
         FROM colaborador
        WHERE id = ?`
    )
    .get(id) || null;
}

/**
 * Busca um colaborador por id, COM senha_hash.
 * Uso restrito: troca de senha precisa conferir a senha atual.
 * Nunca devolver o resultado desta funcao numa resposta de API.
 */
function buscarComSenha(banco, id) {
  return banco
    .prepare(
      `SELECT id, nome, usuario, senha_hash, ativo,
              COALESCE(senha_flexivel, 0) AS senha_flexivel
         FROM colaborador
        WHERE id = ?`
    )
    .get(id) || null;
}

/**
 * Resolve o colaborador pelo usuario, para o login.
 *
 * Inclui papel: e a unica leitura que precisa dele, porque o login
 * administrativo recusa quem nao e administrador.
 */
function buscarPorUsuarioParaLogin(banco, usuario) {
  const normalizado = normalizarUsuario(usuario);
  if (!normalizado) return null;

  return banco
    .prepare(
      `SELECT id, nome, usuario, senha_hash, ativo, papel
         FROM colaborador
        WHERE LOWER(usuario) = ?`
    )
    .get(normalizado) || null;
}

/**
 * Le o papel de um colaborador pelo id.
 * Usado pelo middleware de sessao quando for preciso reconferir.
 */
function papelDe(banco, id) {
  const linha = banco
    .prepare('SELECT papel FROM colaborador WHERE id = ?')
    .get(id);
  return linha ? linha.papel : null;
}

// -------------------------------------------------------------- unicidades

/**
 * Verifica se um usuario ja existe, ignorando um id especifico.
 */
function usuarioEmUso(banco, usuario, ignorarId = null) {
  const normalizado = normalizarUsuario(usuario);
  if (!normalizado) return false;

  const linha = ignorarId
    ? banco.prepare('SELECT id FROM colaborador WHERE LOWER(usuario) = ? AND id <> ?')
        .get(normalizado, ignorarId)
    : banco.prepare('SELECT id FROM colaborador WHERE LOWER(usuario) = ?')
        .get(normalizado);

  return Boolean(linha);
}

/**
 * Verifica se uma matricula ja existe, ignorando um id especifico.
 */
function matriculaEmUso(banco, matricula, ignorarId = null) {
  if (typeof matricula !== 'string') return false;
  const limpa = matricula.trim();
  if (!limpa) return false;

  const linha = ignorarId
    ? banco.prepare('SELECT id FROM colaborador WHERE matricula = ? AND id <> ?')
        .get(limpa, ignorarId)
    : banco.prepare('SELECT id FROM colaborador WHERE matricula = ?')
        .get(limpa);

  return Boolean(linha);
}

// ------------------------------------------------------------------ escrita

/**
 * Cria um colaborador.
 *
 * Retorna { ok: true, colaborador, papel } ou { ok: false, codigo, mensagem }.
 *
 * Codigos: DADOS_INVALIDOS, USUARIO_EM_USO, MATRICULA_EM_USO, SENHA_FRACA.
 *
 * papel e opcional, com default 'colaborador'. Aceita 'admin' desde a
 * Etapa 8.5, por decisao de produto: a Etapa 9 precisa criar administrador
 * pela interface. A rota ja exige sessao admin, entao quem cria admin e
 * sempre um admin.
 */
function criar(banco, dados) {
  const entrada = dados || {};

  const erroBasico = validar({
    nome: entrada.nome,
    usuario: entrada.usuario,
    cargo: entrada.cargo === undefined ? null : entrada.cargo,
  });
  if (erroBasico) {
    return { ok: false, codigo: 'DADOS_INVALIDOS', mensagem: erroBasico };
  }

  const erroMatricula = validarMatricula(entrada.matricula);
  if (erroMatricula) {
    return { ok: false, codigo: 'DADOS_INVALIDOS', mensagem: erroMatricula };
  }

  /* Mesma excecao do administrador base, na CRIACAO.
   *
   * Se a conta e a 'administrador', a politica de sequencia obvia nao barra
   * (ver migration 002). Sem isso, recriar a conta base com a senha padrao
   * pela tela seria impossivel, embora ela ja exista no seed com essa senha.
   * Para qualquer outro usuario, a regra continua inteira.
   */
  const ehAdministradorBase = String(entrada.usuario || '').trim().toLowerCase() === 'administrador';

  if (ehAdministradorBase) {
    if (typeof entrada.senha !== 'string' || entrada.senha.length < 4) {
      return {
        ok: false,
        codigo: 'SENHA_FRACA',
        mensagem: 'A senha deve ter ao menos 4 caracteres.',
      };
    }
  } else {
    const erroSenha = senhaSeguranca.validarForca(entrada.senha);
    if (erroSenha) {
      return { ok: false, codigo: 'SENHA_FRACA', mensagem: erroSenha };
    }
  }

  const papel = normalizarPapel(entrada.papel);
  if (papel === null) {
    return {
      ok: false,
      codigo: 'DADOS_INVALIDOS',
      mensagem: "O papel deve ser 'colaborador' ou 'admin'.",
    };
  }

  const usuario = normalizarUsuario(entrada.usuario);
  const matricula = entrada.matricula.trim();

  if (usuarioEmUso(banco, usuario)) {
    return {
      ok: false,
      codigo: 'USUARIO_EM_USO',
      mensagem: 'Ja existe colaborador com este nome de usuario.',
    };
  }

  if (matriculaEmUso(banco, matricula)) {
    return {
      ok: false,
      codigo: 'MATRICULA_EM_USO',
      mensagem: 'Ja existe colaborador com esta matricula.',
    };
  }

  const senha_hash = senhaSeguranca.gerarHash(entrada.senha);
  const cargo = typeof entrada.cargo === 'string' && entrada.cargo.trim().length > 0
    ? entrada.cargo.trim()
    : null;
  const ativo = entrada.ativo === undefined ? 1 : (entrada.ativo ? 1 : 0);

  const resultado = banco
    .prepare(
      `INSERT INTO colaborador (nome, matricula, usuario, senha_hash, cargo, ativo, papel)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(entrada.nome.trim(), matricula, usuario, senha_hash, cargo, ativo, papel);

  const criado = buscar(banco, resultado.lastInsertRowid);

  return { ok: true, colaborador: criado, papel };
}

/**
 * Atualiza um colaborador existente.
 *
 * Atualizacao parcial: campo ausente nao e tocado.
 *
 * papel NAO e atualizado aqui, por decisao registrada no cabecalho.
 * Trocar papel e operacao sensivel e fica para a Etapa 12.
 *
 * Retorna { ok: true, colaborador, alteracoes } ou { ok: false, codigo, ... }.
 */
function atualizar(banco, id, dados) {
  const atual = buscar(banco, id);
  if (!atual) {
    return { ok: false, codigo: 'NAO_ENCONTRADO', mensagem: 'Colaborador nao encontrado.' };
  }

  const entrada = dados || {};
  const alteracoes = [];

  // ---- nome ----
  let nome = atual.nome;
  if (entrada.nome !== undefined) {
    const proximo = String(entrada.nome).trim();
    if (proximo !== atual.nome) {
      alteracoes.push({ campo: 'nome', de: atual.nome, para: proximo });
      nome = proximo;
    }
  }

  // ---- usuario ----
  let usuario = atual.usuario;
  if (entrada.usuario !== undefined) {
    const proximo = normalizarUsuario(entrada.usuario);
    if (proximo !== atual.usuario) {
      if (usuarioEmUso(banco, proximo, id)) {
        return {
          ok: false,
          codigo: 'USUARIO_EM_USO',
          mensagem: 'Ja existe outro colaborador com este nome de usuario.',
        };
      }
      alteracoes.push({ campo: 'usuario', de: atual.usuario, para: proximo });
      usuario = proximo;
    }
  }

  // ---- matricula ----
  let matricula = atual.matricula;
  if (entrada.matricula !== undefined) {
    const proximo = String(entrada.matricula).trim();
    if (proximo !== atual.matricula) {
      const erroMatricula = validarMatricula(proximo);
      if (erroMatricula) {
        return { ok: false, codigo: 'DADOS_INVALIDOS', mensagem: erroMatricula };
      }
      if (matriculaEmUso(banco, proximo, id)) {
        return {
          ok: false,
          codigo: 'MATRICULA_EM_USO',
          mensagem: 'Ja existe outro colaborador com esta matricula.',
        };
      }
      alteracoes.push({ campo: 'matricula', de: atual.matricula, para: proximo });
      matricula = proximo;
    }
  }

  // ---- cargo ----
  let cargo = atual.cargo === undefined ? null : atual.cargo;
  if (entrada.cargo !== undefined) {
    const proximo = entrada.cargo === null || entrada.cargo === ''
      ? null
      : String(entrada.cargo).trim();
    const anterior = atual.cargo === undefined ? null : atual.cargo;
    if (proximo !== anterior) {
      alteracoes.push({ campo: 'cargo', de: anterior, para: proximo });
      cargo = proximo;
    }
  }

  // ---- ativo ----
  let ativo = atual.ativo === undefined ? 1 : atual.ativo;
  if (entrada.ativo !== undefined) {
    const proximo = entrada.ativo ? 1 : 0;
    if (proximo !== atual.ativo) {
      /* GUARDA DO ULTIMO ADMIN (01/12/2026)
       *
       * Sem isso, desativar o unico administrador ativo tranca TODO MUNDO
       * fora da area administrativa: o login de admin exige papel='admin'
       * E ativo=1, entao nao sobra ninguem que consiga reativar. A unica
       * saida seria editar o banco na mao, no servidor do cliente.
       *
       * A operacao e legitima — trocar o administrador e' um caso de uso
       * real. O que nao pode e' fazer isso e ficar sem nenhum: o sistema
       * pede para criar/ativar outro admin ANTES de desligar este.
       */
      /* O papel vem do BANCO, nao de `atual.papel`.
       *
       * Medido: a primeira versao desta guarda nao funcionou. `buscar()`
       * seleciona id, nome, matricula, usuario, cargo, ativo... e NAO
       * seleciona papel, entao `atual.papel` era undefined, a condicao era
       * falsa e o unico admin foi desativado mesmo assim — o defeito exato
       * que a guarda existia para impedir.
       *
       * Consultar o papel aqui, e nao mexer no SELECT de buscar(), porque
       * buscar() alimenta resposta de API e o contrato dela nao muda por
       * causa desta regra. */
      const eu = banco
        .prepare('SELECT papel FROM colaborador WHERE id = ?')
        .get(id);

      if (proximo === 0 && eu && eu.papel === 'admin') {
        const outrosAdmins = banco
          .prepare(
            `SELECT COUNT(*) AS n FROM colaborador
              WHERE papel = 'admin' AND ativo = 1 AND id <> ?`
          )
          .get(id);

        if (!outrosAdmins || outrosAdmins.n === 0) {
          return {
            ok: false,
            codigo: 'ULTIMO_ADMIN',
            mensagem:
              'Este e o unico administrador ativo. Cadastre ou ative outro ' +
              'administrador antes de desativar este, senao ninguem mais ' +
              'consegue entrar na area administrativa.',
          };
        }
      }

      alteracoes.push({ campo: 'ativo', de: atual.ativo, para: proximo });
      ativo = proximo;
    }
  }

  // Validacao final dos campos combinados
  const erro = validar({ nome, usuario, cargo });
  if (erro) {
    return { ok: false, codigo: 'DADOS_INVALIDOS', mensagem: erro };
  }

  if (alteracoes.length === 0) {
    return { ok: true, colaborador: atual, alteracoes: [] };
  }

  banco
    .prepare(
      `UPDATE colaborador
          SET nome = ?, matricula = ?, usuario = ?, cargo = ?, ativo = ?,
              atualizado_em = datetime('now','localtime')
        WHERE id = ?`
    )
    .run(nome, matricula, usuario, cargo, ativo, id);

  return {
    ok: true,
    colaborador: buscar(banco, id),
    alteracoes,
  };
}

/**
 * Troca a senha de um colaborador.
 *
 * Exige a senha atual por seguranca.
 *
 * Retorna { ok: true } ou { ok: false, codigo, mensagem }.
 */
function trocarSenha(banco, id, { senhaAtual, senhaNova, confirmacao, redefinirPorTerceiro } = {}) {
  const registro = buscarComSenha(banco, id);
  if (!registro) {
    return { ok: false, codigo: 'NAO_ENCONTRADO', mensagem: 'Colaborador nao encontrado.' };
  }

  /* REDEFINICAO POR TERCEIRO (01/12/2026)
   *
   * O administrador redefinindo a senha de OUTRA pessoa nao informa a senha
   * atual dela — e nao deve saber. Antes disso, a rota exigia senhaAtual e
   * conferia contra o hash do ALVO: na pratica o admin so conseguia trocar a
   * senha de quem ele ja conhecia a senha, enquanto o manual prometia o
   * contrario. Medido: PUT /api/colaboradores/1/senha devolvia
   * "A senha atual e obrigatoria" para o admin.
   *
   * Quem autoriza a operacao e a sessao administrativa (sessaoAdmin na rota),
   * nao a senha do alvo. O caminho do proprio usuario trocando a sua senha
   * continua exigindo a senha atual, como antes.
   */
  if (!redefinirPorTerceiro && (typeof senhaAtual !== 'string' || senhaAtual.length === 0)) {
    return {
      ok: false,
      codigo: 'DADOS_INVALIDOS',
      mensagem: 'A senha atual e obrigatoria.',
    };
  }

  if (!redefinirPorTerceiro && !senhaSeguranca.verificarSenha(senhaAtual, registro.senha_hash)) {
    return {
      ok: false,
      codigo: 'SENHA_ATUAL_INCORRETA',
      mensagem: 'A senha atual informada nao confere.',
    };
  }

  if (confirmacao !== undefined && senhaNova !== confirmacao) {
    return {
      ok: false,
      codigo: 'DADOS_INVALIDOS',
      mensagem: 'A confirmacao nao confere com a nova senha.',
    };
  }

  /* EXCECAO DO ADMINISTRADOR BASE (pedido do dono, 01/12/2026).
   *
   * 'ponto123' esta em SENHAS_OBVIAS. Sem esta excecao a coerencia quebrava:
   * a senha base servia para ENTRAR (o admin e criado direto no banco) e a
   * tela "Trocar senha" recusava REDEFINIR para ela.
   *
   * A excecao e POR LINHA (coluna senha_flexivel, migration 002), nao uma
   * folga na politica: os demais colaboradores seguem com a regra inteira.
   * So o comprimento minimo continua valendo, porque senha de 1 caractere
   * nao protege nada nem no usuario base.
   */
  const flexivel = Number(registro.senha_flexivel) === 1;

  if (flexivel) {
    if (typeof senhaNova !== 'string' || senhaNova.length < 4) {
      return {
        ok: false,
        codigo: 'SENHA_FRACA',
        mensagem: 'A senha deve ter ao menos 4 caracteres.',
      };
    }
  } else {
    const erroForca = senhaSeguranca.validarForca(senhaNova);
    if (erroForca) {
      return { ok: false, codigo: 'SENHA_FRACA', mensagem: erroForca };
    }
  }

  if (senhaSeguranca.verificarSenha(senhaNova, registro.senha_hash)) {
    return {
      ok: false,
      codigo: 'DADOS_INVALIDOS',
      mensagem: 'A nova senha deve ser diferente da atual.',
    };
  }

  const novoHash = senhaSeguranca.gerarHash(senhaNova);

  banco
    .prepare(
      `UPDATE colaborador
          SET senha_hash = ?, atualizado_em = datetime('now','localtime')
        WHERE id = ?`
    )
    .run(novoHash, id);

  return { ok: true };
}

module.exports = {
  listar,
  buscar,
  buscarComSenha,
  buscarPorUsuarioParaLogin,
  papelDe,
  usuarioEmUso,
  matriculaEmUso,
  validar,
  validarMatricula,
  criar,
  atualizar,
  trocarSenha,
  normalizarUsuario,
  normalizarPapel,
  RE_USUARIO,
  RE_MATRICULA,
  PAPEIS_VALIDOS,
  PAPEL_PADRAO,
};