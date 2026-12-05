'use strict';

/**
 * utils/commandButtons.js
 *
 * Botões NATIVOS anexados à própria resposta de um comando.
 *
 * Ordem:
 *   1. botões específicos do comando
 *   2. divulgação global
 *
 * Hoje aceita até 2 ações próprias + divulgação.
 *
 * Também já deixa preparada a estrutura para:
 *   - quick_reply
 *   - cta_url
 *   - single_select
 */

const safety = require('./safety');
const antiBan = require('./antiBan');
const pvPolicy = require('./pvPolicy');
const logger = require('./logger').child('commandButtons');
const listCapacity = require('./listCapacity');


function quickReply(displayText, id) {
  return {
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({
      display_text: String(displayText || '').slice(0, 24),
      id: String(id || ''),
    }),
  };
}


function urlButton(displayText, url) {
  const link = String(url || '').trim();

  return {
    name: 'cta_url',
    buttonParamsJson: JSON.stringify({
      display_text: String(displayText || '').slice(0, 24),
      url: link,
      merchant_url: link,
    }),
  };
}


function copyButton(displayText, copyCode, id = '') {
  return {
    name: 'cta_copy',
    buttonParamsJson: JSON.stringify({
      display_text: String(displayText || 'Copiar').slice(0, 24),
      id: String(id || ''),
      copy_code: String(copyCode || ''),
    }),
  };
}


/**
 * Lista nativeFlow.
 *
 * sections:
 * [
 *   {
 *     title: 'Alianças',
 *     rows: [
 *       {
 *         id: 'lua:alianca:1',
 *         title: 'Grupo X',
 *         description: '...'
 *       }
 *     ]
 *   }
 * ]
 */
function listButton(displayText, sections) {
  sections =
    listCapacity.prepareSections(
      sections
    );

  return {
    name: 'single_select',

    buttonParamsJson: JSON.stringify({
      title: String(displayText || 'Abrir').slice(0, 24),

      sections: (sections || []).map((section) => ({
        title: String(section.title || '').slice(0, 24),

        rows: (section.rows || []).map((row) => ({
          header: String(row.header || '').slice(0, 24),
          title: String(row.title || '').slice(0, 24),
          description: String(row.description || '').slice(0, 72),
          id: String(row.id || ''),
        })),
      })),
    }),
  };
}


function promoButton() {
  try {
    const promo = require('./promoButton');

    if (
      promo &&
      typeof promo.nativeButton === 'function'
    ) {
      return promo.nativeButton();
    }
  } catch (_) {}

  return null;
}


/**
 * Junta:
 *
 * [ botão do comando ]
 * [ segundo botão opcional ]
 * [ divulgação ]
 *
 * A divulgação SEMPRE fica por último.
 */
function build(buttons = [], options = {}) {
  const ownButtons =
    (Array.isArray(buttons) ? buttons : [])
      .filter(Boolean)
      .slice(0, 2);

  const result = [...ownButtons];

  if (options.promo !== false) {
    const promo = promoButton();

    if (promo) {
      result.push(promo);
    }
  }

  return result;
}


function canReply(ctx) {
  if (!ctx) return false;

  if (ctx.isGroup) {
    return true;
  }

  try {
    return pvPolicy.canSendPrivate({
      destination: ctx.remoteJid,
      sourceMessage: ctx.message,
      reason: 'incoming_reply',
    });
  } catch (_) {
    return true;
  }
}


/**
 * Envia TEXTO + botões na MESMA mensagem.
 */
async function sendText(
  ctx,
  text,
  {
    buttons = [],
    footer = '🃏 JOKER KJ',
    promo = true,
    quoted = true,
  } = {}
) {
  if (
    !ctx ||
    !ctx.socket ||
    !ctx.remoteJid ||
    typeof ctx.socket.sendMessage !== 'function'
  ) {
    return false;
  }

  if (!canReply(ctx)) {
    return false;
  }

  const finalButtons =
    build(buttons, {
      promo,
    });

  /*
   * SAFE_MODE:
   * mantém somente a resposta textual.
   *
   * Não transforma botão de divulgação em link escrito.
   */
  if (
    safety.blocksInteractive() ||
    !finalButtons.length
  ) {
    if (
      typeof ctx.reply === 'function'
    ) {
      await ctx.reply(
        String(text || ''),
        {
          promo: false,
          quoted,
        }
      );

      ctx.promoIntegrated = true;

      return true;
    }

    return false;
  }

  try {
    await antiBan.simulateTyping(
      ctx.socket,
      ctx.remoteJid,
      text,
      'composing'
    );

    await antiBan.enqueueOutbound(() =>
      ctx.socket.sendMessage(
        ctx.remoteJid,
        {
          text: String(text || ''),
          footer,
          interactiveButtons: finalButtons,
        },
        {
          quoted:
            quoted === false
              ? undefined
              : ctx.message,
        }
      )
    );

    /*
     * Impede qualquer sistema global antigo de mandar
     * a divulgação novamente depois do comando.
     */
    ctx.promoIntegrated = true;

    return true;
  } catch (err) {
    logger.warn(
      {
        err: err && err.message,
      },
      'botões do comando falharam — resposta textual preservada'
    );

    if (
      typeof ctx.reply === 'function'
    ) {
      await ctx.reply(
        String(text || ''),
        {
          promo: false,
          quoted,
        }
      );

      ctx.promoIntegrated = true;

      return true;
    }

    return false;
  }
}


module.exports = {
  quickReply,
  urlButton,
  copyButton,
  listButton,
  build,
  sendText,
};
