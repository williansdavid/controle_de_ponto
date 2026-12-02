/* ==========================================================================
   teste-liberacao-sql.js — valida liberacao-ponto.sql v2
   --------------------------------------------------------------------------
   Postgres 19 compilado para WebAssembly (PGlite), sem servidor.

   O teste roda num projeto VAZIO — so os papeis anon/authenticated, nenhuma
   tabela. E' exatamente a situacao em que a versao 1 falhou com
   "relation public.libcliente does not exist".

   COBRE
     1. roda em projeto vazio
     2. idempotente (roda 2x)
     3. liberado -> ok
     4. sistemas_ponto=false -> bloqueado
     5. ativo=false -> bloqueado
     6. CNPJ desconhecido -> 0 linhas
     7. CNPJ com mascara casa com sem mascara
     8. CNPJ ALFANUMERICO (Receita 31/07/2026) nao colide
     9. anon executa a funcao
    10. anon NAO le a tabela           <- o teste que importa
    11. duplicata nao bloqueia quem pagou
   ========================================================================== */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const CAMINHO_SQL = path.resolve(
  __dirname, '..', 'docs', 'supabase', 'liberacao-ponto.sql'
);

let ok = 0;
let falhas = 0;

async function checa(nome, fn) {
  try {
    const r = await fn();
    if (r === true || r === undefined) { ok++; console.log('OK    ' + nome); }
    else { falhas++; console.log('FALHA ' + nome + ' :: ' + r); }
  } catch (e) {
    falhas++; console.log('FALHA ' + nome + ' :: ' + e.message);
  }
}

/* Projeto vazio: os papeis existem em todo projeto Supabase, nada mais. */
const PROJETO_VAZIO = `
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;
`;

