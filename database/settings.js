/**
 * database/settings.js — chave/valor de configurações do bot (prefixo, plugins).
 */

'use strict';

const { prepare } = require('./database');
const CONFIG = require('../config');

function get(key, fallback) {
  const row = prepare('get_setting', `SELECT value FROM settings WHERE key = ?`).get(key);
  if (!row) return fallback === undefined ? null : fallback;
  return row.value;
}

function set(key, value) {
  return prepare(
    'set_setting',
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(key, String(value));
}

function getBool(key, fallback = false) {
  const v = get(key, null);
  if (v === null) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}

function getInt(key, fallback = 0) {
  const v = get(key, null);
  if (v === null) return fallback;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}


function unset(key) {
  return prepare(
    'delete_setting',
    `DELETE FROM settings WHERE key = ?`
  ).run(key);
}

function chatKey(chatJid, name) {
  const jid = String(chatJid || '').trim();
  if (!jid) return null;
  return `chat:${jid}:${name}`;
}

function validPrefix(value) {
  const v = String(value || '').trim();

  return !!(
    v &&
    v.length <= 3 &&
    !v.includes('/') &&
    !v.includes('\\') &&
    !/\s/.test(v)
  );
}

/**
 * Prefixo específico de um chat.
 * null = este chat herda o prefixo global.
 */
function chatPrefix(chatJid) {
  const key = chatKey(chatJid, 'prefix');
  if (!key) return null;

  const v = get(key, null);
  return validPrefix(v) ? String(v) : null;
}

function setChatPrefix(chatJid, value) {
  const key = chatKey(chatJid, 'prefix');

  if (!key) throw new Error('CHAT_JID_REQUIRED');

  const v = String(value || '').trim();

  if (!validPrefix(v)) {
    throw new Error('PREFIX_INVALID');
  }

  set(key, v);
  return v;
}

function clearChatPrefix(chatJid) {
  const key = chatKey(chatJid, 'prefix');
  if (!key) return false;

  unset(key);
  return true;
}

/**
 * Modo de navegação específico do chat:
 *   html
 *   buttons
 *   text
 *
 * null = herda configuração global/legada.
 */
function navigationMode(chatJid) {
  const key = chatKey(chatJid, 'navigation_mode');
  if (!key) return null;

  const v = String(get(key, '') || '').toLowerCase();

  return ['html', 'buttons', 'text'].includes(v)
    ? v
    : null;
}

function normalizeNavigationMode(value) {
  const v = String(value || '').trim().toLowerCase();

  if (['html', 'card'].includes(v)) return 'html';

  if (
    [
      'botao',
      'botão',
      'botoes',
      'botões',
      'button',
      'buttons',
      'lista',
    ].includes(v)
  ) {
    return 'buttons';
  }

  if (
    [
      'texto',
      'text',
      'tradicional',
      'numerado',
    ].includes(v)
  ) {
    return 'text';
  }

  return null;
}

function setNavigationMode(chatJid, mode) {
  const key = chatKey(chatJid, 'navigation_mode');

  if (!key) throw new Error('CHAT_JID_REQUIRED');

  const normalized = normalizeNavigationMode(mode);

  if (!normalized) {
    throw new Error('NAVIGATION_MODE_INVALID');
  }

  set(key, normalized);
  return normalized;
}

function clearNavigationMode(chatJid) {
  const key = chatKey(chatJid, 'navigation_mode');
  if (!key) return false;

  unset(key);
  return true;
}

/** Prefixo efetivo (pode ser alterado em runtime via !prefix). */
function effectivePrefix(chatJid) {
  // preferência específica do chat tem prioridade
  const local = chatPrefix(chatJid);
  if (local) return local;

  // sem configuração local → mantém exatamente o comportamento global antigo
  const v = get('prefix', null);

  if (
    v &&
    v.length <= 3 &&
    !v.includes('/') &&
    !v.includes('\\')
  ) {
    return v;
  }

  return CONFIG.bot.prefix;
}

/**
 * Estado efetivo dos botões interativos.
 * FONTE ÚNICA DE VERDADE: o banco (settings). Se nunca foi alterado,
 * usa o padrão do .env (BUTTONS_ENABLED). !botao on/off persiste aqui.
 */
function buttonsEnabled() {
  return getBool('buttons_enabled', CONFIG.interactive.buttonsEnabled);
}

function setButtonsEnabled(enabled) {
  set('buttons_enabled', enabled ? 'true' : 'false');
}

/** Preferência global do card HTML PLAY (persistida, padrão do .env). */
function htmlPlayEnabled() {
  return getBool('html_play_enabled', CONFIG.htmlPlay && CONFIG.htmlPlay.enabled);
}

function setHtmlPlayEnabled(enabled) {
  set('html_play_enabled', enabled ? 'true' : 'false');
}

/**
 * Menus em HTML (card richResponseMessage) — `!modohtml on/off`.
 *
 * ESCOPO GLOBAL, mesmo padrão do `!botao on/off` e do `!tema`: o formato do
 * menu é uma preferência de apresentação do bot inteiro, guardada em
 * `settings` (chave/valor). Não é por grupo: o card HTML é montado a partir do
 * prefixo/registro globais e faz sentido que a escolha valha em todo lugar.
 * O comando é restrito ao dono (como o `!botao`).
 *
 * PADRÃO: desativado quando a chave não existe (exigência do pedido) — quem
 * nunca configurou continua no menu tradicional.
 */
function menuHtmlEnabled() {
  return getBool('menu_html', false);
}

function setMenuHtmlEnabled(enabled) {
  set('menu_html', enabled ? 'true' : 'false');
}

/** Bloqueio global de mensagens privadas pelo Anti-PV. Padrão ON para preservar a proteção existente. */
function antiPvEnabled() {
  return getBool('anti_pv_enabled', true);
}

function setAntiPvEnabled(enabled) {
  set('anti_pv_enabled', enabled ? 'true' : 'false');
}

module.exports = {
  get,
  set,
  getBool,
  getInt,
  effectivePrefix,
  buttonsEnabled,
  setButtonsEnabled,
  htmlPlayEnabled,
  setHtmlPlayEnabled,
  menuHtmlEnabled,
  setMenuHtmlEnabled,
  antiPvEnabled,
  setAntiPvEnabled,
  unset,
  chatPrefix,
  setChatPrefix,
  clearChatPrefix,
  navigationMode,
  normalizeNavigationMode,
  setNavigationMode,
  clearNavigationMode,
};
