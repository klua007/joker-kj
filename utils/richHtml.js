/**
 * utils/richHtml.js — envia HTML visual (card de "bot IA") pelo WhatsApp.
 *
 * Replica a estrutura da referência técnica "cobrinha.js":
 *   botForwardedMessage → richResponseMessage → unifiedResponse
 *   → seção GenAIaeacdsnwHtmlPrimitive com o HTML no `payload`.
 *
 * O envio é via socket.relayMessage() (mesmo caminho do cobrinha). Se o
 * cliente do usuário não suportar esse tipo de card, o comando chamador
 * deve tratar o erro e responder por texto (fallback) — este módulo só
 * envia e propaga o erro.
 */

'use strict';

const crypto = require('crypto');


/*
 * Idempotência de Rich HTML — SOMENTE entrega repetida da MESMA ação.
 *
 * O problema real: alguns caminhos interativos entregam o mesmo clique duas
 * vezes (stanza duplicada/retransmitida) em paralelo. O relay deve sair uma
 * vez só nesse caso. Antes existia uma janela de 8s que suprimia também
 * pedidos LEGÍTIMOS e sequenciais (abrir o mesmo painel de jogo duas vezes
 * seguidas ficava sem card, em silêncio). Agora a supressão vale só enquanto
 * o MESMO conteúdo está EM VOO (promise pendente) — duas entregas simultâneas
 * colidem, duas ações sequenciais do usuário são sempre atendidas.
 *
 * `RICH_HTML_DEDUPE_MS` continua valendo como "carência" curta depois do
 * envio concluído (janela mínima de 1000ms para não atrapalhar nada); 0
 * desliga. A chave usa o HTML antes do response_id aleatório.
 */
const recentHtml = new Map();
const DEFAULT_DEDUPE_MS = 0;
const MAX_DEDUPE_ENTRIES = 256;

function dedupeWindowMs() {
  const raw = Number(process.env.RICH_HTML_DEDUPE_MS);
  if (Number.isFinite(raw) && raw >= 0 && raw <= 60000) {
    return Math.floor(raw);
  }
  return DEFAULT_DEDUPE_MS;
}

function pruneRecentHtml(now = Date.now()) {
  for (const [key, entry] of recentHtml) {
    if (!entry || entry.expiresAt <= now) recentHtml.delete(key);
  }
  while (recentHtml.size > MAX_DEDUPE_ENTRIES) {
    recentHtml.delete(recentHtml.keys().next().value);
  }
}

function htmlDedupeKey(jid, html, opts = {}) {
  return crypto
    .createHash('sha256')
    .update(String(jid || ''))
    .update('\0')
    .update(String(opts.title || ''))
    .update('\0')
    .update(String(html || ''))
    .digest('hex');
}

/** Monta o payload "botForwardedMessage" com o HTML. */
function buildHtmlMessage(html, opts = {}) {
  const title = opts.title || 'JOKER KJ';
  const botJid = opts.botJid || '867051314767696@bot';
  const trustedSources = opts.trustedSources || ['nixel.dev'];

  return {
    botForwardedMessage: {
      message: {
        richResponseMessage: {
          submessages: [{ messageType: 2, messageText: title }],
          messageType: 1,
          unifiedResponse: {
            data: Buffer.from(
              JSON.stringify({
                response_id: crypto.randomUUID(),
                sections: [
                  {
                    view_model: {
                      primitive: {
                        __typename: 'GenAIaeacdsnwHtmlPrimitive',
                        payload: html,
                        trusted_sources: trustedSources,
                      },
                      __typename: 'GenAISingleLayoutViewModel',
                    },
                  },
                ],
              }),
              'utf8'
            ),
          },
          contextInfo: {
            mentionedJid: [],
            groupMentions: [],
            statusAttributions: [],
            forwardingScore: 1,
            isForwarded: true,
            forwardedAiBotMessageInfo: { botJid },
            forwardOrigin: 4,
          },
        },
      },
    },
  };
}

/** Envia o HTML via relayMessage. Lança o erro em caso de falha (para fallback).
 *
 * Padrão comprovado (cobrinha.js / ping.html.js do usuário): wrapper
 * `botForwardedMessage` + relayMessage com opções VAZIAS `{}`. Não usar
 * flags extras (AI/additionalNodes) — elas fazem o WhatsApp descartar o card.
 */
async function sendHtml(sock, jid, html, opts = {}) {
  if (!sock || typeof sock.relayMessage !== 'function') {
    throw new Error('relayMessage indisponível no socket');
  }
  // MODO SEGURO: este card se passa por resposta de "bot IA" da Meta
  // (botForwardedMessage + forwardedAiBotMessageInfo apontando para um @bot
  // falso). É payload que o cliente oficial nunca gera — e um dos gatilhos de
  // "conta restrita". Lançar aqui faz o chamador usar o fallback textual dele
  // (!ping2 e !tigrinho já têm fallback pronto).
  if (require('./safety').blocksRichCards()) {
    const err = new Error(
      'MODO SEGURO: card HTML (payload de bot IA) desativado para não gerar restrição de conta. ' +
        'Para reativar (assumindo o risco): ALLOW_RICH_CARDS=1 ou !freio seguro off.'
    );
    err.code = 'SAFE_MODE_RICH_CARD';
    throw err;
  }
  const now = Date.now();
  const ttl = dedupeWindowMs();
  pruneRecentHtml(now);

  const dedupeKey = htmlDedupeKey(jid, html, opts);
  const previous = recentHtml.get(dedupeKey);

  // 1) o MESMO payload ainda está em voo → é entrega duplicada da mesma ação
  if (previous && previous.promise) {
    console.log('[WA] Rich HTML duplicado suprimido', {
      targetJid: jid,
      title: opts.title || 'JOKER KJ',
      motivo: 'envio em voo',
    });
    return previous.promise;
  }

  // 2) carência opcional depois do envio (desligada por padrão)
  if (previous && ttl > 0 && previous.expiresAt > now) {
    console.log('[WA] Rich HTML duplicado suprimido', {
      targetJid: jid,
      title: opts.title || 'JOKER KJ',
      ttlMs: Math.max(0, previous.expiresAt - now),
    });
    return previous.result || { deduped: true };
  }

  const payload = buildHtmlMessage(html, opts);
  console.log('[PLAY CARD] relay payload', {
    targetJid: jid,
    payloadType: Object.keys(payload),
    messageType: Object.keys(payload.botForwardedMessage && payload.botForwardedMessage.message || {}),
  });
  console.log('[WA] chamando relayMessage (HTML)', { targetJid: jid });

  const entry = {
    expiresAt: now + ttl,
    promise: null,
    result: null,
  };

  const relayPromise = Promise.resolve(
    sock.relayMessage(jid, payload, {})
  );

  entry.promise = relayPromise;
  recentHtml.set(dedupeKey, entry);

  try {
    const result = await relayPromise;
    entry.promise = null;
    entry.result = result || { sent: true };

    console.log('[WA] relayMessage resolveu (HTML)', {
      targetJid: jid,
      hasResult: Boolean(result),
      id: result && result.key && result.key.id
        ? String(result.key.id).slice(0, 32)
        : undefined,
    });

    return result || entry.result;
  } catch (err) {
    // Falha real não deve bloquear uma nova tentativa legítima.
    recentHtml.delete(dedupeKey);
    throw err;
  }
}

module.exports = { buildHtmlMessage, sendHtml };
