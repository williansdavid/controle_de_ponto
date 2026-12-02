/* ==========================================================================
   teste-liberacao-sql.js — valida liberacao-ponto.sql contra Postgres real
   --------------------------------------------------------------------------
   Roda em PGlite (Postgres compilado para WebAssembly), sem servidor.

   O QUE ESTE TESTE COBRE
     1. a tabela de exemplo replica o print do dono (cnpj char(20), sistemaponto
        char(1) not null default '', sql_deleted enum)
     2. o script roda inteiro, e roda DUAS vezes (idempotencia)
     3. a view devolve 'ok' com SistemaPonto preenchido
     4. a view devolve 'bloqueado' com SistemaPonto vazio
     5. registro com sql_deleted='1' desaparece
     6. CNPJ com e sem mascara e' encontrado (normalizacao)
     7. o papel anon LE a view
     8. o papel anon NAO le libcliente  <- o teste que importa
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
    if (r === true || r === undefined) {
      ok++; console.log('OK    ' + nome);
    } else {
      falhas++; console.log('FALHA ' + nome + ' :: ' + r);
    }
  } catch (e) {
    falhas++; console.log('FALHA ' + nome + ' :: ' + e.message);
  }
}

const ESQUEMA_BASE = `
  -- Reproduz o print da tabela de clientes do dono.
  create type sql_deleted_enum as enum ('0','1');

  create table public.libcliente (
      libcliente    bigint generated always as identity primary key,
      cnpj          char(20)      not null default '',
      razaosocial   varchar(200),
      nomefantasia  varchar(150),
      sistema       char(1)       not null default '',
      sistemaponto  char(1)       not null default '',
      sql_deleted   sql_deleted_enum not null default '0',
      ult_acesso    varchar(20)
  );

  create index idx_libcliente_cnpj on public.libcliente (cnpj);

  -- Papel que a chave publicavel assume. No Supabase ele ja existe.
  create role anon nologin;
  create role authenticated nologin;
  grant usage on schema public to anon, authenticated;

  -- Supabase concede tudo por padrao; simulamos isso para provar que o
  -- script consegue fechar a porta.
  grant all on public.libcliente to anon, authenticated;
`;

(async () => {
  const db = await PGlite.create();

  await db.exec(ESQUEMA_BASE);
  console.log('esquema de exemplo criado\n');

  const sql = fs.readFileSync(CAMINHO_SQL, 'utf8');

  // --- 1. roda o script
  await checa('script roda inteiro sem erro', async () => {
    await db.exec(sql);
    return true;
  });

  // --- 2. roda de novo (idempotencia)
  await checa('script roda duas vezes (idempotente)', async () => {
    await db.exec(sql);
    return true;
  });

  // --- dados de teste
  await db.exec(`
    insert into public.libcliente (cnpj, razaosocial, sistemaponto, sql_deleted)
    values
      ('11111111000111', 'Cliente Pago Ltda',       'S', '0'),
      ('22222222000122', 'Cliente Inadimplente SA', '',  '0'),
      ('33333333000133', 'Cliente Excluido ME',     'S', '1');
  `);

  // --- 3. liberado
  await checa('CNPJ pago devolve estado=ok', async () => {
    const r = await db.query(
      "select estado from public.licenca_ponto('11111111000111')"
    );
    return r.rows.length === 1 && r.rows[0].estado === 'ok'
      ? true : JSON.stringify(r.rows);
  });

  // --- 4. bloqueado
  await checa('CNPJ com SistemaPonto vazio devolve bloqueado', async () => {
    const r = await db.query(
      "select estado from public.licenca_ponto('22222222000122')"
    );
    return r.rows.length === 1 && r.rows[0].estado === 'bloqueado'
      ? true : JSON.stringify(r.rows);
  });

  // --- 5. excluido some
  await checa('registro sql_deleted=1 nao aparece', async () => {
    const r = await db.query(
      "select * from public.licenca_ponto('33333333000133')"
    );
    return r.rows.length === 0 ? true : 'veio ' + r.rows.length + ' linha(s)';
  });

  // --- 6. normalizacao de mascara
  await checa('CNPJ com mascara encontra o mesmo registro', async () => {
    await db.exec(`
      insert into public.libcliente (cnpj, razaosocial, sistemaponto)
      values ('44.444.444/0001-44', 'Com Mascara Ltda', 'S');
    `);
    const r = await db.query(
      "select estado from public.licenca_ponto('44.444.444/0001-44')"
    );
    return r.rows.length === 1 && r.rows[0].estado === 'ok'
      ? true : JSON.stringify(r.rows);
  });

  // --- 7. anon le a view
  await checa('papel anon executa a funcao', async () => {
    const r = await db.query(
      "select estado from public.licenca_ponto('11111111000111')"
    );
    // simula o papel de verdade
    await db.exec('set role anon');
    const r2 = await db.query(
      "select estado from public.licenca_ponto('11111111000111')"
    );
    await db.exec('reset role');
    return r2.rows.length === 1 ? true : 'sem linhas como anon (' + r.rows.length + ' antes)';
  });

  // --- 8. O TESTE QUE IMPORTA: anon nao le a tabela
  await checa('papel anon NAO consegue ler libcliente', async () => {
    await db.exec('set role anon');
    let deuErro = false;
    try {
      await db.query('select * from public.libcliente limit 1');
    } catch (e) {
      deuErro = /permission denied|negada/i.test(e.message);
    }
    await db.exec('reset role');
    return deuErro ? true : 'LEU A TABELA — a porta ficou aberta';
  });

  // --- 9. a funcao so devolve cnpj e estado (nao vaza razaosocial etc)
  await checa('funcao devolve somente cnpj e estado', async () => {
    const r = await db.query("select * from public.licenca_ponto('11111111000111')");
    const cols = Object.keys(r.rows[0] || {});
    return cols.length === 2 && cols.includes('cnpj') && cols.includes('estado')
      ? true : 'colunas: ' + cols.join(',');
  });

  // --- 10. CNPJ inexistente devolve 0 linhas (diferente de bloqueado)
  await checa('CNPJ inexistente devolve zero linhas', async () => {
    const r = await db.query("select * from public.licenca_ponto('99999999000199')");
    return r.rows.length === 0 ? true : 'veio ' + r.rows.length + ' linha(s)';
  });

  // --- 11. a view antiga NAO deve existir
  await checa('nenhuma view com nome licenca_ponto (so funcao)', async () => {
    const r = await db.query(`
      select table_name from information_schema.views
       where table_schema='public' and table_name='licenca_ponto'
    `);
    return r.rows.length === 0 ? true : 'existe view homonima';
  });

  // --- 12. CNPJ duplicado na tabela (dois registros vivos, um pago e um nao)
  await checa('CNPJ duplicado: predominancia do pago (limit 1 nao basta)', async () => {
    await db.exec(`
      insert into public.libcliente (cnpj, razaosocial, sistemaponto)
      values ('55555555000155', 'Filial Sem Ponto', ''),
             ('55555555000155', 'Matriz Com Ponto', 'S');
    `);
    const r = await db.query("select estado from public.licenca_ponto('55555555000155')");
    return r.rows.length === 1 && r.rows[0].estado === 'ok'
      ? true : 'CNPJ duplicado devolveu ' + JSON.stringify(r.rows);
  });

  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => {
  console.error('erro fatal:', e.message);
  process.exit(1);
});
