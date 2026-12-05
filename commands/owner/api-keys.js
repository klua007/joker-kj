'use strict';

/**
 * commands/owner/api-keys.js
 *
 * Gerenciamento seguro das credenciais das IAs.
 *
 * - somente DONO
 * - somente PV
 * - nunca exibe a chave salva
 * - grava diretamente no .env
 * - atualiza process.env imediatamente
 *
 * IMPORTANTE:
 * a mensagem original contendo a chave deve ser apagada
 * manualmente pelo dono após o cadastro.
 */

const fs = require('fs');
const path = require('path');
const CONFIG = require('../../config');

const ENV_FILE =
  path.join(CONFIG.paths.root, '.env');


const PROVIDERS = {
  groq: {
    name: 'Groq',
    env: 'GROQ_API_KEY',
    modelEnv: 'GROQ_MODEL',
    defaultModel: 'openai/gpt-oss-20b',
    addCommand: 'addgroqapi',
    delCommand: 'delgroqapi',
  },

  deepseek: {
    name: 'DeepSeek',
    env: 'DEEPSEEK_API_KEY',
    modelEnv: 'DEEPSEEK_CODE_MODEL',
    defaultModel: 'deepseek-flash',
    addCommand: 'adddeepapi',
    delCommand: 'deldeepapi',
  },

  openai: {
    name: 'OpenAI',
    env: 'OPENAI_API_KEY',
    modelEnv: 'OPENAI_CODE_MODEL',
    defaultModel: 'gpt-6-luna',
    addCommand: 'addopenaiapi',
    delCommand: 'delopenaiapi',
  },
};


function hasKey(provider) {
  const def = PROVIDERS[provider];

  if (!def) return false;

  return Boolean(
    String(
      process.env[def.env] || ''
    ).trim()
  );
}


function modelOf(provider) {
  const def = PROVIDERS[provider];

  return String(
    process.env[def.modelEnv] ||
    def.defaultModel
  ).trim();
}


function validateSecret(value) {
  const key =
    String(value || '').trim();

  if (!key) {
    return {
      ok: false,
      message: '❌ Informe a API key.',
    };
  }

  if (key.length < 20) {
    return {
      ok: false,
      message: '❌ Essa chave parece curta demais.',
    };
  }

  if (key.length > 512) {
    return {
      ok: false,
      message: '❌ Essa chave é grande demais.',
    };
  }

  if (/\s/.test(key)) {
    return {
      ok: false,
      message:
        '❌ A API key não pode conter espaços ou quebras de linha.',
    };
  }

  return {
    ok: true,
    key,
  };
}


function readEnv() {
  try {
    if (!fs.existsSync(ENV_FILE)) {
      return '';
    }

    return fs.readFileSync(
      ENV_FILE,
      'utf8'
    );
  } catch (err) {
    throw new Error(
      `Não consegui ler o .env: ${err.message}`
    );
  }
}


function escapeRegex(value) {
  return String(value)
    .replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\$&'
    );
}


/**
 * Grava variável de forma atômica.
 *
 * Não cria cópia extra do .env porque ela também
 * conteria segredos antigos.
 */
function setEnv(name, value) {
  let source = readEnv();

  const line =
    `${name}=${value}`;

  const re =
    new RegExp(
      `^${escapeRegex(name)}=.*$`,
      'm'
    );

  if (re.test(source)) {
    source =
      source.replace(
        re,
        line
      );
  } else {
    if (
      source &&
      !source.endsWith('\n')
    ) {
      source += '\n';
    }

    source += line + '\n';
  }

  const tmp =
    `${ENV_FILE}.tmp-${process.pid}`;

  try {
    fs.writeFileSync(
      tmp,
      source,
      {
        encoding: 'utf8',
        mode: 0o600,
      }
    );

    fs.renameSync(
      tmp,
      ENV_FILE
    );

    try {
      fs.chmodSync(
        ENV_FILE,
        0o600
      );
    } catch (_) {}

    /*
     * Os providers do JOKER KJ consultam process.env
     * dinamicamente, então a nova chave já fica
     * disponível sem reiniciar.
     */
    process.env[name] =
      String(value);

    return true;
  } finally {
    try {
      if (fs.existsSync(tmp)) {
        fs.unlinkSync(tmp);
      }
    } catch (_) {}
  }
}


function removeEnv(name) {
  let source = readEnv();

  const re =
    new RegExp(
      `^${escapeRegex(name)}=.*(?:\\r?\\n|$)`,
      'gm'
    );

  source =
    source.replace(
      re,
      ''
    );

  const tmp =
    `${ENV_FILE}.tmp-${process.pid}`;

  try {
    fs.writeFileSync(
      tmp,
      source,
      {
        encoding: 'utf8',
        mode: 0o600,
      }
    );

    fs.renameSync(
      tmp,
      ENV_FILE
    );

    try {
      fs.chmodSync(
        ENV_FILE,
        0o600
      );
    } catch (_) {}

    delete process.env[name];

    return true;
  } finally {
    try {
      if (fs.existsSync(tmp)) {
        fs.unlinkSync(tmp);
      }
    } catch (_) {}
  }
}


