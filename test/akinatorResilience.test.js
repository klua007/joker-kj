'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sessions = require('../apps/core/sessions');
const runtime = require('../apps/core/runtime');
const buttonHandler = require('../handlers/buttonHandler');
const engine = require('../apps/akinator/engine');
const game = require('../apps/akinator/game');

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

function ctx(chat, user, text = '') {
  const sent = { replies: [], lists: [], relays: [] };
  return {
    socket: {
      relayMessage: async (jid, payload) => {
        sent.relays.push({ jid, payload });
        return { key: { id: 'RICH-X', remoteJid: jid } };
      },
      sendMessage: async () => ({ key: { id: 'SEND-X' } }),
    },
    remoteJid: chat,
    sender: user,
    identidades: [user],
    prefix: ',',
    args: [],
    text,
    message: { key: { remoteJid: chat, id: 'IN-X' }, message: { conversation: text } },
    isGroup: chat.endsWith('@g.us'),
    reply: async (value) => { sent.replies.push(String(value)); return true; },
    sendList: async (o) => { sent.lists.push(o); return true; },
    _sent: sent,
  };
}

function normalClient(opts = {}) {
  let step = 0;
  let progression = 0;
  let won = false;
  let question = 'Pergunta inicial?';
  let winResult = null;
  return {
    get question() { return question; },
    get step() { return step; },
    get progression() { return progression; },
    get won() { return won; },
    get ko() { return false; },
    get winResult() { return winResult; },
    async start() {
      if (opts.startError) throw opts.startError;
      return { won: false, ko: false, step, progression, question, answers: [] };
    },
    async answer() {
      if (opts.answerError) throw opts.answerError;
      step += 1;
      progression = 85;
      won = true;
      winResult = { name: 'Coringa', description: 'Palpite de teste', pictureUrl: 'https://example.com/joker.jpg', propositionId: 7 };
      return { won: true, ko: false, step, progression, question, answers: [] };
    },
    async back() {
      step = Math.max(0, step - 1);
      progression = 0;
      won = false;
      question = 'Pergunta inicial?';
      return { won: false, ko: false, step, progression, question, answers: [] };
    },
    async continue() {
      if (opts.continueError) throw opts.continueError;
      won = false;
      progression = 55;
      step += 1;
      question = 'Pergunta depois do palpite errado?';
      return { won: false, ko: false, step, progression, question, answers: [] };
    },
    async submitWin() {
      if (opts.submitError) throw opts.submitError;
    },
  };
}

async function startWith(context, opts = {}) {
  engine._setFactoryForTest(() => normalClient(opts));
  return game.startNew(context, { ignoreRate: true });
}

async function main() {
  runtime.attach(buttonHandler);

  // Nenhum mini-app adiciona sock.ev.on: o roteamento permanece no pipeline existente.
  for (const rel of ['apps/core/runtime.js', 'apps/akinator/game.js', 'commands/games/akinator.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.ok(!source.includes('sock.ev.on('), `${rel} não deve registrar listener global`);
  }

  // API offline ao iniciar: não deixa sessão órfã e não derruba o processo.
  const offlineStart = ctx('off-start@g.us', '551199000001@s.whatsapp.net');
  await startWith(offlineStart, { startError: new Error('network offline') });
  assert.strictEqual(sessions.getForContext('akinator', offlineStart), null);
  assert.ok(offlineStart._sent.replies.some((x) => x.includes('Não consegui iniciar')));

  // API offline após uma resposta: encerra por segurança para não duplicar step remoto.
  const offlineAnswer = ctx('off-answer@g.us', '551199000002@s.whatsapp.net');
  await startWith(offlineAnswer, { answerError: new Error('socket hang up') });
  const sa = sessions.getForContext('akinator', offlineAnswer);
  assert.ok(sa);
  await runtime.dispatchAction(offlineAnswer, sa, 'yes', { source: 'test' });
  assert.strictEqual(sessions.get(sa.sessionId), null);
  assert.ok(offlineAnswer._sent.replies.some((x) => x.includes('encerrei esta sessão')));

  // Palpite errado com continue funcional: mesma sessão continua em nova pergunta.
  const cont = ctx('continue@g.us', '551199000003@s.whatsapp.net');
  await startWith(cont);
  const sc = sessions.getForContext('akinator', cont);
  await runtime.dispatchAction(cont, sc, 'yes', { source: 'test' });
  assert.strictEqual(sc.status, 'guess');
  await sleep(320);
  await runtime.dispatchAction(cont, sc, 'wrong', { source: 'test' });
  assert.strictEqual(sc.status, 'active');
  assert.strictEqual(sc.currentQuestion, 'Pergunta depois do palpite errado?');

  // /exclude bloqueado pelo anti-bot: preserva estado e oferece reinício.
  const blocked = ctx('continue-block@g.us', '551199000004@s.whatsapp.net');
  await startWith(blocked, { continueError: new Error('anti-bot challenge on /exclude') });
  const sb = sessions.getForContext('akinator', blocked);
  await runtime.dispatchAction(blocked, sb, 'yes', { source: 'test' });
  await sleep(320);
  await runtime.dispatchAction(blocked, sb, 'wrong', { source: 'test' });
  assert.strictEqual(sb.status, 'continue_unavailable');
  assert.strictEqual(sessions.get(sb.sessionId), sb);

  // Abandono limpa a sessão.
  const cancelCtx = ctx('cancel@g.us', '551199000005@s.whatsapp.net');
  await startWith(cancelCtx);
  const sx = sessions.getForContext('akinator', cancelCtx);
  await runtime.dispatchAction(cancelCtx, sx, 'cancel', { source: 'test' });
  assert.strictEqual(sessions.get(sx.sessionId), null);

  // Reinício substitui, em vez de empilhar, a sessão do mesmo chat+usuário.
  const restartCtx = ctx('restart@g.us', '551199000006@s.whatsapp.net');
  await startWith(restartCtx);
  const old = sessions.getForContext('akinator', restartCtx);
  await runtime.dispatchAction(restartCtx, old, 'restart', { source: 'test' });
  const fresh = sessions.getForContext('akinator', restartCtx);
  assert.ok(fresh);
  assert.notStrictEqual(fresh.sessionId, old.sessionId);
  assert.strictEqual(sessions.get(old.sessionId), null);

  // Ação inválida é isolada e não altera revisão/estado.
  const invalidCtx = ctx('invalid@g.us', '551199000007@s.whatsapp.net');
  await startWith(invalidCtx);
  const si = sessions.getForContext('akinator', invalidCtx);
  const before = si.revision;
  await runtime.dispatchAction(invalidCtx, si, 'nonsense', { source: 'test' });
  assert.strictEqual(si.revision, before);
  assert.ok(invalidCtx._sent.replies.some((x) => x.includes('não pertence')));

  // Timeout: janitor/prune limpa sem timer por sessão.
  const timeoutCtx = ctx('timeout@g.us', '551199000008@s.whatsapp.net');
  await startWith(timeoutCtx);
  const st = sessions.getForContext('akinator', timeoutCtx);
  st.expiresAt = Date.now() - 1;
  sessions.prune();
  assert.strictEqual(sessions.get(st.sessionId), null);

  engine._setFactoryForTest(null);
  console.log('✅ akinatorResilience.test.js: OK');
}

main().catch((err) => {
  engine._setFactoryForTest(null);
  console.error(err);
  process.exitCode = 1;
});
