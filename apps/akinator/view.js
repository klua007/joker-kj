/**
 * apps/akinator/view.js — view-model + HTML/texto do Akinator.
 * Nenhuma regra de negócio mora aqui.
 */

'use strict';

const RichUI = require('../core/richUI');
const C = RichUI.components;

const ANSWERS = Object.freeze([
  { action: 'yes', label: '✅ Sim', text: 'sim', tone: 'good' },
  { action: 'no', label: '❌ Não', text: 'não', tone: 'bad' },
  { action: 'probably', label: '🤔 Provavelmente', text: 'provavelmente', tone: 'default' },
  { action: 'probably_not', label: '🌓 Provavelmente não', text: 'provavelmente não', tone: 'warn' },
  { action: 'idk', label: '❔ Não sei', text: 'não sei', tone: 'default' },
]);

function questionNumber(session) {
  const n = Number(session && session.engineStep);
  return Number.isFinite(n) ? Math.max(1, Math.floor(n) + 1) : Math.max(1, (session.answers || []).length + 1);
}

function progress(session) {
  const n = Number(session && session.progress);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
}

function questionView(session, prefix, actionId) {
  const qn = questionNumber(session);
  const pct = progress(session);
  const actions = ANSWERS.map((a) => ({
    ...a,
    kind: 'reply',
    id: actionId(a.action),
    description: a.text,
  }));

  if (qn > 1) {
    actions.push({
      kind: 'reply',
      id: actionId('back'),
      label: '↩️ Voltar',
      description: 'Voltar uma pergunta',
      text: 'voltar',
    });
  }
  actions.push({
    kind: 'reply',
    id: actionId('cancel'),
    label: '🛑 Encerrar',
    description: 'Cancelar esta partida',
    text: 'cancelar',
  });

  const body =
    C.gameCard({
      eyebrow: `PERGUNTA ${qn}`,
      title: 'Pense no personagem. Eu cuido do resto.',
      text: session.currentQuestion || 'Pergunta indisponível.',
      meta: [`Sessão ${String(session.sessionId).slice(-6)}`, `${qn}ª pergunta`],
    }) +
    C.progressBar(pct, 'Leitura da mente') +
    C.actionPreview(actions.slice(0, 5));

  const html = C.document({
    title: 'Akinator do Joker',
    headerHtml: C.header({
      icon: '🃏',
      eyebrow: 'JOKER RICH UI • GAME',
      title: 'AKINATOR DO JOKER',
      subtitle: 'HA HA HA... escolha uma resposta e não mude de ideia.',
    }),
    bodyHtml: body,
    footerHtml: C.footer({ context: 'game', command: 'akinator' }),
  });

  const fallbackText = [
    '🃏 *AKINATOR DO JOKER*',
    '',
    `*Pergunta ${qn}*`,
    session.currentQuestion || 'Pergunta indisponível.',
    '',
    `▸ Progresso: *${Math.round(pct)}%*`,
    '',
    `Responda pela lista ou use:`,
    `• ${prefix}akinator sim`,
    `• ${prefix}akinator nao`,
    `• ${prefix}akinator provavelmente`,
    `• ${prefix}akinator provavelmente-nao`,
    `• ${prefix}akinator nao-sei`,
    qn > 1 ? `• ${prefix}akinator voltar` : null,
    `• ${prefix}akinator sair`,
    '',
    '_♠ JOKER KJ_',
  ].filter(Boolean).join('\n');

  return {
    app: 'akinator',
    title: '🃏 Akinator do Joker',
    html,
    fallbackText,
    actionPrompt: `🃏 *Pergunta ${qn}*\n${session.currentQuestion || ''}\n\nEscolha uma resposta:`,
    footerText: '🃏 JOKER KJ • AKINATOR',
    buttonText: 'Responder',
    sectionTitle: `Pergunta ${qn}`,
    actions,
  };
}

