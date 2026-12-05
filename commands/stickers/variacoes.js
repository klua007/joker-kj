'use strict';

const CONFIG =
  require('../../config');

const engine =
  require('../../utils/stickerEngine');

const stickerMeta =
  require('../../utils/stickerMeta');

const errorHandler =
  require('../../handlers/errorHandler');

const logger =
  require('../../utils/logger')
    .child('sticker-variants');

const MODES = {
  s2: {
    label: 'Quadrado recortado',
    op: 'crop',
    width: 512,
    height: 512,

    aliases: [
      'sticker2',
      'fig2',
      'squadrado',
    ],

    description:
      'Preenche o sticker inteiro em formato quadrado, cortando o excesso.',
  },

  s3: {
    label: 'Imagem inteira',
    op: 'contain',
    width: 512,
    height: 512,

    aliases: [
      'sticker3',
      'fig3',
      'sinteiro',
    ],

    description:
      'Mantém a imagem inteira, sem cortar.',
  },

  s4: {
    label: 'Retrato 3:4',
    op: 'crop',
    width: 384,
    height: 512,

    aliases: [
      'sticker4',
      'fig4',
      'sretrato',
    ],

    description:
      'Cria uma figurinha vertical em proporção 3:4.',
  },

  s5: {
    label: 'Paisagem 4:3',
    op: 'crop',
    width: 512,
    height: 384,

    aliases: [
      'sticker5',
      'fig5',
      'spaisagem',
    ],

    description:
      'Cria uma figurinha horizontal em proporção 4:3.',
  },

  s6: {
    label: 'Circular',
    op: 'circle',
    width: 512,
    height: 512,

    aliases: [
      'sticker6',
      'fig6',
      'scircular',
    ],

    description:
      'Cria uma figurinha circular com transparência.',
  },

  s7: {
    label: 'Esticado 1:1',
    op: 'resize',
    width: 512,
    height: 512,

    aliases: [
      'sticker7',
      'fig7',
      'sstretch',
    ],

    description:
      'Força a imagem inteira para 512x512.',
  },
};

async function getImage(ctx) {
  const media =
    await ctx.downloadMedia();

  if (!media) {
    await ctx.reply(
      '🖼️ Envie ou responda a uma imagem.'
    );

    return null;
  }

  if (
    media.type === 'sticker'
  ) {
    try {
      return await engine.webpToPng(
        media.buffer
      );
    } catch (_) {
      await ctx.reply(
        '❌ Não consegui ler esse sticker.'
      );

      return null;
    }
  }

  if (
    media.type !== 'image'
  ) {
    await ctx.reply(
      '🖼️ Esse comando funciona com imagem ou sticker estático.'
    );

    return null;
  }

  const maxBytes =
    CONFIG.limits.stickerMaxMB *
    1024 *
    1024;

  if (
    media.buffer.length >
    maxBytes
  ) {
    await ctx.reply(
      `📦 Imagem muito grande. Limite: ${CONFIG.limits.stickerMaxMB} MB.`
    );

    return null;
  }

  return media.buffer;
}

async function finalize(
  ctx,
  webp,
  command
) {
  const meta =
    stickerMeta.buildStickerMeta(
      ctx
    );

  webp =
    await engine.setStickerMetadata(
      webp,
      {
        packname:
          meta.packname,

        author:
          meta.author,

        emoji:
          meta.emoji,
      }
    );

  webp =
    await engine.ensureStickerSize(
      webp,
      {
        animated: false,
      }
    );

  const check =
    await engine.validateSticker(
      webp
    );

  logger.info(
    {
      command,
      bytes:
        check.bytes,
      width:
        check.width,
      height:
        check.height,
      valid:
        check.ok,
      reason:
        check.reason ||
        null,
    },
    '[STICKER_VARIANT]'
  );

  if (!check.ok) {
    throw new Error(
      `Sticker inválido: ${check.reason || 'erro desconhecido'}`
    );
  }

  await ctx.sendSticker(
    webp
  );
}

async function convert(
  buffer,
  spec
) {
  /*
   * Usa SOMENTE processImage + imageToWebp,
   * que já existiam no engine original.
   *
   * Isso evita depender da função
   * imageVariantToWebp que causou o problema.
   */
  const png =
    await engine.processImage(
      buffer,
      spec.op,
      {
        width:
          spec.width,

        height:
          spec.height,
      }
    );

  return engine.imageToWebp(
    png
  );
}

function createCommand(
  name,
  spec
) {
  return {
    name,

    commands: [
      name,
      ...spec.aliases,
    ],

    category:
      'stickers',

    description:
      spec.description,

    usage:
      `!${name} (respondendo a uma imagem)`,

    cooldown:
      5000,

    execute: async (ctx) => {
      const buffer =
        await getImage(ctx);

      if (!buffer) {
        return;
      }

      try {
        const webp =
          await convert(
            buffer,
            spec
          );

        await finalize(
          ctx,
          webp,
          name
        );
      } catch (err) {
        errorHandler.handle(
          ctx,
          err,
          {
            name,
          }
        );

        const reason =
          String(
            err &&
            err.message ||
            'erro desconhecido'
          )
            .split('\n')[0];

        await ctx.reply(
          [
            '❌ Não consegui criar a figurinha.',
            `▸ Modo: ${spec.label}`,
            `▸ Motivo: ${reason}`,
          ].join('\n')
        );
      }
    },
  };
}

module.exports =
  Object.entries(
    MODES
  ).map(
    ([name, spec]) =>
      createCommand(
        name,
        spec
      )
  );
