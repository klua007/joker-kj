'use strict';

const stickerRg =
  require('../../utils/stickerRg');

const stickerMeta =
  require('../../utils/stickerMeta');

module.exports = [

  {
    name: 'setrg',

    commands: [
      'setrg',
      'criarrg',
      'rgset',
    ],

    category: 'stickers',

    description:
      'Cria ou altera seu RG pessoal das figurinhas.',

    usage:
      '!setrg <nome>',

    cooldown: 2000,

    execute: async (ctx) => {

      const value =
        stickerRg.clean(
          ctx.args.join(' ')
        );

      if (value.length < 2) {
        return ctx.reply(
          `🃏 *JOKER KJ • RG*\n\n` +
          `Use:\n` +
          `${ctx.prefix}setrg <nome>\n\n` +
          `Exemplo:\n` +
          `${ctx.prefix}setrg Misa Amane`
        );
      }

      const rg =
        stickerRg.setForContext(
          ctx,
          value
        );

      return ctx.reply(
        `╭━━━〔 🃏 RG 〕━━━╮\n` +
        `┃ ♠ ${rg}\n` +
        `┃ ♦ ${stickerMeta.getCreatorName(ctx)}\n` +
        `┃ ♣ SALVO\n` +
        `╰━━━━━━━━━━━━━━╯\n\n` +
        `Agora suas figurinhas usarão esse RG.`
      );
    },
  },


  {
    name: 'meurg',

    commands: [
      'meurg',
      'verrg',
    ],

    category: 'stickers',

    description:
      'Mostra seu RG atual.',

    usage:
      '!meurg',

    cooldown: 1500,

    execute: async (ctx) => {

      const rg =
        stickerRg.getForContext(ctx);

      if (!rg) {
        return ctx.reply(
          `🃏 Você ainda não possui RG.\n\n` +
          `Use ${ctx.prefix}setrg <nome>`
        );
      }

      return ctx.reply(
        `╭━━━〔 🃏 MEU RG 〕━━━╮\n` +
        `┃ ♠ ${rg}\n` +
        `╰━━━━━━━━━━━━━━━━╯`
      );
    },
  },


  {
    name: 'delrg',

    commands: [
      'delrg',
      'apagarrg',
    ],

    category: 'stickers',

    description:
      'Apaga seu RG de figurinha.',

    usage:
      '!delrg',

    cooldown: 1500,

    execute: async (ctx) => {

      const removed =
        stickerRg.removeForContext(ctx);

      return ctx.reply(
        removed
          ? '🃏 RG removido com sucesso.'
          : '🃏 Você não possui RG salvo.'
      );
    },
  },

];
