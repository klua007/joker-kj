'use strict';

const groups = require('../../database/groups');
const safety = require('../../utils/safety');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function participantIds(ctx) {
  const list =
    Array.isArray(ctx.participants)
      ? ctx.participants
      : [];

  const out = [];

  for (const p of list) {
    const id =
      typeof p === 'string'
        ? p
        : (
            p.id ||
            p.jid ||
            p.lid ||
            ''
          );

    if (
      id &&
      !out.includes(id)
    ) {
      out.push(id);
    }
  }

  return out;
}

function getLinks(jid) {
  const s =
    groups.getSettings(jid);

  const links =
    s.limparChatLinks &&
    typeof s.limparChatLinks === 'object'
      ? s.limparChatLinks
      : {};

  return {
    grupo:
      String(
        links.grupo || ''
      ).trim(),

    canal:
      String(
        links.canal || ''
      ).trim(),

    fixado:
      String(
        links.fixado || ''
      ).trim(),
  };
}

function setLink(jid, tipo, url) {
  const atual =
    getLinks(jid);

  atual[tipo] =
    String(url || '').trim();

  groups.setSetting(
    jid,
    'limparChatLinks',
    atual
  );

  return atual;
}

function validUrl(value) {
  try {
    const url =
      new URL(
        String(value || '')
      );

    return (
      url.protocol === 'https:' ||
      url.protocol === 'http:'
    );
  } catch (_) {
    return false;
  }
}

function buttonLink(text, url) {
  return {
    name: 'cta_url',

    buttonParamsJson:
      JSON.stringify({
        display_text: text,
        url,
        merchant_url: url,
      }),
  };
}

function buildButtons(links) {
  const buttons = [];

  if (links.grupo) {
    buttons.push(
      buttonLink(
        '👥 Ir para o grupo',
        links.grupo
      )
    );
  }

  if (links.canal) {
    buttons.push(
      buttonLink(
        '📢 Ir para o canal',
        links.canal
      )
    );
  }

  if (links.fixado) {
    buttons.push(
      buttonLink(
        '📌 Link fixado',
        links.fixado
      )
    );
  }

  return buttons.slice(0, 3);
}

function linksText(links) {
  const out = [];

  if (links.grupo) {
    out.push(
      `👥 Grupo:\n${links.grupo}`
    );
  }

  if (links.canal) {
    out.push(
      `📢 Canal:\n${links.canal}`
    );
  }

  if (links.fixado) {
    out.push(
      `📌 Link fixado:\n${links.fixado}`
    );
  }

  return out.join('\n\n');
}

async function sendFinal(ctx, mentions) {
  const links =
    getLinks(ctx.remoteJid);

  const buttons =
    buildButtons(links);

  const text = [
    '🔓 *GRUPO ABERTO*',
    '',
    '✅ Limpeza concluída.',
    `👥 Membros: ${mentions.length}`,
    '',
    '🃏 JOKER KJ',
  ].join('\n');

  /*
   * Quando o modo seguro permitir,
   * tenta enviar os CTAs de URL.
   */
  if (
    buttons.length &&
    !safety.blocksInteractive()
  ) {
    try {
      await ctx.socket.sendMessage(
        ctx.remoteJid,
        {
          text,

          footer:
            '🃏 JOKER KJ • Grupo aberto',

          interactiveButtons:
            buttons,

          mentions,
        }
      );

      return true;
    } catch (_) {
      /*
       * Se o cliente/fork não aceitar
       * cta_url, cai no fallback abaixo.
       */
    }
  }

  /*
   * Fallback sempre funcional:
   * os links continuam clicáveis.
   */
  const extra =
    linksText(links);

  await ctx.socket.sendMessage(
    ctx.remoteJid,
    {
      text:
        extra
          ? `${text}\n\n${extra}`
          : text,

      mentions,
    }
  );

  return true;
}

