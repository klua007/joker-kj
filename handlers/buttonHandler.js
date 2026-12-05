/**
 * handlers/buttonHandler.js — roteador único de botões/listas.
 *
 * - IDs padronizados: "lua:<namespace>:<ação>" (ex.: lua:menu:games)
 * - valida o ID antes de executar
 * - não registra o mesmo handler duas vezes
 * - captura erros para nunca derrubar o bot
 */

'use strict';

const logger = require('../utils/logger').child('buttons');
const { getInteractivePayload } = require('../utils/messages');
const errorHandler = require('./errorHandler');

const handlers = new Map(); // id -> { handler, registeredAt }
const prefixHandlers = new Map(); // prefix -> { handler, registeredAt }

// aceita 'lua:menu:general' (estilo antigo) e 'lua_commands' (IDs estáveis de lista)
const ID_PATTERN = /^lua[a-z0-9:_-]+$/i;

/** Registra um handler para um ID de botão/lista. */
function register(id, handler) {
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    logger.warn({ id }, 'ID de botão inválido (deve casar com lua:...)');
    return false;
  }
  if (typeof handler !== 'function') {
    logger.warn({ id }, 'handler não é função');
    return false;
  }
  if (handlers.has(id)) {
    logger.warn({ id }, 'handler duplicado ignorado');
    return false;
  }
  handlers.set(id, { handler, registeredAt: Date.now() });
  return true;
}


/**
 * Registra uma rota por prefixo para IDs dinâmicos.
 * Ex.: lua:app: -> mini-app runtime.
 * Mantém os handlers exatos como prioridade e evita registrar um handler
 * diferente para cada pergunta/sessão.
 */
function registerPrefix(prefix, handler) {
  const p = String(prefix || '');
  if (!p || !p.endsWith(':') || !ID_PATTERN.test(p + 'x')) {
    logger.warn({ prefix: p }, 'prefixo de botão inválido');
    return false;
  }
  if (typeof handler !== 'function') {
    logger.warn({ prefix: p }, 'handler de prefixo não é função');
    return false;
  }
  if (prefixHandlers.has(p)) {
    logger.warn({ prefix: p }, 'handler de prefixo duplicado ignorado');
    return false;
  }
  prefixHandlers.set(p, { handler, registeredAt: Date.now() });
  return true;
}

function hasPrefix(prefix) {
  return prefixHandlers.has(String(prefix || ''));
}

function unregisterPrefix(prefix) {
  return prefixHandlers.delete(String(prefix || ''));
}

function findPrefixHandler(id) {
  let found = null;
  for (const [prefix, entry] of prefixHandlers) {
    if (!String(id).startsWith(prefix)) continue;
    if (!found || prefix.length > found.prefix.length) found = { prefix, entry };
  }
  return found;
}

function has(id) {
  return handlers.has(id);
}

function count() {
  return handlers.size;
}

function unregister(id) {
  return handlers.delete(id);
}

/**
 * Processa uma mensagem de resposta interativa.
 * @returns {Promise<boolean>} true se a mensagem era um botão/lista e foi tratada
 */
async function process(ctx) {
  const payload = getInteractivePayload(ctx.message);
  if (!payload || !payload.id) return false;

  const exact = handlers.get(payload.id);
  const dynamic = exact ? null : findPrefixHandler(payload.id);
  const entry = exact || (dynamic && dynamic.entry);
  if (!entry) {
    logger.warn({ id: payload.id, type: payload.type }, 'resposta interativa sem handler registrado');
    return false;
  }

  logger.info(
    { tag: 'BUTTONS', id: payload.id, user: ctx.sender, type: payload.type, dynamic: !!dynamic },
    `[JOKER KJ][BUTTONS] Interação recebida: ${payload.id}`
  );
  try {
    if (dynamic) await entry.handler(ctx, payload.id, payload);
    else await entry.handler(ctx);
  } catch (err) {
    await errorHandler.handle(ctx, err, { name: `button:${payload.id}` });
  }
  return true;
}

/** Lista os IDs registrados (para debug/auditoria). */
function listIds() {
  return [...handlers.keys()].sort();
}

module.exports = { register, unregister, has, count, process, listIds, registerPrefix, unregisterPrefix, hasPrefix };
