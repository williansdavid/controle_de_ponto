// ============================================================================
// Regras do conteudo do pacote
//
// Separado de build-pacote.js para poder ser TESTADO. Um verificador que so'
// roda dentro do build nunca e' testado com defeito: se ele estiver quebrado,
// deixa tudo passar e o pacote sai errado em silencio — que e' exatamente o
// problema que ele existe para impedir.
//
// ha' uma copia destas regras em instalador/gerar-pacote.ps1 (Windows, sem
// Node). Se mudar aqui, mude la: os dois empacotadores precisam reprovar as
// mesmas coisas, senao o pacote gerado no Windows difere do gerado no Linux.
// ============================================================================
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/* --------------------------------------------------------------------------
 * O QUE NAO PODE EXISTIR NO PACOTE
 *
 * Cada item abaixo ja' saiu errado uma vez, ou sairia se a lista de exclusao
 * mudasse sem ninguem notar:
 *   dados/            banco com 6 colaboradores ficticios e 484 marcacoes
 *   licenca.ini       CNPJ de UMA instalacao indo para todas
 *   testar-*.js       suites; algumas gravam e apagam registro
 *   ferramentas/      laboratorio (supabase falso, SQL de teste)
 *   instalador/pacote e instalador/dist  o build copiando a si mesmo
 * -------------------------------------------------------------------------- */
const PROIBIDOS = [
  { re: /(^|\/)licenca\.ini$/, motivo: 'CNPJ de uma instalacao vazaria para todos' },
  { re: /(^|\/)dados\/.*\.(db|db-wal|db-shm|db-journal)$/, motivo: 'banco de desenvolvimento junto' },
  { re: /(^|\/)dados\/ponto\.db/, motivo: 'banco de desenvolvimento junto' },
  { re: /^app\/scripts\/(testar-|diag-|medir-|verificar-|capturar-|varrer-|patch-fetch)/,
    motivo: 'suite de teste no pacote' },
  { re: /^ferramentas\//, motivo: 'laboratorio no pacote' },
  { re: /^instalador\/(pacote|dist)\//, motivo: 'o build copiando a si mesmo' },
  { re: /\.(zip)$/i, motivo: 'zip de execucao anterior' },
];

/* O que PRECISA existir: sem isso o cliente instala e nao consegue ativar. */
const OBRIGATORIOS = [
  'instalador/instalar.ps1',
  'instalador/iniciar-servidor.cmd',
  'instalador/atualizar.ps1',
  'instalador/ATUALIZAR.bat',
  'app/backend/src/licenca/cnpj.js',
  'app/backend/src/licenca/configuracao.js',
  'app/backend/src/licenca/cliente-supabase.js',
  'app/backend/src/licenca/middleware.js',
  'app/scripts/configurar-licenca.js',
  'app/backend/src/banco/migrations/001_schema.sql',
];

function verificarPacote(palco) {
  const problemas = [];

  function andar(dir, rel) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { andar(path.join(dir, e.name), r); continue; }
      for (const p of PROIBIDOS) {
        if (p.re.test(r)) problemas.push(r + ' — ' + p.motivo);
      }
    }
  }
  andar(palco, '');

  for (const o of OBRIGATORIOS) {
    if (!fs.existsSync(path.join(palco, o))) problemas.push('FALTANDO: ' + o);
  }

  return problemas;
}

module.exports = { PROIBIDOS, OBRIGATORIOS, verificarPacote };
