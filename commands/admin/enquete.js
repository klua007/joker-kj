'use strict';

const ultimas = new Map();

function ajuda(ctx) {
  const p = ctx.prefix;

  return [
    '📊 *ENQUETE*',
    '',
    `▸ ${p}enquete Pergunta | Opção 1 | Opção 2`,
    `▸ ${p}enquete multi | Pergunta | Opção 1 | Opção 2 | Opção 3`,
    `▸ ${p}enquete editar Pergunta | Opção A | Opção B`,
    `▸ ${p}enquete apagar`,
    '',
    '• Normal = 1 opção por pessoa',
    '• multi = pode marcar várias opções',
    '• Máximo: 12 opções',
    '',
    '⚠️ Voto anônimo real não é garantido na enquete nativa.',
  ].join('\n');
}

async function apagarAnterior(ctx) {
  const key = ultimas.get(ctx.remoteJid);

  if (!key) return false;

  try {
    await ctx.socket.sendMessage(
      ctx.remoteJid,
      {
        delete: key,
      }
    );

    ultimas.delete(ctx.remoteJid);
    return true;
  } catch (_) {
    return false;
  }
}

async function enviar(ctx, texto, multi = false) {
  const partes = String(texto || '')
    .split('|')
    .map((x) => x.trim())
    .filter(Boolean);

  const pergunta = partes.shift();
  const opcoes = partes;

  if (!pergunta) {
    return ctx.reply(ajuda(ctx));
  }

  if (opcoes.length < 2) {
    return ctx.reply(
      '⚠️ A enquete precisa ter pelo menos *2 opções*.'
    );
  }

  if (opcoes.length > 12) {
    return ctx.reply(
      '⚠️ Máximo de *12 opções* por enquete.'
    );
  }

  const repetidas =
    new Set(
      opcoes.map((x) => x.toLowerCase())
    );

  if (repetidas.size !== opcoes.length) {
    return ctx.reply(
      '⚠️ Existem opções repetidas.'
    );
  }

  const msg =
    await ctx.socket.sendMessage(
      ctx.remoteJid,
      {
        poll: {
          name: pergunta,
          values: opcoes,

          /*
           * 1 = somente uma opção.
           * 0 = múltiplas opções.
           */
          selectableCount:
            multi ? 0 : 1,

          toAnnouncementGroup: false,
        },
      },
      {
        quoted: ctx.message,
      }
    );

  if (msg && msg.key) {
    ultimas.set(
      ctx.remoteJid,
      msg.key
    );
  }

  return msg;
}

module.exports = [
  {
    name: 'enquete',

    commands: [
      'enquete',
      'poll',
    ],

    category: 'admin',

    description:
      'Cria e gerencia enquetes do grupo.',

    usage:
      '!enquete Pergunta | Opção 1 | Opção 2',

    groupOnly: true,
    adminOnly: true,

    cooldown: 1500,

    execute: async (ctx) => {
      const raw =
        ctx.args.join(' ').trim();

      if (!raw) {
        return ctx.reply(
          ajuda(ctx)
        );
      }

      const lower =
        raw.toLowerCase();

      if (
        lower === 'ajuda' ||
        lower === 'help'
      ) {
        return ctx.reply(
          ajuda(ctx)
        );
      }

      if (
        lower === 'apagar' ||
        lower === 'deletar' ||
        lower === 'delete'
      ) {
        const ok =
          await apagarAnterior(ctx);

        return ctx.reply(
          ok
            ? '✅ Última enquete apagada.'
            : '⚠️ Não encontrei uma enquete recente do bot para apagar.'
        );
      }

      if (
        lower.startsWith('editar ')
      ) {
        const novo =
          raw.slice(7).trim();

        await apagarAnterior(ctx);

        return enviar(
          ctx,
          novo,
          false
        );
      }

      if (
        lower.startsWith('multi |')
      ) {
        const conteudo =
          raw.replace(
            /^multi\s*\|\s*/i,
            ''
          );

        return enviar(
          ctx,
          conteudo,
          true
        );
      }

      if (
        lower.startsWith('anon') ||
        lower.startsWith('anônimo') ||
        lower.startsWith('anonimo')
      ) {
        return ctx.reply(
          [
            '🔒 *ENQUETE ANÔNIMA*',
            '',
            'A enquete nativa do WhatsApp não garante anonimato neste modo.',
            'Não vou marcar como anônima e acabar expondo quem votou.',
            '',
            `▸ Use ${ctx.prefix}enquete normalmente`,
            '▸ Depois podemos criar o modo anônimo próprio do JOKER KJ.',
          ].join('\n')
        );
      }

      return enviar(
        ctx,
        raw,
        false
      );
    },
  },
];
