/**
 * Verifica a GRADE SEMANAL (tela nova de escala, 01/12/2026).
 * Confere: aparece ao escolher colaborador, tem 7 linhas, mostra a jornada
 * vigente, edita, salva e recarrega com os valores gravados.
 */
'use strict';
const puppeteer = require('puppeteer-core');

const BASE = process.env.PONTO_URL || 'http://127.0.0.1:3000';
let ok = 0; const falhas = [];
function chk(n, c, d) {
  if (c) { ok++; console.log('  OK    ' + n); }
  else { falhas.push(n + (d ? ' :: ' + d : '')); console.log('  FALHA ' + n + (d ? ' :: ' + d : '')); }
}

(async () => {
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
    defaultViewport: { width: 1400, height: 900 },
  });
  const p = await b.newPage();
  const erros = [];
  p.on('pageerror', (e) => erros.push(e.message.slice(0, 200)));

  await p.goto(BASE + '/#/login', { waitUntil: 'domcontentloaded' });
  await p.evaluate(async () => {
    const r = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'willians.david', senha: 'ponto123' }),
    });
    const j = await r.json();
    sessionStorage.setItem('ponto.sessao.admin', JSON.stringify({
      token: j.token, expiraEm: j.expiraEm, colaborador: j.colaborador }));
  });
  await p.goto(BASE + '/#/escala', { waitUntil: 'domcontentloaded' });
  await p.reload({ waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 2200));

  // escolhe Elaine
  await p.evaluate(() => {
    const sel = Array.from(document.querySelectorAll('select'))
      .find((s) => Array.from(s.options).some((o) => /Elaine/.test(o.textContent)));
    const op = Array.from(sel.options).find((o) => /Elaine/.test(o.textContent));
    sel.value = op.value;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await new Promise((r) => setTimeout(r, 2800));

  const antes = await p.evaluate(() => {
    const linhas = Array.from(document.querySelectorAll('.grade-linha'));
    return {
      existeGrade: !!document.querySelector('.grade-semana'),
      titulo: document.querySelector('h1')?.textContent,
      linhas: linhas.length,
      nomes: linhas.map((l) => l.querySelector('.grade-dia label')?.textContent),
      marcados: linhas.filter((l) => l.querySelector('input[type=checkbox]')?.checked).length,
      horarios: linhas.map((l) => {
        const i = l.querySelector('input[id^="grade-inicio"]');
        return i ? i.value : null;
      }),
      temEditar: Array.from(document.querySelectorAll('button')).some((x) => /editar horários/i.test(x.textContent)),
      temSalvarInicial: Array.from(document.querySelectorAll('button')).some((x) => /salvar horários/i.test(x.textContent)),
      rolagem: document.documentElement.scrollHeight > window.innerHeight,
    };
  });

  chk('a grade semanal aparece', antes.existeGrade);
  chk('tem 7 linhas (uma por dia)', antes.linhas === 7, 'linhas=' + antes.linhas);
  chk('comeca pela Segunda', antes.nomes[0] === 'Segunda', JSON.stringify(antes.nomes));
  chk('termina no Domingo', antes.nomes[6] === 'Domingo', antes.nomes[6]);
  chk('mostra a jornada que ja existe', antes.horarios.some((h) => h), JSON.stringify(antes.horarios));
  // v2 (01/12/2026) — a grade abre JA em edicao, sem passo intermediario.
  chk('abre ja em modo de edicao (pedido do dono)', antes.temSalvarInicial,
    'salvar=' + antes.temSalvarInicial);
  console.log('        marcados como trabalho: ' + antes.marcados + ' de 7');
  console.log('        hora inicio: ' + JSON.stringify(antes.horarios));
  console.log('        rolagem na tela: ' + antes.rolagem);

  // ja esta em edicao — nada a clicar

  const edit = await p.evaluate(() => ({
    temSalvar: Array.from(document.querySelectorAll('button')).some((x) => /salvar horários/i.test(x.textContent)),
    temCancelar: Array.from(document.querySelectorAll('button')).some((x) => /cancelar/i.test(x.textContent)),
    habilitados: document.querySelectorAll('.grade-linha input[type=time]:not([disabled])').length,
  }));
  chk('em edicao aparece Salvar horarios', edit.temSalvar);
  chk('em edicao aparece Cancelar', edit.temCancelar);
  chk('os campos ficam editaveis', edit.habilitados > 0, 'habilitados=' + edit.habilitados);

  // altera o horario da Segunda e salva
  const salvou = await p.evaluate(async () => {
    const linha = Array.from(document.querySelectorAll('.grade-linha'))
      .find((l) => /Segunda/.test(l.textContent));
    const chk = linha.querySelector('input[type=checkbox]');
    if (!chk.checked) { chk.click(); }
    function set(id, v) {
      const i = linha.querySelector('input[id^="' + id + '"]');
      if (i) { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }
    }
    set('grade-inicio', '07:00');
    set('grade-fim', '16:00');
    set('grade-int-de', '11:00');
    set('grade-int-ate', '12:00');
    return true;
  });
  await new Promise((r) => setTimeout(r, 400));

  await p.evaluate(() => {
    Array.from(document.querySelectorAll('button'))
      .find((x) => /salvar horários/i.test(x.textContent)).click();
  });
  await new Promise((r) => setTimeout(r, 3500));

  const depois = await p.evaluate(() => {
    const linha = Array.from(document.querySelectorAll('.grade-linha'))
      .find((l) => /Segunda/.test(l.textContent));
    return {
      inicio: linha?.querySelector('input[id^="grade-inicio"]')?.value,
      fim: linha?.querySelector('input[id^="grade-fim"]')?.value,
      carga: linha?.querySelector('.grade-carga-texto')?.textContent,
      aindaEditando: Array.from(document.querySelectorAll('button'))
        .some((x) => /salvar horários/i.test(x.textContent)),
    };
  });
  chk('salvou e saiu do modo edicao', !depois.aindaEditando);
  chk('o horario gravado voltou da API', depois.inicio === '07:00', 'inicio=' + depois.inicio);
  chk('o fim gravado voltou da API', depois.fim === '16:00', 'fim=' + depois.fim);
  console.log('        carga calculada na tela: ' + depois.carga + ' (esperado 8h00)');

  const recolhido = await p.evaluate(() => {
    const d = document.querySelector('details.bloco-recolhido');
    return { existe: !!d, aberto: d ? d.open : null };
  });
  chk('consulta por data virou bloco recolhido', recolhido.existe && recolhido.aberto === false);

  if (erros.length) { console.log('\nERROS JS: ' + erros.join(' // ')); }
  chk('nenhum erro de JavaScript', erros.length === 0, erros.join(' // '));

  await b.close();
  console.log('\n' + ok + ' OK, ' + falhas.length + ' falha(s)');
  if (falhas.length) falhas.forEach((f) => console.log('  - ' + f));
})();
