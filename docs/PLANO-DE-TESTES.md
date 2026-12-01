# Plano de Testes — 96 casos

Extraído de `Roadmap-Testes-e-Manual-v7.docx` sem alteração de conteúdo.
Acompanha o `ROADMAP-v17.md`, que define a ordem de execução e as regras.

> **Ordem obrigatória:** ver capítulo 6 do roadmap v17. Executar na ordem numérica reprova por engano.

---

## P1 — Acesso e sessão

**11 casos · bloco A**

### TC-A01 — Login de colaborador válido

**Pré-condição:** seed limpo

**Passos:**

1. Abrir http://127.0.0.1:3000
2. Informar usuário ana.paula e senha ponto123
3. Confirmar

**Esperado:** Entra na tela de marcação; nome do colaborador aparece no topo; nenhum item administrativo no menu

### TC-A02 — Login de administrador válido

**Pré-condição:** seed limpo

**Passos:**

1. Abrir a tela de login
2. Informar willians.david e senha ponto123

**Esperado:** Entra na tela de painel; menu administrativo visível

### TC-A03 — Senha errada

**Pré-condição:** seed limpo

**Passos:**

1. Informar usuário válido e senha “errada”
2. Confirmar

**Esperado:** Permanece no login; mensagem de credencial inválida; nenhuma sessão criada

### TC-A04 — Usuário inexistente

**Pré-condição:** seed limpo

**Passos:**

1. 1. Informar usuário “naoexiste” e qualquer senha

**Esperado:** Mensagem igual ou equivalente à de TC-A03, sem revelar que o usuário não existe

### TC-A05 — Campo vazio

**Pré-condição:** seed limpo

**Passos:**

1. Deixar usuário ou senha em branco
2. Confirmar

**Esperado:** Validação impede o envio; mensagem de campo obrigatório; nenhuma requisição de login disparada

### TC-A06 — Logout

**Pré-condição:** sessão de colaborador aberta

**Passos:**

1. Acionar sair
2. Tentar voltar pela seta do navegador

**Esperado:** Volta ao login; tela protegida não reabre; nova ação exige login

### TC-A07 — Rota protegida sem sessão

**Pré-condição:** sem sessão

**Passos:**

1. 1. Acessar diretamente a rota da tela de triagem pela barra de endereço

**Esperado:** Redireciona para o login; nenhum dado de triagem é exibido

### TC-A08 — Expiração de sessão

**Pré-condição:** sessão aberta

**Passos:**

1. Aguardar 30 minutos sem interagir
2. Executar qualquer ação

**Esperado:** A ação pede login novamente; nenhuma escrita é aceita com a sessão vencida

### TC-A09 — Colaborador tentando área administrativa

**Pré-condição:** sessão de colaborador aberta

**Passos:**

1. Acessar diretamente a rota da tela de administração
2. Se abrir, tentar uma ação de escrita

**Esperado:** Bloqueado: ou a rota não abre, ou a ação retorna erro de permissão. Anotar qual dos dois

### TC-A10 — Sessão sobrevive a recarga

**Pré-condição:** sessão aberta

**Passos:**

1. 1. Pressionar F5 na tela de marcação

**Esperado:** Continua autenticado, na mesma tela, sem novo login

### TC-A11 — Menu administrativo com nove itens

**Pré-condição:** sessão de admin, janela em 1280px de largura

**Passos:**

1. Abrir #/admin
2. Observar a barra de navegação
3. Rolar a barra até o fim, se houver rolagem

**Esperado:** os nove itens aparecem na ordem Início, Painel, Triagem, Colaboradores, Escalas, Fechamento, Relatórios, Ciência, Auditoria; nenhum rótulo quebrado em duas linhas; o último item, Auditoria, é alcançável por clique; o rodapé direito exibe o rótulo da tela atual

## P2 — Colaboradores e escalas

**9 casos · bloco A**

### TC-B01 — Lista de colaboradores carrega

**Pré-condição:** seed limpo, sessão de admin

**Passos:**

1. 1. Abrir a tela de colaboradores

**Esperado:** Seis linhas com nome, matrícula, cargo e situação ativo; Willians David identificado como administrador

### TC-B02 — Criar colaborador

**Pré-condição:** seed limpo

**Passos:**

