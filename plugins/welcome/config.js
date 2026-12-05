/**
 * plugins/welcome/config.js — identidade visual e parâmetros do Welcome/Goodbye.
 *
 * Todos os valores importantes centralizados aqui (tema, cores, fontes,
 * posições, tamanhos, lista de templates). O tema é único ("purple-moon") para
 * manter a identidade consistente entre todos os templates.
 */

'use strict';

const CONFIG = require('../../config');

const T = CONFIG.welcome || {};

module.exports = {
  size: { width: T.width || 1280, height: T.height || 720 },

  theme: {
    name: T.theme || 'joker-noir',
    botName: T.botName || 'JOKER KJ',
    colors: {
      bgTop: '#080706',
      bgBottom: '#25080f',
      bgTopDark: '#030303',   // goodbye (céu mais escuro)
      bgBottomDark: '#160408',
      neon: [182, 32, 50],   // roxo neon (borda/glow)
      neonSoft: [122, 29, 45],
      gold: [216, 201, 182],
      moon: [242, 231, 213],
      text: [255, 255, 255],
      muted: [185, 173, 160],
      bar: [16, 10, 10],        // fundo das faixas de texto
    },
  },

  photo: {
    size: 240,      // diâmetro da foto circular
    ring: 288,      // diâmetro do anel neon externo
    x: 220,         // centro X
    y: 270,         // centro Y
  },

  // fontes Jimp (bitmap, sem dependências externas)
  fonts: {
    title: 'FONT_SANS_64_WHITE',
    subtitle: 'FONT_SANS_32_WHITE',
    name: 'FONT_SANS_64_WHITE',
    value: 'FONT_SANS_32_WHITE',
    label: 'FONT_SANS_16_WHITE',
    brand: 'FONT_SANS_32_WHITE',
    small: 'FONT_SANS_16_WHITE',
  },

  // textos fixos por tipo de evento
  labels: {
    welcome: { title: 'BEM VINDO', subtitle: 'NOVO MEMBRO', action: 'Bem-vindo(a), ' },
    goodbye: { title: 'ATÉ LOGO', subtitle: 'MEMBRO REMOVIDO', action: 'Até logo, ' },
  },

  templates: {
    welcome: ['welcome-01', 'welcome-02', 'welcome-03', 'welcome-04'],
    goodbye: ['goodbye-01', 'goodbye-02', 'goodbye-03', 'goodbye-04'],
  },

  cache: {
    photoTtlMs: T.photoTtlMs || 10 * 60 * 1000,
  },

  // caminhos de assets (gerados/cacheados localmente)
  paths: {
    welcomeDir: CONFIG.paths.assetsDir + '/welcome',
    goodbyeDir: CONFIG.paths.assetsDir + '/goodbye',
    defaultsDir: CONFIG.paths.assetsDir + '/welcome/defaults',
  },
};
