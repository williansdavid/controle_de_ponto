// ============================================================================
// Inicializacao de PRODUCAO do banco - cria o primeiro administrador
//
// Este script NAO e o re-seed. O re-seed cria 6 colaboradores ficticios,
// 88 marcacoes de teste, feriado de teste e escalas inventadas - porque ele
// existe para que as suites de teste tenham cenario.
//
// Este script cria UMA pessoa: o administrador do sistema, com a senha que
// voce definir. Sem marcacoes, sem feriado de teste, sem colaborador ficticio.
//
// ---------------------------------------------------------------------------
// USO
//
//   node scripts/inicializar-producao.js --confirmar
//
//   node scripts/inicializar-producao.js --confirmar ^
//        --nome "Administrador" ^
//        --usuario administrador ^
//        --senha "OutraSenha123" ^
//        --matricula 001 ^
//        --cargo "Administrador" ^
//        --com-escala
//
// SEM --confirmar o script apenas RELATA o que apagaria e sai. A flag existe
// porque este script destroi dados: ele dropa todas as tabelas. Rodar por
// engano num banco com historico real nao tem volta.
//
// ---------------------------------------------------------------------------
// O QUE ELE APAGA
//
//   - todas as tabelas do schema (mesma lista de DROP do re-seed, na mesma
//     ordem, porque a ordem importa quando ha FK);
//   - os PDFs de relatorio em dados\relatorios;
//   - o segredo de teste, se existir.
//
// ---------------------------------------------------------------------------
// O QUE ELE CRIA
//
//   - o schema completo, via 001_schema.sql;
//   - UM colaborador com papel 'admin';
//   - opcionalmente, a escala dele (--com-escala).
//
//   Sem escala, o colaborador nao gera pendencia: todo dia cai em 'folga'
//   por sem_escala_para_a_data. E o comportamento correto para quem opera o
//   sistema e nao bate ponto. Quem bate ponto precisa de escala, e a tela de
//   colaboradores cria.
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const {
  obterBanco,
  fecharBanco,
  PASTA_DADOS,
} = require('../backend/src/config/banco.js');

const { gerarHash } = require('../backend/src/seguranca/senha.js');

const CAMINHO_SCHEMA = path.resolve(
  __dirname, '..', 'backend', 'src', 'banco', 'migrations', '001_schema.sql'
);

const PASTA_RELATORIOS = path.join(PASTA_DADOS, 'relatorios');
const CAMINHO_SEGREDO_TESTE = path.join(PASTA_DADOS, '.segredo-teste');

/**
 * Tabelas na ordem de DROP. Identica a do re-seed v9.
 *
 * ORDEM: dependentes antes das referenciadas, senao a FK bloqueia o DROP.
 */
const TABELAS = [
  'ciencia_espelho',
  'sessao',
  'relatorio_emissao',
  'evento_auditoria',
  'feriado',
  'fechamento_snapshot',
  'fechamento_periodo',
  'status_dia',
  'ajuste_hash',
  'ajuste',
  'marcacao',
  'escala',
  'colaborador',
];

const PADROES = {
  nome: 'Administrador',
  usuario: 'administrador',
  senha: 'ponto123',
  matricula: '001',
  cargo: 'Administrador',
  comEscala: false,
};

// ------------------------------------------------------------------ argumentos

