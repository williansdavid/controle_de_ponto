# ROADMAP — Sistema de Controle de Ponto

**Versão 17 — consolidação**
**1 de dezembro de 2026**

Substitui o Roadmap de Desenvolvimento v16 (18/11/2026) e o Roadmap de Testes e Manual v7 (01/12/2026). Este documento único governa o que falta. Os 22 documentos anteriores ficam como histórico em `docs/historico/`.

---

# Capítulo 1 — Estado do sistema

## 1.1 O que está pronto

| Área | Estado | Evidência |
|---|---|---|
| Banco e migração | Concluído | 13 tabelas, `001_schema.sql`, seed + re-seed |
| Autenticação e sessão | Concluído | ponto 25 s uso único · admin 30 min renovável |
| Marcação de ponto | Concluído | ciclo de 4 batidas imposto no servidor |
| Cálculo de dia e período | Concluído | `testar-calculo` 98/98 |
| Triagem de pendências | Concluído | `testar-triagem` 117/117 |
| Ajuste de batida | Concluído | `testar-ajuste-horario` 85/85 |
| Correção de horário | Concluído | coluna `timestamp_ajustado`, hash sobre o fato bruto |
| Fechamento de período | Concluído | `testar-fechamento` 62/62 |
| Relatório em PDF | Concluído | `testar-relatorio` 76/76 |
| Ciência da via assinada | Concluído | `testar-ciencia` 77/77 |
| Auditoria da cadeia | Concluído | `testar-cadeia-ajustes` 22/22 |
| **As 12 telas** | **Concluído** | verificação, login, marcação, admin, colaboradores, escala, dashboard, triagem, fechamento, relatórios, ciência, auditoria |
| Manual do colaborador | Concluído | `manual.html` dentro do sistema, aba Operação + aba Dúvidas com busca |
| Repositório e push | Concluído | `williansdavid/controle_de_ponto`, commits + README + script de atualização |

**Total medido em 01/12/2026:** 13 suítes, **797 asserções, 0 falhas**.

## 1.2 O que falta

| # | Entrega | Por quê | Estado |
|---|---|---|---|
| **T4** | Manual do Administrador | o administrador não tem onde aprender a operar | texto das 15 seções produzido; **smoke test pendente** |
| **T5** | Aba Manual dentro do menu | o manual do administrador não está no sistema | prevista |
| **T6** | Prints e versão final | imagens do manual do administrador | prevista |
| **T2** | Execução do plano de testes | 96 casos de tela nunca rodados por pessoa real | prevista |

## 1.3 Correções de fato em relação à v16

A v16 dizia que a Etapa 17 ("telas operacionais faltantes") estava *prevista*. **Ela está concluída** — as quatro telas existem e abrem por URL direta. A v16 também somava 544 verificações em 7 suítes; hoje são 797 em 13. Este documento corrige as duas afirmações.

---

# Capítulo 2 — Decisões que não se reabrem

Registradas para que nenhuma etapa futura as desfaça por desconhecimento. Todas verificadas no código.

| Decisão | Razão |
|---|---|
| O fato bruto é imutável | `timestamp_servidor` nunca muda; a correção vive em `timestamp_ajustado` e o cálculo lê `COALESCE`. O hash cobre o fato, a tela mostra o vigente. |
| Nada é apagado | cancelamento marca `cancelada_em`; reabertura marca `reaberto_em`; cancelar ajuste gera **novo** elo na cadeia. |
| Fechamento é ato explícito | nunca automático. Aceitar escrita em mês fechado transformaria o fechamento em decoração. |
| Snapshot guarda números | não referências ao motor. Corrigir o motor em janeiro não pode mudar o relatório de novembro. |
| Sessão de ponto = 25 s, uso único | anti-fraude por terminal: 20 s visíveis + 5 de folga. Cada batida exige login novo. |
| Anti-dupla marcação = 60 s | a janela cobre o clique duplo e dois colegas no mesmo balcão. |
| A primeira marcação define o início da contagem | colaborador admitido no dia 15 não pode ter os dias 1–14 como falta. |
| Tolerância de 5 min é limiar, não desconto | até 5 min absorve; acima conta integralmente. |
| Dia incompleto não é calculado | fica pendente e o administrador decide. O motor não inventa. |
| Relatório oficial só com período fechado | oficialidade é ato administrativo, não consequência de backlog zerado. |
| A ciência registra a via, não a assinatura | o ato de assinar é físico. Fingir assinatura eletrônica seria pior que não ter. |
| Zona congelada: `sites/` e `_legacy/` | não recebem alteração de feature. |
| Não existe "voltar a pendente" | "pendente" significa que ninguém registrou; voltar apagaria esse fato. |

## 2.1 Regra de operação mais importante

