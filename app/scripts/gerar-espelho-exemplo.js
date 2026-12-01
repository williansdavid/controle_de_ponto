// ============================================================================
// Gera um espelho de ponto de exemplo para inspecao visual
//
// Nao e teste: e uma ferramenta de conferencia. Roda fora do servidor,
// le o banco do seed e grava o PDF na pasta de dados.
//
// Uso:
//   node gerar-espelho-exemplo.js
//   node gerar-espelho-exemplo.js 2026-11
//   node gerar-espelho-exemplo.js 2026-11 parcial
//
// Saida: <PASTA_DADOS>/espelho-exemplo.pdf
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const { obterBanco, fecharBanco, PASTA_DADOS } = require('../backend/src/config/banco.js');
const espelho = require('../backend/src/dominio/espelho.js');
const { gerarEspelhoPdf } = require('../backend/src/pdf/espelho-pdf.js');

function mesCorrente() {
  const h = new Date();
  return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}`;
}

function main() {
  const argv = process.argv.slice(2);
  const mes = argv[0] || mesCorrente();
  const estado = argv[1] === 'oficial' ? 'oficial' : 'parcial';

  console.log('\nGerando espelho de exemplo\n');
  console.log('  Mes:    ' + mes);
  console.log('  Estado: ' + estado);
  console.log('  Destino: ' + PASTA_DADOS);

  if (!fs.existsSync(PASTA_DADOS)) {
    console.error('\nA pasta de dados nao existe: ' + PASTA_DADOS);
    console.error('Suba o servidor uma vez ou rode re-seed.js para cria-la.\n');
    process.exit(1);
  }

  const banco = obterBanco();

  // Todos os colaboradores ativos, em ordem de id
  const ids = banco
    .prepare('SELECT id FROM colaborador WHERE ativo = 1 ORDER BY id')
    .all()
    .map((c) => c.id);

  if (ids.length === 0) {
    console.error('\nNenhum colaborador ativo no banco. Rode re-seed.js.\n');
    fecharBanco();
    process.exit(1);
  }

  console.log('  Colaboradores: ' + ids.join(', '));

  const dados = espelho.montarEspelho(banco, mes, ids);
  console.log('  Pendencias no periodo: ' + dados.resumo.pendencias);

  const doc = gerarEspelhoPdf(dados, {
    estado,
    versao: 1,
    emitidoEm: new Date(),
  });

  const buffer = doc.toBuffer();

  const destino = path.join(PASTA_DADOS, 'espelho-exemplo.pdf');
  fs.writeFileSync(destino, buffer);

  fecharBanco();

  console.log('\n  Paginas: ' + doc.totalPaginas);
  console.log('  Bytes:   ' + buffer.length);
  console.log('  Hash:    ' + doc.hash().slice(0, 16) + '...');
  console.log('\n  Arquivo: ' + destino + '\n');
  console.log('Abra esse PDF no leitor para conferir o visual.\n');
}

main();