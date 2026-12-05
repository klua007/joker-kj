'use strict';

const vip =
  require('../../utils/vipAccess');

function targetFrom(
  ctx,
  args
) {
  if (
    ctx.mentionedJid &&
    ctx.mentionedJid.length
  ) {
    return ctx.mentionedJid[0];
  }

  if (
    ctx.quotedKey &&
    ctx.quotedKey.participant
  ) {
    return ctx.quotedKey.participant;
  }

  if (
    ctx.quotedSender
  ) {
    return ctx.quotedSender;
  }

  for (
    const arg
    of args || []
  ) {
    const raw =
      String(arg || '');

    if (
      /@(s\.whatsapp\.net|lid)$/i.test(raw)
    ) {
      return raw;
    }

    const digits =
      raw.replace(/\D/g, '');

    if (
      digits.length >= 8
    ) {
      return (
        digits +
        '@s.whatsapp.net'
      );
    }
  }

  return '';
}

function parseDuration(args) {
  const token =
    (args || [])
      .map(
        x =>
          String(x)
            .toLowerCase()
            .trim()
      )
      .find(
        x =>
          /^(?:\d+)(?:m|h|d|w)$/.test(x) ||
          /^(?:perma|permanente|vitalicio|vitalício)$/.test(x)
      );

  if (
    !token ||
    /^(?:perma|permanente|vitalicio|vitalício)$/.test(token)
  ) {
    return {
      ms:
        token
          ? 0
          : 30 * 86400000,

      label:
        token
          ? 'permanente'
          : '30 dias',
    };
  }

  const match =
    token.match(
      /^(\d+)(m|h|d|w)$/
    );

  const amount =
    Number(match[1]);

  const unit =
    match[2];

  const unitMs = {
    m: 60000,
    h: 3600000,
    d: 86400000,
    w: 604800000,
  };

  return {
    ms:
      amount *
      unitMs[unit],

    label:
      `${amount}${unit}`,
  };
}

function expirationText(record) {
  if (
    !record ||
    !record.expiresAt
  ) {
    return '♾️ Permanente';
  }

  return new Date(
    record.expiresAt
  ).toLocaleString(
    'pt-BR',
    {
      timeZone:
        'America/Sao_Paulo',
    }
  );
}

function prettyJid(jid) {
  return String(jid || '')
    .replace(
      /@s\.whatsapp\.net$/i,
      ''
    )
    .replace(
      /@lid$/i,
      ''
    );
}

function box(title, lines) {
  return [
    `╭・・・⪩ ${title} ⪨・・・`,
    ...lines.map(
      x =>
        `│°ꨄ‍${x}`
    ),
    '╰━━━━━─「𓆩ꨄ𓆪」─━━━━━',
  ].join('\n');
}

function listCommands(
  kind,
  ctx
) {
  const list =
    vip.listMenu(kind);

  if (!list.length) {
    return [
      'Nenhum comando configurado.',
    ];
  }

  return list.map(
    name =>
      `${ctx.prefix}${name}`
  );
}