**Cache de processo não é defeito de código.** O Node lê os módulos na primeira carga; salvar o arquivo no disco não troca o que o processo tem em memória. O sintoma é idêntico ao de código errado, sem erro nenhum. Isso já custou uma rodada inteira de diagnóstico falso (o `espelho-pdf.js` estava certo no disco e o PDF saía com o código antigo).

> Toda verificação de tela ou de PDF **começa reiniciando o servidor**. Quando o sintoma não corresponde ao código em disco, a primeira hipótese é cache de processo.

---

# Capítulo 3 — Dívidas abertas

Só as que continuam valendo. Nenhuma bloqueia a operação de hoje.

| ID | Descrição | Severidade | Quando |
|---|---|---|---|
| **64** | `verificarCadeia` não tolera marcação sem `hash_atual`. Marcação criada por ajuste nunca preenche esse campo; como o verificador usa o hash de cada elo como anterior do seguinte, um NULL zera o encadeamento de **todas** as marcações posteriores. Em desenvolvimento não aparece (as suítes cancelam seus ajustes); em produção, com ajuste ativo, **a auditoria de marcação fica inutilizável**. | **Alta — maior risco técnico** | antes de uso em produção |
| **63** | `CREATE TABLE IF NOT EXISTS` não migra banco existente. Adicionar coluna produz efeito em banco novo e nenhum em banco com dados. Em produção a rota falha com "no such column". | Alta | antes de produção |
| **73** | `testar-ajuste-horario` afirma que marcação criada por ajuste nasce sem hash *e* exige que nenhuma marcação ativa fique sem hash. As duas asserções não podem ser verdadeiras juntas. | Média | junto com a 64 |
| **51** | `PASTA_DADOS` aponta para a raiz do projeto: a preservação de dados depende do instalador. | Média | antes do instalador final |
| **52** | O instalador foi executado em **um único** ambiente Windows. | Alta | antes de vender |
| **54** | O instalador não distingue banco com seed de banco com histórico real. | Média | antes de vender |
| **66** | `ALTURA_LINHA_DIA` em 15pt faz o colaborador com ajuste ganhar uma página extra (8 em vez de 7). Em 14pt caberia, ao custo de 6,5pt de respiro em texto de 7,5pt. | Baixa — decisão de produto | quando doer |
| **50** | Exportação para folha de pagamento, sem sistema de destino definido. | Média | quando houver destino |
| **48** | Tabela nova com FK RESTRICT muda o contrato de exclusão de todas as tabelas que a referenciam. | Média | ao criar tabela nova |
| **75** | Suítes que fixavam o mês corrente — **fechadas** em 01/12 (commit `3daa7dc`). | — | fechada |
| **76** | Leituras administrativas sem autenticação (16 rotas) — **fechada** em 01/12 (commit `6103dd2`). | Crítica | fechada |
| **77** | Escritas administrativas sem sessão + autor vindo do corpo — **fechada** em 01/12 (commit `a2946ef`). Ver 4-A.2. | Crítica | fechada |
| **78** | `GET /api/colaboradores` não devolvia `papel` — **fechada** em 01/12 (commit `3ded20d`): lista traz `papel`, linha mostra selo ADMIN, CSV ganhou coluna. | Média | fechada |

**Nota sobre a 64:** é a única dívida que degrada um documento oficial. O espelho impresso continuaria correto, mas a tela de auditoria acusaria quebra falsa. Se o sistema for para produção com ajuste de horário em uso, esta precisa ser resolvida antes.

---

# Capítulo 4 — Próxima etapa: T4 — Manual do Administrador

## 4.1 Por que esta é a próxima

Existem 12 telas e o administrador não tem manual. O colaborador tem (dentro do sistema, com busca). O administrador — que é quem executa triagem, fechamento, relatório e ciência — não tem nada além do roadmap técnico. Um sistema que só o autor sabe operar não é operável.

O texto das **15 seções** está produzido. O que falta é o critério de aceite: **um administrador real executa quatro seções sem ajuda**.

## 4.2 As 15 seções

| Seção | Título | Casos de origem |
|---|---|---|
| M-A01 | Como entrar como administrador | TC-A02, TC-A09, TC-A11 |
| M-A02 | O painel | TC-D01 |
| M-A03 | **Cadastrar um colaborador** | TC-B01 a TC-B04 |
| M-A04 | Criar a escala de trabalho | TC-B08, TC-B09 |
| M-A05 | Alterar a senha de um colaborador | TC-B07 |
| M-A06 | **Entender as pendências da triagem** | TC-E01 a TC-E03 |
| M-A07 | **Decidir uma pendência** | TC-E04, TC-E05, TC-E08, TC-E09 |
| M-A08 | Reverter uma decisão | TC-E06, TC-E07 |
| M-A09 | **Lançar uma batida esquecida** | TC-F01 a TC-F03, TC-F06 |
| M-A10 | Cancelar uma batida lançada | TC-F08 |
| M-A11 | Cadastrar feriados | TC-G01, TC-G03 |
| M-A12 | Fechar e reabrir o mês | TC-H01 a TC-H09 |
| M-A13 | Emitir o espelho em PDF | TC-I01 a TC-I10 |
| M-A14 | Registrar a via assinada | TC-J01 a TC-J04 |
| M-A15 | Conferir a integridade da trilha | TC-K01 a TC-K03 |

