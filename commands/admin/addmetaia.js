'use strict';

const {
  falhaDoResultado,
} = require('../_shared/admin');

const META_AI_JID =
  '867051314767696@bot';


function normalizeGroupJid(value) {
  const raw =
    String(value || '')
      .trim();

  if (!raw) {
    return '';
  }

  if (
    /^\d+@g\.us$/i.test(raw)
  ) {
    return raw;
  }

  return '';
}


module.exports = [
  {
    name: 'addmetaia',

    commands: [
      'addmetaia',
      'addmeta',
      'metaia',
    ],

    category: 'admin',

    /*
     * Não usamos groupOnly/adminOnly aqui,
     * porque o dono também pode executar no PV.
     * A permissão é validada dentro do comando.
     */
    description:
      'Adiciona a Meta AI a um grupo.',

    usage:
      '!addmetaia [jid-do-grupo]',

    cooldown:
      5000,

    execute: async (ctx) => {
      try {

        /*
         * ==========================================
         * DEFINIR GRUPO ALVO
         * ==========================================
         */

        let targetGroup;

        if (ctx.isGroup) {

          /*
           * No grupo:
           * somente dono ou administrador.
           */
          if (
            !ctx.isOwner &&
            !ctx.isAdmin
          ) {
            return ctx.reply(
              '❌ Apenas administradores ou o dono do Joker podem usar este comando.'
            );
          }

          targetGroup =
            ctx.remoteJid;

        } else {

          /*
           * No PV:
           * somente o dono.
           */
          if (!ctx.isOwner) {
            return ctx.reply(
              '❌ No privado, somente o dono do Joker pode usar este comando.'
            );
          }

          targetGroup =
            normalizeGroupJid(
              ctx.args?.[0]
            );

          if (!targetGroup) {
            return ctx.reply(
              [
                '🃏 *ADICIONAR META AI*',
                '',
                'No privado, informe o JID do grupo.',
                '',
                `Exemplo:`,
                `${ctx.prefix}addmetaia 120363xxxxxxxx@g.us`,
              ].join('\n')
            );
          }
        }


        /*
         * ==========================================
         * VERIFICAR SE O JOKER É ADMIN
         * ==========================================
         */

        let metadata;

        try {
          metadata =
            await ctx.socket
              .groupMetadata(
                targetGroup
              );
        } catch (err) {
          return ctx.reply(
            '❌ Não consegui acessar esse grupo. Confira o JID informado.'
          );
        }


        const botJid =
          String(
            ctx.socket?.user?.id ||
            ''
          )
            .split(':')[0]
            .split('@')[0];

        const botParticipant =
          (
            metadata.participants ||
            []
          ).find(participant => {
            const jid =
              String(
                participant.id ||
                ''
              )
                .split(':')[0]
                .split('@')[0];

            return (
              jid &&
              jid === botJid
            );
          });


        const botIsAdmin =
          Boolean(
            botParticipant?.admin
          );

        if (!botIsAdmin) {
          return ctx.reply(
            '❌ O Joker precisa ser administrador do grupo para adicionar participantes.'
          );
        }


        /*
         * ==========================================
         * ADICIONAR META AI
         * ==========================================
         */

        await ctx.react('🃏');

        const result =
          await ctx.socket
            .groupParticipantsUpdate(
              targetGroup,
              [META_AI_JID],
              'add'
            );


        const item =
          Array.isArray(result)
            ? result[0]
            : null;

        const status =
          item?.status !== undefined
            ? Number(item.status)
            : null;


        if (status === 409) {
          return ctx.reply(
            [
              '🃏 *META AI*',
              '',
              '♠ A Meta AI aparentemente já está nesse grupo.',
            ].join('\n')
          );
        }


        const falha =
          falhaDoResultado(
            result
          );

        if (falha) {
          return ctx.reply(
            [
              '❌ *Não consegui adicionar a Meta AI.*',
              '',
              `Motivo: ${falha}`,
            ].join('\n')
          );
        }


        return ctx.reply(
          [
            '╭━━━〔 🃏 〕━━━╮',
            '┃   META AI ADICIONADA',
            '╰━━━〔 🃏 〕━━━╯',
            '',
            `♠ Grupo: ${metadata.subject || targetGroup}`,
            '',
            '♦ Meta AI adicionada com sucesso.',
            '',
            '𝑯𝑨 𝑯𝑨 𝑯𝑨...',
          ].join('\n')
        );

      } catch (err) {

        console.error(
          '[ADDMETAIA]',
          err?.stack ||
          err
        );

        return ctx.reply(
          '❌ Não consegui adicionar a Meta AI ao grupo.'
        );
      }
    },
  },
];
