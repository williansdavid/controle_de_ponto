# Varredura completa — sistema de ponto (01/12/2026)

Objetivo: varrer admin e colaborador, cruzar com o manual, corrigir, deixar pronto.

## Resultado final

| Frente | Resultado |
|---|---|
| Suítes backend (12) | **685 asserções, 0 falhas** |
| Suítes frontend (4) | **211 asserções, 0 falhas** (43+49+49+70) |
| Manual de admin | 16 → **19 seções** |
| Teste do manual na UI real | **12 passos, 0 falhas** |
| Pacote de instalação | **2,8 MB, 158 arquivos**, sem banco e sem suítes |

## Achados e correções

### 1. `testar-admin.js` protegia o defeito (38 asserções)

Chamava `/api/colaboradores` e `/api/escalas` **sem token** e exigia status 200.
Escrita quando as rotas eram abertas, ela passou a exigir o comportamento
inseguro: um teste verde significava "as rotas continuam abertas".

**Corrigido:** faz login, usa token, e verifica o contrário — 401 sem token.
Resultado: 38 → **41 asserções**, incluindo 4 de guarda de sessão.

### 2. `patch-fetch.js` nunca foi commitado

O preload que injeta token nas suítes de domínio existia só na máquina e se
perdeu. Sem ele, 7 suítes tomavam 401 e pareciam quebradas.

**Corrigido:** recriado em `app/scripts/patch-fetch.js`, com:
- login automático;
- escape `X-Sem-Token` para suítes que precisam provar ausência de sessão
  (sem isso o preload injetava token até no teste de guarda e dava falso 200);
- lista explícita de quais suítes NÃO devem usar o preload (as de segurança).

### 3. `testar-frontend-base.js` — 21 falhas, duas causas

- 19 chamadas sem token → 401 (mesma raiz do item 1);
- cobrava a variável CSS `--verde`, renomeada para `--verde-700`/`--verde-50`
  na migração para o design v2. O CSS estava correto; o teste não.

**Corrigido:** login + critério novo (a escala de verde existe).
Resultado: 21 falhas → **49 asserções, 0 falhas**.

### 4. `testar-frontend-marcacao.js` e `testar-frontend-admin.js`

- marcação: `/api/colaboradores` sem token;
- frontend-admin: 3 chamadas de resolução de escala sem token, e uma asserção
  que procurava `addEventListener('hashchange', atualizarRodape)` em uma linha
  — o handler passou a fazer duas coisas em três linhas. Critério trocado para
  "existe listener de hashchange que chama atualizarRodape".

Resultado: marcação **49/0**, frontend-admin **70/0**.

### 5. Manual sem o que um admin precisa (3 lacunas reais)

Comparando as ações que existem na UI com o que o manual documenta:

| Ação na tela | Estava no manual? |
|---|---|
| Buscar por nome/usuário/matrícula (atalho `/`) | não |
| Filtrar por situação (Todos / Somente ativos) | não |
| **Exportar CSV** | não |
| **Editar colaborador** | não |
| **Desativar colaborador** | não |
| **Trocar a própria senha de admin** | não |

As três últimas são operações de risco: desativar sem saber que o histórico
permanece, ou perder a senha do único admin sem saber que não há recuperação
por e-mail.

**Corrigido:** seções **17** (buscar/filtrar/exportar), **18**
(editar/desativar) e **19** (senha do próprio admin). Manual: 16 → 19 seções.

### 6. Build do pacote copiava a si mesmo

A 1ª execução produziu **384 MB / 8653 arquivos** em vez de 6 MB / 129: o
script copiava `instalador/`, que continha o `dist/` de uma execução anterior
— cada build engordava o próximo.

**Corrigido:** `instalador/pacote` e `instalador/dist` na lista de exclusão, e
corte de `.zip` acima de 2 MB. Resultado: **2,8 MB, 158 arquivos**.
Também migrado o palco para `/tmp` (disco local): a 1ª tentativa estourou 6
minutos escrevendo 24 MB de arquivos pequenos no storage de rede.

## O que o pacote NÃO leva (e por quê)

- `dados/` — banco de desenvolvimento com 6 fictícios e 484 marcações
- `*.db`, `*.db-wal`, `*.db-shm` — estado do SQLite
- `app/scripts/testar-*`, `diag-*`, `medir-*`, `verificar-*` — suítes
- `docs/historico/` — 22 .docx de roadmaps antigos
- `node_modules/`, `.git/`, `work/`, `tmp/`

## Pendências conhecidas

- **Instalador `.exe`**: o `.iss` do Inno Setup está pronto, mas o compilador
  (`ISCC.exe`) só roda em Windows. Na máquina do dono: 1 comando gera o `.exe`.
  O `.zip` instala sozinho, sem Inno.
- **8 casos P12 HUMANO**: instalação, `STATUS.bat` e desinstalação exigem
  máquina Windows real.
- **T2 do roadmap**: os 96 casos do plano de testes seguem sem execução manual
  completa (as 16 suítes automatizadas cobrem parte).