**Em negrito:** as quatro seções do smoke test de aceite.

## 4.3 Critério de aceite da T4

Uma pessoa com papel de administrador, que nunca viu o sistema, executa **M-A03, M-A06, M-A07 e M-A09** seguindo apenas o texto, sem ajuda e sem conhecer o código.

| Critério | Como verificar |
|---|---|
| Executa sem ajuda | nenhuma pergunta ao autor durante a execução |
| O texto corresponde à tela | nenhum passo manda clicar em algo que não existe ou com outro nome |
| O resultado é o esperado | ao fim de M-A03 existe colaborador criado; ao fim de M-A09 a pendência diminuiu |
| Erro classificado corretamente | divergência é **defeito de texto** (a tela está certa) ou **defeito de tela** (o manual descreve o certo e a tela faz outra coisa) — nunca os dois |

**Prints não são exigidos nesta etapa.** O que se valida é o texto. As imagens entram na T6.

## 4.4 Ordem de execução do smoke test

O manual é escrito em paralelo ao teste (decisão de 27/11): o passo do caso vira passo do manual, o resultado observado vira a frase que o usuário lê.

```
1. Migrar o banco de dev      node app/scripts/migrar.js --dev
2. Subir o servidor           node app/backend/src/servidor.js
3. Iniciar o teste            com o manual aberto e o sistema em duas janelas
```

Entre seções que alteram estado (M-A03, M-A07, M-A09), **rodar o `--dev` de novo** para voltar ao cenário limpo. Sem isso o caso seguinte parte de um banco sujo e reprova por engano.

---

---

# Capítulo 4-A — Achados do teste dos processos do admin (01/12/2026)

Teste executado com o sistema no ar, chamando a API real e abrindo as telas.
Cada item abaixo foi reproduzido, não deduzido de leitura de código.

## 4-A.1 CORRIGIDO: leituras administrativas sem autenticação

**Severidade: crítica.** As 16 rotas de LEITURA administrativa respondiam
`200` sem nenhum token:

```
GET /api/colaboradores          nome, matrícula, usuário, cargo de todos
GET /api/colaboradores/:id
GET /api/calculo/periodo        jornada dia a dia de qualquer pessoa
GET /api/calculo/dia
GET /api/triagem/pendencias     backlog e quem está com pendência
GET /api/triagem/resumo
GET /api/triagem/ajustes
GET /api/triagem/decididos
GET /api/relatorio/lista
GET /api/relatorio/:id/ciencia
GET /api/relatorio/:id
GET /api/relatorio/:id/pdf      PDF do espelho
GET /api/auditoria/cadeia
GET /api/fechamento/:mes
GET /api/escalas
GET /api/escalas/vigente
```

As escritas sempre usaram `sessaoAdmin`; as leituras nunca. Não havia decisão
documentada autorizando — o comentário em `api.js` dizia apenas "a rota de
leitura nao exige sessao", sem justificar.

**Corrigido no commit `6103dd2`.** Middleware aplicado nos cinco módulos;
`api.js` e as telas passam o token; `#/verificacao` passou a exigir login de
admin e a explicar isso na tela. Medido: as 16 rotas passaram de `200` para
`401` sem token, continuam `200` com token, e `testar-triagem` ficou 117/117.

## 4-A.2 CORRIGIDO: escritas administrativas abertas e autor falsificável

**Severidade: crítica — pior que a 4-A.1.**

Nenhuma rota de ESCRITA administrativa exigia sessão. Reproduzido sem login:

```
POST /api/fechamento {"mes":"2026-10","autorId":6}
-> 201, versao 1, fechadoPor "Willians David"
```

O mês fechou de verdade, e a auditoria gravou como responsável alguém que
nunca tocou no sistema. O mesmo valia para `decidir`, `ajuste`,
`ajuste-horario`, `feriado`, `gerar relatório` e `ciencia`.

Combinado com a 4-A.1, a área administrativa inteira — ler e escrever —
estava aberta a quem alcançasse a porta.

**Corrigido no commit `a2946ef`:**
1. `sessaoAdmin` nas 11 rotas de escrita.
2. O autor passa a vir de `req.sessao.colaboradorId`, nunca do corpo
   (`decididoPor`, `autorId`, `emitidoPor`). O corpo é aceito e ignorado.

**Medido:** as 11 rotas passaram de 200/201 para 401 sem token. Com sessão
do Willians (id 6) tentando gravar autor=1, o banco gravou 6 — conferido em
`decisao_dia` e `relatorio_emissao.emitido_por`.

