'use strict';

const { categoryMenu } = require('../utils/menu');

module.exports = (ctx) =>
  categoryMenu(ctx, {
    category: 'stickers',
    title: '🃏 Stickers • Joker KJ',
    description: 'Figurinhas Joker KJ com RG pessoal, solicitante, horário, grupo, bot e dono/dev. Use !setrg <nome> para criar seu RG. !take e !rg continuam roubando/reassinando stickers.',
  });
