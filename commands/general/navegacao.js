'use strict';

const CONFIG = require('../../config');
const settings = require('../../database/settings');
const safety = require('../../utils/safety');

function nome(mode) {
  return mode === 'html'
    ? '🌐 HTML'
    : mode === 'buttons'
      ? '🔘 BOTÃO / LISTA'
      : mode === 'text'
        ? '📝 TEXTO'
        : '🌍 PADRÃO GLOBAL';
}

function fallbackGlobal() {
  try {
    if (settings.menuHtmlEnabled()) {
      return 'html';
    }

    if (settings.buttonsEnabled()) {
      return 'buttons';
    }
  } catch (_) {}

  return 'text';
}

function estado(ctx) {
  const local =
    settings.navigationMode(
      ctx.remoteJid
    );

  const escolhido =
    local || fallbackGlobal();

  const seguro =
    safety.safeMode();

  let efetivo = escolhido;
  let aviso = '';

  if (
    escolhido === 'html' &&
    safety.blocksRichCards()
  ) {
    efetivo = 'text';
    aviso =
      '\n⚠️ O modo seguro está bloqueando HTML; o fallback atual é TEXTO.';
  }

  if (
    escolhido === 'buttons' &&
    safety.blocksInteractive()
  ) {
    efetivo = 'text';
    aviso =
      '\n⚠️ O modo seguro está bloqueando botões; o fallback atual é TEXTO.';
  }

  return [
    '🧭 *JOKER KJ • NAVEGAÇÃO DESTE CHAT*',
    '',
    `Configuração: ${nome(local)}`,
    `Modo efetivo: ${nome(efetivo)}`,
    `Prefixo: ${settings.effectivePrefix(ctx.remoteJid)}`,
    aviso,
    '',
    '*Escolher:*',
    `▸ ${ctx.prefix}navegacao html`,
    `▸ ${ctx.prefix}navegacao botao`,
    `▸ ${ctx.prefix}navegacao texto`,
    `▸ ${ctx.prefix}navegacao padrao`,
  ].filter(Boolean).join('\n');
}

module.exports = [
  {
    name: 'navegacao',
    commands: [
      'navegacao',
      'navegação',
      'navmenu',
      'modomenu',
    ],
    category: 'general',
    description:
      'Escolhe HTML, botão/lista ou texto neste chat.',
    usage:
      '!navegacao [html|botao|texto|padrao]',
    cooldown: 1000,

    execute: async (ctx) => {
      const arg =
        String(ctx.args[0] || '')
          .trim()
          .toLowerCase();

      if (!arg || ['status', 'ver'].includes(arg)) {
        await ctx.reply(estado(ctx));
        return;
      }

      const podeAlterar =
        ctx.isOwner ||
        (ctx.isGroup && ctx.isAdmin);

      if (!podeAlterar) {
        await ctx.reply(
          ctx.isGroup
            ? '🛡️ Apenas administradores podem alterar a navegação deste grupo.'
            : CONFIG.messages.deniedOwner
        );
        return;
      }

      if (
        [
          'padrao',
          'padrão',
          'global',
          'reset',
          'herdar',
        ].includes(arg)
      ) {
        settings.clearNavigationMode(
          ctx.remoteJid
        );

        await ctx.reply(
          '✅ Navegação específica removida.\n' +
          '▸ Este chat voltou a herdar a configuração global.'
        );
        return;
      }

      const mode =
        settings.normalizeNavigationMode(arg);

      if (!mode) {
        await ctx.reply(
          `⚠️ Use:\n` +
          `▸ ${ctx.prefix}navegacao html\n` +
          `▸ ${ctx.prefix}navegacao botao\n` +
          `▸ ${ctx.prefix}navegacao texto\n` +
          `▸ ${ctx.prefix}navegacao padrao`
        );
        return;
      }

      settings.setNavigationMode(
        ctx.remoteJid,
        mode
      );

      const warnings = [];

      if (
        mode === 'html' &&
        safety.blocksRichCards()
      ) {
        warnings.push(
          '⚠️ O modo seguro está bloqueando HTML agora; enquanto isso o menu cairá para texto.'
        );
      }

      if (
        mode === 'buttons' &&
        safety.blocksInteractive()
      ) {
        warnings.push(
          '⚠️ O modo seguro está bloqueando botões agora; enquanto isso o menu cairá para texto.'
        );
      }

      await ctx.reply(
        [
          `✅ Navegação deste chat: ${nome(mode)}`,
          '▸ Os outros chats não foram alterados.',
          ...warnings,
          '',
          `Use ${ctx.prefix}menu para testar.`,
        ].join('\n')
      );
    },
  },
];