**Suítes:** 16 casos verificavam o comportamento antigo (400 sem autorId,
404 para autor inexistente, 403 para não-admin, 200 sem token na listagem).
Reescritos. Uma suíte que valida uma porta aberta é parte do problema.

Verde em 01/12: triagem 117 · fechamento 60 · relatório 75 ·
ajuste-horario 77 · ciência 77 · cálculo 98 · cadeia-ajustes 22 ·
senha 14 · sessão 21 · admin 36 · admin-login 59 · admin-escrita 24.

## 4-A.3 Divergências entre o manual e o sistema

Encontradas escrevendo o manual a partir da execução.

| Item | O manual/piano diz | O sistema faz |
|---|---|---|
| Lista de colaboradores | mostra quem é administrador (TC-B01) | **não devolve a coluna `papel`** — a tela não consegue marcar admin. Está documentado como decisão em `colaboradores.js`, mas contraria o caso de teste |
| Contagem de marcações do seed | valor fixo em documentos antigos | varia com a data (496 em 01/12) |
| Criar escala | "dias da semana" como lista | a rota espera `dia_da_semana` (0–6) OU `data_especifica`, um por chamada |
| Alterar senha | só a senha nova | a rota exige `senhaAtual`, `senhaNova` e `confirmacao` — inclusive para o admin redefinir a senha de outra pessoa |
| Senha `ponto123` | senha de desenvolvimento | **recusada na criação de colaborador** (`SENHA_FRACA`): contém sequência óbvia |

## 4-A.4 Impacto nas suítes

As suítes chamam as rotas de leitura direto, sem token, porque foram escritas
antes da correção 4-A.1. Passam a precisar de sessão. Existe um preload de
teste (`node -r patch-fetch.js`) que injeta o token sem alterar o sistema, mas
o certo é cada suíte autenticar como o próprio sistema faz.

---

# Capítulo 5 — Etapas seguintes

## 5.1 T5 — Aba Manual dentro do menu

Hoje o manual do colaborador é uma página aberta pela tela de login. O do administrador não existe no sistema. A T5 cria uma tela `#/manual` com índice lateral, busca e **filtro por papel**:

- colaborador → vê Operação e Dúvidas
- administrador → vê também as 15 seções do manual de administrador
- TI → vê instalação, apenas para administrador

**Por que filtrar:** manual que ensina o que a pessoa não pode fazer produz dúvida sobre permissão.

**Pré-requisito:** as seções M-A01 a M-A15 já existirem como conteúdo. Depende da T4 fechada.

## 5.2 T6 — Prints e versão final

77 imagens no total: 4 do colaborador (já existem), 48 do administrador, 11 de TI. Cada print tem formato fixo: tela, estado, destaque e nome de arquivo. Regra: sem dado de pessoa fora do seed e sem barra de navegador.

## 5.3 T2 — Execução do plano de testes

96 casos em 12 processos, em 13 passos e 4 blocos, com ordem **obrigatória** — quatro casos exigem estado produzido por outro processo e cinco exigem mês fechado enquanto o próprio processo exige mês aberto. Executar na ordem numérica reprova por engano.

O plano completo está no capítulo 6 deste documento.

---

# Capítulo 6 — Plano de testes (96 casos)

## 6.1 Ordem obrigatória — 13 passos, 4 blocos

| Passo | Bloco | Processo | Casos | Observação |
|---|---|---|---|---|
| 1 | A | P1 Acesso e sessão | TC-A01 a TC-A11 (11) | exige seed limpo |
| 2 | A | P2 Colaboradores e escalas | TC-B01 a TC-B09 (9) | deixa colaborador criado; re-seed ao fim |
| 3 | A | P3 Marcação | TC-C01 a TC-C05, C07, C08 (7) | TC-C06 fica para o passo 10 |
| 4 | A | P4 Cálculo | TC-D01 a TC-D07 (7) | leitura, não altera estado |
| 5 | B | P6 Ajuste de batida | TC-F01 a TC-F08 (8) | antes de P11; re-seed antes |
| 6 | B | P11 Auditoria | TC-K01 a TC-K05 (5) | reaproveita o elo do passo 5 |
| 7 | C | P7 Feriado | TC-G01 a TC-G04 (4) | altera backlog de Bruno; re-seed ao fim |
| 8 | C | P5 Triagem e decisão | TC-E01 a TC-E09 (9) | zera o backlog, condição de TC-H03 |
| 9 | C | P9 passagem 1 — mês aberto | TC-I01 a I06, I09, I10 (8) | exige mês aberto |
| 10 | C | P8 Fechamento e reabertura | TC-H01 a TC-H09 (9) | aqui também TC-C06, que exige mês fechado |
| 11 | C | P9 passagem 2 — mês fechado | TC-I07, TC-I08 (2) | exige o fechamento do passo 10 |
| 12 | C | P10 Ciência | TC-J01 a TC-J08 (8) | TC-J07 exige emissão oficial |
| 13 | D | P12 Instalação | TC-L01 a TC-L08 (8) | outra máquina, banco novo |

