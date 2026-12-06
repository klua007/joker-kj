/**
 * test/waVersion.test.js — versão do WhatsApp Web, fallback e erro 405.
 *
 * Cobre os 12 cenários obrigatórios, TODOS com rede mockada (nenhuma conexão
 * real com o WhatsApp):
 *
 *   1. consulta bem-sucedida da revisão atual (sw.js)
 *   2. resposta HTTP inválida do Service Worker
 *   3. revisão ausente/inválida no corpo
 *   4. timeout da requisição
 *   5. falha de internet (DNS/conexão)
 *   6. fallback para a versão oficial do Baileys
 *   7. fallback para a versão embutida
 *   8. fallback NUNCA é marcado como "isLatest"
 *   9. prioridade de WA_VERSION manual
 *  10. tratamento específico do status 405 (uma retentativa, sem loop)
 *  11. nenhuma reconexão infinita com a mesma versão
 *  12. nenhum socket simultâneo (connect concorrente)
 *
 * O teste do 405 usa o módulo REAL de conexão com um Baileys falso injetado no
 * cache de require (mesma técnica de test/connect_flow.test.js).
 */

'use strict';

const assert = require('assert');

/* ------------------------------------------------------------------ */
/* 0) Ambiente: Baileys falso ANTES de carregar connection/connect      */
/* ------------------------------------------------------------------ */

// fetchLatestWaWebVersion e fetchLatestBaileysVersion reais do fork são
// substituídos por dublês determinísticos; o resto do pacote é o real.
const baileysPath = require.resolve('@lucasmod/boruto-vk7-baileys');
const realBaileys = require(baileysPath);

let webResult = null; // controlado por cada cenário
let officialResult = null;
const socketsCreated = [];

function makeFakeSock() {
  const sock = {
    ev: { on: () => {}, removeAllListeners: () => {}, emit: () => {} },
    ws: { readyState: 1, close: () => {} },
    user: null,
    waitForConnectionUpdate: async () => {},
    requestPairingCode: async () => 'ABCD1234',
    logout: async () => {},
  };
  socketsCreated.push(sock);
  return sock;
}

require.cache[baileysPath] = {
  id: baileysPath,
  filename: baileysPath,
  loaded: true,
  exports: {
    ...realBaileys,
    default: () => makeFakeSock(),
    useMultiFileAuthState: async () => ({
      state: { creds: { registered: true, me: { id: '5511999999999:1@s.whatsapp.net' } }, keys: {} },
      saveCreds: async () => {},
    }),
    makeCacheableSignalKeyStore: (k) => k,
    fetchLatestWaWebVersion: async (opts) => webResult,
    fetchLatestBaileysVersion: async () => officialResult,
  },
};

const waVersionLib = require('../connection/waVersion');
const connect = require('../connection/connect');
const forkGenerics = require('../vendor/boruto-vk7-baileys/lib/Utils/generics');

const ok = (msg) => console.log('✅ ' + msg);
const fail = (msg, err) => {
  console.error('❌ ' + msg, err && err.message ? '— ' + err.message : '');
  process.exitCode = 1;
};

const RESP = (body, { status = 200, ok: okFlag = true } = {}) => ({
  ok: okFlag,
  status,
  text: async () => body,
});

/* ------------------------------------------------------------------ */
/* 1) sucesso: revisão real do sw.js                                   */
/* ------------------------------------------------------------------ */
async function cenario1() {
  const r = await forkGenerics.fetchLatestWaWebVersion({
    fetchImpl: async () => RESP('self.__next_f.push([1,"{\\"client_revision\\":1056491763}"])'),
  });
  assert.deepStrictEqual(r.version, [2, 3000, 1056491763], 'versão montada como [2,3000,revisão]');
  assert.strictEqual(r.isLatest, true, 'sucesso é isLatest');
  assert.strictEqual(r.source, 'whatsapp-web', 'fonte registrada');
  assert.strictEqual(r.revision, 1056491763, 'revisão devolvida');

  // e através do resolvedor do Joker (fork mockado com o resultado real)
  webResult = r;
  const resolved = await waVersionLib.resolveVersion({});
  assert.deepStrictEqual(resolved.version, [2, 3000, 1056491763]);
  assert.strictEqual(resolved.source, 'whatsapp-web');
  assert.strictEqual(resolved.isLatest, true);
  ok('1: revisão atual obtida do sw.js (formato escapado) → [2,3000,1056491763]');
}

