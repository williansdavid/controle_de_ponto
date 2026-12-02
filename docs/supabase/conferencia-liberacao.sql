-- ============================================================================
--  conferencia-liberacao.sql
--  Prova que o liberacao-ponto.sql fez o que devia. So leitura + 1 linha de
--  teste (que voce apaga no fim).
--  Supabase Dashboard > SQL Editor > colar > Run. Ele DEVOLVE LINHAS.
-- ============================================================================

-- Linha de teste, para as checagens terem o que ler.
-- ON CONFLICT DO NOTHING: rodar de novo nao duplica nem reclama.
insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto)
values ('00.000.000/0000-00', 'TESTE DE CONFERENCIA - APAGAR', true)
on conflict do nothing;

-- Resultado: uma linha por checagem, com OK ou FALHA na coluna resultado.
with
  t as (
    select to_regclass('public.licencas_ponto') is not null as ok
  ),
  f as (
    select exists (
      select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'licenca_ponto'
    ) as ok
  ),
  i as (
    select exists (
      select 1 from pg_indexes
       where schemaname = 'public' and indexname = 'ux_licencas_ponto_cnpj'
    ) as ok
  ),
  r as (
    select relrowsecurity as ok
      from pg_class
     where oid = to_regclass('public.licencas_ponto')
  ),
  pr as (
    select
      coalesce(has_table_privilege('anon', 'public.licencas_ponto', 'SELECT'), false) as anon_le,
      coalesce(has_table_privilege('anon', 'public.licencas_ponto', 'INSERT'), false) as anon_escreve,
      coalesce(has_function_privilege('anon', 'public.licenca_ponto(text)', 'EXECUTE'), false) as anon_executa,
      coalesce(has_table_privilege('authenticated', 'public.licencas_ponto', 'SELECT'), false) as auth_le
  ),
  v as (
    select * from public.licenca_ponto('00.000.000/0000-00')
  )
select 1 as ordem, 'tabela licencas_ponto criada' as checagem,
       case when (select ok from t) then 'OK' else 'FALHA' end as resultado
union all
select 2, 'funcao licenca_ponto(text) criada',
       case when (select ok from f) then 'OK' else 'FALHA' end
union all
select 3, 'indice unico no CNPJ normalizado',
       case when (select ok from i) then 'OK' else 'FALHA' end
union all
select 4, 'RLS ligado na tabela',
       case when (select ok from r) then 'OK' else 'FALHA' end
union all
select 5, 'anon NAO tem SELECT na tabela',
       case when (select anon_le from pr) then 'FALHA - a porta ficou aberta' else 'OK' end
union all
select 6, 'anon NAO tem INSERT na tabela',
       case when (select anon_escreve from pr) then 'FALHA - a porta ficou aberta' else 'OK' end
union all
select 7, 'authenticated NAO tem SELECT na tabela',
       case when (select auth_le from pr) then 'FALHA - a porta ficou aberta' else 'OK' end
union all
select 8, 'anon PODE executar a funcao',
       case when (select anon_executa from pr) then 'OK' else 'FALHA - o cliente nao vai conseguir consultar' end
union all
select 9, 'funcao responde para o CNPJ de teste',
       case when (select count(*) from v) = 1 then 'OK - ' || (select estado from v) else 'FALHA - 0 linhas' end
union all
select 10, 'CNPJ desconhecido devolve 0 linhas',
       case when (select count(*) from public.licenca_ponto('99.999.999/9999-99')) = 0 then 'OK' else 'FALHA' end
order by ordem;