module.exports = [
  {
    name: 'vip',

    commands: [
      'vip',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Gerencia usuários VIP.',

    usage:
      '&vip add @user 30d | del | status | lista',

    execute: async (ctx) => {
      const args =
        ctx.args || [];

      const action =
        String(
          args[0] ||
          'help'
        ).toLowerCase();

      if (
        action === 'lista' ||
        action === 'list'
      ) {
        const rows =
          vip.listVip();

        if (!rows.length) {
          await ctx.reply(
            box(
              '👑 𝙐𝙎𝙐Á𝙍𝙄𝙊𝙎 𝙑𝙄𝙋',
              [
                'Nenhum usuário VIP ativo.',
              ]
            )
          );

          return;
        }

        const lines =
          rows.flatMap(
            (r, i) => [
              `${i + 1}. ${prettyJid(r.jid)}`,
              `   Expira: ${expirationText(r)}`,
            ]
          );

        await ctx.reply(
          box(
            '👑 𝙐𝙎𝙐Á𝙍𝙄𝙊𝙎 𝙑𝙄𝙋',
            lines
          )
        );

        return;
      }

      const target =
        targetFrom(
          ctx,
          args.slice(1)
        );

      if (!target) {
        await ctx.reply(
          box(
            '👑 𝙂𝙀𝙍𝙀𝙉𝘾𝙄𝘼𝙍 𝙑𝙄𝙋',
            [
              `${ctx.prefix}vip add @usuario 30d`,
              `${ctx.prefix}vip add @usuario 7d`,
              `${ctx.prefix}vip add @usuario permanente`,
              `${ctx.prefix}vip del @usuario`,
              `${ctx.prefix}vip status @usuario`,
              `${ctx.prefix}vip lista`,
            ]
          )
        );

        return;
      }

      if (
        action === 'add' ||
        action === 'adicionar'
      ) {
        const duration =
          parseDuration(args);

        const record =
          vip.grant(
            target,
            duration.ms,
            {
              source: 'manual',
              addedBy:
                ctx.sender,
            }
          );

        await ctx.reply(
          box(
            '✅ 𝙑𝙄𝙋 𝘼𝙏𝙄𝙑𝘼𝘿𝙊',
            [
              `Usuário: ${prettyJid(target)}`,
              `Prazo: ${duration.label}`,
              `Expira: ${expirationText(record)}`,
            ]
          )
        );

        return;
      }

      if (
        action === 'del' ||
        action === 'remover' ||
        action === 'remove'
      ) {
        const removed =
          vip.revoke(target);

        await ctx.reply(
          removed
            ? '✅ VIP removido.'
            : 'ℹ️ Esse usuário não possuía VIP.'
        );

        return;
      }

      if (
        action === 'status'
      ) {
        const record =
          vip.getVip(target);

        if (!record) {
          await ctx.reply(
            '❌ Usuário sem VIP ativo.'
          );

          return;
        }

        await ctx.reply(
          box(
            '👑 𝙎𝙏𝘼𝙏𝙐𝙎 𝙑𝙄𝙋',
            [
              `Usuário: ${prettyJid(record.jid)}`,
              'Status: ATIVO ✅',
              `Expira: ${expirationText(record)}`,
            ]
          )
        );

        return;
      }

      await ctx.reply(
        `${ctx.prefix}vip add|del|status|lista`
      );
    },
  },

  {
    name: 'vipcmd',

    commands: [
      'vipcmd',
      'comandovip',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Gerencia comandos exclusivos do VIP.',

    usage:
      '&vipcmd add play | del play | mover play 2 | lista',

    execute: async (ctx) => {
      const [
        actionRaw,
        command,
        posRaw,
      ] =
        ctx.args || [];

      const action =
        String(
          actionRaw ||
          'lista'
        ).toLowerCase();

      if (
        action === 'lista' ||
        action === 'list'
      ) {
        await ctx.reply(
          box(
            '👑 𝘾𝙊𝙈𝘼𝙉𝘿𝙊𝙎 𝙑𝙄𝙋',
            listCommands(
              'vip',
              ctx
            )
          )
        );

        return;
      }

      if (!command) {
        await ctx.reply(
          box(
            '👑 𝙑𝙄𝙋 𝘾𝙈𝘿',
            [
              `${ctx.prefix}vipcmd add play`,
              `${ctx.prefix}vipcmd add play 1`,
              `${ctx.prefix}vipcmd del play`,
              `${ctx.prefix}vipcmd mover play 3`,
              `${ctx.prefix}vipcmd lista`,
            ]
          )
        );

        return;
      }

      try {
        if (
          action === 'add' ||
          action === 'adicionar'
        ) {
          const list =
            vip.addMenu(
              'vip',
              command,
              posRaw
            );

          vip.setVipOnly(
            command,
            true
          );

          const name =
            vip.canonical(command);

          const blocked =
            vip.isBlocked(name);

          await ctx.reply(
            box(
              '✅ 𝘾𝙊𝙈𝘼𝙉𝘿𝙊 𝙑𝙄𝙋',
              [
                `${ctx.prefix}${name}`,
                `Posição: ${list.indexOf(name) + 1}`,
                'Acesso base: VIP 👑',

                blocked
                  ? 'Blockcmd: ATIVO — continua bloqueado para não-dono.'
                  : 'Blockcmd: desativado.',
              ]
            )
          );

          return;
        }

        if (
          action === 'del' ||
          action === 'remover'
        ) {
          const name =
            vip.canonical(command);

          vip.removeMenu(
            'vip',
            command
          );

          vip.setVipOnly(
            command,
            false
          );

          await ctx.reply(
            box(
              '✅ 𝙑𝙄𝙋 𝙍𝙀𝙈𝙊𝙑𝙄𝘿𝙊',
              [
                `${ctx.prefix}${name}`,
                'Acesso base: PÚBLICO',

                vip.isBlocked(name)
                  ? 'Blockcmd continua ATIVO.'
                  : 'Comando liberado.',
              ]
            )
          );

          return;
        }

        if (
          action === 'mover' ||
          action === 'move'
        ) {
          const list =
            vip.moveMenu(
              'vip',
              command,
              posRaw
            );

          const name =
            vip.canonical(command);

          await ctx.reply(
            `✅ ${ctx.prefix}${name} agora está na posição ${list.indexOf(name) + 1}.`
          );

          return;
        }

        if (
          action === 'status'
        ) {
          const name =
            vip.canonical(command);

          if (!name) {
            throw new Error(
              'Comando não encontrado.'
            );
          }

          await ctx.reply(
            box(
              '👑 𝙎𝙏𝘼𝙏𝙐𝙎 𝙑𝙄𝙋 𝘾𝙈𝘿',
              [
                `${ctx.prefix}${name}`,

                `VIP: ${
                  vip.getBaseAccess(name) === 'vip'
                    ? 'SIM ✅'
                    : 'NÃO ❌'
                }`,

                `Bloqueado: ${
                  vip.isBlocked(name)
                    ? 'SIM 🚫'
                    : 'NÃO ✅'
                }`,
              ]
            )
          );

          return;
        }
      } catch (err) {
        await ctx.reply(
          `⚠️ ${err.message}`
        );

        return;
      }

      await ctx.reply(
        `${ctx.prefix}vipcmd add|del|mover|lista|status`
      );
    },
  },

  {
    name: 'aluguelcmd',

    commands: [
      'aluguelcmd',
      'cmdaluguel',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Gerencia a lista de comandos de aluguel.',

    execute: async (ctx) => {
      const [
        actionRaw,
        command,
        posRaw,
      ] =
        ctx.args || [];

      const action =
        String(
          actionRaw ||
          'lista'
        ).toLowerCase();

      if (
        action === 'lista' ||
        action === 'list'
      ) {
        await ctx.reply(
          box(
            '💎 𝘾𝙊𝙈𝘼𝙉𝘿𝙊𝙎 𝘿𝙀 𝘼𝙇𝙐𝙂𝙐𝙀𝙇',
            listCommands(
              'rent',
              ctx
            )
          )
        );

        return;
      }

      if (!command) {
        await ctx.reply(
          `${ctx.prefix}aluguelcmd add|del|mover|lista <comando>`
        );

        return;
      }

      try {
        if (
          action === 'add' ||
          action === 'adicionar'
        ) {
          vip.addMenu(
            'rent',
            command,
            posRaw
          );

          await ctx.reply(
            `✅ ${command} adicionado à lista de aluguel.`
          );

          return;
        }

        if (
          action === 'del' ||
          action === 'remover'
        ) {
          vip.removeMenu(
            'rent',
            command
          );

          await ctx.reply(
            `✅ ${command} removido da lista de aluguel.`
          );

          return;
        }

        if (
          action === 'mover' ||
          action === 'move'
        ) {
          const list =
            vip.moveMenu(
              'rent',
              command,
              posRaw
            );

          const name =
            vip.canonical(command);

          await ctx.reply(
            `✅ ${name} movido para ${list.indexOf(name) + 1}.`
          );

          return;
        }
      } catch (err) {
        await ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },

  {
    name: 'cmdacesso',

    commands: [
      'cmdacesso',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Define acesso público, VIP ou bloqueado.',

    usage:
      '&cmdacesso play publico|vip|bloqueado',

    execute: async (ctx) => {
      const [
        command,
        mode,
      ] =
        ctx.args || [];

      if (!command) {
        await ctx.reply(
          `${ctx.prefix}cmdacesso <comando> publico|vip|bloqueado`
        );

        return;
      }

      if (!mode) {
        const name =
          vip.canonical(command);

        if (!name) {
          await ctx.reply(
            '❌ Comando não encontrado.'
          );

          return;
        }

        await ctx.reply(
          box(
            '🔐 𝘼𝘾𝙀𝙎𝙎𝙊 𝘿𝙊 𝘾𝙊𝙈𝘼𝙉𝘿𝙊',
            [
              `${ctx.prefix}${name}`,
              `Acesso: ${vip.getAccess(name).toUpperCase()}`,
            ]
          )
        );

        return;
      }

      try {
        const result =
          vip.setAccess(
            command,
            mode
          );

        const name =
          vip.canonical(command);

        await ctx.reply(
          `✅ ${ctx.prefix}${name} → ${result.toUpperCase()}`
        );
      } catch (err) {
        await ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },

  {
    name: 'blockcmd',

    commands: [
      'blockcmd',
    ],

    aliases: [
      'bloquearcmd',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Desativa completamente um comando para não-donos.',

    usage:
      '&blockcmd play | lista',

    execute: async (ctx) => {
      const command =
        String(
          ctx.args &&
          ctx.args[0] ||
          ''
        ).trim();

      if (
        command.toLowerCase() === 'lista'
      ) {
        const rows =
          vip.listBlocked();

        await ctx.reply(
          box(
            '🚫 𝘾𝙊𝙈𝘼𝙉𝘿𝙊𝙎 𝘽𝙇𝙊𝙌𝙐𝙀𝘼𝘿𝙊𝙎',
            rows.length
              ? rows.map(
                  x =>
                    `${ctx.prefix}${x}`
                )
              : [
                  'Nenhum comando bloqueado.',
                ]
          )
        );

        return;
      }

      if (!command) {
        await ctx.reply(
          `${ctx.prefix}blockcmd <comando>\n${ctx.prefix}blockcmd lista`
        );

        return;
      }

      try {
        const name =
          vip.blockCommand(
            command
          );

        await ctx.reply(
          box(
            '🚫 𝘾𝙊𝙈𝘼𝙉𝘿𝙊 𝘽𝙇𝙊𝙌𝙐𝙀𝘼𝘿𝙊',
            [
              `${ctx.prefix}${name}`,
              'Não-dono: não executa.',
              'Não-dono: não recebe resposta.',
              'Dono: continua funcionando.',
            ]
          )
        );
      } catch (err) {
        await ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },

  {
    name: 'unblockcmd',

    commands: [
      'unblockcmd',
    ],

    aliases: [
      'liberarcmd',
      'desbloquearcmd',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Reativa um comando bloqueado por blockcmd.',

    execute: async (ctx) => {
      const command =
        String(
          ctx.args &&
          ctx.args[0] ||
          ''
        ).trim();

      if (!command) {
        await ctx.reply(
          `${ctx.prefix}unblockcmd <comando>`
        );

        return;
      }

      try {
        const result =
          vip.unblockCommand(
            command
          );

        await ctx.reply(
          box(
            '✅ 𝘾𝙊𝙈𝘼𝙉𝘿𝙊 𝙇𝙄𝘽𝙀𝙍𝘼𝘿𝙊',
            [
              `${ctx.prefix}${result.command}`,
              `Acesso restaurado: ${result.access.toUpperCase()}`,
            ]
          )
        );
      } catch (err) {
        await ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },
];
