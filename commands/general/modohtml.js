'use strict';

const CONFIG =
  require('../../config');

const settings =
  require('../../database/settings');

const menuFormat =
  require('../../utils/menuFormat');

const ON = [
  'on',
  'ligar',
  'ativar',
  'ativo',
  '1',
  'sim',
];

const OFF = [
  'off',
  'desligar',
  'desativar',
  'inativo',
  '0',
  'nao',
  'não',
];

const STATUS = [
  'status',
  'ver',
  'info',
  'estado',
];

function stateText(
  ctx,
  st
) {
  return [
    '💤 *𝙼𝙾𝙳𝙾 𝙷𝚃𝙼𝙻*',
    '',
    `🥀 Estado: ${st.enabled ? 'ONLINE ✅' : 'OFFLINE ❌'}`,
    `🃏 Formato atual: ${st.active ? 'HTML' : 'tradicional'}`,
    '',
    `💰 ${ctx.prefix}modohtml`,
    '_envie novamente para alternar_',
  ].join('\n');
}

async function change(
  ctx,
  enabled
) {
  let st;

  try {
    st =
      menuFormat.setEnabled(
        enabled
      );
  } catch (err) {
    return ctx.reply(
      `❌ Não consegui salvar: ${
        err?.message ||
        'erro no banco'
      }.`
    );
  }

  const saved =
    settings.menuHtmlEnabled();

  if (
    saved !==
    enabled
  ) {
    return ctx.reply(
      '❌ A configuração não foi salva.'
    );
  }

  return ctx.reply(
    enabled
      ? [
          '✅ *MODO HTML ONLINE*',
          '',
          `🃏 ${ctx.prefix}menu agora usa HTML.`,
        ].join('\n')
      : [
          '❌ *MODO HTML OFFLINE*',
          '',
          `🥀 ${ctx.prefix}menu voltou ao modo normal.`,
        ].join('\n')
  );
}

module.exports = [
  {
    name:
      'modohtml',

    commands: [
      'modohtml',
      'menuhtml',
      'htmlmenu',
    ],

    category:
      'general',

    description:
      'Alterna os menus HTML.',

    usage:
      '!modohtml',

    cooldown:
      1000,

    execute: async (ctx) => {
      const arg =
        String(
          ctx.args[0] ||
          ''
        )
          .trim()
          .toLowerCase();

      if (
        STATUS.includes(
          arg
        )
      ) {
        return ctx.reply(
          stateText(
            ctx,
            menuFormat.status()
          )
        );
      }

      if (!ctx.isOwner) {
        /*
         * Não-dono não altera configuração global.
         * Pode apenas consultar.
         */
        if (!arg) {
          return ctx.reply(
            stateText(
              ctx,
              menuFormat.status()
            )
          );
        }

        return ctx.reply(
          CONFIG.messages.deniedOwner
        );
      }

      /*
       * SEM ARGUMENTO = TOGGLE.
       */
      if (!arg) {
        const current =
          settings.menuHtmlEnabled();

        return change(
          ctx,
          !current
        );
      }

      if (
        ON.includes(
          arg
        )
      ) {
        return change(
          ctx,
          true
        );
      }

      if (
        OFF.includes(
          arg
        )
      ) {
        return change(
          ctx,
          false
        );
      }

      return ctx.reply(
        [
          '⚠️ Use:',
          `${ctx.prefix}modohtml`,
          `${ctx.prefix}modohtml status`,
        ].join('\n')
      );
    },
  },
];
