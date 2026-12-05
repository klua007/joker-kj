/**
 * utils/userInterface.js — FONTE ÚNICA da interface por usuário do Joker KJ.
 *
 * Todo caminho de MENU (principal, categorias, admin, jogos, IA, downloads,
 * confirmações, listas de opção) deve passar por aqui. Fluxo:
 *
 *   comando → sender → preferência (por usuário) → suporte do contexto →
 *   render → send → log de erro/fallback
 *
 * API pública (o pedido):
 *   getUserInterface(userId)              → modo efetivo de UM usuário
 *   renderMenu(userId, menuData)          → qual renderizador usar
 *   sendInterfaceMessage(userId, messageData) → envio com fallback
 *
 * Modos:
 *   text      TEXTO — padrão absoluto. Imagem do menu + texto completo.
 *   buttons   BOTÃO — listas/botões convencionais que já existem (nav/lista).
 *   buttons2  BOTÃO NOVO — botões interativos nativos (quick_reply/cta_url).
 *   html      HTML — card richResponseMessage (menus/html).
 *
 * Regras que este módulo garante:
 *   - preferência é INDIVIDUAL e global para aquela pessoa (todos os chats);
 *   - quem nunca escolheu, escolheu algo inválido ou cujo formato não é
 *     suportado no momento cai em TEXTO — nunca fica sem menu;
 *   - um usuário mudando de modo JAMAIS altera outro (a chave é o JID);
 *   - o modo seguro bloqueia buttons/buttons2/html e o fallback é TEXTO;
 *   - a imagem do menu é enviada com o TEXTO (legenda), nunca "sumida".
 */

'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG = require('../config');
const prefs = require('../database/userInterfacePrefs');
const safety = require('./safety');
const logger = require('./logger').child('interface');

const MODES = prefs.MODES;
const DEFAULT_MODE = prefs.DEFAULT_MODE;

/**
 * Normaliza as identidades do usuário (aceita ctx inteiro, string, array).
 * @returns {{aliases:string[], canonical:string}}
 */
function identitiesOf(userId) {
  // array = lista de identidades (String é iterável e NÃO pode cair aqui)
  let input = userId;
  // contexto completo: identidades resolvidas; o chat NUNCA vira identidade
  if (userId && typeof userId === 'object' && !Array.isArray(userId)) {
    input = userId.identidades && userId.identidades.length ? userId.identidades : [userId.sender];
  }
  const aliases = prefs.aliasList(input || []);
  return { aliases, canonical: prefs.canonicalOf(aliases) };
}

/**
 * Motivo pelo qual um formato pode não ser suportado AGORA neste contexto.
 * @returns {{supported:boolean, reason:string}}
 */
function supportOf(mode, ctx = {}) {
  if (mode === 'text') return { supported: true, reason: '' };
  if (mode === 'lista') {
    // lista nativa: respeita o modo seguro e precisa de sendMessage
    if (safety.blocksInteractive()) {
      return { supported: false, reason: 'modo seguro bloqueia listas nativas' };
    }
    if (!ctx || !ctx.socket || typeof ctx.socket.sendMessage !== 'function') {
      return { supported: false, reason: 'socket sem envio de mensagens' };
    }
    return { supported: true, reason: '' };
  }
  if (mode === 'buttons' || mode === 'buttons2') {
    if (safety.blocksInteractive()) {
      return { supported: false, reason: 'modo seguro bloqueia botões/listas' };
    }
    if (!ctx || !ctx.socket || typeof ctx.socket.sendMessage !== 'function') {
      return { supported: false, reason: 'socket sem envio de mensagens' };
    }
    return { supported: true, reason: '' };
  }
  if (mode === 'html') {
    if (safety.blocksRichCards()) {
      return { supported: false, reason: 'modo seguro bloqueia cards HTML' };
    }
    const menuFormat = require('./menuFormat');
    if (!menuFormat.htmlPermitido()) {
      return { supported: false, reason: 'card HTML desabilitado' };
    }
    if (!ctx || !ctx.socket || typeof ctx.socket.relayMessage !== 'function') {
      return { supported: false, reason: 'socket sem relayMessage (card indisponível)' };
    }
    return { supported: true, reason: '' };
  }
  return { supported: false, reason: modesInvalidReason(mode) };
}

function modesInvalidReason(mode) {
  return `formato desconhecido (${mode || 'vazio'}) → texto`;
}

/**
 * Modo efetivo de um usuário NESTE contexto.
 *
 * @param {string|string[]|object} userId JID, identidades ou ctx
 * @param {object} [ctx] contexto do comando (suporte de formato)
 * @returns {{userId:string|null, mode:string, saved:string|null, source:string,
 *            supported:boolean, reason:string, label:string}}
 */
