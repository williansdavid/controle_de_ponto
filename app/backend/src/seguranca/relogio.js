// ============================================================================
// Verificacao de relogio contra servidor NTP
//
// Politica decidida em 05/11/2026 (roadmap v2.0):
//   - deriva <= 5 min  -> marcacao permitida
//   - deriva >  5 min  -> marcacao BLOQUEADA com 409 RELOGIO_DIVERGENTE
//
// Destravamento AUTOMATICO: corrigido o relogio, a proxima verificacao
// passa sozinha. Nao ha estado persistente nem comando de destravar.
//
// Consulta NTP em UDP puro (RFC 4330, modo cliente SNTP), sem dependencia.
//
// PONTO DE INJECAO (definirReferenciaParaTeste):
//   - recusa quando NODE_ENV=production
//   - expira sozinho em TETO_INJECAO_MS, para nao deixar o servidor
//     permitindo marcacao com horario forjado se o teste morrer no meio
//   - usado apenas por /api/ponto/_teste/relogio, que tambem nao existe
//     em producao
// ============================================================================

const dgram = require('node:dgram');

const TOLERANCIA_SEGUNDOS = 300;
const TIMEOUT_NTP_MS = 1500;
const CACHE_MS = 15000;

// Tempo maximo que uma injecao sobrevive. Depois disso o modulo volta
// sozinho ao comportamento real.
const TETO_INJECAO_MS = 30000;

const SERVIDORES = [
  'a.ntp.br',
  'b.ntp.br',
  'pool.ntp.org',
];

const DELTA_EPOCH_SEGUNDOS = 2208988800;

let cache = {
  instante: 0,
  resultado: null,
};

// Injeção de referência. null = comportamento real.
let injecao = {
  ms: null,
  expiraEm: 0,
};

/**
 * Converte SEGUNDOS NTP (desde 1900) para Date.
 */
function segundosNtpParaDate(segundosNtp) {
  const msUnix = (segundosNtp - DELTA_EPOCH_SEGUNDOS) * 1000;
  return new Date(msUnix);
}

/**
 * Formata Date em texto local legivel.
 */
function formatarDataHora(data) {
  if (!(data instanceof Date) || Number.isNaN(data.getTime())) return null;
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  const hh = String(data.getHours()).padStart(2, '0');
  const mm = String(data.getMinutes()).padStart(2, '0');
  const ss = String(data.getSeconds()).padStart(2, '0');
  return `${ano}-${mes}-${dia} ${hh}:${mm}:${ss}`;
}

/**
 * Devolve a referencia injetada, se ainda valida. Senao null.
 */
function referenciaInjetada() {
  if (injecao.ms === null) return null;
  if (Date.now() > injecao.expiraEm) {
    injecao = { ms: null, expiraEm: 0 };
    return null;
  }
  return injecao.ms;
}

/**
 * Forca a referencia de horario oficial, para teste.
 * Recusa em producao. Expira sozinha apos TETO_INJECAO_MS.
 */
function definirReferenciaParaTeste(ms, ttlMs = TETO_INJECAO_MS) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Injecao de referencia de relogio nao permitida em producao.');
  }
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    throw new Error('Referencia de teste deve ser um timestamp em ms.');
  }
  const ttl = Math.min(Math.max(Number(ttlMs) || TETO_INJECAO_MS, 1000), TETO_INJECAO_MS);
  injecao = { ms, expiraEm: Date.now() + ttl };
  cache = { instante: 0, resultado: null };
  return { expiraEm: injecao.expiraEm, ttlMs: ttl };
}

/**
 * Remove a injecao.
 */
function limparReferenciaParaTeste() {
  injecao = { ms: null, expiraEm: 0 };
  cache = { instante: 0, resultado: null };
}

/**
 * Estado atual da injecao. Usado pela rota de teste e pelo diagnostico.
 */
function estadoInjecao() {
  const ms = referenciaInjetada();
  return {
    ativa: ms !== null,
    ms,
    expiraEm: ms !== null ? injecao.expiraEm : null,
  };
}

/**
 * Consulta um servidor NTP via UDP.
 */
