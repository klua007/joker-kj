'use strict';

const reviews = require('../../utils/reviews');
const settings = require('../../database/settings');
const rental = require('../../database/rental');

const MIN_INTERVAL =
  5 * 60 * 1000;

const MAX_INTERVAL =
  365 * 24 * 60 * 60 * 1000;


function boolLabel(v) {
  return v
    ? '✅ ON'
    : '❌ OFF';
}


function parseToggle(value) {
  const v =
    String(value || '')
      .trim()
      .toLowerCase();

  if (
    ['on', '1', 'true', 'sim', 'ativar'].includes(v)
  ) {
    return true;
  }

  if (
    ['off', '0', 'false', 'nao', 'não', 'desativar'].includes(v)
  ) {
    return false;
  }

  return null;
}


function statusText(ctx) {
  const cfg =
    reviews.config();

  return [
    '📊 *JOKER KJ • SISTEMA DE AVALIAÇÃO*',
    '',
    `▸ Automático: ${boolLabel(cfg.automatic)}`,
    `▸ Intervalo: ${rental.durationLabel(cfg.intervalMs)}`,
    `▸ Após suporte: ${boolLabel(cfg.support)}`,
    `▸ Fim do VIP: ${boolLabel(cfg.vipExpiry)}`,
    `▸ Fim do aluguel: ${boolLabel(cfg.rentalExpiry)}`,
    `▸ Avaliações salvas: ${reviews.countReviews()}`,
    '',
    '⚙️ *Configuração*',
    `${ctx.prefix}avaliacao automatico on|off`,
    `${ctx.prefix}avaliacao intervalo 30d`,
    `${ctx.prefix}avaliacao suporte on|off`,
    `${ctx.prefix}avaliacao vip on|off`,
    `${ctx.prefix}avaliacao aluguel on|off`,
    `${ctx.prefix}avaliacao historico`,
    `${ctx.prefix}avaliacao verificar`,
  ].join('\n');
}


const avaliar = {
  name: 'avaliar',

  commands: [
    'avaliar',
    'review',
    'feedback',
  ],

  category: 'general',

  description:
    'Avalia o JOKER KJ com estrelas e envia um diagnóstico ao dono.',

  usage:
    '!avaliar',

  cooldown:
    3000,

  execute:
    async (ctx) => {
      await reviews.start(
        ctx,
        'manual'
      );
    },
};