const LIMPEZA = [
  '𝐾𝐴𝑅𝑀𝐴',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  'نيكس.',
].join('\n');

function help(ctx) {
  const p = ctx.prefix;

  return [
    '🧹 *LIMPAR CHAT*',
    '',
    `▸ ${p}limparchat`,
    '',
    '*Configurar botões:*',
    `▸ ${p}limparchat setgrupo <link>`,
    `▸ ${p}limparchat setcanal <link>`,
    `▸ ${p}limparchat setlink <link>`,
    '',
    '*Remover botão:*',
    `▸ ${p}limparchat delgrupo`,
    `▸ ${p}limparchat delcanal`,
    `▸ ${p}limparchat dellink`,
    '',
    `▸ ${p}limparchat links`,
  ].join('\n');
}

module.exports = [
  {
    name: 'limparchat',

    commands: [
      'limparchat',
      'limpargp',
      'clearchat',
    ],

    category: 'admin',

    description:
      'Limpa visualmente o chat, fecha/reabre o grupo e envia atalhos.',

    usage:
      '!limparchat',

    groupOnly: true,
    adminOnly: true,
    botAdmin: true,

    cooldown: 30000,

    execute: async (ctx) => {
      const sock =
        ctx.socket;

      const jid =
        ctx.remoteJid;

      const sub =
        String(
          ctx.args[0] || ''
        )
          .trim()
          .toLowerCase();

      /*
       * Configuração dos links.
       */
      if (
        sub === 'setgrupo' ||
        sub === 'setcanal' ||
        sub === 'setlink'
      ) {
        const url =
          ctx.args
            .slice(1)
            .join(' ')
            .trim();

        if (!validUrl(url)) {
          return ctx.reply(
            '⚠️ Informe um link válido começando com http:// ou https://'
          );
        }

        const tipo =
          sub === 'setgrupo'
            ? 'grupo'
            : sub === 'setcanal'
              ? 'canal'
              : 'fixado';

        setLink(
          jid,
          tipo,
          url
        );

        return ctx.reply(
          `✅ Botão *${tipo}* configurado.`
        );
      }

      if (
        sub === 'delgrupo' ||
        sub === 'delcanal' ||
        sub === 'dellink'
      ) {
        const tipo =
          sub === 'delgrupo'
            ? 'grupo'
            : sub === 'delcanal'
              ? 'canal'
              : 'fixado';

        setLink(
          jid,
          tipo,
          ''
        );

        return ctx.reply(
          `✅ Botão *${tipo}* removido.`
        );
      }

      if (sub === 'links') {
        const links =
          getLinks(jid);

        return ctx.reply(
          [
            '🔗 *LINKS DA LIMPEZA*',
            '',
            `👥 Grupo: ${
              links.grupo || '—'
            }`,
            '',
            `📢 Canal: ${
              links.canal || '—'
            }`,
            '',
            `📌 Fixado: ${
              links.fixado || '—'
            }`,
          ].join('\n')
        );
      }

      if (
        sub === 'help' ||
        sub === 'ajuda'
      ) {
        return ctx.reply(
          help(ctx)
        );
      }

      let fechado = false;

      try {
        /*
         * Fecha o grupo.
         */
        await sock.groupSettingUpdate(
          jid,
          'announcement'
        );

        fechado = true;

        /*
         * Limpeza visual.
         */
        for (
          let i = 0;
          i < 6;
          i += 1
        ) {
          await sock.sendMessage(
            jid,
            {
              text: LIMPEZA,
            }
          );

          await sleep(180);
        }
      } finally {
        /*
         * Tenta reabrir mesmo se
         * alguma mensagem falhar.
         */
        if (fechado) {
          try {
            await sock.groupSettingUpdate(
              jid,
              'not_announcement'
            );
          } catch (_) {}
        }
      }

      const mentions =
        participantIds(ctx);

      await sendFinal(
        ctx,
        mentions
      );
    },
  },
];
