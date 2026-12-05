'use strict';

const CONFIG = require('../config');
const database = require('../database/database');
const settings = require('../database/settings');
const janitor = require('./janitor');
const logger = require('./logger').child('reviews');

const SESSION_TTL = 10 * 60 * 1000;
const DEFAULT_INTERVAL = 30 * 24 * 60 * 60 * 1000;
const EXPIRY_GRACE = 7 * 24 * 60 * 60 * 1000;

let currentSocket = null;
let schedulerRunning = false;
let schemaReady = false;


/* ============================================================
 * HELPERS
 * ============================================================ */

function now() {
  return Date.now();
}

function canonicalUser(value) {
  let s = String(value || '').trim();

  if (!s) return '';

  s = s.replace(/:\d+(?=@)/, '');

  if (s.includes('@')) {
    return s;
  }

  const digits = s.replace(/\D/g, '');

  return digits
    ? `${digits}@s.whatsapp.net`
    : '';
}

function fmtDate(value) {
  const n = Number(value);

  if (!n) return '—';

  return new Date(n).toLocaleString(
    'pt-BR',
    {
      timeZone: 'America/Sao_Paulo',
    }
  );
}

function originLabel(origin) {
  const labels = {
    manual: 'Comando avaliar',
    suporte: 'Após suporte',
    periodica: 'Avaliação periódica',
    fim_vip: 'Fim do VIP',
    fim_aluguel: 'Fim do aluguel',
  };

  return labels[origin] || origin || 'Manual';
}

function diagnosticLabel(rating) {
  if (rating >= 4) {
    return '🟢 POSITIVA';
  }

  if (rating === 3) {
    return '🟡 NEUTRA';
  }

  return '🔴 NEGATIVA';
}

function stars(rating) {
  const n = Math.max(
    1,
    Math.min(
      5,
      Number(rating) || 1
    )
  );

  return '⭐'.repeat(n);
}


/* ============================================================
 * BANCO
 * ============================================================ */

function ensureSchema() {
  if (schemaReady) return true;

  const db = database.get();

  db.exec(`
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_jid TEXT NOT NULL,
      chat_jid TEXT NOT NULL,
      display_name TEXT DEFAULT '',
      group_name TEXT DEFAULT '',
      rating INTEGER NOT NULL,
      comment TEXT NOT NULL,
      origin TEXT NOT NULL DEFAULT 'manual',
      plan TEXT NOT NULL DEFAULT 'FREE',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_reviews_user
      ON reviews(user_jid, created_at);

    CREATE INDEX IF NOT EXISTS idx_reviews_rating
      ON reviews(rating, created_at);

    CREATE TABLE IF NOT EXISTS review_sessions (
      chat_jid TEXT NOT NULL,
      user_jid TEXT NOT NULL,
      phase TEXT NOT NULL,
      prompt_message_id TEXT NOT NULL,
      rating INTEGER DEFAULT NULL,
      origin TEXT NOT NULL DEFAULT 'manual',
      plan TEXT NOT NULL DEFAULT 'FREE',
      started_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY(chat_jid, user_jid)
    );

    CREATE INDEX IF NOT EXISTS idx_review_sessions_expiry
      ON review_sessions(expires_at);

    CREATE TABLE IF NOT EXISTS review_dispatch (
      dispatch_key TEXT PRIMARY KEY,
      user_jid TEXT NOT NULL,
      kind TEXT NOT NULL,
      last_sent_at INTEGER NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}'
    );

    CREATE INDEX IF NOT EXISTS idx_review_dispatch_user
      ON review_dispatch(user_jid, last_sent_at);
  `);

  schemaReady = true;

  return true;
}


function getSession(chatJid, userJid) {
  ensureSchema();

  const chat = String(chatJid || '');
  const user = canonicalUser(userJid);

  const db = database.get();

  const row = db
    .prepare(`
      SELECT *
      FROM review_sessions
      WHERE chat_jid = ?
        AND user_jid = ?
    `)
    .get(chat, user);

  if (!row) return null;

  if (Number(row.expires_at) <= now()) {
    db.prepare(`
      DELETE FROM review_sessions
      WHERE chat_jid = ?
        AND user_jid = ?
    `).run(chat, user);

    return null;
  }

  return row;
}