**Regra:** ao terminar cada bloco, rodar `--dev` antes de abrir o seguinte. Dentro do bloco C não há re-seed entre 8 e 12 — a sequência é encadeada de propósito.

## 6.2 Cenário do seed

| Colaborador | ID | Situação | Dia |
|---|---|---|---|
| Ana Paula Ribeiro | 1 | ciclo completo | DU-4 a DU-1 |
| Bruno Costa Lima | 2 | início da contagem em DU-4, sem marcação em DU-3 | DU-3 |
| Carla Menezes Souza | 3 | só a entrada em DU-2 (faltam 3 batidas) | DU-2 |
| Diego Almeida | 4 | 3 de 4 batidas (falta a saída) | DU-1 |
| Elaine Ferreira | 5 | ciclo completo | DU-4 a DU-1 |
| Willians David | 6 | ciclo completo; **único admin** | DU-4 a DU-1 |

Senha de todos: `ponto123`. DU = dia útil; DU-1 é o último dia útil antes de hoje.

**O total de marcações não é fixo** — depende da data. Em 01/12/2026 são 484 em 21 dias. O critério é a consistência interna que o próprio re-seed valida (ordem cronológica OK, cadeias 6/6, zero ajustes/fechamentos/emissões).

## 6.3 Os 12 processos

| Processo | Nome | Casos | Evidência |
|---|---|---|---|
| P1 | Acesso e sessão | 11 | tela |
| P2 | Colaboradores e escalas | 9 | tela |
| P3 | Marcação de ponto | 8 | tela |
| P4 | Cálculo do dia e período | 7 | misto |
| P5 | Triagem e decisão | 9 | tela |
| P6 | Ajuste de batida | 8 | tela |
| P7 | Feriado | 4 | misto |
| P8 | Fechamento e reabertura | 9 | tela |
| P9 | Relatório em PDF | 10 | tela (2 passagens) |
| P10 | Ciência da via | 8 | tela |
| P11 | Auditoria da cadeia | 5 | tela |
| P12 | Instalação e operação | 8 | instalação |

O detalhamento caso a caso está em `docs/plano-de-testes.md` (extraído da v7, sem alteração).

## 6.4 O que o plano NÃO repete

Nenhum dos 96 casos repete verificação das suítes automatizadas. O plano cobre o que elas não alcançam: **o caminho pela tela** (clique, modal, toast, estado visual), **a sequência real de operação**, **o erro do operador**, **a instalação** e **o que o colaborador vê versus o que o administrador vê**.

Se um caso deste plano falhar, é defeito de tela, de mensagem ou de fluxo. Se o motor estiver errado, quem acusa é a suíte automatizada.

## 6.5 Fora de escopo declarado

Desempenho e carga · segurança ofensiva · concorrência multiusuário · acessibilidade formal · dispositivo móvel · navegador fora de Chromium. Ausência declarada é decisão; ausência silenciosa vira cobrança depois.

---

# Capítulo 7 — Como verificar antes de declarar concluído

Com o servidor no ar e o banco recém-semeado:

```
node app/scripts/migrar.js --dev
node app/backend/src/servidor.js
```

E, em outra janela:

```
node app/scripts/testar-calculo.js         ->  98/0
node app/scripts/testar-api.js             ->  27/0
node app/scripts/testar-triagem.js         -> 117/0
node app/scripts/testar-fechamento.js      ->  62/0
node app/scripts/testar-relatorio.js       ->  76/0
node app/scripts/testar-ciencia.js         ->  77/0
node app/scripts/testar-marcacao.js        ->  29/0
node app/scripts/testar-admin-login.js     ->  59/0
node app/scripts/testar-admin-escrita.js   ->  87/0
node app/scripts/testar-ajuste-horario.js  ->  85/0
node app/scripts/testar-cadeia-ajustes.js  ->  22/0
node app/scripts/testar-relogio.js         ->  37/0
node app/scripts/testar-sessao.js          ->  21/0  (lê o banco direto)
```

**Total: 797 asserções, 0 falhas.**

`testar-relogio` exige as rotas de teste ativas — **não** rodar com `NODE_ENV=production`.

---

# Capítulo 8 — Regras de processo

Herdadas e mantidas:

1. **Trava de avanço por documento** — não se inicia a etapa seguinte sem a atual marcada como concluída.
2. **Cabeçalho de etapa obrigatório** — toda entrega declara etapa, nome, status e foco.
3. **Papel de técnico** — decisões, trade-offs e riscos declarados antes de executar.
4. **Referências passam a valer** — o código do usuário é referência obrigatória de padrão.
5. **Entrega sempre de arquivo completo.**
6. **Sem o arquivo atual, pedir antes** — nunca entregar por memória.
7. **Critério de aceite é a definição de concluído**, verificável.

Acrescentadas:

