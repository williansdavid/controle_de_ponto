-- ============================================================================
-- Seed de desenvolvimento
-- 6 colaboradores com jornadas variadas
--
-- VERSAO 3 (06/11/2026): inclui a coluna papel no INSERT de colaborador,
-- apos a consolidacao da migration 002 no 001_schema.sql.
--
-- Willians David e o unico administrador. O cargo 'Administrador' ja
-- existia; agora o papel acompanha, para que o login administrativo
-- funcione sem depender de UPDATE posterior.
--
-- As marcacoes NAO sao geradas aqui: a cadeia de hash depende da ordem e
-- nao pode ser calculada em SQL puro. Quem gera marcacao e o re-seed.js.
--
-- Vigencia de escala usa date('now','localtime') para funcionar em
-- qualquer dia em que o seed for rodado.
--
-- Senha de todos: ponto123, preenchida pelo re-seed.js (scrypt com salt).
--
-- ---------------------------------------------------------------------------
-- DIVIDA REGISTRADA: a excecao pontual do Willians (D+7) tem
-- hora_retorno_almoco = '13:00' e hora_saida = '12:00', ou seja, retorno
-- DEPOIS da saida. O CHECK do schema nao valida ordem de horarios, entao o
-- registro entra. O motor de calculo vai produzir intervalo negativo nesse
-- dia. Nao foi corrigido agora porque alterar o seed muda o resultado das
-- suites de calculo ja verdes (93 testes). Fica para a revisao da Etapa 10,
-- quando a tela de escala exibir esses dados.
-- ---------------------------------------------------------------------------
-- ============================================================================

PRAGMA foreign_keys = ON;

DELETE FROM sessao;
DELETE FROM relatorio_emissao;
DELETE FROM evento_auditoria;
DELETE FROM feriado;
DELETE FROM status_dia;
DELETE FROM ajuste;
DELETE FROM marcacao;
DELETE FROM escala;
DELETE FROM colaborador;

-- ----------------------------------------------------------------------------
-- Colaboradores. senha_hash preenchida pelo re-seed.js.
-- papel: 'colaborador' na maioria, 'admin' apenas para o Willians.
-- ----------------------------------------------------------------------------
INSERT INTO colaborador (nome, matricula, usuario, senha_hash, cargo, ativo, papel, senha_flexivel) VALUES
('Ana Paula Ribeiro',    '001', 'ana.ribeiro',     'PENDENTE', 'Analista Administrativo', 1, 'colaborador', 0),
('Bruno Costa Lima',     '002', 'bruno.lima',      'PENDENTE', 'Tecnico de Suporte',      1, 'colaborador', 0),
('Carla Menezes Souza',  '003', 'carla.souza',     'PENDENTE', 'Assistente Financeiro',   1, 'colaborador', 0),
('Diego Almeida',        '004', 'diego.almeida',   'PENDENTE', 'Operador de Producao',    1, 'colaborador', 0),
('Elaine Ferreira',      '005', 'elaine.ferreira', 'PENDENTE', 'Coordenadora',            1, 'colaborador', 0),
('Administrador',        '006', 'administrador',   'PENDENTE', 'Administrador',           1, 'admin', 1);

-- ----------------------------------------------------------------------------
-- Escalas, vigentes desde o inicio do ano corrente
-- ----------------------------------------------------------------------------

-- Ana: 08:00-17:00, almoco 12:00-13:00, seg a sex, 8h liquidas
INSERT INTO escala (colaborador_id, dia_semana, hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min, tipo, vigencia_inicio, vigencia_fim)
SELECT 1, ds, '08:00', '12:00', '13:00', '17:00', 480, 60, 'trabalho', date('now','localtime','start of year'), NULL
FROM (SELECT 1 AS ds UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5);

-- Bruno: 09:00-18:00, almoco 12:30-13:30
INSERT INTO escala (colaborador_id, dia_semana, hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min, tipo, vigencia_inicio, vigencia_fim)
SELECT 2, ds, '09:00', '12:30', '13:30', '18:00', 480, 60, 'trabalho', date('now','localtime','start of year'), NULL
FROM (SELECT 1 AS ds UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5);

-- Carla: 08:00-14:00, jornada de 6h sem intervalo
INSERT INTO escala (colaborador_id, dia_semana, hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min, tipo, vigencia_inicio, vigencia_fim)
SELECT 3, ds, '08:00', '11:00', '11:00', '14:00', 360, 0, 'trabalho', date('now','localtime','start of year'), NULL
FROM (SELECT 1 AS ds UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5);

-- Diego: turno da tarde 14:00-23:00, almoco 18:00-19:00
INSERT INTO escala (colaborador_id, dia_semana, hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min, tipo, vigencia_inicio, vigencia_fim)
SELECT 4, ds, '14:00', '18:00', '19:00', '23:00', 480, 60, 'trabalho', date('now','localtime','start of year'), NULL
FROM (SELECT 1 AS ds UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5);

-- Elaine: vigencia 1 (08:00-17:00) ate 30 dias atras; vigencia 2 (07:00-16:00) depois
INSERT INTO escala (colaborador_id, dia_semana, hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min, tipo, vigencia_inicio, vigencia_fim)
SELECT 5, ds, '08:00', '12:00', '13:00', '17:00', 480, 60, 'trabalho',
       date('now','localtime','start of year'),
       date('now','localtime','-31 days')
FROM (SELECT 1 AS ds UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5);

INSERT INTO escala (colaborador_id, dia_semana, hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min, tipo, vigencia_inicio, vigencia_fim)
SELECT 5, ds, '07:00', '11:00', '12:00', '16:00', 480, 60, 'trabalho',
       date('now','localtime','-30 days'),
       NULL
FROM (SELECT 1 AS ds UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5);

-- Willians: 08:00-17:00, seg a sex
INSERT INTO escala (colaborador_id, dia_semana, hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min, tipo, vigencia_inicio, vigencia_fim)
SELECT 6, ds, '08:00', '12:00', '13:00', '17:00', 480, 60, 'trabalho', date('now','localtime','start of year'), NULL
FROM (SELECT 1 AS ds UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5);

-- Excecao pontual: Willians trabalha no proximo sabado (D+7)
INSERT INTO escala (colaborador_id, data_especifica, hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida, carga_liquida_min, intervalo_min, tipo, vigencia_inicio, vigencia_fim)
VALUES (6, date('now','localtime','+7 days'), '08:00', '11:00', '12:00', '17:00', 480, 60, 'trabalho',
        date('now','localtime','start of year'), NULL);

-- ----------------------------------------------------------------------------
-- Feriado de teste, 10 dias atras (cai em dia util proximo)
-- ----------------------------------------------------------------------------
INSERT INTO feriado (data, descricao, origem) VALUES
(date('now','localtime','-10 days'), 'Feriado de teste (seed de desenvolvimento)', 'manual');

-- ----------------------------------------------------------------------------
-- status_dia: vazio de proposito. A triagem e que preenche.
-- ----------------------------------------------------------------------------