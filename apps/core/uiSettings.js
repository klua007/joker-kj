/**
 * apps/core/uiSettings.js — preferências persistentes de apresentação dos mini-apps.
 *
 * Chaves no settings:
 *   miniapp_ui:<app>:html
 *   miniapp_ui:<app>:buttons
 *
 * O texto NÃO possui toggle: é o fallback obrigatório e universal.
 */

'use strict';

const APP_RE = /^[a-z0-9_-]{1,32}$/;
const CHANNELS = new Set(['html', 'buttons']);

let storeOverride = null;

function store() {
  if (storeOverride) return storeOverride;
  // Require tardio para manter o módulo testável sem inicializar banco à toa.
  return require('../../database/settings');
}

function normalizeApp(app) {
  const name = String(app || '').trim().toLowerCase();
  if (!APP_RE.test(name)) throw new TypeError('nome de mini-app inválido');
  return name;
}

function normalizeChannel(channel) {
  const raw = String(channel || '').trim().toLowerCase();
  if (raw === 'html' || raw === 'rich' || raw === 'richhtml') return 'html';
  if (['button', 'buttons', 'botao', 'botão', 'botoes', 'botões', 'native', 'nativeflow'].includes(raw)) {
    return 'buttons';
  }
  throw new TypeError('canal de UI inválido');
}

function key(app, channel) {
  return `miniapp_ui:${normalizeApp(app)}:${normalizeChannel(channel)}`;
}

function enabled(app, channel, fallback = true) {
  const s = store();
  const k = key(app, channel);
  if (!s || typeof s.getBool !== 'function') return !!fallback;
  return s.getBool(k, !!fallback);
}

function setEnabled(app, channel, value) {
  const s = store();
  const k = key(app, channel);
  if (!s || typeof s.set !== 'function') throw new Error('settings store indisponível');
  s.set(k, value ? 'true' : 'false');
  return !!value;
}

function reset(app, channel = null) {
  const s = store();
  if (!s || typeof s.unset !== 'function') throw new Error('settings store indisponível');

  if (channel != null) {
    s.unset(key(app, channel));
    return true;
  }

  const name = normalizeApp(app);
  for (const ch of CHANNELS) s.unset(`miniapp_ui:${name}:${ch}`);
  return true;
}

function policy(app) {
  const name = normalizeApp(app);
  return {
    app: name,
    html: enabled(name, 'html', true),
    buttons: enabled(name, 'buttons', true),
    text: true,
  };
}

function setPolicy(app, values = {}) {
  const name = normalizeApp(app);
  if (Object.prototype.hasOwnProperty.call(values, 'html')) setEnabled(name, 'html', !!values.html);
  if (Object.prototype.hasOwnProperty.call(values, 'buttons')) setEnabled(name, 'buttons', !!values.buttons);
  return policy(name);
}

function _setStoreForTest(fake) {
  storeOverride = fake || null;
}

module.exports = {
  normalizeApp,
  normalizeChannel,
  key,
  enabled,
  setEnabled,
  reset,
  policy,
  setPolicy,
  _setStoreForTest,
};
