'use strict';

const CONFIG = require('../../config');
const settings = require('../../database/settings');

const ON = new Set([
  'on',
  'ligar',
  'ativar',
  '1',
  'sim',
]);

const OFF = new Set([
  'off',
  'desligar',
  'desativar',
  '0',
  'nao',
  'não',
]);

function enabled() {
  return settings.getBool(
    'ping_html',
    false
  );
}

function statusText(ctx) {
  let permitido = true;

  try {
    permitido =
      !require('../../utils/safety')
        .blocksRichCards();
  } catch (_) {}

  return [
    '⚡ *PING HTML*',
    '━━━━━━━━━━━━━━━━━━━━',
    `▸ Estado: ${
      enabled()
        ? '✅ LIGADO'
        : '⚪ DESLIGADO'
    }`,
    `▸ Card permitido agora: ${
      permitido
        ? '✅ Sim'
        : '⚠️ Não — modo seguro'
    }`,
    '',
    `▸ \`${ctx.prefix}pinghtml on\``,
    `▸ \`${ctx.prefix}pinghtml off\``,
    `▸ \`${ctx.prefix}pinghtml status\``,
    '',
    `▸ Teste: \`${ctx.prefix}ping\``,
  ].join('\n');
}

module.exports = [
  {
    name: 'pinghtml',

    commands: [
      'pinghtml',
    ],

    category: 'general',

    description:
      'Liga/desliga o card HTML do Ping.',

    usage:
      '!pinghtml on|off|status',

    cooldown: 1500,

    execute: async (ctx) => {
      const arg =
        String(
          ctx.args[0] ||
          'status'
        )
          .trim()
          .toLowerCase();

      if (
        arg === 'status' ||
        !arg
      ) {
        return ctx.reply(
          statusText(ctx)
        );
      }

      if (
        !ON.has(arg) &&
        !OFF.has(arg)
      ) {
        return ctx.reply(
          [
            '⚠️ Opção inválida.',
            '',
            'Use:',
            `▸ ${ctx.prefix}pinghtml on`,
            `▸ ${ctx.prefix}pinghtml off`,
            `▸ ${ctx.prefix}pinghtml status`,
          ].join('\n')
        );
      }

      if (!ctx.isOwner) {
        return ctx.reply(
          CONFIG.messages.deniedOwner
        );
      }

      const novo =
        ON.has(arg);

      settings.set(
        'ping_html',
        novo
          ? 'true'
          : 'false'
      );

      if (
        settings.getBool(
          'ping_html',
          false
        ) !== novo
      ) {
        return ctx.reply(
          '❌ Não consegui salvar o estado do Ping HTML.'
        );
      }

      return ctx.reply(
        novo
          ? `✅ *Ping HTML ativado.*\n▸ Use ${ctx.prefix}ping`
          : `✅ *Ping HTML desativado.*\n▸ ${ctx.prefix}ping voltou ao formato tradicional.`
      );
    },
  },
];