function getUserInterface(userId, ctx = {}) {
  const { aliases, canonical } = identitiesOf(userId);
  const stored = prefs.get(aliases);
  const saved = stored.source === 'saved' ? stored.mode : null;

  // Nada escolhido → LISTA NATIVA (padrão do produto).
  let mode = saved || DEFAULT_MODE;
  let source = saved ? 'saved' : 'default';
  let support = supportOf(mode, ctx);

  // Preferência salva que não roda aqui → TEXTO neste contexto. O modo salvo
  // continua salvo (ele vale de novo quando o formato estiver disponível).
  if (!support.supported) {
    // O padrão também pode não rodar aqui (ex.: modo seguro) → TEXTO, que sempre roda.
    return {
      userId: stored.userId || canonical || null,
      mode: 'text',
      saved,
      source: saved ? 'fallback' : 'default',
      supported: false,
      reason: support.reason,
      label: prefs.labelOf('text'),
    };
  }

  return {
    userId: stored.userId || canonical || null,
    mode,
    saved,
    source,
    supported: true,
    reason: '',
    label: prefs.labelOf(mode),
  };
}

/** Atalho: só o modo efetivo (string). */
function modeOf(userId, ctx) {
  return getUserInterface(userId, ctx).mode;
}

/**
 * Renderizadores disponíveis por modo.
 * `menuData` carrega tudo que o formato precisa; cada renderizador usa o que
 * entende e nunca inventa dados.
 */
function resolveRenderer(mode) {
  switch (mode) {
    case 'html':
      return 'html';
    case 'buttons':
      return 'buttons';
    case 'buttons2':
      return 'buttons2';
    case 'lista':
      return 'lista';
    case 'text':
    default:
      return 'text';
  }
}

/**
 * Qual renderizador usar para este usuário/menu.
 * @param {string|string[]|object} userId
 * @param {object} menuData { kind, categoria, foco, forceText, ... }
 * @param {object} [ctx]
 * @returns {{renderer:'text'|'buttons'|'buttons2'|'html', interface:object, menuData:object}}
 */
function renderMenu(userId, menuData = {}, ctx = {}) {
  const who = getUserInterface(userId, ctx || menuData.ctx || {});
  const forceText = Boolean(menuData.forceText || (ctx && ctx.forceTextMenu));
  const kind = String(menuData.kind || 'main');

  // HTML só faz sentido para MENUS reais do registro. Confirmações, listas de
  // opção e respostas simples NUNCA viram card (não forçar HTML).
  const htmlCapable = kind === 'main' || kind === 'admin' || kind === 'membros' || kind === 'categoria' || kind === 'owner';
  const mode = forceText ? 'text' : who.mode === 'html' && !htmlCapable ? 'text' : who.mode;

  return {
    renderer: resolveRenderer(mode),
    interface: { ...who, mode, label: prefs.labelOf(mode) },
    menuData,
  };
}

/* ------------------------------------------------------------------ */
/* Imagem do menu (imagem + legenda NA MESMA mensagem no TEXTO)        */
/* ------------------------------------------------------------------ */

let jimpModule = null;
let thumbCache = new Map();

/** Carrega jimp uma única vez (já é dependência do projeto). */
function jimp() {
  if (jimpModule === null) {
    try {
      jimpModule = require('jimp');
    } catch (_) {
      jimpModule = false;
    }
  }
  return jimpModule;
}

/**
 * Miniatura JPEG (Buffer) da imagem do menu para o cabeçalho de mensagens
 * interativas — o vendor prepara mídia a partir de Buffer (não de data URI).
 * Nunca lança: sem jimp ou sem imagem, devolve null.
 */
async function thumbnailBuffer(imagePath, maxPx = 64) {
  const key = `${imagePath}|${maxPx}`;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const Jimp = jimp();
  if (!Jimp || !imagePath || !fs.existsSync(imagePath)) return null;
  try {
    const img = await Jimp.read(imagePath);
    img.scaleToFit(maxPx, maxPx).quality(70);
    const buf = await img.getBufferAsync(Jimp.MIME_JPEG);
    if (thumbCache.size > 8) thumbCache.clear();
    thumbCache.set(key, buf);
    return buf;
  } catch (_) {
    return null;
  }
}

/** Compatibilidade: miniatura como data URI (usada só em diagnóstico). */
async function thumbnailDataUri(imagePath, maxPx = 64) {
  const buf = await thumbnailBuffer(imagePath, maxPx);
  return buf ? `data:image/jpeg;base64,${buf.toString('base64')}` : null;
}

/**
 * Resolve a imagem do menu por chave ('main', 'admin', …) com diagnóstico.
 * @returns {{path:string|null, reason:string}}
 */
