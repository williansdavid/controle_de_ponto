-- ============================================================================
-- Sistema de Controle de Ponto
-- Migration 001: Estrutura base
-- Banco: SQLite (node:sqlite nativo)
-- Convencao: snake_case, portugues, sem acento
--
-- ---------------------------------------------------------------------------
-- CONSOLIDACAO DA 002 (06/11/2026)
--
-- A migration 002_papel.sql existiu por poucas horas no ambiente de
-- desenvolvimento e foi ABSORVIDA por este arquivo.
--
-- O que veio da 002:
--   - coluna papel em colaborador, com CHECK ('colaborador','admin')
--   - indice parcial idx_colaborador_papel_admin
--
-- ATENCAO: este schema NAO e compativel com um banco criado antes da
-- consolidacao. O re-seed.js faz DROP de todas as tabelas.
-- ---------------------------------------------------------------------------
-- ACRESCIMO DA ETAPA 12 (12/11/2026) — FECHAMENTO DE PERIODO
--
--   fechamento_periodo  — o ATO administrativo de fechar um mes.
--   fechamento_snapshot — os NUMEROS congelados, por colaborador.
--
-- TRES DECISOES DE MODELO:
--
-- 1. FECHAMENTO NAO E status_dia. status_dia decide UM dia de UM
--    colaborador, e pendenciasDaData faz `if (decisao) continue`. Se o
--    fechamento morasse la, ele suprimiria dias inteiros da triagem.
--
-- 2. O SNAPSHOT GUARDA NUMEROS, NAO JSON. Comparar dois fechamentos em
--    coluna e SELECT; em JSON exige reprocessar.
--
-- 3. IMUTAVEL NA LINHA, E NAO SOBRESCRITO. Reabrir preenche reaberto_em; um
--    novo fechamento e linha NOVA com versao incrementada.
--
-- SETE contagens no snapshot (nao cinco): dias_ajustado e dias_nao_iniciado
-- espelham o que calcularPeriodo() produz. Sem elas, o relatorio consolidado
-- perderia a prova de contratacao no meio do mes.
-- ---------------------------------------------------------------------------
-- ACRESCIMO DA ETAPA 12.1 (12/11/2026) — CADEIA DE HASH DO AJUSTE
--
-- PROBLEMA (divida 37): a rota POST /api/triagem/ajuste insere em marcacao
-- sem preencher hash_atual, hash_anterior nem delta_segundos. A linha entra
-- na tabela em qualquer ponto do encadeamento e nao se conecta a nada. A
-- batida e calculada mas nao e verificavel pela cadeia.
--
-- SOLUCAO ESCOLHIDA (opcao C): cadeia SEPARADA, com hash proprio. A cadeia
-- original de marcacoes do colaborador permanece intocada e verificavel; a
-- trilha de ajustes ganha integridade propria, encadeada entre os ajustes
-- do mesmo colaborador.
--
-- POR QUE NAO ENCADEAR O AJUSTE NA CADEIA DE marcacao (opcao A): encadear
-- pelo timestamp exigiria recalcular os hashes de todos os registros
-- seguintes do colaborador — ou seja, REESCREVER HISTORICO. O valor
-- probatorio de uma cadeia esta na imutabilidade; se o sistema pode reescrever
-- o hash de uma marcacao antiga para encaixar um ajuste retroativo, a cadeia
-- nao prova nada.
--
-- POR QUE NAO UMA TRILHA SEM HASH (opcao B): perderia a propriedade de
-- integridade na trilha nova. Um ajuste administrativo e exatamente o tipo
-- de registro que precisa de prova de nao-adulteracao.
--
-- MIGRACAO C1: tabela propria. Nao toca em marcacao, o schema principal nao
-- muda de forma, e a verificacao vira um SELECT proprio.
--
-- UMA LINHA POR REGISTRO DE ajuste, nao por marcacao. Criacao e cancelamento
-- sao DOIS fatos, cada um com seu registro em ajuste (campo='marcacao_criada'
-- e campo='marcacao_cancelada') e cada um com seu elo em ajuste_hash.
-- Sobrescrever apagaria o elo anterior — e nada neste projeto se apaga.
--
-- CADEIA COMECA AGORA (decisao de produto, 12/11/2026): ajustes gravados
-- antes desta migration NAO entram na cadeia. Nao ha backfill. Motivo: hash
-- de fato passado gerado depois nao prova nada sobre o fato — e repetiria o
-- erro que a opcao A foi rejeitada por cometer.
-- ---------------------------------------------------------------------------
-- ACRESCIMO DA ETAPA 14 (17/11/2026) — CIENCIA DO ESPELHO (VIA ASSINADA)
--
-- DECISAO DE PRODUTO (17/11/2026, opcao confirmada pelo usuario): a ciencia
-- do espelho e ASSINATURA FISICA na via impressa. O sistema NAO captura
-- assinatura eletronica.
--
-- POR QUE NAO HA ASSINATURA ELETRONICA: nao existe forma de provar
-- criptograficamente uma assinatura em papel. Fingir que existe seria pior
-- do que nao ter registro nenhum. O sistema registra o que de fato pode
-- provar:
--   (a) qual DOCUMENTO foi emitido  -> relatorio_emissao.id + hash_pdf
--   (b) QUEM registrou o recebimento e QUANDO
--   (c) a qual FECHAMENTO o recebimento se vincula
--
-- POR QUE A CIENCIA SE VINCULA A EMISSAO **E** AO FECHAMENTO:
--   - a emissao identifica o ARQUIVO EXATO que foi impresso (hash do buffer);
--   - o fechamento identifica o ATO ADMINISTRATIVO vigente naquele momento.
--   Um sem o outro nao fecha a cadeia de prova: so a emissao nao diz sob qual
--   fechamento a via foi colhida; so o fechamento nao diz qual PDF circulou.
--
-- POR QUE fechamento_periodo_id ACEITA NULL: uma via pode ser registrada
-- sobre uma emissao cujo mes foi reaberto depois. A linha continua valida —
-- o registro aconteceu — e o fechamento aponta para o ato vigente no
-- instante. NULL so ocorre em emissao parcial (mes nunca fechado), que nao
-- deveria ser impressa para colheita de assinatura, mas o banco nao proibe.
--
-- POR QUE UMA LINHA POR (EMISSAO, COLABORADOR): cada folha e assinada
-- individualmente. Na emissao consolidada de 6 colaboradores existem 6
-- assinaturas, e uma linha unica para o lote nao diria quem entregou a via.
--
-- POR QUE A LINHA E ESTADO ATUAL, E NAO HISTORICO APPEND-ONLY: o mesmo
-- padrao de status_dia. A situacao da via muda (pendente -> recebida) e a
-- linha guarda o estado corrente; o HISTORICO de cada mudanca vive em
-- evento_auditoria com tipo 'ciencia_registrada'. Duplicar o historico aqui
-- criaria duas verdades sobre o mesmo fato.
--
-- POR QUE NAO BLOQUEIA POR PERIODO FECHADO: o recebimento da via e
-- POSTERIOR ao fechamento por natureza. O fechamento do periodo NAO depende
-- da ciencia — o mes esta fechado quando o administrador fecha (decisao
-- herdada da Etapa 12 e reafirmada em 17/11/2026).
-- ---------------------------------------------------------------------------
-- ACRESCIMO DA ETAPA 16 (18/11/2026) — CORRECAO DE HORARIO DA BATIDA
--
-- PROBLEMA (divida 60): o operador esquece de bater o ponto e bate bem
-- depois. O sistema grava o instante em que ele bateu — verdade do sistema,
-- mentira do dia. Saida prevista 17:00, batida as 18:05: o motor apura 65
-- minutos que nao existiram. O administrador so podia cancelar e relancar,
-- o que muda o marcacao_id, cria dois fatos e trata falha de horario como
-- ausencia de registro.
--
-- SOLUCAO: coluna timestamp_ajustado. O horario corrigido NAO substitui o
-- horario original; convive com ele.
--
-- POR QUE NAO UPDATE EM timestamp_servidor: o hash_atual da marcacao e
-- calculado sobre timestamp_servidor (ponto.js, calcularHashEncadeado).
-- Alterar a coluna invalida o hash gravado e quebra a cadeia do colaborador
-- inteiro — exatamente o erro que a Etapa 12.1 rejeitou na opcao A.
--
-- O QUE O SISTEMA PASSA A PODER AFIRMAR: as duas coisas ao mesmo tempo.
-- "a batida ocorreu as 18:05" (timestamp_servidor, fato bruto) e "o horario
-- vigente e 17:00" (timestamp_ajustado, correcao).
--
-- POR QUE O CHECK EXIGE MESMO DIA: a Etapa 16 corrige HORA, nao DATA.
-- Mover a marcacao para outro dia muda o dia de competencia e afeta
-- fechamento ja feito, espelho ja emitido e ciencia ja registrada. Isso e
-- cancelar e relancar, e e outra operacao. A trava no banco garante que nem
-- um UPDATE manual consiga fazer o que a rota proibe.
--
-- POR QUE O CHECK EXIGE AUTOR E MOTIVO: uma correcao de horario sem
-- responsavel e sem justificativa e indistinguivel de adulteracao. A linha
-- mais perigosa do sistema seria um horario corrigido sem ninguem
-- identificado.
--
-- NAO HA INDICE NOVO. As tres consultas de marcacao filtram por
-- substr(timestamp_servidor, 1, 10), que continua correto porque o dia
-- nunca muda. E o dia tem no maximo 4 batidas: qualquer ordenacao por
-- horario vigente e irrelevante em custo.
--
-- ---------------------------------------------------------------------------
-- MIGRACAO PARA BANCO EXISTENTE (LEIA ANTES DE ATUALIZAR PRODUCAO)
--
-- Este arquivo usa CREATE TABLE IF NOT EXISTS. Isso significa:
--   - banco NOVO (re-seed, instalacao limpa): as colunas nascem aqui;
--   - banco EXISTENTE: as colunas NAO sao criadas, e a rota nova falharia
--     com "no such column: timestamp_ajustado".
--
-- Na maquina de desenvolvimento, re-seed.js resolve: ele faz DROP de todas
-- as tabelas antes de aplicar este arquivo.
--
-- Em PRODUCAO com historico, rodar UMA VEZ, com o servidor parado:
--
--   ALTER TABLE marcacao ADD COLUMN timestamp_ajustado TEXT;
--   ALTER TABLE marcacao ADD COLUMN ajustado_por TEXT;
--   ALTER TABLE marcacao ADD COLUMN ajustado_em TEXT;
--   ALTER TABLE marcacao ADD COLUMN motivo_ajuste TEXT;
--
-- ATENCAO: ALTER TABLE no SQLite NAO permite adicionar CHECK nem FK a uma
-- tabela existente. Num banco migrado por ALTER, a trava de "mesmo dia" e a
-- exigencia de autor e motivo existem apenas na rota. E a divida 63.
-- ============================================================================

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;

