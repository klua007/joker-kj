/**
 * commands/general/menulista.js — MENU INTERATIVO NATIVO.
 *
 *   !menulista          → abre o MENU PRINCIPAL como lista nativa
 *   !menulista comandos → abre direto o MENU DE COMANDOS
 *   !menulista games    → abre direto os MINI GAMES
 *   !menulista alugar   → abre direto o catálogo de aluguel
 *
 * A lista nativa é a janelinha que sobe por baixo da conversa, com as opções
 * em seções. Se o aparelho/versão não aceitar (ou o modo seguro estiver
 * ligado), a MESMA pessoa recebe o menu em texto numerado e responde com o
 * número — o roteador é o mesmo (utils/interactiveMenus).
 *
 * Alias: !menuinterativo é o mesmo comando (nome mais óbvio para quem procura).
 */

'use strict';

const interactiveMenus = require('../../utils/interactiveMenus');
const catalogo = require('../../menus/interactive');

/** Abre um menu pelo id, garantindo que o catálogo esteja registrado. */
async function abrir(ctx, id) {
  catalogo.ensureRegistered();
  if (!interactiveMenus.has(id)) {
    await ctx.reply('⚠️ Esse menu não existe.');
    return false;
  }
  const resultado = await interactiveMenus.send(ctx, id);
  if (!resultado.ok) {
    await ctx.reply(
      `⚠️ Não consegui abrir o menu agora${resultado.reason ? ` (${resultado.reason})` : ''}. ` +
        `Tente de novo ou use *${ctx.prefix}menu*.`
    );
  }
  return resultado.ok;
}

module.exports = [
  {
    name: 'menulista',
    commands: ['menulista', 'menuinterativo'],
    category: 'general',
    description: 'Abre o menu principal como lista interativa nativa do WhatsApp.',
    usage: '!menulista [comandos|games|alugar]',
    cooldown: 2000,
    execute: async (ctx) => {
      const alvo = String((ctx.args && ctx.args[0]) || '').trim().toLowerCase();
      const mapa = {
        '': 'main',
        principal: 'main',
        main: 'main',
        comandos: 'comandos',
        menu: 'comandos',
        categorias: 'comandos',
        games: 'games_lista',
        jogos: 'games_lista',
        minigames: 'games_lista',
        alugar: 'alugar_lista',
        aluguel: 'alugar_lista',
      };
      const id = mapa[alvo];
      if (!id) {
        await ctx.reply(
          [
            '🃏 *MENU INTERATIVO*',
            '',
            `▸ *${ctx.prefix}menulista* — abre o menu principal`,
            `▸ *${ctx.prefix}menulista comandos* — categorias de comandos`,
            `▸ *${ctx.prefix}menulista games* — mini games`,
            `▸ *${ctx.prefix}menulista alugar* — valores de aluguel`,
          ].join('\n')
        );
        return;
      }
      await abrir(ctx, id);
    },
  },
];
