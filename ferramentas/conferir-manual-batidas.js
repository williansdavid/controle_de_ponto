// Confere as afirmacoes da secao 20 do manual contra o sistema real.
// Cada item do manual vira uma assercao medida na API.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const R = '/home/ethos/.assistant/workspace/work/ponto';
const P = 4541;
const B = 'http://127.0.0.1:' + P;
const esp = (m) => new Promise((r) => setTimeout(r, m));

let ok = 0, falhas = 0;
function checa(nome, cond, det) {
  if (cond) { ok++; console.log('OK    ' + nome); }
  else { falhas++; console.log('FALHA ' + nome + (det ? ' :: ' + det : '')); }
}

function pedir(metodo, caminho, corpo, token) {
  return new Promise((res, rej) => {
    const d = JSON.stringify(corpo || {});
    const h = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(d) };
    if (token) h.Authorization = 'Bearer ' + token;
    const r = http.request(B + caminho, { method: metodo, headers: h }, (r2) => {
      let t = '';
      r2.on('data', (c) => { t += c; });
      r2.on('end', () => {
        let j = null;
        try { j = JSON.parse(t); } catch (_) { j = null; }
        res({ s: r2.statusCode, c: j, bruto: t.slice(0, 200) });
      });
    });
    r.on('error', rej);
    r.end(d);
  });
}

