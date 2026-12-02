# Onde ficam os arquivos do Controle de Ponto

Resposta curta para "onde está o banco" e "onde está o CNPJ".

Todos os caminhos abaixo usam a pasta de instalação. O padrão é
`C:\Controle_de_Ponto`; se você instalou em outro lugar, troque o começo.

---

## O banco de dados

```
C:\Controle_de_Ponto\dados\ponto.db
```

É um arquivo só. Contém **tudo**: colaboradores, marcações, escalas, ajustes,
fechamentos, auditoria e também o cache da licença.

Ao lado dele podem existir dois arquivos temporários:

```
C:\Controle_de_Ponto\dados\ponto.db-wal
C:\Controle_de_Ponto\dados\ponto.db-shm
```

**Não se assuste se o `ponto.db` parecer pequeno.** O SQLite grava primeiro no
`-wal` e só depois move para o banco principal. Numa instalação recém-usada é
normal o `.db` ter 0,4 MB e o `-wal` ter mais.

### Backup correto

1. Pare o servidor (ou use `instalador\STATUS.bat` para conferir)
2. Copie **os três arquivos**, não só o `.db`
3. Guarde a cópia fora da pasta de instalação

Copiar só o `ponto.db` com o servidor no ar pode perder a transação que ainda
está no `-wal`.

---

## O CNPJ (licença)

```
C:\Controle_de_Ponto\licenca.ini
```

Fica **na raiz** da instalação, ao lado da pasta `dados` — não dentro dela.
Conteúdo:

```ini
[licenca]
cnpj=13441937000144
criado_em=2026-12-02T12:39:04.557Z
```

O CNPJ é gravado **só com números**, sem pontos nem barra. O sistema formata
na leitura.

### Alterar o CNPJ

Não edite o arquivo à mão. Use o comando, que valida o dígito verificador e
já confere com o servidor:

```powershell
cd C:\Controle_de_Ponto
node app\scripts\configurar-licenca.js --cnpj "00.000.000/0000-00" --consultar
```

Se você **não tem Node instalado** no servidor (o instalador usa o Node
portátil), use o portátil:

```powershell
cd C:\Controle_de_Ponto
.\runtime\node\node.exe app\scripts\configurar-licenca.js --cnpj "00.000.000/0000-00" --consultar
```

O comando responde em JSON. O que importa:

| Resposta | Significado |
|---|---|
| `"estado":"ok"` | Licença liberada no servidor |
| `"estado":"bloqueado"` | CNPJ cadastrado, mas sem contrato ativo |
| `"estado":"desconhecido"` | CNPJ não existe no servidor |
| `"estado":"offline"` | Não conseguiu falar com o servidor; gravação está feita |

### Descobrir os caminhos na máquina

```powershell
node app\scripts\configurar-licenca.js --onde
```

Devolve o caminho absoluto do banco e do `licenca.ini`, se existem, e o
tamanho do banco. Funciona mesmo sem licença configurada.

---

## Cache da licença — atenção ao trocar o CNPJ

O sistema guarda a resposta do servidor por **24 horas**. Ao trocar o CNPJ,
o `--consultar` já força a consulta nova e atualiza o cache.

Mas se você alterar o CNPJ de `A` para `B` e depois voltar para `A` no mesmo
dia, o sistema pode responder com a informação antiga de `A` até o cache
vencer. Para forçar:

```powershell
node -e "const {DatabaseSync}=require('node:sqlite');const b=new DatabaseSync('dados/ponto.db');b.exec('DELETE FROM licenca_cache');b.close();console.log('cache limpo')"
```

---

## Desinstalar e reinstalar

O desinstalador **não apaga o banco** por padrão. Ele faz assim:

```
C:\Controle_de_Ponto\dados\  →  C:\Controle_de_Ponto-dados-backup\
```

A pasta `app`, `runtime` e `instalador` são removidas. O backup fica ao lado.

**Reinstalar no mesmo destino recupera esse banco automaticamente.** O
instalador detecta a pasta `-dados-backup`, avisa na tela e pergunta antes de
usar.

Para apagar tudo de verdade:

```powershell
.\instalador\desinstalar.ps1 -ApagarDados
```

---

## O que NÃO vai no pacote

O `licenca.ini` nunca vai dentro do ZIP. Ele nasce na instalação, no passo em
que o instalador pergunta o CNPJ.

Isso é proposital: o arquivo contém o CNPJ de **uma** instalação. Se
viajasse no pacote, todos os clientes receberiam o CNPJ do primeiro e o
sistema sairia "ativado" no cliente errado.