1. Abrir o formulário
2. Preencher nome, matrícula 007, usuário teste.sete, cargo Auxiliar, senha ponto123
3. Salvar

**Esperado:** Colaborador aparece na lista; consegue fazer login

### TC-B03 — Matrícula duplicada

**Pré-condição:** TC-B02 executado

**Passos:**

1. 1. Criar novo colaborador com matrícula 007

**Esperado:** Erro claro de matrícula já existente; nenhum registro criado

### TC-B04 — Usuário duplicado

**Pré-condição:** TC-B02 executado

**Passos:**

1. 1. Criar novo colaborador com usuário teste.sete

**Esperado:** Erro claro de usuário já existente; nenhum registro criado

### TC-B05 — Editar colaborador

**Pré-condição:** TC-B02 executado

**Passos:**

1. Alterar o cargo do colaborador criado para Assistente
2. Salvar

**Esperado:** Lista reflete o novo cargo

### TC-B06 — Inativar colaborador

**Pré-condição:** TC-B02 executado

**Passos:**

1. Inativar o colaborador criado
2. Tentar login com ele
3. Abrir a triagem

**Esperado:** Login recusado; colaborador não gera pendência na triagem

### TC-B07 — Alterar senha

**Pré-condição:** seed limpo

**Passos:**

1. Alterar a senha de Bruno Costa Lima para nova123
2. Sair
3. Entrar com nova123
4. Sair e tentar entrar com ponto123

**Esperado:** Login com nova123 funciona; login com ponto123 falha

### TC-B08 — Criar escala semanal

**Pré-condição:** seed limpo

**Passos:**

1. Abrir a tela de escala
2. Criar escala seg a sex, 08:00 às 12:00 e 13:00 às 17:00, para um colaborador sem escala

**Esperado:** Escala gravada; aparece com os cinco dias e a carga de 480 minutos

### TC-B09 — Escala por data específica

**Pré-condição:** TC-B08 executado

**Passos:**

1. 1. Criar escala só para uma data, com jornada diferente, no mesmo colaborador

**Esperado:** A escala da data específica prevalece sobre a semanal naquele dia

## P3 — Marcação de ponto

**8 casos · bloco A**

### TC-C01 — Primeira batida do dia

**Pré-condição:** seed limpo, dia útil, sessão de Elaine

**Passos:**

1. Abrir a tela de marcação
2. Acionar o botão de bater ponto

**Esperado:** Batida registrada como entrada; horário exibido; mensagem de confirmação; o dia passa a mostrar a próxima batida esperada

### TC-C02 — Ciclo completo em sequência

**Pré-condição:** TC-C01 executado

**Passos:**

1. 1. Bater ponto mais três vezes, na ordem entrada, saída almoço, retorno almoço, saída

**Esperado:** Cada batida registra o tipo correto; ao fim do ciclo o dia aparece como completo

### TC-C03 — Quinta batida no dia

**Pré-condição:** TC-C02 executado

**Passos:**

1. 1. Tentar bater ponto uma quinta vez

**Esperado:** Recusado com mensagem de ciclo já completo; nenhuma batida criada

### TC-C04 — Batida fora de ordem

**Pré-condição:** seed limpo, sessão de Elaine

**Passos:**

1. Registrar entrada
2. Tentar registrar saída final sem passar pelo almoço, se a tela permitir escolher o tipo

**Esperado:** Recusado com mensagem de sequência inválida

### TC-C05 — Relógio da tela

**Pré-condição:** seed limpo

**Passos:**

1. 1. Observar o relógio exibido e comparar com a hora do sistema operacional

**Esperado:** Diferença de no máximo poucos segundos; o horário exibido é o do servidor, não o do computador do usuário

### TC-C06 — Marcação em mês fechado

**Pré-condição:** mês fechado previamente

**Passos:**

1. 1. Tentar bater ponto

**Esperado:** Recusado com mensagem de período fechado; nenhuma batida criada; a mensagem orienta procurar o administrador

### TC-C07 — Painel do dia reflete a batida

**Pré-condição:** TC-C01 executado

**Passos:**

1. 1. Abrir o painel do dia

**Esperado:** O dia mostra a entrada registrada e a situação correspondente

### TC-C08 — Clique duplo no botão

**Pré-condição:** seed limpo

