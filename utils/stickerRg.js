'use strict';

const settings = require('../database/settings');

const PREFIX = 'sticker_rg:';
const MAX_LENGTH = 32;

function clean(value) {
  return String(value || '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LENGTH);
}

function identities(ctx) {
  const list = [];

  const candidates = [
    ctx && ctx.sender,
    ...(
      Array.isArray(ctx && ctx.identidades)
        ? ctx.identidades
        : []
    ),
  ];

  for (const value of candidates) {
    const id = String(value || '').trim();

    if (
      id &&
      !list.includes(id)
    ) {
      list.push(id);
    }
  }

  return list;
}

function key(id) {
  const value = String(id || '').trim();

  return value
    ? PREFIX + value
    : null;
}

function get(id) {
  const k = key(id);

  if (!k) return '';

  return clean(
    settings.get(k, '')
  );
}

function getForContext(ctx) {
  for (const id of identities(ctx)) {
    const value = get(id);

    if (value) {
      return value;
    }
  }

  return '';
}

function setForContext(ctx, value) {
  const rg = clean(value);

  if (rg.length < 2) {
    throw new Error('RG_INVALIDO');
  }

  const ids = identities(ctx);

  if (!ids.length) {
    throw new Error('RG_SEM_IDENTIDADE');
  }

  for (const id of ids) {
    settings.set(
      key(id),
      rg
    );
  }

  return rg;
}

function removeForContext(ctx) {
  let removed = false;

  for (const id of identities(ctx)) {
    const k = key(id);

    if (!k) continue;

    if (settings.get(k, null) !== null) {
      removed = true;
    }

    settings.unset(k);
  }

  return removed;
}

module.exports = {
  MAX_LENGTH,
  clean,
  get,
  getForContext,
  setForContext,
  removeForContext,
};
