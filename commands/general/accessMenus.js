'use strict';

const vip =
  require('../../utils/vipAccess');

function formatExpiry(record) {
  if (!record) {
    return 'INATIVO';
  }

  if (!record.expiresAt) {
    return 'ATIVO • permanente';
  }

  return (
    'ATIVO • até ' +
    new Date(
      record.expiresAt
    ).toLocaleString(
      'pt-BR',
      {
        timeZone:
          'America/Sao_Paulo',
      }
    )
  );
}

function renderCommands(
  kind,
  ctx
) {
  const names =
    vip.listMenu(kind);

  if (!names.length) {
    return [
      'Nenhum comando cadastrado ainda.',
    ];
  }

  return names.map(
    (name, index) => {
      const cmd =
        vip.resolveCommand(name);

      const description =
        cmd &&
        cmd.description
          ? ` — ${cmd.description}`
          : '';

      return (
        `${index + 1}. *${ctx.prefix}${name}*` +
        description
      );
    }
  );
}

module.exports = [
  {
    name: 'menuvip',
    commands: [
      'menuvip',
      'vipmenu',
      'listavip',
    ],
    category: 'general',
    description:
      'Exibe os comandos disponíveis no pacote VIP.',
    cooldown: 2000,

    execute: async (ctx) => {
      const record =
        vip.getVip(ctx);

      const lines = [
        '👑 *JOKER KJ • MENU VIP*',
        '',
        `▸ Seu VIP: ${formatExpiry(record)}`,
        '',
        '✨ *COMANDOS*',
        '',
        ...renderCommands(
          'vip',
          ctx
        ),
        '',
        record
          ? '✅ Seu acesso VIP está ativo.'
          : '🔒 Para executar comandos VIP, é necessário possuir acesso.',
      ];

      await ctx.reply(
        lines.join('\n')
      );
    },
  },

  {
    name: 'comandosaluguel',
    commands: [
      'comandosaluguel',
      'listaaluguel',
      'menualuguelcmd',
    ],
    category: 'general',
    description:
      'Exibe os comandos destacados no plano de aluguel.',
    cooldown: 2000,

    execute: async (ctx) => {
      await ctx.reply(
        [
          '💎 *JOKER KJ • MENU ALUGUEL*',
          '',
          '📦 *RECURSOS / COMANDOS*',
          '',
          ...renderCommands(
            'rent',
            ctx
          ),
        ].join('\n')
      );
    },
  },
];