(async () => {
  const db = await PGlite.create();
  await db.exec(PROJETO_VAZIO);
  console.log('projeto vazio criado (nenhuma tabela)\n');

  const sql = fs.readFileSync(CAMINHO_SQL, 'utf8');

  await checa('1. script roda em projeto VAZIO', async () => {
    await db.exec(sql); return true;
  });

  await checa('2. script roda duas vezes (idempotente)', async () => {
    await db.exec(sql); return true;
  });

  await db.exec(`
    insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto)
    values ('11.111.111/0001-11', 'PAGA LTDA', true);

    insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto)
    values ('22.222.222/0001-22', 'SEM PONTO LTDA', false);

    insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto, ativo, bloqueado_motivo)
    values ('33.333.333/0001-33', 'CANCELADA LTDA', true, false, 'Mensalidade em aberto');

    insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto)
    values ('44444444000144', 'SEM MASCARA LTDA', true);
  `);

  await checa('3. liberado devolve ok', async () => {
    const r = await db.query("select * from public.licenca_ponto('11.111.111/0001-11')");
    return r.rows.length === 1 && r.rows[0].estado === 'ok' ? true : JSON.stringify(r.rows);
  });

  await checa('4. sistemas_ponto=false devolve bloqueado', async () => {
    const r = await db.query("select estado from public.licenca_ponto('22.222.222/0001-22')");
    return r.rows.length === 1 && r.rows[0].estado === 'bloqueado' ? true : JSON.stringify(r.rows);
  });

  await checa('5. ativo=false devolve bloqueado + motivo', async () => {
    const r = await db.query("select estado, motivo from public.licenca_ponto('33.333.333/0001-33')");
    return r.rows.length === 1 && r.rows[0].estado === 'bloqueado'
      && r.rows[0].motivo === 'Mensalidade em aberto' ? true : JSON.stringify(r.rows);
  });

  await checa('6. CNPJ desconhecido devolve 0 linhas', async () => {
    const r = await db.query("select * from public.licenca_ponto('99.999.999/0001-99')");
    return r.rows.length === 0 ? true : 'veio ' + r.rows.length + ' linha(s)';
  });

  await checa('7. CNPJ com mascara casa com sem mascara', async () => {
    const a = await db.query("select estado from public.licenca_ponto('44444444000144')");
    const b = await db.query("select estado from public.licenca_ponto('44.444.444/0001-44')");
    return a.rows.length === 1 && b.rows.length === 1 && b.rows[0].estado === 'ok'
      ? true : JSON.stringify([a.rows, b.rows]);
  });

  // --- 8. CNPJ alfanumerico ------------------------------------------------
  await checa('8a. CNPJ alfanumerico e aceito e encontrado', async () => {
    await db.exec(`
      insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto)
      values ('00.000.000/E08G-12', 'BANCO ALFA LTDA', true);
    `);
    const r = await db.query("select estado from public.licenca_ponto('00000000E08G12')");
    return r.rows.length === 1 && r.rows[0].estado === 'ok' ? true : JSON.stringify(r.rows);
  });

  await checa('8b. normalizacao NAO apaga as letras (bug da v1)', async () => {
    // O bug: upper -> so digitos -> 0000000000812, que colidiria com outro CNPJ
    const r = await db.query("select public.cnpj_normalizar('00.000.000/E08G-12') as n");
    const n = r.rows[0].n;
    return n === '00000000E08G12'
      ? true
      : 'normalizou para ' + n + ' (as letras foram perdidas)';
  });

  await checa('8c. dois CNPJs que colidiriam na v1 continuam distintos', async () => {
    await db.exec(`
      insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto)
      values ('00.000.000/0000-12', 'BANCO BETA LTDA', false);
    `);
    const a = await db.query("select estado from public.licenca_ponto('00.000.000/E08G-12')");
    const b = await db.query("select estado from public.licenca_ponto('00.000.000/0000-12')");
    return a.rows[0]?.estado === 'ok' && b.rows[0]?.estado === 'bloqueado'
      ? true : JSON.stringify([a.rows, b.rows]);
  });

  // --- permissoes ---------------------------------------------------------
  await checa('9. papel anon executa a funcao', async () => {
    await db.exec('set role anon');
    const r = await db.query("select estado from public.licenca_ponto('11.111.111/0001-11')");
    await db.exec('reset role');
    return r.rows.length === 1 ? true : 'sem linhas como anon';
  });

  await checa('10. papel anon NAO le a tabela', async () => {
    await db.exec('set role anon');
    let negado = false;
    try { await db.query('select * from public.licencas_ponto limit 1'); }
    catch (e) { negado = /permission denied|negada/i.test(e.message); }
    await db.exec('reset role');
    return negado ? true : 'LEU A TABELA — a porta ficou aberta';
  });

  await checa('10b. papel anon NAO escreve na tabela', async () => {
    await db.exec('set role anon');
    let negado = false;
    try {
      await db.query("insert into public.licencas_ponto (cnpj, sistemas_ponto) values ('1', true)");
    } catch (e) { negado = /permission denied|negada/i.test(e.message); }
    await db.exec('reset role');
    return negado ? true : 'ESCREVEU — a porta ficou aberta';
  });

  await checa('11. funcao nao devolve coluna administrativa', async () => {
    const r = await db.query("select * from public.licenca_ponto('11.111.111/0001-11')");
    const cols = Object.keys(r.rows[0] || {}).sort().join(',');
    return cols === 'cnpj,estado,motivo,razao_social' ? true : 'colunas: ' + cols;
  });

  // --- 12. duplicata ------------------------------------------------------
  await checa('12. duplicata nao bloqueia quem pagou', async () => {
    // remove o indice unico de proposito, simula carga manual bagunçada
    await db.exec('drop index public.ux_licencas_ponto_cnpj');
    await db.exec(`
      insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto)
      values ('55.555.555/0001-55', 'FILIAL SEM PONTO', false),
             ('55.555.555/0001-55', 'MATRIZ COM PONTO', true);
    `);
    const r = await db.query("select estado from public.licenca_ponto('55.555.555/0001-55')");
    return r.rows.length === 1 && r.rows[0].estado === 'ok' ? true : JSON.stringify(r.rows);
  });

  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.error('erro fatal:', e.message); process.exit(1); });
