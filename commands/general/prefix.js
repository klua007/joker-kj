'use strict';

const CONFIG = require('../../config');
const branding = require('../../utils/branding');

module.exports = [
  {
    name: 'prefix',

    commands: [
      'prefix',
      'prefixo',
      'setprefixo',
    ],

    category: 'general',

    description:
      'Mostra ou altera o prefixo global do bot.',

    usage:
      '!prefixo | !prefix <novo>',

    cooldown: 1500,

    execute: async (ctx) => {
      const novo =
        String(
          ctx.args &&
          ctx.args[0] ||
          ''
        ).trim();

      if (!novo) {
        await ctx.reply(
          require('../../utils/prefixReply')
            .textoPrefixo(ctx)
        );

        return;
      }

      if (!ctx.isOwner) {
        await ctx.reply(
          CONFIG.messages.deniedOwner
        );

        return;
      }

      try {
        const old =
          ctx.prefix;

        const data =
          branding.setPrefix(
            novo
          );

        await ctx.reply(
          [
            '✅ *PREFIXO ALTERADO*',
            '',
            `▸ Antigo: ${old}`,
            `▸ Novo: ${data.prefix}`,
            '',
            `Agora use: *${data.prefix}menu*`,
          ].join('\n')
        );
      } catch (err) {
        await ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },
];
