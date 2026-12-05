/**
 * commands/general/menus.js — atalhos de menu (!menuadm, !menudono, …).
 *
 * Cada comando abre a tela correspondente no motor de navegação (utils/nav).
 * Botões e comandos compartilham as MESMAS telas/handlers.
 */

'use strict';

const nav = require('../../utils/nav');
const settings = require('../../database/settings');
const menuFormat = require('../../utils/menuFormat');

/** Tela do motor de navegação → categoria/grupo do menu HTML. */
const HTML_POR_TELA = {
  lua_admin_menu: { kind: 'admin' },
  lua_members: { kind: 'membros' },
  lua_owner: { kind: 'owner' },
  lua_admin: { kind: 'owner' },
  lua_automod: { kind: 'categoria', categoria: 'admin' },
  lua_media: { kind: 'categoria', categoria: 'downloads' },
  lua_sticker_menu: { kind: 'categoria', categoria: 'stickers' },
  lua_downloads: { kind: 'categoria', categoria: 'downloads' },
  lua_rpg: { kind: 'categoria', categoria: 'rpg' },
  lua_life: { kind: 'categoria', categoria: 'life' },
  lua_anime: { kind: 'categoria', categoria: 'anime' },
  lua_games: { kind: 'categoria', categoria: 'games' },
  lua_fun: { kind: 'categoria', categoria: 'fun' },
  lua_utility: { kind: 'categoria', categoria: 'utility' },
  lua_ia_menu: { kind: 'categoria', categoria: 'ai' },
};

/**
 * Abre a tela respeitando a interface DO USUÁRIO.
 *
 *   HTML        → card (menuFormat.abrir; a escolha do usuário já é lida lá)
 *   BOTÃO NOVO  → botões interativos nativos com o menu da tela
 *   BOTÃO       → lista/botões convencionais de sempre
 *   TEXTO       → menu textual completo com a imagem (nunca "mudo")
 */
async function openOrText(ctx, screen) {
  const alvo = HTML_POR_TELA[screen];
  const buttons = require('../../utils/buttons');

  /*
   * MESMA precedência do menu principal (utils/buttons.menuModeFor):
   * --texto → escolha do chat → preferência do USUÁRIO → global.
   * Assim `!menuadm`/`!menudownload` etc. seguem `!modo` sem lógica própria.
   */
  const choice = buttons.menuModeFor(ctx, alvo ? alvo.kind || 'main' : 'main');
  const mode = choice.mode;

  // 1) HTML — card com a categoria/tela equivalente
  if (mode === 'html' && alvo) {
    const enviado = await menuFormat.abrir(ctx, {
      ...alvo,
      foco: alvo.categoria,
      forceText: ctx && ctx.forceTextMenu,
    });
    if (enviado) return;
  }

  // 2) BOTÃO NOVO — menu de texto da tela + botões nativos
  if (mode === 'buttons2') {
    const { sendNativeButtons, navigationButtons } = require('../../utils/userInterface');
    await buttons.sendMainMenu(ctx); // texto/imagem do menu
    await sendNativeButtons(ctx, {
      text: `✨ Atalhos — ${ctx.prefix}menu para o menu completo.`,
      buttons: navigationButtons(),
      imageKey: 'main',
    });
    return;
  }

  // 3) lista/botões interativos (comportamento de sempre)
  if (mode === 'buttons' && settings.buttonsEnabled()) {
    require('../../menus/screens');
    await nav.openScreen(ctx, screen);
    return;
  }

  // 4) TEXTO (e fallback de HTML/páginas) — menu do usuário com imagem
  await buttons.sendMainMenu(ctx);
}

module.exports = [
  {
    name: 'menuadm',
    commands: ['menuadm', 'menuadmin'],
    category: 'general',
    description: 'Abre o menu de administração do grupo.',
    usage: '!menuadm',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_admin_menu'),
  },
  {
    name: 'menuautomod',
    commands: ['menuautomod'],
    category: 'general',
    description: 'Abre o menu de filtros automáticos (automod).',
    usage: '!menuautomod',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_automod'),
  },
  {
    name: 'menusticker',
    commands: ['menusticker'],
    category: 'general',
    description: 'Abre o menu de stickers.',
    usage: '!menusticker',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_sticker_menu'),
  },
  {
    name: 'menudownload',
    commands: ['menudownload'],
    category: 'general',
    description: 'Abre o menu de downloads.',
    usage: '!menudownload',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_downloads'),
  },
  {
    name: 'menurpg',
    commands: ['menurpg'],
    category: 'general',
    description: 'Abre o menu do RPG (economia, fazenda, empregos).',
    usage: '!menurpg',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_rpg'),
  },
  {
    name: 'menulife',
    commands: ['menulife'],
    category: 'general',
    description: 'Abre o menu do Joker Life (vida virtual).',
    usage: '!menulife',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_life'),
  },
  {
    name: 'menuanime',
    commands: ['menuanime'],
    category: 'general',
    description: 'Abre o menu de anime.',
    usage: '!menuanime',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_anime'),
  },
  {
    name: 'menugames',
    commands: ['menugames'],
    category: 'general',
    description: 'Abre o menu de games.',
    usage: '!menugames',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_games'),
  },
  {
    name: 'menuzoeira',
    commands: ['menuzoeira'],
    category: 'general',
    description: 'Abre o menu de zueira/diversão.',
    usage: '!menuzoeira',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_fun'),
  },
  {
    name: 'menuutil',
    commands: ['menuutil'],
    category: 'general',
    description: 'Abre o menu de utilidades.',
    usage: '!menuutil',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_utility'),
  },
  {
    name: 'menumembros',
    commands: ['menumembros'],
    category: 'general',
    description: 'Abre o menu de membros (perfil, XP, rank).',
    usage: '!menumembros',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_members'),
  },
  {
    name: 'menuia',
    commands: ['menuia', 'menuai'],
    category: 'general',
    description: 'Abre o menu da IA.',
    usage: '!menuia',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_ia_menu'),
  },
  {
    name: 'menumedia',
    commands: ['menumedia'],
    category: 'general',
    description: 'Abre o menu de mídia.',
    usage: '!menumedia',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_media'),
  },
  {
    name: 'menudono',
    commands: ['menudono', 'menuowner'],
    category: 'general',
    ownerOnly: true,
    description: 'Abre o menu exclusivo do dono.',
    usage: '!menudono',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_owner'),
  },
  {
    name: 'menulifeadmin',
    commands: ['menulifeadmin'],
    category: 'general',
    ownerOnly: true,
    description: 'Abre o painel administrativo do Joker Life.',
    usage: '!menulifeadmin',
    cooldown: 2000,
    execute: async (ctx) => openOrText(ctx, 'lua_admin'),
  },
];