**Passos:**

1. 1. Acionar o botão de bater ponto duas vezes em sequência rápida

**Esperado:** Apenas uma batida é criada; a segunda tentativa é recusada ou ignorada

## P4 — Cálculo do dia e do período

**7 casos · bloco A**

### TC-D01 — Painel carrega indicadores

**Pré-condição:** seed limpo, sessão de admin

**Passos:**

1. 1. Abrir o painel

**Esperado:** Indicadores do mês visíveis; nenhum valor em branco ou com “undefined”; previsto e realizado coerentes com o seed

### TC-D02 — Dia completo

**Pré-condição:** seed limpo

**Passos:**

1. 1. Abrir o cálculo do dia de Ana em DU-4

**Esperado:** Situação completa, saldo 00:00, previsto e realizado iguais

### TC-D03 — Dia com ciclo quebrado

**Pré-condição:** seed limpo

**Passos:**

1. 1. Abrir o cálculo do dia de Diego em DU-1

**Esperado:** Situação pendente; a tela lista o que falta, incluindo a saída

### TC-D04 — Dia sem marcação

**Pré-condição:** seed limpo

**Passos:**

1. 1. Abrir o cálculo do dia de Bruno em DU-3

**Esperado:** Situação pendente com motivo de ausência de marcação; nenhum saldo exibido

### TC-D05 — Tolerância de cinco minutos

**Pré-condição:** seed limpo

**Passos:**

1. Registrar ciclo completo com saída 5 minutos após o previsto
2. Conferir o cálculo do dia

**Esperado:** Saldo zero; o dia aparece como completo

### TC-D06 — Período por mês e por intervalo

**Pré-condição:** seed limpo

**Passos:**

1. Consultar o período do mês corrente
2. Consultar um intervalo de cinco dias pela rota de cálculo

**Esperado:** As duas consultas respondem; a do mês prevalece quando as duas são enviadas juntas

### TC-D07 — Data inválida

**Pré-condição:** seed limpo

**Passos:**

1. 1. Solicitar cálculo com data 2026-02-30

**Esperado:** Mensagem de erro clara na tela; nenhuma quebra de layout; nenhum valor solto

## P5 — Triagem e decisão

**9 casos · bloco C**

### TC-E01 — Triagem lista o backlog

**Pré-condição:** seed limpo, sessão de admin

**Passos:**

1. 1. Abrir a triagem do mês

**Esperado:** Três pendências: Bruno em DU-3, Carla em DU-2, Diego em DU-1

### TC-E02 — Detalhe da pendência

**Pré-condição:** TC-E01 executado

**Passos:**

1. 1. Observar cada linha da lista

**Esperado:** Cada linha mostra colaborador, data, tipo de pendência e o que está faltando; nenhuma linha com campo em branco

### TC-E03 — Dia corrente em faixa separada

**Pré-condição:** TC-E01 executado

**Passos:**

1. 1. Observar as faixas da tela

**Esperado:** O dia de hoje aparece separado do backlog, com aviso de que é informativo

### TC-E04 — Decidir falta justificada

**Pré-condição:** TC-E01 executado

**Passos:**

1. Escolher a pendência de Bruno
2. Decidir como falta justificada
3. Informar motivo “atestado médico”
4. Confirmar

**Esperado:** Decisão aceita; a pendência sai do backlog; mensagem de confirmação

### TC-E05 — Decidir sem motivo

**Pré-condição:** TC-E01 executado

**Passos:**

1. Escolher uma pendência
2. Selecionar falta justificada
3. Deixar o motivo vazio
4. Confirmar

**Esperado:** Bloqueado com mensagem de motivo obrigatório; nenhuma decisão gravada

### TC-E06 — Reverter decisão

**Pré-condição:** TC-E04 executado

**Passos:**

1. Abrir a lista de decididos
2. Reverter a decisão de Bruno

**Esperado:** A pendência volta ao backlog; o contador sobe; a decisão desaparece da lista de decididos

### TC-E07 — Lista de decididos

**Pré-condição:** TC-E04 executado

**Passos:**

1. 1. Abrir a lista de decididos do mês

**Esperado:** A decisão aparece com nome do colaborador, data, situação, motivo, autor e data da decisão

### TC-E08 — Contador acompanha

