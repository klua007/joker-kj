'use strict';

/**
 * IA especializada do JOKER KJ Command Forge.
 *
 * Provedores:
 *   - DeepSeek
 *   - Groq
 *   - OpenAI
 *
 * Não interfere no ai/router.js normal do bot.
 */

const settings = require('../database/settings');
const groqRouter = require('./router');
const logger = require('../utils/logger').child('ai:code-router');

const VALID = new Set([
  'auto',
  'deepseek',
  'groq',
  'openai',
]);

const DEEPSEEK_ENDPOINT =
  'https://api.deepseek.com/chat/completions';

const OPENAI_ENDPOINT =
  'https://api.openai.com/v1/responses';


function deepseekKey() {
  return String(
    process.env.DEEPSEEK_API_KEY || ''
  ).trim();
}

function openaiKey() {
  return String(
    process.env.OPENAI_API_KEY || ''
  ).trim();
}

function deepseekModel() {
  return String(
    process.env.DEEPSEEK_CODE_MODEL ||
    'deepseek-flash'
  ).trim();
}

function openaiModel() {
  return String(
    process.env.OPENAI_CODE_MODEL ||
    'gpt-6-luna'
  ).trim();
}

function groqStatus() {
  try {
    return groqRouter.status();
  } catch (_) {
    return {
      groqConfigured: false,
      model: null,
    };
  }
}


function selectedProvider() {
  const saved =
    String(
      settings.get(
        'command_forge_provider',
        process.env.CMD_FORGE_PROVIDER ||
        'auto'
      ) || 'auto'
    )
      .trim()
      .toLowerCase();

  return VALID.has(saved)
    ? saved
    : 'auto';
}


function setProvider(value) {
  const provider =
    String(value || '')
      .trim()
      .toLowerCase();

  if (!VALID.has(provider)) {
    const err =
      new Error('INVALID_CODE_PROVIDER');

    err.publicMessage =
      '❌ Provedor inválido. Use auto, deepseek, groq ou openai.';

    throw err;
  }

  /*
   * Não deixa selecionar explicitamente uma IA
   * que não possui credencial.
   */
  if (
    provider === 'deepseek' &&
    !deepseekKey()
  ) {
    const err =
      new Error('DEEPSEEK_NOT_CONFIGURED');

    err.publicMessage =
      '❌ DeepSeek ainda não está configurada.\n' +
      'Adicione DEEPSEEK_API_KEY no .env e reinicie o JOKER KJ.';

    throw err;
  }

  if (
    provider === 'openai' &&
    !openaiKey()
  ) {
    const err =
      new Error('OPENAI_NOT_CONFIGURED');

    err.publicMessage =
      '❌ OpenAI API ainda não está configurada.\n' +
      'Adicione OPENAI_API_KEY no .env e reinicie o JOKER KJ.';

    throw err;
  }

  if (provider === 'groq') {
    const st = groqStatus();

    if (!st.groqConfigured) {
      const err =
        new Error('GROQ_NOT_CONFIGURED');

      err.publicMessage =
        '❌ Groq ainda não está configurada.';

      throw err;
    }
  }

  settings.set(
    'command_forge_provider',
    provider
  );

  return provider;
}


function status() {
  const gs =
    groqStatus();

  return {
    selected:
      selectedProvider(),

    deepseek: {
      configured:
        Boolean(deepseekKey()),

      model:
        deepseekModel(),
    },

    groq: {
      configured:
        Boolean(gs.groqConfigured),

      model:
        gs.model ||
        gs.groqModel ||
        '—',
    },

    openai: {
      configured:
        Boolean(openaiKey()),

      model:
        openaiModel(),
    },
  };
}


