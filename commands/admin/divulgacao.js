'use strict';

const promo = require('../../utils/promoButton');

function statusText(ctx) {
  const cfg = promo.getConfig();

  return [
    '📣 *JOKER KJ • DIVULGAÇÃO GLOBAL*',
    '',
    `Status: ${cfg.enabled ? '✅ ATIVA' : '❌ DESATIVADA'}`,
    `Tipo: ${
      cfg.kind === 'channel'
        ? '📢 CANAL'
        : cfg.kind === 'group'
          ? '👥 GRUPO'
          : '—'
    }`,
    `Botão: ${cfg.label || '—'}`,
    `Link: ${cfg.url || '—'}`,
    '',
    '*Configuração:*',
    `▸ ${ctx.prefix}divulgacao grupo <link>`,
    `▸ ${ctx.prefix}divulgacao canal <link>`,
    `▸ ${ctx.prefix}divulgacao texto <nome do botão>`,
    `▸ ${ctx.prefix}divulgacao on`,
    `▸ ${ctx.prefix}divulgacao off`,
  ].join('\n');
}

module.exports = [
  {
    name: 'divulgacao',
    commands: [
      'divulgacao',
      'divulgar',
      'promobot',
      'botaolink',
    ],
    category: 'admin',
    ownerOnly: true,
    cooldown: 800,

    description:
      'Configura o botão global de grupo/canal enviado após os comandos.',

    usage:
      '!divulgacao grupo <link> | canal <link> | texto <nome> | on | off | status',

    execute: async (ctx) => {
      const op = String(ctx.args[0] || 'status')
        .trim()
        .toLowerCase();

      if (['status', 'ver'].includes(op)) {
        return ctx.reply(statusText(ctx));
      }

      if (op === 'off') {
        promo.setEnabled(false);

        return ctx.reply(
          '✅ Divulgação global desativada.\n' +
          '▸ Os dados continuam salvos para você poder usar `on` depois.'
        );
      }

      if (op === 'on') {
        try {
          promo.setEnabled(true);

          return ctx.reply(
            '✅ Divulgação global ativada.\n' +
            '▸ O botão será enviado após os comandos.'
          );
        } catch (err) {
          return ctx.reply(
            err.publicMessage ||
            '❌ Não consegui ativar a divulgação.'
          );
        }
      }

      if (['texto', 'nome', 'label'].includes(op)) {
        const label = ctx.args.slice(1).join(' ').trim();

        try {
          const cfg = promo.setLabel(label);

          return ctx.reply(
            '✅ Texto do botão atualizado.\n' +
            `▸ Novo botão: *${cfg.label}*`
          );
        } catch (err) {
          return ctx.reply(
            err.publicMessage ||
            '❌ Não consegui alterar o texto.'
          );
        }
      }

      if (['grupo', 'group', 'gp', 'canal', 'channel'].includes(op)) {
        const url = String(ctx.args[1] || '').trim();
        const customLabel = ctx.args.slice(2).join(' ').trim();

        if (!url) {
          return ctx.reply(
            op === 'canal' || op === 'channel'
              ? `Uso: ${ctx.prefix}divulgacao canal https://whatsapp.com/channel/SEU_CODIGO`
              : `Uso: ${ctx.prefix}divulgacao grupo https://chat.whatsapp.com/SEU_CODIGO`
          );
        }

        try {
          const cfg = promo.configure(
            op,
            url,
            customLabel
          );

          return ctx.reply(
            [
              '✅ *Divulgação global configurada.*',
              '',
              `Tipo: ${cfg.kind === 'channel' ? '📢 Canal' : '👥 Grupo'}`,
              `Botão: ${cfg.label}`,
              `Link: ${cfg.url}`,
              '',
              '▸ A partir de agora o CTA será enviado após os comandos.',
            ].join('\n')
          );
        } catch (err) {
          return ctx.reply(
            err.publicMessage ||
            '❌ Não consegui configurar a divulgação.'
          );
        }
      }

      return ctx.reply(
        [
          '📣 *JOKER KJ • DIVULGAÇÃO GLOBAL*',
          '',
          `▸ ${ctx.prefix}divulgacao grupo <link>`,
          `▸ ${ctx.prefix}divulgacao canal <link>`,
          `▸ ${ctx.prefix}divulgacao texto <nome>`,
          `▸ ${ctx.prefix}divulgacao status`,
          `▸ ${ctx.prefix}divulgacao on`,
          `▸ ${ctx.prefix}divulgacao off`,
        ].join('\n')
      );
    },
  },
];
