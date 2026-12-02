/* Testa conferencia-liberacao.sql depois do liberacao-ponto.sql */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const d = (f) => path.resolve(__dirname, '..', 'docs', 'supabase', f);

(async () => {
  const db = await PGlite.create();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    grant usage on schema public to anon, authenticated;
  `);

  await db.exec(fs.readFileSync(d('liberacao-ponto.sql'), 'utf8'));

  // roda a conferencia duas vezes: precisa funcionar repetido
  const conferencia = fs.readFileSync(d('conferencia-liberacao.sql'), 'utf8');
  await db.exec(conferencia);
  await db.exec(conferencia);            // repetivel

  // o SELECT final, isolado (PGlite nao devolve linhas de multi-statement)
  const inicio = conferencia.indexOf('with\n  t as');
  const r = await db.query(conferencia.slice(inicio));

  let falhas = 0;
  console.log('ordem | resultado               | checagem');
  console.log('------+-------------------------+---------------------------');
  for (const l of r.rows) {
    const marca = l.resultado.startsWith('OK') ? ' ' : '!';
    if (!l.resultado.startsWith('OK')) falhas++;
    console.log(
      String(l.ordem).padStart(5) + ' |' + marca +
      l.resultado.padEnd(24) + ' | ' + l.checagem
    );
  }
  console.log('\n' + r.rows.length + ' checagens, ' + falhas + ' falha(s)');

  // prova extra: o ANON de verdade (set role) tem que ser barrado
  await db.exec('set role anon');
  let barrado = false;
  try { await db.query('select * from public.licencas_ponto limit 1'); }
  catch (e) { barrado = /permission denied|negada/i.test(e.message); }
  const l2 = await db.query("select estado from public.licenca_ponto('00.000.000/0000-00')");
  await db.exec('reset role');

  console.log('set role anon > select na tabela: ' + (barrado ? 'BARRADO (correto)' : 'PASSOU (ERRADO)'));
  console.log('set role anon > funcao: ' + (l2.rows.length === 1 ? 'responde (correto)' : 'nao respondeu'));
  if (!barrado || l2.rows.length !== 1) falhas++;
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('erro fatal:', e.message); process.exit(1); });
