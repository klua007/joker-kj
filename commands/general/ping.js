'use strict';

const os = require('os');

const buttonHandler =
  require('../../handlers/buttonHandler');

const commandButtons =
  require('../../utils/commandButtons');

const settings =
  require('../../database/settings');

const RETRY_ID = 'lua:ping:retry';


function ensureButtons() {
  if (buttonHandler.has(RETRY_ID)) {
    return;
  }

  buttonHandler.register(
    RETRY_ID,
    async (ctx) => {
      return require(
        '../../handlers/commandHandler'
      ).runByName(
        ctx,
        'ping',
        []
      );
    }
  );
}


function cargo(ctx) {
  if (ctx.isOwner) return '👑 Dono';
  if (ctx.isAdmin) return '🛡️ Administrador';
  if (ctx.isX9) return '🕵️ X9';
  if (ctx.isGold) return '⭐ Gold';

  return '👤 Membro';
}


function botId(ctx) {
  const id =
    ctx &&
    ctx.socket &&
    ctx.socket.user &&
    ctx.socket.user.id;

  if (!id) return 'JOKER KJ';

  return String(id)
    .split(':')[0]
    .split('@')[0];
}


async function sendHtml(ctx, ms) {
  if (
    !settings.getBool(
      'ping_html',
      false
    )
  ) {
    return false;
  }

  try {
    const users =
      require('../../database/users');

    const rpg =
      require('../../database/rpg');

    const economy =
      require('../../database/economy');

    const pingHtml =
      require('../../utils/pingProfileHtml');

    const { registry } =
      require('../../engine/plugins');

    const { formatMoney } =
      require('../../utils/formatter');


    const user =
      users.get(ctx.sender);

    const player =
      rpg.getPlayer(ctx.sender);

    const eco =
      economy.get(ctx.sender);


    const nome =
      (
        user &&
        user.name
      ) ||
      (
        ctx.message &&
        ctx.message.pushName
      ) ||
      'Usuário';


    const ram =
      process.memoryUsage();


    await pingHtml.send(
      ctx,
      {
        ping: ms,

        nome,

        id:
          ctx.sender,

        cargo:
          cargo(ctx),

        level:
          user &&
          user.level != null
            ? user.level
            : '-',

        xp:
          user &&
          user.xp != null
            ? user.xp
            : '-',

        reputacao:
          user &&
          user.reputation != null
            ? user.reputation
            : '0',

        mensagens:
          user &&
          user.messages != null
            ? user.messages
            : '0',

        sobre:
          user &&
          user.about
            ? user.about
            : '',

        gold:
          !!ctx.isGold,

        carteira:
          eco
            ? formatMoney(eco.wallet)
            : '-',

        banco:
          eco
            ? formatMoney(eco.bank)
            : '-',

        rpgLevel:
          player &&
          player.level != null
            ? player.level
            : '-',

        profissao:
          player &&
          player.profession
            ? player.profession
            : 'Sem profissão',

        prefixo:
          ctx.prefix,

        uptime:
          pingHtml.uptime(
            process.uptime()
          ),

        comandos:
          String(
            registry.count()
          ),

        node:
          process.version,

        ram:
          `${Math.round(
            ram.rss /
            1024 /
            1024
          )} MB`,

        plataforma:
          os.platform(),

        bot:
          botId(ctx),

        hora:
          new Date()
            .toLocaleTimeString(
              'pt-BR',
              {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              }
            ),
      }
    );

    return true;

  } catch (err) {

    try {
      require('../../utils/logger')
        .child('ping')
        .warn(
          {
            err:
              err &&
              err.message,
          },
          'ping HTML falhou; usando texto'
        );
    } catch (_) {}

    return false;
  }
}


module.exports = [
  {
    name: 'ping',

    commands: [
      'ping',
    ],

    category: 'general',

    description:
      'Testa a resposta do bot.',

    usage:
      '!ping',

    cooldown: 2000,

    execute: async (ctx) => {
      ensureButtons();

      const ts =
        ctx.message.messageTimestamp
          ? Number(
              ctx.message.messageTimestamp
            ) * 1000
          : Date.now();

      const ms =
        Math.max(
          0,
          Date.now() - ts
        );


      /*
       * HTML ligado:
       * tenta primeiro o card visual.
       */
      if (
        await sendHtml(
          ctx,
          ms
        )
      ) {
        return;
      }


      /*
       * HTML desligado ou falhou:
       * mantém exatamente o Ping tradicional.
       */
      const text = [
        '🏓 *Pong!*',
        `▸ Latência: ${ms}ms`,
        `▸ Prefixo: ${ctx.prefix}`,
        '▸ Bot online ✅',
      ].join('\n');


      return commandButtons.sendText(
        ctx,
        text,
        {
          buttons: [
            commandButtons.quickReply(
              '⚡ Teste novamente',
              RETRY_ID
            ),
          ],

          footer:
            '🃏 JOKER KJ • Status',

          promo: true,
        }
      );
    },
  },
];
