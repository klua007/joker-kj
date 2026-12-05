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
const userInterface = require('./userInterface');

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

  /*
   * TEXTO não é "só texto": a imagem do menu sai com a legenda (UMA
   * mensagem). Se a legenda for recusada, o texto continua saindo — e o
   * motivo fica no log. `menuTextSender` aplica skin/readmore.
   */
  const finalText = menuTextSender.compose(ctx, text, { key: 'main' });

  if (typeof ctx.sendImage === 'function') {
    const res = await userInterface.sendTextWithMenuImage(ctx, finalText, {
      imageKey: 'main',
    });
    if (res.image) return true;
    return finalText;
  }

  await ctx.reply(finalText);
  return true;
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

  const finalText = menuTextSender.compose(ctx, text, { key: 'main' });

  if (typeof ctx.sendImage === 'function') {
    await userInterface.sendTextWithMenuImage(ctx, finalText, { imageKey: 'main' });
    return true;
  }

  await ctx.reply(finalText);
  return true;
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
 * O menu deste chat suporta lista/botões AGORA?
 * Leva em conta a escolha do CHAT (navegação) e os bloqueios de segurança.
 */
function useInteractiveMenu(ctx, modeOverride) {
  const chatMode =
    ctx && ctx.remoteJid
      ? settings.navigationMode(ctx.remoteJid)
      : null;

  if (modeOverride === 'text') return false;
  if (chatMode === 'text') return false;
  if (chatMode === 'html' && modeOverride !== 'buttons' && modeOverride !== 'buttons2') return false;

  if (require('./safety').blocksInteractive()) {
    return false;
  }

  if (modeOverride === 'buttons' || modeOverride === 'buttons2') return true;
  if (chatMode === 'buttons') return true;

  // nenhum override neste chat → comportamento global antigo
  if (
    CONFIG.ui &&
    CONFIG.ui.uiMode === 'text'
  ) {
    return false;
  }

  return settings.buttonsEnabled();
}

/**
 * Preferência efetiva do menu deste chat.
 *
 * ORDEM (a preferência do USUÁRIO ganha):
 *   1. `--texto` / forceTextMenu  → TEXTO
 *   2. escolha `!navegacao` deste chat (comportamento herdado)
 *   3. preferência INDIVIDUAL do usuário (texto/botão/botão novo/html)
 *   4. padrão global antigo (HTML ligado? botões ligados? texto)
 *
 * A preferência do usuário nunca é alterada por outro usuário e vale em todos
 * os chats — é exatamente o que o pedido exige.
 */
function menuModeFor(ctx, kind = 'main') {
  if (ctx && ctx.forceTextMenu) return { mode: 'text', source: 'force', reason: '--texto' };

  const chatMode =
    ctx && ctx.remoteJid
      ? settings.navigationMode(ctx.remoteJid)
      : null;

  const who = userInterface.getUserInterface(ctx, ctx);
  /*
   * LISTA NATIVA é o PADRÃO do produto e não é "modo global" — é o menu
   * principal de verdade. Por isso ela vem antes do modo do chat/global:
   * quem quer outro formato pede explicitamente (`!modo texto|botao|html`),
   * e aí `who.saved` decide normalmente.
   */
  if (who.mode === 'lista' && !who.saved) {
    return { mode: 'lista', source: 'default', reason: 'menu nativo (padrão)' };
  }
  if (who.saved) {
    if (who.mode === 'html' && kind !== 'main' && kind !== 'admin' && kind !== 'membros' && kind !== 'categoria' && kind !== 'owner') {
      return { mode: 'text', source: 'user', reason: 'HTML só para menus' };
    }
    return { mode: who.mode, source: 'user', reason: who.reason || 'preferência do usuário' };
  }

  if (chatMode === 'text') return { mode: 'text', source: 'chat', reason: 'navegação deste chat' };
  if (chatMode === 'html') return { mode: 'html', source: 'chat', reason: 'navegação deste chat' };
  if (chatMode === 'buttons') return { mode: 'buttons', source: 'chat', reason: 'navegação deste chat' };

  const menuFormat = require('./menuFormat');
  if (menuFormat.htmlAtivo() && menuFormat.htmlPermitido()) {
    return { mode: 'html', source: 'global', reason: 'modo HTML global' };
  }
  if (settings.buttonsEnabled() && !require('./safety').blocksInteractive()) {
    return { mode: 'buttons', source: 'global', reason: 'botões globais' };
  }
  return { mode: 'text', source: 'default', reason: 'padrão' };
}

/**
 * Ponto único de entrada do menu principal.
 * A preferência do usuário (`!modo`) decide; sem preferência salva, mantém a
 * lógica de sempre (navegação do chat → HTML → botões → texto).
 * Nunca envia menu duplicado.
 */