**Pré-condição:** TC-E01 executado

**Passos:**

1. Observar o contador
2. Decidir uma pendência
3. Observar de novo

**Esperado:** O contador cai exatamente uma unidade por decisão

### TC-E09 — Backlog zerado

**Pré-condição:** todas as três pendências decididas

**Passos:**

1. 1. Observar a faixa de estado

**Esperado:** A tela indica que está tudo certo; a lista de pendências fica vazia; nenhum erro

## P6 — Ajuste de batida

**8 casos · bloco B**

### TC-F01 — Modal de lançamento

**Pré-condição:** seed limpo, sessão de admin, pendência de Carla em DU-2

**Passos:**

1. 1. Acionar o botão de lançar batida na pendência de Carla

**Esperado:** Modal abre com o tipo da batida faltante pré-selecionado; colaborador e data preenchidos e não editáveis

### TC-F02 — Lançar batida faltante

**Pré-condição:** TC-F01 executado

**Passos:**

1. Lançar saída almoço às 11:00
2. Salvar

**Esperado:** Batida criada; a lista do que falta diminui de três para dois; mensagem de confirmação com o autor

### TC-F03 — Completar o ciclo

**Pré-condição:** TC-F02 executado

**Passos:**

1. Lançar retorno almoço às 11:30
2. Lançar saída às 14:00

**Esperado:** Ciclo completo; a pendência de Carla sai do backlog; o cálculo do dia passa a mostrar situação completa

### TC-F04 — Tipo já existente

**Pré-condição:** TC-F02 executado

**Passos:**

1. 1. Tentar lançar uma segunda saída almoço

**Esperado:** Recusado com mensagem de batida já existente, informando a existente; nenhuma batida criada

### TC-F05 — Dia já decidido

**Pré-condição:** pendência do Diego já decidida

**Passos:**

1. 1. Tentar lançar batida no dia decidido

**Esperado:** Recusado com mensagem de dia já decidido; nenhuma batida criada

### TC-F06 — Motivo vazio

**Pré-condição:** seed limpo

**Passos:**

1. Abrir o modal
2. Deixar o motivo em branco
3. Salvar

**Esperado:** Bloqueado com mensagem de motivo obrigatório

### TC-F07 — Data futura

**Pré-condição:** seed limpo

**Passos:**

1. 1. Tentar lançar batida com data de amanhã

**Esperado:** Recusado com mensagem de data futura; nenhuma batida criada

### TC-F08 — Cancelar batida ajustada

**Pré-condição:** TC-F02 executado

**Passos:**

1. Abrir o bloco de ajustes do período
2. Cancelar a batida lançada, com motivo

**Esperado:** Batida cancelada; a lista do que falta volta a crescer; o histórico mantém a batida cancelada com motivo e autor; a pendência de Carla reaparece

## P7 — Feriado

**4 casos · bloco C**

### TC-G01 — Criar feriado em dia útil

**Pré-condição:** seed limpo, sessão de admin

**Passos:**

1. 1. Cadastrar feriado em DU-3, o dia em que Bruno não tem marcação

**Esperado:** A pendência de Bruno desaparece do backlog; o dia passa a aparecer como feriado

### TC-G02 — Efeito no cálculo

**Pré-condição:** TC-G01 executado

**Passos:**

1. 1. Consultar o cálculo do dia de Bruno em DU-3

**Esperado:** Situação feriado; saldo zero; nenhum valor negativo

### TC-G03 — Remover feriado

**Pré-condição:** TC-G01 executado

**Passos:**

1. 1. Remover o feriado de DU-3

**Esperado:** A pendência de Bruno volta ao backlog

### TC-G04 — Feriado em dia sem escala

**Pré-condição:** seed limpo

**Passos:**

1. 1. Cadastrar feriado em um sábado do mês

**Esperado:** Nenhum erro; nenhuma pendência criada; nenhuma duplicidade de situação no mesmo dia

## P8 — Fechamento e reabertura

**9 casos · bloco C**

### TC-H01 — Estado em mês aberto

**Pré-condição:** seed limpo, sessão de admin

**Passos:**

1. Abrir #/fechamento
2. Observar os quatro cartões de resumo
3. Observar o bloco abaixo

