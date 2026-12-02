-- ============================================================================
--  onde-esta-a-tabela.sql
--  Rode ANTES do liberacao-ponto.sql. Responde: onde a libcliente esta?
--  Supabase Dashboard > SQL Editor > New query > colar > Run.
--  Nao altera nada: so consulta.
-- ============================================================================

-- 1) Toda tabela que tenha uma coluna parecida com a de liberacao.
--    Acha a libcliente mesmo que esteja em outro schema ou com outro nome.
select table_schema as schema,
       table_name   as tabela,
       column_name  as coluna
  from information_schema.columns
 where table_schema not in ('pg_catalog', 'information_schema')
   and (column_name ilike '%sistemaponto%'
        or column_name ilike '%sistema_ponto%'
        or column_name ilike 'cnpj%')
 order by 1, 2, 3;

-- 2) Todos os schemas existentes
select nspname as schema
  from pg_namespace
 where nspname not like 'pg\_%'
   and nspname <> 'information_schema'
 order by 1;

-- 3) Todas as tabelas do projeto (conte quantas existem)
select table_schema as schema, table_name as tabela
  from information_schema.tables
 where table_type = 'BASE TABLE'
   and table_schema not in ('pg_catalog', 'information_schema')
 order by 1, 2;
