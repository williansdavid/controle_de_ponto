-- ============================================================================
--  liberacao-ponto.sql
--  Liberacao do Controle de Ponto pelo Supabase
-- ----------------------------------------------------------------------------
--  COMO USAR
--    Supabase Dashboard > SQL Editor > New query > colar tudo > Run.
--    Idempotente: pode rodar mais de uma vez sem erro.
--
--  MODELO
--    O cliente traz uma chave publicavel dentro do instalador. Essa chave e
--    publica por definicao — qualquer pessoa a extrai do .zip. Portanto ela
--    NAO pode alcancar a tabela de clientes: alcanca uma FUNCAO que recebe
--    um CNPJ e devolve o estado daquele CNPJ e mais nada.
--
-- ============================================================================
--  AS DUAS ARMADILHAS QUE MEDI ANTES DE ESCREVER ISTO
-- ============================================================================
--
--  ARMADILHA 1 — `alter view ... enable row level security` NAO EXISTE
--    A primeira versao deste script usava isso. O Postgres recusa:
--      "ALTER action ENABLE ROW SECURITY cannot be performed on relation"
--    RLS existe em TABELA, nao em view. Quem usa view em Supabase depende de
--    security_invoker + grant, e nao de policy na view.
--
--  ARMADILHA 2 — security_invoker + revoke na tabela = view quebrada
--    Se a view tem security_invoker = true, ela roda com os privilegios de
--    QUEM CHAMOU. Revogando todo acesso da tabela para o anon (que e' o que
--    protege os dados), a propria view falha com "permission denied".
--    E se a view NAO tiver security_invoker, ela roda com privilegio do dono
--    e devolve a lista inteira de CNPJs para qualquer um com a chave.
--
--    Nenhuma das duas pontas serve. A saida e' uma FUNCAO security definer:
--      - roda com privilegio do dono, entao o anon nao precisa de acesso a
--        tabela (revogamos de verdade);
--      - recebe o CNPJ como parametro e devolve SO aquela linha, entao nao
--        existe "listar todos os clientes";
--      - o search_path fica fixado, senao um atacante cria um schema falso e
--        sequestra a referencia dentro da funcao.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Normalizacao de CNPJ
--
-- O sistema guarda CNPJ so com digitos; a tabela pode ter mascara. Comparar
-- cru falharia em todo cliente. IMMUTABLE para poder entrar em indice.
-- ---------------------------------------------------------------------------
create or replace function public.so_digitos(p_texto text)
returns text
language sql
immutable
as $$
  select regexp_replace(coalesce(p_texto, ''), '[^0-9]', '', 'g');
$$;

comment on function public.so_digitos(text) is
  'Remove tudo que nao for digito. Compara CNPJ com ou sem mascara.';

-- ---------------------------------------------------------------------------
-- 2. Indice no CNPJ normalizado
-- ---------------------------------------------------------------------------
create index if not exists idx_libcliente_cnpj_digitos
    on public.libcliente (public.so_digitos(cnpj));

-- ---------------------------------------------------------------------------
-- 3. A funcao de consulta
--
-- Devolve:
--   1 linha com estado 'ok'         -> SistemaPonto preenchido, liberado
--   1 linha com estado 'bloqueado'  -> SistemaPonto vazio, sem pagamento
--   0 linhas                        -> CNPJ nao existe (ou foi excluido)
--
-- A distincao entre "bloqueado" e "nao existe" importa para o software:
-- CNPJ inexistente e erro de instalacao (mascara errada, CNPJ de outra
-- empresa); bloqueado e cobranca em aberto. Mensagens diferentes na tela.
-- ---------------------------------------------------------------------------
drop function if exists public.licenca_ponto(text);

create function public.licenca_ponto(p_cnpj text)
returns table (cnpj text, estado text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
      public.so_digitos(p_cnpj) as cnpj,
      case
        /* bool_or: se QUALQUER registro vivo deste CNPJ tem SistemaPonto
         * preenchido, o cliente esta liberado.
         *
         * Nao e' capricho. MEDIDO: com `limit 1` e CNPJ duplicado na tabela
         * (matriz + filial, ou um registro antigo que nao foi marcado como
         * excluido), a funcao podia devolver a linha VAZIA e bloquear um
         * cliente que pagou. O teste 12 do teste-liberacao-sql.js reproduz
         * exatamente isso.
         *
         * group by garante 1 linha mesmo com N registros. */
        when bool_or(coalesce(btrim(l.sistemaponto), '') <> '') then 'ok'
        else 'bloqueado'
      end as estado
    from public.libcliente l
   where public.so_digitos(l.cnpj) = public.so_digitos(p_cnpj)
     and l.sql_deleted = '0'
   group by public.so_digitos(p_cnpj);
$$;

comment on function public.licenca_ponto(text) is
  'Estado da licenca do ponto para um CNPJ. Unica porta da chave publicavel.';

-- ---------------------------------------------------------------------------
-- 4. Permissoes — o passo que de fato fecha a porta
--
-- Policy NAO remove grant. No Supabase, criar tabela concede tudo a anon e
-- authenticated; e preciso revogar explicitamente.
-- ---------------------------------------------------------------------------
revoke all on public.libcliente from anon, authenticated;
revoke all on function public.licenca_ponto(text) from public;
grant execute on function public.licenca_ponto(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. RLS na tabela (defesa em profundidade)
--
-- A funcao e security definer e ignora RLS, mas ligar RLS aqui protege contra
-- um grant futuro acidental: se alguem conceder select a anon por engano, a
-- política sem clausula deixa passar zero linhas.
-- ---------------------------------------------------------------------------
alter table public.libcliente enable row level security;

-- ---------------------------------------------------------------------------
-- 6. Tabela de maquinas (fase 2, criada agora)
--
-- Deteccao passiva de CNPJ compartilhado. Nao bloqueia nada; registra.
-- O cliente com chave publicavel NAO escreve aqui.
-- ---------------------------------------------------------------------------
create table if not exists public.licenca_ponto_maquinas (
    id          bigserial primary key,
    cnpj        text        not null,
    maquina     text        not null,
    primeira    timestamptz not null default now(),
    ultima      timestamptz not null default now(),
    consultas   integer     not null default 1
);

create unique index if not exists ux_licenca_maquina
    on public.licenca_ponto_maquinas (cnpj, maquina);

comment on table public.licenca_ponto_maquinas is
  'Impressao digital por CNPJ. Deteccao passiva de compartilhamento. Nao bloqueia.';

revoke all on public.licenca_ponto_maquinas from anon, authenticated;
alter table public.licenca_ponto_maquinas enable row level security;

-- ---------------------------------------------------------------------------
-- 7. Conferencia (rode depois, copie o resultado)
-- ---------------------------------------------------------------------------
-- a) a funcao responde para um CNPJ seu:
--    select * from public.licenca_ponto('00.000.000/0000-00');
--
-- b) o anon nao le a tabela (deve dar "permission denied"):
--    set role anon;
--    select * from public.libcliente limit 1;
--    reset role;
--
-- c) o anon le a funcao (deve devolver 1 linha ou 0):
--    set role anon;
--    select * from public.licenca_ponto('00.000.000/0000-00');
--    reset role;
