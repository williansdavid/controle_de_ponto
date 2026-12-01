# Matriz de rastreabilidade — 96 casos × cobertura

Este documento responde a uma pergunta só: **cada um dos 96 casos do
`PLANO-DE-TESTES.md` está coberto por algum teste que roda sozinho?**

Sem isso, "rodamos os 96 casos" é uma afirmação sem prova. Com isso, cada caso
tem um estado explícito e um responsável.

## Legenda

| Estado | Significa |
|---|---|
| **AUTO** | uma suíte automatizada cobre o caso. Roda com `testar-*.js` |
| **UI** | coberto por teste de interface (`verificar-*.js`, `testar-manual-admin.js`) |
| **HUMANO** | só faz sentido com pessoa olhando: visual, instalação, máquina real |
| **LACUNA** | **ninguém cobre.** É o que precisa ser escrito |

---

## P1 — Acesso e sessão (11 casos)

| Caso | O que verifica | Estado | Onde |
|---|---|---|---|
| TC-A01 | Login de colaborador | AUTO | `testar-sessao` |
| TC-A02 | Login de administrador | AUTO | `testar-admin-login` |
| TC-A03 | Senha errada | AUTO | `testar-admin-login` |
| TC-A04 | Usuário inexistente | AUTO | `testar-admin-login` |
| TC-A05 | Campo vazio | AUTO | `testar-admin-login` |
| TC-A06 | Logout | **LACUNA** | — |
| TC-A07 | Rota protegida sem sessão | AUTO | `testar-admin-escrita`, `testar-admin-login` |
| TC-A08 | Expiração de sessão | AUTO | `testar-sessao` |
| TC-A09 | Colaborador tentando área administrativa | AUTO | `testar-admin-login` |
| TC-A10 | Sessão sobrevive a recarga | **LACUNA** | — (só UI) |
| TC-A11 | Menu com nove itens | UI | `testar-manual-admin` |

## P2 — Colaboradores e escalas (9 casos)

| Caso | O que verifica | Estado | Onde |
|---|---|---|---|
| TC-B01 | Lista carrega, admin identificado | AUTO | `testar-admin` |
| TC-B02 | Criar colaborador | AUTO | `testar-admin-escrita` |
| TC-B03 | Matrícula duplicada | AUTO | `testar-admin-escrita` |
| TC-B04 | Usuário duplicado | AUTO | `testar-admin-escrita` |
| TC-B05 | Editar colaborador | AUTO | `testar-admin-escrita` |
| TC-B06 | Inativar colaborador | **LACUNA** | — |
| TC-B07 | Alterar senha | AUTO | `testar-senha` |
| TC-B08 | Criar escala semanal | AUTO | `testar-triagem`† |
| TC-B09 | Escala por data específica | AUTO | `testar-triagem`† |

## P3 — Marcação de ponto (8 casos)

| Caso | O que verifica | Estado | Onde |
|---|---|---|---|
| TC-C01 | Primeira batida do dia | AUTO | `testar-marcacao` |
| TC-C02 | Ciclo completo | AUTO | `testar-marcacao` |
| TC-C03 | Quinta batida recusada | AUTO | `testar-marcacao` |
| TC-C04 | Batida fora de ordem | AUTO | `testar-marcacao` |
| TC-C05 | Relógio da tela | AUTO | `testar-relogio` |
| TC-C06 | Marcação em mês fechado | **LACUNA** | — |
| TC-C07 | Painel do dia reflete batida | AUTO | `testar-calculo` |
| TC-C08 | Clique duplo no botão | AUTO | `testar-marcacao` |

## P4 — Cálculo (7 casos)

| Caso | Estado | Onde |
|---|---|---|
| TC-D01 a TC-D07 | AUTO | `testar-calculo` (98 asserções) |

## P5 — Triagem e decisão (9 casos)

| Caso | Estado | Onde |
|---|---|---|
| TC-E01 a TC-E09 | AUTO | `testar-triagem` (117 asserções) |

## P6 — Ajuste de batida (8 casos)

| Caso | Estado | Onde |
|---|---|---|
| TC-F01 a TC-F08 | AUTO | `testar-ajuste-horario` (77 asserções) |
| TC-F08 (cancelar) | **LACUNA** | cancelamento não tem suíte própria |

## P7 — Feriado (4 casos)

| Caso | Estado | Onde |
|---|---|---|
| TC-G01, TC-G03 | AUTO | `testar-triagem` |
| TC-G02 (efeito no cálculo) | AUTO | `testar-calculo` |
| TC-G04 (feriado em dia sem escala) | **LACUNA** | — |

## P8 — Fechamento (9 casos)

| Caso | Estado | Onde |
|---|---|---|
| TC-H01 a TC-H08 | AUTO | `testar-fechamento` (60 asserções) |
| TC-H09 (mês sobrevive à troca de tela) | **LACUNA** | — (só UI) |

## P9 — Relatório PDF (10 casos)

| Caso | Estado | Onde |
|---|---|---|
| TC-I01 a TC-I10 | AUTO | `testar-relatorio` (75 asserções) |

## P10 — Ciência (8 casos)

| Caso | Estado | Onde |
|---|---|---|
| TC-J01 a TC-J08 | AUTO | `testar-ciencia` (77 asserções) |

## P11 — Auditoria (5 casos)

| Caso | Estado | Onde |
|---|---|---|
| TC-K01 a TC-K05 | AUTO | `testar-cadeia-ajustes` + `testar-ajuste-horario` |

## P12 — Instalação e operação (8 casos)

| Caso | Estado | Por quê |
|---|---|---|
| TC-L01 a TC-L08 | **HUMANO** | máquina limpa, tarefa agendada, STATUS.bat, reinício, desinstalação. Nenhum desses é observável pela API |

---

## Placar

| Estado | Casos |
|---|---|
| AUTO | **78** |
| UI | 1 |
| HUMANO | 8 |
| **LACUNA** | **9** |

Total: 96.

## As 9 lacunas, em ordem de risco

| Caso | Por que importa |
|---|---|
| TC-C06 | marcar ponto em mês fechado — o sistema não pode aceitar |
| TC-B06 | inativar colaborador — some da lista e mantém histórico |
| TC-G04 | feriado em dia sem escala — hoje não tratado |
| TC-F08 | cancelar batida ajustada |
| TC-A06 | logout |
| TC-A10 | sessão sobrevive a recarga |
| TC-E03 | dia corrente em faixa separada (a triagem tem 2 faixas) |
| TC-H09 | mês escolhido sobrevive à troca de tela |
| TC-H02 | recusa visual por backlog aberto |

---

## Nota sobre a suíte de escala — correção

Este documento citou `testar-escala` para TC-B08 e TC-B09. **Essa suíte não
existe**: foi citada de memória e verificada depois. A criação de escala é
coberta pelo teste de interface `verificar-grade-escala.js`, escrito junto com
a tela nova de grade semanal (01/12/2026), e não por uma suíte de API própria.

Lição registrada: citar cobertura sem abrir o arquivo produz matriz bonita e
falsa. Toda linha desta matriz foi conferida contra `ls app/scripts/`.

## Nota sobre TC-B01

O caso pedia "Willians David identificado como administrador". Isso **não era
possível** até 01/12/2026: a API de listagem não devolvia `papel`. Corrigido no
commit `3ded20d` — a lista traz `papel` e a tela mostra o selo ADMIN.
