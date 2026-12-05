/**
 * apps/akinator/game.js — orquestração do Akinator do Joker.
 *
 * O estado fica em apps/core/sessions; a UI em view.js; a engine externa em
 * engine.js. Este módulo não registra listeners do socket.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const logger = require('../../utils/logger').child('akinator');
const { withLock } = require('../../utils/keyedMutex');
const sessions = require('../core/sessions');
const runtime = require('../core/runtime');
const RichUI = require('../core/richUI');
const engine = require('./engine');
const view = require('./view');

const APP = 'akinator';
const START_RATE_MS = 2500;
const COVER_PATH = path.join(__dirname, '../../assets/akinator/joker-akinator.jpg');

function coverEnabled() {
  const raw = String(process.env.AKINATOR_COVER == null ? '' : process.env.AKINATOR_COVER)
    .trim()
    .toLowerCase();
  if (!raw) return true;
  return !['0', 'false', 'off', 'no', 'nao', 'não'].includes(raw);
}

async function sendCover(ctx) {
  if (!coverEnabled() || typeof ctx.sendImage !== 'function' || !fs.existsSync(COVER_PATH)) return false;
  try {
    await ctx.sendImage(
      COVER_PATH,
      '🃏 *AKINATOR DO JOKER*\nPense em um personagem. Eu faço as perguntas. HA HA HA...',
      { promo: false }
    );
    return true;
  } catch (err) {
    logger.warn({ err: err && err.message }, '[AKINATOR] capa indisponível; seguindo sem imagem');
    return false;
  }
}

function normalizeText(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function commandAction(value, status = 'active') {
  const t = normalizeText(value);
  if (!t) return null;

  if (['sair', 'cancelar', 'cancel', 'parar', 'encerrar'].includes(t)) return 'cancel';
  if (['reiniciar', 'restart', 'novo', 'nova', 'jogar novamente', 'de novo'].includes(t)) return 'restart';
  if (['voltar', 'back', 'anterior'].includes(t)) return 'back';

  if (status === 'guess') {
    if (['sim', 's', 'acertou', 'certo', 'correto', '1'].includes(t)) return 'correct';
    if (['nao', 'n', 'errou', 'errado', '2'].includes(t)) return 'wrong';
    return null;
  }

  if (status !== 'active') return null;

  if (['sim', 's', 'yes', '1'].includes(t)) return 'yes';
  if (['nao', 'n', 'no', '2'].includes(t)) return 'no';
  if (['provavelmente', 'provavelmente sim', 'talvez sim', '3'].includes(t)) return 'probably';
  if (['provavelmente nao', 'talvez nao', '4'].includes(t)) return 'probably_not';
  if (['nao sei', 'n sei', 'sei la', 'idk', '5'].includes(t)) return 'idk';
  return null;
}

function startRateKey(ctx) {
  const actor = sessions.identitiesFromContext(ctx)[0] || ctx.sender || 'unknown';
  return `akinator:start:${ctx.remoteJid}:${actor}`;
}

function syncFromEngine(session, snap) {
  session.engineStep = Math.max(0, Number(snap.step) || 0);
  session.progress = Math.max(0, Math.min(100, Number(snap.progression) || 0));
  session.currentQuestion = String(snap.question || '');
  session.result = snap.result || null;
  session.questionId = `q_${session.revision}_${session.engineStep}`;
  session.status = snap.won ? 'guess' : snap.ko ? 'finished' : 'active';
  sessions.touch(session);
  return session;
}

function currentView(session, prefix) {
  const id = (action) => runtime.actionId(session, action);
  if (session.status === 'guess') return view.resultView(session, prefix, id);
  if (session.status === 'continue_unavailable') return view.continueUnavailableView(prefix, id('restart'));
  if (session.status === 'finished') return view.koView(prefix, id('restart'));
  return view.questionView(session, prefix, id);
}

async function render(ctx, session) {
  const payload = currentView(session, ctx.prefix || ',');
  const result = await RichUI.send(ctx, payload);

  if (session.status === 'active') {
    logger.info(
      {
        sessionId: session.sessionId,
        question: Number(session.engineStep || 0) + 1,
        progress: Math.round(Number(session.progress || 0)),
        mode: result.compatibility.mode,
      },
      '[AKINATOR] pergunta enviada'
    );
  } else if (session.status === 'guess') {
    logger.info(
      {
        sessionId: session.sessionId,
        name: session.result && session.result.name ? String(session.result.name).slice(0, 80) : '',
        progress: Math.round(Number(session.progress || 0)),
      },
      '[AKINATOR] resultado obtido'
    );
  }
  return result;
}

async function failStart(ctx, err) {
  const missing = err && err.code === 'AKINATOR_TRANSPORT_MISSING';
  const msg = missing
    ? '⚠️ O transporte do Akinator ainda não está instalado neste Joker. Rode no Termux:\n`npm install --save-exact got-scraping@4.2.1`'
    : '⚠️ Não consegui iniciar o Akinator agora. O serviço externo pode estar indisponível; tente novamente em instantes.';
  await ctx.reply(msg, { promo: false });
}

async function startNew(ctx, options = {}) {
  const rateKey = startRateKey(ctx);
  if (!options.ignoreRate && !sessions.allowRate(rateKey, START_RATE_MS)) {
    await ctx.reply('🃏 Calma... ainda estou embaralhando as cartas. Tente novamente em alguns segundos.', { promo: false });
    return null;
  }

  const actorKey = `miniapp-start:${APP}:${ctx.remoteJid}:${sessions.identitiesFromContext(ctx)[0] || ctx.sender}`;
  return withLock(actorKey, async () => {
    const existing = sessions.getForContext(APP, ctx);
    if (existing) sessions.remove(existing.sessionId, 'restarted');

    let client;
    try {
      client = engine.createClient();
    } catch (err) {
      logger.error({ err: err && err.message, code: err && err.code }, '[AKINATOR] engine indisponível');
      await failStart(ctx, err);
      return null;
    }

    const session = sessions.create({
      app: APP,
      chatId: ctx.remoteJid,
      userId: ctx.sender,
      identities: ctx.identidades,
      initial: {
        engineClient: client,
        status: 'starting',
        currentQuestion: null,
        answers: [],
        progress: 0,
        result: null,
        engineStep: 0,
      },
    });

    logger.info(
      { sessionId: session.sessionId, chat: session.chatId, user: session.userId },
      '[AKINATOR] sessão criada'
    );

    try {
      const snap = await engine.start(client);
      syncFromEngine(session, snap);
      await sendCover(ctx);
      if (session.status === 'finished') {
        await render(ctx, session);
        return session;
      }
      await render(ctx, session);
      return session;
    } catch (err) {
      sessions.remove(session.sessionId, 'engine-error');
      logger.error(
        { sessionId: session.sessionId, err: err && err.message, code: err && err.code },
        '[AKINATOR] falha ao iniciar'
      );
      await failStart(ctx, err);
      return null;
    }
  });
}

function recordAnswer(session, action) {
  session.answers.push({
    questionId: session.questionId,
    question: session.currentQuestion,
    answer: action,
    at: Date.now(),
  });
  // O histórico é pequeno, mas mantém teto defensivo.
  if (session.answers.length > 100) session.answers.splice(0, session.answers.length - 100);
}

async function engineFailure(ctx, session, err, stage) {
  logger.error(
    {
      sessionId: session.sessionId,
      stage,
      err: err && err.message,
      code: err && err.code,
    },
    '[AKINATOR] falha da engine'
  );

  // Em falha de transporte não é seguro reenviar a mesma resposta: o serviço
  // pode tê-la aceitado antes da conexão cair. Encerramos para não duplicar
  // uma resposta e corromper o step remoto.
  sessions.remove(session.sessionId, 'engine-error');
  await ctx.reply(
    `⚠️ A conexão com o Akinator falhou durante a partida. Para evitar enviar a mesma resposta duas vezes, encerrei esta sessão com segurança.\nUse *${ctx.prefix || ','}akinator* para começar de novo.`,
    { promo: false }
  );
}

async function answerQuestion(ctx, session, action) {
  if (session.status !== 'active') return render(ctx, session);

  const acceptedRevision = session.revision;
  const questionId = session.questionId;
  recordAnswer(session, action);
  sessions.bumpRevision(session); // invalida imediatamente a tela anterior
  session.status = 'processing';

  logger.info(
    { sessionId: session.sessionId, questionId, revision: acceptedRevision, answer: action },
    '[AKINATOR] resposta recebida'
  );

  try {
    const snap = await engine.answer(session.engineClient, action);
    syncFromEngine(session, snap);
    return render(ctx, session);
  } catch (err) {
    // remove o registro recém-adicionado apenas para deixar os dados locais
    // semanticamente corretos antes do encerramento.
    session.answers.pop();
    return engineFailure(ctx, session, err, 'answer');
  }
}

async function goBack(ctx, session) {
  if (session.status !== 'active') return render(ctx, session);
  if (Number(session.engineStep || 0) <= 0) {
    await ctx.reply('↩️ Você já está na primeira pergunta.', { promo: false });
    return true;
  }

  sessions.bumpRevision(session);
  session.status = 'processing';
  try {
    const snap = await engine.back(session.engineClient);
    if (session.answers.length) session.answers.pop();
    syncFromEngine(session, snap);
    return render(ctx, session);
  } catch (err) {
    return engineFailure(ctx, session, err, 'back');
  }
}

async function confirmCorrect(ctx, session) {
  if (session.status !== 'guess') return render(ctx, session);
  sessions.bumpRevision(session);
  session.status = 'finished';
  try {
    await engine.submitWin(session.engineClient);
  } catch (err) {
    // A confirmação estatística é secundária; o jogo do usuário já terminou.
    logger.warn({ sessionId: session.sessionId, err: err && err.message }, '[AKINATOR] confirmação remota falhou');
  }
  const name = session.result && session.result.name ? session.result.name : 'seu personagem';
  sessions.remove(session.sessionId, 'finished');
  logger.info({ sessionId: session.sessionId, outcome: 'correct' }, '[AKINATOR] sessão encerrada');
  await ctx.reply(`🃏 *HA HA HA... EU SABIA.*\nAcertei: *${name}*.\n\nUse *${ctx.prefix || ','}akinator* para outra rodada.`, { promo: false });
  return true;
}

async function continueWrong(ctx, session) {
  if (session.status !== 'guess') return render(ctx, session);
  sessions.bumpRevision(session);
  session.status = 'processing';

  try {
    const snap = await engine.continueAfterWrong(session.engineClient);
    syncFromEngine(session, snap);
    return render(ctx, session);
  } catch (err) {
    if (err && err.code === 'AKINATOR_CONTINUE_UNAVAILABLE') {
      session.status = 'continue_unavailable';
      sessions.touch(session);
      logger.warn({ sessionId: session.sessionId }, '[AKINATOR] continue indisponível; nova partida oferecida');
      return render(ctx, session);
    }
    return engineFailure(ctx, session, err, 'continue');
  }
}

async function cancel(ctx, session) {
  sessions.remove(session.sessionId, 'cancelled');
  logger.info({ sessionId: session.sessionId, outcome: 'cancelled' }, '[AKINATOR] sessão encerrada');
  await ctx.reply(`🛑 Partida encerrada. Quando quiser outra rodada: *${ctx.prefix || ','}akinator*.`, { promo: false });
  return true;
}

async function onAction(ctx, session, action) {
  switch (action) {
    case 'yes':
    case 'no':
    case 'probably':
    case 'probably_not':
    case 'idk':
      return answerQuestion(ctx, session, action);
    case 'back':
      return goBack(ctx, session);
    case 'correct':
      return confirmCorrect(ctx, session);
    case 'wrong':
      return continueWrong(ctx, session);
    case 'restart':
      sessions.remove(session.sessionId, 'restarted');
      return startNew(ctx, { ignoreRate: true });
    case 'cancel':
      return cancel(ctx, session);
    default:
      logger.info({ sessionId: session.sessionId, action }, '[AKINATOR] tentativa de resposta inválida');
      await ctx.reply('❓ Essa ação não pertence à tela atual do Akinator.', { promo: false });
      return true;
  }
}

function parseText(ctx, session) {
  const text = normalizeText(ctx && ctx.text);
  if (!text) return null;
  return commandAction(text, session.status);
}

async function command(ctx) {
  const subRaw = (ctx.args || []).join(' ').trim();
  const existing = sessions.getForContext(APP, ctx);

  if (!subRaw) {
    if (existing) {
      if (existing.status === 'processing' || existing.status === 'starting') {
        return ctx.reply('🃏 Ainda estou processando a jogada anterior. Aguarde um instante.', { promo: false });
      }
      return render(ctx, existing);
    }
    return startNew(ctx);
  }

  const normalized = normalizeText(subRaw);
  if (['status', 'continuar', 'resume', 'retomar'].includes(normalized)) {
    if (!existing) return ctx.reply(`📭 Você não tem partida ativa. Use *${ctx.prefix}akinator*.`, { promo: false });
    return render(ctx, existing);
  }

  if (['novo', 'nova', 'reiniciar', 'restart', 'jogar novamente', 'de novo'].includes(normalized)) {
    if (existing) sessions.remove(existing.sessionId, 'restarted');
    return startNew(ctx, { ignoreRate: true });
  }

  if (!existing) {
    return ctx.reply(`📭 Você não tem partida ativa. Use *${ctx.prefix}akinator* para começar.`, { promo: false });
  }

  const action = commandAction(normalized, existing.status);
  if (action) return runtime.dispatchAction(ctx, existing, action, { source: 'command' });

  return ctx.reply(
    [
      '🃏 *AKINATOR DO JOKER*',
      '',
      `Use *${ctx.prefix}akinator* para abrir/continuar.`,
      `Durante a pergunta: sim, nao, provavelmente, provavelmente-nao, nao-sei, voltar ou sair.`,
      `No palpite: acertou, errou ou reiniciar.`,
    ].join('\n'),
    { promo: false }
  );
}

async function onError(ctx, session, err) {
  logger.error(
    { sessionId: session && session.sessionId, err: err && err.message },
    '[AKINATOR] erro isolado'
  );
  if (session) sessions.remove(session.sessionId, 'error');
  try {
    await ctx.reply(`⚠️ O Akinator saiu do roteiro. Use *${ctx.prefix || ','}akinator* para começar uma nova partida.`, { promo: false });
  } catch (_) {}
}


function onSessionRemoved(session, reason) {
  if (!session || session.app !== APP) return;
  if (reason === 'expired') {
    logger.info(
      { sessionId: session.sessionId, chat: session.chatId, user: session.userId },
      '[AKINATOR] timeout'
    );
  }
}

runtime.registerApp({
  name: APP,
  parseText,
  onAction,
  onError,
  onSessionRemoved,
});

module.exports = {
  APP,
  command,
  startNew,
  render,
  parseText,
  onAction,
  onSessionRemoved,
  commandAction,
  normalizeText,
  syncFromEngine,
};
