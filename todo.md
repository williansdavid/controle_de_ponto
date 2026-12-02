# Plano — tema claro/escuro + padronização + pente fino

## Fase 1 — Tema
- [ ] Ler tokens atuais (base.css, design-v2.css, profundidade.css, sistema.css)
- [ ] Criar tokens semânticos únicos (`--cor-*`) que os dois temas alimentam
- [ ] tema.css: `:root` (claro) + `[data-tema="escuro"]`
- [ ] Botão de alternância (acessível, persistente, respeita prefers-color-scheme)
- [ ] Verificar contraste AA em ambos os temas (medir, não achar)
- [ ] Imagens/ícones/PDF que dependem de cor
- [ ] Gráficos e tabelas

## Fase 2 — Padronização
- [ ] Alturas de controle, raios, paddings coerentes (já há padrão em sistema.css — aplicar no que falta)
- [ ] Estados: hover/focus/disabled/loading uniformes
- [ ] Espaçamento em escala única
- [ ] Verificar as 9 telas admin + login + marcação

## Fase 3 — Pente fino funcional
- [ ] Suítes: 7 falhas pré-existentes (triagem 5, cadeia 2) — CORRIGIR
- [ ] Testar todos os fluxos ponta a ponta no navegador
- [ ] Rotas sem proteção, 401/402/403 corretos
- [ ] Licença: bloqueio admin, ponto nunca bloqueado
- [ ] Instalador: validar estático
- [ ] Empacotador: build + inspeção

## Fase 4 — Entrega
- [ ] Bateria 100% verde
- [ ] Commit
- [ ] Aviso no WhatsApp