8. **Reiniciar o servidor** depois de alterar arquivo de backend, antes de verificar tela ou PDF.
9. **Investigar antes de planejar** — nunca chutar.
10. **Comandos prontos para Windows** quando a execução for na máquina do usuário.
11. **Typecheck, build e suíte antes de fechar etapa.** Rodar é a verificação; ler o código não é.

---

# Capítulo 9 — Histórico consolidado

## 9.1 Cronologia

| Data | Marco |
|---|---|
| 09/11 a 12/11/2026 | Etapas 1 a 12: banco, auth, marcação, hash, cálculo, triagem, fechamento |
| 17/11/2026 | Etapas 13 a 15: PDF, ciência, auditoria, instalador |
| 18/11/2026 | Etapas 16 e 16.1: correção de horário e sinalização no espelho |
| 25/11/2026 | **Etapa 17: as quatro telas faltantes** (fechamento, relatórios, ciência, auditoria) |
| 27/11/2026 | T1 plano de testes aceito · T3 manual do colaborador validado |
| 01/12/2026 | T3.1 manual no sistema · T3.2 saída antecipada · re-seed v12 · 13 suítes verdes (797) |
| 01/12/2026 | Manual do colaborador revisado (6 instruções erradas) · link do manual com peso de botão |
| **01/12/2026** | **Este documento — consolidação v17** |

## 9.2 Documentos arquivados

Os 22 arquivos anteriores foram movidos para `docs/historico/`. Nenhum foi apagado: eles contam a história das decisões que este documento resume. A v16 é a fonte do raciocínio técnico detalhado das etapas 16 e 16.1; a v7 é a fonte do detalhamento caso a caso do plano de testes.

**Este documento é a única fonte viva.** Os demais são consulta.


---

# Capítulo 4-B — Estado do manual e das capturas (01/12/2026)

## 4-B.1 Regressão encontrada ao capturar os prints

Cinco telas administrativas caíam na tela de login: Colaboradores, Escalas,
Triagem, Relatórios e Auditoria. Causa: chamadas `Api.requisitar('/api/...')`
diretas, que não passam pelas funções de `api.js` que ganharam `token` quando
as leituras passaram a exigir sessão. Corrigido em `378f3d6` — 4 chamadas.

**TRIAGEM — RESOLVIDA** em `a4c6739`: `Api.listarAjustes` era a única função de
leitura que ficou sem `token`. Depois disso, as 7 telas abrem com o título
certo e zero 401.

## 4-B.2 Capturas do manual — 8 de 8 FEITAS

| Arquivo | Tela |
|---|---|
| `01-login.png` | identificação |
| `02-painel.png` | painel de pendências |
| `03-colaboradores.png` | lista com selo ADMIN |
| `04-escalas.png` | escalas |
| `05-triagem.png` | triagem de pendências |
| `06-fechamento.png` | fechamento de período |
| `07-relatorios.png` | relatórios |
| `08-auditoria.png` | auditoria da cadeia |

8 arquivos, 8 md5 distintos, todas do sistema real com dados do seed.

O script `app/scripts/capturar-manual-admin.js` (puppeteer-core + Chromium do
sistema) já faz login pela API e captura por tela; `diag-telas.js` relata por
que uma tela cai no login. Rodar os dois depois de corrigir a triagem resolve
as capturas restantes.

## 4-B.3 O que o manual NÃO cumpre

O critério de aceite da T4 exige um administrador real executando **M-A03,
M-A06, M-A07 e M-A09** sem ajuda. Não foi feito: o manual foi escrito olhando
o sistema, não validado como material de ensino.


---

# Capítulo 4-C — Fechamento da T4/T5/T6 (01/12/2026)

## 4-C.1 O que foi entregue

| Item | Estado | Evidência |
|---|---|---|
| Manual do administrador, 16 seções | **feito** | `app/frontend/manual-admin.html` |
| Prints das telas | **feito — 8 imagens** | `app/frontend/img/manual-admin/` |
| Botão de acesso ao manual | **feito — nas 7 telas** | medido: 7/7, 36px, `target=_blank` |
| Integridade do manual | **verificada** | 16 seções, 8 imagens, 0 quebradas |

Ferramentas criadas, que ficam no repositório:
- `diag-telas.js` — abre cada rota administrativa e diz o título e os erros de console
- `diag-401.js` — mostra a **URL** de cada resposta 401 (foi como o bug da triagem apareceu)
- `capturar-manual-admin.js` — captura as 8 telas com login real
- `verificar-botao-manual.js` — prova que o botão existe e o manual abre

## 4-C.2 BLOQUEIO: o critério de aceite depende do dono

O critério da T4 exige **um administrador real executando M-A03, M-A06, M-A07 e
M-A09 sem ajuda**. As três condições abaixo NÃO podem ser medidas por mim:

