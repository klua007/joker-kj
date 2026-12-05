'use strict';

const CONFIG =
  require('../config');

const settings =
  require('../database/settings');

const luaMenuSkin =
  require('./luaMenuSkin');

let joinLabel = null;

try {
  joinLabel =
    require('./menuJoinLabel');
} catch (_) {}

function readMoreEnabled() {
  try {
    return settings.getBool(
      'readmore',
      CONFIG.readmore?.enabled ??
      false
    );
  } catch (_) {
    return false;
  }
}

function marker() {
  if (
    !CONFIG.readmore ||
    !CONFIG.readmore.marker
  ) {
    return '';
  }

  return CONFIG.readmore.marker.repeat(
    CONFIG.readmore.repeat ||
    1
  );
}

function applyReadMore(
  text
) {
  if (
    !readMoreEnabled()
  ) {
    return text;
  }

  const hidden =
    marker();

  if (!hidden) {
    return text;
  }

  const out = [];

  for (
    const line
    of String(
      text
    ).split('\n')
  ) {
    out.push(
      line
    );

    if (
      /^╭━〔[\s\S]*〕━╮\s*$/.test(
        line
      ) ||
      /^╭・・・⪩[\s\S]*⪨・・・\s*$/.test(
        line
      )
    ) {
      out.push(
        hidden
      );
    }
  }

  return out.join('\n');
}

/**
 * Aplica skin/join-label/readmore ao texto do menu — SEM enviar.
 *
 * Existe para o caminho TEXTO com imagem (imagem + legenda numa mensagem só):
 * a legenda precisa ser exatamente o mesmo texto de antes, então a composição
 * ficou num lugar só (`send()` continua chamando `compose()` e enviando).
 */
function compose(
  ctx,
  text,
  opts = {}
) {
  let output =
    luaMenuSkin.skinText(
      text,
      ctx
    );

  if (
    joinLabel &&
    typeof joinLabel.apply ===
      'function'
  ) {
    output =
      joinLabel.apply(
        output
      );
  }

  output =
    applyReadMore(
      output
    );

  void opts;
  return output;
}

async function send(
  ctx,
  text
) {
  const output =
    compose(
      ctx,
      text
    );

  /*
   * UMA mensagem.
   */
  await ctx.reply(
    output
  );

  return true;
}

module.exports = {
  send,
  compose,
  applyReadMore,
};
