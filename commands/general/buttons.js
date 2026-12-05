/**
 * `!botao` — atalho de interface INDIVIDUAL (`on|off`) + painel do sistema.
 *
 * O `!botao on|off` vale só para QUEM mandou o comando (a preferência fica
 * guardada por usuário — ver commands/general/modo.js). O dono continua
 * podendo mexer no estilo global antigo com `!botao novo|legacy`.
 */

'use strict';

const CONFIG =
  require('../../config');

const prefs =
  require('../../database/userInterfacePrefs');

const userInterface =
  require('../../utils/userInterface');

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

  const who =
    userInterface.getUserInterface(ctx, ctx);

  await ctx.reply(
    [
      '╭・・・⪩ 🔘 𝘽𝙊𝙏Õ𝙀𝙎 ⪨・・・',
      `│°ꨄ‍Status global: ${enabled ? 'ATIVADOS ✅' : 'DESATIVADOS ❌'}`,
      `│°ꨄ‍Estilo: ${label(mode)}`,
      `│°ꨄ‍Sua interface: ${prefs.labelOf(who.mode)}`,
      `│°ꨄ‍Safe Mode: ${blocked ? 'BLOQUEANDO ⚠️' : 'NORMAL ✅'}`,
      '├・・・・・・・・・・・・',
      `│°ꨄ‍${ctx.prefix}modo texto | botao | botao novo | html`,
      `│°ꨄ‍${ctx.prefix}botoes novo`,
      `│°ꨄ‍${ctx.prefix}botoes legacy`,
      `│°ꨄ‍${ctx.prefix}botoes on`,
      `│°ꨄ‍${ctx.prefix}botoes off`,
      '╰━━━━━─「𓆩ꨄ𓆪」─━━━━━',
    ].join('\n')
  );
}

/** Atalho individual: guarda a escolha do REMETENTE (nunca da sala). */
async function setOwnMode(ctx, mode, extra = '') {
  try {
    prefs.set(ctx.sender, mode, ctx.identidades || [ctx.sender]);
  } catch (err) {
    return ctx.reply(
      `❌ Não consegui salvar sua interface: ${(err && err.message) || 'erro no banco'}.`
    );
  }
  const who = userInterface.getUserInterface(ctx, ctx);
  return ctx.reply(
    [
      `✅ Sua interface: *${prefs.labelOf(who.mode)}*${who.reason ? ` — ${who.reason}` : ''}`,
      '▸ Vale só para você, em todos os chats.',
      extra ? `▸ ${extra}` : '',
      `▸ Trocar: ${ctx.prefix}modo`,
    ]
      .filter(Boolean)
      .join('\n')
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

      /*
       * on/off = INTERFACE INDIVIDUAL (todos os usuários).
       * O `!botao` antigo (estilo novo/legacy) continua igual e segue
       * restrito ao dono — nada de recurso removido.
       */
      if (['on', 'ligar', 'ativar', '1'].includes(arg)) {
        return setOwnMode(ctx, 'buttons');
      }

      if (['off', 'desligar', 'desativar', '0'].includes(arg)) {
        return setOwnMode(ctx, 'text');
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

      return status(ctx);
    },
  },
];
