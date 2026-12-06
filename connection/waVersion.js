/**
 * connection/waVersion.js — estratégia de versão do protocolo WhatsApp Web.
 *
 * O erro 405 ("Connection Failure") acontece quando o cliente anuncia uma
 * revisão que o servidor não aceita mais. A defesa é usar a revisão REAL do
 * WhatsApp Web, nesta ordem de prioridade:
 *
 *   1. WA_VERSION do .env (válida)            → fonte 'env'
 *   2. client_revision do sw.js do WhatsApp Web → fonte 'whatsapp-web'
 *   3. baileys-version.json do GitHub oficial   → fonte 'baileys-github'
 *   4. versão embutida no fork                  → fonte 'embedded'
 *
 * Regras que este módulo garante:
 *   - `isLatest: true` SOMENTE para a revisão efetivamente obtida do WhatsApp
 *     Web nesta execução. Fallback nunca é anunciado como atual.
 *   - WA_VERSION válida é soberana: nunca é sobrescrita por detecção.
 *   - WA_VERSION vazia/inválida = detecção automática (sem travar o boot).
 *   - Nada lança: qualquer falha vira aviso + próximo fallback.
 *
 * Todo o acesso externo é injetável (`fetchImpl`, `baileysFetch`) para os
 * testes rodarem sem rede. Nenhuma credencial é lida ou registrada.
 */

'use strict';

const logger = require('../utils/logger').child('version');

/** Fonte legível (vai para os logs). */
const SOURCE_LABEL = {
  env: 'WA_VERSION (.env)',
  'whatsapp-web': 'WhatsApp Web Service Worker',
  'baileys-github': 'Baileys (GitHub oficial)',
  embedded: 'Baileys embutido',
};

/** Tempo máximo da consulta ao WhatsApp Web (não trava o boot). */
const DEFAULT_WEB_TIMEOUT_MS = 10000;

/** @returns {string} rótulo humano da fonte */
function sourceLabel(source) {
  return SOURCE_LABEL[source] || String(source || 'desconhecida');
}

/**
 * Valida uma versão `[major, minor, revision]`.
 *
 * Aceita array ou "2,3000,1043857760" (o .env usa vírgulas). Exige três
 * inteiros finitos e positivos — revisões reais têm 9-10 dígitos, mas não
 * impomos faixa aqui para não invalidar um WA_VERSION legítimo antigo.
 *
 * @param {unknown} value
 * @returns {number[]|null}
 */
function parseVersion(value) {
  let parts;
  if (Array.isArray(value)) parts = value.map((n) => Number(n));
  else if (typeof value === 'string') parts = value.split(',').map((s) => Number(String(s).trim()));
  else return null;

  if (parts.length !== 3) return null;
  if (!parts.every((n) => Number.isFinite(n) && Number.isInteger(n) && n > 0)) return null;
  return parts;
}

/**
 * Versão do fork embutida (último recurso) — lida do próprio pacote.
 * @returns {number[]}
 */
function embeddedVersion() {
  try {
    const v = require('@lucasmod/boruto-vk7-baileys/lib/Defaults/baileys-version.json');
    const parsed = parseVersion(v && v.version);
    if (parsed) return parsed;
  } catch (_) {
    /* pacote sem o JSON → usa a constante histórica abaixo */
  }
  return [2, 3000, 1043857760];
}

/**
 * Consulta a revisão atual no Service Worker do WhatsApp Web.
 * Delega ao fork (`fetchLatestWaWebVersion`) — que já tem timeout, corrida
 * com abort e validação rigorosa — e normaliza o resultado.
 *
 * @param {{ fetchImpl?: Function, timeout?: number, signal?: AbortSignal }} opts
 * @returns {Promise<{version:number[]|null, revision?:number, source:string,
 *                    error?:{reason:string,message:string,status?:number}}>}
 */
async function fetchWebVersion(opts = {}) {
  let fn;
  try {
    fn = require('@lucasmod/boruto-vk7-baileys').fetchLatestWaWebVersion;
  } catch (_) {
    fn = null;
  }
  // Fork sem a função (vendor antigo): não inventamos mecanismo aqui — o
  // resolvedor segue para os fallbacks e avisa no log.
  if (typeof fn !== 'function') {
    return {
      version: null,
      source: 'whatsapp-web',
      error: { reason: 'unsupported', message: 'fork sem fetchLatestWaWebVersion' },
    };
  }

  const result = await fn({
    timeout: opts.timeout || DEFAULT_WEB_TIMEOUT_MS,
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });

  const version = parseVersion(result && result.version);
  if (result && result.isLatest === true && result.source === 'whatsapp-web' && version) {
    return { version, revision: result.revision, source: 'whatsapp-web' };
  }
  return {
    version: null,
    source: 'whatsapp-web',
    error: (result && result.error) || { reason: 'revision', message: 'revisão não obtida' },
  };
}

/**
 * Consulta o `baileys-version.json` oficial (fallback secundário).
 * @param {{ timeout?: number }} opts
 * @returns {Promise<{version:number[]|null, source:string, error?:{message:string}}>}
 */
