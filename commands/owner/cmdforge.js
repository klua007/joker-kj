'use strict';

/**
 * commands/owner/cmdforge.js
 *
 * Gerador/atualizador de comandos do JOKER KJ usando IA.
 *
 * Apenas o dono pode criar código que será carregado pelo processo.
 */

const path = require('path');
const forge = require('../../utils/commandForge');
const logger = require('../../utils/logger').child('cmdforge');
const premium = require('../../database/premium');
const codeAi = require('../../ai/codeRouter');


/**
 * Command Forge:
 *   - dono do bot
 *   - subdono autorizado
 *
 * Admin comum do grupo NÃO recebe acesso.
 */
function canUseForge(ctx) {
  if (!ctx) return false;

  if (ctx.isOwner) {
    return true;
  }

  try {
    return premium.isSubowner(ctx.sender);
  } catch (_) {
    return false;
  }
}


async function denyForge(ctx) {
  return ctx.reply(
    '🚫 Este comando é exclusivo do dono e subdonos autorizados.'
  );
}


function errorText(err) {
  return (
    (err && err.publicMessage) ||
    '❌ O Command Forge não conseguiu concluir a operação.'
  );
}


async function sendJs(ctx, file, caption) {
  if (
    !file ||
    typeof ctx.sendDocument !== 'function'
  ) {
    return;
  }

  try {
    await ctx.sendDocument(
      file,
      {
        fileName:
          path.basename(file),

        mimetype:
          'application/javascript',

        caption:
          caption || '📄 Código do comando',
      }
    );
  } catch (_) {
    await ctx.reply(
      `⚠️ O comando foi ativado, mas não consegui enviar o arquivo ${path.basename(file)}.`
    );
  }
}