function resolveMenuImage(key) {
  try {
    const menuImage = require('./menuImage');
    const candidate = menuImage.resolve(key || 'main');
    if (!candidate) {
      return { path: null, reason: `nenhuma imagem configurada para "${key || 'main'}"` };
    }
    try {
      const st = fs.statSync(candidate);
      if (!st.isFile() || st.size <= 0) return { path: null, reason: `imagem inválida: ${path.basename(candidate)}` };
      fs.accessSync(candidate, fs.constants.R_OK);
    } catch (err) {
      return { path: null, reason: `imagem ilegível: ${path.basename(candidate)} (${err && err.code})` };
    }
    return { path: candidate, reason: 'ok' };
  } catch (err) {
    return { path: null, reason: `erro ao resolver imagem: ${(err && err.message) || err}` };
  }
}

/**
 * Envia TEXTO com a imagem do menu na MESMA mensagem (legenda).
 * Se o WhatsApp recusar a legenda gigante, cai para texto puro — nunca
 * "foto solta + texto separado", e o motivo fica no log.
 *
 * @returns {{image:boolean, caption:boolean, reason:string}}
 */
async function sendTextWithMenuImage(ctx, text, options = {}) {
  const key = options.imageKey || 'main';
  const { path: imagePath, reason } = resolveMenuImage(key);

  if (!imagePath) {
    logger.info({ imageKey: key, reason }, '[UI] menu TEXTO sem imagem — enviando só o texto');
    await replyLong(ctx, text, options);
    return { image: false, caption: false, reason };
  }

  try {
    // `ctx.sendImage` já aplica o prefixo do dono na legenda (prefixText)
    await ctx.sendImage(imagePath, String(text || ''), {
      promo: options.promo !== false,
    });
    return { image: true, caption: true, reason: 'ok' };
  } catch (err) {
    logger.warn(
      { imageKey: key, err: (err && err.message) || String(err) },
      '[UI] imagem do menu falhou — caindo para texto puro (motivo registrado)'
    );
    await replyLong(ctx, text, options);
    return { image: false, caption: false, reason: `envio falhou: ${(err && err.message) || err}` };
  }
}

/**
 * Resposta textual que respeita o limite prático do WhatsApp (~60k) e nunca
 * some: se passar, envia em partes numeradas.
 */
async function replyLong(ctx, text, options = {}) {
  const value = String(text === undefined || text === null ? '' : text);
  const chunks = [];
  const LIMIT = 38000;
  if (value.length <= LIMIT) chunks.push(value);
  else {
    let rest = value;
    while (rest.length > LIMIT) {
      let cut = rest.lastIndexOf('\n', LIMIT);
      if (cut < LIMIT * 0.5) cut = LIMIT;
      chunks.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest) chunks.push(rest);
  }
  for (let i = 0; i < chunks.length; i++) {
    await ctx.reply(chunks[i], options.replyOptions || {});
  }
  return chunks.length;
}

/* ------------------------------------------------------------------ */
/* BOTÃO NOVO — botões interativos nativos (mantém o "tema" atual)     */
/* ------------------------------------------------------------------ */

/**
 * Envia texto + botões nativos (quick_reply / cta_url / cta_copy).
 * O headroom de imagem usa a miniatura do menu (JPEG base64) — o vendor
 * transforma `{image}` + `interactiveButtons` numa interactiveMessage com
 * cabeçalho de mídia (caminho já existente e testado).
 *
 * @returns {Promise<boolean>} true = enviou; false = quem chamou faz o fallback
 */
async function sendNativeButtons(ctx, { text, title, footer, buttons = [], imageKey = 'main', quoted }) {
  if (!ctx || !ctx.socket || typeof ctx.socket.sendMessage !== 'function') return false;
  if (safety.blocksInteractive()) return false;

  const list = (Array.isArray(buttons) ? buttons : []).filter(Boolean).slice(0, 3);
  if (!list.length) return false;
  // texto de botões também leva o prefixo do dono
  const prefixText = require('./prefixText');
  text = prefixText.aplicar(String(text || ''), ctx);

  /*
   * imagem do menu NO CABEÇALHO = tela de imagem + botões (o mesmo caminho
   * nativo já usado pelas listas). O nível de apresentação fica em
   * utils/interactive.js; aqui só decidimos o formato.
   */
  const imagePath = resolveMenuImage(imageKey || 'main').path;
  const image = imagePath ? await thumbnailBuffer(imagePath, 96) : null;

  try {
    const ok = await require('./interactive').sendQuickButtons(ctx.socket, ctx.remoteJid, {
      text,
      title,
      footer,
      buttons: list,
      image,
      quoted: quoted === undefined ? ctx.message : quoted,
    });
    if (ok) return true;
  } catch (err) {
    logger.warn({ err: (err && err.message) || String(err) }, '[UI] BOTÃO NOVO falhou');
  }

  logger.warn('[UI] BOTÃO NOVO não entregue — fallback para TEXTO');
  return false;
}