**Esperado:** cartão Estado do período com "Periodo aberto"; cartão Pendências no backlog com 3; cartão Versão do fechamento com "—"; cartão Integridade do snapshot com "—"; bloco "Fechar <mês>" com aviso de 3 pendências em aberto; botão "Fechar período" desabilitado com a dica de zerar o backlog.

### TC-H02 — Recusa visual por backlog aberto

**Pré-condição:** TC-H01 executado

**Passos:**

1. Tentar clicar em "Fechar período"
2. Observar a mensagem
3. Clicar em "Decidir pendências"

**Esperado:** o botão não responde ao clique por estar desabilitado; a tela já explica que o mês não fecha com pendência sem decisão; o link navega para #/triagem.

### TC-H03 — Fechar com backlog zerado

**Pré-condição:** as três pendências decididas na triagem

**Passos:**

1. Voltar a #/fechamento
2. Observar o cartão de pendências
3. Clicar em "Fechar período"
4. Preencher observação opcional
5. Confirmar

**Esperado:** cartão de pendências em 0 com aviso "Backlog zerado"; modal abre com campo de observação e a dica de auditoria; ao confirmar, toast "Período fechado. O snapshot foi gravado."; a tela passa a exibir a versão 1 com a data do fechamento e a tabela do snapshot com seis linhas.

### TC-H04 — Snapshot confere

**Pré-condição:** TC-H03 executado

**Passos:**

1. Observar a tabela do snapshot
2. Comparar com o cálculo de período de dois colaboradores

**Esperado:** seis linhas com nome resolvido, previsto e trabalhado em HH:MM, saldo com sinal, e as colunas de dias; os números do snapshot batem com o cálculo do período; o hash do resumo aparece com 64 caracteres e o cartão de integridade diz "Íntegro".

### TC-H05 — Escrita bloqueada no mês fechado

**Pré-condição:** TC-H03 executado

**Passos:**

1. Abrir #/triagem apontando para o mês fechado
2. Tentar decidir uma pendência
3. Tentar lançar uma batida
4. Tentar cadastrar um feriado

**Esperado:** as três tentativas são recusadas com mensagem que nomeia o período fechado e orienta reabrir; nenhuma escrita é gravada; a tela não quebra.

### TC-H06 — Leitura livre no mês fechado

**Pré-condição:** TC-H03 executado

**Passos:**

1. Abrir #/dashboard no mês fechado
2. Abrir #/triagem no mês fechado
3. Abrir #/relatorios no mês fechado

**Esperado:** as três telas carregam normalmente e exibem dados; o bloqueio alcança escrita, não leitura.

### TC-H07 — Reabrir sem motivo

**Pré-condição:** TC-H03 executado

**Passos:**

1. Clicar em "Reabrir período"
2. Deixar o motivo vazio
3. Confirmar

**Esperado:** aviso "Motivo obrigatório" com a explicação de que o motivo fica na auditoria; o modal permanece aberto; o mês continua fechado; a versão exibida não muda.

### TC-H08 — Reabrir com motivo e fechar de novo

**Pré-condição:** TC-H07 executado

**Passos:**

1. Preencher o motivo
2. Confirmar
3. Observar o bloco de período aberto
4. Zerar o backlog se necessário
5. Fechar novamente

**Esperado:** toast "Período reaberto. A escrita voltou a funcionar."; o bloco de período aberto informa a versão reaberta, a data e o motivo, e antecipa que o próximo fechamento será a versão 2; o segundo fechamento grava a versão 2, nunca volta a 1.

### TC-H09 — Mês escolhido sobrevive à troca de tela

**Pré-condição:** TC-H03 executado, com o mês fechado

**Passos:**

1. Em #/fechamento, voltar uma vez no seletor de mês
2. Abrir #/relatorios
3. Abrir #/triagem
4. Voltar a #/fechamento

**Esperado:** as três telas abrem no mês escolhido, não no mês corrente; o rótulo do mês é o mesmo nas três; nenhuma tela recarrega sozinha para o mês de hoje

## P9 — Relatório em PDF

**10 casos · bloco C**

### TC-I01 — Faixa de período nunca fechado

**Pré-condição:** seed limpo, sessão de admin

**Passos:**

1. Abrir #/relatorios
2. Observar a faixa acima da lista