/* ------------------------------------------------------------------ */
/* 2) HTTP inválido                                                    */
/* ------------------------------------------------------------------ */
async function cenario2() {
  for (const status of [403, 404, 500, 503]) {
    const r = await forkGenerics.fetchLatestWaWebVersion({
      fetchImpl: async () => RESP('', { status, ok: false }),
    });
    assert.strictEqual(r.isLatest, false, `HTTP ${status} não é sucesso`);
    assert.strictEqual(r.error.reason, 'http');
    assert.strictEqual(r.error.status, status, 'status preservado no erro');
    assert.ok(Array.isArray(r.version) && r.version.length === 3, 'devolve versão embutida válida');
  }
  ok('2: respostas HTTP inválidas (403/404/500/503) → erro "http" + versão embutida');
}

/* ------------------------------------------------------------------ */
/* 3) revisão ausente / inválida                                       */
/* ------------------------------------------------------------------ */
async function cenario3() {
  const casos = [
    ['sem client_revision', '<html>nada aqui</html>'],
    ['revisão curta', 'client_revision:123'],
    ['revisão negativa', 'client_revision:-1056491763'],
    ['revisão não numérica', 'client_revision:abcdefghi'],
    ['corpo vazio', ''],
  ];
  for (const [nome, body] of casos) {
    const r = await forkGenerics.fetchLatestWaWebVersion({ fetchImpl: async () => RESP(body) });
    assert.strictEqual(r.isLatest, false, nome + ' não pode ser sucesso');
    assert.strictEqual(r.error.reason, 'revision', nome + ' → reason=revision');
  }
  // mudança de formato do sw.js: revisão em outro contexto do JSON
  const alt = await forkGenerics.fetchLatestWaWebVersion({
    fetchImpl: async () => RESP('{"a":{"b":{"client_revision":1056491700}}}'),
  });
  assert.strictEqual(alt.isLatest, true, 'formato alternativo ainda é extraído');
  ok('3: revisão ausente/inválida detectada; formato alternativo continua funcionando');
}

/* ------------------------------------------------------------------ */
/* 4) timeout                                                          */
/* ------------------------------------------------------------------ */
async function cenario4() {
  const started = Date.now();
  const r = await forkGenerics.fetchLatestWaWebVersion({
    timeout: 40,
    // fetch que ignora o signal: a corrida interna DEVE encerrar
    fetchImpl: () => new Promise(() => {}),
  });
  const elapsed = Date.now() - started;
  assert.strictEqual(r.isLatest, false);
  assert.strictEqual(r.error.reason, 'timeout');
  assert.ok(elapsed < 2000, 'timeout respeitado (' + elapsed + 'ms)');
  ok('4: timeout encerra a consulta mesmo com fetch que ignora o abort (' + elapsed + 'ms)');
}

/* ------------------------------------------------------------------ */
/* 5) falha de internet                                                */
/* ------------------------------------------------------------------ */
async function cenario5() {
  const erros = ['ENOTFOUND', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'CERT_HAS_EXPIRED'];
  for (const code of erros) {
    const err = new Error('fetch failed');
    err.cause = { code };
    const r = await forkGenerics.fetchLatestWaWebVersion({ fetchImpl: async () => { throw err; } });
    assert.strictEqual(r.isLatest, false);
    assert.strictEqual(r.error.reason, 'network', code + ' → network');
  }
  ok('5: DNS/TLS/conexão (ENOTFOUND, ECONNRESET, CERT…) → reason=network, sem lançar');
}

