/**
 * apps/akinator/engine.js — adapter HTTP do Akinator para o Joker KJ.
 *
 * Protocolo observado no site oficial em 2026-10-05:
 *   GET  /
 *   POST /game           -> HTML com session + step/progression/pergunta
 *   POST /answer         -> JSON
 *   POST /cancel_answer  -> JSON
 *   POST /exclude        -> JSON (pode sofrer challenge anti-bot)
 *   POST /choice         -> confirmação de acerto
 *
 * Importante: o protocolo atual NÃO fornece nem exige `signature` e a
 * primeira pergunta usa `step=1`. Internamente normalizamos step para base 0
 * para preservar a interface já esperada pelo restante do Joker.
 *
 * Transporte: got-scraping (carregado sob demanda). Não há Chromium/Puppeteer.
 */

'use strict';

const DEFAULT_TIMEOUT_MS = 20 * 1000;
const DEFAULT_RETRIES = 1;
const BASE_URL = 'https://pt.akinator.com';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/131.0.0.0 Safari/537.36';

let injectedFactory = null;
let gotPromise = null;

function envBool(name, fallback) {
  const raw = String(process.env[name] == null ? '' : process.env[name]).trim().toLowerCase();
  if (!raw) return fallback;
  if (['1', 'true', 'on', 'yes', 'sim'].includes(raw)) return true;
  if (['0', 'false', 'off', 'no', 'nao', 'não'].includes(raw)) return false;
  return fallback;
}

