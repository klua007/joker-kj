/**
 * utils/menuImage.js
 *
 * Prioridade:
 * 1. imagem escolhida por &menufoto
 * 2. imagem específica do menu no .env
 * 3. MENU_IMAGE principal
 */

'use strict';

const fs =
  require('fs');

const CONFIG =
  require('../config');

const branding =
  require('./branding');

function existing(value) {
  try {
    return (
      value &&
      fs.existsSync(value)
        ? value
        : null
    );
  } catch (_) {
    return null;
  }
}

function resolve(key) {
  /*
   * Foto escolhida via comando é GLOBAL:
   * principal, admin, RPG, downloads,
   * perfil, menu textual e botões.
   */
  const runtime =
    existing(
      branding.menuImagePath()
    );

  if (runtime) {
    return runtime;
  }

  const map =
    CONFIG.menu.images ||
    {};

  const candidates = [];

  if (
    key !== 'main' &&
    map[key]
  ) {
    candidates.push(
      map[key]
    );
  }

  if (map.main) {
    candidates.push(
      map.main
    );
  }

  for (
    const file
    of candidates
  ) {
    const found =
      existing(file);

    if (found) {
      return found;
    }
  }

  return null;
}

async function sendHeaderImage(
  ctx,
  key,
  caption
) {
  const img =
    resolve(key);

  if (!img) {
    return false;
  }

  try {
    await ctx.sendImage(
      img,

      caption ||
        `${CONFIG.bot.name} v${CONFIG.bot.version}`
    );

    return true;
  } catch (_) {
    return false;
  }
}


/**
 * Envia foto + texto em UMA mensagem.
 *
 * Se o cliente/WhatsApp recusar a legenda
 * (por exemplo, texto muito grande),
 * envia somente o texto.
 *
 * Nunca envia foto solta + texto separado.
 */
async function sendWithText(
  ctx,
  key,
  text
) {
  const img =
    resolve(key);

  if (!img) {
    await ctx.reply(
      String(text || '')
    );

    return {
      image: false,
      combined: false,
      text: true,
    };
  }

  try {
    await ctx.sendImage(
      img,
      String(text || '')
    );

    return {
      image: true,
      combined: true,
      text: true,
    };
  } catch (_) {
    await ctx.reply(
      String(text || '')
    );

    return {
      image: false,
      combined: false,
      text: true,
    };
  }
}

module.exports = {
  resolve,
  sendHeaderImage,
  sendWithText,
};
