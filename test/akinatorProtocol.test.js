'use strict';

const assert = require('assert');
const engine = require('../apps/akinator/engine');

function response(statusCode, body, headers = {}) {
  return { statusCode, body, headers };
}

async function main() {
  const calls = [];

  const startHtml = `<!doctype html><html><body>
    <p class="question-text" id="question-label">O seu personagem é brasileiro?</p>
    <input type="hidden" name="session" id="session" value="SESSION_FALLBACK">
    <script>
      localStorage.setItem('step', '1');
      localStorage.setItem('progression', '0');
      localStorage.setItem('session', 'SESSION_CURRENT');
      localStorage.setItem('identifiant', 'IDENT_CURRENT');
      localStorage.setItem('trouvitudesReponses', '[26,18,20,21,22]');
    </script>
  </body></html>`;

  let answerCount = 0;
  const transport = {
    async request(method, url, opts = {}) {
      const pathname = new URL(url).pathname;
      calls.push({ method, pathname, opts });

      if (method === 'GET' && pathname === '/') {
        return response(200, '<html>home</html>', {
          'set-cookie': ['SERVERID250165=abc; Path=/'],
        });
      }

      if (method === 'POST' && pathname === '/game') {
        return response(200, startHtml);
      }

      if (method === 'POST' && pathname === '/answer') {
        answerCount += 1;
        const form = new URLSearchParams(opts.body || '');
        assert.strictEqual(form.get('session'), 'SESSION_CURRENT');
        assert.strictEqual(form.has('signature'), false, 'protocolo atual não deve mandar signature');
        assert.strictEqual(form.get('step'), answerCount === 1 ? '1' : '2');
        assert.strictEqual(form.get('progression'), answerCount === 1 ? '0' : '13.763040542602539');
        assert.strictEqual(opts.headers['x-requested-with'], 'XMLHttpRequest');

        if (answerCount === 1) {
          assert.strictEqual(form.get('answer'), '0');
          return response(200, JSON.stringify({
            completion: 'OK',
            trouvitudesReponses: [1, 2, 3, 4, 5],
            step: 2,
            progression: 13.763040542602539,
            question_id: 464,
            question: 'O seu personagem é uma garota?',
          }), { 'content-type': 'application/json' });
        }

        return response(200, JSON.stringify({
          completion: 'OK',
          step: 3,
          progression: 88.2,
          id_proposition: '77',
          id_base_proposition: '88',
          name_proposition: 'Personagem &amp; Teste',
          description_proposition: 'Descrição segura',
          pseudo: 'tester',
          photo: '/img/test.jpg',
          flag_photo: 0,
        }), { 'content-type': 'application/json' });
      }

      if (method === 'POST' && pathname === '/exclude') {
        const form = new URLSearchParams(opts.body || '');
        assert.strictEqual(form.has('signature'), false);
        assert.strictEqual(form.get('step'), '3');
        assert.strictEqual(form.get('forward_answer'), '1');
        return response(200, JSON.stringify({
          completion: 'OK',
          step: 4,
          progression: 51,
          question: 'Pergunta depois do palpite errado?',
        }), { 'content-type': 'application/json' });
      }

      if (method === 'POST' && pathname === '/cancel_answer') {
        const form = new URLSearchParams(opts.body || '');
        assert.strictEqual(form.has('signature'), false);
        return response(200, JSON.stringify({
          completion: 'OK',
          step: 3,
          progression: 40,
          question: 'Pergunta anterior?',
        }), { 'content-type': 'application/json' });
      }

      if (method === 'POST' && pathname === '/choice') {
        const form = new URLSearchParams(opts.body || '');
        assert.strictEqual(form.get('pid'), '77');
        assert.strictEqual(form.get('identifiant'), 'IDENT_CURRENT');
        assert.strictEqual(form.get('session'), 'SESSION_CURRENT');
        assert.strictEqual(form.has('signature'), false);
        return response(302, '');
      }

      throw new Error(`request inesperada: ${method} ${pathname}`);
    },
  };

  const client = engine._createProtocolClientForTest({ retries: 0 }, transport);

  const first = await client.start();
  assert.strictEqual(first.question, 'O seu personagem é brasileiro?');
  assert.strictEqual(first.step, 0, 'step remoto 1 deve ser exposto como step local 0');
  assert.strictEqual(first.progression, 0);

  const second = await client.answer(0);
  assert.strictEqual(second.question, 'O seu personagem é uma garota?');
  assert.strictEqual(second.step, 1, 'step remoto 2 deve ser exposto como step local 1');
  assert.strictEqual(second.progression, 13.763040542602539);

  const guess = await client.answer(1);
  assert.strictEqual(guess.won, true);
  assert.strictEqual(client.winResult.name, 'Personagem & Teste');
  assert.strictEqual(client.winResult.pictureUrl, 'https://pt.akinator.com/img/test.jpg');

  const continued = await client.continue();
  assert.strictEqual(continued.won, false);
  assert.strictEqual(continued.question, 'Pergunta depois do palpite errado?');
  assert.strictEqual(continued.step, 3);

  const previous = await client.back();
  assert.strictEqual(previous.question, 'Pergunta anterior?');
  assert.strictEqual(previous.step, 2);

  // Recria o palpite para testar /choice sem misturar estado de continue/back.
  const client2 = engine._createProtocolClientForTest({ retries: 0 }, {
    async request(method, url, opts = {}) {
      const pathname = new URL(url).pathname;
      if (method === 'GET' && pathname === '/') return response(200, '<html>home</html>');
      if (method === 'POST' && pathname === '/game') return response(200, startHtml);
      if (method === 'POST' && pathname === '/answer') {
        return response(200, JSON.stringify({
          completion: 'OK', step: 2, progression: 90,
          id_proposition: '77', id_base_proposition: '88',
          name_proposition: 'Personagem', description_proposition: 'Descrição',
          photo: '/img/test.jpg', pseudo: 'tester', flag_photo: 0,
        }));
      }
      if (method === 'POST' && pathname === '/choice') {
        const form = new URLSearchParams(opts.body || '');
        assert.strictEqual(form.get('pid'), '77');
        assert.strictEqual(form.get('identifiant'), 'IDENT_CURRENT');
        assert.strictEqual(form.has('signature'), false);
        return response(302, '');
      }
      throw new Error(`request inesperada client2: ${method} ${pathname}`);
    },
  });
  await client2.start();
  await client2.answer(0);
  await client2.submitWin();

  const gamePost = calls.find((c) => c.method === 'POST' && c.pathname === '/game');
  assert.ok(gamePost);
  const gameForm = new URLSearchParams(gamePost.opts.body || '');
  assert.strictEqual(gameForm.get('sid'), '1');
  assert.strictEqual(gameForm.get('cm'), 'true');
  assert.strictEqual(gamePost.opts.headers['x-requested-with'], 'XMLHttpRequest');

  console.log('✅ akinatorProtocol.test.js: OK');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
