/**
 * apps/core/sessions.js — sessões reutilizáveis para mini-apps do Joker KJ.
 *
 * Regras:
 * - isolamento por app + chat + identidade do usuário;
 * - sem setTimeout por sessão: a limpeza usa o janitor global do Joker;
 * - uma sessão ativa por app/chat/usuário, sem impedir outros mini-apps;
 * - PN/LID e sufixos de dispositivo são indexados pelas identidades já
 *   resolvidas pelo commandHandler;
 * - revision é usada para invalidar ações de telas antigas.
 */

'use strict';

const crypto = require('crypto');
const janitor = require('../../utils/janitor');
const legacySession = require('../../utils/session');

const DEFAULT_TTL_MS = 10 * 60 * 1000;
const MAX_SESSIONS = 2000;
const RATE_RETENTION_MS = 15 * 60 * 1000;

const sessions = new Map(); // sessionId -> session
const byIdentity = new Map(); // `${app}|${chatId}|${identity}` -> sessionId
const rate = new Map(); // arbitrary key -> timestamp
const removeListeners = new Set(); // observadores leves de lifecycle

function cleanPart(value, fallback = '') {
  const s = String(value == null ? fallback : value).trim();
  return s;
}

function appName(value) {
  const s = cleanPart(value).toLowerCase();
  if (!/^[a-z0-9_-]{1,32}$/.test(s)) {
    throw new TypeError('mini-app inválido');
  }
  return s;
}

function sessionId() {
  return `ja_${crypto.randomBytes(9).toString('base64url')}`;
}

function identityVariants(ids) {
  const input = Array.isArray(ids) ? ids : [ids];
  const out = [];
  const push = (v) => {
    const s = cleanPart(v);
    if (s && !out.includes(s)) out.push(s);
  };

  for (const id of input) {
    push(id);
    try {
      for (const v of legacySession.variacoes(id)) push(v);
    } catch (_) {}
  }

  return out;
}

function identityIndexKey(app, chatId, identity) {
  return `${app}|${chatId}|${identity}`;
}

function identitiesFromContext(ctx) {
  return identityVariants(
    ctx && Array.isArray(ctx.identidades) && ctx.identidades.length
      ? ctx.identidades
      : [ctx && ctx.sender]
  );
}

function deindex(s) {
  if (!s) return;
  for (const identity of s.identityKeys || []) {
    const k = identityIndexKey(s.app, s.chatId, identity);
    if (byIdentity.get(k) === s.sessionId) byIdentity.delete(k);
  }
}

function remove(id, reason = 'deleted') {
  const s = sessions.get(String(id || ''));
  if (!s) return null;
  sessions.delete(s.sessionId);
  deindex(s);
  s.status = s.status === 'finished' ? s.status : reason;
  s.closedAt = Date.now();

  // Observadores são síncronos e isolados para o janitor nunca depender deles.
  for (const listener of removeListeners) {
    try {
      listener(s, reason);
    } catch (_) {}
  }

  return s;
}

function onRemove(listener) {
  if (typeof listener !== 'function') throw new TypeError('listener de sessão inválido');
  removeListeners.add(listener);
  return () => removeListeners.delete(listener);
}

function prune(now = Date.now()) {
  let removed = 0;
  for (const [id, s] of sessions) {
    if (!s || now >= Number(s.expiresAt || 0)) {
      remove(id, 'expired');
      removed++;
    }
  }

  for (const [k, at] of rate) {
    if (now - at > RATE_RETENTION_MS) rate.delete(k);
  }

  if (sessions.size > MAX_SESSIONS) {
    const ordered = [...sessions.values()].sort(
      (a, b) => Number(a.lastInteraction || 0) - Number(b.lastInteraction || 0)
    );
    const excess = sessions.size - MAX_SESSIONS;
    for (let i = 0; i < excess; i++) {
      if (ordered[i]) remove(ordered[i].sessionId, 'evicted');
    }
  }

  return removed;
}

janitor.register('mini-app-sessions', prune, 60 * 1000);

function get(id, options = {}) {
  const s = sessions.get(String(id || '')) || null;
  if (!s) return null;
  if (Date.now() >= s.expiresAt) {
    remove(s.sessionId, 'expired');
    return null;
  }
  if (options.touch) touch(s);
  return s;
}

function getForContext(app, ctx, options = {}) {
  const name = appName(app);
  const chatId = cleanPart(ctx && ctx.remoteJid);
  if (!chatId) return null;

  prune();
  for (const identity of identitiesFromContext(ctx)) {
    const id = byIdentity.get(identityIndexKey(name, chatId, identity));
    const s = id ? get(id, options) : null;
    if (s) return s;
  }
  return null;
}