**Esperado:** faixa de alerta "Nenhum fechamento registrado · <mês>" explicando que a emissão sai como documento parcial e que o oficial exige fechamento; nenhum alerta de erro.

### TC-I02 — Gerar emissão consolidada

**Pré-condição:** TC-I01 executado

**Passos:**

1. Clicar em "Gerar relatório"
2. Manter o escopo consolidado
3. Confirmar

**Esperado:** modal com select de escopo, dica de escopo e aviso de que o documento sai parcial; ao confirmar, toast com versão, número de páginas e a palavra "parcial."; a lista passa a ter uma linha.

### TC-I03 — Linha da emissão

**Pré-condição:** TC-I02 executado

**Passos:**

1. 1. Observar as colunas da linha criada

**Esperado:** versão e identificador; escopo "Consolidado"; alvos "Todos os ativos"; selo "Parcial" em âmbar; contagem de pendências; data e hora da emissão com o autor; hash truncado com o hash completo no tooltip; dois botões de ação, "Ciência" e "Baixar".

### TC-I04 — Baixar o PDF

**Pré-condição:** TC-I02 executado

**Passos:**

1. Clicar em "Baixar"
2. Aguardar
3. Abrir o arquivo

**Esperado:** o botão exibe "Baixando…" durante a operação e volta ao normal; toast "Download iniciado."; o PDF abre com capa legível, uma página por colaborador e nenhuma página em branco.

### TC-I05 — Faixa de documento parcial e bloco de assinatura no PDF

**Pré-condição:** TC-I04 executado

**Passos:**

1. Percorrer todas as páginas
2. Observar o rodapé de cada página de colaborador

**Esperado:** faixa âmbar horizontal com o texto de documento parcial em todas as páginas; bloco de assinatura com declaração, linha de assinatura, linha de data, nome e matrícula ao fim de cada folha de colaborador.

### TC-I06 — Identificação rastreável na folha

**Pré-condição:** TC-I04 executado

**Passos:**

1. 1. Observar o cabeçalho de cada página de colaborador

**Esperado:** linha com número da emissão, escopo, versão do fechamento, hash truncado e data e hora; nenhuma folha sem essa linha, que é o que impede a troca de páginas.

### TC-I07 — Emissão oficial após fechamento

**Pré-condição:** mês fechado pela tela de fechamento, sem emissão oficial

**Passos:**

1. Voltar a #/relatorios
2. Observar a faixa
3. Gerar o relatório consolidado

**Esperado:** a faixa passa a "Período fechado · <mês>" com a versão congelada e o aviso de que a emissão sai oficial; a emissão criada tem selo "Oficial" em verde.

### TC-I08 — Recusa de segunda emissão oficial

**Pré-condição:** TC-I07 executado

**Passos:**

1. Tentar gerar o relatório consolidado de novo
2. Observar o modal

**Esperado:** aviso "Já existe emissão oficial deste escopo" explicando que é preciso reabrir o período para reemitir; o aviso traz a data da emissão existente e um botão para baixar aquela emissão; nenhum arquivo novo é criado.

### TC-I09 — Recusa por arquivo adulterado

**Pré-condição:** TC-I02 executado, com a emissão baixada

**Passos:**

1. Alterar um byte do PDF em dados\relatorios
2. Clicar em "Baixar" na linha dessa emissão
3. Restaurar o arquivo

**Esperado:** toast de erro dizendo que o arquivo em disco não corresponde ao hash registrado e que a emissão não foi baixada; o erro não é tratado como falha de rede; após restaurar o arquivo, o download volta a funcionar.

### TC-I10 — Escopos individual e múltiplo

**Pré-condição:** TC-I01 executado, mês aberto

**Passos:**

1. Gerar relatório com escopo Individual, escolhendo um colaborador
2. Abrir a lista e observar a coluna Alvos
3. Gerar com escopo Múltiplo, marcando dois colaboradores
4. Gerar com escopo Múltiplo incluindo um colaborador inativo

**Esperado:** a individual cria uma emissão com o nome do colaborador na coluna Alvos e o PDF traz uma única folha de colaborador; a múltipla cria uma emissão com a contagem de colaboradores na coluna Alvos; na quarta tentativa o colaborador inativo aparece desabilitado no formulário e, se forçado, o servidor recusa com mensagem clara; nenhum caso deixa o documento com escopo trocado

