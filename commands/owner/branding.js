'use strict';

const fs =
  require('fs');

const path =
  require('path');

const CONFIG =
  require('../../config');

const branding =
  require('../../utils/branding');

const menuImage =
  require('../../utils/menuImage');

function box(
  title,
  lines
) {
  return [
    `╭・・・⪩ ${title} ⪨・・・`,

    ...lines.map(
      line =>
        `│°ꨄ‍${line}`
    ),

    '╰━━━━━─「𓆩ꨄ𓆪」─━━━━━',
  ].join('\n');
}

function extFromBuffer(buffer) {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'jpg';
  }

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }

  if (
    buffer.length >= 12 &&
    buffer
      .subarray(0, 4)
      .toString() === 'RIFF' &&
    buffer
      .subarray(8, 12)
      .toString() === 'WEBP'
  ) {
    return 'webp';
  }

  return null;
}

function removeOldMenuImages() {
  const dir =
    CONFIG.paths.assetsDir;

  for (
    const ext
    of [
      'jpg',
      'jpeg',
      'png',
      'webp',
    ]
  ) {
    const file =
      path.join(
        dir,
        `menu-custom.${ext}`
      );

    try {
      if (
        fs.existsSync(file)
      ) {
        fs.unlinkSync(file);
      }
    } catch (_) {}
  }
}

async function setMenuPhoto(ctx) {
  const media =
    await ctx.downloadMedia();

  if (
    !media ||
    media.type !== 'image' ||
    !Buffer.isBuffer(media.buffer)
  ) {
    await ctx.reply(
      [
        '🖼️ *FOTO DO MENU*',
        '',
        'Responda a uma imagem e envie:',
        `${ctx.prefix}menufoto`,
        '',
        `Remover: ${ctx.prefix}menufoto reset`,
        `Ver atual: ${ctx.prefix}menufoto ver`,
      ].join('\n')
    );

    return;
  }

  if (
    media.buffer.length >
    15 * 1024 * 1024
  ) {
    await ctx.reply(
      '❌ A imagem deve ter no máximo 15 MB.'
    );

    return;
  }

  const ext =
    extFromBuffer(
      media.buffer
    );

  if (!ext) {
    await ctx.reply(
      '❌ Formato não reconhecido. Use JPG, PNG ou WEBP.'
    );

    return;
  }

  fs.mkdirSync(
    CONFIG.paths.assetsDir,
    {
      recursive: true,
    }
  );

  removeOldMenuImages();

  const relative =
    `assets/menu-custom.${ext}`;

  const file =
    path.resolve(
      CONFIG.paths.root,
      relative
    );

  fs.writeFileSync(
    file,
    media.buffer
  );

  branding.setMenuImage(
    relative
  );

  await ctx.reply(
    box(
      '🖼️ 𝙁𝙊𝙏𝙊 𝘿𝙊 𝙈𝙀𝙉𝙐',
      [
        'Foto atualizada ✅',
        'Menu texto: atualizado',
        'Menu com botões: atualizado',
        'Submenus: atualizado',
        'Persistência: ativada',
      ]
    )
  );
}

async function resetMenuPhoto(ctx) {
  removeOldMenuImages();

  branding.resetMenuImage();

  await ctx.reply(
    '✅ Foto personalizada removida. O menu voltou para a imagem padrão.'
  );
}

async function status(ctx) {
  const b =
    branding.current();

  const image =
    menuImage.resolve('main');

  await ctx.reply(
    box(
      '🃏 𝙄𝘿𝙀𝙉𝙏𝙄𝘿𝘼𝘿𝙀 𝘿𝙊 𝘽𝙊𝙏',
      [
        `Bot: ${b.botName}`,
        `Dev: ${b.devName}`,
        `Dono: ${b.ownerName}`,
        `Prefixo: [${b.prefix}]`,

        `Foto do menu: ${
          image
            ? 'CONFIGURADA ✅'
            : 'NÃO CONFIGURADA ❌'
        }`,

        '',
        `${ctx.prefix}botnome <nome>`,
        `${ctx.prefix}devnome <nome>`,
        `${ctx.prefix}dononome <nome>`,
        `${ctx.prefix}menufoto`,
        `${ctx.prefix}prefix <novo>`,
      ]
    )
  );
}

function joinedArgs(ctx) {
  return (
    ctx.args ||
    []
  )
    .join(' ')
    .trim();
}

