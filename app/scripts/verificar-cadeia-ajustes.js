// ============================================================================
// Verificacao da cadeia de hash da trilha de ajustes
//
// Uso:
//   node verificar-cadeia-ajustes.js
//   node verificar-cadeia-ajustes.js --colaborador 3
//   node verificar-cadeia-ajustes.js --detalhe
//
// ---------------------------------------------------------------------------
// ETAPA 12.1 (12/11/2026) — DIVIDA 37
//
// POR QUE ESTE SCRIPT EXISTE, SE O re-seed JA VERIFICA
//
// O re-seed APAGA o banco para recriar. Ele so serve em desenvolvimento, e
// serve para verificar o seed — nao para auditar producao.
//
// Este script verifica a cadeia SEM tocar em nada: so SELECT. Serve para
// tres situacoes que o re-seed nao cobre:
//
//   1. AUDITORIA SOB DEMANDA, em producao, sem parar o sistema.
//   2. INVESTIGACAO DE UM CASO: --colaborador 3 mostra so a cadeia dele.
//   3. VERIFICACAO PROGRAMADA, se a Etapa 15 criar rotina de conferencia.
//
// O QUE ELE NAO FAZ: nao corrige, nao reencadeia, nao apaga. Se a cadeia
// estiver quebrada, ele reporta e sai com codigo 1. Arrumar cadeia quebrada
// exige decisao humana — e possivelmente um novo elo, nunca uma edicao.
//
// CODIGO DE SAIDA:
//   0  todas as cadeias integras
//   1  pelo menos uma cadeia quebrada
//   2  erro de execucao (banco inacessivel, colaborador inexistente)
// ============================================================================

const { obterBanco, fecharBanco } = require('../backend/src/config/banco.js');
const ajusteHash = require('../backend/src/dominio/ajuste-hash.js');

/**
 * Le os argumentos da linha de comando.
 */
function lerArgumentos(argv) {
  const args = {
    colaboradorId: null,
    detalhe: false,
  };

  const indiceColaborador = argv.indexOf('--colaborador');
  if (indiceColaborador !== -1 && argv[indiceColaborador + 1]) {
    const valor = Number(argv[indiceColaborador + 1]);

    if (!Number.isInteger(valor) || valor <= 0) {
      return { erro: '--colaborador exige um id inteiro positivo.' };
    }

    args.colaboradorId = valor;
  }

  args.detalhe = argv.includes('--detalhe');

  return args;
}

function main() {
  const args = lerArgumentos(process.argv.slice(2));

  if (args.erro) {
    console.error('\n' + args.erro + '\n');
    process.exitCode = 2;
    return;
  }

  console.log('\nVerificacao da cadeia de hash de AJUSTES\n');

  let banco;
  try {
    banco = obterBanco();
  } catch (erro) {
    console.error('Falha ao abrir o banco: ' + erro.message);
    process.exitCode = 2;
    return;
  }

  try {
    // --- Modo: um colaborador ---------------------------------------------
    if (args.colaboradorId !== null) {
      const colaborador = banco
        .prepare('SELECT id, nome, matricula FROM colaborador WHERE id = ?')
        .get(args.colaboradorId);

      if (!colaborador) {
        console.error('Colaborador ' + args.colaboradorId + ' nao encontrado.\n');
        fecharBanco();
        process.exitCode = 2;
        return;
      }

      console.log('Colaborador: ' + colaborador.nome +
        ' (matricula ' + colaborador.matricula + ')\n');

      const r = ajusteHash.verificarCadeia(banco, colaborador.id);

      if (r.integra) {
        console.log('  CADEIA INTEGRA — ' + r.elos + ' elo' +
          (r.elos === 1 ? '' : 's') + '\n');
        fecharBanco();
        process.exitCode = 0;
        return;
      }

      console.log('  CADEIA QUEBRADA — ' + r.elos + ' elo' +
        (r.elos === 1 ? '' : 's') + ', ' + r.quebras.length + ' quebra' +
        (r.quebras.length === 1 ? '' : 's') + '\n');

      for (const q of r.quebras) {
        console.log('  ajuste_id ' + q.ajusteId + '  motivo: ' + q.motivo);
        console.log('    esperado: ' + (q.esperado || 'null'));
        console.log('    gravado : ' + (q.gravado || 'null'));
      }

      console.log('');
      fecharBanco();
      process.exitCode = 1;
      return;
    }

    // --- Modo: todos ------------------------------------------------------
    const resumo = ajusteHash.verificarTodos(banco);

    for (const c of resumo.porColaborador) {
      if (c.integra) {
        console.log('  OK     ' + c.nome + '  (' + c.elos + ' elo' +
          (c.elos === 1 ? '' : 's') + ')');
        continue;
      }

      console.log('  QUEBRA ' + c.nome + '  (' + c.elos + ' elo' +
        (c.elos === 1 ? '' : 's') + ', ' + c.quebras.length + ' quebra' +
        (c.quebras.length === 1 ? '' : 's') + ')');

      for (const q of c.quebras.slice(0, args.detalhe ? c.quebras.length : 3)) {
        console.log('         ajuste_id ' + q.ajusteId + ' — ' + q.motivo);
        if (args.detalhe) {
          console.log('           esperado: ' + (q.esperado || 'null'));
          console.log('           gravado : ' + (q.gravado || 'null'));
        }
      }

      if (!args.detalhe && c.quebras.length > 3) {
        console.log('         ... e mais ' + (c.quebras.length - 3) +
          ' quebra(s). Use --detalhe para ver todas.');
      }
    }

    const totalElos = resumo.porColaborador.reduce((s, c) => s + c.elos, 0);

    console.log('\n=== Resumo ===');
    console.log('Colaboradores     : ' + resumo.total);
    console.log('Cadeias integras  : ' + resumo.integras + '/' + resumo.total);
    console.log('Cadeias quebradas : ' + resumo.quebradas);
    console.log('Total de elos     : ' + totalElos);

    const ok = resumo.quebradas === 0;

    console.log(
      ok
        ? '\nTodas as cadeias de ajuste estao integras.\n'
        : '\nATENCAO: ha cadeia de ajuste quebrada. Investigue com --colaborador <id> --detalhe.\n'
    );

    fecharBanco();
    process.exitCode = ok ? 0 : 1;
  } catch (erro) {
    console.error('\nFalha na verificacao: ' + erro.message);
    try { fecharBanco(); } catch (_) { /* ja fechado */ }
    process.exitCode = 2;
  }
}

main();