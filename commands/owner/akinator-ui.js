'use strict';

const RichUI = require('../../apps/core/richUI');
const uiSettings = require('../../apps/core/uiSettings');

const APP = 'akinator';

function normalize(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function parseToggle(value) {
  const v = normalize(value);
  if (['on', '1', 'true', 'sim', 'ligar', 'liga', 'ativar', 'ativa'].includes(v)) return true;
  if (['off', '0', 'false', 'nao', 'desligar', 'desliga', 'desativar', 'desativa'].includes(v)) return false;
  return null;
}

function label(value) {
  return value ? '✅ ON' : '❌ OFF';
}

function statusText(ctx) {
  const configured = uiSettings.policy(APP);
  const effective = RichUI.compatibility(APP);
  const prefix = ctx.prefix || ',';

  return [
    '╭━━━〔 🃏 AKINATOR UI 〕━━━╮',
    `┃ HTML:    ${label(configured.html)}`,
    `┃ BOTÕES:  ${label(configured.buttons)}`,
    '┃ TEXTO:   ✅ ON (fallback fixo)',
    '╰━━━━━━━━━━━━━━━━━━━━━━━━╯',
    '',
    '♠ *Estado efetivo agora*',
    `• Rich HTML: ${label(effective.rich)}`,
    `• Native Flow: ${label(effective.interactive)}`,
    '• Texto: ✅ ON',
    '',
    (!effective.global.rich && configured.html)
      ? '⚠️ HTML está configurado ON, mas a proteção global/Safe Mode está bloqueando Rich Response.'
      : null,
    (!effective.global.interactive && configured.buttons)
      ? '⚠️ Botões estão configurados ON, mas a proteção global/Safe Mode está bloqueando Native Flow.'
      : null,
    '',
    '♦ *Comandos*',
    `${prefix}akinatorui html on|off`,
    `${prefix}akinatorui botoes on|off`,
    `${prefix}akinatorui tudo on|off`,
    `${prefix}akinatorui status`,
    `${prefix}akinatorui reset`,
  ].filter(Boolean).join('\n');
}

async function execute(ctx) {
  const target = normalize(ctx.args && ctx.args[0] || 'status');
  const rawValue = ctx.args && ctx.args[1];

  if (['status', 'estado', 'ver'].includes(target)) {
    return ctx.reply(statusText(ctx), { promo: false });
  }

  if (['reset', 'padrao', 'default'].includes(target)) {
    uiSettings.reset(APP);
    await ctx.reply('🃏 *Akinator UI resetado.*\nHTML: ✅ ON\nBotões: ✅ ON\nTexto: ✅ ON', { promo: false });
    return true;
  }

  const value = parseToggle(rawValue);
  if (value === null) {
    return ctx.reply(
      `Uso: *${ctx.prefix || ','}akinatorui html on|off* ou *${ctx.prefix || ','}akinatorui botoes on|off*.`,
      { promo: false }
    );
  }

  if (['html', 'rich', 'richhtml'].includes(target)) {
    uiSettings.setEnabled(APP, 'html', value);
  } else if (['botao', 'botoes', 'button', 'buttons', 'native', 'nativeflow'].includes(target)) {
    uiSettings.setEnabled(APP, 'buttons', value);
  } else if (['tudo', 'all', 'ambos'].includes(target)) {
    uiSettings.setPolicy(APP, { html: value, buttons: value });
  } else {
    return ctx.reply(
      `Opção inválida. Use *html*, *botoes*, *tudo*, *status* ou *reset*.`,
      { promo: false }
    );
  }

  return ctx.reply(statusText(ctx), { promo: false });
}

module.exports = [
  {
    name: 'akinatorui',
    commands: ['akinatorui', 'akiui', 'akinatorconfig'],
    category: 'owner',
    ownerOnly: true,
    description: 'Liga/desliga HTML e botões do Akinator sem desativar o fallback por texto.',
    usage: '!akinatorui html|botoes|tudo on|off | !akinatorui status | !akinatorui reset',
    cooldown: 800,
    execute,
  },
];
