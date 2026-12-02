// ============================================================================
// Modal de correcao de horario — compartilhado entre Triagem e Batidas
//
// POR QUE VIROU MODULO (02/12/2026)
//
// A Triagem ja' tinha um modal bom: carrega o dia, mostra as quatro batidas,
// um campo de hora por batida, motivo obrigatorio, envio SEQUENCIAL e relato
// por batida quando alguma e' recusada. A tela nova de Batidas precisa
// exatamente disso — sem id nao ha correcao, e a tela existe para isso.
//
// Copiar 200 linhas para a segunda tela seria garantir que as duas divergem
// no dia em que uma for corrigida. O modal passa a viver aqui e as duas
// chamam; a Triagem mantem a assinatura antiga dela.
//
// ---------------------------------------------------------------------------
// O QUE ESTE MODULO NAO FAZ
//
// Nao escreve no banco por conta propria: usa Api.corrigirHorario, que ja'
// passa por POST /api/triagem/ajuste-horario. As travas de negocio — periodo
// fechado, dia ja' decidido, ordem do ciclo, cadeia de hash — continuam todas
// no servidor. A tela so' mostra o recado.
// ============================================================================
(function (global) {
  'use strict';

  var C = global.Componentes;
  var Api = global.Api;

  var ROTULOS = {
    entrada: 'Entrada',
    saida_almoco: 'Saída almoço',
    retorno_almoco: 'Retorno almoço',
    saida: 'Saída',
  };

  function rotulo(tipo) {
    return ROTULOS[tipo] || tipo;
  }

  /**
   * Abre o modal de correcao.
   *
   * @param {object} opcoes
   *   colaboradorId  obrigatorio
   *   data           YYYY-MM-DD, obrigatorio
   *   nome           nome para o titulo (opcional)
   *   marcacaoId     id a destacar (opcional)
   *   token, idAdmin sessao administrativa
   *   aoSalvar       chamada depois de gravar, para recarregar a tela
   *
   * @returns {Promise<boolean>} true se alguma correcao foi gravada
   */
  async function abrir(opcoes) {
    var o = opcoes || {};

    if (!o.colaboradorId || !o.data) {
      C.toast('Não foi possível identificar o colaborador e o dia.', 'erro');
      return false;
    }

    var fundo = document.getElementById('modal-fundo');
    var tituloEl = document.getElementById('modal-titulo');
    var corpoEl = document.getElementById('modal-corpo');
    var acoesEl = document.getElementById('modal-acoes');
    if (!fundo) return false;

    tituloEl.textContent = 'Corrigir horário' +
      (o.nome ? ' de ' + o.nome : '') + ' em ' + C.dataBr(o.data);

    var corpoModal = C.el('div');
    corpoModal.appendChild(C.carregando('Carregando as batidas do dia.'));
    C.limpar(corpoEl);
    corpoEl.appendChild(corpoModal);

    C.limpar(acoesEl);
    var fechar = C.el('button', {
      classe: 'botao botao-secundario',
      type: 'button',
      texto: 'Fechar',
    });
    fechar.addEventListener('click', function () { C.fecharModal(false); });
    acoesEl.appendChild(fechar);

    fundo.hidden = false;

    // --- busca o dia -----------------------------------------------------
    var dia = null;
    try {
      dia = await Api.calculoDia(o.colaboradorId, o.data, o.token);
    } catch (e) {
      C.limpar(corpoModal);
      corpoModal.appendChild(C.aviso(
        'erro',
        'Não foi possível carregar o dia',
        e.mensagem || 'Falha ao consultar as batidas.'
      ));
      return false;
    }

    var marcacoes = (dia && Array.isArray(dia.marcacoes)) ? dia.marcacoes : [];

    // O dia ja' decidido prevalece sobre o calculo, e o servidor recusa a
    // correcao. Melhor dizer agora do que deixar a pessoa digitar 4 horarios
    // para receber DIA_JA_DECIDIDO no fim.
    if (dia && dia.status_dia) {
      C.limpar(corpoModal);
      corpoModal.appendChild(C.aviso(
        'alerta',
        'Este dia já tem decisão registrada',
        'A decisão (' + dia.status_dia.status + ') prevalece sobre os horários. ' +
        'Reverta a decisão na Triagem antes de corrigir a batida.'
      ));
      return false;
    }

    if (marcacoes.length === 0) {
      C.limpar(corpoModal);
      corpoModal.appendChild(C.aviso(
        'alerta',
        'Nenhuma batida registrada neste dia',
        'Não há horário a corrigir. Se a batida não existe, use "Lançar batida".'
      ));
      return false;
    }

    // --- formulario ------------------------------------------------------
    C.limpar(corpoModal);

    var explicacao = C.el('p', { classe: 'modal-explicacao' }, [
      'A correção muda o horário usado no cálculo e no espelho. ' +
      'O horário original continua gravado na auditoria.',
    ]);
    corpoModal.appendChild(explicacao);

    var lista = C.el('div', { classe: 'correcao-lista' });
    var campos = [];
    var erroGeral = C.el('div');

    marcacoes.forEach(function (m) {
      var original = m.horario_vigente || m.horario_servidor || '';
      var campo = C.el('input', {
        type: 'time',
        classe: 'campo-hora',
        value: original,
        id: 'cor-' + m.id,
      });

      var linha = C.el('div', { classe: 'correcao-linha' }, [
        C.el('label', { for: 'cor-' + m.id, classe: 'correcao-rotulo', texto: rotulo(m.tipo) }),
        campo,
        m.ajustado
          ? C.el('span', { classe: 'correcao-marcado', texto: 'já corrigido' })
          : C.el('span', { classe: 'correcao-marcado', texto: '' }),
      ]);

      lista.appendChild(linha);
      campos.push({ marcacao: m, campo: campo, original: original });
    });
    corpoModal.appendChild(lista);

    var rotuloMotivo = C.el('label', { for: 'cor-motivo', texto: 'Motivo (obrigatório)' });
    var campoMotivo = C.el('textarea', {
      id: 'cor-motivo',
      rows: 2,
      placeholder: 'Ex.: a colaboradora registrou a entrada às 08h10, não às 13h34.',
    });
    corpoModal.appendChild(rotuloMotivo);
    corpoModal.appendChild(campoMotivo);
    corpoModal.appendChild(erroGeral);

    // Foco: a batida destacada, ou a primeira.
    if (o.marcacaoId) {
      var alvo = campos.filter(function (c) { return c.marcacao.id === o.marcacaoId; })[0];
      if (alvo) alvo.campo.focus();
    } else {
      campos[0].campo.focus();
    }

    // --- acoes -----------------------------------------------------------
    C.limpar(acoesEl);
    var cancelar = C.el('button', {
      classe: 'botao botao-secundario',
      type: 'button',
      texto: 'Cancelar',
    });
    cancelar.addEventListener('click', function () { C.fecharModal(false); });

    var salvar = C.el('button', {
      classe: 'botao',
      type: 'button',
      texto: 'Salvar correções',
    });

    var enviando = false;

    salvar.addEventListener('click', async function () {
      if (enviando) return;
      C.limpar(erroGeral);

      var motivo = String(campoMotivo.value || '').trim();

      var alteradas = campos.filter(function (c) {
        return c.campo.value && c.campo.value !== c.original;
      });

      if (alteradas.length === 0) {
        erroGeral.appendChild(C.aviso(
          'alerta',
          'Nenhum horário alterado',
          'Ajuste pelo menos um horário para salvar. Se o dia está certo, feche esta janela.'
        ));
        return;
      }

      if (motivo.length === 0) {
        campoMotivo.setAttribute('aria-invalid', 'true');
        erroGeral.appendChild(C.aviso(
          'erro',
          'Motivo obrigatório',
          'A correção exige motivo: ele fica na auditoria com o seu nome e aparece no espelho.'
        ));
        campoMotivo.focus();
        return;
      }
      campoMotivo.removeAttribute('aria-invalid');

      enviando = true;
      salvar.disabled = true;
      salvar.textContent = 'Salvando...';

      var ok = 0;
      var problemas = [];

      // SEQUENCIAL de proposito: cada correcao grava um elo na cadeia e
      // revalida a ordem do ciclo. Em paralelo, a segunda compararia com o
      // estado anterior a primeira e recusaria uma correcao valida.
      for (var i = 0; i < alteradas.length; i++) {
        var item = alteradas[i];
        try {
          await Api.corrigirHorario(item.marcacao.id, item.campo.value, motivo, o.idAdmin, o.token);
          ok++;
        } catch (e) {
          problemas.push({
            tipo: item.marcacao.tipo,
            horario: item.campo.value,
            codigo: e.codigo || null,
            mensagem: e.mensagem || 'Falha ao corrigir.',
          });
        }
      }

      enviando = false;
      salvar.disabled = false;
      salvar.textContent = 'Salvar correções';

      if (problemas.length === 0) {
        C.fecharModal(true);
        C.toast(ok === 1 ? 'Horário corrigido.' : ok + ' horários corrigidos.', 'sucesso');
        if (typeof o.aoSalvar === 'function') await o.aoSalvar();
        return;
      }

      C.limpar(erroGeral);
      if (ok > 0) {
        erroGeral.appendChild(C.aviso(
          'alerta',
          ok + ' corrigido(s), ' + problemas.length + ' recusado(s)',
          'As correções aceitas já foram gravadas. Ajuste as demais abaixo e salve de novo.'
        ));
      }

      problemas.forEach(function (pb) {
        var mensagem = pb.mensagem;
        if (pb.codigo === 'ORDEM_INVALIDA') {
          mensagem = 'O horário ' + pb.horario + ' deixaria a ' +
            rotulo(pb.tipo).toLowerCase() + ' fora da ordem do ciclo. ' +
            'A sequência do dia precisa ser crescente: entrada, saída almoço, ' +
            'retorno almoço, saída.';
        } else if (pb.codigo === 'DIA_JA_DECIDIDO') {
          mensagem = 'O dia já tem decisão registrada e ela prevalece. ' +
            'Reverta a decisão antes de corrigir o horário.';
        } else if (pb.codigo === 'PERIODO_FECHADO') {
          mensagem = 'O mês está fechado. Reabra o período antes de corrigir horários.';
        } else if (pb.codigo === 'MARCACAO_CANCELADA') {
          mensagem = 'A batida foi cancelada e não pode ser corrigida. ' +
            'Lance a batida novamente se ela deve existir.';
        } else if (pb.codigo === 'HORA_INVALIDA') {
          mensagem = 'O horário informado é inválido.';
        }
        erroGeral.appendChild(C.aviso(
          'erro',
          rotulo(pb.tipo) + ': ' + (pb.codigo || 'falha'),
          mensagem
        ));
      });

      if (typeof o.aoSalvar === 'function') await o.aoSalvar();
    });

    acoesEl.appendChild(cancelar);
    acoesEl.appendChild(salvar);

    return new Promise(function (resolve) {
      // A tela que abriu nao precisa esperar: quem chama recebe pelo aoSalvar.
      resolve(true);
    });
  }

  global.CorrecaoHorario = { abrir: abrir, rotulo: rotulo, ROTULOS: ROTULOS };
})(window);
