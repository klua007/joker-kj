/**
 * database/userInterfacePrefs.js — preferência de interface POR USUÁRIO.
 *
 * Guarda, para cada pessoa, o formato de menu que ELA escolheu:
 *
 *   text      → TEXTO (imagem do menu + texto completo numa mensagem)
 *   buttons   → BOTÃO (botões/listas nativos do WhatsApp)
 *   html      → HTML (card richResponseMessage)
 *
 * INTERFACES FINAIS: exatamente TRÊS — TEXTO · BOTÃO · HTML.
 *
 * Duas escolhas antigas continuam aceitas na LEITURA, para ninguém perder a
 * preferência:
 *   - `buttons2` (o antigo "BOTÃO NOVO", removido como interface própria) cai
 *     no BOTÃO, que é o que ele sempre foi;
 *   - `lista` (LISTA NATIVA) cai no TEXTO — é o que o dono definiu: a lista
 *     nativa é a forma de texto do menu.
 * Nada é apagado do banco: a linha antiga continua lá e é reinterpretada.
 *
 * Regras de identidade (a razão deste arquivo existir):
 *   - a chave é o JID do usuário na forma canônica (PN quando conhecido);
 *   - TODAS as formas do mesmo usuário (PN, LID, com/sem `:device`) ficam na
 *     tabela de aliases — assim a preferência vale em grupo, no privado, em
 *     grupo LID e sobrevive a reinício/reconexão;
 *   - NUNCA usamos nome de exibição: nomes mudam, JID não.
 *
 * Toda leitura falha em silêncio e devolve o PADRÃO (TEXTO): um problema no
 * banco não pode transformar o menu de ninguém em outra coisa.
 */

'use strict';

const { prepare } = require('./database');

/** Modos válidos (ordem de exibição nos menus de ajuda). */
const MODES = Object.freeze(['text', 'buttons', 'html']);

const ALIASES = Object.freeze({
  /*
   * A LISTA NATIVA entra em TEXTO: sem escolha o usuário recebe TEXTO, e quem
   * tinha `lista` gravado vai para o mesmo lugar.
   */
  text: ['texto', 'text', 'txt', 'lista', 'list', 'nativo', 'menulista', 'menuinterativo'],
  /*
   * O BOTÃO absorveu o antigo "BOTÃO NOVO": os aliases antigos continuam
   * aceitos (quem tinha o costume de digitar `!botaonovo` não quebra), mas
   * todos apontam para o MESMO modo `buttons`.
   */
  buttons: [
    'botao', 'botão', 'botoes', 'botões', 'button', 'buttons',
    'botaonovo', 'botãonovo', 'botao novo', 'botão novo', 'novobotao', 'interativo',
  ],
  html: ['html', 'card', 'webview'],
});

/** Nome legível (usado nos comandos). */
const LABELS = Object.freeze({
  text: '📝 TEXTO',
  buttons: '🔘 BOTÃO',
  html: '🌐 HTML',
});

/**
 * O padrão do produto: TEXTO. Quem nunca escolheu (ou resetou com `!modo`)
 * recebe o menu completo em texto com a imagem — um formato que funciona em
 * qualquer aparelho, sem depender de botões/listas do WhatsApp.
 */
const DEFAULT_MODE = 'text';

function nowIso() {
  return new Date().toISOString();
}

/** Domínios que NUNCA são um usuário (grupo, canal, lista de transmissão). */
const NOT_A_USER = /@(g\.us|broadcast|newsletter|bot)$/;

/** Remove `:device` e espaços; devolve o JID "bare". */
function bare(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  const at = s.indexOf('@');
  if (at === -1) return s.split(':')[0];
  const local = s.slice(0, at).split(':')[0];
  const domain = s.slice(at + 1);
  if (!local || !domain) return '';
  return `${local}@${domain}`;
}

/** O JID pode ser usuário? (nunca salvar preferência para um grupo) */
function isUserJid(value) {
  const s = bare(value);
  return Boolean(s) && !NOT_A_USER.test(s) && !s.startsWith('status@');
}

/**
 * Normaliza texto de comando → modo.
 * `botao novo` chega como dois args em alguns fluxos; quem chama junta antes.
 * @returns {'text'|'buttons'|'html'|null}
 */
function normalizeMode(input) {
  const raw = String(input === undefined || input === null ? '' : input).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!raw) return null;
  /*
   * MIGRAÇÃO (dados já gravados): `buttons2` era o id do "BOTÃO NOVO".
   * A interface foi removida e o BOTÃO atual faz o mesmo — então a leitura
   * converte sem tocar no resto do banco. Vale também para valores com
   * variação de caixa (`Buttons2`).
   */
  if (raw === 'buttons2') return 'buttons';
  for (const mode of MODES) {
    if (mode === raw) return mode;
    if ((ALIASES[mode] || []).includes(raw)) return mode;
  }
  // grafia colada: botaonovo / botãonovo
  const colado = raw.replace(/[\s_-]+/g, '');
  for (const mode of MODES) {
    if ((ALIASES[mode] || []).some((a) => a.replace(/\s+/g, '') === colado)) return mode;
  }
  return null;
}

/** Label do modo (nunca inventa: modo inválido → TEXTO). */
function labelOf(mode) {
  return LABELS[mode] || LABELS[DEFAULT_MODE];
}

/**
 * Expande um JID/JID-list numa lista de aliases única, sem nomes.
 * Aceita string, array ou `ctx.identidades`.
 */
