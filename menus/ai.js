'use strict';

const { categoryMenu } = require('../utils/menu');

module.exports = (ctx) =>
  categoryMenu(ctx, {
    category: 'ai',
    title: '🃏 Mente Joker',
    description: 'Chat, código, tradução e resumo com a personalidade Joker KJ. HA HA HA...',
  });