function examplesLine(examples) {
  if (
    !Array.isArray(examples) ||
    !examples.length
  ) {
    return 'nenhum';
  }

  return examples
    .map(
      (x) =>
        x.replace(/^commands\//, '')
    )
    .join(', ');
}



/* ================================================================== */
/* CMDIA                                                               */
/* ================================================================== */

const cmdia = {
  name: 'cmdia',

  commands: [
    'cmdia',
    'forgeia',
    'provedorcmd',
  ],

  category: 'owner',

  ownerOnly: false,

  cooldown: 1200,

  description:
    'Escolhe a IA usada para gerar comandos.',

  usage:
    '!cmdia [status|auto|deepseek|groq|openai]',

  execute: async (ctx) => {
    if (!canUseForge(ctx)) {
      return denyForge(ctx);
    }

    const arg =
      String(ctx.args[0] || 'status')
        .trim()
        .toLowerCase();

    if (
      arg === 'status' ||
      arg === 'ver'
    ) {
      const st =
        codeAi.status();

      const mark =
        (v) =>
          v ? '✅' : '❌';

      await ctx.reply(
        [
          '🧠 *JOKER KJ • COMMAND FORGE IA*',
          '',
          `Selecionado: *${st.selected.toUpperCase()}*`,
          '',
          `${mark(st.deepseek.configured)} DeepSeek`,
          `   Modelo: ${st.deepseek.model}`,
          '',
          `${mark(st.groq.configured)} Groq`,
          `   Modelo: ${st.groq.model}`,
          '',
          `${mark(st.openai.configured)} OpenAI`,
          `   Modelo: ${st.openai.model}`,
          '',
          '*Escolher:*',
          `▸ ${ctx.prefix}cmdia deepseek`,
          `▸ ${ctx.prefix}cmdia groq`,
          `▸ ${ctx.prefix}cmdia openai`,
          `▸ ${ctx.prefix}cmdia auto`,
          '',
          'AUTO: DeepSeek → Groq → OpenAI',
        ].join('\n')
      );

      return;
    }

    try {
      const provider =
        codeAi.setProvider(arg);

      await ctx.reply(
        [
          '✅ *IA do Command Forge alterada!*',
          '',
          `🧠 Provedor: *${provider.toUpperCase()}*`,
          '',
          provider === 'auto'
            ? '▸ Ordem: DeepSeek → Groq → OpenAI'
            : '▸ O Forge usará somente esse provedor.',
          '',
          `Use ${ctx.prefix}cmdia status para conferir.`,
        ].join('\n')
      );
    } catch (err) {
      await ctx.reply(
        (err && err.publicMessage) ||
        '❌ Não consegui alterar a IA do Command Forge.'
      );
    }
  },
};


/* ================================================================== */
/* ADDCMD                                                              */
/* ================================================================== */

const addcmd = {
  name: 'addcmd',

  commands: [
    'addcmd',
    'cria',
    'criarcmd',
  ],

  category: 'owner',

  ownerOnly: false,

  cooldown: 3000,

  description:
    'Cria e ativa um novo comando usando IA.',

  usage:
    '!addcmd <categoria> <nome> <descrição>',

  execute: async (ctx) => {
    if (!canUseForge(ctx)) {
      return denyForge(ctx);
    }

    const category =
      String(ctx.args[0] || '')
        .trim()
        .toLowerCase();

    const name =
      String(ctx.args[1] || '')
        .trim()
        .toLowerCase();

    const request =
      ctx.args
        .slice(2)
        .join(' ')
        .trim();

    if (
      !category ||
      !name ||
      !request
    ) {
      await ctx.reply(
        [
          '🧩 *JOKER KJ • COMMAND FORGE*',
          '',
          `Uso: ${ctx.prefix}addcmd <categoria> <nome> <descrição>`,
          '',
          'Exemplo:',
          `${ctx.prefix}addcmd admin removerfoto Remova a foto do grupo e confirme a alteração`,
          '',
          `Categorias: ${forge.categories().join(', ')}`,
        ].join('\n')
      );

      return;
    }

    await ctx.reply(
      [
        '⏳ *JOKER KJ • COMMAND FORGE*',
        '',
        `🤖 Consultando comandos reais de *${category}*...`,
        `🧩 Criando *${name}* seguindo o padrão do JOKER KJ...`,
        '🛡️ Depois vou validar o código antes de ativar.',
      ].join('\n')
    );

    try {
      const result =
        await forge.add({
          category,
          name,
          request,
          actor:
            ctx.sender,
        });

      await ctx.reply(
        [
          '🫟 ✅ *Código criado e ativado com sucesso!*',
          '',
          `📄 Arquivo: *${path.basename(result.file)}*`,
          `📁 Categoria: *${result.category}*`,
          `🤖 IA: *${result.provider}*`,
          `🧠 Modelo: *${result.model}*`,
          `🧩 Tipo: Comando modular JOKER KJ`,
          `🔢 Versão: *v${result.version}*`,
          `🔎 Exemplos reais consultados: ${examplesLine(result.examples)}`,
          '',
          '✅ node --check aprovado',
          '✅ Registry recarregado',
          '✅ Comando já pode ser usado',
          '✅ Menus dinâmicos já enxergam o novo comando',
          '',
          `🧪 Teste: *${ctx.prefix}${result.name}*`,
          '',
          '📤 Vou enviar o arquivo .js abaixo.',
        ].join('\n')
      );

      await sendJs(
        ctx,
        result.file,
        `🧩 JOKER KJ Command Forge • ${result.name} v${result.version}`
      );
    } catch (err) {
      logger.error(
        {
          code: err && err.code,
          message: err && err.message,
          publicMessage: err && err.publicMessage,
        },
        '[CMD_FORGE_ADD_FAILED]'
      );

      await ctx.reply(
        [
          errorText(err),
          '',
          `Código: ${err && err.code ? err.code : 'CMD_FORGE_ERROR'}`,
          '',
          '🔒 Nenhum código inválido foi ativado.',
        ].join('\n')
      );
    }
  },
};


/* ================================================================== */
/* ATTCMD                                                              */
/* ================================================================== */

const attcmd = {
  name: 'attcmd',

  commands: [
    'attcmd',
    'atualizarcmd',
    'editcmd',
  ],

  category: 'owner',

  ownerOnly: false,

  cooldown: 3000,

  description:
    'Atualiza com IA um comando criado pelo Command Forge.',

  usage:
    '!attcmd <nome> <alteração>',

  execute: async (ctx) => {
    if (!canUseForge(ctx)) {
      return denyForge(ctx);
    }

    const name =
      String(ctx.args[0] || '')
        .trim()
        .toLowerCase();

    const request =
      ctx.args
        .slice(1)
        .join(' ')
        .trim();

    if (
      !name ||
      !request
    ) {
      await ctx.reply(
        `Uso: ${ctx.prefix}attcmd <nome> <o que deve mudar>\n\n` +
        `Ex: ${ctx.prefix}attcmd teste adicione um botão para executar novamente`
      );

      return;
    }

    let info;

    try {
      info =
        forge.inspect(name);
    } catch (err) {
      const pending =
        typeof forge.pendingStatus === 'function'
          ? forge.pendingStatus(name)
          : null;

      if (pending) {
        const seconds =
          Math.max(
            1,
            Math.floor(
              pending.elapsedMs / 1000
            )
          );

        await ctx.reply(
          [
            '⏳ *JOKER KJ • COMMAND FORGE*',
            '',
            `O comando *${name}* ainda está ${
              pending.type === 'update'
                ? 'sendo atualizado'
                : 'sendo criado'
            }.`,
            `📁 Categoria: ${pending.category || '—'}`,
            `⏱️ Processando há: ${seconds}s`,
            '',
            'Aguarde a confirmação final:',
            '✅ Código criado e ativado com sucesso!',
            '',
            `Depois use novamente ${ctx.prefix}attcmd ${name} ...`,
          ].join('\n')
        );

        return;
      }

      await ctx.reply(
        errorText(err)
      );

      return;
    }

    await ctx.reply(
      [
        '⏳ *JOKER KJ • COMMAND FORGE*',
        '',
        `♻️ Atualizando *${name}*...`,
        `📁 Categoria: *${info.category}*`,
        `🔎 Vou comparar o arquivo atual com comandos reais da categoria.`,
        '💾 A versão atual será salva no histórico antes da troca.',
      ].join('\n')
    );

    try {
      const result =
        await forge.update({
          name,
          request,
          actor:
            ctx.sender,
        });

      await ctx.reply(
        [
          '✅ *Comando atualizado e ativado!*',
          '',
          `📄 ${path.basename(result.file)}`,
          `📁 Categoria: ${result.category}`,
          `🔢 Nova versão: *v${result.version}*`,
          `🤖 IA: ${result.provider}`,
          `🧠 Modelo: ${result.model}`,
          `🔎 Exemplos: ${examplesLine(result.examples)}`,
          '',
          '✅ versão antiga salva',
          '✅ sintaxe validada',
          '✅ hot reload concluído',
          '✅ menus atualizados pelo registry',
          '',
          `🧪 Teste: *${ctx.prefix}${result.name}*`,
        ].join('\n')
      );

      await sendJs(
        ctx,
        result.file,
        `♻️ JOKER KJ Command Forge • ${result.name} v${result.version}`
      );
    } catch (err) {
      await ctx.reply(
        [
          errorText(err),
          '',
          '♻️ Se houve substituição do arquivo, a versão anterior foi restaurada automaticamente.',
        ].join('\n')
      );
    }
  },
};


/* ================================================================== */
/* VERCMD                                                              */
/* ================================================================== */

const vercmd = {
  name: 'vercmd',

  commands: [
    'vercmd',
    'cmdfile',
  ],

  category: 'owner',

  ownerOnly: false,

  cooldown: 1500,

  description:
    'Mostra informações e envia o arquivo de um comando gerado.',

  usage:
    '!vercmd <nome>',

  execute: async (ctx) => {
    if (!canUseForge(ctx)) {
      return denyForge(ctx);
    }

    const name =
      String(ctx.args[0] || '')
        .trim()
        .toLowerCase();

    if (!name) {
      return ctx.reply(
        `Uso: ${ctx.prefix}vercmd <nome>`
      );
    }

    try {
      const info =
        forge.inspect(name);

      await ctx.reply(
        [
          `🧩 *JOKER KJ • ${info.name}*`,
          '',
          `📁 Categoria: ${info.category}`,
          `🔢 Versão: v${info.version || 1}`,
          `📄 Arquivo: ${info.file}`,
          `📌 Status: ${info.deleted ? '❌ removido' : info.exists ? '✅ ativo' : '⚠️ arquivo ausente'}`,
          `🕓 Criado: ${info.createdAt || '—'}`,
          `♻️ Atualizado: ${info.updatedAt || '—'}`,
          `💾 Backups: ${info.history.length}`,
          `🤖 Modelo: ${info.model || '—'}`,
        ].join('\n')
      );

      if (
        !info.deleted &&
        info.exists
      ) {
        await sendJs(
          ctx,
          info.absoluteFile,
          `📄 ${info.name} • v${info.version || 1}`
        );
      }
    } catch (err) {
      await ctx.reply(
        errorText(err)
      );
    }
  },
};


/* ================================================================== */
/* LISTCMD                                                             */
/* ================================================================== */

const listcmd = {
  name: 'listcmd',

  commands: [
    'listcmd',
    'cmdsai',
    'cmdforge',
  ],

  category: 'owner',

  ownerOnly: false,

  cooldown: 1500,

  description:
    'Lista os comandos administrados pelo Command Forge.',

  usage:
    '!listcmd',

  execute: async (ctx) => {
    if (!canUseForge(ctx)) {
      return denyForge(ctx);
    }

    const all =
      forge.list();

    if (!all.length) {
      return ctx.reply(
        '🧩 Nenhum comando foi criado pelo Command Forge ainda.'
      );
    }

    const lines = [
      '🧩 *JOKER KJ • COMMAND FORGE*',
      '',
    ];

    for (const item of all) {
      lines.push(
        `${item.deleted ? '❌' : '✅'} *${item.name}* • ${item.category} • v${item.version || 1}`
      );
    }

    lines.push(
      '',
      `Total: ${all.length}`,
      '',
      `▸ ${ctx.prefix}vercmd <nome>`,
      `▸ ${ctx.prefix}attcmd <nome> <alteração>`,
      `▸ ${ctx.prefix}rollbackcmd <nome>`,
    );

    await ctx.reply(
      lines.join('\n')
    );
  },
};


/* ================================================================== */
/* DELCMD                                                              */
/* ================================================================== */

const delcmd = {
  name: 'delcmd',

  commands: [
    'delcmd',
    'removecmd',
  ],

  category: 'owner',

  ownerOnly: false,

  cooldown: 2000,

  description:
    'Remove um comando gerado, mantendo backup.',

  usage:
    '!delcmd <nome> confirmar',

  execute: async (ctx) => {
    if (!canUseForge(ctx)) {
      return denyForge(ctx);
    }

    const name =
      String(ctx.args[0] || '')
        .trim()
        .toLowerCase();

    const confirmation =
      String(ctx.args[1] || '')
        .trim()
        .toLowerCase();

    if (
      !name ||
      confirmation !== 'confirmar'
    ) {
      await ctx.reply(
        [
          '⚠️ *Remover comando gerado*',
          '',
          `Use: ${ctx.prefix}delcmd <nome> confirmar`,
          '',
          'O arquivo será removido do bot, mas uma cópia ficará no histórico para rollback.',
        ].join('\n')
      );

      return;
    }

    try {
      const result =
        await forge.remove(name);

      await ctx.reply(
        [
          `✅ *${result.name} removido.*`,
          '',
          `📁 Categoria: ${result.category}`,
          '💾 Backup criado antes da remoção.',
          '♻️ Registry recarregado.',
          '',
          `Para restaurar: ${ctx.prefix}rollbackcmd ${result.name}`,
        ].join('\n')
      );
    } catch (err) {
      await ctx.reply(
        errorText(err)
      );
    }
  },
};


/* ================================================================== */
/* ROLLBACK                                                            */
/* ================================================================== */

const rollbackcmd = {
  name: 'rollbackcmd',

  commands: [
    'rollbackcmd',
    'voltacmd',
  ],

  category: 'owner',

  ownerOnly: false,

  cooldown: 2500,

  description:
    'Restaura a versão anterior de um comando gerado.',

  usage:
    '!rollbackcmd <nome>',

  execute: async (ctx) => {
    if (!canUseForge(ctx)) {
      return denyForge(ctx);
    }

    const name =
      String(ctx.args[0] || '')
        .trim()
        .toLowerCase();

    if (!name) {
      return ctx.reply(
        `Uso: ${ctx.prefix}rollbackcmd <nome>`
      );
    }

    try {
      const result =
        await forge.rollback(name);

      await ctx.reply(
        [
          '♻️ *Rollback concluído!*',
          '',
          `🧩 Comando: ${result.name}`,
          `📁 Categoria: ${result.category}`,
          `🔢 Registro atual: v${result.version}`,
          '✅ Arquivo restaurado',
          '✅ Registry recarregado',
          '',
          `🧪 Teste: ${ctx.prefix}${result.name}`,
        ].join('\n')
      );

      await sendJs(
        ctx,
        result.file,
        `♻️ ${result.name} • versão restaurada`
      );
    } catch (err) {
      await ctx.reply(
        errorText(err)
      );
    }
  },
};


module.exports = [
  cmdia,
  addcmd,
  attcmd,
  vercmd,
  listcmd,
  delcmd,
  rollbackcmd,
];