function lerArgumentos(argv) {
  const opcoes = {
    confirmar: false,
    nome: PADROES.nome,
    usuario: PADROES.usuario,
    senha: PADROES.senha,
    matricula: PADROES.matricula,
    cargo: PADROES.cargo,
    comEscala: PADROES.comEscala,
  };

  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--confirmar': opcoes.confirmar = true; break;
      case '--com-escala': opcoes.comEscala = true; break;
      case '--nome': opcoes.nome = argv[++i]; break;
      case '--usuario': opcoes.usuario = argv[++i]; break;
      case '--senha': opcoes.senha = argv[++i]; break;
      case '--matricula': opcoes.matricula = argv[++i]; break;
      case '--cargo': opcoes.cargo = argv[++i]; break;
      case '--ajuda':
      case '--help':
      case '-h':
        console.log('\nUso: node inicializar-producao.js --confirmar [opcoes]\n');
        console.log('  --confirmar         obrigatorio: executa a destruicao e recriacao');
        console.log('  --nome "..."        nome do administrador (padrao: Administrador)');
        console.log('  --usuario "..."     usuario de login (padrao: willians)');
        console.log('  --senha "..."       senha inicial (padrao: ponto123)');
        console.log('  --matricula "..."   matricula (padrao: 001)');
        console.log('  --cargo "..."       cargo (padrao: Administrador)');
        console.log('  --com-escala        cria escala seg-sex 08:00-17:00 para o admin');
        console.log('');
        process.exit(0);
        break;
      default:
        if (arg && arg.startsWith('--')) {
          console.error('Argumento desconhecido: ' + arg);
          console.error('Use --ajuda para ver as opcoes.');
          process.exit(1);
        }
    }
  }

  return opcoes;
}

// ---------------------------------------------------------------- utilitarios

function separarPragmas(sql) {
  const pragmas = [];
  const restantes = [];
  for (const linha of sql.split(/\r?\n/)) {
    const semEspaco = linha.trim();
    if (/^PRAGMA\s+/i.test(semEspaco)) {
      pragmas.push(semEspaco);
      continue;
    }
    restantes.push(linha);
  }
  return { pragmas, corpo: restantes.join('\n') };
}

function aplicarSchema(banco) {
  if (!fs.existsSync(CAMINHO_SCHEMA)) {
    throw new Error('Schema nao encontrado em ' + CAMINHO_SCHEMA);
  }
  const bruto = fs.readFileSync(CAMINHO_SCHEMA, 'utf8');
  const { pragmas, corpo } = separarPragmas(bruto);

  for (const pragma of pragmas) {
    try { banco.exec(pragma); } catch (_) { /* pragma de conexao, ignora */ }
  }

  banco.exec('BEGIN IMMEDIATE');
  try {
    banco.exec(corpo);
    banco.exec('COMMIT');
  } catch (erro) {
    try { banco.exec('ROLLBACK'); } catch (_) { /* ja encerrada */ }
    throw erro;
  }
}

function tabelasExistentes(banco) {
  return banco
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((t) => t.name);
}

function droparTudo(banco) {
  const existentes = new Set(tabelasExistentes(banco));
  const desconhecidas = [...existentes].filter((t) => !TABELAS.includes(t));

  banco.exec('PRAGMA foreign_keys = OFF');
  const dropadas = [];
  for (const tabela of TABELAS) {
    if (!existentes.has(tabela)) continue;
    banco.exec('DROP TABLE IF EXISTS ' + tabela);
    dropadas.push(tabela);
  }
  if (existentes.has('sqlite_sequence')) {
    try { banco.exec('DELETE FROM sqlite_sequence'); } catch (_) { /* ignora */ }
  }
  banco.exec('PRAGMA foreign_keys = ON');

  return { dropadas, desconhecidas };
}

function apagarArquivosDeTeste() {
  let pdfs = 0;

  if (fs.existsSync(PASTA_RELATORIOS)) {
    const pilha = [PASTA_RELATORIOS];
    while (pilha.length > 0) {
      const atual = pilha.pop();
      for (const item of fs.readdirSync(atual, { withFileTypes: true })) {
        const caminho = path.join(atual, item.name);
        if (item.isDirectory()) {
          pilha.push(caminho);
        } else if (item.name.toLowerCase().endsWith('.pdf')) {
          try { fs.unlinkSync(caminho); pdfs++; } catch (_) { /* ignora */ }
        }
      }
    }
  }

  let segredo = false;
  if (fs.existsSync(CAMINHO_SEGREDO_TESTE)) {
    try { fs.unlinkSync(CAMINHO_SEGREDO_TESTE); segredo = true; } catch (_) { /* ignora */ }
  }

  return { pdfs, segredo };
}

