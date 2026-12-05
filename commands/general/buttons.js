'use strict';

const CONFIG =
  require('../../config');

const settings =
  require('../../database/settings');

const safety =
  require('../../utils/safety');

function currentMode() {
  const raw =
    String(
      settings.get(
        'buttons_mode',
        'new'
      ) ||
      'new'
    )
      .trim()
      .toLowerCase();

  return (
    raw === 'legacy'
      ? 'legacy'
      : 'new'
  );
}

function label(mode) {
  return (
    mode === 'legacy'
      ? 'LEGACY'
      : 'NOVO / LISTA'
  );
}

async function status(ctx) {
  const enabled =
    settings.buttonsEnabled();

  const mode =
    currentMode();

  const blocked =
    safety.blocksInteractive();

  await ctx.reply(
    [
      '╭・・・⪩ 🔘 𝘽𝙊𝙏Õ𝙀𝙎 ⪨・・・',
      `│°ꨄ‍Status: ${enabled ? 'ATIVADOS ✅' : 'DESATIVADOS ❌'}`,
      `│°ꨄ‍Modo: ${label(mode)}`,
      `│°ꨄ‍Safe Mode: ${blocked ? 'BLOQUEANDO ⚠️' : 'NORMAL ✅'}`,
      '├・・・・・・・・・・・・',
      `│°ꨄ‍${ctx.prefix}botoes novo`,
      `│°ꨄ‍${ctx.prefix}botoes legacy`,
      `│°ꨄ‍${ctx.prefix}botoes on`,
      `│°ꨄ‍${ctx.prefix}botoes off`,
      '╰━━━━━─「𓆩ꨄ𓆪」─━━━━━',
    ].join('\n')
  );
}

module.exports = [
  {
    name:
      'botao',

    commands: [
      'botao',
      'botões',
      'botoes',
      'buttons',
    ],

    category:
      'general',

    description:
      'Configura o sistema de botões.',

    usage:
      '!botoes novo | legacy | on | off',

    cooldown:
      1000,

    execute: async (ctx) => {
      const arg =
        String(
          ctx.args[0] ||
          'status'
        )
          .trim()
          .toLowerCase();

      if (
        [
          'status',
          'ver',
          'info',
        ].includes(arg)
      ) {
        return status(ctx);
      }

      if (!ctx.isOwner) {
        return ctx.reply(
          CONFIG.messages.deniedOwner
        );
      }

      if (
        [
          'novo',
          'new',
          'lista',
          'normal',
          'moderno',
        ].includes(arg)
      ) {
        settings.set(
          'buttons_mode',
          'new'
        );

        settings.setButtonsEnabled(
          true
        );

        return ctx.reply(
          '✅ Menu por botões voltou ao modo *NORMAL / LISTA*.'
        );
      }

      if (
        [
          'legacy',
          'antigo',
          'old',
          'classico',
          'clássico',
        ].includes(arg)
      ) {
        settings.set(
          'buttons_mode',
          'legacy'
        );

        settings.setButtonsEnabled(
          true
        );

        return ctx.reply(
          '✅ Botões *LEGACY* ativados.'
        );
      }

      if (
        [
          'on',
          'ligar',
          'ativar',
          '1',
        ].includes(arg)
      ) {
        settings.setButtonsEnabled(
          true
        );

        return ctx.reply(
          `✅ Botões ativados: *${label(currentMode())}*.`
        );
      }

      if (
        [
          'off',
          'desligar',
          'desativar',
          '0',
        ].includes(arg)
      ) {
        settings.setButtonsEnabled(
          false
        );

        return ctx.reply(
          '✅ Botões desativados.'
        );
      }

      return status(ctx);
    },
  },
];