/* ------------------------------------------------------------------ */
/* 6 e 7) fallback oficial e embutido                                  */
/* ------------------------------------------------------------------ */
async function cenario67() {
  webResult = { version: [2, 3000, 1], isLatest: false, source: 'embedded', error: { reason: 'network', message: 'sem rede' } };
  officialResult = { version: [2, 3000, 1056491763], isLatest: true, source: 'baileys-github' };
  const r6 = await waVersionLib.resolveVersion({});
  assert.deepStrictEqual(r6.version, [2, 3000, 1056491763]);
  assert.strictEqual(r6.source, 'baileys-github');
  ok('6: web falhou → versão oficial do Baileys (GitHub)');

  officialResult = { version: [2, 3000, 1043857760], isLatest: false, source: 'embedded', error: new Error('404') };
  const r7 = await waVersionLib.resolveVersion({});
  assert.deepStrictEqual(r7.version, [2, 3000, 1043857760], 'último recurso = embutida');
  assert.strictEqual(r7.source, 'embedded');
  ok('7: web e oficial falharam → versão embutida');
}

/* ------------------------------------------------------------------ */
/* 8) fallback nunca é "latest"                                        */
/* ------------------------------------------------------------------ */
async function cenario8() {
  webResult = { version: [2, 3000, 1], isLatest: false, source: 'embedded', error: { reason: 'http', message: 'HTTP 404' } };
  officialResult = { version: [2, 3000, 2], isLatest: true, source: 'baileys-github' };
  const oficial = await waVersionLib.resolveVersion({});
  assert.strictEqual(oficial.isLatest, false, 'versão oficial NÃO é a revisão atual do WhatsApp Web');

  officialResult = { version: [2, 3000, 3], isLatest: false, source: 'embedded', error: new Error('x') };
  const embutida = await waVersionLib.resolveVersion({});
  assert.strictEqual(embutida.isLatest, false, 'embutida NÃO é latest');

  webResult = { version: [2, 3000, 1056491763], isLatest: true, source: 'whatsapp-web', revision: 1056491763 };
  const real = await waVersionLib.resolveVersion({});
  assert.strictEqual(real.isLatest, true, 'somente o sw.js é validado como atual');
  ok('8: isLatest=true só para a revisão do WhatsApp Web; fallbacks sempre false');
}

/* ------------------------------------------------------------------ */
/* 9) prioridade do WA_VERSION manual                                  */
/* ------------------------------------------------------------------ */
async function cenario9() {
  let consultou = false;
  webResult = null;
  const r = await waVersionLib.resolveVersion({
    envVersion: '2,3000,999999999',
    webFetch: async () => {
      consultou = true;
      return { version: [2, 3000, 1056491763], source: 'whatsapp-web' };
    },
  });
  assert.deepStrictEqual(r.version, [2, 3000, 999999999], 'WA_VERSION manda');
  assert.strictEqual(r.source, 'env');
  assert.strictEqual(consultou, false, 'nem consulta a rede quando WA_VERSION é válida');
  assert.strictEqual(r.isLatest, false, 'WA_VERSION manual não é "validada como atual"');

  // inválida/vazia → detecção automática
  for (const invalida of [null, '', '2,3000', 'a,b,c', [2, 3000]]) {
    const auto = await waVersionLib.resolveVersion({
      envVersion: invalida,
      webFetch: async () => ({ version: [2, 3000, 1056491763], source: 'whatsapp-web' }),
    });
    assert.deepStrictEqual(auto.version, [2, 3000, 1056491763], 'vazio/inválido → automático');
  }
  ok('9: WA_VERSION válida tem prioridade absoluta; vazia/inválida usa detecção automática');
}

