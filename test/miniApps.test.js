'use strict';

const assert = require('assert');
const sessions = require('../apps/core/sessions');
const runtime = require('../apps/core/runtime');
const buttonHandler = require('../handlers/buttonHandler');
const engine = require('../apps/akinator/engine');
const game = require('../apps/akinator/game');
const RichUI = require('../apps/core/richUI');
const C = RichUI.components;

function ctx(chat, user, text = '') {
  const sent = { replies: [], lists: [], relays: [] };
  return {
    socket: {
      relayMessage: async (jid, payload) => {
        sent.relays.push({ jid, payload });
        return { key: { id: 'RICH1', remoteJid: jid } };
      },
      sendMessage: async () => ({ key: { id: 'SEND1' } }),
    },
    remoteJid: chat,
    sender: user,
    identidades: [user],
    prefix: ',',
    args: [],
    text,
    message: { key: { remoteJid: chat, id: 'IN1' }, message: { conversation: text } },
    isGroup: chat.endsWith('@g.us'),
    reply: async (value) => {
      sent.replies.push(String(value));
      return true;
    },
    sendList: async (o) => {
      sent.lists.push(o);
      return true;
    },
    _sent: sent,
  };
}

function fakeClientFactory() {
  let step = 0;
  let progression = 0;
  let question = 'Seu personagem existe na vida real?';
  let won = false;
  let ko = false;
  let winResult = null;
  return {
    get question() { return question; },
    get step() { return step; },
    get progression() { return progression; },
    get won() { return won; },
    get ko() { return ko; },
    get winResult() { return winResult; },
    async start() {
      return { won: false, ko: false, step, progression, question, answers: [] };
    },
    async answer(answer) {
      step += 1;
      progression += 30;
      if (step >= 2) {
        won = true;
        progression = 92;
        winResult = {
          name: 'Batman',
          description: 'O Cavaleiro das Trevas',
          pictureUrl: 'https://example.com/batman.jpg',
          propositionId: 1,
        };
        return { won: true, ko: false, step, progression, question, answers: [] };
      }
      question = answer === 0 ? 'Seu personagem usa máscara?' : 'Seu personagem é fictício?';
      return { won: false, ko: false, step, progression, question, answers: [] };
    },
    async back() {
      step = Math.max(0, step - 1);
      progression = Math.max(0, progression - 30);
      question = 'Seu personagem existe na vida real?';
      won = false;
      return { won: false, ko: false, step, progression, question, answers: [] };
    },
    async continue() {
      won = false;
      question = 'Seu personagem é de quadrinhos?';
      progression = 60;
      step += 1;
      return { won: false, ko: false, step, progression, question, answers: [] };
    },
    async submitWin() { return undefined; },
  };
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function main() {
  engine._setFactoryForTest(fakeClientFactory);
  runtime.attach(buttonHandler);

  // HTML escaping: conteúdo externo não pode virar markup/event handler.
  const html = C.gameCard({ text: '<img src=x onerror=alert(1)>' });
  assert.ok(html.includes('&lt;img'));
  assert.ok(!html.includes('<img src=x onerror'));
  assert.strictEqual(C.safeHttpsUrl('javascript:alert(1)'), '');
  assert.strictEqual(C.safeHttpsUrl('https://127.0.0.1/private'), '');
  assert.strictEqual(C.safeHttpsUrl('https://example.com/image.jpg'), 'https://example.com/image.jpg');

  // PV e grupo simultâneos, inclusive duas pessoas no mesmo grupo.
  const a = ctx('551100000001@s.whatsapp.net', '551100000001@s.whatsapp.net');
  const b = ctx('grupo@g.us', '551100000002@s.whatsapp.net');
  const c = ctx('grupo@g.us', '551100000003@s.whatsapp.net');
  await game.startNew(a, { ignoreRate: true });
  await game.startNew(b, { ignoreRate: true });
  await game.startNew(c, { ignoreRate: true });

  const sa = sessions.getForContext('akinator', a);
  const sb = sessions.getForContext('akinator', b);
  const sc = sessions.getForContext('akinator', c);
  assert.ok(sa && sb && sc);
  assert.notStrictEqual(sb.sessionId, sc.sessionId);
  assert.strictEqual(sa.currentQuestion, 'Seu personagem existe na vida real?');

  // Uma resposta de B não altera C.
  const cRevision = sc.revision;
  await runtime.dispatchAction(b, sb, 'yes', { source: 'test' });
  assert.strictEqual(sc.revision, cRevision);
  assert.strictEqual(sb.answers.length, 1);

  // Ação atrasada de pergunta antiga é recusada.
  const old = runtime.actionId(sb, 'yes');
  const oldParsed = runtime.parseActionId(old);
  await sleep(320);
  await runtime.dispatchAction(b, sb, 'no', { source: 'test' }); // chega ao palpite e avança revision
  const after = sb.revision;
  await runtime.dispatchAction(b, oldParsed, null, { source: 'test' });
  assert.strictEqual(sb.revision, after);
  assert.ok(b._sent.replies.some((x) => x.includes('pergunta antiga')));

  // Resultado e confirmação.
  assert.strictEqual(sb.status, 'guess');
  assert.strictEqual(sb.result.name, 'Batman');
  await sleep(320);
  await runtime.dispatchAction(b, sb, 'correct', { source: 'test' });
  assert.strictEqual(sessions.get(sb.sessionId), null);

  // Mesma pessoa em dois chats = sessões independentes.
  const d1 = ctx('g1@g.us', '551100000004@s.whatsapp.net');
  const d2 = ctx('g2@g.us', '551100000004@s.whatsapp.net');
  await game.startNew(d1, { ignoreRate: true });
  await game.startNew(d2, { ignoreRate: true });
  assert.notStrictEqual(
    sessions.getForContext('akinator', d1).sessionId,
    sessions.getForContext('akinator', d2).sessionId
  );

  // Texto reconhecido entra no mesmo dispatcher; texto aleatório não sequestra chat.
  d1.text = 'sim';
  assert.strictEqual(await runtime.handleText(d1), true);
  d2.text = 'conversa normal no grupo';
  assert.strictEqual(await runtime.handleText(d2), false);

  // Timeout/cleanup sem timer individual.
  const exp = sessions.getForContext('akinator', d2);
  exp.expiresAt = Date.now() - 1;
  sessions.prune();
  assert.strictEqual(sessions.get(exp.sessionId), null);

  // Fallback: Rich falha e Native Flow falha -> texto continua funcional.
  const f = ctx('fallback@g.us', '551100000005@s.whatsapp.net');
  f.socket.relayMessage = async () => { throw new Error('rich off'); };
  f.sendList = async () => false;
  await RichUI.send(f, {
    title: 'Teste',
    html: C.document({ title: 'Teste', bodyHtml: C.gameCard({ text: 'Pergunta' }) }),
    fallbackText: 'Pergunta fallback',
    actions: [{ kind: 'reply', id: 'lua:app:test:ja_abcdefgh:0:yes', label: 'Sim' }],
  });
  assert.ok(f._sent.replies.some((x) => x.includes('Pergunta fallback')));

  engine._setFactoryForTest(null);
  console.log('✅ miniApps.test.js: OK');
}

main().catch((err) => {
  engine._setFactoryForTest(null);
  console.error(err);
  process.exitCode = 1;
});
