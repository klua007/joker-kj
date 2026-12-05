/**
 * apps/core/runtime.js — roteamento comum dos mini-apps.
 *
 * NÃO cria listener do Baileys. Ele entra no pipeline já existente:
 *   buttonHandler -> runtime.dispatchAction()
 *   commandHandler -> runtime.handleText()
 *
 * IDs carregam apenas dados curtos e verificáveis:
 *   lua:app:<app>:<sessionId>:<revision>:<action>
 */

'use strict';

const logger = require('../../utils/logger').child('miniapps');
const { withLock } = require('../../utils/keyedMutex');
const sessions = require('./sessions');

const APP_PREFIX = 'lua:app:';
const apps = new Map();
let attached = false;

const APP_RE = /^[a-z0-9_-]{1,32}$/;
const ACTION_RE = /^[a-z0-9_-]{1,32}$/;
const ID_RE = /^lua:app:([a-z0-9_-]{1,32}):(ja_[A-Za-z0-9_-]{8,40}):(\d{1,9}):([a-z0-9_-]{1,32})$/;

function registerApp(def) {
  if (!def || typeof def !== 'object') throw new TypeError('definição de mini-app inválida');
  const name = String(def.name || '').trim().toLowerCase();
  if (!APP_RE.test(name)) throw new TypeError('nome de mini-app inválido');
  if (typeof def.onAction !== 'function') throw new TypeError(`mini-app ${name} sem onAction()`);

  const previous = apps.get(name);
  if (previous && previous !== def) {
    logger.warn({ app: name }, 'mini-app substituído no registry');
  }
  apps.set(name, def);
  return def;
}

function getApp(name) {
  return apps.get(String(name || '').toLowerCase()) || null;
}

function actionId(session, action) {
  if (!session || !APP_RE.test(String(session.app || ''))) throw new TypeError('sessão inválida');
  const a = String(action || '').trim().toLowerCase();
  if (!ACTION_RE.test(a)) throw new TypeError('ação inválida');
  return `${APP_PREFIX}${session.app}:${session.sessionId}:${session.revision}:${a}`;
}

function parseActionId(id) {
  const m = ID_RE.exec(String(id || ''));
  if (!m) return null;
  return {
    app: m[1],
    sessionId: m[2],
    revision: Number(m[3]),
    action: m[4],
  };
}

async function staleReply(ctx, kind) {
  if (!ctx || typeof ctx.reply !== 'function') return;
  const text = kind === 'expired'
    ? '⌛ Essa partida do Joker expirou. Use *' + (ctx.prefix || ',') + 'akinator* para começar outra.'
    : '🃏 Essa ação pertence a uma pergunta antiga. Use a tela mais recente da partida.';
  try {
    await ctx.reply(text, { promo: false });
  } catch (_) {}
}

async function dispatchAction(ctx, sessionOrParsed, actionArg, meta = {}) {
  let parsed;
  let session;

  if (sessionOrParsed && sessionOrParsed.sessionId && sessionOrParsed.app && actionArg) {
    session = sessionOrParsed;
    parsed = {
      app: session.app,
      sessionId: session.sessionId,
      revision: session.revision,
      action: String(actionArg).toLowerCase(),
    };
  } else {
    parsed = sessionOrParsed;
    session = parsed && sessions.get(parsed.sessionId);
  }

  if (!parsed || !session) {
    await staleReply(ctx, 'expired');
    return true;
  }

  const app = getApp(parsed.app);
  if (!app) {
    logger.warn({ app: parsed.app }, 'ação recebida para mini-app não registrado');
    return true;
  }

  if (session.app !== parsed.app || !sessions.belongsTo(session, ctx)) {
    logger.warn(
      { app: parsed.app, sessionId: parsed.sessionId, chat: ctx && ctx.remoteJid },
      'ação de mini-app recusada por isolamento de sessão'
    );
    return true;
  }

  if (Number(parsed.revision) !== Number(session.revision)) {
    logger.info(
      { app: parsed.app, sessionId: parsed.sessionId, got: parsed.revision, current: session.revision },
      'ação antiga de mini-app ignorada'
    );
    await staleReply(ctx, 'stale');
    return true;
  }

  const actor = sessions.identitiesFromContext(ctx)[0] || (ctx && ctx.sender) || 'unknown';
  if (!sessions.allowRate(`miniapp:${session.sessionId}:${actor}`, 300)) {
    logger.info({ app: parsed.app, sessionId: parsed.sessionId }, 'ação de mini-app limitada por frequência');
    return true;
  }

  return withLock(`miniapp:${session.sessionId}`, async () => {
    const fresh = sessions.get(session.sessionId);
    if (!fresh) {
      await staleReply(ctx, 'expired');
      return true;
    }
    if (!sessions.belongsTo(fresh, ctx)) return true;
    if (Number(parsed.revision) !== Number(fresh.revision)) {
      await staleReply(ctx, 'stale');
      return true;
    }

    fresh.lastActionAt = Date.now();
    sessions.touch(fresh);

    try {
      await app.onAction(ctx, fresh, parsed.action, {
        source: meta.source || 'interactive',
        payload: meta.payload || null,
      });
    } catch (err) {
      logger.error(
        {
          app: parsed.app,
          sessionId: parsed.sessionId,
          action: parsed.action,
          err: err && err.message,
        },
        'erro isolado em mini-app'
      );
      try {
        if (typeof app.onError === 'function') await app.onError(ctx, fresh, err);
        else await ctx.reply('⚠️ O mini-app encontrou um erro. Tente novamente em instantes.', { promo: false });
      } catch (_) {}
    }
    return true;
  });
}

async function handleButton(ctx, id, payload) {
  const parsed = parseActionId(id);
  if (!parsed) return false;
  return dispatchAction(ctx, parsed, null, { source: 'interactive', payload });
}

async function handleText(ctx) {
  const active = sessions.listForContext(ctx);
  if (!active.length) return false;

  for (const session of active) {
    const app = getApp(session.app);
    if (!app || typeof app.parseText !== 'function') continue;

    let action = null;
    try {
      action = await app.parseText(ctx, session);
    } catch (err) {
      logger.warn({ app: session.app, err: err && err.message }, 'parseText de mini-app falhou');
      continue;
    }

    if (!action) continue;
    return dispatchAction(ctx, session, action, { source: 'text' });
  }
  return false;
}

function attach(buttonHandler) {
  if (attached) return true;
  if (!buttonHandler || typeof buttonHandler.registerPrefix !== 'function') {
    throw new Error('buttonHandler sem suporte a rotas por prefixo');
  }
  const ok = buttonHandler.registerPrefix(APP_PREFIX, handleButton);
  attached = ok || buttonHandler.hasPrefix(APP_PREFIX);
  return attached;
}


// Um único observador de lifecycle para todos os mini-apps. O janitor continua
// sendo o único scheduler; cada app pode apenas reagir ao encerramento.
sessions.onRemove((session, reason) => {
  const app = getApp(session && session.app);
  if (!app || typeof app.onSessionRemoved !== 'function') return;
  try {
    app.onSessionRemoved(session, reason);
  } catch (err) {
    logger.warn(
      { app: session && session.app, sessionId: session && session.sessionId, reason, err: err && err.message },
      'hook de encerramento de mini-app falhou'
    );
  }
});

function stats() {
  return {
    apps: [...apps.keys()].sort(),
    attached,
    sessions: sessions.stats(),
  };
}

module.exports = {
  APP_PREFIX,
  registerApp,
  getApp,
  actionId,
  parseActionId,
  dispatchAction,
  handleButton,
  handleText,
  attach,
  stats,
};