-- ----------------------------------------------------------------------------
-- colaborador
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS colaborador (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    nome              TEXT    NOT NULL,
    matricula         TEXT    NOT NULL UNIQUE,
    usuario           TEXT    NOT NULL UNIQUE,
    senha_hash        TEXT    NOT NULL,
    cargo             TEXT,
    ativo             INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
    papel             TEXT    NOT NULL DEFAULT 'colaborador'
                      CHECK (papel IN ('colaborador', 'admin')),
    -- senha_flexivel: dispensa a politica de senha obvia para ESTA linha.
    --
    -- Pedido do dono (01/12/2026): "liberar a excecao para o admin base".
    -- 'ponto123' esta em SENHAS_OBVIAS, e sem esta marca a coerencia quebrava:
    -- a senha base servia para ENTRAR (o admin e criado direto no banco) e a
    -- tela "Trocar senha" recusava REDEFINIR para ela.
    --
    -- E POR LINHA, nao uma folga na politica: os demais colaboradores seguem
    -- com a regra inteira. Default 0 — ninguem ganha a excecao por engano.
    senha_flexivel    INTEGER NOT NULL DEFAULT 0 CHECK (senha_flexivel IN (0, 1)),
    criado_em         TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    atualizado_em     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_colaborador_ativo
    ON colaborador (ativo);

CREATE INDEX IF NOT EXISTS idx_colaborador_papel_admin
    ON colaborador (papel)
    WHERE papel = 'admin';

-- ----------------------------------------------------------------------------
-- escala
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS escala (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    colaborador_id        INTEGER NOT NULL,
    dia_semana            INTEGER
                          CHECK (dia_semana IS NULL OR (dia_semana >= 0 AND dia_semana <= 6)),
    data_especifica       TEXT,
    hora_entrada          TEXT,
    hora_saida_almoco     TEXT,
    hora_retorno_almoco   TEXT,
    hora_saida            TEXT,
    carga_liquida_min     INTEGER,
    intervalo_min         INTEGER,
    tipo                  TEXT    NOT NULL DEFAULT 'trabalho'
                          CHECK (tipo IN ('trabalho', 'folga')),
    vigencia_inicio       TEXT    NOT NULL,
    vigencia_fim          TEXT,
    criado_em             TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE CASCADE,
    CHECK (
        (dia_semana IS NOT NULL AND data_especifica IS NULL)
        OR
        (dia_semana IS NULL AND data_especifica IS NOT NULL)
    ),
    CHECK (
        tipo = 'folga'
        OR (
            hora_entrada IS NOT NULL
            AND hora_saida_almoco IS NOT NULL
            AND hora_retorno_almoco IS NOT NULL
            AND hora_saida IS NOT NULL
            AND carga_liquida_min IS NOT NULL
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_escala_colaborador
    ON escala (colaborador_id, vigencia_inicio, vigencia_fim);

CREATE INDEX IF NOT EXISTS idx_escala_data_especifica
    ON escala (colaborador_id, data_especifica);

-- ----------------------------------------------------------------------------
-- marcacao
--
-- Etapa 16: timestamp_servidor e o FATO BRUTO e nunca muda. timestamp_ajustado
-- e o horario vigente, preenchido pelo administrador. O calculo le
-- COALESCE(timestamp_ajustado, timestamp_servidor).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS marcacao (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    colaborador_id        INTEGER NOT NULL,
    tipo                  TEXT    NOT NULL
                          CHECK (tipo IN ('entrada', 'saida_almoco', 'retorno_almoco', 'saida')),
    timestamp_servidor    TEXT    NOT NULL,
    timestamp_ajustado    TEXT,
    ajustado_por          INTEGER,
    ajustado_em           TEXT,
    motivo_ajuste         TEXT,
    timestamp_anterior    TEXT,
    delta_segundos        INTEGER,
    fonte_hora            TEXT    NOT NULL DEFAULT 'local'
                          CHECK (fonte_hora IN ('local', 'local_verificado', 'local_divergente')),
    deriva_segundos       INTEGER,
    ip                    TEXT,
    dispositivo           TEXT,
    hash_anterior         TEXT,
    hash_atual            TEXT,
    cancelada_em          TEXT,
    motivo_cancelamento   TEXT,
    cancelada_por         INTEGER,
    criado_em             TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE RESTRICT,
    FOREIGN KEY (cancelada_por) REFERENCES colaborador (id) ON DELETE SET NULL,
    FOREIGN KEY (ajustado_por)  REFERENCES colaborador (id) ON DELETE SET NULL,
    CHECK (
        cancelada_em IS NULL
        OR (motivo_cancelamento IS NOT NULL AND length(trim(motivo_cancelamento)) > 0)
    ),
    -- ETAPA 16: horario ajustado exige autor, motivo e MESMO DIA.
    -- A trava de dia no banco garante que nem um UPDATE manual consiga
    -- mover a marcacao de competencia, que e o que a rota proibe.
    CHECK (
        timestamp_ajustado IS NULL
        OR (
            ajustado_por IS NOT NULL
            AND motivo_ajuste IS NOT NULL
            AND length(trim(motivo_ajuste)) > 0
            AND length(timestamp_ajustado) >= 19
            AND substr(timestamp_ajustado, 1, 10) = substr(timestamp_servidor, 1, 10)
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_marcacao_colaborador_timestamp
    ON marcacao (colaborador_id, timestamp_servidor);

CREATE INDEX IF NOT EXISTS idx_marcacao_data
    ON marcacao (timestamp_servidor);

CREATE INDEX IF NOT EXISTS idx_marcacao_ativas
    ON marcacao (colaborador_id, timestamp_servidor)
    WHERE cancelada_em IS NULL;

-- ----------------------------------------------------------------------------
-- ajuste
--
-- ATENCAO (verificado no schema real, 18/11/2026): a coluna campo NAO tem
-- CHECK. Ela aceita qualquer texto. Os tres valores usados pelo sistema sao
--   'marcacao_criada', 'marcacao_cancelada', 'marcacao_editada'
-- e a validacao vive nas rotas, nao no banco. Um quarto valor inventado
-- seria aceito pela tabela — motivo pelo qual nenhuma rota pode montar o
-- valor a partir de entrada do usuario.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ajuste (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    marcacao_id       INTEGER,
    colaborador_id    INTEGER NOT NULL,
    autor_id          INTEGER NOT NULL,
    motivo            TEXT    NOT NULL,
    campo             TEXT    NOT NULL,
    valor_original    TEXT,
    valor_corrigido   TEXT,
    criado_em         TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (marcacao_id) REFERENCES marcacao (id) ON DELETE CASCADE,
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE RESTRICT,
    FOREIGN KEY (autor_id) REFERENCES colaborador (id) ON DELETE RESTRICT,
    CHECK (length(trim(motivo)) > 0)
);

CREATE INDEX IF NOT EXISTS idx_ajuste_colaborador
    ON ajuste (colaborador_id, criado_em);

-- ----------------------------------------------------------------------------
-- ajuste_hash
-- Cadeia de integridade da trilha de ajustes (Etapa 12.1, divida 37).
--
-- Uma linha por registro de ajuste. O hash encadeia com o hash da linha
-- anterior DO MESMO COLABORADOR.
--
-- hash_anterior NULL identifica a origem da cadeia: o primeiro ajuste do
-- colaborador. Regra no banco (CHECK) e na aplicacao, porque o proximo elo
-- depende do anterior e um NULL no meio quebraria a verificacao inteira.
--
-- POR QUE ajuste_id E UNIQUE: um elo por registro de ajuste. Se a mesma
-- linha de ajuste tivesse dois elos, a cadeia teria duas verdades sobre o
-- mesmo fato.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ajuste_hash (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    ajuste_id         INTEGER NOT NULL UNIQUE,
    colaborador_id    INTEGER NOT NULL,
    hash_anterior     TEXT,
    hash_atual        TEXT    NOT NULL,
    criado_em         TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (ajuste_id) REFERENCES ajuste (id) ON DELETE RESTRICT,
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE RESTRICT,
    -- hash_atual sempre preenchido, com tamanho de sha256 em hex
    CHECK (length(hash_atual) = 64),
    -- hash_anterior, quando presente, tambem tem 64 caracteres
    CHECK (hash_anterior IS NULL OR length(hash_anterior) = 64)
);

CREATE INDEX IF NOT EXISTS idx_ajuste_hash_colaborador
    ON ajuste_hash (colaborador_id, id);

CREATE INDEX IF NOT EXISTS idx_ajuste_hash_ajuste
    ON ajuste_hash (ajuste_id);

-- ----------------------------------------------------------------------------
-- status_dia
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS status_dia (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    colaborador_id    INTEGER NOT NULL,
    data              TEXT    NOT NULL,
    status            TEXT    NOT NULL
                      CHECK (status IN (
                          'ok',
                          'pendente',
                          'feriado',
                          'folga_nao_programada',
                          'falta_justificada',
                          'falta_injustificada',
                          'ajustado'
                      )),
    motivo            TEXT,
    decidido_por      INTEGER,
    decidido_em       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE RESTRICT,
    FOREIGN KEY (decidido_por) REFERENCES colaborador (id) ON DELETE SET NULL,
    UNIQUE (colaborador_id, data),
    CHECK (
        status NOT IN ('falta_justificada', 'ajustado')
        OR (motivo IS NOT NULL AND length(trim(motivo)) > 0)
    )
);

CREATE INDEX IF NOT EXISTS idx_status_dia_colaborador_data
    ON status_dia (colaborador_id, data);

CREATE INDEX IF NOT EXISTS idx_status_dia_data
    ON status_dia (data);

-- ----------------------------------------------------------------------------
-- feriado
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS feriado (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    data              TEXT    NOT NULL UNIQUE,
    descricao         TEXT    NOT NULL,
    origem            TEXT    NOT NULL DEFAULT 'triagem'
                      CHECK (origem IN ('triagem', 'manual')),
    confirmado_por    INTEGER,
    criado_em         TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (confirmado_por) REFERENCES colaborador (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_feriado_data
    ON feriado (data);

-- ----------------------------------------------------------------------------
-- fechamento_periodo
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fechamento_periodo (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    mes                 TEXT    NOT NULL,
    versao              INTEGER NOT NULL,
    fechado_em          TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    fechado_por         INTEGER NOT NULL,
    observacao          TEXT,
    hash_resumo         TEXT    NOT NULL,
    reaberto_em         TEXT,
    reaberto_por        INTEGER,
    motivo_reabertura   TEXT,
    FOREIGN KEY (fechado_por) REFERENCES colaborador (id) ON DELETE RESTRICT,
    FOREIGN KEY (reaberto_por) REFERENCES colaborador (id) ON DELETE SET NULL,
    CHECK (length(mes) = 7 AND substr(mes, 5, 1) = '-'),
    CHECK (versao >= 1),
    CHECK (
        reaberto_em IS NULL
        OR (motivo_reabertura IS NOT NULL AND length(trim(motivo_reabertura)) > 0)
    ),
    UNIQUE (mes, versao)
);

CREATE INDEX IF NOT EXISTS idx_fechamento_mes
    ON fechamento_periodo (mes, versao);

CREATE UNIQUE INDEX IF NOT EXISTS idx_fechamento_aberto_unico
    ON fechamento_periodo (mes)
    WHERE reaberto_em IS NULL;

-- ----------------------------------------------------------------------------
-- fechamento_snapshot
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fechamento_snapshot (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    fechamento_id     INTEGER NOT NULL,
    colaborador_id    INTEGER NOT NULL,
    previsto_min      INTEGER NOT NULL DEFAULT 0,
    realizado_min     INTEGER NOT NULL DEFAULT 0,
    saldo_min         INTEGER NOT NULL DEFAULT 0,
    dias_ok           INTEGER NOT NULL DEFAULT 0,
    dias_pendentes    INTEGER NOT NULL DEFAULT 0,
    dias_folga        INTEGER NOT NULL DEFAULT 0,
    dias_feriado      INTEGER NOT NULL DEFAULT 0,
    dias_falta        INTEGER NOT NULL DEFAULT 0,
    dias_ajustado     INTEGER NOT NULL DEFAULT 0,
    dias_nao_iniciado INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (fechamento_id) REFERENCES fechamento_periodo (id) ON DELETE CASCADE,
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE RESTRICT,
    UNIQUE (fechamento_id, colaborador_id),
    CHECK (
        previsto_min >= 0 AND realizado_min >= 0
        AND dias_ok >= 0 AND dias_pendentes >= 0
        AND dias_folga >= 0 AND dias_feriado >= 0 AND dias_falta >= 0
        AND dias_ajustado >= 0 AND dias_nao_iniciado >= 0
    )
);

CREATE INDEX IF NOT EXISTS idx_snapshot_fechamento
    ON fechamento_snapshot (fechamento_id);

CREATE INDEX IF NOT EXISTS idx_snapshot_colaborador
    ON fechamento_snapshot (colaborador_id, fechamento_id);

-- ----------------------------------------------------------------------------
-- relatorio_emissao
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS relatorio_emissao (
    id                          INTEGER PRIMARY KEY AUTOINCREMENT,
    mes_referencia              TEXT    NOT NULL,
    colaborador_id              INTEGER,
    escopo                      TEXT    NOT NULL DEFAULT 'consolidado'
                                CHECK (escopo IN ('consolidado', 'individual', 'multiplo')),
    colaboradores_selecionados  TEXT,
    versao                      INTEGER NOT NULL,
    estado                      TEXT    NOT NULL
                                CHECK (estado IN ('parcial', 'oficial')),
    pendencias_na_emissao       INTEGER NOT NULL DEFAULT 0,
    caminho_arquivo             TEXT    NOT NULL,
    hash_pdf                    TEXT,
    emitido_por                 INTEGER NOT NULL,
    emitido_em                  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    substitui_id                INTEGER,
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE RESTRICT,
    FOREIGN KEY (emitido_por) REFERENCES colaborador (id) ON DELETE RESTRICT,
    FOREIGN KEY (substitui_id) REFERENCES relatorio_emissao (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_relatorio_mes
    ON relatorio_emissao (mes_referencia, escopo);

CREATE UNIQUE INDEX IF NOT EXISTS idx_relatorio_oficial_unico
    ON relatorio_emissao (mes_referencia, escopo, COALESCE(colaborador_id, 0))
    WHERE estado = 'oficial';

CREATE UNIQUE INDEX IF NOT EXISTS idx_relatorio_versao_unica
    ON relatorio_emissao (mes_referencia, escopo, COALESCE(colaborador_id, 0), versao);

-- ----------------------------------------------------------------------------
-- ciencia_espelho (ETAPA 14 — via assinada)
--
-- Uma linha por (emissao, colaborador): cada folha e assinada sozinha.
--
-- situacao:
--   pendente  — a folha foi emitida e a via ainda nao voltou ao RH
--   recebida  — a via assinada foi entregue e registrada
--   dispensada— o colaborador nao precisou assinar (afastamento, desligamento)
--
-- O CHECK de 'recebida' exigir registrado_por impede a linha mais perigosa do
-- sistema: uma via marcada como recebida sem ninguem identificado como
-- responsavel pelo registro. Sem autor, o registro nao prova nada.
--
-- A auditoria de cada mudanca vive em evento_auditoria (tipo
-- 'ciencia_registrada'), com o estado anterior e o novo no detalhe.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ciencia_espelho (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    relatorio_emissao_id    INTEGER NOT NULL,
    fechamento_periodo_id   INTEGER,
    colaborador_id          INTEGER NOT NULL,
    situacao                TEXT    NOT NULL DEFAULT 'pendente'
                            CHECK (situacao IN ('pendente', 'recebida', 'dispensada')),
    observacao              TEXT,
    registrado_por          INTEGER,
    registrado_em           TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (relatorio_emissao_id) REFERENCES relatorio_emissao (id) ON DELETE RESTRICT,
    FOREIGN KEY (fechamento_periodo_id) REFERENCES fechamento_periodo (id) ON DELETE RESTRICT,
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE RESTRICT,
    FOREIGN KEY (registrado_por) REFERENCES colaborador (id) ON DELETE SET NULL,
    UNIQUE (relatorio_emissao_id, colaborador_id),
    CHECK (situacao = 'pendente' OR registrado_por IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_ciencia_emissao
    ON ciencia_espelho (relatorio_emissao_id, colaborador_id);

CREATE INDEX IF NOT EXISTS idx_ciencia_colaborador
    ON ciencia_espelho (colaborador_id, registrado_em);

CREATE INDEX IF NOT EXISTS idx_ciencia_situacao
    ON ciencia_espelho (situacao)
    WHERE situacao <> 'recebida';

-- ----------------------------------------------------------------------------
-- evento_auditoria
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evento_auditoria (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo          TEXT    NOT NULL
                  CHECK (tipo IN (
                      'salto_relogio',
                      'correcao_hora',
                      'autorizacao_admin',
                      'login',
                      'login_falha',
                      'logout',
                      'bloqueio_relogio',
                      'backup',
                      'fechamento_periodo',
                      'reabertura_periodo',
                      'ajuste_batida_criada',
                      'ajuste_batida_cancelada',
                      'ajuste_horario_alterado',
                      'ciencia_registrada'
                  )),
    detalhe       TEXT,
    usuario_id    INTEGER,
    criado_em     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (usuario_id) REFERENCES colaborador (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_evento_tipo_data
    ON evento_auditoria (tipo, criado_em);

CREATE INDEX IF NOT EXISTS idx_evento_usuario
    ON evento_auditoria (usuario_id, criado_em);

-- ----------------------------------------------------------------------------
-- sessao
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sessao (
    id              TEXT    PRIMARY KEY,
    colaborador_id  INTEGER NOT NULL,
    tipo            TEXT    NOT NULL DEFAULT 'ponto'
                    CHECK (tipo IN ('ponto', 'admin')),
    criado_em       TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    expira_em       TEXT    NOT NULL,
    FOREIGN KEY (colaborador_id) REFERENCES colaborador (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessao_expira
    ON sessao (expira_em);