function listForContext(ctx) {
  const chatId = cleanPart(ctx && ctx.remoteJid);
  if (!chatId) return [];
  const identities = new Set(identitiesFromContext(ctx));
  const out = [];
  for (const s of sessions.values()) {
    if (s.chatId !== chatId) continue;
    if ((s.identityKeys || []).some((id) => identities.has(id))) out.push(s);
  }
  return out.sort((a, b) => Number(b.lastInteraction || 0) - Number(a.lastInteraction || 0));
}

function belongsTo(s, ctx) {
  if (!s || !ctx) return false;
  if (String(s.chatId) !== String(ctx.remoteJid || '')) return false;
  const ids = new Set(identitiesFromContext(ctx));
  return (s.identityKeys || []).some((id) => ids.has(id));
}

function create({ app, chatId, userId, identities, ttlMs = DEFAULT_TTL_MS, initial = {} }) {
  const name = appName(app);
  const chat = cleanPart(chatId);
  const user = cleanPart(userId);
  if (!chat || !user) throw new TypeError('chatId e userId são obrigatórios');

  prune();

  const ids = identityVariants([user, ...(Array.isArray(identities) ? identities : [])]);
  if (!ids.length) throw new TypeError('identidade do usuário ausente');

  // Uma sessão por app/chat/pessoa. Remove qualquer forma equivalente anterior.
  for (const identity of ids) {
    const oldId = byIdentity.get(identityIndexKey(name, chat, identity));
    if (oldId) remove(oldId, 'replaced');
  }

  const now = Date.now();
  const ttl = Math.max(60 * 1000, Number(ttlMs) || DEFAULT_TTL_MS);
  const id = sessionId();
  const s = {
    sessionId: id,
    app: name,
    chatId: chat,
    userId: user,
    identityKeys: ids,

    currentQuestion: null,
    questionId: null,
    answers: [],
    progress: 0,

    startedAt: now,
    lastInteraction: now,
    expiresAt: now + ttl,
    ttlMs: ttl,
    status: 'starting',
    revision: 0,
    lastActionAt: 0,

    ...initial,
  };

  // Campos estruturais não podem ser sobrescritos por initial.
  s.sessionId = id;
  s.app = name;
  s.chatId = chat;
  s.userId = user;
  s.identityKeys = ids;
  s.startedAt = now;
  s.lastInteraction = now;
  s.expiresAt = now + ttl;
  s.ttlMs = ttl;
  s.revision = Number.isInteger(s.revision) && s.revision >= 0 ? s.revision : 0;
  s.answers = Array.isArray(s.answers) ? s.answers : [];

  sessions.set(id, s);
  for (const identity of ids) {
    byIdentity.set(identityIndexKey(name, chat, identity), id);
  }

  prune();
  return s;
}

function touch(s, ttlMs) {
  if (!s || !sessions.has(s.sessionId)) return null;
  const now = Date.now();
  const ttl = Math.max(60 * 1000, Number(ttlMs) || Number(s.ttlMs) || DEFAULT_TTL_MS);
  s.lastInteraction = now;
  s.expiresAt = now + ttl;
  s.ttlMs = ttl;
  return s;
}

function bumpRevision(s) {
  if (!s || !sessions.has(s.sessionId)) return null;
  s.revision = Math.max(0, Number(s.revision) || 0) + 1;
  touch(s);
  return s.revision;
}

function allowRate(key, intervalMs) {
  const k = cleanPart(key);
  if (!k) return true;
  const wait = Math.max(0, Number(intervalMs) || 0);
  const now = Date.now();
  const last = rate.get(k) || 0;
  if (wait && now - last < wait) return false;
  rate.set(k, now);
  return true;
}

function stats() {
  const byApp = {};
  for (const s of sessions.values()) byApp[s.app] = (byApp[s.app] || 0) + 1;
  return {
    total: sessions.size,
    indexed: byIdentity.size,
    byApp,
    ttlMs: DEFAULT_TTL_MS,
  };
}

module.exports = {
  DEFAULT_TTL_MS,
  MAX_SESSIONS,
  create,
  get,
  getForContext,
  listForContext,
  belongsTo,
  remove,
  onRemove,
  touch,
  bumpRevision,
  prune,
  allowRate,
  identityVariants,
  identitiesFromContext,
  stats,
};
