'use strict';

const game = require('../../apps/akinator/game');

module.exports = [
  {
    name: 'akinator',
    commands: ['akinator', 'aki'],
    category: 'games',
    description: '🃏 Akinator do Joker — pense em um personagem e deixe o Joker adivinhar.',
    usage: '!akinator [sim|nao|provavelmente|provavelmente-nao|nao-sei|voltar|sair|reiniciar]',
    cooldown: 0,
    execute: async (ctx) => game.command(ctx),
  },
];
