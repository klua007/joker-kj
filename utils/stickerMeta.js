'use strict';

/**
 * utils/stickerMeta.js — metadados ricos para stickers.
 *
 * Gera packname/author inteligentes com:
 * - nome do criador (pushName / DB)
 * - origem (PV ou nome do grupo)
 * - bot, dono, dev
 * - data opcional
 *
 * Usado por !s, !take, !pack, !stickertext, etc.
 */

const CONFIG = require('../config');
const stickerRg = require('./stickerRg');

function safeTrim(s, max = 100) {
  let t = String(s || '').trim().replace(/\s+/g, ' ');
  if (!t) return '';
  if (t.length > max) t = t.slice(0, max - 1).trim() + '…';
  return t;
}


function safeMultiline(value, max = 320) {
  let text = String(value || '')
    .replace(/\r/g, '')
    .replace(
      /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,
      ' '
    )
    .split('\n')
    .map((line) =>
      line
        .replace(/[ \t]+/g, ' ')
        .trim()
    )
    .filter(Boolean)
    .join('\n')
    .trim();

  if (text.length > max) {
    text =
      text
        .slice(0, Math.max(1, max - 1))
        .trimEnd() +
      '…';
  }

  return text;
}

function getCreatorName(ctx) {
  try {
    // pushName da mensagem atual
    const push = ctx && ctx.message && (ctx.message.pushName || ctx.message.verifiedBizName);
    if (push && String(push).trim().length >= 2) return safeTrim(push, 30);
  } catch (_) {}
  try {
    const users = require('../database/users');
    const u = ctx && ctx.sender ? users.get(ctx.sender) : null;
    if (u && u.name && String(u.name).trim().length >= 2) return safeTrim(u.name, 30);
  } catch (_) {}
  try {
    if (ctx && ctx.sender) {
      const raw = String(ctx.sender).split('@')[0];
      // não expor número completo — mostra só final mascarado ou apelido
      if (raw) return safeTrim('User ' + raw.slice(-4), 20);
    }
  } catch (_) {}
  return 'Usuário';
}

function getGroupName(ctx) {
  try {
    const { cache } = require('./cache');
    const meta = ctx && ctx.remoteJid ? cache.get('meta:' + ctx.remoteJid) : null;
    if (meta && meta.subject) return safeTrim(meta.subject, 28);
  } catch (_) {}
  try {
    const groups = require('../database/groups');
    const g = ctx && ctx.remoteJid ? groups.get(ctx.remoteJid) : null;
    if (g && g.name) return safeTrim(g.name, 28);
  } catch (_) {}
  return '';
}

function formatDateBR(d = new Date()) {
  try {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  } catch (_) {
    return '';
  }
}


function formatTimeBR(date = new Date()) {
  try {
    return new Intl.DateTimeFormat(
      'pt-BR',
      {
        timeZone:
          CONFIG.bot.timezone ||
          'America/Sao_Paulo',

        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }
    ).format(date);
  } catch (_) {
    return (
      String(date.getHours()).padStart(2, '0') +
      ':' +
      String(date.getMinutes()).padStart(2, '0')
    );
  }
}

/**
 * Constrói metadados padrão ricos.
 * @param {object} ctx - contexto do comando (pode ser null para fallback)
 * @param {object} opts - { customPack, customAuthor, emoji, includeDate }
 */
function buildStickerMeta(ctx, opts = {}) {
  const botName = safeTrim(CONFIG.bot.name || 'Joker KJ', 25) || 'Joker KJ';
  const ownerName = safeTrim(CONFIG.owner.name || 'Dono', 25);
  const devName = safeTrim(CONFIG.bot.author || 'Joker KJ Dev', 25);

  const creatorName = ctx ? getCreatorName(ctx) : 'Usuário';
  const groupName = ctx && ctx.isGroup ? getGroupName(ctx) : '';
  const isGroup = !!(ctx && ctx.isGroup);
  const originLabel = isGroup ? (groupName ? `Grupo: ${groupName}` : 'Grupo') : 'PV';

  const rg =
    ctx
      ? safeTrim(
          stickerRg.getForContext(ctx),
          stickerRg.MAX_LENGTH
        )
      : '';

  const rgLabel = rg || creatorName;
  const time = formatTimeBR();

  const customPack = safeTrim(opts.customPack, 60);
  const customAuthor = safeMultiline(opts.customAuthor, 320);

  // packname: se custom, usa custom. Senão: "🃏 BOT • Criador" ou "🃏 BOT"
  let packname;
  if (customPack) {
    packname = customPack;
  } else if (CONFIG.sticker && CONFIG.sticker.packname) {
    // permite template no .env: ex: "{bot} • {creator}"
    packname = CONFIG.sticker.packname
      .replace('{bot}', botName)
      .replace('{creator}', creatorName)
      .replace('{rg}', rgLabel)
      .replace('{time}', time)
      .replace('{group}', groupName || 'Grupo')
      .replace('{origin}', originLabel);
    packname = safeTrim(packname, 60);
  } else {
    // padrão rico
    packname = `🃏 ${botName} • ${rgLabel}`;
    packname = safeTrim(packname, 50);
  }

  // author/publisher: se custom, usa custom. Senão monta bio rica.
  let author;
  if (customAuthor) {
    author = customAuthor;
  } else if (CONFIG.sticker && CONFIG.sticker.author) {
    author = CONFIG.sticker.author
      .replace('{bot}', botName)
      .replace('{creator}', creatorName)
      .replace('{rg}', rgLabel)
      .replace('{time}', time)
      .replace('{owner}', ownerName)
      .replace('{dev}', devName)
      .replace('{group}', groupName || '')
      .replace('{origin}', originLabel)
      .replace('{date}', formatDateBR());
    author = safeMultiline(author, 320);
  } else {
    const ownerDev = [];

    if (
      ownerName &&
      ownerName.toLowerCase() !== botName.toLowerCase()
    ) {
      ownerDev.push(ownerName);
    }

    if (
      devName &&
      devName.toLowerCase() !== botName.toLowerCase() &&
      !ownerDev.some(
        (value) =>
          value.toLowerCase() ===
          devName.toLowerCase()
      )
    ) {
      ownerDev.push(devName);
    }

    const place =
      isGroup
        ? (groupName || 'Grupo')
        : 'Privado';

    const parts = [
      `🃏 Solicitado por: ${creatorName}`,
      `♠ RG: ${rg || 'não definido'}`,
      `♦ Grupo: ${place}`,
      `♣ Horário: ${time}`,
      `♥ Bot: ${botName}`,
      `🃏 Dono/Dev: ${ownerDev.join(' / ') || 'Equipe Joker KJ'}`,
    ];

    const includeDate =
      opts.includeDate ??
      (
        CONFIG.sticker
          ? CONFIG.sticker.includeDate
          : false
      );

    if (includeDate) {
      parts.push(
        `♠ Data: ${formatDateBR()}`
      );
    }

    author =
      safeMultiline(
        parts.join('\n'),
        320
      );
  }

  // emoji opcional
  const emoji = opts.emoji ? String(opts.emoji).slice(0, 8) : undefined;

  return { packname, author, emoji };
}

/**
 * Para o comando !take / !roubar — se usuário passar pack|author custom,
 * respeita, mas se não passar, gera rico automaticamente.
 */
function buildTakeMeta(ctx, packArg, authorArg) {
  return buildStickerMeta(ctx, {
    customPack: packArg,
    customAuthor: authorArg,
  });
}

module.exports = {
  buildStickerMeta,
  buildTakeMeta,
  getCreatorName,
  getGroupName,
  formatDateBR,
  formatTimeBR,
};