function saveSession(data) {
  ensureSchema();

  const db = database.get();

  db.prepare(`
    INSERT INTO review_sessions (
      chat_jid,
      user_jid,
      phase,
      prompt_message_id,
      rating,
      origin,
      plan,
      started_at,
      expires_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)

    ON CONFLICT(chat_jid, user_jid)
    DO UPDATE SET
      phase = excluded.phase,
      prompt_message_id = excluded.prompt_message_id,
      rating = excluded.rating,
      origin = excluded.origin,
      plan = excluded.plan,
      started_at = excluded.started_at,
      expires_at = excluded.expires_at
  `).run(
    String(data.chatJid || ''),
    canonicalUser(data.userJid),
    String(data.phase || 'rating'),
    String(data.promptMessageId || ''),
    data.rating == null
      ? null
      : Number(data.rating),
    String(data.origin || 'manual'),
    String(data.plan || 'FREE'),
    Number(data.startedAt || now()),
    Number(data.expiresAt || (now() + SESSION_TTL))
  );
}


function clearSession(chatJid, userJid) {
  ensureSchema();

  database
    .get()
    .prepare(`
      DELETE FROM review_sessions
      WHERE chat_jid = ?
        AND user_jid = ?
    `)
    .run(
      String(chatJid || ''),
      canonicalUser(userJid)
    );
}


