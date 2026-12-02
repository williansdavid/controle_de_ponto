// Reproduz o caso do dono: colaboradora nova com 2 batidas hoje e triagem vazia.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const RAIZ = path.resolve(__dirname, '..', '..');
const PORTA = 4451;
const BASE = 'http://127.0.0.1:' + PORTA;
const esp = (m) => new Promise((r) => setTimeout(r, m));

function pegar(u) {
  return new Promise((res, rej) => http.get(u, (r) => {
    let t = ''; r.on('data', (c) => { t += c; });
    r.on('end', () => { try { res(JSON.parse(t)); } catch (e) { rej(e); } });
  }).on('error', rej));
}

function enviar(metodo, caminho, corpo, token) {
  return new Promise((res, rej) => {
    const d = JSON.stringify(corpo || {});
    const h = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) };
    if (token) h.Authorization = 'Bearer ' + token;
    const r = http.request(BASE + caminho, { method: metodo, headers: h }, (r2) => {
      let t = ''; r2.on('data', (c) => { t += c; });
      r2.on('end', () => {
        let j = null; try { j = JSON.parse(t); } catch (_) {}
        res({ status: r2.statusCode, corpo: j, bruto: t.slice(0, 300) });
      });
    });
    r.on('error', rej);
    r.end(d);
  });
}

(async () => {
  const banco = path.join(os.tmpdir(), 'maria.db');
  fs.copyFileSync(path.join(RAIZ, 'dados', 'ponto.db'), banco);
  const ini = path.join(os.tmpdir(), 'maria.ini');
  fs.writeFileSync(ini, '[licenca]\ncnpj=11222333000181\nurl=http://127.0.0.1:3998\nchave=sb_publishable_teste\n');

  const srv = spawn(process.execPath, ['app/backend/src/servidor.js', '--porta', String(PORTA)], {
    cwd: RAIZ,
    env: { ...process.env, PONTO_LICENCA_INI: ini, PONTO_BANCO: banco, NODE_ENV: 'development' },
    stdio: 'ignore',
  });

  let ok = false;
  for (let i = 0; i < 80; i++) { await esp(250); try { await pegar(BASE + '/api/licenca/estado'); ok = true; break; } catch (_) {} }
  if (!ok) { console.log('servidor nao subiu'); srv.kill(); return; }

  const login = await enviar('POST', '/api/admin/login', { usuario: 'administrador', senha: 'ponto123' });
  const tok = login.corpo && login.corpo.token;
  console.log('login admin:', login.status);

  // Maria: colaboradora nova, vinculo hoje
  const criada = await enviar('POST', '/api/colaboradores', {
    nome: 'Maria Teste', matricula: '099', cargo: 'Auxiliar',
    data_admissao: new Date().toISOString().slice(0, 10), papel: 'colaborador',
  }, tok);
  console.log('criar Maria:', criada.status, JSON.stringify(criada.corpo).slice(0, 160));

  const idMaria = criada.corpo && (criada.corpo.colaborador ? criada.corpo.colaborador.id : criada.corpo.id);
  console.log('idMaria:', idMaria);

  // duas batidas hoje pelo fluxo real do colaborador
  const hoje = new Date().toISOString().slice(0, 10);
  const logMaria = await enviar('POST', '/api/ponto/login', { usuario: 'maria.teste', senha: 'ponto123' });
  console.log('login colaborador:', logMaria.status, JSON.stringify(logMaria.corpo).slice(0, 120));

  srv.kill();
})().catch((e) => { console.log('ERRO:', e.message); process.exit(1); });
