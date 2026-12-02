// ============================================================================
// Ponto de entrada do frontend
//
// Registra as telas no roteador e inicia. E o ultimo script do index.html.
//
// ROTAS:
//   #/login              -> tela de identificacao (padrao)
//   #/marcacao           -> tela de marcacao de ponto
//   #/admin              -> area administrativa inicial
//   #/dashboard          -> painel de pendencias
//   #/triagem            -> lista e decisao de pendencias
//   #/colaboradores      -> lista e cadastro de colaborador
//   #/escala             -> vigencia e excecao pontual
//   #/fechamento         -> fechamento e reabertura de periodo     (v6)
//   #/relatorios         -> emissao e download do espelho          (v7)
//   #/ciencia?emissao=N  -> registro do recebimento da via         (v8)
//   #/auditoria          -> integridade da cadeia de ajuste        (v9)
//   #/verificacao        -> diagnostico de contrato
//
// ---------------------------------------------------------------------------
// v9 (25/11/2026, Etapa 17) — ROTA DE AUDITORIA
//
// 1. REGISTRA 'auditoria'. Fecha o quarto entregavel da etapa: as quatro telas
//    passam a existir por URL direta, que e o primeiro criterio de aceite.
//
// 2. ROTULOS GANHOU 'Auditoria da cadeia'. Sem isso, o rodape direito exibiria
//    o padrao 'Controle de Ponto' e o administrador perderia a referencia de
//    onde esta, que e a unica funcao do rodape.
//
// 3. O FALLBACK E O MESMO DAS OUTRAS TELAS: sem a tela carregada, a rota cai no
//    login com aviso no console. Para #/auditoria o resultado pratico e que o
//    usuario leva um susto: pediu auditoria e recebeu a tela de identificacao.
//    E sintoma de erro de carga, e o console diz qual arquivo faltou.
//
// ---------------------------------------------------------------------------
// v8 (18/11/2026, Etapa 17) — ROTA DE CIENCIA
//   1. REGISTRA 'ciencia'. A tela recebe params do roteador e le params.emissao.
//      O roteador entrega o segundo argumento em definir(container, rota.params)
//      — por isso #/ciencia?emissao=5 funciona sem alterar o roteador.
//   2. ROTULOS GANHOU 'Ciencia do espelho'.
//
// v7 (18/11/2026, Etapa 17) — ROTA DE RELATORIOS
// v6 (18/11/2026, Etapa 17) — ROTA DE FECHAMENTO
//
// ---------------------------------------------------------------------------
// v5 (17/11/2026), BARRA SUPERIOR DIRETA
//
// O PROBLEMA: index.html entrega <div id="topo-direita"></div> vazio. Nenhum
// arquivo do projeto montava o conteudo. design-v2.css estiliza .topo-sessao,
// .topo-usuario, .topo-avatar e .topo-divisor desde a primeira versao, mas o
// CSS nunca teve DOM para aplicar.
//
// O QUE A v5 FAZ: monta a direita da barra sempre que existe sessao
// administrativa valida, com pilula de sessao, bloco de usuario e botao Sair.
//
// ESCOPO DELIBERADO: so monta quando a sessao e ADMINISTRATIVA
// ('ponto.sessao.admin'). A tela de marcacao usa a sessao de balcao, que dura
// 25 segundos e tem o proprio contador no corpo da tela.
//
// CICLO DE VIDA: o intervalo e unico e global. montarTopo() limpa o anterior
// antes de criar outro, para nao acumular timers ao trocar de rota.
// ============================================================================
(function (global) {
  'use strict';

  var Roteador = global.Roteador;
  var Telas = global.Telas || {};

  /**
   * Rotulo exibido no rodape direito, por rota.
   */
  var ROTULOS = {
    inicio: 'Identificacao',
    login: 'Identificacao',
    marcacao: 'Marcacao de ponto',
    verificacao: 'Diagnostico do sistema',
    admin: 'Area administrativa',
    dashboard: 'Painel de pendencias',
    triagem: 'Triagem de pendencias',
    colaboradores: 'Colaboradores',
    escala: 'Escalas',
    fechamento: 'Fechamento de periodo',
    relatorios: 'Relatorios de ponto',
    ciencia: 'Ciencia do espelho',
    auditoria: 'Auditoria da cadeia',
  };

  var ROTULO_PADRAO = 'Controle de Ponto';
  var CHAVE_SESSAO_ADMIN = 'ponto.sessao.admin';

  function registrar(nome, definir) {
    if (typeof definir !== 'function') {
      console.error(
        '[app] a tela "' + nome + '" nao foi carregada. ' +
        'Verifique se a tag <script> correspondente existe no index.html ' +
        'e se ela vem ANTES de app.js.'
      );
      return false;
    }
    Roteador.registrar(nome, definir);
    return true;
  }

  var carregadas = [];

  if (registrar('inicio', Telas.login)) carregadas.push('inicio');
  if (registrar('login', Telas.login)) carregadas.push('login');
  if (registrar('verificacao', Telas.verificacao)) carregadas.push('verificacao');

  // --- Etapa 8: marcacao ---------------------------------------------------
  if (typeof Telas.marcacao === 'function') {
    if (registrar('marcacao', Telas.marcacao)) carregadas.push('marcacao');
  } else {
    console.warn('[app] Telas.marcacao ausente. A rota #/marcacao usara o login.');
    if (registrar('marcacao', Telas.login)) carregadas.push('marcacao');
  }

  // --- Etapa 9: administrativas --------------------------------------------
  if (typeof Telas.admin === 'function') {
    if (registrar('admin', Telas.admin)) carregadas.push('admin');
  } else {
    console.warn('[app] Telas.admin ausente. A rota #/admin usara o login.');
    if (registrar('admin', Telas.login)) carregadas.push('admin');
  }

  if (typeof Telas.colaboradores === 'function') {
    if (registrar('colaboradores', Telas.colaboradores)) carregadas.push('colaboradores');
  } else {
    console.warn('[app] Telas.colaboradores ausente. A rota #/colaboradores usara o login.');
    if (registrar('colaboradores', Telas.login)) carregadas.push('colaboradores');
  }

  if (typeof Telas.escala === 'function') {
    if (registrar('escala', Telas.escala)) carregadas.push('escala');
  } else {
    console.warn('[app] Telas.escala ausente. A rota #/escala usara o login.');
    if (registrar('escala', Telas.login)) carregadas.push('escala');
  }

  // --- Etapa 10: painel e triagem ------------------------------------------
  if (typeof Telas.dashboard === 'function') {
    if (registrar('dashboard', Telas.dashboard)) carregadas.push('dashboard');
  } else {
    console.warn('[app] Telas.dashboard ausente. A rota #/dashboard usara o login.');
    if (registrar('dashboard', Telas.login)) carregadas.push('dashboard');
  }

  if (typeof Telas.triagem === 'function') {
    if (registrar('triagem', Telas.triagem)) carregadas.push('triagem');
  } else {
    console.warn('[app] Telas.triagem ausente. A rota #/triagem usara o login.');
    if (registrar('triagem', Telas.login)) carregadas.push('triagem');
  }

  // --- Etapa 17: fechamento, relatorios, ciencia e auditoria ---------------
  if (typeof Telas.fechamento === 'function') {
    if (registrar('fechamento', Telas.fechamento)) carregadas.push('fechamento');
  } else {
    console.warn('[app] Telas.fechamento ausente. A rota #/fechamento usara o login.');
    if (registrar('fechamento', Telas.login)) carregadas.push('fechamento');
  }

  if (typeof Telas.relatorios === 'function') {
    if (registrar('relatorios', Telas.relatorios)) carregadas.push('relatorios');
  } else {
    console.warn('[app] Telas.relatorios ausente. A rota #/relatorios usara o login.');
    if (registrar('relatorios', Telas.login)) carregadas.push('relatorios');
  }

  // Ciencia tem item de menu desde a v6 do componentes-v2.js, mas ela e
  // aberta com contexto pela linha da emissao: #/ciencia?emissao=N. Sem o
  // parametro, a propria tela orienta e oferece o botao para Relatorios.
  if (typeof Telas.ciencia === 'function') {
    if (registrar('ciencia', Telas.ciencia)) carregadas.push('ciencia');
  } else {
    console.warn('[app] Telas.ciencia ausente. A rota #/ciencia usara o login.');
    if (registrar('ciencia', Telas.login)) carregadas.push('ciencia');
  }

  // v9: leitura pura da cadeia de ajuste. Sem parametro obrigatorio: a tela
  // abre no panorama de todos os colaboradores e filtra por dentro.
  if (typeof Telas.auditoria === 'function') {
    if (registrar('auditoria', Telas.auditoria)) carregadas.push('auditoria');
  } else {
    console.warn('[app] Telas.auditoria ausente. A rota #/auditoria usara o login.');
    if (registrar('auditoria', Telas.login)) carregadas.push('auditoria');
  }

  // v10 (02/12/2026): leitura das batidas do periodo. Nao existia tela para
  // ver o que foi registrado: a Triagem so' mostra o que esta PENDENTE, e o
  // dia com as quatro batidas fora de hora vira 'ok' e desaparece dela.
  if (typeof Telas.batidas === 'function') {
    if (registrar('batidas', Telas.batidas)) carregadas.push('batidas');
  } else {
    console.warn('[app] Telas.batidas ausente. A rota #/batidas usara o login.');
    if (registrar('batidas', Telas.login)) carregadas.push('batidas');
  }

  // ==========================================================================
  // BARRA SUPERIOR DIRETA
  // ==========================================================================

  var intervaloTopo = null;

  function pararTopo() {
    if (intervaloTopo) {
      clearInterval(intervaloTopo);
      intervaloTopo = null;
    }
  }

  function lerSessaoAdmin() {
    try {
      var bruto = sessionStorage.getItem(CHAVE_SESSAO_ADMIN);
      return bruto ? JSON.parse(bruto) : null;
    } catch (e) {
      return null;
    }
  }

  function apagarSessaoAdmin() {
    try {
      sessionStorage.removeItem(CHAVE_SESSAO_ADMIN);
    } catch (e) { /* ignora */ }
  }

  function expiraEmMs(sessao) {
    if (!sessao || !sessao.expiraEm) return 0;
    var bruto = new Date(String(sessao.expiraEm).replace(' ', 'T') + 'Z').getTime();
    return Number.isFinite(bruto) ? bruto : 0;
  }

  function formatarRestante(ms) {
    var total = Math.floor(ms / 1000);
    var minutos = Math.floor(total / 60);
    var segundos = total % 60;
    if (minutos >= 60) {
      return Math.floor(minutos / 60) + 'h ' + (minutos % 60) + 'min';
    }
    if (minutos === 0) {
      return segundos + 's';
    }
    return minutos + 'min ' + String(segundos).padStart(2, '0') + 's';
  }

  function iniciais(nome) {
    var partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
    if (partes.length === 0) return 'AD';
    if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
    return (partes[0].charAt(0) + partes[1].charAt(0)).toUpperCase();
  }

  function montarTopo() {
    pararTopo();
    var host = document.getElementById('topo-direita');
    if (!host) return;
    while (host.firstChild) {
      host.removeChild(host.firstChild);
    }
    var C = global.Componentes;

    // --- botao de tema -----------------------------------------------------
    //
    // Fica FORA do bloco de sessao de proposito: a preferencia de tema nao
    // depende de estar logado, e quem esta' na tela de login tambem tem
    // direito a escolher. Por isso e' montado antes do retorno antecipado
    // que existe quando nao ha' sessao admin.
    if (global.Tema && typeof global.Tema.montarEm === 'function') {
      global.Tema.montarEm(host);
    }

    if (!C) return;

    var sessao = lerSessaoAdmin();
    var expira = expiraEmMs(sessao);

    // Sem sessao admin valida, a direita da barra fica vazia. E o estado
    // correto em #/login e em #/marcacao.
    if (!sessao || !sessao.token || !sessao.colaborador || expira <= Date.now()) {
      return;
    }

    var colaborador = sessao.colaborador;

    // --- v10 (01/12/2026): atalho para o manual do administrador -----------
    //
    // Fica na barra do topo, ao lado da pilula de sessao, e nao dentro do
    // dashboard: assim o manual e alcancavel de TODAS as telas administrativas,
    // nao so da primeira. Quem esta perdido numa tela de fechamento nao deveria
    // precisar voltar ao painel para achar o manual.
    var linkManualAdmin = document.createElement('a');
    linkManualAdmin.href = '/manual-admin.html';
    linkManualAdmin.target = '_blank';
    linkManualAdmin.rel = 'noopener';
    linkManualAdmin.className = 'topo-manual';
    linkManualAdmin.title = 'Abre o manual do administrador em uma nova janela';
    linkManualAdmin.textContent = 'Manual';
    host.appendChild(linkManualAdmin);

    // --- pilula de sessao ---------------------------------------------------
    var textoSessao = document.createElement('span');
    textoSessao.className = 'topo-sessao-texto';
    var ponto = document.createElement('span');
    ponto.className = 'topo-sessao-ponto';
    ponto.setAttribute('aria-hidden', 'true');
    var pilula = document.createElement('div');
    pilula.className = 'topo-sessao';
    pilula.appendChild(ponto);
    pilula.appendChild(textoSessao);

    function pintarPilula() {
      var restante = Math.max(0, expira - Date.now());
      textoSessao.textContent = 'Sessao ' + formatarRestante(restante);
      pilula.classList.toggle('alerta', restante > 0 && restante < 120000);
      if (restante <= 0) {
        pararTopo();
        apagarSessaoAdmin();
        if (Roteador && typeof Roteador.ir === 'function') {
          Roteador.ir('login');
        }
      }
    }

    pintarPilula();
    intervaloTopo = setInterval(pintarPilula, 1000);

    // --- divisor ------------------------------------------------------------
    var divisor = document.createElement('span');
    divisor.className = 'topo-divisor';
    divisor.setAttribute('aria-hidden', 'true');

    // --- bloco de usuario ---------------------------------------------------
    var avatar = document.createElement('div');
    avatar.className = 'topo-avatar';
    avatar.textContent = iniciais(colaborador.nome);

    var nomeEl = document.createElement('span');
    nomeEl.className = 'topo-usuario-nome';
    nomeEl.textContent = colaborador.nome || '\u2014';

    var cargoEl = document.createElement('span');
    cargoEl.className = 'topo-usuario-cargo';
    cargoEl.textContent = 'Administrador';

    var textoUsuario = document.createElement('div');
    textoUsuario.className = 'topo-usuario-texto';
    textoUsuario.appendChild(nomeEl);
    textoUsuario.appendChild(cargoEl);

    var usuario = document.createElement('div');
    usuario.className = 'topo-usuario';
    usuario.appendChild(avatar);
    usuario.appendChild(textoUsuario);

    var chevron = C.icone('chevron-baixo', 14);
    if (chevron) usuario.appendChild(chevron);

    // --- botao sair ---------------------------------------------------------
    var sair = document.createElement('button');
    sair.type = 'button';
    sair.className = 'botao botao-secundario';
    var iconeSair = C.icone('sair', 15);
    if (iconeSair) sair.appendChild(iconeSair);
    var textoSair = document.createElement('span');
    textoSair.textContent = 'Sair';
    sair.appendChild(textoSair);
    sair.addEventListener('click', function () {
      pararTopo();
      apagarSessaoAdmin();
      if (Roteador && typeof Roteador.ir === 'function') {
        Roteador.ir('login');
      }
    });

    host.appendChild(pilula);
    host.appendChild(divisor);
    host.appendChild(usuario);
    host.appendChild(sair);
  }

  // ==========================================================================
  // RODAPE
  // ==========================================================================

  function atualizarRodape() {
    var direita = document.getElementById('rodape-direita');
    if (!direita) return;
    var nome = 'inicio';
    try {
      var rota = Roteador.lerRota();
      nome = rota && rota.nome ? rota.nome : 'inicio';
    } catch (e) {
      /* roteador sem lerRota: mantem o padrao */
    }
    direita.textContent = ROTULOS[nome] || ROTULO_PADRAO;
  }

  function prepararRodape() {
    var esquerda = document.getElementById('rodape-esquerda');
    if (esquerda) esquerda.textContent = 'Controle de Ponto';
    atualizarRodape();
  }

  function diagnosticarTelaVazia() {
    if (carregadas.length > 0) return false;
    var container = document.getElementById('conteudo');
    if (!container) return false;
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }
    var caixa = document.createElement('div');
    caixa.className = 'aviso aviso-erro';
    var titulo = document.createElement('span');
    titulo.className = 'aviso-titulo';
    titulo.textContent = 'Nenhuma tela carregou';
    caixa.appendChild(titulo);
    caixa.appendChild(document.createTextNode(
      'O frontend carregou, mas os scripts das telas nao estao no index.html. ' +
      'Confira a ordem das tags <script>: as telas devem vir antes de app.js.'
    ));
    container.appendChild(caixa);
    return true;
  }

  document.addEventListener('DOMContentLoaded', function () {
    prepararRodape();
    montarTopo();
    if (diagnosticarTelaVazia()) return;
    global.addEventListener('hashchange', function () {
      atualizarRodape();
      montarTopo();
    });
    Roteador.iniciar('login');
  });
})(window);