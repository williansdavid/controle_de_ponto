-- ============================================================================
--  liberacao-ponto.sql
--  Liberacao do Controle de Ponto pelo Supabase
--  Versao 2 — autocontida: cria a propria tabela de licencas.
-- ----------------------------------------------------------------------------
--  COMO USAR
--    Supabase Dashboard > SQL Editor > New query > colar tudo > Run.
--    Idempotente: pode rodar mais de uma vez sem erro.
--
--  POR QUE A VERSAO 1 FALHOU
--    Ela lia a tabela `libcliente`. Essa tabela nao existe neste projeto —
--    este projeto e' para nascer vazio. E nao ha como uma funcao do Supabase
--    consultar uma tabela de OUTRO projeto Supabase, nem de um MySQL: nao
--    existe SQL entre projetos. O caminho e' este: a lista de licencas mora
--    aqui, e se um dia ela vier do seu sistema atual, vem por copia/carga,
--    nao por consulta.
--
--  O QUE O SCRIPT FAZ
--    1. cria a tabela public.licencas_ponto (uma linha por CNPJ cliente)
--    2. normaliza CNPJ aceitando o formato NOVO com letras
--    3. cria a funcao que o instalador consulta
--    4. fecha a tabela para a chave publicavel
-- ============================================================================
--  POR QUE UMA FUNCAO E NAO UMA VIEW
--
--  Duas armadilhas medidas contra Postgres real antes de escrever isto:
--
--  ARMADILHA 1 — `alter view ... enable row level security` NAO EXISTE
--    Erro: "ALTER action ENABLE ROW SECURITY cannot be performed on relation".
--    RLS existe em TABELA, nao em view.
--
--  ARMADILHA 2 — security_invoker + revoke = view quebrada
--    Com security_invoker=true a view roda com privilegio de QUEM CHAMOU;
--    revogar o acesso da tabela para anon (que e' o que protege os dados)
--    faz a propria view falhar com permission denied. Sem security_invoker,
--    ela roda como dono e devolve TODOS os CNPJs para quem tem a chave.
--
--  Solucao: funcao SECURITY DEFINER que recebe o CNPJ e devolve so aquela
--  linha. O anon nao tem acesso a tabela — so executa a funcao.
-- ============================================================================
--  CNPJ ALFANUMERICO — LEIA ANTES DE MEXER NA NORMALIZACAO
--
--  A Receita Federal passou a emitir CNPJ com LETRAS em 31/07/2026 no
--  formato AA.AAA.AAA/AAAA-DV (14 posicoes, so o DV continua numerico).
--  Fonte: gov.br/receitafederal > CNPJ Alfanumerico.
--
--  A versao 1 desta funcao removia tudo que nao fosse digito. Isso apagava
--  as letras e fazia dois CNPJs diferentes caírem no mesmo valor:
--    00.000.000/E08G-12  ->  0000000000812   (colide)
--  Agora a normalizacao mantem letras e digitos, em MAIUSCULA.
--  Se voce trocar a expressao, troque nos DOIS lugares: na funcao de
--  normalizacao e no indice.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Normalizacao de CNPJ
--    Remove pontuacao, mantem 0-9 e A-Z, em maiuscula.
--    IMMUTABLE para poder ser usada em indice.
-- ---------------------------------------------------------------------------
create or replace function public.cnpj_normalizar(p_texto text)
returns text
language sql
immutable
as $$
  select upper(regexp_replace(coalesce(p_texto, ''), '[^0-9A-Za-z]', '', 'g'));
$$;

comment on function public.cnpj_normalizar(text) is
  'Normaliza CNPJ: remove pontuacao, mantem 0-9 e A-Z em maiuscula. Aceita o formato alfanumerico (Receita, 31/07/2026).';

-- ---------------------------------------------------------------------------
-- 2. Tabela de licencas
--
--    Uma linha por cliente. Preenchida a mao pelo dono (Table Editor) ou por
--    script de carga.
--
--    sistemas_ponto = o que libera este produto. Separado de `sistema` porque
--    o mesmo cliente pode ter outro produto seu liberado e este nao.
--
--    ativo = false encerra o contrato e bloqueia; nao apaga o historico.
--    bloqueado_motivo aparece na tela do cliente, entao escreva como se ele
--    fosse ler: "Mensalidade em aberto" e nao "inadimplente id 33".
-- ---------------------------------------------------------------------------
create table if not exists public.licencas_ponto (
    id               bigserial primary key,
    cnpj             text        not null,
    razao_social     text,
    sistemas_ponto   boolean     not null default false,
    ativo            boolean     not null default true,
    bloqueado_motivo text,
    criado_em        timestamptz not null default now(),
    atualizado_em    timestamptz not null default now()
);

comment on table public.licencas_ponto is
  'Licencas do Controle de Ponto. Uma linha por CNPJ. Fonte da verdade da liberacao.';

comment on column public.licencas_ponto.sistemas_ponto is
  'true = produto liberado. false = bloqueado (administracao para; marcacao nunca para).';

-- CNPJ unico, comparado ja normalizado.
-- O indice e' o que impede duplicata (matriz + filial no mesmo CNPJ, cadastro
-- repetido). Sem ele, a funcao teria que escolher uma linha entre varias —
-- e essa escolha errada ja bloqueou cliente pagante na versao 1 (bug medido).
create unique index if not exists ux_licencas_ponto_cnpj
    on public.licencas_ponto (public.cnpj_normalizar(cnpj));

