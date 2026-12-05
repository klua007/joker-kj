'use strict';

module.exports = [
  {
    name: 'd6',
    commands: ['d6'],
    category: 'fun',
    description: 'Sorteia um número de 1 a 6.',
    usage: '!d6',
    cooldown: 2000,
    execute: async (ctx) => {
      try {
        await ctx.reply('🎲 Rolando...');
        await new Promise(r => setTimeout(r, 1000));
        const num = Math.floor(Math.random() * 6) + 1;
        await ctx.reply(`🎲 Resultado: *${num}*`);
      } catch (e) {
        console.error(e);
        await ctx.reply('❌ Erro ao sortear o dado.');
      }
    },
  },
];