## P10 — Ciência da via assinada

**8 casos · bloco C**

### TC-J01 — Emissão cria as vias

**Pré-condição:** emissão consolidada gerada pela tela

**Passos:**

1. Na linha da emissão em #/relatorios, clicar em "Ciência"
2. Observar a tela

**Esperado:** abre #/ciencia?emissao=<id>; o subtítulo traz mês, escopo e versão da emissão; os quatro cartões mostram 6 vias, 0 recebidas, 6 pendentes e 0 dispensadas; a faixa informa 6 vias pendentes; a tabela lista os seis colaboradores.

### TC-J02 — Registro de uma via

**Pré-condição:** TC-J01 executado

**Passos:**

1. Clicar em "Registrar" na linha de um colaborador
2. Manter a situação "Recebida"
3. Escrever uma observação
4. Confirmar

**Esperado:** toast "Ciência registrada."; a linha passa a "Recebida" em verde, com data, hora, autor e a observação resumida; os cartões passam a 1 recebida e 5 pendentes; a faixa continua indicando ciência incompleta.

### TC-J03 — Registro repetido e alteração

**Pré-condição:** TC-J02 executado

**Passos:**

1. Clicar em "Alterar" na mesma via
2. Trocar para "Dispensada"
3. Confirmar

**Esperado:** toast informando a mudança de "Recebida" para "Dispensada"; a linha mostra "Dispensada" em cinza; os cartões refletem a troca; a data de registro original não é reescrita.

### TC-J04 — Recusa de voltar a pendente

**Pré-condição:** TC-J03 executado

**Passos:**

1. Abrir o modal de uma via já registrada
2. Observar as opções do campo de situação

**Esperado:** o campo oferece apenas "Recebida" e "Dispensada", com a dica de que não existe voltar a pendente porque o registro não é apagado; nenhuma situação "Pendente" é oferecida pela tela.

### TC-J05 — Lote sequencial

**Pré-condição:** emissão com vias pendentes

**Passos:**

1. Clicar em "Registrar N pendente(s)"
2. Ler a confirmação
3. Confirmar

**Esperado:** a confirmação avisa que as vias serão registradas uma por uma com o autor da sessão e que a operação não pode ser desfeita; ao confirmar, toast com a contagem de vias registradas; os cartões passam a 6 recebidas e 0 pendentes; a faixa vira "Ciência completa".

### TC-J06 — Filtro por situação

**Pré-condição:** TC-J05 executado

**Passos:**

1. Selecionar "Somente pendentes"
2. Selecionar "Somente recebidas"
3. Voltar a "Todas as situações"

**Esperado:** cada filtro restringe a tabela e, quando não há resultado, aparece o estado vazio orientando trocar o filtro; os cartões de resumo não são alterados pelo filtro.

### TC-J07 — Vínculo com o fechamento

**Pré-condição:** mês fechado e emissão oficial gerada

**Passos:**

1. Abrir a ciência da emissão oficial
2. Abrir a ciência de uma emissão anterior, feita com o mês aberto
3. Comparar as faixas

**Esperado:** na emissão oficial a faixa informa que a emissão é oficial e cita a versão do fechamento; na emissão anterior a faixa não traz essa informação porque não havia fechamento no momento da emissão.

### TC-J08 — Ciência aberta sem emissão selecionada

**Pré-condição:** sessão de admin

**Passos:**

1. Abrir #/ciencia sem parâmetro
2. Observar a tela
3. Clicar no botão de atalho

**Esperado:** o estado vazio explica que a ciência é registrada por emissão e orienta usar o botão "Ciência" na linha de uma emissão; o botão navega para #/relatorios; nenhum erro de console.

## P11 — Auditoria da cadeia

**5 casos · bloco B**

### TC-K01 — Panorama com trilha vazia

**Pré-condição:** seed limpo, sessão de admin

**Passos:**

1. Abrir #/auditoria
2. Observar a faixa e os cartões

**Esperado:** faixa neutra "Nenhum elo na trilha de ajuste" explicando que cadeia vazia é íntegra; os quatro cartões em 6 verificados, 6 íntegras, 0 quebradas e 0 elos; a tabela lista os seis colaboradores com selo "Íntegra" e o botão de elos desabilitado.

