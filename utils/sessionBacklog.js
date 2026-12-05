'use strict';

const logger = require('./logger').child('backlog');

/*
 * Mensagens antigas restauradas pelo WhatsApp/Baileys podem aparecer assim:
 *
 *   1. messages.upsert type=append
 *   2. depois o MESMO messageId reaparece como type=notify
 *
 * Em alguns casos o segundo evento vem até com messageTimestamp diferente,
 * portanto timestamp sozinho NÃO é suficiente para reconhecer o replay.
 *
 * Solução:
 * - append nunca entra no commandHandler;
 * - mensagens realmente antigas também são descartadas;
 * - IDs descartados viram "tombstones";
 * - se o mesmo ID reaparecer como notify, também é descartado.
 */

const STALE_GRACE_MS = 10 * 1000;

/*
 * Um notify entregue muito tarde não deve executar comando antigo.
 * 30s ainda tolera atraso normal de rede, mas barra backlog severo.
 */
const MAX_NOTIFY_AGE_MS = 30 * 1000;

const REPLAY_TTL_MS = 15 * 60 * 1000;
const MAX_TOMBSTONES = 20000;

let sessionOnlineAt = 0;
let sessionId = 0;

let dropped = 0;
let replayDropped = 0;
let appendDropped = 0;
let staleDropped = 0;
let decryptDropped = 0;

let oldestAgeMs = 0;
let lastSummaryAt = 0;
let lastPruneAt = 0;

/*
 * chatJid|messageId -> expiraEm
 *
 * NÃO guardamos conteúdo da mensagem.
 */
const tombstones = new Map();


function timestampMs(value) {
  if (value == null) return null;

  const n =
    value &&
    typeof value.toNumber === 'function'
      ? value.toNumber()
      : Number(value);

  if (
    !Number.isFinite(n) ||
    n <= 0
  ) {
    return null;
  }

  return n < 1e12
    ? n * 1000
    : n;
}


function messageKey(msg) {
  const key =
    msg &&
    msg.key;

  const id =
    key &&
    key.id;

  if (!id) {
    return null;
  }

  const chat =
    String(
      (key && key.remoteJid) ||
      ''
    );

  return `${chat}|${String(id)}`;
}


function pruneTombstones(at = Date.now()) {
  /*
   * Não varrer o Map em toda mensagem.
   */
  if (
    at - lastPruneAt < 30000 &&
    tombstones.size <= MAX_TOMBSTONES
  ) {
    return;
  }

  lastPruneAt = at;

  for (
    const [key, expiresAt]
    of tombstones
  ) {
    if (expiresAt <= at) {
      tombstones.delete(key);
    }
  }

  /*
   * Proteção de memória em grupos extremamente movimentados.
   * Map mantém ordem de inserção.
   */
  while (
    tombstones.size > MAX_TOMBSTONES
  ) {
    const first =
      tombstones.keys().next();

    if (first.done) break;

    tombstones.delete(
      first.value
    );
  }
}


function rememberDropped(msg, at) {
  const key =
    messageKey(msg);

  if (!key) return;

  tombstones.set(
    key,
    at + REPLAY_TTL_MS
  );
}


function summary(reason, ts, receivedAt) {
  dropped += 1;

  if (reason === 'append') {
    appendDropped += 1;
  } else if (reason === 'stale') {
    staleDropped += 1;
  } else if (reason === 'replay') {
    replayDropped += 1;
  } else if (reason === 'decrypt') {
    decryptDropped += 1;
  }

  if (ts != null) {
    oldestAgeMs =
      Math.max(
        oldestAgeMs,
        Math.max(
          0,
          receivedAt - ts
        )
      );
  }

  if (
    Date.now() - lastSummaryAt >
    30000
  ) {
    lastSummaryAt =
      Date.now();

    logger.info(
      {
        count: dropped,
        append: appendDropped,
        stale: staleDropped,
        replay: replayDropped,
        tombstones: tombstones.size,
        oldestAge: oldestAgeMs,
        session: sessionId,
      },
      '[BACKLOG_DROP]'
    );
  }
}


function markSessionOnline(at = Date.now()) {
  sessionOnlineAt =
    Number(at) ||
    Date.now();

  sessionId += 1;

  dropped = 0;
  replayDropped = 0;
  appendDropped = 0;
  staleDropped = 0;
  decryptDropped = 0;

  oldestAgeMs = 0;
  lastSummaryAt = 0;

  /*
   * IMPORTANTE:
   * não limpamos tombstones aqui.
   *
   * Se houver reconexão, um replay que estava a caminho ainda precisa
   * continuar bloqueado.
   */
  pruneTombstones(
    sessionOnlineAt
  );

  logger.info(
    {
      session: sessionId,
      onlineAt: sessionOnlineAt,
      tombstones: tombstones.size,
    },
    '[BACKLOG_SESSION]'
  );

  return sessionOnlineAt;
}


