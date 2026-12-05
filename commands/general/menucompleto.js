'use strict';

const { registry } =
  require('../../engine/plugins');

const menuStyle =
  require('../../utils/menuStyle');

const menuTextSender =
  require('../../utils/menuTextSender');

module.exports = [
  {
    name:
      'menucompleto',

    commands: [
      'menucompleto',
    ],

    aliases: [
      'todoscomandos',
      'listacomandos',
      'listacmds',
      'cmdslista',
    ],

    category:
      'general',

    description:
      'Lista todos os comandos e aliases do bot.',

    usage:
      '!menucompleto',

    cooldown:
      5000,

    execute: async (ctx) => {
      const text =
        menuStyle.renderFullList(
          ctx,
          registry.byCategory(),
          registry.count()
        );

      await menuTextSender.send(
        ctx,
        text,
        {
          key: 'main',
        }
      );
    },
  },
];