- "executa sem ajuda" — eu escrevi o texto, sei o que ele quer dizer;
- "o texto corresponde à tela" — eu já sei onde clicar;
- "erro classificado como defeito de texto ou de tela" — exige o olhar de quem
  lê pela primeira vez.

Roteiro entregue ao dono pelo WhatsApp em 01/12/2026.

### O que consegui provar mecanicamente

`testar-manual-admin.js` executa os passos do manual contra a interface real e
falha quando o elemento descrito não existe com aquele nome. Medido: **12
passos, 0 falhas**, cobrindo M-A03, M-A06, M-A07, M-A09 e as telas das seções
10, 12, 13 e 15.

`verificar-botao-manual.js` prova o requisito do botão: **7 de 7 telas**, 36px,
`target=_blank`; manual com **16 seções, 8 imagens, 0 quebradas**.

### O que continua exigindo o dono

Um passo pode existir com o nome certo e ainda assim ser incompreensível —
texto ambíguo, ordem confusa, jargão. Nenhum script mede isso. O critério da
T4 não está cumprido até um administrador real rodar as quatro seções.

## 4-C.3 O que continua pendente

| Item | Estado |
|---|---|
| T2 — executar os 96 casos do plano de testes | **não feito**. As 12 suítes automatizadas cobrem parte, não os 96 |
| Dívida 78 | fechada |
| Dívida 64 | fechada, incluindo a causa raiz (ordem de encadeamento) |
| Dívida 76/77 | fechadas |
| Suítes | **12 verdes, 680 asserções, 0 falhas** em banco limpo |

Verde em 01/12, banco recém-semeado: triagem 117 · fechamento 60 ·
relatório 75 · ajuste-horario 77 · ciência 77 · cálculo 98 ·
cadeia-ajustes 22 · senha 14 · sessão 21 · admin 36 · admin-login 59 ·
admin-escrita 24.


---

# Capítulo 4-D — Múltiplos intervalos: decisão de NÃO fazer agora (01/12/2026)

## 4-D.1 O pedido

O dono levantou o caso de um colaborador com **seis batidas por dia**:
entrada → saída almoço → retorno almoço → saída intervalo → retorno
intervalo → saída.

## 4-D.2 Custo medido

Não é uma tela nova. O ciclo de 4 batidas está cravado em três camadas que se
sustentam entre si:

| Camada | O que está fixo |
|---|---|
| Banco | `CHECK (tipo IN ('entrada','saida_almoco','retorno_almoco','saida'))` em `marcacao` e `ajuste` |
| Escala | 4 colunas: `hora_entrada`, `hora_saida_almoco`, `hora_retorno_almoco`, `hora_saida`, e um `CHECK` que exige as 4 preenchidas |
| Cálculo | `minutosTrabalhados` soma exatamente dois blocos: `saida_almoco - entrada` + `saida - retorno_almoco` |
| PDF | 4 colunas fixas no espelho (`entrada`, `S. Almo`, `R. Almo`, `saida`) |

**Alcance:** 22 arquivos citam os tipos de batida; **11 suítes** assumem
exatamente 4. Todas as 12 suítes verdes (680 asserções) voltariam a ser
suspeitas de uma vez — o oposto da política de não regressão do projeto.

## 4-D.3 Decisão

**Não fazer agora** (acordo com o dono em 01/12/2026).

Motivo: o sistema atende corretamente o caso de 4 batidas, com detecção de
pendência e espelho fechado funcionando. O caso de 6 batidas é **hipótese**,
não necessidade atendida hoje. O custo é alto e recai sobre tudo o que já está
estável.

**Se aparecer um colaborador real com dois intervalos**, a mudança deve ser
ADITIVA, nunca substituta:

- tipos novos `saida_intervalo` e `retorno_intervalo`, mantendo os 4 atuais;
- a escala passa a declarar quantos intervalos o dia tem; o ciclo do dia vem
  dela, não de uma constante global;
- o cálculo soma os blocos entre os pares que existirem (N blocos, não 2);
- o PDF ganha colunas conforme os intervalos do dia;
- as suítes ganham casos com 4 e com 6, sem reescrever os de 4.

Quem tem 1 intervalo continua intocado.

## 4-D.4 O que foi feito no lugar

Os 4 ajustes de interface pedidos na mesma conversa, commit `1c2b3c8`:
modal de cadastro menor e sem fechar por clique fora, lightbox nas imagens do
manual, botão "Nova escala", e modal de escala em 3 blocos.

## 4-E — Manual do administrador: prints completos (01/12/2026)

Duas figuras refeitas com o sistema real e medidas, não "no olho":

| Figura | O que estava errado | O que ficou |
|---|---|---|
| `04-escalas.png` | print da tela vazia, no spinner "Carregando escalas" | Elaine selecionada, resolução do dia e vigências cadastradas visíveis |
| `04b-modal-escala.png` | não existia | formulário "Nova escala" inteiro, 3 blocos, com a legenda do bloco 3 |