function shouldDrop(
  type,
  msg,
  receivedAt = Date.now()
) {
  const at =
    Number(receivedAt) ||
    Date.now();

  const kind =
    String(type || '')
      .toLowerCase();

  const ts =
    timestampMs(
      msg &&
      msg.messageTimestamp
    );

  const key =
    messageKey(msg);

  pruneTombstones(at);


  /*
   * Stub emitido pelo Baileys quando ainda não existe sessão Signal
   * para descriptografar a mensagem.
   *
   * Isto NÃO é conteúdo utilizável pelo commandHandler.
   * O próprio Baileys cuida da tentativa de reenvio internamente.
   */
  const decryptFailureStub =
    Number(
      msg &&
      msg.messageStubType
    ) === 2 &&
    Array.isArray(
      msg &&
      msg.messageStubParameters
    ) &&
    msg.messageStubParameters.some(
      (value) =>
        /no session found to decrypt message/i.test(
          String(value || '')
        )
    );

  if (decryptFailureStub) {
    rememberDropped(
      msg,
      at
    );

    summary(
      'decrypt',
      ts,
      at
    );

    const rawKey =
      msg &&
      msg.key;

    logger.info(
      {
        chat:
          rawKey &&
          rawKey.remoteJid,

        messageId:
          rawKey &&
          rawKey.id,

        ageMs:
          ts == null
            ? null
            : Math.max(
                0,
                at - ts
              ),

        session:
          sessionId,
      },
      '[BACKLOG_DECRYPT_STUB_DROP]'
    );

    return true;
  }


  /*
   * PRIMEIRO:
   * já vimos este ID como backlog?
   *
   * Isso resolve o caso:
   *
   * append velho
   *   ↓
   * notify "novo" com MESMO ID
   */
  if (
    key &&
    tombstones.has(key)
  ) {
    const expiresAt =
      tombstones.get(key);

    if (expiresAt > at) {
      summary(
        'replay',
        ts,
        at
      );

      const rawKey =
        msg &&
        msg.key;

      logger.info(
        {
          chat:
            rawKey &&
            rawKey.remoteJid,

          messageId:
            rawKey &&
            rawKey.id,

          type:
            kind,

          ageMs:
            ts == null
              ? null
              : Math.max(
                  0,
                  at - ts
                ),

          session:
            sessionId,
        },
        '[BACKLOG_REPLAY_DROP]'
      );

      return true;
    }

    tombstones.delete(key);
  }


  /*
   * APPEND é sincronização/histórico.
   *
   * Nunca deve executar comando.
   *
   * Fazemos isso inclusive ANTES de sessionOnlineAt existir,
   * porque o fork pode começar a despejar histórico durante
   * o handshake.
   */
  if (kind === 'append') {
    rememberDropped(
      msg,
      at
    );

    summary(
      'append',
      ts,
      at
    );

    return true;
  }


  /*
   * Para notify:
   *
   * depois do socket online, usa o instante da abertura;
   * antes da abertura, usa o próprio instante de recepção.
   */
  const reference =
    sessionOnlineAt ||
    at;

  const stale =
    ts != null &&
    ts <
      reference -
        STALE_GRACE_MS;

  /*
   * Segunda proteção:
   * mesmo que a mensagem tenha sido criada DEPOIS da abertura
   * da sessão, não executamos notify que ficou preso no transporte
   * durante tempo excessivo.
   */
  const tooOldInTransit =
    kind === 'notify' &&
    ts != null &&
    at - ts >
      MAX_NOTIFY_AGE_MS;

  if (
    stale ||
    tooOldInTransit
  ) {
    rememberDropped(
      msg,
      at
    );

    summary(
      'stale',
      ts,
      at
    );

    return true;
  }


  /*
   * Mensagem notify válida vai ser processada agora.
   * Guardamos seu ID para impedir replay futuro do MESMO evento.
   */
  if (kind === 'notify') {
    rememberDropped(
      msg,
      at
    );
  }

  return false;
}



/**
 * Diz se um evento pode ser usado como sinal de saúde do transporte.
 *
 * IMPORTANTE:
 * esta função NÃO altera tombstones e NÃO decide se a mensagem
 * será entregue ao commandHandler.
 *
 * - append: histórico/sync -> ignora
 * - replay conhecido: ignora
 * - stub de falha de decrypt: ignora
 * - notify real, mesmo muito atrasado: observa
 */
function shouldObserveHealth(
  type,
  msg,
  receivedAt = Date.now()
) {
  const at =
    Number(receivedAt) ||
    Date.now();

  const kind =
    String(type || '')
      .toLowerCase();

  if (kind !== 'notify') {
    return false;
  }

  const key =
    messageKey(msg);

  if (!key) {
    return false;
  }

  pruneTombstones(at);

  const decryptFailureStub =
    Number(
      msg &&
      msg.messageStubType
    ) === 2 &&
    Array.isArray(
      msg &&
      msg.messageStubParameters
    ) &&
    msg.messageStubParameters.some(
      (value) =>
        /no session found to decrypt message/i.test(
          String(value || '')
        )
    );

  if (decryptFailureStub) {
    return false;
  }

  /*
   * Se o ID já está tombstonado, este notify é replay de algo
   * que já vimos. Não serve como evidência da saúde atual.
   */
  if (
    tombstones.has(key) &&
    tombstones.get(key) > at
  ) {
    return false;
  }

  /*
   * Um notify legítimo pode estar fresco OU extremamente atrasado.
   * Nos dois casos ele informa a situação real do transporte.
   */
  return true;
}


function stats() {
  return {
    sessionOnlineAt,
    sessionId,

    dropped,
    appendDropped,
    staleDropped,
    replayDropped,
    decryptDropped,

    tombstones:
      tombstones.size,

    oldestAgeMs,
  };
}


module.exports = {
  markSessionOnline,
  shouldDrop,
  shouldObserveHealth,
  stats,
  timestampMs,
};
