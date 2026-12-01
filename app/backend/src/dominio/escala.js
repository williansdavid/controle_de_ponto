// ============================================================================
// Resolucao de escala por colaborador e data
//
// Regras de precedencia (da mais forte para a mais fraca):
//   1. Excecao pontual: data_especifica = data consultada
//   2. Vigencia semanal: dia_semana da data, dentro da vigencia
//
// Se nenhuma casar, o colaborador NAO tem escala naquele dia.
// Isso nao e erro: significa dia nao programado de trabalho, que a Etapa 5
// (triagem) vai classificar como folga nao programada.
//
// Vigencia: um registro e valido quando
//   data >= vigencia_inicio  E  (vigencia_fim IS NULL OU data <= vigencia_fim)
//
// ---------------------------------------------------------------------------
// CORRECAO DA ETAPA 8.5 (06/11/2026) — SCHEMA REAL
//
// A primeira versao de criar() foi escrita sem ler 001_schema.sql e errou em
// dois pontos que o banco recusou:
//
// 1. COLUNA tipo. O schema so aceita 'trabalho' ou 'folga':
//      tipo TEXT NOT NULL DEFAULT 'trabalho' CHECK (tipo IN ('trabalho','folga'))
//    Eu gravava 'excecao' ou 'vigencia', inventados a partir do campo que
//    formatar() devolve. A distincao excecao-vs-vigencia ja e feita por
//    data_especifica, nao por tipo. Agora tipo e sempre 'trabalho', salvo
//    quando o payload pedir 'folga'.
//
// 2. CHECK CRUZADO de dia_semana / data_especifica. O schema exige UM dos
//    dois, nunca ambos:
//      CHECK ((dia_semana IS NOT NULL AND data_especifica IS NULL)
//             OR (dia_semana IS NULL AND data_especifica IS NOT NULL))
//    Eu preenchia dia_semana sempre, inclusive em excecao pontual, o que
//    violaria o CHECK mesmo apos corrigir o tipo. Agora:
//      vigencia semanal -> dia_semana preenchido, data_especifica NULL
//      excecao pontual  -> data_especifica preenchida, dia_semana NULL
//
// CONSEQUENCIA NA LEITURA: buscarVigenciaSemanal filtra por dia_semana, e
// buscarExcecao filtra por data_especifica. Os dois continuam corretos com
// o novo formato, porque nunca dependem de os dois campos coexistirem.
//
// ---------------------------------------------------------------------------
// criar() e detectarSobreposicao() nasceram na Etapa 8.5.
//
// POR QUE A DETECCAO DE SOBREPOSICAO IMPORTA AQUI:
// A leitura (buscarVigenciaSemanal) usa ORDER BY vigencia_inicio DESC, id DESC
// e pega UMA. Se o banco tiver duas vigencias sobrepostas para o mesmo
// dia_semana, a resolucao escolhe a mais recente EM SILENCIO. O sistema nao
// reclama, o calculo usa a escala errada, e ninguem descobre ate o fechamento
// do mes. Por isso a validacao tem que estar na ESCRITA — e e a unica
// barreira, ja que a leitura precisa tolerar dado legado.
// ============================================================================

const NOME_DIA = [
  'domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado',
];

/** Formato de hora aceito nas quatro colunas de horario.               */
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Formato de data aceito nas colunas de vigencia.                     */
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Valores aceitos pelo CHECK da coluna tipo.                          */
const TIPOS_VALIDOS = ['trabalho', 'folga'];

/**
 * Dia da semana no padrao do schema: 0 = domingo ... 6 = sabado.
 * Date.getDay() ja usa exatamente essa convencao.
 */
function diaDaSemana(data) {
  const [ano, mes, dia] = String(data).split('-').map(Number);
  if (!ano || !mes || !dia) return null;
  // Construcao em UTC para nao sofrer deslocamento de fuso
  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
}

// ---------------------------------------------------------------- leitura

/**
 * Busca a excecao pontual para a data exata.
 */
function buscarExcecao(banco, colaboradorId, data) {
  return banco
    .prepare(
      `SELECT *
         FROM escala
        WHERE colaborador_id = ?
          AND data_especifica = ?
        ORDER BY id DESC
        LIMIT 1`
    )
    .get(colaboradorId, data) || null;
}

/**
 * Busca a vigencia semanal valida na data.
 */
