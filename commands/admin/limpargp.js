'use strict';

const commandHandler = require('../../handlers/commandHandler');

module.exports = [
  {
    name: 'limpargp',
    commands: ['limpargp'],
    category: 'admin',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    description: 'Fecha o grupo, envia 5 mensagens de “𝐾𝐴𝑅𝑀𝐴 نيكس.”, reabre e marca todos invisivelmente.',
    usage: '!limpargp',
    cooldown: 5000,
    execute: async (ctx) => {
      try {
        // Fechar grupo
        await ctx.socket.groupSettingUpdate(ctx.remoteJid, 'announcement');

        // Enviar 5 mensagens de “𝐾𝐴𝑅𝑀𝐴 نيكس.”
        for (let i = 0; i < 5; i++) {
          await ctx.reply('𝐾𝐴𝑅𝑀𝐴 نيكس.');
        }

        // Reabrir grupo
        await ctx.socket.groupSettingUpdate(ctx.remoteJid, 'not_announcement');

        // Obter participantes (atualizados)
        const meta = await commandHandler.getGroupMetadata(ctx.socket, ctx.remoteJid);
        const participants = (meta.participants || []).map((p) => p.id);

        // Marcar todos invisivelmente (zero‑width space)
        if (participants.length) {
          await ctx.replyWithMentions('\u200b', participants);
        }

        // Mensagem de conclusão
        await ctx.reply('Chat Limpo, voltemos a conversar');
      } catch (err) {
        console.error('[limpargp] Erro:', err);
        await ctx.reply('⚠️ Não consegui limpar o grupo. Tente novamente mais tarde.');
      }
    },
  },
];