function envInt(name, fallback, min, max) {
  const n = Number.parseInt(String(process.env[name] || ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function timeoutMs() {
  return envInt('AKINATOR_TIMEOUT_MS', DEFAULT_TIMEOUT_MS, 5000, 60000);
}

function scraperProxyFromKey(key) {
  const clean = String(key || '').trim();
  if (!clean) return '';
  const session = envInt(
    'AKINATOR_SCRAPER_SESSION',
    Math.floor(Math.random() * 1_000_000_000),
    1,
    2_000_000_000
  );
  return `http://scraperapi.session_number=${session}:${encodeURIComponent(clean)}@proxy-server.scraperapi.com:8001`;
}

function options() {
  const explicitProxy = String(process.env.AKINATOR_PROXY || '').trim();
  const scraperApiKey = String(process.env.AKINATOR_SCRAPER_API_KEY || '').trim();
  const proxy = explicitProxy || scraperProxyFromKey(scraperApiKey) || undefined;
  return {
    language: 'pt',
    theme: 1,
    childMode: envBool('AKINATOR_CHILD_MODE', true),
    retries: envInt('AKINATOR_RETRIES', DEFAULT_RETRIES, 0, 3),
    timeoutMs: timeoutMs(),
    baseUrl: String(process.env.AKINATOR_BASE_URL || BASE_URL).trim().replace(/\/+$/, '') || BASE_URL,
    ua: String(process.env.AKINATOR_UA || DEFAULT_UA).trim() || DEFAULT_UA,
    ...(proxy ? { proxy } : {}),
  };
}

async function loadGotScraping() {
  if (!gotPromise) {
    gotPromise = import('got-scraping')
      .then((mod) => {
        if (!mod || typeof mod.gotScraping !== 'function') {
          throw new Error('got-scraping não exporta gotScraping');
        }
        return mod.gotScraping;
      })
      .catch((err) => {
        gotPromise = null;
        const e = new Error(
          'O transporte HTTP do Akinator não está instalado. Rode: npm install --save-exact got-scraping@4.2.1'
        );
        e.code = 'AKINATOR_TRANSPORT_MISSING';
        e.cause = err;
        throw e;
      });
  }
  return gotPromise;
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLocalStorage(html, key) {
  const escaped = String(key).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(
    `localStorage\\.setItem\\(\\s*['"]${escaped}['"]\\s*,\\s*['"]([\\s\\S]*?)['"]\\s*\\)`,
    'i'
  );
  const m = String(html || '').match(rx);
  return m ? m[1] : '';
}

function extractInputValue(html, nameOrId) {
  const tags = String(html || '').match(/<input\b[^>]*>/gi) || [];
  const escaped = String(nameOrId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const marker = new RegExp(`\\b(?:name|id)=["']${escaped}["']`, 'i');
  for (const tag of tags) {
    if (!marker.test(tag)) continue;
    const m = tag.match(/\bvalue=["']([^"']*)["']/i);
    if (m && m[1]) return m[1];
  }
  return '';
}

function extractQuestion(html) {
  const source = String(html || '');
  const byId = source.match(/<p\b[^>]*\bid=["']question-label["'][^>]*>([\s\S]*?)<\/p>/i);
  if (byId) return decodeHtml(byId[1]);
  const byClass = source.match(/<p\b[^>]*\bclass=["'][^"']*question-text[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
  return byClass ? decodeHtml(byClass[1]) : '';
}

function safeNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizePicture(baseUrl, value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    return new URL(raw, `${baseUrl}/`).toString();
  } catch (_) {
    return '';
  }
}

class JokerAkinatorClient {
  constructor(opts = {}, injectedTransport = null) {
    this._baseUrl = String(opts.baseUrl || BASE_URL).replace(/\/+$/, '');
    this._theme = Number(opts.theme || 1);
    this._childMode = opts.childMode !== false;
    this._retries = Math.max(0, Number(opts.retries || 0));
    this._timeoutMs = Math.max(5000, Number(opts.timeoutMs || DEFAULT_TIMEOUT_MS));
    this._ua = String(opts.ua || DEFAULT_UA);
    this._proxy = opts.proxy || undefined;
    this._injectedTransport = injectedTransport;

    this._cookies = {};
    this._session = '';
    this._identifiant = '';
    this._remoteStep = 0;
    this._progression = 0;
    this._question = '';
    this._stepLastProposition = '';
    this._trouvitudes = [];
    this._won = false;
    this._ko = false;
    this._started = false;
    this._winResult = null;
  }

  get question() { return this._question; }
  get step() { return Math.max(0, Math.floor(this._remoteStep || 0) - 1); }
  get progression() { return this._progression; }
  get won() { return this._won; }
  get ko() { return this._ko; }
  get started() { return this._started; }
  get winResult() { return this._winResult; }
  get answers() { return ['Sim', 'Não', 'Não sei', 'Provavelmente sim', 'Provavelmente não']; }

  _captureCookies(headers) {
    const raw = headers && (headers['set-cookie'] || headers['Set-Cookie']);
    if (!raw) return;
    const list = Array.isArray(raw) ? raw : [raw];
    for (const item of list) {
      const m = String(item).trim().match(/^([^=]+)=([^;]*)/);
      if (m) this._cookies[m[1].trim()] = m[2].trim();
    }
  }

  _cookieHeader() {
    return Object.entries(this._cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  _headers({ ajax = false, referer = '/' } = {}) {
    return {
      'user-agent': this._ua,
      'accept-language': 'pt-BR,pt;q=0.9,en;q=0.8',
      ...(ajax
        ? {
            accept: 'application/json, text/javascript, */*; q=0.01',
            'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'x-requested-with': 'XMLHttpRequest',
            origin: this._baseUrl,
            referer: new URL(referer, `${this._baseUrl}/`).toString(),
          }
        : {}),
      ...(this._cookieHeader() ? { cookie: this._cookieHeader() } : {}),
    };
  }

  async _rawRequest(method, url, requestOptions = {}) {
    if (this._injectedTransport) {
      return this._injectedTransport.request(method, url, requestOptions);
    }

    const gotScraping = await loadGotScraping();
    return gotScraping({
      url,
      method,
      throwHttpErrors: false,
      retry: { limit: 0 },
      timeout: { request: this._timeoutMs },
      headers: requestOptions.headers || {},
      ...(requestOptions.body != null ? { body: requestOptions.body } : {}),
      ...(requestOptions.followRedirect !== undefined
        ? { followRedirect: requestOptions.followRedirect }
        : {}),
      context: { useHeaderGenerator: false },
      ...(this._proxy ? { proxyUrl: this._proxy } : {}),
    });
  }

  async _request(method, path, { form = null, referer = '/', ajax = false, safeRetry = false, followRedirect } = {}) {
    const url = new URL(path, `${this._baseUrl}/`).toString();
    const body = form == null ? undefined : new URLSearchParams(
      Object.entries(form).reduce((acc, [k, v]) => {
        if (v !== undefined && v !== null) acc[k] = String(v);
        return acc;
      }, {})
    ).toString();

    let lastError;
    const attempts = safeRetry ? this._retries + 1 : 1;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const response = await this._rawRequest(method, url, {
          headers: this._headers({ ajax, referer }),
          body,
          followRedirect,
        });
        this._captureCookies(response && response.headers);
        return response;
      } catch (err) {
        lastError = err;
        if (attempt + 1 >= attempts) break;
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 400 * (attempt + 1));
          if (timer.unref) timer.unref();
        });
      }
    }
    throw lastError;
  }

  _parseJson(body, endpoint) {
    const raw = String(body || '');
    const trimmed = raw.trimStart();
    if (trimmed.startsWith('<')) {
      const challenge = /vital api blocked|challenge-platform|cf-chl|cloudflare/i.test(raw);
      const e = new Error(
        challenge
          ? `O Akinator retornou uma proteção anti-bot em ${endpoint}. Configure AKINATOR_SCRAPER_API_KEY ou AKINATOR_PROXY para essa etapa.`
          : `O Akinator retornou HTML inesperado em ${endpoint}; a sessão pode ter expirado.`
      );
      e.code = challenge ? 'AKINATOR_CHALLENGE' : 'AKINATOR_HTML_RESPONSE';
      throw e;
    }
    try {
      return JSON.parse(trimmed);
    } catch (err) {
      const e = new Error(`Resposta JSON inválida do Akinator em ${endpoint}`);
      e.code = 'AKINATOR_BAD_JSON';
      e.cause = err;
      throw e;
    }
  }

  _result() {
    return {
      won: this._won,
      ko: this._ko,
      step: this.step,
      progression: this._progression,
      question: this._question,
      answers: this.answers,
    };
  }

  _applyJson(data, endpoint) {
    if (!data || typeof data !== 'object') {
      const e = new Error(`Payload inválido do Akinator em ${endpoint}`);
      e.code = 'AKINATOR_BAD_PAYLOAD';
      throw e;
    }

    if (data.session) this._session = String(data.session);
    if (data.step !== undefined) this._remoteStep = safeNumber(data.step, this._remoteStep);
    if (data.progression !== undefined) this._progression = safeNumber(data.progression, this._progression);
    if (Array.isArray(data.trouvitudesReponses)) this._trouvitudes = data.trouvitudesReponses.slice(0, 5);

    const completion = String(data.completion || '').toUpperCase();
    if (completion === 'KO') {
      this._ko = true;
      this._won = false;
      return this._result();
    }
    if (completion === 'SOUNDLIKE') {
      const e = new Error('O Akinator pediu o fluxo SOUNDLIKE, ainda não suportado pelo adapter do Joker.');
      e.code = 'AKINATOR_SOUNDLIKE_UNSUPPORTED';
      throw e;
    }

    if (data.id_proposition) {
      this._won = true;
      this._ko = false;
      this._stepLastProposition = String(this._remoteStep || '');
      this._winResult = {
        propositionId: safeNumber(data.id_proposition, 0),
        basePropositionId: safeNumber(data.id_base_proposition, 0),
        submittedBy: String(data.pseudo || ''),
        name: decodeHtml(data.name_proposition || ''),
        description: decodeHtml(data.description_proposition || ''),
        pictureUrl: normalizePicture(this._baseUrl, data.photo || data.picture || ''),
        flagPhoto: safeNumber(data.flag_photo, 0),
      };
      return this._result();
    }

    this._won = false;
    this._ko = false;
    this._winResult = null;
    if (data.question !== undefined) this._question = decodeHtml(data.question);
    return this._result();
  }

  async start() {
    await this._request('GET', '/', { safeRetry: true });

    const res = await this._request('POST', '/game', {
      ajax: true,
      referer: '/',
      form: {
        sid: this._theme,
        cm: this._childMode,
      },
      // Criar outra sessão remota em retry é seguro: nenhuma resposta do usuário
      // foi consumida ainda.
      safeRetry: true,
    });

    if (!res || Number(res.statusCode) !== 200) {
      const e = new Error(`HTTP error starting game: ${res && res.statusCode}`);
      e.code = 'AKINATOR_START_HTTP';
      throw e;
    }

    const html = String(res.body || '');
    this._session = extractLocalStorage(html, 'session') || extractInputValue(html, 'session');
    this._identifiant = extractLocalStorage(html, 'identifiant') || extractInputValue(html, 'identifiant');
    this._question = extractQuestion(html);
    this._remoteStep = safeNumber(extractLocalStorage(html, 'step'), 1);
    this._progression = safeNumber(extractLocalStorage(html, 'progression'), 0);
    this._stepLastProposition = extractLocalStorage(html, 'step_last_proposition') || '';

    const rawTrouvitudes = extractLocalStorage(html, 'trouvitudesReponses');
    if (rawTrouvitudes) {
      try {
        const parsed = JSON.parse(rawTrouvitudes);
        if (Array.isArray(parsed)) this._trouvitudes = parsed.slice(0, 5);
      } catch (_) {}
    }

    if (!this._session) {
      const e = new Error('Akinator /game não forneceu session.');
      e.code = 'AKINATOR_SESSION_MISSING';
      throw e;
    }
    if (!this._question) {
      const e = new Error('Akinator /game não forneceu a pergunta inicial.');
      e.code = 'AKINATOR_QUESTION_MISSING';
      throw e;
    }

    this._won = false;
    this._ko = false;
    this._winResult = null;
    this._started = true;
    return this._result();
  }

  async answer(answer) {
    if (!this._started) throw new Error('Game not started. Call start() first.');
    if (this._won) throw new Error('A guess was already made. Call continue() or submitWin().');
    if (this._ko) throw new Error('Akinator already ended this round.');

    const res = await this._request('POST', '/answer', {
      ajax: true,
      referer: '/game',
      form: {
        step: this._remoteStep,
        progression: this._progression,
        sid: this._theme,
        cm: this._childMode,
        answer,
        step_last_proposition: this._stepLastProposition,
        session: this._session,
      },
      // NÃO retry: repetir uma resposta pode avançar a sessão duas vezes.
      safeRetry: false,
    });

    if (!res || Number(res.statusCode) !== 200) {
      const e = new Error(`HTTP error answering: ${res && res.statusCode}`);
      e.code = 'AKINATOR_ANSWER_HTTP';
      throw e;
    }
    return this._applyJson(this._parseJson(res.body, '/answer'), '/answer');
  }

  async back() {
    if (!this._started) throw new Error('Game not started.');
    if (this.step <= 0) throw new Error('Cannot go back further. Already on the first question.');

    const res = await this._request('POST', '/cancel_answer', {
      ajax: true,
      referer: '/game',
      form: {
        step: this._remoteStep,
        progression: this._progression,
        sid: this._theme,
        cm: this._childMode,
        session: this._session,
      },
      safeRetry: false,
    });

    if (!res || Number(res.statusCode) !== 200) {
      const e = new Error(`HTTP error going back: ${res && res.statusCode}`);
      e.code = 'AKINATOR_BACK_HTTP';
      throw e;
    }
    return this._applyJson(this._parseJson(res.body, '/cancel_answer'), '/cancel_answer');
  }

  async continue() {
    if (!this._started) throw new Error('Game not started.');
    if (!this._won) throw new Error('No guess to continue from.');

    const res = await this._request('POST', '/exclude', {
      ajax: true,
      referer: '/game',
      form: {
        step: this._remoteStep,
        sid: this._theme,
        cm: this._childMode,
        progression: this._progression,
        session: this._session,
        forward_answer: 1,
      },
      safeRetry: false,
    });

    if (!res || Number(res.statusCode) !== 200) {
      const e = new Error(`HTTP error continuing: ${res && res.statusCode}`);
      e.code = 'AKINATOR_CONTINUE_HTTP';
      throw e;
    }

    this._won = false;
    return this._applyJson(this._parseJson(res.body, '/exclude'), '/exclude');
  }

  async submitWin() {
    if (!this._started) throw new Error('Game not started.');
    if (!this._won || !this._winResult) throw new Error('No guess to confirm.');

    const res = await this._request('POST', '/choice', {
      ajax: false,
      referer: '/game',
      form: {
        sid: this._theme,
        pid: this._winResult.propositionId,
        identifiant: this._identifiant,
        charac_name: this._winResult.name,
        charac_desc: this._winResult.description,
        session: this._session,
        step: this._remoteStep,
      },
      followRedirect: false,
      safeRetry: false,
    });

    if (!res || ![200, 302, 303].includes(Number(res.statusCode))) {
      const e = new Error(`HTTP error confirming win: ${res && res.statusCode}`);
      e.code = 'AKINATOR_CHOICE_HTTP';
      throw e;
    }
    return true;
  }
}

function createClient() {
  if (injectedFactory) return injectedFactory(options());
  return new JokerAkinatorClient(options());
}

function withTimeout(promise, label, ms = timeoutMs()) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error(`Tempo esgotado ao ${label || 'consultar o Akinator'}`);
      e.code = 'AKINATOR_TIMEOUT';
      reject(e);
    }, ms);
    if (timer.unref) timer.unref();
  });

  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

function answerValue(name) {
  const key = String(name || '').toLowerCase();
  const map = {
    yes: 0,
    no: 1,
    idk: 2,
    probably: 3,
    probably_not: 4,
  };
  if (!Object.prototype.hasOwnProperty.call(map, key)) {
    const e = new Error(`Resposta Akinator inválida: ${key}`);
    e.code = 'AKINATOR_INVALID_ANSWER';
    throw e;
  }
  return map[key];
}

function snapshot(client, result) {
  const r = result || {};
  const won = r.won !== undefined ? !!r.won : !!client.won;
  const ko = r.ko !== undefined ? !!r.ko : !!client.ko;
  const win = won && client.winResult ? client.winResult : null;
  return {
    won,
    ko,
    question: String(r.question !== undefined ? r.question : client.question || ''),
    step: Number(r.step !== undefined ? r.step : client.step || 0),
    progression: Number(r.progression !== undefined ? r.progression : client.progression || 0),
    answers: Array.isArray(r.answers) ? r.answers.slice() : [],
    result: win
      ? {
          name: String(win.name || ''),
          description: String(win.description || ''),
          pictureUrl: String(win.pictureUrl || ''),
          propositionId: Number(win.propositionId || 0),
        }
      : null,
  };
}

async function start(client) {
  return snapshot(client, await withTimeout(client.start(), 'iniciar a partida'));
}

async function answer(client, answerName) {
  return snapshot(
    client,
    await withTimeout(client.answer(answerValue(answerName)), 'enviar a resposta')
  );
}

async function back(client) {
  return snapshot(client, await withTimeout(client.back(), 'voltar uma pergunta'));
}

async function submitWin(client) {
  await withTimeout(client.submitWin(), 'confirmar o resultado');
  return true;
}

function isContinueChallenge(err) {
  const msg = String((err && err.message) || '').toLowerCase();
  return (
    (err && err.code === 'AKINATOR_CHALLENGE') ||
    msg.includes('/exclude') ||
    msg.includes('anti-bot') ||
    msg.includes('vital api blocked') ||
    msg.includes('cloudflare') ||
    msg.includes('scraperapi')
  );
}

async function continueAfterWrong(client) {
  try {
    return snapshot(client, await withTimeout(client.continue(), 'continuar após o palpite'));
  } catch (err) {
    if (isContinueChallenge(err)) {
      const e = new Error(
        'O Akinator bloqueou a continuação após um palpite errado. Reinicie a partida ou configure AKINATOR_SCRAPER_API_KEY/AKINATOR_PROXY.'
      );
      e.code = 'AKINATOR_CONTINUE_UNAVAILABLE';
      e.cause = err;
      throw e;
    }
    throw err;
  }
}

function diagnostics() {
  const opts = options();
  return {
    timeoutMs: timeoutMs(),
    retries: opts.retries,
    childMode: opts.childMode,
    proxy: !!String(process.env.AKINATOR_PROXY || '').trim(),
    scraperApi: !!String(process.env.AKINATOR_SCRAPER_API_KEY || '').trim(),
    transport: 'got-scraping-direct',
    protocol: '2026-no-signature',
    remoteStepBase: 1,
  };
}

function _setFactoryForTest(factory) {
  injectedFactory = typeof factory === 'function' ? factory : null;
}

function _createProtocolClientForTest(opts = {}, transport) {
  return new JokerAkinatorClient({ ...options(), ...opts }, transport);
}

module.exports = {
  createClient,
  start,
  answer,
  back,
  submitWin,
  continueAfterWrong,
  snapshot,
  diagnostics,
  timeoutMs,
  _setFactoryForTest,
  _createProtocolClientForTest,
  _internals: {
    decodeHtml,
    extractLocalStorage,
    extractInputValue,
    extractQuestion,
    answerValue,
  },
};
