/** Apresentação visual Joker KJ para o fluxo Play. */
'use strict';

const joker = require('./jokerVoice');
const DIVIDER = '━━━━━━━━━━━━━━━━━━━━';

function sanitizeTitle(str) {
  if (!str) return 'Sem título';
  return String(str)
    .replace(/@([0-9]{5,})/g, '@\u200B$1')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/([*_~`\\])/g, '\\$1')
    .trim();
}

function formatPlayDuration(dur) {
  if (!dur) return 'Não informada';
  if (typeof dur === 'string') {
    const trimmed = dur.trim();
    if (!trimmed || trimmed === '0' || trimmed === '00:00' || trimmed === '0:00') return 'Não informada';
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(trimmed)) {
      return trimmed.split(':').map((p) => p.padStart(2, '0')).join(':');
    }
    const n = Number(trimmed);
    if (!Number.isNaN(n) && n > 0) return formatPlayDuration(n);
    return trimmed;
  }

  if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
    const totalSec = Math.floor(dur);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  return 'Não informada';
}

function formatInitialPlayMessage(results = []) {
  const blocks = [
    joker.header('🎵  𝙋𝙇𝘼𝙔  🔥'),
    '',
    joker.phrase('play'),
    '',
  ];

  results.forEach((item, idx) => {
    const num = String(idx + 1).padStart(2, '0');
    const title = sanitizeTitle(item.title);
    const duration = formatPlayDuration(item.duration);

    blocks.push([
      `╭─〔 🃏 ${num} 〕─╮`,
      `│ 🎵 ${title}`,
      `│ ⏱️ ${duration}`,
      '╰──────────────╯',
    ].join('\n'));
    blocks.push('');
  });

  blocks.push('♠ Escolha uma opção abaixo.');
  blocks.push('');
  blocks.push('𝑯𝑨 𝑯𝑨 𝑯𝑨...');

  return blocks.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function formatComplementaryMessage(title, url, prefix = '!') {
  const cleanTitle = sanitizeTitle(title);
  const safeUrl = String(url || '').trim();
  const safePrefix = String(prefix || '!').trim();

  return [
    joker.header('🎧  𝙈Í𝘿𝙄𝘼  𝙋𝙍𝙊𝙉𝙏𝘼'),
    '',
    `🎵 *${cleanTitle}*`,
    '',
    `🔗 Link: ${safeUrl}`,
    '',
    `📝 Letra: ${safePrefix}letra ${safeUrl}`,
    '',
    joker.phrase('success'),
  ].join('\n');
}

module.exports = {
  DIVIDER,
  sanitizeTitle,
  formatPlayDuration,
  formatInitialPlayMessage,
  formatComplementaryMessage,
};