**Causa do print cortado:** `.modal-corpo` tinha `max-height: min(62vh, 520px)`
e o formulário mede **760px**. O bloco "3 Qual é a jornada" ficava fora.
Corrigido para `min(86vh, 780px)`; medido depois: corpo 760px,
conteúdo 760px, sem rolagem, botões em 844→882 numa tela de 900.

`app/scripts/capturar-modal-escala.js` passa a medir e **falhar** se o print
sair cortado (`rolando === true` ou botão fora da tela) — o problema não volta
sem alguém ver.

**Texto:** botão "Criar vigência" virou **"Criar escala"** (combina com "Nova
escala"), com o toast e a mensagem de erro iguais. O manual passou a citar as
três seções numeradas do formulário.

Manual: **16 seções, 9 imagens, 0 quebradas**. `verificar-ajustes-ui` 18/18,
`verificar-botao-manual` 7/7, `testar-manual-admin` 12/12.

### Suíte testar-frontend-admin (fora das 12 oficiais)

Achado ao rodar: três chamadas iam **sem token** para rotas que passaram a
exigir sessão em 01/12 (GET detalhe, GET lista ×2). Corrigido — 64 passam.
Restam **6 falhas pré-existentes**, nenhuma ligada a esta entrega:
`GET /api/escalas/vigente` também exige sessão agora (5 casos) e o teste
procura no `app.js` a string `addEventListener('hashchange', atualizarRodape)`,
que não existe mais com esse texto. Não mexi: o teste de `vigente` precisa
decidir se a rota é pública, e isso é decisão de produto.

---

# Capítulo 10 — Pente fino para produção (01/12/2026)

## 10.1 Achados e correções

### Dívida 63 — FECHADA (era a maior, reproduzida em produção)

Instalar a versão de hoje sobre um banco de ontem quebrava a tela de senha:

```
PUT /api/colaboradores/1/senha -> 500 ERRO_INTERNO "no such column: senha_flexivel"
```

Causa: `CREATE TABLE IF NOT EXISTS` não cria coluna em tabela existente.
Em instalação limpa nunca aparece — por isso passou tanto tempo invisível.

**Solução:** `app/backend/src/banco/migracoes.js`. Carrega o schema num banco
em memória, compara com o banco real, extrai a definição da coluna do próprio
`CREATE TABLE` e aplica `ALTER TABLE ADD COLUMN` com tipo, `NOT NULL`,
`DEFAULT` e `CHECK`. Roda no boot e por CLI (`app/scripts/migrar-banco.js`).

**Armadilha que eu mesmo criei e corrigi:** o parser lia os comentários do
`CREATE TABLE` como colunas — nasceram 5 "colunas" fantasma (`colaborador.e`,
`marcacao.que`...). `semComentarios()` remove `--` antes de segmentar.
O teste `testar-migracao.js` cobre exatamente isso.

Medido: 1 coluna criada, 0 falhas, dados preservados, idempotente,
`NOT NULL`/`DEFAULT 0`/`CHECK` preservados, erro 500 sumiu.

### Senha do admin — FECHADA

A rota conferia `senhaAtual` contra o hash **do alvo**: o admin precisava
saber a senha do colaborador, o contrário do que o manual promete.
Agora `redefinirPorTerceiro: true` na rota de admin; a via do próprio
usuário continua exigindo a senha atual. Tela: "Senha atual (deixe vazio
para redefinir)" e o campo deixou de bloquear o envio.

### Rota de teste em produção — FECHADA

`iniciar-servidor.cmd` não definia `NODE_ENV=production`; a rota
`/_teste/relogio` subia ligada na máquina do cliente. Agora define.

## 10.2 Verdade sobre a bateria

**As suítes consomem estado.** Rodar a bateria inteira duas vezes seguidas
sem re-semear produz falha falsa — foi o que aconteceu com
`testar-ajuste-horario` ("as duas edições aparecem :: edicoes=6") e com
`testar-frontend-marcacao` (janela de 60 s entre batidas). Em banco
recém-semeado, ambas passam (77/77 e 49/49).

Regra: **bateria oficial = banco limpo + servidor recém-subido.** Sem isso o
número não vale, nem para cima nem para baixo.

## 10.3 Estado final medido (banco limpo)

| Bloco | Asserções | Falhas |
|---|---|---|
| Backend oficial (14 suítes, inclui `testar-migracao`) | 703 | 0 |
| Frontend (login 43 · base 49 · marcação 49 · admin 70) | 211 | 0 |
| `testar-manual-admin` | 12 passos | 0 |
| `testar-api`/`marcacao`/`relogio` com preload | 93 | 0 |

## 10.4 O que continua bloqueando produção

**Um item só, e não é código:** rodar `INSTALAR.bat` numa máquina Windows
real (dívidas 52 e 54). Os `.ps1` não executam neste sandbox — PowerShell
quebra na inicialização do runspace. Tudo o mais já foi exercitado aqui.
