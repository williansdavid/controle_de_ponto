# Documentação — Sistema de Controle de Ponto

## Comece por aqui

| Documento | O que é |
|---|---|
| **[ROADMAP.md](ROADMAP.md)** | **A fonte viva.** Estado do sistema, próximas etapas, dívidas, regras de processo. |
| [PLANO-DE-TESTES.md](PLANO-DE-TESTES.md) | Os 96 casos de tela, em 12 processos. Usado na etapa T2. |

Se você só for ler um arquivo, leia o `ROADMAP.md`.

## Ordem de leitura para retomar o projeto

1. `ROADMAP.md`, capítulo 1 — o que está pronto e o que falta
2. `ROADMAP.md`, capítulo 2 — decisões que não se reabrem
3. `ROADMAP.md`, capítulo 3 — dívidas abertas (a **64** é a mais séria)
4. `ROADMAP.md`, capítulo 4 — a próxima etapa (T4, manual do administrador)
5. `PLANO-DE-TESTES.md` — quando for executar os testes

## Estrutura

```
docs/
  ROADMAP.md              fonte viva
  PLANO-DE-TESTES.md      96 casos
  manual/                 manual do colaborador (versões .docx)
  DUMP-1..4.txt           despejo de código, para consulta de contexto
  historico/              22 documentos anteriores, preservados
```

## Sobre `historico/`

Os 22 arquivos em `historico/` são as versões anteriores dos roadmaps (v3 a v16 de desenvolvimento, v1 a v7 de testes e manual). **Nenhum foi apagado.** Eles contam a história das decisões que o `ROADMAP.md` resume.

Quando consultar `historico/`:

- **Roadmap de Desenvolvimento v16** — raciocínio técnico detalhado das etapas 16 e 16.1 (correção de horário e sinalização no espelho). É a fonte mais completa sobre a modelagem de `timestamp_ajustado`.
- **Roadmap de Testes e Manual v7** — a versão de onde o `PLANO-DE-TESTES.md` foi extraído, com o texto original dos casos.

Fora esses dois, o `ROADMAP.md` cobre o essencial.

## Regra de manutenção

O `ROADMAP.md` é atualizado **na mesma entrega** que muda o estado do sistema — nunca depois. Um roadmap que descreve um sistema que não existe mais é pior que nenhum.

Quando uma decisão mudar, ela entra no capítulo 2 com a data e a razão, e a anterior fica registrada como substituída. Decisão que some do documento some da memória do projeto.
