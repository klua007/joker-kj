'use strict';

const settings = require('../../database/settings');

const SETTING_KEY = 'bot_reactions_enabled';


function enabled() {
  return settings.getBool(
    SETTING_KEY,
    true
  );
}


function parseToggle(value) {
  const v =
    String(value || '')
      .trim()
      .toLowerCase();

  if (
    [
      'on',
      '1',
      'true',
      'sim',
      'ativar',
      'ativa',
      'ligar',
      'liga',
    ].includes(v)
  ) {
    return true;
  }

  if (
    [
      'off',
      '0',
      'false',
      'nao',
      'não',
      'desativar',
      'desativa',
      'desligar',
      'desliga',
    ].includes(v)
  ) {
    return false;
  }

  return null;
}


function statusText(ctx) {
  const on = enabled();

  return [
    '╭━━━〔 🃏 REAÇÕES 〕━━━╮',
    `┃ ${on ? '✅ ATIVADAS' : '❌ DESATIVADAS'}`,
    '╰━━━━━━━━━━━━━━━━━━╯',
    '',
    '♠ Reações automáticas do Joker KJ',
    '',
    `♦ ${ctx.prefix}reacao on`,
    `♣ ${ctx.prefix}reacao off`,
    `♥ ${ctx.prefix}reacao status`,
    '',
    on
      ? '🃏 O bot pode reagir às mensagens/comandos.'
      : '🃏 O bot NÃO reagirá às mensagens/comandos.',
  ].join('\n');
}


module.exports = [
  {
    name: 'reacao',

    commands: [
      'reacao',
      'reacoes',
      'autoreacao',
      'autoreagir',
    ],

    category: 'owner',

    ownerOnly: true,

    description:
      'Liga ou desliga as reações automáticas do próprio Joker KJ.',

    usage:
      '!reacao on|off|status',

    cooldown:
      1000,

    execute: async (ctx) => {
      const sub =
        String(
          ctx.args[0] ||
          'status'
        )
          .trim()
          .toLowerCase();

      if (
        sub === 'status' ||
        sub === 'estado'
      ) {
        return ctx.reply(
          statusText(ctx)
        );
      }

      const value =
        parseToggle(sub);

      if (value === null) {
        return ctx.reply(
          [
            '🃏 *REAÇÕES JOKER KJ*',
            '',
            `Use:`,
            `${ctx.prefix}reacao on`,
            `${ctx.prefix}reacao off`,
            `${ctx.prefix}reacao status`,
          ].join('\n')
        );
      }

      settings.set(
        SETTING_KEY,
        value
          ? 'true'
          : 'false'
      );

      if (value) {
        return ctx.reply(
          [
            '╭━━━〔 🃏 〕━━━╮',
            '┃ REAÇÕES ATIVADAS ✅',
            '╰━━━〔 🃏 〕━━━╯',
            '',
            '♠ O Joker KJ voltou a reagir.',
          ].join('\n')
        );
      }

      return ctx.reply(
        [
          '╭━━━〔 🃏 〕━━━╮',
          '┃ REAÇÕES DESATIVADAS ❌',
          '╰━━━〔 🃏 〕━━━╯',
          '',
          '♠ O Joker KJ não reagirá mais às mensagens.',
          '♦ A configuração continuará após reiniciar.',
        ].join('\n')
      );
    },
  },
];
