'use strict';

/**
 * Voz visual central do Joker KJ.
 * Frases originais do projeto; sem depender de citações longas de filmes.
 * Em mensagens comuns do WhatsApp não existe CSS/alinhamento real, então a
 * sensação de centralização usa molduras simétricas. HTML centraliza de verdade.
 */
const crypto = require('crypto');

const BRAND = '𝕵𝕺𝕶𝕰𝕽 𝕶𝕵';
const SUITS = '♠  ♦  ♣  ♥';
const LAUGH = '𝑯𝑨 𝑯𝑨 𝑯𝑨...';
const WHY = '𝑾𝑯𝒀 𝑺𝑶 𝑺𝑬𝑹𝑰𝑶𝑼𝑺?';

const PHRASES = Object.freeze({
  play: Object.freeze([
    '🎵 Toda boa confusão merece uma trilha sonora.',
    '🃏 A música entrou em cena. Escolha sua carta.',
    '🔥 O palco está aceso... agora escolhe o som.',
    '🩸 HA HA HA... encontrei algumas faixas para o espetáculo.',
    '🎧 Silêncio por um segundo... o caos vai ganhar ritmo.',
  ]),
  sending: Object.freeze([
    '🎧 Segura a carta... estou preparando sua mídia.',
    '🔥 O palco está pronto. A mídia vem logo atrás.',
    '🃏 Um truque de cada vez... preparando o arquivo.',
    '💸 Sem truque barato: só espera o envio terminar.',
  ]),
  success: Object.freeze([
    '🃏 Carta entregue. Próxima jogada?',
    '♠ Feito. O espetáculo continua.',
    '🔥 Pronto. HA HA HA... fácil demais.',
  ]),
  error: Object.freeze([
    '🩸 HA HA... alguma coisa saiu do roteiro.',
    '🃏 Essa carta veio marcada. Tenta outra vez.',
    '🔥 O truque falhou desta vez. Ainda não acabou.',
  ]),
  thinking: Object.freeze([
    '🃏 Organizando o caos...',
    '♠ Pensando na próxima jogada...',
    '🔥 HA HA... deixa eu montar isso direito.',
  ]),
  menu: Object.freeze([
    '🃏 Escolha sua carta.',
    '♠ O baralho está aberto. Faça sua jogada.',
    '♦ Escolhe com calma... ou não.',
  ]),
});

function pick(list) {
  if (!Array.isArray(list) || !list.length) return '';
  try { return list[crypto.randomInt(0, list.length)]; }
  catch (_) { return list[Math.floor(Math.random() * list.length)]; }
}

function phrase(kind) {
  return pick(PHRASES[kind] || PHRASES.menu);
}

function header(title = '') {
  const clean = String(title || '').trim();
  return [
    '╭━━━〔 🃏 〕━━━╮',
    `┃      ${BRAND}      ┃`,
    '╰━━━〔 🃏 〕━━━╯',
    clean ? `      ${clean}` : '',
    SUITS,
  ].filter(Boolean).join('\n');
}

function panel(title, lines = []) {
  const body = (Array.isArray(lines) ? lines : [lines]).filter(Boolean);
  const suits = ['🃏', '♠', '♦', '♣', '♥'];
  return [
    `╭━━〔 🃏 ${String(title || 'JOKER').trim()} 〕━━╮`,
    ...body.map((line, i) => `┃ ${suits[i % suits.length]} 〢 ${line}`),
    '╰━━━━━━━━━━━━━━━━━━╯',
  ].join('\n');
}

function footer(kind = 'menu') {
  return [
    LAUGH,
    phrase(kind),
    '╭── ♠ 🃏 ♥ ──╮',
    `│${WHY}│`,
    '╰── ♣ ♦ 🃏 ──╯',
  ].join('\n');
}

module.exports = {
  BRAND,
  SUITS,
  LAUGH,
  WHY,
  PHRASES,
  pick,
  phrase,
  header,
  panel,
  footer,
};