function buscarVigenciaSemanal(banco, colaboradorId, data) {
  const dow = diaDaSemana(data);
  if (dow === null) return null;

  return banco
    .prepare(
      `SELECT *
         FROM escala
        WHERE colaborador_id = ?
          AND dia_semana = ?
          AND data_especifica IS NULL
          AND vigencia_inicio <= ?
          AND (vigencia_fim IS NULL OR vigencia_fim >= ?)
        ORDER BY vigencia_inicio DESC, id DESC
        LIMIT 1`
    )
    .get(colaboradorId, dow, data, data) || null;
}

/**
 * Resolve a escala de um colaborador numa data.
 * Retorna:
 *   { encontrada: false, motivo: 'sem_escala' }
 *   { encontrada: true, origem: 'excecao' | 'vigencia', escala: {...} }
 */
function resolver(banco, colaboradorId, data) {
  const excecao = buscarExcecao(banco, colaboradorId, data);
  if (excecao) {
    return { encontrada: true, origem: 'excecao', escala: excecao };
  }

  const vigencia = buscarVigenciaSemanal(banco, colaboradorId, data);
  if (vigencia) {
    return { encontrada: true, origem: 'vigencia', escala: vigencia };
  }

  return { encontrada: false, motivo: 'sem_escala' };
}

/**
 * Lista completa da escala de um colaborador, ordenada.
 * Usada para a tela administrativa.
 */
function listar(banco, colaboradorId) {
  return banco
    .prepare(
      `SELECT *
         FROM escala
        WHERE colaborador_id = ?
        ORDER BY
          CASE WHEN data_especifica IS NOT NULL THEN 0 ELSE 1 END,
          data_especifica,
          dia_semana,
          vigencia_inicio`
    )
    .all(colaboradorId);
}

/**
 * Formata a escala para resposta de API, sem colunas irrelevantes.
 */
function formatar(escala) {
  if (!escala) return null;
  return {
    id: escala.id,
    dia_semana: escala.dia_semana,
    data_especifica: escala.data_especifica,
    hora_entrada: escala.hora_entrada,
    hora_saida_almoco: escala.hora_saida_almoco,
    hora_retorno_almoco: escala.hora_retorno_almoco,
    hora_saida: escala.hora_saida,
    carga_liquida_min: escala.carga_liquida_min,
    intervalo_min: escala.intervalo_min,
    tipo: escala.tipo,
    vigencia_inicio: escala.vigencia_inicio,
    vigencia_fim: escala.vigencia_fim,
  };
}

// ------------------------------------------------------------- sobreposicao

/**
 * Converte 'HH:MM' em minutos desde a meia-noite.
 */
