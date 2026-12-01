const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
// Caminho resolvido a partir deste arquivo: funciona em qualquer maquina.
// Era 'C:/sistema/Controle_de_Ponto/dados/ponto.db', fixo na maquina do autor.
const b = new DatabaseSync(path.resolve(__dirname, '..', '..', 'dados', 'ponto.db'));
const l = b.prepare("SELECT id, tipo FROM marcacao WHERE colaborador_id = 4 AND substr(timestamp_servidor,1,10) = '2026-11-10' LIMIT 1").get();
console.log(l.id);