/** Botões padrão de navegação (o "tema" visual atual, sem redesenho). */
function navigationButtons() {
  const commandButtons = require('./commandButtons');
  return [
    commandButtons.quickReply('📋 Menu completo', 'lua:ui:menucompleto'),
    commandButtons.quickReply('🎮 Jogos', 'lua:ui:jogos'),
    commandButtons.quickReply('📥 Downloads', 'lua:ui:downloads'),
  ];
}

/* ------------------------------------------------------------------ */
/* API de envio — sendInterfaceMessage                                 */
/* ------------------------------------------------------------------ */

/**
 * Envia uma mensagem de interface já decidida, com fallback em cascata:
 * formato pedido → TEXTO (com imagem). Sempre devolve o que ACONTECEU para o
 * chamador poder logar/exibir; nunca lança para o comando quebrar.
 *
 * messageData:
 *   { kind, text, imageKey, html?, buttons?, title?, footer?, categoria?,
 *     foco?, sendHtml?, sendList?, sendButtons?, forceText?, promo? }
 *
 * @returns {Promise<{sent:boolean, mode:string, fallback:boolean, reason:string}>}
 */
async function sendInterfaceMessage(userId, messageData = {}) {
  const ctx = messageData.ctx || {};
  const requested = messageData.mode;
  const decision = renderMenu(userId, messageData, ctx);
  const target = requested && MODES.includes(requested) ? requested : decision.renderer;
  const prefix = (ctx && ctx.prefix) || '!';

  const done = (sent, mode, fallback, reason) => ({ sent, mode, fallback, reason });

  /* ---------------- HTML ---------------- */
  if (target === 'html') {
    const supported = supportOf('html', ctx).supported;
    if (supported && typeof messageData.sendHtml === 'function') {
      try {
        const ok = await messageData.sendHtml();
        if (ok) return done(true, 'html', false, '');
        return await textFallback('HTML não entregue');
      } catch (err) {
        return await textFallback(`HTML falhou: ${(err && err.message) || err}`);
      }
    }
    return await textFallback('HTML indisponível neste contexto');
  }

  /* ---------------- BOTÃO / BOTÃO NOVO ---------------- */
  if (target === 'buttons' || target === 'buttons2') {
    const support = supportOf(target, ctx);
    if (support.supported && typeof messageData.sendInteractive === 'function') {
      try {
        const ok = await messageData.sendInteractive(target);
        if (ok) return done(true, target, false, '');
        return await textFallback(`${target}: lista não entregue`);
      } catch (err) {
        return await textFallback(`${target} falhou: ${(err && err.message) || err}`);
      }
    }
    if (target === 'buttons2' && support.supported && messageData.buttons) {
      const ok = await sendNativeButtons(ctx, {
        text: messageData.text,
        title: messageData.title,
        footer: messageData.footer,
        buttons: messageData.buttons,
        imageKey: messageData.imageKey,
      });
      if (ok) return done(true, 'buttons2', false, '');
      return await textFallback('BOTÃO NOVO não entregue');
    }
    return await textFallback(support.reason || `${target} indisponível`);
  }

  /* ---------------- TEXTO (padrão absoluto) ---------------- */
  return await textFallback('');

  async function textFallback(reason) {
    const text = String(messageData.text === undefined || messageData.text === null ? '' : messageData.text);
    if (!text) return done(false, 'text', true, reason || 'sem texto de fallback');
    if (reason) {
      logger.info({ reason, userId: decision.interface.userId }, '[UI] fallback para TEXTO');
    }
    if (typeof ctx.sendImage === 'function') {
      const res = await sendTextWithMenuImage(ctx, text, {
        imageKey: messageData.imageKey || 'main',
        promo: messageData.promo,
      });
      return done(true, 'text', Boolean(reason), res.reason);
    }
    await replyLong(ctx, text);
    return done(true, 'text', Boolean(reason), reason || 'sem ctx.sendImage');
  }
}

/* ------------------------------------------------------------------ */
/* Descrição para comandos/status                                      */
/* ------------------------------------------------------------------ */

/** Texto padrão de resposta a um comando de modo. */
function describe(userId, ctx = {}) {
  const who = getUserInterface(userId, ctx);
  return {
    ...who,
    modes: MODES.map((m) => ({ mode: m, label: prefs.labelOf(m), active: m === who.mode })),
  };
}

module.exports = {
  MODES,
  DEFAULT_MODE,
  identitiesOf,
  supportOf,
  getUserInterface,
  modeOf,
  resolveRenderer,
  renderMenu,
  resolveMenuImage,
  thumbnailBuffer,
  thumbnailDataUri,
  sendTextWithMenuImage,
  sendNativeButtons,
  navigationButtons,
  replyLong,
  sendInterfaceMessage,
  describe,
};