(async () => {
  const hoje = new Date().toISOString().slice(0, 10);
  const mes = hoje.slice(0, 7);
  const db = path.join(os.tmpdir(), 'man.db');
  fs.copyFileSync(path.join(R, 'dados', 'ponto.db'), db);

  const bd = new DatabaseSync(db);
  bd.exec('PRAGMA foreign_keys=OFF');
  for (const t of ['marcacao', 'escala', 'status_dia', 'fechamento_periodo', 'fechamento_snapshot']) {
    bd.exec('DELETE FROM ' + t);
  }
  // NAO apagar a Ana (id 1): as batidas dela ficariam orfas e o JOIN de
  // /api/batidas nao as mostraria — foi o erro da primeira versao deste
  // teste, que "provou" 2 batidas em vez de 6.
  bd.exec('DELETE FROM colaborador WHERE id > 7 OR id = 7');

  // Ana (id 1) permanece do seed: vai receber os quatro cenarios do manual.
  // Maria (id 7) e' o caso "sem escala".
  bd.exec(`INSERT INTO colaborador (id,nome,matricula,cargo,usuario,senha_hash,papel,ativo)
           VALUES (7,'Maria Souza','099','Auxiliar','maria','X','colaborador',1)`);
  const dow = new Date(hoje + 'T12:00:00').getDay();
  bd.prepare(`INSERT INTO escala (colaborador_id,tipo,dia_semana,hora_entrada,hora_saida_almoco,
              hora_retorno_almoco,hora_saida,carga_liquida_min,intervalo_min,vigencia_inicio)
              VALUES (7,'trabalho',?,'08:00','12:00','13:00','17:00',480,60,'2026-01-05')`).run(dow);
  // ANA (id 1) tambem precisa de escala: sem jornada o motor devolve FOLGA e
  // o dia nao vira pendencia — e as duas assercoes de triagem abaixo falhariam
  // por falta de escala, nao por defeito do sistema. (Erro da 2a versao deste
  // teste: a escala estava so' na Ana e as batidas de ciclo incompleto na Maria.)
  bd.prepare(`INSERT INTO escala (colaborador_id,tipo,dia_semana,hora_entrada,hora_saida_almoco,
              hora_retorno_almoco,hora_saida,carga_liquida_min,intervalo_min,vigencia_inicio)
              VALUES (1,'trabalho',?,'08:00','12:00','13:00','17:00',480,60,'2026-01-05')`).run(dow);

  const ins = (colab, t, h) => bd.prepare(
    `INSERT INTO marcacao (colaborador_id,tipo,timestamp_servidor,fonte_hora)
     VALUES (?,?,?,'local')`).run(colab, t, hoje + ' ' + h);

  // CENARIO A do manual: as 4 batidas na ordem certa mas com horas erradas
  // (o texto diz: "a conta do dia nao fecha em mais de 30 minutos").
  ins(1, 'entrada', '13:34:00');
  ins(1, 'saida_almoco', '13:35:00');
  ins(1, 'retorno_almoco', '17:00:00');
  ins(1, 'saida', '18:00:00');

  // CENARIO B do manual: ciclo incompleto (2 de 4).
  ins(7, 'entrada', '13:34:00');
  ins(7, 'saida_almoco', '13:35:00');
  bd.close();

  const ini = path.join(os.tmpdir(), 'man.ini');
  fs.writeFileSync(ini, '[licenca]\ncnpj=11222333000181\nurl=http://127.0.0.1:3998\nchave=sb_publishable_teste\n');

  const srv = spawn(process.execPath, ['app/backend/src/servidor.js', '--porta', String(P)], {
    cwd: R,
    env: { ...process.env, PONTO_LICENCA_INI: ini, PONTO_BANCO: db, NODE_ENV: 'development' },
    stdio: 'ignore',
  });

  for (let i = 0; i < 80; i++) {
    await esp(250);
    try { await pedir('GET', '/api/licenca/estado'); break; } catch (_) { /* espera */ }
  }

  const lg = await pedir('POST', '/api/admin/login', { usuario: 'administrador', senha: 'ponto123' });
  const tok = lg.c.token;
  const autorId = lg.c.colaborador.id;

  console.log('\n== SECAO 20: "Onde fica: Menu -> Registros -> Batidas" ==');
  const bat = await pedir('GET', '/api/batidas?mes=' + mes, null, tok);
  checa('a tela tem dados por tras (GET /api/batidas responde 200)', bat.s === 200, 'status ' + bat.s);
  checa('lista as batidas do mes', Array.isArray(bat.c.batidas) && bat.c.batidas.length === 6,
    'veio ' + (bat.c.batidas ? bat.c.batidas.length : 'nada'));

  console.log('\n== SECAO 20: tabela "As quatro situacoes do dia" ==');
  const situacoes = {};
  (bat.c.batidas || []).forEach((b) => {
    situacoes[b.colaboradorId + '|' + b.data] = b.dia;
  });

  const diaAna = situacoes['1|' + hoje] || {};
  checa('"Saldo fora do tolerado": 4 batidas + ordem certa + saldo > 30min',
    diaAna.status === 'ok' && Math.abs(diaAna.saldo_min) > 30,
    'status ' + diaAna.status + ' saldo ' + diaAna.saldo_min);
  checa('"Dia ok" NAO se aplica a este dia', diaAna.saldo_min !== 0,
    'saldo ' + diaAna.saldo_min);

  const diaMaria = situacoes['7|' + hoje] || {};
  checa('"Ciclo incompleto": falta batida -> status pendente',
    diaMaria.status === 'pendente', 'status ' + diaMaria.status);

  console.log('\n== SECAO 20: "Saldo fora do tolerado tambem aparece na Triagem" ==');
  const pend = await pedir('GET', '/api/triagem/pendencias?mes=' + mes + '&incluirHoje=1', null, tok);
  const tipos = (pend.c.pendencias || []).map((p) => p.tipo);
  checa('a triagem acusa saldo_fora_tolerancia', tipos.includes('saldo_fora_tolerancia'),
    'tipos: ' + JSON.stringify(Array.from(new Set(tipos))));
  checa('a triagem acusa divergencia_no_dia (ciclo incompleto)',
    tipos.includes('divergencia_no_dia'), 'tipos: ' + JSON.stringify(Array.from(new Set(tipos))));

  const pSaldo = (pend.c.pendencias || []).find((p) => p.tipo === 'saldo_fora_tolerancia');
  checa('o limite do manual (30 min) e o do sistema',
    Boolean(pSaldo && pSaldo.detalhe && pSaldo.detalhe.limite_min === 30),
    'limite veio ' + (pSaldo && pSaldo.detalhe ? pSaldo.detalhe.limite_min : 'nada'));

  console.log('\n== SECAO 20: "O que o sistema recusa" ==');
  const dia = await pedir('GET', '/api/calculo/dia?colaboradorId=1&data=' + hoje, null, tok);
  const marc = dia.c.marcacoes || [];

  // 1) mudar o DIA da batida: a rota so' aceita horario HH:MM
  const rDia = await pedir('POST', '/api/triagem/ajuste-horario',
    { marcacaoId: marc[0].id, horario: '08:00', motivo: 'x', autorId }, tok);
  const rData = await pedir('POST', '/api/triagem/ajuste-horario',
    { marcacaoId: marc[0].id, horario: '2026-01-01 08:00', motivo: 'x', autorId }, tok);
  checa('recusa mudar o DIA da batida (so hora)', rData.s === 400 || rData.s === 409,
    'status ' + rData.s + ' ' + JSON.stringify(rData.c).slice(0, 120));

  // 2) ordem do ciclo: por a saida antes do retorno
  const mSaida = marc.find((m) => m.tipo === 'saida');
  const rOrdem = await pedir('POST', '/api/triagem/ajuste-horario',
    { marcacaoId: mSaida.id, horario: '09:00', motivo: 'x', autorId }, tok);
  checa('recusa saida antes do retorno do almoco (ORDEM_INVALIDA)',
    rOrdem.s === 409 && rOrdem.c.erro === 'ORDEM_INVALIDA',
    'status ' + rOrdem.s + ' erro ' + (rOrdem.c && rOrdem.c.erro));

  // 3) periodo fechado
  const fechar = await pedir('POST', '/api/fechamento', { mes, autorId }, tok);
  const rFechado = await pedir('POST', '/api/triagem/ajuste-horario',
    { marcacaoId: marc[0].id, horario: '08:00', motivo: 'x', autorId }, tok);
  checa('recusa corrigir mes fechado (PERIODO_FECHADO)',
    rFechado.s === 409 && rFechado.c.erro === 'PERIODO_FECHADO',
    'status ' + rFechado.s + ' erro ' + (rFechado.c && rFechado.c.erro) +
    ' | fechamento: ' + fechar.s);

  srv.kill();
  console.log('\n' + ok + ' OK, ' + falhas + ' falha(s)');
  process.exit(falhas ? 1 : 0);
})().catch((e) => { console.log('ERRO: ' + e.message); process.exit(1); });
