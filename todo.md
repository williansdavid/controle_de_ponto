# Tarefa — licença com CNPJ digitado na instalação

## Entregar
- [ ] `licenca/cnpj.js` — normalizar, validar DV (numérico E alfanumérico), formatar
- [ ] `licenca/configuracao.js` — INI criptografado (AES-256-GCM, chave do MachineGuid)
- [ ] `scripts/configurar-licenca.js` — CLI que valida e grava (usado pelo instalador)
- [ ] `licenca/middleware.js` — exigirLicenca nas rotas admin
- [ ] Ligar no servidor.js (heartbeat no boot) e rotas-admin.js
- [ ] Instalador: perguntar CNPJ e chamar a CLI
- [ ] Testes das 3 partes

## Verificar
- [ ] DV oficial: 00.000.000/E08G-12 (primeiro CNPJ alfanumérico, Receita 31/07/2026)
- [ ] CNPJ numérico conhecido continua válido
- [ ] Rejeitar DV errado, letra em posição de DV, tamanho errado
- [ ] Criptografia: descriptografa com a mesma máquina, falha em outra
- [ ] Marcação de ponto NUNCA bloqueada
