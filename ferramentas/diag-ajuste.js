// Testa POST /api/triagem/ajuste-horario direto, sem UI, para isolar a causa.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const R = '/home/ethos/.assistant/workspace/work/ponto';
const P = 4531;
const B = 'http://127.0.0.1:' + P;
const esp = (m) => new Promise((r) => setTimeout(r, m));

function httpJson(metodo, caminho, corpo, token) {
  return new Promise((res, rej) => {
    const d = JSON.stringify(corpo || {});
    const h = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) };
    if (token) h.Authorization = 'Bearer ' + token;
    const r = http.request(B + caminho, { method: metodo, headers: h }, (r2) => {
      let t = '';
      r2.on('data', (c) => { t += c; });
      r2.on('end', () => {
        let j = null;
        try { j = JSON.parse(t); } catch (_) { j = t.slice(0, 200); }
        res({ s: r2.statusCode, c: j });
      });
    });
    r.on('error', rej);
    r.end(d);
  });
}

(async () => {
  const hoje = new Date().toISOString().slice(0, 10);
  const db = path.join(os.tmpdir(), 'sv2.db');
  fs.copyFileSync(path.join(R, 'dados', 'ponto.db'), db);

  const bd = new DatabaseSync(db);
  bd.exec('PRAGMA foreign_keys=OFF');
  for (const t of ['marcacao', 'escala', 'status_dia']) bd.exec('DELETE FROM ' + t);
  bd.exec('DELETE FROM colaborador WHERE id<>6');
  bd.exec(`INSERT INTO colaborador (id,nome,matricula,cargo,usuario,senha_hash,papel,ativo)
           VALUES (7,'Maria Souza','099','Auxiliar','maria','X','colaborador',1)`);
  const dow = new Date(hoje + 'T12:00:00').getDay();
  bd.prepare(`INSERT INTO escala (colaborador_id,tipo,dia_semana,hora_entrada,hora_saida_almoco,
              hora_retorno_almoco,hora_saida,carga_liquida_min,intervalo_min,vigencia_inicio)
              VALUES (7,'trabalho',?,'08:00','12:00','13:00','17:00',480,60,'2026-12-01')`).run(dow);
  const ins = (t, h) => bd.prepare(
    `INSERT INTO marcacao (colaborador_id,tipo,timestamp_servidor,fonte_hora)
     VALUES (7,?,?,'local')`).run(t, hoje + ' ' + h);
  ins('entrada', '13:34:00');
  ins('saida_almoco', '13:35:00');
  bd.close();

  const ini = path.join(os.tmpdir(), 'sv2.ini');
  fs.writeFileSync(ini, '[licenca]\ncnpj=11222333000181\nurl=http://127.0.0.1:3998\nchave=sb_publishable_teste\n');

  const srv = spawn(process.execPath, ['app/backend/src/servidor.js', '--porta', String(P)], {
    cwd: R,
    env: { ...process.env, PONTO_LICENCA_INI: ini, PONTO_BANCO: db, NODE_ENV: 'development' },
    stdio: 'ignore',
  });

  for (let i = 0; i < 80; i++) {
    await esp(250);
    try { await httpJson('GET', '/api/licenca/estado'); break; } catch (_) { /* espera */ }
  }

  const lg = await httpJson('POST', '/api/admin/login', { usuario: 'administrador', senha: 'ponto123' });
  console.log('login:', lg.s, '| token:', Boolean(lg.c && lg.c.token), '| colaborador:', JSON.stringify(lg.c && lg.c.colaborador));
  const tok = lg.c.token;
  const autorId = lg.c.colaborador ? lg.c.colaborador.id : null;

  // 1) o dia, como a tela pede
  const dia = await httpJson('GET', '/api/calculo/dia?colaboradorId=7&data=' + hoje, null, tok);
  console.log('calculo/dia:', dia.s, '| status:', dia.c.calculo && dia.c.calculo.status,
    '| motivo:', dia.c.calculo && dia.c.calculo.motivo);
  console.log('marcacoes:', JSON.stringify((dia.c.marcacoes || []).map((m) => ({ id: m.id, tipo: m.tipo, h: m.horario_vigente }))));

  if (!dia.c.marcacoes || !dia.c.marcacoes.length) {
    console.log('SEM MARCACOES: nao da para testar');
    srv.kill();
    return;
  }

  const m0 = dia.c.marcacoes[0];

  // 2) a correcao, exatamente como a tela envia
  const r1 = await httpJson('POST', '/api/triagem/ajuste-horario', {
    marcacaoId: m0.id,
    horario: '08:00',
    motivo: 'Teste: entrada errada, era 13:34',
    autorId: autorId,
  }, tok);

  console.log('\nPOST ajuste-horario:', r1.s);
  console.log('resposta:', JSON.stringify(r1.c).slice(0, 400));

  srv.kill();
})().catch((e) => { console.log('ERRO:', e.message); process.exit(1); });