### TC-K02 — Panorama com elos

**Pré-condição:** ajuste ativo criado pela triagem em um colaborador

**Passos:**

1. Clicar em "Verificar novamente"
2. Observar a faixa e os cartões

**Esperado:** a faixa vira "cadeia íntegra" em verde e informa que o hash recalculado pelo domínio corresponde ao gravado; o cartão de elos passa a 1; o texto do cartão de verificação traz a data e a hora da verificação.

### TC-K03 — Expansão dos elos

**Pré-condição:** TC-K02 executado

**Passos:**

1. Clicar em "Ver elos" na linha do colaborador com ajuste
2. Observar a tabela expandida

**Esperado:** a linha expande dentro da própria tabela; a tabela de elos traz ordem, fato, marcação, de-para, autor, data de criação, hash anterior, hash atual e os selos de encadeamento e de elo íntegro; o primeiro elo tem hash anterior nulo com o tooltip indicando que é o primeiro da cadeia; o botão passa a "Ocultar elos".

### TC-K04 — Filtro por colaborador

**Pré-condição:** TC-K02 executado

**Passos:**

1. Selecionar um colaborador no filtro
2. Observar a nota do filtro e os cartões
3. Voltar a "Todos os colaboradores"

**Esperado:** a lista se restringe à cadeia escolhida; a nota informa que o resumo reflete só aquela cadeia; o resumo acompanha o recorte; ao voltar, o panorama completo retorna.

### TC-K05 — Colaborador sem elos

**Pré-condição:** seed limpo

**Passos:**

1. 1. Selecionar no filtro um colaborador que aparece com a marca de sem elos

**Esperado:** a tabela mostra a linha com 0 elos e o botão desabilitado com a dica de que a cadeia não tem elos; nenhuma requisição de elos é disparada; nenhum erro de console.

## P12 — Instalação e operação

**8 casos · bloco D**

### TC-L01 — Instalação em máquina limpa

**Pré-condição:** máquina sem C:\Controle_de_Ponto

**Passos:**

1. Copiar a pasta do projeto
2. Duplo clique em INSTALAR.bat
3. Aceitar o UAC

**Esperado:** Arquitetura nova; passo 3 informa instalação nova; passo 8 confere a ação da tarefa; passo 9 informa que o servidor respondeu

### TC-L02 — Banco de produção

**Pré-condição:** TC-L01 executado

**Passos:**

1. 1. Consultar a lista de colaboradores

**Esperado:** Exatamente um colaborador: o administrador. Nenhum nome fictício

### TC-L03 — Reinício da máquina

**Pré-condição:** TC-L01 executado

**Passos:**

1. Reiniciar o Windows
2. Abrir o navegador no endereço do sistema

**Esperado:** O sistema responde sem nenhuma ação manual; nenhum login de usuário do Windows é necessário

### TC-L04 — STATUS.bat

**Pré-condição:** TC-L01 executado

**Passos:**

1. 1. Duplo clique em STATUS.bat

**Esperado:** Tarefa existente e estado informado; porta respondendo; últimas linhas do log

### TC-L05 — Parar a tarefa

**Pré-condição:** TC-L01 executado

**Passos:**

1. Parar a tarefa agendada
2. Rodar STATUS.bat

**Esperado:** Porta sem resposta, com a mensagem de falha; o log mostra o encerramento

### TC-L06 — Atualização preserva dados

**Pré-condição:** TC-L01 executado, com um colaborador criado

**Passos:**

1. 1. Rodar INSTALAR.bat de novo

**Esperado:** O instalador informa atualização, preserva a pasta dados e não roda inicialização; o colaborador criado continua lá

### TC-L07 — Desinstalação com backup

**Pré-condição:** TC-L06 executado

**Passos:**

1. Duplo clique em DESINSTALAR.bat
2. Confirmar

**Esperado:** Tarefa removida; aplicação removida; pasta de dados movida para o backup com o nome informado

### TC-L08 — Instalação em outra pasta

**Pré-condição:** máquina limpa

**Passos:**

1. Editar a variável de destino no INSTALAR.bat
2. Executar

**Esperado:** Instala na pasta informada; a tarefa aponta para o caminho novo; o sistema responde