function contar(banco, tabela) {
  try {
    const r = banco.prepare('SELECT COUNT(*) AS n FROM ' + tabela).get();
    return r ? r.n : 0;
  } catch (_) {
    return 0;
  }
}

// -------------------------------------------------------------------------- main

function main() {
  const opcoes = lerArgumentos(process.argv);

  console.log('\nInicializacao de PRODUCAO do banco\n');

  if (!fs.existsSync(CAMINHO_SCHEMA)) {
    console.error('Schema nao encontrado em ' + CAMINHO_SCHEMA);
    process.exitCode = 1;
    return;
  }

  const banco = obterBanco();

  const colaboradores = contar(banco, 'colaborador');
  const marcacoes = contar(banco, 'marcacao');
  const emissoes = contar(banco, 'relatorio_emissao');
  const ciencia = contar(banco, 'ciencia_espelho');
  const fechamentos = contar(banco, 'fechamento_periodo');

  console.log('Estado atual do banco:');
  console.log('  colaboradores      : ' + colaboradores);
  console.log('  marcacoes          : ' + marcacoes);
  console.log('  emissoes relatorio : ' + emissoes);
  console.log('  vias de ciencia    : ' + ciencia);
  console.log('  fechamentos        : ' + fechamentos);
  console.log('  banco              : ' + path.join(PASTA_DADOS, 'ponto.db'));

  const temDadosReais = marcacoes > 0 || emissoes > 0 || fechamentos > 0;

  if (!opcoes.confirmar) {
    console.log('');
    console.log('  NADA FOI FEITO. Esta execucao foi apenas de leitura.');
    console.log('');
    console.log('  Este script APAGA TODAS AS TABELAS e recria o banco com um unico');
    console.log('  administrador. Sem --confirmar ele nao executa.');
    console.log('');
    console.log('  Comando para executar:');
    console.log('    node scripts/inicializar-producao.js --confirmar');
    console.log('');
    if (temDadosReais) {
      console.log('  ATENCAO: este banco tem ' + marcacoes + ' marcacao(oes), ' +
        emissoes + ' emissao(oes) e ' + fechamentos + ' fechamento(s).');
      console.log('  Se for ambiente de producao com historico real, NAO rode --confirmar.');
      console.log('');
    }
    fecharBanco();
    process.exitCode = 0;
    return;
  }

  if (temDadosReais) {
    console.log('');
    console.log('  AVISO: ha historico neste banco. Prosseguindo por --confirmar explicito.');
  }

  console.log('\n[1/4] Removendo as tabelas');
  try {
    const { dropadas, desconhecidas } = droparTudo(banco);
    console.log('  dropadas: ' + (dropadas.length > 0 ? dropadas.join(', ') : '(nenhuma)'));
    if (desconhecidas.length > 0) {
      console.log('  ATENCAO: tabelas fora da lista, NAO dropadas: ' + desconhecidas.join(', '));
    }
  } catch (erro) {
    console.error('Falha ao dropar: ' + erro.message);
    fecharBanco();
    process.exitCode = 1;
    return;
  }

  console.log('\n[2/4] Aplicando o schema');
  try {
    aplicarSchema(banco);
    console.log('  schema aplicado');
  } catch (erro) {
    console.error('Falha ao aplicar o schema: ' + erro.message);
    fecharBanco();
    process.exitCode = 1;
    return;
  }

  const arquivos = apagarArquivosDeTeste();
  console.log('  PDFs de relatorio removidos: ' + arquivos.pdfs +
    (arquivos.segredo ? ' | segredo de teste removido' : ''));

  console.log('\n[3/4] Criando o administrador');

  let idAdmin = null;

  try {
    banco.exec('BEGIN IMMEDIATE');

    const resultado = banco.prepare(
      `INSERT INTO colaborador
         (nome, matricula, usuario, senha_hash, cargo, ativo, papel)
       VALUES (?, ?, ?, ?, ?, 1, 'admin')`
    ).run(
      opcoes.nome,
      opcoes.matricula,
      opcoes.usuario,
      gerarHash(opcoes.senha),
      opcoes.cargo
    );

    idAdmin = resultado.lastInsertRowid;

    if (opcoes.comEscala) {
      const inserirEscala = banco.prepare(
        `INSERT INTO escala
           (colaborador_id, dia_semana, hora_entrada, hora_saida_almoco,
            hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min,
            tipo, vigencia_inicio, vigencia_fim)
         VALUES (?, ?, '08:00', '12:00', '13:00', '17:00', 480, 60,
                 'trabalho', date('now','localtime','start of year'), NULL)`
      );

      let dias = 0;
      for (const dia of [1, 2, 3, 4, 5]) {
        inserirEscala.run(idAdmin, dia);
        dias++;
      }
      console.log('  escala criada: ' + dias + ' dias (seg a sex, 08:00-17:00, 480 min)');
    }

    banco.exec('COMMIT');
  } catch (erro) {
    try { banco.exec('ROLLBACK'); } catch (_) { /* ja encerrada */ }
    console.error('Falha ao criar o administrador: ' + erro.message);
    fecharBanco();
    process.exitCode = 1;
    return;
  }

  console.log('\n[4/4] Conferindo');

  const conferido = banco
    .prepare('SELECT id, nome, usuario, matricula, papel, ativo FROM colaborador WHERE id = ?')
    .get(idAdmin);

  const totalColaboradores = contar(banco, 'colaborador');
  const totalMarcacoes = contar(banco, 'marcacao');
  const totalEscalas = contar(banco, 'escala');
  const totalFeriados = contar(banco, 'feriado');

  console.log('  colaborador  : #' + conferido.id + ' ' + conferido.nome);
  console.log('  usuario      : ' + conferido.usuario);
  console.log('  matricula    : ' + conferido.matricula);
  console.log('  papel        : ' + conferido.papel);
  console.log('  ativo        : ' + (conferido.ativo === 1 ? 'sim' : 'nao'));

  console.log('\n=== Resumo ===');
  console.log('Colaboradores : ' + totalColaboradores + ' (esperado 1)');
  console.log('Escalas       : ' + totalEscalas + ' (esperado ' + (opcoes.comEscala ? 5 : 0) + ')');
  console.log('Marcacoes     : ' + totalMarcacoes + ' (esperado 0)');
  console.log('Feriados      : ' + totalFeriados + ' (esperado 0 - cadastre os reais)');

  const ok =
    totalColaboradores === 1 &&
    totalMarcacoes === 0 &&
    conferido.papel === 'admin' &&
    conferido.ativo === 1 &&
    totalEscalas === (opcoes.comEscala ? 5 : 0);

  console.log('');
  console.log('  ACESSO');
  console.log('    Usuario : ' + conferido.usuario);
  console.log('    Senha   : ' + opcoes.senha);
  console.log('');
  console.log('    Troque a senha no primeiro acesso.');
  if (!opcoes.comEscala) {
    console.log('');
    console.log('    Sem escala: os dias NAO geram pendencia (caem em folga).');
    console.log('    Se este administrador tambem bate ponto, crie a escala na tela');
    console.log('    de colaboradores ou rode de novo com --com-escala.');
  }

  console.log(
    ok
      ? '\nProducao inicializada. Pronto para cadastrar os colaboradores reais.\n'
      : '\nATENCAO: os numeros acima nao batem com o esperado.\n'
  );

  fecharBanco();
  process.exitCode = ok ? 0 : 1;
}

main();