function resultView(session, prefix, actionId) {
  const r = session.result || {};
  const qn = Math.max(1, Array.isArray(session.answers) ? session.answers.length : Number(session.engineStep || 0));
  // A API expõe 'progression', não uma probabilidade calibrada. Exibimos
  // explicitamente como estimativa visual, sem vendê-la como score estatístico.
  const confidence = progress(session);
  const actions = [
    {
      kind: 'reply',
      id: actionId('correct'),
      label: '✅ Acertou',
      description: 'Confirmar o palpite',
      text: 'acertou',
      tone: 'good',
    },
    {
      kind: 'reply',
      id: actionId('wrong'),
      label: '❌ Errou',
      description: 'Tentar continuar perguntando',
      text: 'errou',
      tone: 'bad',
    },
    {
      kind: 'reply',
      id: actionId('restart'),
      label: '🔄 Jogar novamente',
      description: 'Começar outra partida',
      text: 'jogar novamente',
    },
  ];

  const html = C.document({
    title: 'Palpite do Joker',
    headerHtml: C.header({
      icon: '🃏',
      eyebrow: 'JOKER RICH UI • RESULT',
      title: 'EU SEI QUEM É...',
      subtitle: 'HA HA HA... a carta está na mesa.',
    }),
    bodyHtml:
      C.resultCard({
        name: r.name || 'Desconhecido',
        description: r.description || 'Sem descrição disponível.',
        imageUrl: r.pictureUrl || '',
        confidence,
        confidenceLabel: 'Confiança estimada',
        questions: qn,
      }) + C.actionPreview(actions),
    footerHtml: C.footer({ context: 'game', command: 'akinator' }),
  });

  const fallbackText = [
    '🃏 *AKINATOR DO JOKER — MEU PALPITE*',
    '',
    `🎭 *${r.name || 'Desconhecido'}*`,
    r.description || 'Sem descrição disponível.',
    '',
    `♠ Confiança estimada: *${Math.round(confidence)}%*`,
    `♦ Perguntas: *${qn}*`,
    '',
    `Responda pela lista ou use:`,
    `• ${prefix}akinator acertou`,
    `• ${prefix}akinator errou`,
    `• ${prefix}akinator reiniciar`,
    '',
    '_🃏 JOKER KJ_',
  ].join('\n');

  return {
    app: 'akinator',
    title: '🃏 Palpite do Joker',
    html,
    fallbackText,
    actionPrompt: `🃏 Meu palpite é *${r.name || 'Desconhecido'}*. Acertei?`,
    footerText: '🃏 JOKER KJ • AKINATOR',
    buttonText: 'Responder',
    sectionTitle: 'Resultado',
    actions,
  };
}

function koView(prefix, restartId) {
  const html = C.document({
    title: 'Você venceu',
    headerHtml: C.header({ icon: '🃏', eyebrow: 'JOKER RICH UI • GAME', title: 'VOCÊ ME PEGOU...', subtitle: 'Dessa vez.' }),
    bodyHtml: C.confirmationCard({
      title: '🏳️ Eu desisto desta rodada.',
      text: 'Seu personagem escapou do meu baralho. Quer tentar de novo?'
    }),
    footerHtml: C.footer({ context: 'game', command: 'akinator' }),
  });
  return {
    app: 'akinator',
    title: '🃏 Akinator do Joker',
    html,
    fallbackText: `🃏 *VOCÊ VENCEU.*\nNão consegui adivinhar desta vez.\n\nUse *${prefix}akinator reiniciar* para jogar novamente.`,
    actionPrompt: '🃏 Quer outra rodada?',
    footerText: '🃏 JOKER KJ • AKINATOR',
    actions: [
      { kind: 'reply', id: restartId, label: '🔄 Jogar novamente', description: 'Começar outra partida', text: 'reiniciar' },
    ],
  };
}

function continueUnavailableView(prefix, restartId) {
  const html = C.document({
    title: 'Continuação indisponível',
    headerHtml: C.header({ icon: '🃏', eyebrow: 'JOKER RICH UI • ENGINE', title: 'ESSA CARTA TRAVOU', subtitle: 'O serviço externo recusou a continuação.' }),
    bodyHtml: C.errorState(
      'Não consegui continuar depois do palpite errado.',
      'A partida pode ser reiniciada sem derrubar o Joker.'
    ),
    footerHtml: C.footer({ context: 'game', command: 'akinator' }),
  });
  return {
    app: 'akinator',
    title: '🃏 Akinator do Joker',
    html,
    fallbackText: `⚠️ O serviço do Akinator bloqueou a continuação após o palpite errado.\nUse *${prefix}akinator reiniciar* para começar outra partida.`,
    actionPrompt: 'Começar uma nova rodada?',
    footerText: '🃏 JOKER KJ • AKINATOR',
    actions: [
      { kind: 'reply', id: restartId, label: '🔄 Jogar novamente', description: 'Começar outra partida', text: 'reiniciar' },
    ],
  };
}

module.exports = {
  ANSWERS,
  questionView,
  resultView,
  koView,
  continueUnavailableView,
};
