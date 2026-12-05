'use strict';

/**
 * utils/promoButton.js
 *
 * CTA global enviado após a execução dos comandos.
 *
 * Configuração persistida em database/settings:
 *   promo_enabled
 *   promo_kind      -> group | channel
 *   promo_url
 *   promo_label
 *
 * O envio é independente da resposta principal do comando.
 * SAFE_MODE continua sendo respeitado: se interactive estiver bloqueado,
 * cai para um link textual.
 */

const settings = require('../database/settings');
const safety = require('./safety');
const logger = require('./logger').child('promoButton');

const KEYS = {
  enabled: 'promo_enabled',
  kind: 'promo_kind',
  url: 'promo_url',
  label: 'promo_label',
};

const DEFAULT_LABELS = {
  group: '👥 Entrar no grupo',
  channel: '📢 Seguir canal',
};

function kindName(kind) {
  return kind === 'channel' ? 'canal' : 'grupo';
}

function normalizeKind(value) {
  const v = String(value || '').trim().toLowerCase();

  if (['grupo', 'group', 'gp'].includes(v)) return 'group';
  if (['canal', 'channel'].includes(v)) return 'channel';

  return null;
}

function validateUrl(kind, value) {
  let parsed;

  try {
    parsed = new URL(String(value || '').trim());
  } catch (_) {
    return {
      ok: false,
      message: '❌ Link inválido.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      message: '❌ Use um link HTTPS do WhatsApp.',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname.replace(/\/+$/, '');

  if (kind === 'group') {
    if (
      host !== 'chat.whatsapp.com' ||
      !/^\/[^/]+$/.test(path)
    ) {
      return {
        ok: false,
        message:
          '❌ Link de grupo inválido.\n' +
          'Use algo como:\n' +
          'https://chat.whatsapp.com/SEU_CODIGO',
      };
    }
  }

  if (kind === 'channel') {
    if (
      host !== 'whatsapp.com' ||
      !/^\/channel\/[^/]+$/i.test(path)
    ) {
      return {
        ok: false,
        message:
          '❌ Link de canal inválido.\n' +
          'Use algo como:\n' +
          'https://whatsapp.com/channel/SEU_CODIGO',
      };
    }
  }

  return {
    ok: true,
    url: parsed.toString(),
  };
}

function getConfig() {
  const kind = normalizeKind(settings.get(KEYS.kind, '')) || null;
  const url = String(settings.get(KEYS.url, '') || '').trim();

  const fallbackLabel = kind ? DEFAULT_LABELS[kind] : '🔗 Abrir comunidade';
  const label = String(
    settings.get(KEYS.label, fallbackLabel) || fallbackLabel
  ).trim();

  return {
    enabled: settings.getBool(KEYS.enabled, false),
    kind,
    url,
    label: label.slice(0, 24),
    configured: !!(kind && url),
  };
}

function configure(kindInput, urlInput, labelInput = '') {
  const kind = normalizeKind(kindInput);

  if (!kind) {
    const err = new Error('PROMO_KIND_INVALID');
    err.publicMessage = '❌ Escolha *grupo* ou *canal*.';
    throw err;
  }

  const checked = validateUrl(kind, urlInput);

  if (!checked.ok) {
    const err = new Error('PROMO_URL_INVALID');
    err.publicMessage = checked.message;
    throw err;
  }

  const label =
    String(labelInput || '').trim() ||
    DEFAULT_LABELS[kind];

  settings.set(KEYS.kind, kind);
  settings.set(KEYS.url, checked.url);
  settings.set(KEYS.label, label.slice(0, 24));
  settings.set(KEYS.enabled, 'true');

  return getConfig();
}

function setEnabled(on) {
  if (on) {
    const cfg = getConfig();

    if (!cfg.configured) {
      const err = new Error('PROMO_NOT_CONFIGURED');
      err.publicMessage =
        '❌ Nenhum grupo ou canal foi configurado ainda.';
      throw err;
    }
  }

  settings.set(KEYS.enabled, on ? 'true' : 'false');
  return getConfig();
}

function setLabel(value) {
  const label = String(value || '').trim();

  if (!label) {
    const err = new Error('PROMO_LABEL_EMPTY');
    err.publicMessage = '❌ Informe o texto do botão.';
    throw err;
  }

  const cfg = getConfig();

  if (!cfg.configured) {
    const err = new Error('PROMO_NOT_CONFIGURED');
    err.publicMessage =
      '❌ Configure primeiro um grupo ou canal.';
    throw err;
  }

  settings.set(KEYS.label, label.slice(0, 24));
  return getConfig();
}

function textFallback(cfg) {
  const icon = cfg.kind === 'channel' ? '📢' : '👥';

  return [
    `${icon} *${cfg.label}*`,
    cfg.url,
  ].join('\n');
}

/**
 * Envia o CTA global.
 *
 * Nunca lança para o commandHandler.
 */
async function send(ctx, options = {}) {
  let cfg;

  try {
    cfg = getConfig();
  } catch (err) {
    logger.warn(
      { err: err && err.message },
      'falha ao carregar configuração da divulgação'
    );
    return false;
  }

  if (!cfg.enabled || !cfg.configured) return false;

  const sock = ctx && ctx.socket;
  const jid = ctx && ctx.remoteJid;

  if (!sock || !jid || typeof sock.sendMessage !== 'function') {
    return false;
  }

  // Modo seguro continua sendo respeitado.
  if (safety.blocksInteractive()) {
    try {
      await sock.sendMessage(
        jid,
        { text: textFallback(cfg) },
        { quoted: ctx.message }
      );
      return true;
    } catch (err) {
      logger.warn(
        {
          err: err && err.message,
          command: options.command,
        },
        'fallback textual da divulgação falhou'
      );
      return false;
    }
  }

  try {
    await sock.sendMessage(
      jid,
      {
        text:
          cfg.kind === 'channel'
            ? '🃏 *JOKER KJ • CANAL OFICIAL*'
            : '🃏 *JOKER KJ • GRUPO OFICIAL*',

        footer: '🃏 JOKER KJ • Comunidade',

        interactiveButtons: [
          {
            name: 'cta_url',
            buttonParamsJson: JSON.stringify({
              display_text: cfg.label,
              url: cfg.url,
              merchant_url: cfg.url,
            }),
          },
        ],
      },
      { quoted: ctx.message }
    );

    logger.info(
      {
        kind: cfg.kind,
        command: options.command || null,
        chat: jid,
      },
      '[PROMO_BUTTON_SENT]'
    );

    return true;
  } catch (err) {
    logger.warn(
      {
        err: err && err.message,
        command: options.command,
      },
      'CTA da divulgação falhou — usando link textual'
    );

    try {
      await sock.sendMessage(
        jid,
        { text: textFallback(cfg) },
        { quoted: ctx.message }
      );
      return true;
    } catch (_) {
      return false;
    }
  }
}


/**
 * Configuração ativa da divulgação.
 * Retorna null quando ela estiver desligada/incompleta.
 */
function activeConfig() {
  const cfg = getConfig();
  return cfg.enabled && cfg.configured ? cfg : null;
}

/**
 * Botão CTA pronto para ser colocado junto de outro nativeFlow.
 *
 * Ordem esperada no menu:
 *   1. single_select
 *   2. cta_url
 *
 * Assim o botão de grupo/canal aparece logo abaixo do botão da lista.
 */
function nativeButton() {
  const cfg = activeConfig();
  if (!cfg) return null;

  return {
    name: 'cta_url',
    buttonParamsJson: JSON.stringify({
      display_text: cfg.label,
      url: cfg.url,
      merchant_url: cfg.url,
    }),
  };
}

/**
 * Link textual usado quando nativeFlow não estiver disponível.
 */
function inlineText(cfgInput) {
  const cfg = cfgInput || activeConfig();
  if (!cfg) return '';

  const icon = cfg.kind === 'channel' ? '📢' : '👥';

  return `${icon} *${cfg.label}*\n${cfg.url}`;
}

/**
 * Menu textual + CTA NA MESMA mensagem.
 *
 * Se interativos estiverem liberados:
 *   texto + botão cta_url
 *
 * Se SAFE_MODE estiver ligado ou o nativeFlow falhar:
 *   texto + link visível
 */
async function sendIntegratedText(ctx, text, options = {}) {
  const cfg = activeConfig();

  if (!cfg) return false;

  const fallback = `${String(text)}\n\n${inlineText(cfg)}`;

  if (
    !ctx ||
    !ctx.socket ||
    !ctx.remoteJid ||
    typeof ctx.socket.sendMessage !== 'function'
  ) {
    return false;
  }

  if (safety.blocksInteractive()) {
    await ctx.reply(fallback, { promo: false });
    ctx.promoIntegrated = true;
    return true;
  }

  try {
    await ctx.socket.sendMessage(
      ctx.remoteJid,
      {
        text: String(text),
        footer: options.footer || '🃏 JOKER KJ • Comunidade',
        interactiveButtons: [
          nativeButton(),
        ].filter(Boolean),
      },
      {
        quoted: options.quoted === false
          ? undefined
          : ctx.message,
      }
    );

    ctx.promoIntegrated = true;
    return true;
  } catch (err) {
    logger.warn(
      {
        err: err && err.message,
      },
      'CTA integrado ao menu textual falhou — usando link no texto'
    );

    await ctx.reply(fallback, { promo: false });
    ctx.promoIntegrated = true;
    return true;
  }
}


/**
 * Configuração ativa da divulgação.
 */
function activeConfig() {
  const cfg = getConfig();

  if (!cfg.enabled || !cfg.configured) {
    return null;
  }

  return cfg;
}

/**
 * Native CTA usado dentro da MESMA mensagem da resposta.
 */
function nativeButton() {
  const cfg = activeConfig();

  if (!cfg) return null;

  return {
    name: 'cta_url',
    buttonParamsJson: JSON.stringify({
      display_text: cfg.label,
      url: cfg.url,
      merchant_url: cfg.url,
    }),
  };
}

/**
 * Texto usado quando aquele formato não suporta CTA nativo.
 */
function inlineText() {
  const cfg = activeConfig();

  if (!cfg) return '';

  const icon =
    cfg.kind === 'channel'
      ? '📢'
      : '👥';

  return `${icon} *${cfg.label}*\n${cfg.url}`;
}

/**
 * Acrescenta a divulgação à legenda da própria mídia.
 *
 * Não envia nenhuma mensagem.
 */
function mergeCaption(value) {
  const cfg = activeConfig();

  const original = String(value || '');

  if (!cfg) {
    return original;
  }

  const promo = inlineText();

  if (!promo) {
    return original;
  }

  if (!original.trim()) {
    return promo;
  }

  return `${original}\n\n${promo}`;
}

/**
 * Transforma uma resposta textual normal em:
 *
 *   resposta
 *   [ CTA ]
 *
 * usando a MESMA mensagem.
 *
 * SAFE_MODE:
 *   resposta
 *
 *   link
 */
function mergeTextPayload(text, options = {}) {
  const cfg = activeConfig();

  const base = {
    text: String(text || ''),
  };

  if (
    options.mentions &&
    options.mentions.length
  ) {
    base.mentions = options.mentions;
  }

  if (!cfg) {
    return base;
  }

  if (safety.blocksInteractive()) {
    base.text = `${base.text}\n\n${inlineText()}`;
    return base;
  }

  const button = nativeButton();

  if (button) {
    base.interactiveButtons = [button];
  }

  return base;
}



/**
 * Envio separado do CTA.
 *
 * USO EXCLUSIVO do menu HTML:
 *
 *   [CARD HTML]
 *
 *   [ 📢 Seguir canal ]
 *
 * Não deve ser usado pelos comandos normais.
 */
async function sendStandalone(ctx) {
  const cfg = activeConfig();

  if (!cfg) return false;

  if (
    !ctx ||
    !ctx.socket ||
    !ctx.remoteJid ||
    typeof ctx.socket.sendMessage !== 'function'
  ) {
    return false;
  }

  // O usuário pediu botão nativo.
  // Se interativos estiverem bloqueados, NÃO troca por link escrito.
  if (safety.blocksInteractive()) {
    return false;
  }

  const button = nativeButton();

  if (!button) {
    return false;
  }

  try {
    await ctx.socket.sendMessage(
      ctx.remoteJid,
      {
        text:
          cfg.kind === 'channel'
            ? '🃏 *JOKER KJ • CANAL OFICIAL*'
            : '🃏 *JOKER KJ • GRUPO OFICIAL*',

        footer: '🃏 JOKER KJ • Comunidade',

        interactiveButtons: [
          button,
        ],
      },
      {
        quoted: ctx.message,
      }
    );

    logger.info(
      {
        kind: cfg.kind,
        chat: ctx.remoteJid,
      },
      '[PROMO_HTML_STANDALONE]'
    );

    return true;
  } catch (err) {
    logger.warn(
      {
        err: err && err.message,
      },
      'botão separado do menu HTML falhou'
    );

    // Sem fallback textual.
    return false;
  }
}


module.exports = {
  KEYS,
  DEFAULT_LABELS,
  normalizeKind,
  validateUrl,
  getConfig,
  configure,
  setEnabled,
  setLabel,
  send,
  activeConfig,
  nativeButton,
  inlineText,
  sendIntegratedText,
  mergeCaption,
  mergeTextPayload,
  sendStandalone,
};
