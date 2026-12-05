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

async function send(
  ctx,
  text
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
  applyReadMore,
};
