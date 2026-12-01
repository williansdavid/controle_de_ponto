# Controle de Ponto

Sistema de registro de jornada (ponto eletrônico) com banco local SQLite.

Node puro: **sem dependência externa**, sem Express, sem build no frontend.

---

## Requisitos

- Node.js **22 ou superior** (`node:sqlite` é nativo a partir do 22)
- Nada mais. Não há `npm install`.

Verifique com:

```
node -v
```

---

## Subir em 2 comandos

Na raiz do projeto:

```
node app/scripts/migrar.js --dev
node app/backend/src/servidor.js
```

Abra: http://127.0.0.1:3000

O primeiro comando apaga o banco, aplica o schema, roda o seed e completa com o
re-seed (senhas + marcações). Leva alguns segundos. O segundo sobe o servidor.

### Login de desenvolvimento

Senha de todos: `ponto123`

| Usuário | Papel |
|---|---|
| `willians.david` | administrador |
| `ana.ribeiro` | colaborador |
| `bruno.lima` | colaborador |
| `carla.souza` | colaborador |
| `diego.almeida` | colaborador |
| `elaine.ferreira` | colaborador |

O seed gera 484 marcações em novembro de 2026, incluindo 5 pendências
plantadas de propósito para exercitar a triagem. **Novembro não fecha enquanto
essas pendências estiverem abertas** — é o comportamento esperado, não um bug.

---

## Por que não basta `--seed`

`migrar.js --seed` grava `senha_hash = 'PENDENTE'` de propósito: o hash scrypt
e a cadeia de hash das marcações dependem da ordem de inserção e não podem ser
calculados em SQL puro.

Sem o re-seed o servidor sobe, a tela abre, e **todo login responde
`CREDENCIAIS_INVALIDAS`** sem nenhuma pista do motivo no log.

`--dev` faz os dois passos numa chamada só.

### Modos do migrar.js

| Comando | O que faz |
|---|---|
| `node app/scripts/migrar.js` | só as migrations (banco preservado) |
| `node app/scripts/migrar.js --seed` | migrations + seed SQL (sem senhas utilizáveis) |
| `node app/scripts/migrar.js --reset` | apaga o banco e recria com seed |
| `node app/scripts/migrar.js --dev` | **apaga, schema, seed e re-seed** — ambiente completo |

---

## Flags do servidor

```
node app/backend/src/servidor.js                    # porta 3000, só loopback
node app/backend/src/servidor.js --porta 8080       # outra porta
node app/backend/src/servidor.js --host 0.0.0.0     # expõe na rede (ver abaixo)
```

`--host 0.0.0.0` é necessário quando outras máquinas acessam pelo navegador.
Nesse caso libere a porta no firewall do Windows. O padrão é `127.0.0.1` de
propósito: expor a rede sem necessidade é superfície de ataque à toa.

Com `NODE_ENV=production` as rotas de teste não são registradas e o segredo de
indução do relógio não é gerado.

---

## Estrutura

```
app/
  backend/
    src/
      servidor.js        HTTP puro, registro de rotas e arquivos estáticos
      compartilhado/     roteador próprio (lê o JSON body antes do handler)
      config/            conexão única com o SQLite, transações
      dominio/           regra de negócio pura (cálculo, ponto, fechamento,
                         triagem, espelho, escala, ciência, ajuste-hash)
      rotas/             HTTP fino: valida entrada, chama o domínio
      seguranca/         sessão, senha (scrypt), relógio
      pdf/               geração do espelho de ponto
      banco/
        migrations/     001_schema.sql (13 tabelas)
        seeds/          001_desenvolvimento.sql
    package.json         sem dependências
  frontend/              JS vanilla + CSS, servido pelo próprio backend
  scripts/               migração, re-seed, suítes de teste e diagnóstico
docs/                    roadmap, manual, dumps de código
instalador/              .bat e .ps1 para Windows
proposta/                proposta comercial
```

Banco em `dados/ponto.db` (WAL, `foreign_keys ON`, `busy_timeout 5000`), criado
na primeira execução. `dados/` não vai para o git.

---

## Sessão e marcação

Duas validades diferentes, por desenho:

| Tipo | Validade | Uso |
|---|---|---|
| Colaborador (ponto) | **25 segundos** | uso único, consumido na marcação |
| Administrador | 30 minutos | renovável enquanto em uso |

A sessão de ponto curta é anti-fraude: a pessoa está ao lado do terminal e o
token morre antes de dar tempo de repassar para outra. São 20 s visíveis para a
tela mais 5 s de folga de rede. Cada batida exige um login novo — isso é
intencional.

Outras regras impostas pelo servidor:

- **Janela anti-dupla de 60 s** por colaborador
- **Ordem do ciclo obrigatória**: entrada → saída almoço → retorno almoço → saída.
  Pular etapa devolve `TIPO_INCORRETO`.

---

## Documentação

- **`docs/ROADMAP.md`** — a fonte viva: estado, próximas etapas, dívidas e regras
- **`docs/PLANO-DE-TESTES.md`** — os 96 casos de tela
- `docs/README.md` — por onde começar
- `docs/manual/` — manual do colaborador em .docx (histórico)
- `docs/historico/` — 22 documentos anteriores, preservados

O manual do colaborador **em uso** não está em `docs/`: é a página
`app/frontend/manual.html`, aberta pelo link "Manual e duvidas" na tela de login.

---

## Suítes de teste

Cada área tem sua suíte em `app/scripts/` (arquivos `testar-*.js`). Rodam contra
o banco de desenvolvimento, então rode o `--dev` antes.

```
node app/scripts/testar-calculo.js
node app/scripts/testar-api.js
node app/scripts/testar-triagem.js
node app/scripts/testar-fechamento.js
node app/scripts/testar-relatorio.js
```

`verificar-cadeia-ajustes.js` confere a integridade da cadeia de hash dos
ajustes — a mesma verificação que o re-seed imprime como `Cadeias de ajuste 6/6`.
