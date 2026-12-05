/**
 * utils/buttons.js — ponto único de entrada do menu principal.
 *
 * - buttons ON  → navegação por LISTA interativa (utils/nav.js; telas em menus/screens.js)
 * - buttons OFF → menu textual numerado (modo de compatibilidade)
 *
 * Mantém os handlers LEGADOS (lua_commands, lua_config, …) registrados para
 * compatibilidade com mensagens antigas; o motor de navegação é o utils/nav.js.
 */

'use strict';

const CONFIG = require('../config');
const settings = require('../database/settings');
const logger = require('./logger').child('buttons');
const buttonHandler = require('../handlers/buttonHandler');
const commandHandler = require('../handlers/commandHandler');
const numberFallback = require('./numberFallback');
const nav = require('./nav');
const ui = require('./ui');
const promoButton = require('./promoButton');
const { registry } = require('../engine/plugins');
const { commandEmoji } = require('./commandEmoji');
const menuStyle = require('./menuStyle');
const menuTextSender = require('./menuTextSender');
const { maybeReadMore } = require('./readmore');
const MENUS = require('../menus');
const menuImage = require('./menuImage');

let registered = false;

/* --------------------------- registro único -------------------------- */

function ensureRegistered() {
  if (registered) return;
  registered = true;
  // handlers legados (cliques antigos continuam funcionando)
  buttonHandler.register('lua_commands', (ctx) => nav.openScreen(ctx, 'lua_commands'));
  buttonHandler.register('lua_admin', (ctx) => nav.openScreen(ctx, 'lua_admin'));
  buttonHandler.register('lua_config', (ctx) => commandHandler.runByName(ctx, 'config'));
  buttonHandler.register('lua_help', (ctx) => commandHandler.runByName(ctx, 'help'));
  buttonHandler.register('lua_back', (ctx) => sendMainMenu(ctx));
  buttonHandler.register('lua_cat_fun', (ctx) => sendCategoryAsText(ctx, 'fun', '🎮 Diversão'));
  buttonHandler.register('lua_cat_utility', (ctx) => sendCategoryAsText(ctx, 'utility', '🛠️ Utilidades'));
  buttonHandler.register('lua_cat_members', (ctx) => sendCategoryAsText(ctx, 'members', '👥 Membros'));
}

/* --------------------------- modo textual ---------------------------- */

async function sendTextMainMenu(ctx) {
  ensureRegistered();

  const cats =
    registry.byCategory();

  const text =
    menuStyle.renderFullList(
      ctx,
      cats,
      registry.count()
    );

  await menuTextSender.send(
    ctx,
    text,
    {
      key: 'main',
    }
  );
}

async function sendCategoryAsText(
  ctx,
  category,
  title
) {
  const cmds =
    (
      registry
        .byCategory()
        .get(category) ||
      []
    ).filter(
      cmd =>
        cmd &&
        !cmd.hidden
    );

  if (!cmds.length) {
    await ctx.reply(
      `📂 Nenhum comando carregado em *${title}*.`
    );

    return;
  }

  const text =
    menuStyle.renderCategoryText(
      ctx,
      category,
      title,
      cmds
    );

  await menuTextSender.send(
    ctx,
    text,
    {
      key: 'main',
    }
  );
}

/* ----------------------------- dispatch ------------------------------ */

async function sendInteractiveMainMenu(ctx) {
  ensureRegistered();
  // garante que as telas estão registradas (side-effect do require)
  require('../menus/screens');
  await nav.openScreen(ctx, 'lua_main');
  return true;
}

/**
 * Ponto único de entrada do menu principal.
 * uiMode 'text' força o texto; 'buttons'/'auto' seguem o suporte
 * (buttonsEnabled). Nunca envia menu duplicado.
 */
function useInteractiveMenu(ctx) {
  const chatMode =
    ctx && ctx.remoteJid
      ? settings.navigationMode(ctx.remoteJid)
      : null;

  if (chatMode === 'text') return false;
  if (chatMode === 'html') return false;

  if (require('./safety').blocksInteractive()) {
    return false;
  }

  if (chatMode === 'buttons') {
    return true;
  }

  // nenhum override neste chat → comportamento global antigo
  if (
    CONFIG.ui &&
    CONFIG.ui.uiMode === 'text'
  ) {
    return false;
  }

  return settings.buttonsEnabled();
}

async function sendMainMenu(ctx) {
  const menuFormat = require('./menuFormat');

  const chatMode =
    settings.navigationMode(
      ctx.remoteJid
    );

  // --texto sempre vence qualquer preferência
  if (ctx && ctx.forceTextMenu) {
    await sendTextMainMenu(ctx);
    return false;
  }

  // escolha explícita: TEXTO
  if (chatMode === 'text') {
    await sendTextMainMenu(ctx);
    return false;
  }

  // escolha explícita: HTML
  if (chatMode === 'html') {
    const htmlOk =
      await menuFormat.abrir(
        ctx,
        { kind: 'main' }
      );

    if (htmlOk) return true;

    // HTML bloqueado/falhou → fallback seguro, nunca menu quebrado
    await sendTextMainMenu(ctx);
    return false;
  }

  // escolha explícita: BOTÃO/LISTA
  if (chatMode === 'buttons') {
    if (useInteractiveMenu(ctx)) {
      return sendInteractiveMainMenu(ctx);
    }

    await sendTextMainMenu(ctx);
    return false;
  }

  // Sem configuração local:
  // mantém exatamente a lógica global antiga.
  if (
    await menuFormat.abrir(
      ctx,
      { kind: 'main' }
    )
  ) {
    return true;
  }

  if (useInteractiveMenu(ctx)) {
    return sendInteractiveMainMenu(ctx);
  }

  await sendTextMainMenu(ctx);
  return false;
}

module.exports = { sendMainMenu, sendInteractiveMainMenu, sendTextMainMenu, sendCategoryAsText, sendButtons: nav.sendButtons, useInteractiveMenu };