function aliasList(input) {
  const list = Array.isArray(input) ? input : [input];
  const out = [];
  const push = (v) => {
    const s = bare(v);
    if (s && !out.includes(s)) out.push(s);
  };
  for (const item of list) {
    if (!item) continue;
    if (typeof item === 'string') {
      // grupo/canal NUNCA é identidade de pessoa
      if (NOT_A_USER.test(item) || item.startsWith('status@')) continue;
      push(item);
      // números crus (sem @) são aceitos como alias canônico do PN
      const digits = item.replace(/\D/g, '');
      if (digits && !item.includes('@')) push(digits);
    }
  }
  return out;
}

/**
 * Detecta o usuário dono de um alias (todas as formas conhecidas).
 * @returns {string|null} user_id canônico ou null (sem preferência salva)
 */
function resolveOwner(aliases) {
  const list = aliasList(aliases);
  if (!list.length) return null;
  try {
    const stmt = prepare(
      'ui_pref_alias_get',
      `SELECT user_id FROM user_ui_pref_aliases WHERE alias = ?`
    );
    for (const alias of list) {
      const row = stmt.get(alias);
      if (row && row.user_id) return String(row.user_id);
    }
    // o próprio user_id pode ter sido gravado sem alias de PN
    const stmt2 = prepare(
      'ui_pref_user_get',
      `SELECT user_id FROM user_ui_prefs WHERE user_id = ?`
    );
    for (const alias of list) {
      const row = stmt2.get(alias);
      if (row && row.user_id) return String(row.user_id);
    }
  } catch (_) {
    return null;
  }
  return null;
}

/** Forma canônica: o PN quando a lista tiver um; senão o primeiro alias. */
function canonicalOf(aliases) {
  const list = aliasList(aliases);
  if (!list.length) return '';
  const pn = list.find((a) => /@s\.whatsapp\.net$/.test(a) || /^\d{8,15}$/.test(a));
  return pn || list[0];
}

/**
 * Lê o modo salvo.
 * @param {string|string[]} userId JID, lista de identidades do contexto, ou id salvo
 * @returns {{mode:string, source:'saved'|'default', userId:string|null}}
 */
function get(userId) {
  try {
    const aliases = aliasList(userId);
    const owner = resolveOwner(aliases);
    if (!owner) return { mode: DEFAULT_MODE, source: 'default', userId: canonicalOf(aliases) || null };
    const row = prepare(
      'ui_pref_mode_get',
      `SELECT mode FROM user_ui_prefs WHERE user_id = ?`
    ).get(owner);
    // Sem linha salva = nunca escolheu (ou resetou): PADRÃO, não "salvo".
    if (!row) return { mode: DEFAULT_MODE, source: 'default', userId: owner };
    // Configuração GLOBAL nunca sobrepõe o individual: a escolha de uma pessoa
    // não pode ser trocada por causa de um grupo nem por outro usuário.
    const mode = normalizeMode(row.mode) || DEFAULT_MODE;
    return { mode, source: 'saved', userId: owner };
  } catch (_) {
    return { mode: DEFAULT_MODE, source: 'default', userId: null };
  }
}

/**
 * Salva o modo do usuário e registra todas as formas conhecidas.
 * @returns {{mode:string, userId:string}}
 */
function set(userId, mode, aliases) {
  const normalized = normalizeMode(mode);
  if (!normalized) {
    const err = new Error('UI_MODE_INVALID');
    err.code = 'UI_MODE_INVALID';
    throw err;
  }
  const formas = aliasList([...(aliasList(aliases || [])), ...aliasList(userId)]);
  const owner = resolveOwner(formas) || canonicalOf(formas) || canonicalOf(userId);
  if (!owner || !isUserJid(owner)) {
    const err = new Error('UI_USER_REQUIRED');
    err.code = 'UI_USER_REQUIRED';
    throw err;
  }
  const ts = nowIso();
  prepare(
    'ui_pref_upsert',
    `INSERT INTO user_ui_prefs (user_id, mode, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET mode = excluded.mode, updated_at = excluded.updated_at`
  ).run(owner, normalized, ts);

  const insAlias = prepare(
    'ui_pref_alias_upsert',
    `INSERT INTO user_ui_pref_aliases (alias, user_id, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(alias) DO UPDATE SET user_id = excluded.user_id, updated_at = excluded.updated_at`
  );
  for (const alias of formas) insAlias.run(alias, owner, ts);
  return { mode: normalized, userId: owner };
}

/** Volta ao padrão (TEXTO) sem apagar a identidade salva. */
function reset(userId) {
  const formas = aliasList(userId);
  const owner = resolveOwner(formas) || canonicalOf(formas);
  if (!owner) return { mode: DEFAULT_MODE, userId: null, removed: false };
  try {
    prepare(
      'ui_pref_reset',
      `DELETE FROM user_ui_prefs WHERE user_id = ?`
    ).run(owner);
  } catch (_) {
    /* banco indisponível: o padrão já é TEXTO */
  }
  return { mode: DEFAULT_MODE, userId: owner, removed: true };
}

/** Quantos usuários já escolheram algo (diagnóstico; nunca expõe JID). */
function countConfigured() {
  try {
    return Number(
      (prepare('ui_pref_count', `SELECT COUNT(*) AS c FROM user_ui_prefs`).get() || {}).c || 0
    );
  } catch (_) {
    return 0;
  }
}

module.exports = {
  MODES,
  LABELS,
  DEFAULT_MODE,
  ALIASES,
  bare,
  isUserJid,
  normalizeMode,
  labelOf,
  aliasList,
  canonicalOf,
  resolveOwner,
  get,
  set,
  reset,
  countConfigured,
};
