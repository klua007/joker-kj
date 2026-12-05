'use strict';

const CONFIG =
  require('../../config');

const joinLabel =
  require('../../utils/menuJoinLabel');

function clean(text) {
  let value =
    String(
      text || ''
    ).trim();

  if (
    value.length >= 2 &&
    (
      (
        value.startsWith('"') &&
        value.endsWith('"')
      ) ||
      (
        value.startsWith("'") &&
        value.endsWith("'")
      )
    )
  ) {
    value =
      value
        .slice(
          1,
          -1
        )
        .trim();
  }

  return value;
}

module.exports = [
  {
    name:
      'nomeentrargrupo',

    commands: [
      'nomeentrargrupo',
    ],

    aliases: [
      'labelentrargrupo',
      'titulolinkgrupo',
      'nomegrupomenu',
      'nomegrupolink',
    ],

    category:
      'owner',

    ownerOnly:
      true,

    description:
      'Muda o título exibido acima do link do grupo no menu.',

    usage:
      '!nomeentrargrupo <texto>',

    cooldown:
      1000,

    execute: async (ctx) => {
      if (!ctx.isOwner) {
        return ctx.reply(
          CONFIG.messages.deniedOwner
        );
      }

      const value =
        clean(
          ctx.args.join(' ')
        );

      if (!value) {
        return ctx.reply(
          [
            '🔗 *NOME DO LINK DO GRUPO*',
            '',
            'Atual:',
            joinLabel.get(),
            '',
            'Para mudar:',
            `${ctx.prefix}nomeentrargrupo <novo nome>`,
            '',
            'Para restaurar:',
            `${ctx.prefix}nomeentrargrupo reset`,
          ].join('\n')
        );
      }

      if (
        [
          'reset',
          'default',
          'padrao',
          'padrão',
        ].includes(
          value.toLowerCase()
        )
      ) {
        const restored =
          joinLabel.reset();

        return ctx.reply(
          [
            '✅ Nome restaurado:',
            '',
            restored,
          ].join('\n')
        );
      }

      if (
        value.length > 160
      ) {
        return ctx.reply(
          '⚠️ Use no máximo 160 caracteres.'
        );
      }

      joinLabel.set(
        value
      );

      await ctx.reply(
        [
          '✅ Nome do link alterado.',
          '',
          'Agora está:',
          joinLabel.get(),
        ].join('\n')
      );
    },
  },
];
