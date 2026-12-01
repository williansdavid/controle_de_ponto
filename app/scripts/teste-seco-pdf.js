// ============================================================================
// Teste seco do gerador de PDF — nao usa rotas, nao usa banco
// Gera um PDF de exemplo em dados/teste-seco.pdf e valida a estrutura
// Uso: node teste-seco-pdf.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const { DocumentoPdf, A4, CORES } = require('../backend/src/pdf/gerador.js');
const { gerarEspelhoPdf } = require('../backend/src/pdf/espelho-pdf.js');
const { obterBanco, fecharBanco, PASTA_DADOS } = require('../backend/src/config/banco.js');
const espelho = require('../backend/src/dominio/espelho.js');

let passou = 0;
let falhou = 0;

function verificar(desc, cond, det = '') {
  if (cond) { console.log('  OK   ' + desc); passou++; }
  else { console.log('  FALHA ' + desc + (det ? ' :: ' + det : '')); falhou++; }
}

async function main() {
  console.log('\nTeste seco do gerador de PDF\n');

  // ------------------------------------------------ 1. PDF trivial
  console.log('PDF minimo');
  const doc = new DocumentoPdf();
  doc.texto('Teste de acentuacao: acao, cao, coracao, orgao, periodo', 40, A4.altura - 60);
  const buf = doc.toBuffer();

  verificar('Buffer gerado', Buffer.isBuffer(buf) && buf.length > 0,
    buf ? buf.length + ' bytes' : 'sem buffer');
  verificar('Comeca com %PDF-1.4', buf.slice(0, 8).toString('latin1') === '%PDF-1.4');
  verificar('Termina com %%EOF', buf.slice(-6).toString('latin1').includes('%%EOF'));

  const texto = buf.toString('latin1');
  verificar('Tem catalog', texto.includes('/Type /Catalog'));
  verificar('Tem pages', texto.includes('/Type /Pages'));
  verificar('Tem xref', texto.includes('\nxref\n'));
  verificar('Tem trailer com Root', texto.includes('/Root 1 0 R'));

  // Valida offsets do xref
  const idxXref = texto.lastIndexOf('\nxref\n');
  const idxStartxref = texto.lastIndexOf('startxref');
  const startxrefDeclarado = parseInt(texto.slice(idxStartxref + 10).trim().split('\n')[0], 10);
  verificar('startxref aponta para o xref', startxrefDeclarado === idxXref + 1,
    `declarado ${startxrefDeclarado}, real ${idxXref + 1}`);

  // ------------------------------------------------ 2. Espelho real
  console.log('\nEspelho com dados do banco');
  const banco = obterBanco();
  const hoje = new Date();
  const mes = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;

  const colaboradores = banco
    .prepare('SELECT id FROM colaborador WHERE ativo = 1 ORDER BY id LIMIT 2')
    .all()
    .map((c) => c.id);

  verificar('Colaboradores encontrados', colaboradores.length > 0);

  const dados = espelho.montarEspelho(banco, mes, colaboradores);
  verificar('Espelho montado', dados.espelhos.length === colaboradores.length,
    `${dados.espelhos.length} de ${colaboradores.length}`);
  verificar('Dias por colaborador', dados.espelhos[0] && dados.espelhos[0].dias.length >= 28,
    dados.espelhos[0] ? dados.espelhos[0].dias.length + ' dias' : 'sem dias');

  const pdfDoc = gerarEspelhoPdf(dados, {
    estado: dados.resumo.pendencias > 0 ? 'parcial' : 'oficial',
    versao: 1,
    emitidoEm: new Date(),
  });

  const pdfBuf = pdfDoc.toBuffer();
  verificar('PDF do espelho gerado', pdfBuf.length > 3000,
    pdfBuf.length + ' bytes');
  verificar('PDF do espelho tem %PDF-', pdfBuf.slice(0, 5).toString('latin1') === '%PDF-');
  verificar('PDF do espelho tem %%EOF', pdfBuf.toString('latin1').includes('%%EOF'));
  verificar('PDF do espelho tem multiplas paginas', pdfDoc.totalPaginas >= 2,
    pdfDoc.totalPaginas + ' paginas');

  // ------------------------------------------------ 3. Grava arquivo
  const destino = path.join(PASTA_DADOS, 'teste-seco.pdf');
  fs.writeFileSync(destino, pdfBuf);
  verificar('Arquivo gravado em disco', fs.existsSync(destino));
  console.log('    Arquivo: ' + destino);

  verificar('Hash disponivel', typeof pdfDoc.hash() === 'string' && pdfDoc.hash().length === 64);

  fecharBanco();

  console.log('\nResultado: ' + passou + ' passaram, ' + falhou + ' falharam');
  console.log('Abra ' + destino + ' no leitor de PDF para conferir o visual.\n');
  process.exitCode = falhou === 0 ? 0 : 1;
}

main().catch((e) => {
  console.error('\nFalha: ' + e.message);
  console.error(e.stack);
  process.exitCode = 1;
});