async function fetchJson(
  url,
  {
    headers,
    body,
    timeoutMs = 90000,
  }
) {
  const controller =
    new AbortController();

  const timer =
    setTimeout(
      () => controller.abort(),
      timeoutMs
    );

  const started =
    Date.now();

  try {
    const response =
      await fetch(
        url,
        {
          method: 'POST',

          signal:
            controller.signal,

          headers: {
            'Content-Type':
              'application/json',

            ...headers,
          },

          body:
            JSON.stringify(body),
        }
      );

    let json = null;

    try {
      json =
        await response.json();
    } catch (_) {}

    return {
      ok:
        response.ok,

      status:
        response.status,

      json,

      latencyMs:
        Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}


/* ============================================================
 * DEEPSEEK
 * ============================================================ */

async function askDeepSeek(messages) {
  const key =
    deepseekKey();

  const model =
    deepseekModel();

  if (!key) {
    return {
      ok: false,
      provider: 'deepseek',
      model,
      code:
        'DEEPSEEK_NOT_CONFIGURED',
      message:
        '❌ DeepSeek API não configurada.',
    };
  }

  const started =
    Date.now();

  try {
    const response =
      await fetchJson(
        DEEPSEEK_ENDPOINT,
        {
          headers: {
            Authorization:
              `Bearer ${key}`,
          },

          body: {
            model,
            messages,

            /*
             * Código costuma ficar melhor com
             * pouca aleatoriedade.
             */
            temperature: 0.15,

            max_tokens: 12000,
          },
        }
      );

    if (!response.ok) {
      logger.warn(
        {
          provider: 'deepseek',
          status: response.status,
          model,
        },
        '[CODE_AI] DeepSeek recusou request'
      );

      return {
        ok: false,
        provider: 'deepseek',
        model,
        code:
          `DEEPSEEK_HTTP_${response.status}`,

        message:
          response.status === 401
            ? '❌ A chave da DeepSeek foi rejeitada.'
            : response.status === 402
              ? '❌ Saldo da DeepSeek insuficiente.'
              : response.status === 429
                ? '⏳ DeepSeek atingiu o limite temporário.'
                : `⚠️ DeepSeek respondeu HTTP ${response.status}.`,

        latencyMs:
          response.latencyMs,
      };
    }

    const text =
      response.json &&
      response.json.choices &&
      response.json.choices[0] &&
      response.json.choices[0].message &&
      response.json.choices[0].message.content;

    if (
      typeof text !== 'string' ||
      !text.trim()
    ) {
      return {
        ok: false,
        provider: 'deepseek',
        model,
        code:
          'DEEPSEEK_EMPTY_RESPONSE',
        message:
          '⚠️ DeepSeek retornou uma resposta vazia.',
      };
    }

    return {
      ok: true,
      provider: 'deepseek',
      model,
      text:
        text.trim(),

      latencyMs:
        Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'deepseek',
      model,

      code:
        err &&
        err.name === 'AbortError'
          ? 'DEEPSEEK_TIMEOUT'
          : 'DEEPSEEK_NETWORK_ERROR',

      message:
        err &&
        err.name === 'AbortError'
          ? '⏳ DeepSeek demorou demais para responder.'
          : '⚠️ Não consegui conectar à DeepSeek.',

      latencyMs:
        Date.now() - started,
    };
  }
}


/* ============================================================
 * OPENAI
 * ============================================================ */

function extractOpenAiText(json) {
  if (!json) return '';

  if (
    typeof json.output_text === 'string'
  ) {
    return json.output_text.trim();
  }

  const parts = [];

  for (const item of json.output || []) {
    for (const content of item.content || []) {
      if (
        content &&
        typeof content.text === 'string'
      ) {
        parts.push(content.text);
      }
    }
  }

  return parts
    .join('\n')
    .trim();
}


async function askOpenAI(messages) {
  const key =
    openaiKey();

  const model =
    openaiModel();

  if (!key) {
    return {
      ok: false,
      provider: 'openai',
      model,
      code:
        'OPENAI_NOT_CONFIGURED',
      message:
        '❌ OpenAI API não configurada.',
    };
  }

  const started =
    Date.now();

  try {
    const response =
      await fetchJson(
        OPENAI_ENDPOINT,
        {
          headers: {
            Authorization:
              `Bearer ${key}`,
          },

          body: {
            model,
            input:
              messages,

            max_output_tokens:
              12000,
          },
        }
      );

    if (!response.ok) {
      logger.warn(
        {
          provider: 'openai',
          status:
            response.status,
          model,
        },
        '[CODE_AI] OpenAI recusou request'
      );

      return {
        ok: false,
        provider: 'openai',
        model,
        code:
          `OPENAI_HTTP_${response.status}`,

        message:
          response.status === 401
            ? '❌ A chave da OpenAI API foi rejeitada.'
            : response.status === 429
              ? '⏳ OpenAI atingiu o limite temporário ou de crédito.'
              : `⚠️ OpenAI respondeu HTTP ${response.status}.`,

        latencyMs:
          response.latencyMs,
      };
    }

    const text =
      extractOpenAiText(
        response.json
      );

    if (!text) {
      return {
        ok: false,
        provider: 'openai',
        model,
        code:
          'OPENAI_EMPTY_RESPONSE',
        message:
          '⚠️ OpenAI retornou uma resposta vazia.',
      };
    }

    return {
      ok: true,
      provider: 'openai',
      model,
      text,

      latencyMs:
        Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'openai',
      model,

      code:
        err &&
        err.name === 'AbortError'
          ? 'OPENAI_TIMEOUT'
          : 'OPENAI_NETWORK_ERROR',

      message:
        err &&
        err.name === 'AbortError'
          ? '⏳ OpenAI demorou demais para responder.'
          : '⚠️ Não consegui conectar à OpenAI.',

      latencyMs:
        Date.now() - started,
    };
  }
}


/* ============================================================
 * GROQ
 * ============================================================ */

async function askGroq({
  messages,
  text,
  userId,
}) {
  return groqRouter.ask({
    chatId:
      `command-forge:${userId || 'owner'}`,

    userId:
      String(userId || 'owner'),

    text:
      String(text || ''),

    mode:
      'code',

    messages,

    remember:
      false,
  });
}


/* ============================================================
 * ROUTER
 * ============================================================ */

function available(provider) {
  if (provider === 'deepseek') {
    return Boolean(
      deepseekKey()
    );
  }

  if (provider === 'openai') {
    return Boolean(
      openaiKey()
    );
  }

  if (provider === 'groq') {
    return Boolean(
      groqStatus().groqConfigured
    );
  }

  return false;
}


async function callProvider(
  provider,
  payload
) {
  if (provider === 'deepseek') {
    return askDeepSeek(
      payload.messages
    );
  }

  if (provider === 'openai') {
    return askOpenAI(
      payload.messages
    );
  }

  if (provider === 'groq') {
    return askGroq(payload);
  }

  return {
    ok: false,
    provider,
    code:
      'UNKNOWN_PROVIDER',
    message:
      '❌ Provedor de IA desconhecido.',
  };
}


async function generate({
  messages,
  text,
  userId,
}) {
  const selected =
    selectedProvider();

  /*
   * Provedor explicitamente escolhido:
   * não troca escondido para outra IA.
   */
  if (selected !== 'auto') {
    if (!available(selected)) {
      return {
        ok: false,
        provider: selected,
        code:
          `${selected.toUpperCase()}_NOT_CONFIGURED`,

        message:
          `❌ ${selected} não está configurado para o Command Forge.`,
      };
    }

    return callProvider(
      selected,
      {
        messages,
        text,
        userId,
      }
    );
  }

  /*
   * AUTO
   *
   * DeepSeek primeiro porque este roteador é especializado
   * em geração de código.
   *
   * Groq continua sendo o fallback já conhecido do JOKER KJ.
   *
   * OpenAI fica disponível quando existir API key.
   */
  const order = [
    'deepseek',
    'groq',
    'openai',
  ];

  let lastFailure = null;

  for (const provider of order) {
    if (!available(provider)) {
      continue;
    }

    const result =
      await callProvider(
        provider,
        {
          messages,
          text,
          userId,
        }
      );

    if (
      result &&
      result.ok
    ) {
      return {
        ...result,
        fallbackUsed:
          provider !== order[0],
      };
    }

    lastFailure =
      result;

    logger.warn(
      {
        provider,
        code:
          result &&
          result.code,
      },
      '[CODE_AI] provider falhou; tentando próximo'
    );
  }

  return (
    lastFailure || {
      ok: false,

      code:
        'NO_CODE_AI_CONFIGURED',

      provider:
        null,

      message:
        '❌ Nenhuma IA está configurada para o Command Forge.',
    }
  );
}


module.exports = {
  VALID,
  status,
  selectedProvider,
  setProvider,
  generate,
  deepseekModel,
  openaiModel,
};
