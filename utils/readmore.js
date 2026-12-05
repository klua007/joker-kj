/**
 * utils/readmore.js — sistema de "ler mais" configurável.
 *
 * Controlado por !lermais on/off (persistido em settings) com padrão do .env
 * (LUA_READMORE). Quando ativo e o texto é longo, insere o marcador Unicode
 * que faz o WhatsApp exibir "ler mais" (conteúdo recolhido).
 *
 * Aplica-se a menus, listas grandes, ajuda e comandos extensos via
 * `maybeReadMore(text)`.
 */

'use strict';

const CONFIG = require('../config');
const settings = require('../database/settings');

/** Estado efetivo (fonte única: settings; padrão do .env). */
function enabled() {
  return settings.getBool('readmore', CONFIG.readmore.enabled);
}

function setEnabled(on) {
  settings.set('readmore', on ? 'true' : 'false');
}

/**
 * Aplica o "ler mais" a um texto, se habilitado e longo o suficiente.
 * @returns {string}
 */
function maybeReadMore(text) {
  const s = String(text || '');
  if (!enabled() || s.length < CONFIG.readmore.minLength) return s;
  const marker = CONFIG.readmore.marker.repeat(CONFIG.readmore.repeat);
  // mantém o título visível e empurra o restante para "ler mais"
  const lines = s.split('\n');
  const head = lines[0] || '';
  const rest = lines.slice(1).join('\n');
  if (!rest) return s;
  return `${head}\n${marker}\n${rest}`;
}


/* LUA_SECTION_READMORE_V2 */

/**
 * Marcador bruto utilizado pelo WhatsApp
 * para recolher uma mensagem.
 */
function readMoreMarker() {
  return CONFIG.readmore.marker.repeat(
    CONFIG.readmore.repeat
  );
}

/**
 * Diferente de maybeReadMore():
 *
 * - não depende do tamanho da mensagem;
 * - coloca o marcador logo depois da PRIMEIRA linha;
 * - continua respeitando &lermais on/off.
 *
 * É usado nos blocos individuais do menu.
 */
function forceReadMore(text) {
  const s =
    String(text || '');

  if (
    !enabled() ||
    !s
  ) {
    return s;
  }

  const lines =
    s.split('\n');

  if (
    lines.length < 2
  ) {
    return s;
  }

  const first =
    lines.shift();

  return (
    first +
    '\n' +
    readMoreMarker() +
    '\n' +
    lines.join('\n')
  );
}

/**
 * Divide o menu estilizado exatamente nas
 * seções:
 *
 * ╭・・・⪩ CATEGORIA ⪨・・・
 *
 * O cabeçalho SEJA BEM-VINDO / INFO BOT
 * permanece separado em "head".
 */
function splitMenuSections(text) {
  const lines =
    String(text || '')
      .split('\n');

  const head = [];
  const sections = [];

  let current = null;

  for (
    const line
    of lines
  ) {
    const isSection =
      /^╭・・・⪩[\s\S]*⪨・・・\s*$/.test(
        line
      );

    if (isSection) {
      if (
        current &&
        current.length
      ) {
        sections.push(
          current.join('\n')
        );
      }

      current = [
        line,
      ];

      continue;
    }

    if (current) {
      current.push(
        line
      );
    } else {
      head.push(
        line
      );
    }
  }

  if (
    current &&
    current.length
  ) {
    sections.push(
      current.join('\n')
    );
  }

  return {
    head:
      head
        .join('\n')
        .trim(),

    sections:
      sections
        .map(
          x =>
            x.trim()
        )
        .filter(Boolean),
  };
}


module.exports = {
  enabled,
  setEnabled,
  maybeReadMore,
  readMoreMarker,
  forceReadMore,
  splitMenuSections,
};