const avaliacao = {
  name: 'avaliacao',

  commands: [
    'avaliacao',
    'avaliacoes',
    'reviews',
  ],

  category: 'owner',

  ownerOnly: true,

  description:
    'Configura e consulta o sistema de avaliações do JOKER KJ.',

  usage:
    '!avaliacao status',

  cooldown:
    1000,

  execute:
    async (ctx) => {
      reviews.ensureSchema();

      const sub =
        String(
          ctx.args[0] ||
          'status'
        )
          .trim()
          .toLowerCase();


      if (
        sub === 'status'
      ) {
        return ctx.reply(
          statusText(ctx)
        );
      }


      if (
        sub === 'automatico' ||
        sub === 'automático' ||
        sub === 'auto'
      ) {
        const value =
          parseToggle(
            ctx.args[1]
          );

        if (
          value === null
        ) {
          return ctx.reply(
            `Uso: ${ctx.prefix}avaliacao automatico on|off`
          );
        }

        settings.set(
          'review_auto_enabled',
          value
            ? 'true'
            : 'false'
        );

        return ctx.reply(
          `✅ Avaliações automáticas: ${value ? 'ATIVADAS' : 'DESATIVADAS'}.`
        );
      }


      if (
        sub === 'intervalo'
      ) {
        const raw =
          ctx.args[1];

        if (!raw) {
          return ctx.reply(
            `Uso: ${ctx.prefix}avaliacao intervalo 30d`
          );
        }

        let ms;

        try {
          ms =
            rental.parseDuration(
              raw
            );
        } catch (_) {
          return ctx.reply(
            '❌ Intervalo inválido. Exemplos: 5m, 1h, 7d, 15d, 30d.'
          );
        }

        if (
          ms == null ||
          ms < MIN_INTERVAL ||
          ms > MAX_INTERVAL
        ) {
          return ctx.reply(
            '❌ Use um intervalo entre 5 minutos e 365 dias.'
          );
        }

        settings.set(
          'review_interval_ms',
          String(ms)
        );

        return ctx.reply(
          `✅ Intervalo das avaliações: *${rental.durationLabel(ms)}*.`
        );
      }


      if (
        sub === 'suporte'
      ) {
        const value =
          parseToggle(
            ctx.args[1]
          );

        if (
          value === null
        ) {
          return ctx.reply(
            `Uso: ${ctx.prefix}avaliacao suporte on|off`
          );
        }

        settings.set(
          'review_support_enabled',
          value
            ? 'true'
            : 'false'
        );

        return ctx.reply(
          `✅ Avaliação após suporte: ${value ? 'ATIVADA' : 'DESATIVADA'}.`
        );
      }


      if (
        sub === 'vip'
      ) {
        const value =
          parseToggle(
            ctx.args[1]
          );

        if (
          value === null
        ) {
          return ctx.reply(
            `Uso: ${ctx.prefix}avaliacao vip on|off`
          );
        }

        settings.set(
          'review_vip_expiry_enabled',
          value
            ? 'true'
            : 'false'
        );

        return ctx.reply(
          `✅ Avaliação no fim do VIP: ${value ? 'ATIVADA' : 'DESATIVADA'}.`
        );
      }


      if (
        sub === 'aluguel'
      ) {
        const value =
          parseToggle(
            ctx.args[1]
          );

        if (
          value === null
        ) {
          return ctx.reply(
            `Uso: ${ctx.prefix}avaliacao aluguel on|off`
          );
        }

        settings.set(
          'review_rental_expiry_enabled',
          value
            ? 'true'
            : 'false'
        );

        return ctx.reply(
          `✅ Avaliação no fim do aluguel: ${value ? 'ATIVADA' : 'DESATIVADA'}.`
        );
      }


      if (
        sub === 'historico' ||
        sub === 'histórico' ||
        sub === 'lista'
      ) {
        const rows =
          reviews.listReviews(
            Number(
              ctx.args[1]
            ) || 10
          );

        if (!rows.length) {
          return ctx.reply(
            '📭 Nenhuma avaliação recebida ainda.'
          );
        }

        const lines = [
          '📊 *JOKER KJ • ÚLTIMAS AVALIAÇÕES*',
          '',
        ];

        for (
          const row
          of rows
        ) {
          lines.push(
            `#${row.id} ${reviews.stars(row.rating)} ${row.rating}/5`,
            `▸ ${row.display_name || row.user_jid}`,
            `▸ ${reviews.originLabel(row.origin)} • ${row.plan}`,
            `▸ ${reviews.fmtDate(row.created_at)}`,
            `▸ ${String(row.comment || '').slice(0, 180)}`,
            ''
          );
        }

        return ctx.reply(
          lines.join('\n')
        );
      }


      if (
        sub === 'verificar' ||
        sub === 'agora'
      ) {
        await ctx.reply(
          '🔎 Verificando avaliações automáticas pendentes...'
        );

        const result =
          await reviews.sweepAutomatic();

        return ctx.reply(
          [
            '✅ Verificação concluída.',
            '',
            `▸ Enviadas: ${Number(result && result.sent) || 0}`,
            result &&
            result.disabled
              ? '▸ Automático está OFF.'
              : '',
            result &&
            result.noSocket
              ? '▸ Socket ainda não disponível.'
              : '',
            result &&
            result.error
              ? `▸ Erro: ${result.error}`
              : '',
          ]
            .filter(Boolean)
            .join('\n')
        );
      }


      return ctx.reply(
        statusText(ctx)
      );
    },
};


module.exports = [
  avaliar,
  avaliacao,
];