function consultarNtp(servidor) {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const pacote = Buffer.alloc(48);
    pacote[0] = 0x1b;

    let respondido = false;
    const inicio = Date.now();

    const finalizar = (resultado) => {
      if (respondido) return;
      respondido = true;
      try { socket.close(); } catch (_) { /* ja fechado */ }
      resolve(resultado);
    };

    const temporizador = setTimeout(() => {
      finalizar({ ok: false, motivo: 'timeout', servidor });
    }, TIMEOUT_NTP_MS);
    temporizador.unref();

    socket.on('error', (erro) => {
      clearTimeout(temporizador);
      finalizar({ ok: false, motivo: 'erro_socket: ' + erro.message, servidor });
    });

    socket.on('message', (mensagem) => {
      clearTimeout(temporizador);

      if (mensagem.length < 48) {
        finalizar({ ok: false, motivo: 'resposta_curta', servidor });
        return;
      }

      const segundos = mensagem.readUInt32BE(40);
      const fracao = mensagem.readUInt32BE(44);
      const segundosComFracao = segundos + fracao / 0x100000000;
      const ntpDate = segundosNtpParaDate(segundosComFracao);

      finalizar({
        ok: true,
        msRemoto: ntpDate.getTime(),
        ntpDate,
        servidor,
        latenciaMs: Date.now() - inicio,
      });
    });

    socket.send(pacote, 0, pacote.length, 123, servidor, (erro) => {
      if (erro) {
        clearTimeout(temporizador);
        finalizar({ ok: false, motivo: 'envio: ' + erro.message, servidor });
      }
    });
  });
}

/**
 * Verifica o relogio.
 */
async function verificar(toleranciaSegundos = TOLERANCIA_SEGUNDOS) {
  const agora = Date.now();

  const msInjetado = referenciaInjetada();
  if (msInjetado !== null) {
    const derivaSegundos = Math.round((agora - msInjetado) / 1000);
    const permite = Math.abs(derivaSegundos) <= toleranciaSegundos;

    return {
      permite,
      derivaSegundos,
      toleranciaSegundos,
      fonte: 'injecao_teste',
      servidor: null,
      instanteConsultado: agora,
      latenciaMs: 0,
      horarioNtp: formatarDataHora(new Date(msInjetado)),
      horarioServidor: formatarDataHora(new Date(agora)),
      motivo: permite ? null : 'deriva_acima_da_tolerancia',
    };
  }

  if (cache.resultado && agora - cache.instante < CACHE_MS) {
    const r = cache.resultado;
    const deriva = r.derivaSegundos === null
      ? null
      : r.derivaSegundos + Math.round((agora - r.instanteConsultado) / 1000);

    return {
      ...r,
      derivaSegundos: deriva,
      fonte: 'cache',
      permite: deriva === null ? true : Math.abs(deriva) <= r.toleranciaSegundos,
      horarioNtp: deriva === null
        ? null
        : formatarDataHora(new Date(agora - deriva * 1000)),
      horarioServidor: formatarDataHora(new Date(agora)),
    };
  }

  for (const servidor of SERVIDORES) {
    const resposta = await consultarNtp(servidor);

    if (resposta.ok) {
      const agoraLocal = Date.now();
      const derivaSegundos = Math.round((agoraLocal - resposta.msRemoto) / 1000);
      const permite = Math.abs(derivaSegundos) <= toleranciaSegundos;

      const resultado = {
        permite,
        derivaSegundos,
        toleranciaSegundos,
        fonte: 'ntp',
        servidor,
        instanteConsultado: agoraLocal,
        latenciaMs: resposta.latenciaMs,
        horarioNtp: formatarDataHora(resposta.ntpDate),
        horarioServidor: formatarDataHora(new Date(agoraLocal)),
        motivo: permite ? null : 'deriva_acima_da_tolerancia',
      };

      cache = { instante: agora, resultado };
      return resultado;
    }
  }

  const resultado = {
    permite: true,
    derivaSegundos: null,
    toleranciaSegundos,
    fonte: 'indisponivel',
    servidor: null,
    instanteConsultado: agora,
    latenciaMs: null,
    horarioNtp: null,
    horarioServidor: formatarDataHora(new Date(agora)),
    motivo: 'ntp_indisponivel',
  };

  cache = { instante: agora, resultado };
  return resultado;
}

/**
 * Forca nova consulta, ignorando o cache.
 */
async function verificarAgora(toleranciaSegundos = TOLERANCIA_SEGUNDOS) {
  cache = { instante: 0, resultado: null };
  return verificar(toleranciaSegundos);
}

/**
 * Limpa o cache.
 */
function limparCache() {
  cache = { instante: 0, resultado: null };
}

module.exports = {
  verificar,
  verificarAgora,
  limparCache,
  consultarNtp,
  segundosNtpParaDate,
  formatarDataHora,
  definirReferenciaParaTeste,
  limparReferenciaParaTeste,
  estadoInjecao,
  TOLERANCIA_SEGUNDOS,
  SERVIDORES,
  CACHE_MS,
  TETO_INJECAO_MS,
  DELTA_EPOCH_SEGUNDOS,
};