module.exports = [
  {
    name: 'marca',

    commands: [
      'marca',
      'branding',
      'personalizarbot',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Central de identidade visual do bot.',

    execute: async (ctx) => {
      const sub =
        String(
          ctx.args[0] ||
          'status'
        )
          .trim()
          .toLowerCase();

      const value =
        (ctx.args || [])
          .slice(1)
          .join(' ')
          .trim();

      try {
        if (
          sub === 'status' ||
          sub === 'ver'
        ) {
          return status(ctx);
        }

        if (
          sub === 'bot' ||
          sub === 'nomebot'
        ) {
          if (!value) {
            return ctx.reply(
              `${ctx.prefix}marca bot <novo nome>`
            );
          }

          const b =
            branding.setBotName(
              value
            );

          return ctx.reply(
            `✅ Nome do bot alterado para *${b.botName}*.`
          );
        }

        if (
          sub === 'dev' ||
          sub === 'developer'
        ) {
          if (!value) {
            return ctx.reply(
              `${ctx.prefix}marca dev <nome>`
            );
          }

          const b =
            branding.setDevName(
              value
            );

          return ctx.reply(
            `✅ Dev alterado para *${b.devName}*.`
          );
        }

        if (
          sub === 'dono' ||
          sub === 'owner'
        ) {
          if (!value) {
            return ctx.reply(
              `${ctx.prefix}marca dono <nome>`
            );
          }

          const b =
            branding.setOwnerName(
              value
            );

          return ctx.reply(
            `✅ Nome do dono alterado para *${b.ownerName}*.`
          );
        }

        if (
          sub === 'prefixo' ||
          sub === 'prefix'
        ) {
          if (!value) {
            return ctx.reply(
              `${ctx.prefix}marca prefixo <novo>`
            );
          }

          const old =
            ctx.prefix;

          const b =
            branding.setPrefix(
              value
            );

          return ctx.reply(
            `✅ Prefixo alterado: *${old}* → *${b.prefix}*\n` +
            `▸ Agora use: *${b.prefix}menu*`
          );
        }

        if (
          sub === 'foto' ||
          sub === 'imagem'
        ) {
          if (
            /^(reset|remover|off|padrao|padrão)$/i.test(
              value
            )
          ) {
            return resetMenuPhoto(
              ctx
            );
          }

          return setMenuPhoto(
            ctx
          );
        }

        return status(ctx);
      } catch (err) {
        return ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },

  {
    name: 'botnome',

    commands: [
      'botnome',
      'nomebot',
      'setbotnome',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Altera globalmente o nome exibido do bot.',

    execute: async (ctx) => {
      const value =
        joinedArgs(ctx);

      if (!value) {
        return ctx.reply(
          `Use: ${ctx.prefix}botnome <novo nome>`
        );
      }

      if (
        /^(reset|padrao|padrão)$/i.test(
          value
        )
      ) {
        const b =
          branding.resetBotName();

        return ctx.reply(
          `✅ Nome restaurado para *${b.botName}*.`
        );
      }

      try {
        const b =
          branding.setBotName(
            value
          );

        return ctx.reply(
          `✅ Agora o bot se chama *${b.botName}*.`
        );
      } catch (err) {
        return ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },

  {
    name: 'devnome',

    commands: [
      'devnome',
      'nomedev',
      'setdevnome',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Altera globalmente o nome do desenvolvedor.',

    execute: async (ctx) => {
      const value =
        joinedArgs(ctx);

      if (!value) {
        return ctx.reply(
          `Use: ${ctx.prefix}devnome <nome>`
        );
      }

      try {
        const b =
          /^(reset|padrao|padrão)$/i.test(
            value
          )
            ? branding.resetDevName()
            : branding.setDevName(
                value
              );

        return ctx.reply(
          `✅ Dev: *${b.devName}*`
        );
      } catch (err) {
        return ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },

  {
    name: 'dononome',

    commands: [
      'dononome',
      'nomedono',
      'setdononome',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Altera o nome público do dono.',

    execute: async (ctx) => {
      const value =
        joinedArgs(ctx);

      if (!value) {
        return ctx.reply(
          `Use: ${ctx.prefix}dononome <nome>`
        );
      }

      try {
        const b =
          /^(reset|padrao|padrão)$/i.test(
            value
          )
            ? branding.resetOwnerName()
            : branding.setOwnerName(
                value
              );

        return ctx.reply(
          `✅ Dono: *${b.ownerName}*`
        );
      } catch (err) {
        return ctx.reply(
          `⚠️ ${err.message}`
        );
      }
    },
  },

  {
    name: 'menufoto',

    commands: [
      'menufoto',
      'fotomenu',
      'setmenufoto',
    ],

    category: 'owner',
    ownerOnly: true,

    description:
      'Altera a imagem usada nos menus.',

    execute: async (ctx) => {
      const action =
        String(
          ctx.args[0] ||
          ''
        )
          .trim()
          .toLowerCase();

      if (
        [
          'reset',
          'remover',
          'remove',
          'off',
          'padrao',
          'padrão',
        ].includes(action)
      ) {
        return resetMenuPhoto(
          ctx
        );
      }

      if (
        [
          'ver',
          'atual',
          'status',
        ].includes(action)
      ) {
        const ok =
          await menuImage.sendHeaderImage(
            ctx,
            'main',
            `${CONFIG.bot.name} • imagem atual`
          );

        if (!ok) {
          await ctx.reply(
            'ℹ️ Nenhuma imagem de menu disponível.'
          );
        }

        return;
      }

      return setMenuPhoto(
        ctx
      );
    },
  },
];
