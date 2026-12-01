# ferramentas/ — ambiente de trabalho do assistente

Esta pasta é versionada **no git** de propósito.

## Por que existe

O sandbox onde eu trabalho dorme quando o dono fica ausente. Quando ele dorme,
o `tmp/` é esvaziado e os processos param. Scripts que eu escrevia em `/tmp`
sumiam entre uma sessão e outra — inclusive o `patch-fetch.js`, que se perdeu
uma vez e fez 7 suítes parecerem quebradas.

Tudo que eu precise reaproveitar mora **aqui**, não em `/tmp`.

## O que tem aqui

| Arquivo | Para que serve |
|---|---|
| `rodar-suites.sh` | Roda as 12 suítes de backend em sequência e imprime o total |
| `validar-bat.py` | Valida `.bat` do instalador: labels órfãos, aspas ímpares |

## Como rodar (Linux/sandbox)

```bash
# 1. banco limpo — obrigatório, porque as suítes consomem estado
cd app
node scripts/migrar.js --reset --seed
node scripts/re-seed.js

# 2. servidor numa porta livre (3000 está ocupada no sandbox)
cd backend
node src/servidor.js --porta 3997 &

# 3. suítes
cd ../..
bash ferramentas/rodar-suites.sh
```

Resultado esperado: **685 asserções, 0 falhas**.

```bash
# valida os .bat do instalador
python3 ferramentas/validar-bat.py instalador/*.bat
```

## Regra que aprendi na marra

**As suítes de SEGURANÇA não usam `patch-fetch.js`:**

```
testar-admin-login  testar-admin-escrita  testar-admin  testar-senha  testar-sessao
```

Elas provam justamente a **ausência** de sessão. Com o preload injetando token,
elas passam a validar o contrário do que deveriam — e foi assim que
`testar-admin.js` passou meses "verde" exigindo que as rotas ficassem ABERTAS.

As de DOMÍNIO usam o preload:
```
testar-calculo  testar-triagem  testar-fechamento  testar-relatorio
testar-ciencia  testar-ajuste-horario  testar-cadeia-ajustes
```

## Armadilhas de medição (todas já me custaram tempo)

1. **Rate limit de login**: 92 falhas em sequência travam o login por ~60s e
   TODAS as suítes seguintes reprovam. Se a suíte inteira vermelhar de uma vez,
   reinicie o servidor antes de investigar código.
2. **Mês vazio**: a triagem abre no mês de hoje. Em `01/12` só existe pendência
   informativa (sem botão Decidir). Testar triagem exige `sessionStorage['ponto.mes.operacao'] = '2026-11'`.
3. **Seletor `select, input`** casa com `input[type=hidden]` e reporta altura
   errada. Sempre filtrar por `:not([type=hidden])`.
4. **Especificidade de CSS** vence ordem de carga:
   `.relatorios-pagina .relatorios-seta` (0,2,0) ganha de `.relatorios-seta`
   (0,1,0). Corrigir com o mesmo escopo, nunca `!important`.
5. **Cores**: não julgar por captura de tela descrita em texto. Medir o pixel
   com PIL e calcular contraste WCAG.