function saveReview(data) {
  ensureSchema();

  return database
    .get()
    .prepare(`
      INSERT INTO reviews (
        user_jid,
        chat_jid,
        display_name,
        group_name,
        rating,
        comment,
        origin,
        plan,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      canonicalUser(data.userJid),
      String(data.chatJid || ''),
      String(data.displayName || ''),
      String(data.groupName || ''),
      Number(data.rating),
      String(data.comment || '').slice(0, 4000),
      String(data.origin || 'manual'),
      String(data.plan || 'FREE'),
      now()
    );
}


function listReviews(limit = 10) {
  ensureSchema();

  const n = Math.min(
    50,
    Math.max(
      1,
      Number(limit) || 10
    )
  );

  return database
    .get()
    .prepare(`
      SELECT *
      FROM reviews
      ORDER BY id DESC
      LIMIT ?
    `)
    .all(n);
}


function countReviews() {
  ensureSchema();

  const row = database
    .get()
    .prepare(`
      SELECT COUNT(*) AS total
      FROM reviews
    `)
    .get();

  return Number(row && row.total) || 0;
}


function lastReviewAt(userJid) {
  ensureSchema();

  const row = database
    .get()
    .prepare(`
      SELECT MAX(created_at) AS value
      FROM reviews
      WHERE user_jid = ?
    `)
    .get(canonicalUser(userJid));

  return Number(row && row.value) || 0;
}


function dispatchGet(key) {
  ensureSchema();

  return database
    .get()
    .prepare(`
      SELECT *
      FROM review_dispatch
      WHERE dispatch_key = ?
    `)
    .get(String(key || '')) || null;
}


function dispatchMark(key, userJid, kind, metadata = {}) {
  ensureSchema();

  database
    .get()
    .prepare(`
      INSERT INTO review_dispatch (
        dispatch_key,
        user_jid,
        kind,
        last_sent_at,
        metadata
      )
      VALUES (?, ?, ?, ?, ?)

      ON CONFLICT(dispatch_key)
      DO UPDATE SET
        user_jid = excluded.user_jid,
        kind = excluded.kind,
        last_sent_at = excluded.last_sent_at,
        metadata = excluded.metadata
    `)
    .run(
      String(key),
      canonicalUser(userJid),
      String(kind),
      now(),
      JSON.stringify(metadata || {})
    );
}


/* ============================================================
 * CONFIGURAÇÃO
 * ============================================================ */

function config() {
  return {
    automatic:
      settings.getBool(
        'review_auto_enabled',
        false
      ),

    support:
      settings.getBool(
        'review_support_enabled',
        true
      ),

    vipExpiry:
      settings.getBool(
        'review_vip_expiry_enabled',
        true
      ),

    rentalExpiry:
      settings.getBool(
        'review_rental_expiry_enabled',
        true
      ),

    intervalMs:
      Math.max(
        5 * 60 * 1000,
        settings.getInt(
          'review_interval_ms',
          DEFAULT_INTERVAL
        )
      ),
  };
}


/* ============================================================
 * PLANO DO USUÁRIO
 * ============================================================ */

function resolvePlan(ctx, fallback = '') {
  if (fallback) {
    return String(fallback);
  }

  try {
    ensureSchema();

    const db = database.get();
    const clock = now();

    if (ctx && ctx.isGroup) {
      const rental = db
        .prepare(`
          SELECT *
          FROM rental_groups
          WHERE group_jid = ?
        `)
        .get(ctx.remoteJid);

      if (
        rental &&
        rental.plan === 'RENTAL' &&
        rental.rental_mode_enabled &&
        (
          !rental.expires_at ||
          Date.parse(rental.expires_at) > clock
        )
      ) {
        return 'ALUGUEL';
      }
    }

    if (ctx && ctx.sender) {
      const vip = db
        .prepare(`
          SELECT *
          FROM vip_entitlements
          WHERE scope = 'USER'
            AND subject_id = ?
            AND status != 'REVOKED'
        `)
        .get(canonicalUser(ctx.sender));

      if (
        vip &&
        Date.parse(vip.expires_at) > clock
      ) {
        return 'VIP';
      }
    }
  } catch (_) {}

  return 'FREE';
}


/* ============================================================
 * TEXTO DA AVALIAÇÃO
 * ============================================================ */

function ratingPrompt(origin = 'manual') {
  return [
    '🃏 *JOKER KJ • AVALIAÇÃO*',
    '',
    'Como foi sua experiência com o bot?',
    '',
    'Responda *ESTA mensagem* com sua nota:',
    '',
    '⭐ — 1',
    '⭐⭐ — 2',
    '⭐⭐⭐ — 3',
    '⭐⭐⭐⭐ — 4',
    '⭐⭐⭐⭐⭐ — 5',
    '',
    'Você também pode responder apenas:',
    '*1, 2, 3, 4 ou 5*',
    '',
    `📌 Motivo: ${originLabel(origin)}`,
    '🔒 Somente quem iniciou esta avaliação poderá respondê-la.',
    '',
    '⏱️ A sessão expira em 10 minutos.',
  ].join('\n');
}


function commentPrompt(rating) {
  return [
    `🌟 Você escolheu *${rating}/5* ${stars(rating)}`,
    '',
    'Agora responda *ESTA mensagem* contando sua experiência.',
    '',
    'Você pode falar sobre:',
    '• qualidade do bot;',
    '• comandos e recursos;',
    '• estabilidade;',
    '• atendimento/suporte;',
    '• o que mais gostou;',
    '• o que deveria melhorar.',
    '',
    '💬 Pode ser elogio, crítica ou sugestão.',
    '🔒 Somente você poderá concluir esta avaliação.',
  ].join('\n');
}


function parseRating(text) {
  const raw = String(text || '').trim();

  if (/^[1-5]$/.test(raw)) {
    return Number(raw);
  }

  const found =
    raw.match(/⭐/g) || [];

  if (
    found.length >= 1 &&
    found.length <= 5 &&
    raw.replace(/⭐/g, '').trim() === ''
  ) {
    return found.length;
  }

  return null;
}


/* ============================================================
 * INICIAR MANUAL / SUPORTE
 * ============================================================ */

async function start(ctx, origin = 'manual', options = {}) {
  ensureSchema();

  const existing =
    getSession(
      ctx.remoteJid,
      ctx.sender
    );

  if (existing) {
    if (!options.quietExisting) {
      await ctx.reply(
        [
          '⏳ Você já possui uma avaliação em andamento.',
          '',
          'Responda a última mensagem da avaliação para continuar.',
        ].join('\n')
      );
    }

    return false;
  }

  const sent =
    await ctx.reply(
      ratingPrompt(origin)
    );

  const messageId =
    sent &&
    sent.key &&
    sent.key.id;

  if (!messageId) {
    logger.warn(
      {
        chat: ctx.remoteJid,
        user: ctx.sender,
      },
      '[REVIEW] prompt sem messageId'
    );

    return false;
  }

  saveSession({
    chatJid: ctx.remoteJid,
    userJid: ctx.sender,
    phase: 'rating',
    promptMessageId: messageId,
    rating: null,
    origin,
    plan: resolvePlan(ctx),
    startedAt: now(),
    expiresAt:
      now() + SESSION_TTL,
  });

  logger.info(
    {
      user: canonicalUser(ctx.sender),
      chat: ctx.remoteJid,
      origin,
    },
    '[REVIEW_STARTED]'
  );

  return true;
}


/* ============================================================
 * ENVIO AUTOMÁTICO NO PV
 * ============================================================ */

async function startAutomatic(
  sock,
  userJid,
  origin,
  plan
) {
  ensureSchema();

  const user =
    canonicalUser(userJid);

  if (!user) return false;

  if (
    getSession(
      user,
      user
    )
  ) {
    return false;
  }

  let sent;

  try {
    sent =
      await sock.sendMessage(
        user,
        {
          text:
            ratingPrompt(origin),
        }
      );
  } catch (err) {
    logger.warn(
      {
        user,
        origin,
        err:
          err &&
          err.message,
      },
      '[REVIEW_AUTO_SEND_FAILED]'
    );

    return false;
  }

  if (
    !sent ||
    sent.guardBlocked ||
    !sent.key ||
    !sent.key.id
  ) {
    logger.warn(
      {
        user,
        origin,
        blocked:
          !!(
            sent &&
            sent.guardBlocked
          ),
      },
      '[REVIEW_AUTO_NOT_DELIVERED]'
    );

    return false;
  }

  saveSession({
    chatJid: user,
    userJid: user,
    phase: 'rating',
    promptMessageId:
      sent.key.id,
    rating: null,
    origin,
    plan:
      plan || 'FREE',
    startedAt: now(),
    expiresAt:
      now() + SESSION_TTL,
  });

  logger.info(
    {
      user,
      origin,
      plan,
    },
    '[REVIEW_AUTO_SENT]'
  );

  return true;
}


/* ============================================================
 * ENVIO PARA O DONO
 * ============================================================ */

async function notifyOwner(ctx, review) {
  const ownerNumber =
    CONFIG.owner &&
    CONFIG.owner.numbers &&
    CONFIG.owner.numbers[0];

  const owner =
    canonicalUser(ownerNumber);

  if (!owner) {
    logger.warn(
      '[REVIEW] dono não configurado'
    );

    return false;
  }

  const text = [
    '📊 *JOKER KJ • NOVA AVALIAÇÃO*',
    '',
    `${stars(review.rating)} *${review.rating}/5*`,
    `Diagnóstico: ${diagnosticLabel(review.rating)}`,
    '',
    `👤 Cliente: ${review.displayName || 'Sem nome'}`,
    `🆔 Usuário: ${canonicalUser(review.userJid)}`,
    `📍 Chat: ${review.chatJid}`,
    review.groupName
      ? `👥 Grupo: ${review.groupName}`
      : '',
    `📦 Plano: ${review.plan}`,
    `🎫 Origem: ${originLabel(review.origin)}`,
    `🗓️ Data: ${fmtDate(now())}`,
    '',
    '💬 *DIAGNÓSTICO DO CLIENTE*',
    review.comment,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    await ctx.socket.sendMessage(
      owner,
      { text }
    );

    return true;
  } catch (err) {
    logger.error(
      {
        err:
          err &&
          err.message,
      },
      '[REVIEW_OWNER_SEND_FAILED]'
    );

    return false;
  }
}


/* ============================================================
 * INTERCEPTA RESPOSTAS
 * ============================================================ */

async function handleIncoming(ctx) {
  ensureSchema();

  const session =
    getSession(
      ctx.remoteJid,
      ctx.sender
    );

  if (!session) {
    return false;
  }

  /*
   * Não basta ser o mesmo usuário:
   * ele PRECISA responder exatamente a mensagem
   * da etapa atual.
   */
  if (
    !ctx.quotedKey ||
    String(ctx.quotedKey.id || '') !==
      String(session.prompt_message_id || '')
  ) {
    return false;
  }

  const text =
    String(ctx.text || '').trim();

  if (session.phase === 'rating') {
    const rating =
      parseRating(text);

    if (!rating) {
      const sent =
        await ctx.reply(
          [
            '❌ Nota inválida.',
            '',
            'Responda *ESTA mensagem* usando:',
            '*1, 2, 3, 4 ou 5*',
            '',
            'Ou use estrelas:',
            '⭐ até ⭐⭐⭐⭐⭐',
          ].join('\n')
        );

      if (
        sent &&
        sent.key &&
        sent.key.id
      ) {
        saveSession({
          chatJid:
            ctx.remoteJid,
          userJid:
            ctx.sender,
          phase:
            'rating',
          promptMessageId:
            sent.key.id,
          rating:
            null,
          origin:
            session.origin,
          plan:
            session.plan,
          startedAt:
            session.started_at,
          expiresAt:
            now() + SESSION_TTL,
        });
      }

      return true;
    }

    const sent =
      await ctx.reply(
        commentPrompt(rating)
      );

    if (
      !sent ||
      !sent.key ||
      !sent.key.id
    ) {
      await ctx.reply(
        '❌ Não consegui iniciar a etapa do comentário. Use o comando avaliar novamente.'
      );

      clearSession(
        ctx.remoteJid,
        ctx.sender
      );

      return true;
    }

    saveSession({
      chatJid:
        ctx.remoteJid,
      userJid:
        ctx.sender,
      phase:
        'comment',
      promptMessageId:
        sent.key.id,
      rating,
      origin:
        session.origin,
      plan:
        session.plan,
      startedAt:
        session.started_at,
      expiresAt:
        now() + SESSION_TTL,
    });

    return true;
  }


  if (session.phase === 'comment') {
    if (
      text.length < 3
    ) {
      const sent =
        await ctx.reply(
          [
            '💬 Escreva um pouco mais sobre sua experiência.',
            '',
            'Responda *ESTA mensagem* com seu diagnóstico.',
          ].join('\n')
        );

      if (
        sent &&
        sent.key &&
        sent.key.id
      ) {
        saveSession({
          chatJid:
            ctx.remoteJid,
          userJid:
            ctx.sender,
          phase:
            'comment',
          promptMessageId:
            sent.key.id,
          rating:
            session.rating,
          origin:
            session.origin,
          plan:
            session.plan,
          startedAt:
            session.started_at,
          expiresAt:
            now() + SESSION_TTL,
        });
      }

      return true;
    }

    const review = {
      userJid:
        ctx.sender,

      chatJid:
        ctx.remoteJid,

      displayName:
        (
          ctx.message &&
          ctx.message.pushName
        ) || '',

      groupName:
        ctx.groupName || '',

      rating:
        Number(
          session.rating
        ),

      comment:
        text.slice(
          0,
          4000
        ),

      origin:
        session.origin,

      plan:
        session.plan ||
        resolvePlan(ctx),
    };

    saveReview(review);

    clearSession(
      ctx.remoteJid,
      ctx.sender
    );

    await notifyOwner(
      ctx,
      review
    );

    if (
      review.rating >= 4
    ) {
      await ctx.reply(
        [
          '💜 *Obrigado pela avaliação!*',
          '',
          `${stars(review.rating)} ${review.rating}/5`,
          '',
          'Fico feliz que sua experiência com o JOKER KJ tenha sido boa.',
          'Seu comentário foi enviado ao responsável pelo bot. 🃏',
        ].join('\n')
      );
    } else {
      await ctx.reply(
        [
          '📝 *Avaliação recebida.*',
          '',
          `${stars(review.rating)} ${review.rating}/5`,
          '',
          'Obrigado por explicar sua experiência.',
          'Seu diagnóstico foi encaminhado ao responsável pelo JOKER KJ para análise e melhoria.',
        ].join('\n')
      );
    }

    logger.info(
      {
        user:
          canonicalUser(
            review.userJid
          ),
        rating:
          review.rating,
        origin:
          review.origin,
      },
      '[REVIEW_COMPLETED]'
    );

    return true;
  }

  return false;
}


/* ============================================================
 * SUPORTE -> AVALIAÇÃO
 * ============================================================ */

async function afterCommand(
  ctx,
  cmd,
  trigger
) {
  if (
    !settings.getBool(
      'review_support_enabled',
      true
    )
  ) {
    return false;
  }

  const names =
    new Set(
      [
        cmd &&
          cmd.name,

        ...(
          cmd &&
          Array.isArray(
            cmd.commands
          )
            ? cmd.commands
            : []
        ),

        ...(
          cmd &&
          Array.isArray(
            cmd.aliases
          )
            ? cmd.aliases
            : []
        ),

        trigger,
      ]
        .filter(Boolean)
        .map(
          (x) =>
            String(x)
              .toLowerCase()
        )
    );

  if (
    !names.has('suporte') &&
    !names.has('support')
  ) {
    return false;
  }

  /*
   * O suporte executa primeiro.
   * A avaliação vem logo depois.
   */
  return start(
    ctx,
    'suporte',
    {
      quietExisting: true,
    }
  );
}


/* ============================================================
 * SCHEDULER
 * ============================================================ */

function attach(sock) {
  if (sock) {
    currentSocket = sock;
  }
}


function expiryKey(
  type,
  subject,
  expiresAt
) {
  return [
    'expiry',
    type,
    canonicalUser(subject),
    String(expiresAt || ''),
  ].join(':');
}


async function sweepAutomatic() {
  if (schedulerRunning) {
    return {
      sent: 0,
      running: true,
    };
  }

  if (!currentSocket) {
    return {
      sent: 0,
      noSocket: true,
    };
  }

  const cfg =
    config();

  if (!cfg.automatic) {
    return {
      sent: 0,
      disabled: true,
    };
  }

  schedulerRunning = true;

  let sent = 0;

  const sentUsers =
    new Set();

  try {
    ensureSchema();

    const db =
      database.get();

    const clock =
      now();

    /*
     * --------------------------------------------------------
     * FIM DO VIP
     * --------------------------------------------------------
     */

    if (cfg.vipExpiry) {
      const rows =
        db.prepare(`
          SELECT
            subject_id,
            expires_at
          FROM vip_entitlements
          WHERE scope = 'USER'
            AND status != 'REVOKED'
        `).all();

      for (const row of rows) {
        const expiry =
          Date.parse(
            row.expires_at
          );

        if (
          !Number.isFinite(expiry) ||
          expiry > clock
        ) {
          continue;
        }

        /*
         * Não dispara para contratos antiquíssimos
         * quando o recurso é instalado pela primeira vez.
         */
        if (
          clock - expiry >
          EXPIRY_GRACE
        ) {
          continue;
        }

        const user =
          canonicalUser(
            row.subject_id
          );

        if (!user) continue;

        const key =
          expiryKey(
            'vip',
            user,
            row.expires_at
          );

        if (
          dispatchGet(key)
        ) {
          continue;
        }

        const ok =
          await startAutomatic(
            currentSocket,
            user,
            'fim_vip',
            'VIP'
          );

        if (ok) {
          dispatchMark(
            key,
            user,
            'fim_vip',
            {
              expiresAt:
                row.expires_at,
            }
          );

          sentUsers.add(user);
          sent++;
        }
      }
    }


    /*
     * --------------------------------------------------------
     * FIM DO ALUGUEL
     * --------------------------------------------------------
     */

    if (cfg.rentalExpiry) {
      const rows =
        db.prepare(`
          SELECT
            group_jid,
            expires_at,
            activated_by
          FROM rental_groups
          WHERE plan = 'RENTAL'
            AND expires_at IS NOT NULL
            AND activated_by != ''
        `).all();

      for (const row of rows) {
        const expiry =
          Date.parse(
            row.expires_at
          );

        if (
          !Number.isFinite(expiry) ||
          expiry > clock
        ) {
          continue;
        }

        if (
          clock - expiry >
          EXPIRY_GRACE
        ) {
          continue;
        }

        const user =
          canonicalUser(
            row.activated_by
          );

        if (!user) continue;

        const key = [
          'expiry',
          'rental',
          row.group_jid,
          row.expires_at,
        ].join(':');

        if (
          dispatchGet(key)
        ) {
          continue;
        }

        const ok =
          await startAutomatic(
            currentSocket,
            user,
            'fim_aluguel',
            'ALUGUEL'
          );

        if (ok) {
          dispatchMark(
            key,
            user,
            'fim_aluguel',
            {
              groupJid:
                row.group_jid,

              expiresAt:
                row.expires_at,
            }
          );

          sentUsers.add(user);
          sent++;
        }
      }
    }


    /*
     * --------------------------------------------------------
     * AVALIAÇÃO PERIÓDICA
     *
     * Somente clientes VIP/aluguel ativos.
     * --------------------------------------------------------
     */

    const targets =
      new Map();

    const vipRows =
      db.prepare(`
        SELECT
          subject_id AS user_jid,
          started_at,
          expires_at
        FROM vip_entitlements
        WHERE scope = 'USER'
          AND status != 'REVOKED'
      `).all();

    for (const row of vipRows) {
      const expiry =
        Date.parse(
          row.expires_at
        );

      if (
        !Number.isFinite(expiry) ||
        expiry <= clock
      ) {
        continue;
      }

      const user =
        canonicalUser(
          row.user_jid
        );

      const started =
        Date.parse(
          row.started_at
        );

      if (
        !user ||
        !Number.isFinite(started)
      ) {
        continue;
      }

      const previous =
        targets.get(user);

      targets.set(
        user,
        previous
          ? Math.min(
              previous,
              started
            )
          : started
      );
    }


    const rentalRows =
      db.prepare(`
        SELECT
          activated_by AS user_jid,
          started_at,
          expires_at
        FROM rental_groups
        WHERE plan = 'RENTAL'
          AND activated_by != ''
      `).all();

    for (const row of rentalRows) {
      const expiry =
        Date.parse(
          row.expires_at
        );

      if (
        !Number.isFinite(expiry) ||
        expiry <= clock
      ) {
        continue;
      }

      const user =
        canonicalUser(
          row.user_jid
        );

      const started =
        Date.parse(
          row.started_at
        );

      if (
        !user ||
        !Number.isFinite(started)
      ) {
        continue;
      }

      const previous =
        targets.get(user);

      targets.set(
        user,
        previous
          ? Math.min(
              previous,
              started
            )
          : started
      );
    }


    for (
      const [
        user,
        contractStarted,
      ]
      of targets
    ) {
      if (
        sentUsers.has(user)
      ) {
        continue;
      }

      const periodicKey =
        `periodic:${user}`;

      const dispatch =
        dispatchGet(
          periodicKey
        );

      const lastSent =
        dispatch
          ? Number(
              dispatch.last_sent_at
            ) || 0
          : 0;

      const lastReview =
        lastReviewAt(user);

      const anchor =
        Math.max(
          contractStarted,
          lastSent,
          lastReview
        );

      if (
        clock - anchor <
        cfg.intervalMs
      ) {
        continue;
      }

      const ok =
        await startAutomatic(
          currentSocket,
          user,
          'periodica',
          'CLIENTE'
        );

      if (ok) {
        dispatchMark(
          periodicKey,
          user,
          'periodica'
        );

        sent++;
      }
    }


    logger.info(
      {
        sent,
      },
      '[REVIEW_SCHEDULER]'
    );

    return {
      sent,
    };
  } catch (err) {
    logger.error(
      {
        err:
          err &&
          err.message,

        stack:
          err &&
          err.stack,
      },
      '[REVIEW_SCHEDULER_FAILED]'
    );

    return {
      sent,
      error:
        err &&
        err.message,
    };
  } finally {
    schedulerRunning = false;
  }
}


/*
 * O janitor possui UM timer global.
 * Não criamos outro setInterval.
 */
janitor.register(
  'reviews-auto',
  () => {
    void sweepAutomatic();
  },
  5 * 60 * 1000
);


module.exports = {
  SESSION_TTL,
  DEFAULT_INTERVAL,

  ensureSchema,
  config,

  start,
  startAutomatic,
  handleIncoming,
  afterCommand,

  attach,
  sweepAutomatic,

  listReviews,
  countReviews,

  getSession,
  clearSession,

  stars,
  diagnosticLabel,
  originLabel,
  fmtDate,
};