async function sendMainMenu(ctx) {
  const menuFormat = require('./menuFormat');
  const choice = menuModeFor(ctx, 'main');

  /*
   * LISTA NATIVA (novo padrão): o menu interativo de verdade — a janelinha de
   * seleção do WhatsApp, com seções, submenus e navegação.
   *
   * O envio mora em menus/interactive.js (catálogo) + utils/interactiveMenus.js
   * (envio/roteamento). Se a lista não puder ser enviada, o próprio módulo já
   * entrega o texto numerado e a resposta por número continua funcionando —
   * por isso aqui NÃO existe segundo caminho de fallback.
   */
  if (choice.mode === 'lista') {
    try {
      const catalogo = require('../menus/interactive');
      const interactiveMenus = require('./interactiveMenus');
      catalogo.ensureRegistered();
      const resultado = await interactiveMenus.send(ctx, 'main');
      if (resultado.ok) return true;
    } catch (err) {
      logger.warn({ err: err && err.message }, '[UI] lista nativa falhou — usando TEXTO');
    }
    await sendTextMainMenu(ctx);
    return false;
  }

  if (choice.mode === 'html') {
    const htmlOk =
      await menuFormat.abrir(
        ctx,
        { kind: 'main' }
      );

    if (htmlOk) return true;

    // HTML bloqueado/falhou → fallback seguro, nunca menu quebrado
    logger.info({ reason: 'HTML não entregue' }, '[UI] menu cai para TEXTO');
    await sendTextMainMenu(ctx);
    return false;
  }

  if (choice.mode === 'buttons2') {
    const ok = await sendNewButtonsMainMenu(ctx);
    if (ok) return true;
    logger.info({ reason: 'BOTÃO NOVO não entregue' }, '[UI] menu cai para TEXTO');
    await sendTextMainMenu(ctx);
    return false;
  }

  if (choice.mode === 'quick') {
    // BOTÃO NOVO didático: menu completo em texto + até 3 botões de atalho
    await sendTextMainMenu(ctx);
    const ok = await sendNewButtonsMainMenu(ctx, { quickOnly: true });
    if (!ok) {
      logger.info({ reason: 'BOTÃO NOVO não entregue' }, '[UI] mantendo o menu TEXTO');
    }
    return false;
  }

  if (choice.mode === 'buttons') {
    if (useInteractiveMenu(ctx, 'buttons')) {
      return sendInteractiveMainMenu(ctx);
    }

    await sendTextMainMenu(ctx);
    return false;
  }

  await sendTextMainMenu(ctx);
  return false;
}

/**
 * BOTÃO NOVO — menu principal com botões interativos nativos.
 * Mantém a identidade visual atual (texto do menu) e usa a imagem do menu no
 * cabeçalho quando o formato aceita.
 */
async function sendNewButtonsMainMenu(ctx, opts = {}) {
  ensureRegistered();

  const text = menuStyle.renderFullList(ctx, registry.byCategory(), registry.count());
  const finalText = menuTextSender.compose(ctx, text, { key: 'main' });

  // `quickOnly` = o menu já saiu em texto (com imagem); aqui só os atalhos.
  const ok = await userInterface.sendNativeButtons(ctx, {
    text: opts.quickOnly
      ? `✨ *Atalhos* — ${CONFIG.bot.name}\n▸ Menu completo abaixo. Troque com ${ctx.prefix}modo.`
      : finalText,
    title: `🃏 ${CONFIG.bot.name}`,
    footer: `🃏 ${CONFIG.bot.name} • ${settings.effectivePrefix(ctx.remoteJid)}modo para trocar`,
    buttons: userInterface.navigationButtons(),
    imageKey: 'main',
  });

  if (!ok) return false;

  // os botões "lua:ui:*" têm handler registrado aqui (nada de clique órfão)
  registerUiButtons();
  return true;
}

let uiButtonsRegistered = false;
/** Handlers dos botões nativos do BOTÃO NOVO (mesma lógica dos comandos). */
function registerUiButtons() {
  if (uiButtonsRegistered) return;
  uiButtonsRegistered = true;
  ensureRegistered();
  buttonHandler.register('lua:ui:menucompleto', (c) => commandHandler.runByName(c, 'menucompleto'));
  buttonHandler.register('lua:ui:jogos', (c) => {
    const menu = (require('../menus').find((m) => m.id === 'games') || {}).run;
    return menu ? menu(c) : commandHandler.runByName(c, 'menucompleto');
  });
  buttonHandler.register('lua:ui:downloads', (c) => {
    const menu = (require('../menus').find((m) => m.id === 'downloads') || {}).run;
    return menu ? menu(c) : commandHandler.runByName(c, 'menucompleto');
  });
}

module.exports = {
  sendMainMenu,
  sendInteractiveMainMenu,
  sendTextMainMenu,
  sendNewButtonsMainMenu,
  sendCategoryAsText,
  sendButtons: nav.sendButtons,
  useInteractiveMenu,
  menuModeFor,
  registerUiButtons,
};