-- ---------------------------------------------------------------------------
-- 3. A funcao que o instalador consulta
--
-- Devolve:
--   1 linha com estado 'ok'         -> liberado
--   1 linha com estado 'bloqueado'  -> sem contrato ativo
--   0 linhas                        -> CNPJ desconhecido (o software trata
--                                      como "licenca nao encontrada", que e'
--                                      erro de instalacao, nao de cobranca)
--
-- security definer + search_path fixo: a funcao roda com privilegio do dono
-- (o anon nunca toca a tabela) e nao pode ser sequestrada por um schema falso.
-- ---------------------------------------------------------------------------
drop function if exists public.licenca_ponto(text);

create function public.licenca_ponto(p_cnpj text)
returns table (cnpj text, estado text, razao_social text, motivo text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
      public.cnpj_normalizar(p_cnpj)                    as cnpj,
      /* bool_or em vez de limit 1: se por qualquer motivo existirem duas
       * linhas para o mesmo CNPJ (indice removido, carga manual), basta UMA
       * estar liberada e ativa para o cliente nao ser bloqueado por engano.
       * MEDIDO na versao 1: com limit 1 e duplicata, cliente pagante era
       * bloqueado. */
      case
        when bool_or(l.sistemas_ponto and l.ativo) then 'ok'
        else 'bloqueado'
      end                                               as estado,
      max(l.razao_social)                               as razao_social,
      max(l.bloqueado_motivo)                           as motivo
    from public.licencas_ponto l
   where public.cnpj_normalizar(l.cnpj) = public.cnpj_normalizar(p_cnpj)
   group by public.cnpj_normalizar(p_cnpj);
$$;

comment on function public.licenca_ponto(text) is
  'Estado da licenca do ponto para um CNPJ. Unica porta da chave publicavel.';

-- ---------------------------------------------------------------------------
-- 4. Permissoes — o passo que de fato fecha a porta
--
-- Policy NAO remove grant. O Supabase concede tudo a anon ao criar a tabela;
-- e' preciso revogar explicitamente.
-- ---------------------------------------------------------------------------
revoke all on public.licencas_ponto from anon, authenticated;
revoke all on function public.licenca_ponto(text) from public;
grant execute on function public.licenca_ponto(text) to anon, authenticated;

-- a sequence do bigserial tambem nao fica exposta
revoke all on sequence public.licencas_ponto_id_seq from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. RLS na tabela (defesa em profundidade)
--
-- A funcao e security definer e ignora RLS. Ligar RLS aqui protege contra um
-- grant futuro acidental: sem policy, ninguem le nada pela via direta.
-- ---------------------------------------------------------------------------
alter table public.licencas_ponto enable row level security;

-- ---------------------------------------------------------------------------
-- 6. Tabela de maquinas (fase 2, criada agora para nao exigir outra migracao)
--
-- Deteccao passiva de CNPJ compartilhado entre instalacoes. Nao bloqueia;
-- registra. O instalador NAO escreve aqui: quem grava e' uma Edge Function
-- com chave secreta, ou o dono.
-- ---------------------------------------------------------------------------
create table if not exists public.licencas_ponto_maquinas (
    id        bigserial primary key,
    cnpj      text        not null,
    maquina   text        not null,
    primeira  timestamptz not null default now(),
    ultima    timestamptz not null default now(),
    consultas integer     not null default 1
);

create unique index if not exists ux_licencas_maquina
    on public.licencas_ponto_maquinas (public.cnpj_normalizar(cnpj), maquina);

revoke all on public.licencas_ponto_maquinas from anon, authenticated;
revoke all on sequence public.licencas_ponto_maquinas_id_seq from anon, authenticated;
alter table public.licencas_ponto_maquinas enable row level security;

-- ---------------------------------------------------------------------------
-- 6b. Recarregar o cache do PostgREST
--
-- O PostgREST (a camada que transforma o banco em API REST) guarda um cache
-- do schema. Uma funcao criada agora responde
--   404 {"code":"PGRST202","message":"Could not find the function ..."}
-- ate esse cache ser recarregado — pode levar um minuto, ou nao acontecer
-- sozinho. Nao e' erro de permissao nem de nome; e' cache velho.
--
-- Este NOTIFY forca o recarregamento na hora. Se voce criar OUTRA funcao
-- depois, rode esta linha de novo.
-- ---------------------------------------------------------------------------
notify pgrst, 'reload schema';

-- ---------------------------------------------------------------------------
-- 7. Exemplos — descomente e troque pelo seu dado
-- ---------------------------------------------------------------------------
-- Cliente liberado:
-- insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto)
-- values ('00.000.000/0001-00', 'EMPRESA EXEMPLO LTDA', true)
-- on conflict do nothing;
--
-- Cliente bloqueado por mensalidade:
-- insert into public.licencas_ponto (cnpj, razao_social, sistemas_ponto, bloqueado_motivo)
-- values ('11.111.111/0001-11', 'OUTRA EMPRESA LTDA', false, 'Mensalidade em aberto')
-- on conflict do nothing;

-- ---------------------------------------------------------------------------
-- 8. Conferencia — rode depois e me mande o resultado
-- ---------------------------------------------------------------------------
-- a) a funcao responde? (troque pelo CNPJ de um cliente seu)
--    select * from public.licenca_ponto('00.000.000/0001-00');
--
-- b) a tabela tem o que voce espera?
--    select id, cnpj, razao_social, sistemas_ponto, ativo from public.licencas_ponto;
--
-- c) O TESTE QUE IMPORTA — como anon, a tabela deve dar permission denied:
--    set role anon;
--    select * from public.licencas_ponto limit 1;      -- esperado: erro
--    select * from public.licenca_ponto('00.000.000/0001-00');  -- esperado: 1 linha
--    reset role;