function addCommand(provider) {
  const def =
    PROVIDERS[provider];

  return {
    name:
      def.addCommand,

    commands: [
      def.addCommand,
    ],

    category: 'owner',

    ownerOnly: true,
    privateOnly: true,

    cooldown: 1500,

    description:
      `Configura a API key da ${def.name}.`,

    usage:
      `!${def.addCommand} <api-key>`,

    execute: async (ctx) => {
      const raw =
        String(ctx.args[0] || '')
          .trim();

      if (!raw) {
        await ctx.reply(
          [
            `🔐 *JOKER KJ • ${def.name} API*`,
            '',
            `Uso: ${ctx.prefix}${def.addCommand} SUA_API_KEY`,
            '',
            '⚠️ Use somente no privado do bot.',
            '⚠️ Depois apague sua mensagem que continha a chave.',
          ].join('\n')
        );

        return;
      }

      const checked =
        validateSecret(raw);

      if (!checked.ok) {
        await ctx.reply(
          checked.message
        );

        return;
      }

      try {
        setEnv(
          def.env,
          checked.key
        );

        /*
         * Se nenhum modelo foi configurado,
         * grava também o padrão recomendado
         * para este bot.
         */
        if (
          !String(
            process.env[def.modelEnv] || ''
          ).trim()
        ) {
          setEnv(
            def.modelEnv,
            def.defaultModel
          );
        }

        await ctx.reply(
          [
            `✅ *${def.name} configurada!*`,
            '',
            `🔐 Variável: ${def.env}`,
            `🧠 Modelo: ${modelOf(provider)}`,
            '💾 Salva no .env',
            '⚡ Disponível no processo atual',
            '',
            '🔒 A chave não será exibida.',
            '🗑️ Agora apague a mensagem em que você enviou a chave.',
            '',
            `Use ${ctx.prefix}statusapis para conferir.`,
          ].join('\n'),
          {
            promo: false,
          }
        );
      } catch (err) {
        await ctx.reply(
          `❌ Não consegui salvar a API da ${def.name}: ${err.message}`,
          {
            promo: false,
          }
        );
      }
    },
  };
}


function deleteCommand(provider) {
  const def =
    PROVIDERS[provider];

  return {
    name:
      def.delCommand,

    commands: [
      def.delCommand,
    ],

    category: 'owner',

    ownerOnly: true,
    privateOnly: true,

    cooldown: 1500,

    description:
      `Remove a API key da ${def.name}.`,

    usage:
      `!${def.delCommand} confirmar`,

    execute: async (ctx) => {
      const confirmation =
        String(ctx.args[0] || '')
          .trim()
          .toLowerCase();

      if (
        confirmation !==
        'confirmar'
      ) {
        await ctx.reply(
          `⚠️ Use: ${ctx.prefix}${def.delCommand} confirmar`,
          {
            promo: false,
          }
        );

        return;
      }

      try {
        removeEnv(
          def.env
        );

        await ctx.reply(
          `✅ API da *${def.name}* removida.`,
          {
            promo: false,
          }
        );
      } catch (err) {
        await ctx.reply(
          `❌ Não consegui remover a API da ${def.name}: ${err.message}`,
          {
            promo: false,
          }
        );
      }
    },
  };
}


const statusapis = {
  name: 'statusapis',

  commands: [
    'statusapis',
    'apisstatus',
    'iasapi',
  ],

  category: 'owner',

  ownerOnly: true,
  privateOnly: true,

  cooldown: 1000,

  description:
    'Mostra quais APIs de IA estão configuradas.',

  usage:
    '!statusapis',

  execute: async (ctx) => {
    let forgeProvider = '—';

    try {
      const codeRouter =
        require('../../ai/codeRouter');

      if (
        codeRouter &&
        typeof codeRouter.selectedProvider ===
          'function'
      ) {
        forgeProvider =
          codeRouter
            .selectedProvider()
            .toUpperCase();
      }
    } catch (_) {}

    await ctx.reply(
      [
        '🧠 *JOKER KJ • APIs DE IA*',
        '',
        `${hasKey('groq') ? '✅' : '❌'} Groq`,
        `   Modelo: ${modelOf('groq')}`,
        '',
        `${hasKey('deepseek') ? '✅' : '❌'} DeepSeek`,
        `   Modelo: ${modelOf('deepseek')}`,
        '',
        `${hasKey('openai') ? '✅' : '❌'} OpenAI`,
        `   Modelo: ${modelOf('openai')}`,
        '',
        `🧩 Command Forge: *${forgeProvider}*`,
        '',
        '🔒 Nenhuma chave é mostrada neste painel.',
      ].join('\n'),
      {
        promo: false,
      }
    );
  },
};


module.exports = [
  addCommand('groq'),
  addCommand('deepseek'),
  addCommand('openai'),

  deleteCommand('groq'),
  deleteCommand('deepseek'),
  deleteCommand('openai'),

  statusapis,
];
