/**
 * apps/core/richUI.js — camada pequena de apresentação dos mini-apps.
 *
 * Ordem de compatibilidade:
 *   1) Rich HTML (apresentação premium, quando liberado)
 *   2) Native Flow/lista para ações confiáveis
 *   3) texto puro
 *
 * O estado e a autoridade ficam no Node. HTML nunca é fonte de verdade.
 */

'use strict';

const CONFIG = require('../../config');
const logger = require('../../utils/logger').child('richui');
const safety = require('../../utils/safety');
const richHtml = require('../../utils/richHtml');
const commandButtons = require('../../utils/commandButtons');
const components = require('./components');
const uiSettings = require('./uiSettings');

function compatibility(app = null) {
  const appPolicy = app
    ? uiSettings.policy(app)
    : { app: null, html: true, buttons: true, text: true };

  const richAllowedGlobally = !safety.blocksRichCards();

  let interactiveAllowedGlobally = !safety.blocksInteractive();
  try {
    const settings = require('../../database/settings');
    if (typeof settings.buttonsEnabled === 'function') {
      interactiveAllowedGlobally = interactiveAllowedGlobally && settings.buttonsEnabled();
    }
  } catch (_) {
    // Banco pode ainda não estar disponível no boot/teste; mantém decisão do safety.
  }

  const rich = richAllowedGlobally && appPolicy.html;
  const interactive = interactiveAllowedGlobally && appPolicy.buttons;

  return {
    rich,
    interactive,
    text: true,
    mode: rich ? (interactive ? 'rich+interactive' : 'rich+text') : (interactive ? 'interactive+text' : 'text'),
    app: appPolicy.app,
    appPolicy,
    global: {
      rich: richAllowedGlobally,
      interactive: interactiveAllowedGlobally,
    },
  };
}

function normalizeActions(actions) {
  return (Array.isArray(actions) ? actions : [])
    .filter((a) => a && a.label)
    .map((a) => ({
      kind: a.kind || 'reply',
      id: a.id ? String(a.id) : '',
      label: String(a.label).slice(0, 64),
      description: a.description ? String(a.description).slice(0, 160) : '',
      value: a.value == null ? '' : String(a.value),
      tone: a.tone || 'default',
      text: a.text ? String(a.text) : '',
    }));
}

function actionText(actions) {
  const replyActions = normalizeActions(actions).filter((a) => a.kind === 'reply');
  if (!replyActions.length) return '';
  return replyActions.map((a, i) => `${i + 1}. ${a.label}${a.text ? ` — ${a.text}` : ''}`).join('\n');
}

async function sendReplyActions(ctx, actions, text, options = {}) {
  const list = normalizeActions(actions).filter((a) => a.kind === 'reply' && a.id);
  if (!list.length) return false;

  if (!safety.blocksInteractive() && typeof ctx.sendList === 'function') {
    try {
      const sent = await ctx.sendList({
        title: options.title || '🃏 JOKER KJ',
        text: String(text || ''),
        footer: options.footer || '🃏 JOKER KJ',
        buttonText: options.buttonText || 'Escolher',
        sections: [
          {
            title: options.sectionTitle || 'Escolha uma opção',
            rows: list.map((a) => ({
              id: a.id,
              title: a.label,
              description: a.description,
            })),
          },
        ],
      });
      if (sent) return true;
    } catch (err) {
      logger.warn({ err: err && err.message }, 'Native Flow do Rich UI falhou');
    }
  }
  return false;
}

async function sendUtilityActions(ctx, actions, text, options = {}) {
  const list = normalizeActions(actions).filter((a) => a.kind !== 'reply');
  if (!list.length || safety.blocksInteractive()) return false;

  const native = [];
  for (const a of list.slice(0, 2)) {
    if (a.kind === 'copy') native.push(commandButtons.copyButton(a.label, a.value, a.id));
    if (a.kind === 'url') native.push(commandButtons.urlButton(a.label, a.value));
  }
  if (!native.length) return false;

  try {
    return await commandButtons.sendText(ctx, text || '', {
      buttons: native,
      footer: options.footer || '🃏 JOKER KJ',
      promo: false,
    });
  } catch (err) {
    logger.warn({ err: err && err.message }, 'ações utilitárias do Rich UI falharam');
    return false;
  }
}

async function send(ctx, view = {}, options = {}) {
  const compat = compatibility(view.app || options.app || null);
  const actions = normalizeActions(view.actions || options.actions);
  const fallbackText = String(view.fallbackText || view.text || '🃏 JOKER KJ');
  const actionPrompt = String(view.actionPrompt || fallbackText);
  const footerText = String(view.footerText || '🃏 JOKER KJ');
  const result = {
    compatibility: compat,
    richSent: false,
    interactiveSent: false,
    fallbackSent: false,
  };

  if (compat.rich && view.html) {
    try {
      await richHtml.sendHtml(ctx.socket, ctx.remoteJid, String(view.html), {
        title: view.title || CONFIG.bot.name,
        trustedSources: Array.isArray(view.trustedSources) ? view.trustedSources : [],
      });
      result.richSent = true;
    } catch (err) {
      logger.warn({ err: err && err.message, app: view.app || null }, 'Rich HTML indisponível; usando fallback');
    }
  }

  const replyActions = actions.filter((a) => a.kind === 'reply');
  const utilityActions = actions.filter((a) => a.kind !== 'reply');

  if (replyActions.length) {
    const text = result.richSent ? actionPrompt : fallbackText;

    if (compat.interactive) {
      result.interactiveSent = await sendReplyActions(ctx, replyActions, text, {
        title: view.title,
        footer: footerText,
        buttonText: view.buttonText,
        sectionTitle: view.sectionTitle,
      });
    }

    if (!result.interactiveSent) {
      const lines = actionText(replyActions);
      await ctx.reply(`${fallbackText}${lines ? `\n\n${lines}` : ''}`, { promo: false });
      result.fallbackSent = true;
    }
  } else if (utilityActions.length) {
    if (compat.interactive) {
      result.interactiveSent = await sendUtilityActions(
        ctx,
        utilityActions,
        result.richSent ? actionPrompt : fallbackText,
        { footer: footerText }
      );
    }

    // Texto é fallback obrigatório do mini-app: se botões estiverem desligados
    // e não houver outra forma de ação confiável, preserva instrução textual.
    if (!result.interactiveSent && (!result.richSent || !compat.interactive)) {
      await ctx.reply(fallbackText, { promo: false });
      result.fallbackSent = true;
    }
  } else if (!result.richSent) {
    await ctx.reply(fallbackText, { promo: false });
    result.fallbackSent = true;
  }

  return result;
}

module.exports = {
  components,
  uiSettings,
  compatibility,
  normalizeActions,
  actionText,
  send,
};