function minutosDe(horario) {
  if (typeof horario !== 'string') return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(horario.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Dois intervalos de vigencia se cruzam?
 * b1 ou b2 nulos significam "sem fim" (infinito).
 */
function intervalosSeCruzam(inicioA, fimA, inicioB, fimB) {
  const a1 = inicioA || '0000-00-00';
  const b1 = inicioB || '0000-00-00';
  const a2 = fimA || '9999-99-99';
  const b2 = fimB || '9999-99-99';

  return a1 <= b2 && b1 <= a2;
}

/**
 * Procura vigencia que se sobrepoe a uma pretendida.
 *
 * Criterio de colisao:
 *   - excecao pontual colide com outra excecao da MESMA data
 *   - vigencia semanal colide com outra vigencia do MESMO dia_semana
 *   - excecao NAO colide com vigencia semanal: sao niveis diferentes e a
 *     precedencia resolve (excecao vence). Isso e intencional e reflete
 *     resolver().
 *
 * Devolve o registro em conflito ou null.
 */
function detectarSobreposicao(banco, colaboradorId, pretendida) {
  const p = pretendida || {};

  if (p.data_especifica) {
    // Excecao pontual: conflita com outra excecao da mesma data
    const conflito = banco
      .prepare(
        `SELECT *
           FROM escala
          WHERE colaborador_id = ?
            AND data_especifica = ?`
      )
      .get(colaboradorId, p.data_especifica);

    return conflito || null;
  }

  // Vigencia semanal: conflita com outra do mesmo dia_semana cujo intervalo cruza
  const candidatos = banco
    .prepare(
      `SELECT *
         FROM escala
        WHERE colaborador_id = ?
          AND dia_semana = ?
          AND data_especifica IS NULL`
    )
    .all(colaboradorId, p.dia_semana);

  for (const c of candidatos) {
    if (intervalosSeCruzam(p.vigencia_inicio, p.vigencia_fim || null,
                           c.vigencia_inicio, c.vigencia_fim || null)) {
      return c;
    }
  }

  return null;
}

// ----------------------------------------------------------------- escrita

/**
 * Cria uma vigencia de escala.
 *
 * Duas formas, mutuamente exclusivas (CHECK do schema):
 *   A) Vigencia semanal: dia_semana (0-6) + vigencia_inicio [+ vigencia_fim]
 *   B) Excecao pontual:  data_especifica (YYYY-MM-DD)
 *
 * Em (B) o dia_semana e gravado como NULL — o schema recusa os dois
 * preenchidos, e a leitura nao depende dele (buscarExcecao filtra por data).
 *
 * tipo e 'trabalho' por padrao. 'folga' e aceito quando vem no payload, e
 * nesse caso os horarios sao dispensados, conforme o CHECK do schema.
 *
 * Retorna { ok: true, escala } ou
 *         { ok: false, codigo, mensagem, conflito? }.
 *
 * Codigos: DADOS_INVALIDOS, VIGENCIA_SOBREPOSTA, NAO_ENCONTRADO.
 */
function criar(banco, colaboradorId, dados) {
  const e = dados || {};

  // ---- tipo (CHECK do schema: 'trabalho' ou 'folga') ----
  const tipo = e.tipo === undefined || e.tipo === null
    ? 'trabalho'
    : String(e.tipo).trim().toLowerCase();

  if (!TIPOS_VALIDOS.includes(tipo)) {
    return {
      ok: false,
      codigo: 'DADOS_INVALIDOS',
      mensagem: "O tipo da escala deve ser 'trabalho' ou 'folga'.",
    };
  }

  // ---- forma: excecao pontual OU vigencia semanal (nunca os dois) ----
  const temData = typeof e.data_especifica === 'string' &&
    e.data_especifica.trim().length > 0;

  let dia_semana = null;
  let data_especifica = null;
  let vigencia_inicio;
  let vigencia_fim = null;

  if (temData) {
    // ---- Forma B: excecao pontual ----
    data_especifica = e.data_especifica.trim();

    if (!RE_DATA.test(data_especifica)) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: 'A data especifica deve estar em YYYY-MM-DD.',
      };
    }

    // dia_semana fica NULL: o CHECK do schema exige exatamente um dos dois.
    dia_semana = null;

    // Na excecao pontual a vigencia e a propria data.
    vigencia_inicio = data_especifica;
    vigencia_fim = data_especifica;
  } else {
    // ---- Forma A: vigencia semanal ----
    const dow = Number(e.dia_semana);

    if (!Number.isInteger(dow) || dow < 0 || dow > 6) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: 'Informe a data especifica ou o dia da semana (0 a 6).',
      };
    }

    dia_semana = dow;
    data_especifica = null;

    vigencia_inicio = e.vigencia_inicio ? String(e.vigencia_inicio).trim() : null;

    if (!vigencia_inicio || !RE_DATA.test(vigencia_inicio)) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: 'Informe a data de inicio da vigencia em YYYY-MM-DD.',
      };
    }

    vigencia_fim = e.vigencia_fim ? String(e.vigencia_fim).trim() : null;

    if (vigencia_fim && !RE_DATA.test(vigencia_fim)) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: 'A data de fim da vigencia deve estar em YYYY-MM-DD.',
      };
    }

    if (vigencia_fim && vigencia_fim < vigencia_inicio) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: 'A data de fim nao pode ser anterior a data de inicio.',
      };
    }
  }

  // ---- sobreposicao ----
  const pretendida = { dia_semana, data_especifica, vigencia_inicio, vigencia_fim };
  const conflito = detectarSobreposicao(banco, colaboradorId, pretendida);

  if (conflito) {
    return {
      ok: false,
      codigo: 'VIGENCIA_SOBREPOSTA',
      mensagem: 'Ja existe uma vigencia que cobre este periodo para o mesmo dia.',
      conflito: formatar(conflito),
    };
  }

  // ---- horarios ----
  const campos = ['hora_entrada', 'hora_saida_almoco', 'hora_retorno_almoco', 'hora_saida'];
  const rotulos = {
    hora_entrada: 'hora de entrada',
    hora_saida_almoco: 'hora de saida para o almoco',
    hora_retorno_almoco: 'hora de retorno do almoco',
    hora_saida: 'hora de saida',
  };

  let entrada = null;
  let saidaAlmoco = null;
  let retornoAlmoco = null;
  let saida = null;
  let intervalo_min = null;
  let carga_liquida_min = null;

  if (tipo === 'folga') {
    // Folga dispensa horarios (CHECK do schema). Grava NULL nos quatro.
    for (const campo of campos) {
      if (e[campo] !== undefined && e[campo] !== null && e[campo] !== '') {
        // Aceita horario informado em folga, mas nao exige.
        const valor = String(e[campo]).trim();
        if (!RE_HORA.test(valor)) {
          return {
            ok: false,
            codigo: 'DADOS_INVALIDOS',
            mensagem: `A ${rotulos[campo]} deve estar no formato HH:MM.`,
          };
        }
      }
    }
  } else {
    // Trabalho exige os quatro horarios (CHECK do schema).
    for (const campo of campos) {
      const valor = e[campo];

      if (typeof valor !== 'string' || !RE_HORA.test(valor.trim())) {
        return {
          ok: false,
          codigo: 'DADOS_INVALIDOS',
          mensagem: `Informe a ${rotulos[campo]} no formato HH:MM.`,
        };
      }
    }

    entrada = minutosDe(e.hora_entrada);
    saidaAlmoco = minutosDe(e.hora_saida_almoco);
    retornoAlmoco = minutosDe(e.hora_retorno_almoco);
    saida = minutosDe(e.hora_saida);

    if (!(entrada < saidaAlmoco)) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: 'A saida para o almoco deve ser depois da entrada.',
      };
    }

    if (!(saidaAlmoco <= retornoAlmoco)) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: 'O retorno do almoco deve ser igual ou posterior a saida para o almoco.',
      };
    }

    if (!(retornoAlmoco < saida)) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: 'A saida deve ser depois do retorno do almoco.',
      };
    }

    intervalo_min = retornoAlmoco - saidaAlmoco;
    carga_liquida_min = (saida - entrada) - intervalo_min;
  }

  const valorOuNulo = (valor) => {
    if (tipo === 'folga') return null;
    return valor === undefined || valor === null ? null : String(valor).trim();
  };

  const resultado = banco
    .prepare(
      `INSERT INTO escala (
         colaborador_id, dia_semana, data_especifica,
         hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida,
         carga_liquida_min, intervalo_min, tipo,
         vigencia_inicio, vigencia_fim
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      colaboradorId,
      dia_semana,
      data_especifica,
      valorOuNulo(e.hora_entrada),
      valorOuNulo(e.hora_saida_almoco),
      valorOuNulo(e.hora_retorno_almoco),
      valorOuNulo(e.hora_saida),
      carga_liquida_min,
      intervalo_min,
      tipo,
      vigencia_inicio,
      vigencia_fim
    );

  const criada = banco
    .prepare('SELECT * FROM escala WHERE id = ?')
    .get(resultado.lastInsertRowid);

  return { ok: true, escala: formatar(criada) };
}

/**
 * Salva a SEMANA inteira de um colaborador (grade dos 7 dias).
 *
 * POR QUE EXISTE: a tela nova mostra os sete dias de uma vez, com uma caixa
 * "trabalha" por dia. Salvar dia a dia, pela rota antiga, colidiria com a
 * checagem de sobreposicao — cada POST cria uma vigencia e a segunda chamada
 * encontraria a primeira cruzando o mesmo periodo. Aqui a semana inteira e
 * aplicada numa transacao:
 *
 *   1. encerra (vigencia_fim = vespera do inicio) as vigencias semanais
 *      abertas daquele colaborador;
 *   2. grava os dias marcados como "trabalha";
 *   3. grava os dias marcados como "folga" — assim o sistema sabe que o
 *      sabado e folga, e nao que ninguem cadastrou nada.
 *
 * O historico NAO e apagado: a vigencia antiga continua existindo com data de
 * fim. Fechamento ja feito e espelho ja emitido dependem dela.
 *
 * Retorna { ok: true, dias: n } ou { ok: false, codigo, mensagem }.
 */
function salvarSemana(banco, colaboradorId, dados) {
  const d = dados || {};
  const dias = Array.isArray(d.dias) ? d.dias : null;

  if (!dias || dias.length === 0) {
    return { ok: false, codigo: 'DADOS_INVALIDOS', mensagem: 'Informe os dias da semana.' };
  }

  const inicio = typeof d.vigencia_inicio === 'string' ? d.vigencia_inicio.trim() : '';
  if (!RE_DATA.test(inicio)) {
    return { ok: false, codigo: 'DADOS_INVALIDOS', mensagem: 'Informe a data de inicio da vigencia (YYYY-MM-DD).' };
  }

  // Valida TUDO antes de gravar qualquer coisa.
  const validados = [];
  for (const bruto of dias) {
    const dia = Number(bruto.dia_semana);
    if (!Number.isInteger(dia) || dia < 0 || dia > 6) {
      return { ok: false, codigo: 'DADOS_INVALIDOS', mensagem: 'Dia da semana invalido (0 a 6).' };
    }

    if (bruto.trabalha === false || bruto.tipo === 'folga') {
      validados.push({ dia_semana: dia, tipo: 'folga' });
      continue;
    }

    const horas = ['hora_entrada', 'hora_saida_almoco', 'hora_retorno_almoco', 'hora_saida'];
    for (const campo of horas) {
      if (typeof bruto[campo] !== 'string' || !RE_HORA.test(bruto[campo].trim())) {
        return {
          ok: false,
          codigo: 'DADOS_INVALIDOS',
          mensagem: `Dia ${NOME_DIA[dia]}: informe os quatro horarios no formato HH:MM.`,
        };
      }
    }

    const entrada = minutosDe(bruto.hora_entrada);
    const saidaAlmoco = minutosDe(bruto.hora_saida_almoco);
    const retornoAlmoco = minutosDe(bruto.hora_retorno_almoco);
    const saida = minutosDe(bruto.hora_saida);

    if (!(entrada < saidaAlmoco && saidaAlmoco <= retornoAlmoco && retornoAlmoco < saida)) {
      return {
        ok: false,
        codigo: 'DADOS_INVALIDOS',
        mensagem: `Dia ${NOME_DIA[dia]}: os horarios devem seguir entrada < saida almoco <= retorno <= saida.`,
      };
    }

    validados.push({
      dia_semana: dia,
      tipo: 'trabalho',
      hora_entrada: bruto.hora_entrada.trim(),
      hora_saida_almoco: bruto.hora_saida_almoco.trim(),
      hora_retorno_almoco: bruto.hora_retorno_almoco.trim(),
      hora_saida: bruto.hora_saida.trim(),
      intervalo_min: retornoAlmoco - saidaAlmoco,
      carga_liquida_min: (saida - entrada) - (retornoAlmoco - saidaAlmoco),
    });
  }

  // Vespera do inicio, para encerrar a vigencia anterior sem deixar buraco.
  const vespera = (function () {
    const [a, m, dia] = inicio.split('-').map(Number);
    const d = new Date(Date.UTC(a, m - 1, dia));
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  })();

  banco.exec('BEGIN');
  try {
    // Encerra as vigencias semanais abertas que comecaram antes desta.
    banco.prepare(
      `UPDATE escala
          SET vigencia_fim = ?
        WHERE colaborador_id = ?
          AND data_especifica IS NULL
          AND vigencia_fim IS NULL
          AND vigencia_inicio < ?`
    ).run(vespera, colaboradorId, inicio);

    // Remove vigencias que COMECAM exatamente neste dia: estao sendo
    // substituidas pela grade nova (nao ha historico a preservar, o dia nem
    // comecou).
    banco.prepare(
      `DELETE FROM escala
        WHERE colaborador_id = ?
          AND data_especifica IS NULL
          AND vigencia_inicio = ?`
    ).run(colaboradorId, inicio);

    const inserir = banco.prepare(
      `INSERT INTO escala (
         colaborador_id, dia_semana, data_especifica,
         hora_entrada, hora_saida_almoco, hora_retorno_almoco, hora_saida,
         carga_liquida_min, intervalo_min, tipo,
         vigencia_inicio, vigencia_fim
       ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    );

    for (const v of validados) {
      inserir.run(
        colaboradorId, v.dia_semana,
        v.hora_entrada || null, v.hora_saida_almoco || null,
        v.hora_retorno_almoco || null, v.hora_saida || null,
        v.carga_liquida_min === undefined ? null : v.carga_liquida_min,
        v.intervalo_min === undefined ? null : v.intervalo_min,
        v.tipo, inicio
      );
    }

    banco.exec('COMMIT');
  } catch (erro) {
    banco.exec('ROLLBACK');
    return { ok: false, codigo: 'ERRO_INTERNO', mensagem: 'Falha ao gravar a semana: ' + erro.message };
  }

  return { ok: true, dias: validados.length, vigencia_inicio: inicio };
}

module.exports = {
  diaDaSemana,
  resolver,
  listar,
  formatar,
  criar,
  salvarSemana,
  detectarSobreposicao,
  NOME_DIA,
  RE_HORA,
  RE_DATA,
  TIPOS_VALIDOS,
};