/* ------------------------------------------------------------------ */
/* 10, 11 e 12) 405: retentativa única, sem loop, sem socket duplo     */
/* ------------------------------------------------------------------ */
async function cenario405() {
  connect._internal.resetForTests();
  connect.resetReconnect();
  webResult = { version: [2, 3000, 1056491763], isLatest: true, source: 'whatsapp-web', revision: 1056491763 };
  officialResult = { version: [2, 3000, 1], isLatest: false, source: 'embedded' };

  const eventos = [];
  const unsub = connect.setStatusListener((e) => eventos.push(e));

  try {
    // 10a) 405 no PRIMEIRO fechamento → agenda UMA reconexão (com revalidação)
    const ev1 = [];
    const unsub1 = connect.setStatusListener((e) => ev1.push(e));
    connect.handleConnectionUpdate(
      { connection: 'close', lastDisconnect: { error: { output: { statusCode: 405 } } } },
      { ev: { on: () => {}, removeAllListeners: () => {} }, ws: { close: () => {} } }
    );
    unsub1();
    assert.ok(ev1.some((e) => e.type === 'reconnecting'), '405 deve agendar UMA retentativa com revalidação');
    assert.ok(!ev1.some((e) => e.type === 'failed'), 'primeira vez não é falha terminal');
    assert.strictEqual(connect._internal.revalidatedForOutdated, true, 'marca que já revalidou');
    ok('10: 405 identificado → uma retentativa controlada com revalidação da revisão');

    // 10b) segundo 405 (a retentativa também falhou) → PARA com diagnóstico
    const ev2 = [];
    const unsub2 = connect.setStatusListener((e) => ev2.push(e));
    connect.handleConnectionUpdate(
      { connection: 'close', lastDisconnect: { error: { output: { statusCode: 405 } } } },
      { ev: { on: () => {}, removeAllListeners: () => {} }, ws: { close: () => {} } }
    );
    unsub2();
    const falha = ev2.find((e) => e.type === 'failed');
    assert.ok(falha, 'segundo 405 é terminal (sem loop infinito)');
    assert.ok(/405|versão do cliente|revisão/i.test(falha.reason || ''), 'diagnóstico cita versão/405: ' + falha.reason);
    assert.ok(!ev2.some((e) => e.type === 'reconnecting'), 'NÃO agenda novas reconexões repetidas');
    ok('11: segundo 405 → para com diagnóstico (não há ciclo de reconexões)');

    // 12) nenhum socket simultâneo: duas chamadas concorrentes de connect()
    socketsCreated.length = 0;
    const [a, b] = await Promise.all([connect.connect({}), connect.connect({})]);
    assert.strictEqual(socketsCreated.length, 1, 'apenas UM socket criado mesmo com connect() concorrente');
    // a 2ª chamada é barrada pelo guard `connecting` e devolve o socket do
    // momento (null no início do handshake) — o importante é não criar outro
    assert.ok(a && !b, 'a chamada barrada não devolve socket novo');
    ok('12: connect() concorrente cria um único socket (sem conexões simultâneas)');
  } finally {
    unsub();
    connect.markShutdown(); // limpa timers pendentes da retentativa
  }
}

/* ------------------------------------------------------------------ */
/* Execução                                                            */
/* ------------------------------------------------------------------ */
(async () => {
  console.log('=== TESTE: VERSÃO DO WHATSAPP WEB / ERRO 405 ===\n');
  const cenarios = [
    ['1', cenario1],
    ['2', cenario2],
    ['3', cenario3],
    ['4', cenario4],
    ['5', cenario5],
    ['6/7', cenario67],
    ['8', cenario8],
    ['9', cenario9],
    ['10-12', cenario405],
  ];
  for (const [nome, fn] of cenarios) {
    try {
      await fn();
    } catch (err) {
      fail(nome, err);
    }
  }
  if (process.exitCode) {
    console.error('\n❌ WA VERSION TEST: FALHAS');
    process.exit(1);
  }
  console.log('\n=== WA VERSION TEST: TUDO OK ===');
  process.exit(0);
})();