async function fetchBaileysVersion(opts = {}) {
  let fn;
  try {
    fn = require('@lucasmod/boruto-vk7-baileys').fetchLatestBaileysVersion;
  } catch (_) {
    fn = null;
  }
  if (typeof fn !== 'function') {
    return { version: null, source: 'baileys-github', error: { message: 'função indisponível no fork' } };
  }
  const result = await fn({ timeout: opts.timeout || 15000 });
  const version = parseVersion(result && result.version);
  // O fork só devolve isLatest:true quando leu o JSON do GitHub.
  if (version && result.isLatest === true) return { version, source: 'baileys-github' };
  return {
    version: null,
    source: 'baileys-github',
    error: { message: (result && result.error && result.error.message) || 'versão oficial não obtida' },
  };
}

/**
 * Escolhe a versão do protocolo segundo a prioridade do projeto.
 *
 * @param {object} [options]
 * @param {number[]|string|null} [options.envVersion] WA_VERSION já parseada (config.waVersion)
 * @param {Function} [options.fetchImpl] fetch usado na consulta ao WhatsApp Web
 * @param {Function} [options.baileysFetch] substitui fetchBaileysVersion (testes)
 * @param {Function} [options.webFetch] substitui fetchWebVersion (testes)
 * @param {number} [options.timeout] timeout da consulta web (ms)
 * @returns {Promise<{version:number[], isLatest:boolean, source:string,
 *                    label:string, revision?:number, attempts:Array}>}
 */
async function resolveVersion(options = {}) {
  const attempts = [];
  const webFetch = options.webFetch || fetchWebVersion;
  const officialFetch = options.baileysFetch || fetchBaileysVersion;

  // 1) WA_VERSION manual — soberana, nunca sobrescrita.
  const fromEnv = parseVersion(options.envVersion);
  if (fromEnv) {
    logger.info({ version: fromEnv.join('.'), source: 'env' }, '[VERSION] WA_VERSION manual válida — usando (detecção automática ignorada)');
    return {
      version: fromEnv,
      isLatest: false, // configurada à mão NÃO é "validada como atual"
      source: 'env',
      label: sourceLabel('env'),
      attempts,
    };
  }

  logger.info('[VERSION] Iniciando detecção da versão do WhatsApp Web');

  // 2) revisão real do WhatsApp Web.
  logger.info('[VERSION] Consultando revisão atual do WhatsApp Web');
  try {
    const web = await webFetch({ fetchImpl: options.fetchImpl, timeout: options.timeout });
    attempts.push({ source: 'whatsapp-web', ok: Boolean(web && web.version), error: web && web.error });
    if (web && web.version) {
      logger.info({ version: web.version.join('.'), revision: web.revision }, '[VERSION] Revisão obtida com sucesso');
      logger.info({ source: sourceLabel('whatsapp-web') }, '[VERSION] Fonte da versão');
      return {
        version: web.version,
        isLatest: true, // veio do próprio WhatsApp Web agora
        source: 'whatsapp-web',
        label: sourceLabel('whatsapp-web'),
        revision: web.revision,
        attempts,
      };
    }
    logger.warn(
      { reason: web && web.error && web.error.reason, message: web && web.error && web.error.message },
      '[VERSION] Não foi possível consultar a revisão atual do WhatsApp Web'
    );
  } catch (err) {
    attempts.push({ source: 'whatsapp-web', ok: false, error: { message: err && err.message } });
    logger.warn({ errorMessage: err && err.message }, '[VERSION] Falha inesperada ao consultar o WhatsApp Web');
  }

  // 3) versão oficial do Baileys (GitHub) — fallback secundário.
  try {
    const official = await officialFetch({ timeout: options.timeout });
    attempts.push({ source: 'baileys-github', ok: Boolean(official && official.version), error: official && official.error });
    if (official && official.version) {
      logger.warn({ version: official.version.join('.'), source: sourceLabel('baileys-github') }, '[VERSION] Utilizando versão de fallback (Baileys oficial)');
      logger.warn('[VERSION] Atenção: versão NÃO confirmada como a atual do WhatsApp Web');
      return {
        version: official.version,
        isLatest: false,
        source: 'baileys-github',
        label: sourceLabel('baileys-github'),
        attempts,
      };
    }
  } catch (err) {
    attempts.push({ source: 'baileys-github', ok: false, error: { message: err && err.message } });
    logger.warn({ errorMessage: err && err.message }, '[VERSION] Falha ao consultar a versão do Baileys');
  }

  // 4) embutida — último recurso.
  const embedded = embeddedVersion();
  logger.warn({ version: embedded.join('.'), source: sourceLabel('embedded') }, '[VERSION] Utilizando versão de fallback (Baileys embutido)');
  logger.warn('[VERSION] Atenção: versão NÃO confirmada como atual — se aparecer erro 405, defina WA_VERSION no .env');
  return {
    version: embedded,
    isLatest: false,
    source: 'embedded',
    label: sourceLabel('embedded'),
    attempts,
  };
}

module.exports = {
  resolveVersion,
  parseVersion,
  embeddedVersion,
  fetchWebVersion,
  fetchBaileysVersion,
  sourceLabel,
  SOURCE_LABEL,
  DEFAULT_WEB_TIMEOUT_MS,
};
