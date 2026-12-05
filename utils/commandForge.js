'use strict';

/**
 * JOKER KJ Command Forge
 *
 * Gera/atualiza comandos com a IA já configurada no JOKER KJ.
 *
 * Fluxo:
 *   pedido
 *   -> consulta comandos reais da categoria
 *   -> IA gera arquivo completo
 *   -> validação estrutural e segurança
 *   -> node --check
 *   -> backup
 *   -> grava arquivo
 *   -> hot reload
 *   -> confirma registro no registry
 *
 * Arquivos gerados ficam DIRETAMENTE na categoria:
 *
 *   commands/admin/meucomando.js
 *   commands/general/meucomando.js
 *   ...
 *
 * Assim os imports usam exatamente a mesma profundidade dos
 * comandos reais daquela categoria.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const CONFIG = require('../config');
const codeAi = require('../ai/codeRouter');
const loader = require('../commands/loader');
const { registry } = require('../engine/plugins');
const logger = require('./logger').child('commandForge');

const ROOT = CONFIG.paths.root;
const COMMANDS_ROOT = path.join(ROOT, 'commands');
const MANIFEST_FILE = path.join(COMMANDS_ROOT, '.generated-commands.json');
const HISTORY_ROOT = path.join(CONFIG.paths.backupDir, 'generated-commands');

const MAX_SOURCE_BYTES = 48 * 1024;

/*
 * Módulos NATIVOS do Node permitidos em comandos gerados.
 *
 * Isso NÃO libera dependências npm.
 * Qualquer require fora desta lista ainda será bloqueado.
 */
const SAFE_NODE_BUILTINS = new Set([
  'crypto',
  'node:crypto',
  'util',
  'node:util',
]);
const MAX_EXAMPLE_CHARS = 6500;
const MAX_EXAMPLES = 3;

let busy = false;

/*
 * Trabalhos que estão aguardando resposta da IA.
 *
 * Isso NÃO é persistência; serve apenas para impedir que &attcmd
 * confunda "ainda está sendo criado" com "não existe".
 */
const pendingJobs = new Map();


/* ------------------------------------------------------------------ */
/* erros                                                               */
/* ------------------------------------------------------------------ */

function publicError(message, code = 'CMD_FORGE_ERROR') {
  const err = new Error(code);
  err.code = code;
  err.publicMessage = message;
  return err;
}


/* ------------------------------------------------------------------ */
/* lock                                                                */
/* ------------------------------------------------------------------ */

async function serialized(fn) {
  if (busy) {
    throw publicError(
      '⏳ O Command Forge já está criando/atualizando outro comando. Aguarde terminar.',
      'CMD_FORGE_BUSY'
    );
  }

  busy = true;

  try {
    return await fn();
  } finally {
    busy = false;
  }
}



function markPending(name, data = {}) {
  pendingJobs.set(
    String(name || '').toLowerCase(),
    {
      ...data,
      name: String(name || '').toLowerCase(),
      startedAt: Date.now(),
    }
  );
}

function clearPending(name) {
  pendingJobs.delete(
    String(name || '').toLowerCase()
  );
}

function pendingStatus(name) {
  const key =
    String(name || '')
      .trim()
      .toLowerCase();

  if (!key) return null;

  const job =
    pendingJobs.get(key);

  if (!job) return null;

  /*
   * Job muito antigo não deve ficar preso para sempre
   * se alguma exceção inesperada escapar.
   */
  if (
    Date.now() - job.startedAt >
    15 * 60 * 1000
  ) {
    pendingJobs.delete(key);
    return null;
  }

  return {
    ...job,
    elapsedMs:
      Date.now() - job.startedAt,
  };
}


/* ------------------------------------------------------------------ */
/* manifest                                                            */
/* ------------------------------------------------------------------ */

function emptyManifest() {
  return {
    version: 1,
    commands: {},
  };
}

function readManifest() {
  try {
    if (!fs.existsSync(MANIFEST_FILE)) {
      return emptyManifest();
    }

    const raw = JSON.parse(
      fs.readFileSync(MANIFEST_FILE, 'utf8')
    );

    if (
      !raw ||
      typeof raw !== 'object' ||
      !raw.commands ||
      typeof raw.commands !== 'object'
    ) {
      return emptyManifest();
    }

    return raw;
  } catch (_) {
    return emptyManifest();
  }
}

function saveManifest(manifest) {
  fs.mkdirSync(
    path.dirname(MANIFEST_FILE),
    { recursive: true }
  );

  const tmp =
    `${MANIFEST_FILE}.tmp-${process.pid}`;

  fs.writeFileSync(
    tmp,
    JSON.stringify(manifest, null, 2) + '\n',
    'utf8'
  );

  fs.renameSync(
    tmp,
    MANIFEST_FILE
  );
}


/* ------------------------------------------------------------------ */
/* nomes/categorias                                                    */
/* ------------------------------------------------------------------ */

function normalizeName(value) {
  const name =
    String(value || '')
      .trim()
      .toLowerCase();

  if (
    !/^[a-z][a-z0-9_-]{0,31}$/.test(name)
  ) {
    throw publicError(
      '❌ Nome inválido. Use somente letras minúsculas, números, _ ou -, começando por letra.',
      'CMD_FORGE_INVALID_NAME'
    );
  }

  return name;
}

function categories() {
  try {
    const menus = require('../menus');

    return menus
      .map((m) => String(m.id || '').toLowerCase())
      .filter((id) => id && id !== 'settings');
  } catch (_) {
    return [
      'general',
      'owner',
      'admin',
      'members',
      'downloads',
      'stickers',
      'games',
      'rpg',
      'life',
      'anime',
      'ai',
      'fun',
      'utility',
      'rankings',
    ];
  }
}

function normalizeCategory(value) {
  const category =
    String(value || '')
      .trim()
      .toLowerCase();

  if (!categories().includes(category)) {
    throw publicError(
      `❌ Categoria inválida: *${category || 'vazia'}*.\n` +
      `Categorias: ${categories().join(', ')}`,
      'CMD_FORGE_INVALID_CATEGORY'
    );
  }

  return category;
}

function commandFile(category, name) {
  return path.join(
    COMMANDS_ROOT,
    category,
    `${name}.js`
  );
}


/* ------------------------------------------------------------------ */
/* exemplos reais                                                      */
/* ------------------------------------------------------------------ */

function tokenize(value) {
  return (
    String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .match(/[a-z0-9_]{3,}/g) ||
    []
  );
}

function walkJs(dir, out = []) {
  if (!fs.existsSync(dir)) {
    return out;
  }

  for (const entry of fs.readdirSync(dir)) {
    if (
      entry.startsWith('.') ||
      entry.startsWith('_')
    ) {
      continue;
    }

    const full =
      path.join(dir, entry);

    let st;

    try {
      st = fs.statSync(full);
    } catch (_) {
      continue;
    }

    if (st.isDirectory()) {
      walkJs(full, out);
      continue;
    }

    if (
      st.isFile() &&
      entry.endsWith('.js')
    ) {
      out.push(full);
    }
  }

  return out;
}

function safeRead(file, maxChars = MAX_EXAMPLE_CHARS) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .slice(0, maxChars);
  } catch (_) {
    return '';
  }
}

function relative(file) {
  return path
    .relative(ROOT, file)
    .replace(/\\/g, '/');
}

function selectExamples(
  category,
  name,
  request,
  excludeFile = null
) {
  const dir =
    path.join(COMMANDS_ROOT, category);

  const files =
    walkJs(dir)
      .filter((file) => {
        if (!excludeFile) return true;

        return (
          path.resolve(file) !==
          path.resolve(excludeFile)
        );
      });

  /*
   * Para comandos administrativos, o helper compartilhado real
   * é muito importante para a IA entender alvo/ban/kick.
   */
  if (category === 'admin') {
    const shared =
      path.join(
        COMMANDS_ROOT,
        '_shared',
        'admin.js'
      );

    if (
      fs.existsSync(shared) &&
      !files.includes(shared)
    ) {
      files.push(shared);
    }
  }

  const wanted =
    new Set(
      tokenize(`${name} ${request}`)
    );

  const ranked =
    files.map((file) => {
      const source =
        safeRead(file);

      const hay =
        `${relative(file)} ${source}`
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();

      let score = 0;

      for (const token of wanted) {
        if (
          relative(file)
            .toLowerCase()
            .includes(token)
        ) {
          score += 8;
        }

        if (hay.includes(token)) {
          score += 1;
        }
      }

      if (
        category === 'admin' &&
        /_shared\/admin\.js$/.test(
          relative(file)
        )
      ) {
        score += 3;
      }

      return {
        file,
        source,
        score,
      };
    })
      .sort(
        (a, b) =>
          b.score - a.score ||
          relative(a.file)
            .localeCompare(relative(b.file))
      )
      .slice(0, MAX_EXAMPLES);

  return ranked;
}

function examplesText(examples) {
  return examples
    .map((item) => {
      return (
        `\n===== EXEMPLO REAL: ${relative(item.file)} =====\n` +
        `${item.source}\n` +
        `===== FIM DO EXEMPLO =====\n`
      );
    })
    .join('\n');
}


/* ------------------------------------------------------------------ */
/* prompt                                                              */
/* ------------------------------------------------------------------ */

function systemPrompt() {
  return `
Você gera arquivos de comandos CommonJS para o BOT JOKER KJ, um bot de WhatsApp em Node.js.

Sua resposta DEVE conter SOMENTE o código JavaScript completo do arquivo.
Não use markdown.
Não use blocos \`\`\`.
Não explique o código fora do arquivo.

PADRÃO OBRIGATÓRIO:
- 'use strict';
- module.exports = [ { ... } ];
- name literal;
- commands em array literal;
- category literal;
- description;
- usage;
- cooldown numérico;
- execute: async (ctx) => { ... };

Use as convenções encontradas nos exemplos reais fornecidos.

CONTEXTO DO JOKER KJ:
- ctx.socket = socket Baileys.
- ctx.message = mensagem original.
- ctx.remoteJid = chat/grupo atual.
- ctx.sender = remetente resolvido.
- ctx.prefix = prefixo EFETIVO daquele chat.
- ctx.args = argumentos.
- ctx.mentionedJid = usuários mencionados.
- ctx.quotedKey = chave da mensagem citada.
- ctx.quoted = conteúdo citado.
- ctx.participants = participantes do grupo.
- ctx.isGroup, ctx.isAdmin, ctx.isBotAdmin, ctx.isOwner.
- ctx.reply(text).
- ctx.replyWithMentions(text, mentions).
- ctx.sendImage, ctx.sendVideo, ctx.sendAudio.
- ctx.sendSticker, ctx.sendDocument.
- ctx.react.

REGRAS:
- nunca fixe "!" como prefixo; use ctx.prefix nas mensagens.
- não crie dependências npm novas.
- para aleatoriedade simples, prefira Math.random().
- módulos nativos do Node só devem ser usados quando realmente necessários.
- não use child_process.
- não use fs para modificar arquivos.
- não use process.env.
- não use process.exit/process.kill.
- não use eval ou Function.
- não use imports dinâmicos.
- imports locais devem seguir a estrutura REAL da pasta informada.
- não leia session, .env, credenciais ou tokens.
- não implemente persistência própria se já existir módulo do projeto.
- não replique lógica existente se os exemplos mostrarem helper pronto.
- comandos de grupo devem usar groupOnly quando apropriado.
- comandos administrativos devem usar adminOnly quando apropriado.
- se a ação exigir o bot administrador, use botAdmin: true.
- preserve tratamento de erros amigável.
- retorne apenas UM módulo de comando.
`.trim();
}

function createUserPrompt({
  operation,
  category,
  name,
  request,
  examples,
  currentSource,
}) {
  const updateText =
    operation === 'update'
      ? `
ESTE É O ARQUIVO ATUAL QUE DEVE SER ATUALIZADO.
Preserve tudo que não precisar mudar.

===== ARQUIVO ATUAL =====
${currentSource}
===== FIM DO ARQUIVO ATUAL =====
`
      : '';

  return `
OPERAÇÃO: ${operation === 'update' ? 'ATUALIZAR' : 'CRIAR'}
ARQUIVO FINAL: commands/${category}/${name}.js
NOME CANÔNICO OBRIGATÓRIO: ${name}
CATEGORIA OBRIGATÓRIA: ${category}

PEDIDO DO DONO:
${request}

O arquivo fica diretamente dentro de commands/${category}/.
Portanto imports para utils/database/config normalmente seguem a mesma profundidade dos exemplos reais da categoria.

${updateText}

CONSULTE ESTES COMANDOS REAIS DO JOKER KJ ANTES DE ESCREVER:
${examplesText(examples)}

ENTREGUE SOMENTE O JAVASCRIPT COMPLETO.
`.trim();
}


/* ------------------------------------------------------------------ */
/* IA                                                                  */
/* ------------------------------------------------------------------ */

function cleanAiCode(raw) {
  let value =
    String(raw || '').trim();

  const fenced =
    value.match(
      /```(?:javascript|js)?\s*([\s\S]*?)```/i
    );

  if (fenced) {
    value =
      fenced[1].trim();
  }

  return value;
}

async function generateSource({
  operation,
  category,
  name,
  request,
  examples,
  currentSource = '',
  actor = 'owner',
}) {
  const messages = [
    {
      role: 'system',
      content: systemPrompt(),
    },
    {
      role: 'user',
      content: createUserPrompt({
        operation,
        category,
        name,
        request,
        examples,
        currentSource,
      }),
    },
  ];

  const result =
    await codeAi.generate({
      userId:
        String(actor || 'owner'),

      text:
        request,

      messages,
    });

  if (!result || !result.ok) {
    throw publicError(
      (result && result.message) ||
      '❌ A IA não conseguiu gerar o comando.',
      (result && result.code) ||
      'CMD_FORGE_AI_ERROR'
    );
  }

  const source =
    cleanAiCode(result.text);

  if (!source) {
    throw publicError(
      '❌ A IA retornou um arquivo vazio.',
      'CMD_FORGE_EMPTY_AI'
    );
  }

  return {
    source,
    provider:
      result.provider || 'groq',
    model:
      result.model ||
      'desconhecido',
    latencyMs:
      result.latencyMs || null,
  };
}


/* ------------------------------------------------------------------ */
/* validação                                                           */
/* ------------------------------------------------------------------ */

function escaped(value) {
  return String(value)
    .replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\$&'
    );
}

function validateSource(
  source,
  {
    name,
    category,
    file,
  }
) {
  const bytes =
    Buffer.byteLength(
      source,
      'utf8'
    );

  if (
    bytes < 80 ||
    bytes > MAX_SOURCE_BYTES
  ) {
    throw publicError(
      `❌ Código gerado com tamanho inválido (${bytes} bytes).`,
      'CMD_FORGE_SIZE'
    );
  }

  if (
    source.includes('\0')
  ) {
    throw publicError(
      '❌ O código contém bytes inválidos.',
      'CMD_FORGE_BINARY'
    );
  }

  if (
    !/\bmodule\.exports\s*=/.test(source)
  ) {
    throw publicError(
      '❌ A IA não retornou module.exports.',
      'CMD_FORGE_EXPORT'
    );
  }

  if (
    !/\bexecute\s*:\s*async\b/.test(source) &&
    !/\bexecute\s*:\s*async\s*\(/.test(source)
  ) {
    throw publicError(
      '❌ O comando gerado não possui execute async.',
      'CMD_FORGE_EXECUTE'
    );
  }

  const exported =
    source.slice(
      Math.max(
        0,
        source.indexOf('module.exports')
      )
    );

  const nameMatch =
    exported.match(
      /\bname\s*:\s*['"]([^'"]+)['"]/
    );

  if (
    !nameMatch ||
    nameMatch[1].toLowerCase() !== name
  ) {
    throw publicError(
      `❌ A IA tentou gerar outro nome. Esperado: ${name}.`,
      'CMD_FORGE_NAME_MISMATCH'
    );
  }

  const categoryMatch =
    exported.match(
      /\bcategory\s*:\s*['"]([^'"]+)['"]/
    );

  if (
    !categoryMatch ||
    categoryMatch[1].toLowerCase() !== category
  ) {
    throw publicError(
      `❌ A IA tentou usar outra categoria. Esperado: ${category}.`,
      'CMD_FORGE_CATEGORY_MISMATCH'
    );
  }

  const commandsMatch =
    exported.match(
      /\bcommands\s*:\s*\[([\s\S]*?)\]/
    );

  if (
    !commandsMatch ||
    !new RegExp(
      `['"]${escaped(name)}['"]`,
      'i'
    ).test(commandsMatch[1])
  ) {
    throw publicError(
      `❌ O array commands precisa conter "${name}".`,
      'CMD_FORGE_TRIGGER'
    );
  }

  const forbidden = [
    {
      re: /\bchild_process\b/i,
      label: 'child_process',
    },
    {
      re: /\bprocess\s*\.\s*(?:exit|kill|env|mainModule)\b/i,
      label: 'process sensível',
    },
    {
      re: /\beval\s*\(/i,
      label: 'eval',
    },
    {
      re: /\bnew\s+Function\s*\(/i,
      label: 'new Function',
    },
    {
      re: /\bimport\s*\(/i,
      label: 'import dinâmico',
    },
  ];

  for (const rule of forbidden) {
    if (rule.re.test(source)) {
      throw publicError(
        `❌ Código rejeitado pela proteção do Forge: ${rule.label}.`,
        'CMD_FORGE_UNSAFE'
      );
    }
  }

  /*
   * Todo require precisa ser literal e relativo.
   * Isso impede a IA de instalar/usar módulos arbitrários.
   */
  const requireCalls =
    [
      ...source.matchAll(
        /\brequire\s*\(([^)]*)\)/g
      ),
    ];

  for (const match of requireCalls) {
    const raw =
      String(match[1] || '').trim();

    const literal =
      raw.match(
        /^['"]([^'"]+)['"]$/
      );

    if (!literal) {
      throw publicError(
        '❌ require dinâmico rejeitado pelo Forge.',
        'CMD_FORGE_DYNAMIC_REQUIRE'
      );
    }

    const spec =
      literal[1];

    /*
     * Built-ins explicitamente permitidos.
     *
     * Exemplo:
     *   require('crypto')
     *
     * Não é dependência npm; faz parte do Node.
     */
    if (SAFE_NODE_BUILTINS.has(spec)) {
      continue;
    }

    /*
     * Todo o resto precisa ser import relativo ao próprio JOKER KJ.
     * Isso continua bloqueando pacotes npm arbitrários.
     */
    if (!spec.startsWith('.')) {
      throw publicError(
        `❌ Dependência externa não permitida no comando gerado: ${spec}`,
        'CMD_FORGE_EXTERNAL_REQUIRE'
      );
    }

    const resolved =
      path.resolve(
        path.dirname(file),
        spec
      );

    const rootPrefix =
      ROOT.endsWith(path.sep)
        ? ROOT
        : ROOT + path.sep;

    if (
      resolved !== ROOT &&
      !resolved.startsWith(rootPrefix)
    ) {
      throw publicError(
        `❌ Import tentou sair da pasta do JOKER KJ: ${spec}`,
        'CMD_FORGE_PATH_ESCAPE'
      );
    }

    const normalized =
      resolved.toLowerCase();

    if (
      normalized.includes(
        `${path.sep}session${path.sep}`
      ) ||
      normalized.endsWith(
        `${path.sep}.env`
      )
    ) {
      throw publicError(
        '❌ O comando tentou acessar dados sensíveis.',
        'CMD_FORGE_SECRET_ACCESS'
      );
    }
  }
}

function syntaxCheck(file) {
  const result =
    spawnSync(
      process.execPath,
      ['--check', file],
      {
        encoding: 'utf8',
        timeout: 10000,
      }
    );

  if (
    result.error ||
    result.status !== 0
  ) {
    const detail =
      String(
        result.stderr ||
        result.stdout ||
        (result.error &&
          result.error.message) ||
        ''
      )
        .trim()
        .slice(0, 1500);

    throw publicError(
      `❌ O JavaScript gerado não passou no node --check.${detail ? `\n${detail}` : ''}`,
      'CMD_FORGE_SYNTAX'
    );
  }
}


/* ------------------------------------------------------------------ */
/* backup/history                                                      */
/* ------------------------------------------------------------------ */

function timestamp() {
  return new Date()
    .toISOString()
    .replace(/[:.]/g, '-');
}

function historyDir(name) {
  return path.join(
    HISTORY_ROOT,
    name
  );
}

function backupExisting(
  name,
  file,
  tag = 'backup'
) {
  if (!fs.existsSync(file)) {
    return null;
  }

  const dir =
    historyDir(name);

  fs.mkdirSync(
    dir,
    { recursive: true }
  );

  const dest =
    path.join(
      dir,
      `${timestamp()}-${tag}-${crypto.randomBytes(2).toString('hex')}.js`
    );

  fs.copyFileSync(
    file,
    dest
  );

  return dest;
}

function history(name) {
  const dir =
    historyDir(name);

  if (!fs.existsSync(dir)) {
    return [];
  }

  return fs
    .readdirSync(dir)
    .filter(
      (f) => f.endsWith('.js')
    )
    .sort()
    .reverse()
    .map(
      (f) =>
        path.join(dir, f)
    );
}


/* ------------------------------------------------------------------ */
/* reload                                                              */
/* ------------------------------------------------------------------ */

function reloadAndVerify(
  name,
  category
) {
  loader.loadCommands(true);

  const loaded =
    registry.getCommand(name);

  if (
    loaded &&
    loaded.category === category
  ) {
    return loaded;
  }

  const skipped =
    registry
      .skippedCommands()
      .filter(
        (item) =>
          item.name === name
      );

  const reason =
    skipped.length
      ? skipped
          .map((x) => x.reason)
          .join('; ')
      : 'comando não apareceu no registry';

  throw publicError(
    `❌ O arquivo foi gerado, mas não pôde ser ativado: ${reason}.`,
    'CMD_FORGE_LOAD_FAILED'
  );
}


/* ------------------------------------------------------------------ */
/* ativação transacional                                               */
/* ------------------------------------------------------------------ */

function restoreActivation(
  file,
  backup
) {
  try {
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  } catch (_) {}

  if (
    backup &&
    fs.existsSync(backup)
  ) {
    try {
      fs.copyFileSync(
        backup,
        file
      );
    } catch (_) {}
  }

  try {
    loader.loadCommands(true);
  } catch (_) {}
}

function activateSource({
  name,
  category,
  source,
  tag,
}) {
  const file =
    commandFile(
      category,
      name
    );

  fs.mkdirSync(
    path.dirname(file),
    { recursive: true }
  );

  const candidate =
    path.join(
      path.dirname(file),
      `.cmdforge-${name}-${process.pid}-${Date.now()}.js`
    );

  fs.writeFileSync(
    candidate,
    source.trim() + '\n',
    'utf8'
  );

  let backup = null;

  try {
    validateSource(
      source,
      {
        name,
        category,
        file,
      }
    );

    syntaxCheck(candidate);

    backup =
      backupExisting(
        name,
        file,
        tag
      );

    if (
      fs.existsSync(file)
    ) {
      fs.unlinkSync(file);
    }

    fs.renameSync(
      candidate,
      file
    );

    reloadAndVerify(
      name,
      category
    );

    return {
      file,
      backup,
    };
  } catch (err) {
    try {
      if (
        fs.existsSync(candidate)
      ) {
        fs.unlinkSync(candidate);
      }
    } catch (_) {}

    /*
     * Só restauramos se chegamos a substituir o arquivo.
     */
    if (
      backup ||
      fs.existsSync(file)
    ) {
      restoreActivation(
        file,
        backup
      );
    }

    throw err;
  } finally {
    try {
      if (
        fs.existsSync(candidate)
      ) {
        fs.unlinkSync(candidate);
      }
    } catch (_) {}
  }
}


/* ------------------------------------------------------------------ */
/* add                                                                 */
/* ------------------------------------------------------------------ */

async function add({
  category: rawCategory,
  name: rawName,
  request,
  actor,
}) {
  return serialized(async () => {
    const category =
      normalizeCategory(rawCategory);

    const name =
      normalizeName(rawName);

    const description =
      String(request || '').trim();

    if (!description) {
      throw publicError(
        '❌ Descreva o que o novo comando deve fazer.',
        'CMD_FORGE_EMPTY_REQUEST'
      );
    }

    const existing =
      registry.getCanonicalName(name);

    if (existing) {
      throw publicError(
        `❌ *${name}* já existe no JOKER KJ como comando/alias de *${existing}*.\nUse ${CONFIG.bot.prefix}attcmd somente em comandos criados pelo Forge.`,
        'CMD_FORGE_COLLISION'
      );
    }

    const file =
      commandFile(
        category,
        name
      );

    if (fs.existsSync(file)) {
      throw publicError(
        `❌ Já existe um arquivo chamado commands/${category}/${name}.js. Não vou sobrescrever.`,
        'CMD_FORGE_FILE_COLLISION'
      );
    }

    const manifest =
      readManifest();

    if (
      manifest.commands[name] &&
      !manifest.commands[name].deleted
    ) {
      throw publicError(
        `❌ ${name} já está registrado no Command Forge.`,
        'CMD_FORGE_ALREADY_MANAGED'
      );
    }

    const examples =
      selectExamples(
        category,
        name,
        description
      );

    markPending(
      name,
      {
        type: 'create',
        category,
      }
    );

    let generated;

    try {
      generated =
        await generateSource({
          operation: 'create',
          category,
          name,
          request: description,
          examples,
          actor,
        });
    } finally {
      clearPending(name);
    }

    const activated =
      activateSource({
        name,
        category,
        source: generated.source,
        tag: 'before-add',
      });

    const now =
      new Date().toISOString();

    manifest.commands[name] = {
      name,
      category,
      file:
        relative(activated.file),
      createdAt:
        now,
      updatedAt:
        now,
      version:
        1,
      deleted:
        false,
      provider:
        generated.provider,
      model:
        generated.model,
      promptHash:
        crypto
          .createHash('sha256')
          .update(description)
          .digest('hex')
          .slice(0, 16),
    };

    try {
      saveManifest(manifest);
    } catch (err) {
      restoreActivation(
        activated.file,
        activated.backup
      );

      throw publicError(
        `❌ O comando passou nos testes, mas o manifesto não pôde ser salvo: ${err.message}`,
        'CMD_FORGE_MANIFEST_SAVE'
      );
    }

    logger.info(
      {
        name,
        category,
        model: generated.model,
      },
      'comando gerado e ativado'
    );

    return {
      name,
      category,
      file: activated.file,
      provider: generated.provider,
      model: generated.model,
      latencyMs: generated.latencyMs,
      examples:
        examples.map(
          (x) => relative(x.file)
        ),
      version: 1,
    };
  });
}


/* ------------------------------------------------------------------ */
/* update                                                              */
/* ------------------------------------------------------------------ */

async function update({
  name: rawName,
  request,
  actor,
}) {
  return serialized(async () => {
    const name =
      normalizeName(rawName);

    const description =
      String(request || '').trim();

    if (!description) {
      throw publicError(
        '❌ Descreva o que deve ser alterado.',
        'CMD_FORGE_EMPTY_UPDATE'
      );
    }

    const manifest =
      readManifest();

    const record =
      manifest.commands[name];

    if (!record) {
      throw publicError(
        `❌ ${name} não foi criado pelo Command Forge.`,
        'CMD_FORGE_NOT_MANAGED'
      );
    }

    if (record.deleted) {
      throw publicError(
        `❌ ${name} está removido. Use rollbackcmd ${name} primeiro.`,
        'CMD_FORGE_DELETED'
      );
    }

    const category =
      normalizeCategory(
        record.category
      );

    const file =
      path.join(
        ROOT,
        record.file
      );

    if (!fs.existsSync(file)) {
      throw publicError(
        `❌ O arquivo de ${name} não existe mais.`,
        'CMD_FORGE_FILE_MISSING'
      );
    }

    const currentSource =
      fs.readFileSync(
        file,
        'utf8'
      );

    const examples =
      selectExamples(
        category,
        name,
        description,
        file
      );

    markPending(
      name,
      {
        type: 'update',
        category,
      }
    );

    let generated;

    try {
      generated =
        await generateSource({
          operation: 'update',
          category,
          name,
          request: description,
          examples,
          currentSource,
          actor,
        });
    } finally {
      clearPending(name);
    }

    const activated =
      activateSource({
        name,
        category,
        source: generated.source,
        tag:
          `v${Number(record.version || 1)}`,
      });

    const previous =
      { ...record };

    record.updatedAt =
      new Date().toISOString();

    record.version =
      Number(record.version || 1) + 1;

    record.deleted =
      false;

    record.provider =
      generated.provider;

    record.model =
      generated.model;

    record.promptHash =
      crypto
        .createHash('sha256')
        .update(description)
        .digest('hex')
        .slice(0, 16);

    try {
      saveManifest(manifest);
    } catch (err) {
      manifest.commands[name] =
        previous;

      restoreActivation(
        activated.file,
        activated.backup
      );

      throw publicError(
        `❌ Atualização revertida porque o manifesto não pôde ser salvo: ${err.message}`,
        'CMD_FORGE_MANIFEST_SAVE'
      );
    }

    return {
      name,
      category,
      file: activated.file,
      provider: generated.provider,
      model: generated.model,
      latencyMs: generated.latencyMs,
      examples:
        examples.map(
          (x) => relative(x.file)
        ),
      version:
        record.version,
    };
  });
}


/* ------------------------------------------------------------------ */
/* remove                                                              */
/* ------------------------------------------------------------------ */

async function remove(rawName) {
  return serialized(async () => {
    const name =
      normalizeName(rawName);

    const manifest =
      readManifest();

    const record =
      manifest.commands[name];

    if (!record) {
      throw publicError(
        `❌ ${name} não foi criado pelo Command Forge.`,
        'CMD_FORGE_NOT_MANAGED'
      );
    }

    if (record.deleted) {
      throw publicError(
        `⚠️ ${name} já está removido.`,
        'CMD_FORGE_ALREADY_DELETED'
      );
    }

    const file =
      path.join(
        ROOT,
        record.file
      );

    if (!fs.existsSync(file)) {
      throw publicError(
        `❌ Arquivo não encontrado: ${record.file}`,
        'CMD_FORGE_FILE_MISSING'
      );
    }

    const backup =
      backupExisting(
        name,
        file,
        `delete-v${record.version || 1}`
      );

    fs.unlinkSync(file);

    try {
      loader.loadCommands(true);
    } catch (err) {
      fs.copyFileSync(
        backup,
        file
      );

      loader.loadCommands(true);

      throw err;
    }

    const previous =
      { ...record };

    record.deleted =
      true;

    record.deletedAt =
      new Date().toISOString();

    try {
      saveManifest(manifest);
    } catch (err) {
      manifest.commands[name] =
        previous;

      fs.copyFileSync(
        backup,
        file
      );

      loader.loadCommands(true);

      throw publicError(
        '❌ Exclusão revertida porque o manifesto não pôde ser salvo.',
        'CMD_FORGE_MANIFEST_SAVE'
      );
    }

    return {
      name,
      category:
        record.category,
      backup,
    };
  });
}


/* ------------------------------------------------------------------ */
/* rollback                                                            */
/* ------------------------------------------------------------------ */

async function rollback(rawName) {
  return serialized(async () => {
    const name =
      normalizeName(rawName);

    const manifest =
      readManifest();

    const record =
      manifest.commands[name];

    if (!record) {
      throw publicError(
        `❌ ${name} não foi criado pelo Command Forge.`,
        'CMD_FORGE_NOT_MANAGED'
      );
    }

    const versions =
      history(name);

    if (!versions.length) {
      throw publicError(
        `❌ Não há versão anterior de ${name}.`,
        'CMD_FORGE_NO_HISTORY'
      );
    }

    /*
     * Escolhe a versão que existia ANTES deste rollback.
     * activateSource fará outro backup da versão atual.
     */
    const selected =
      versions[0];

    const source =
      fs.readFileSync(
        selected,
        'utf8'
      );

    const activated =
      activateSource({
        name,
        category:
          record.category,
        source,
        tag:
          `before-rollback-v${record.version || 1}`,
      });

    record.deleted =
      false;

    delete record.deletedAt;

    record.updatedAt =
      new Date().toISOString();

    record.version =
      Number(record.version || 1) + 1;

    saveManifest(manifest);

    return {
      name,
      category:
        record.category,
      file:
        activated.file,
      restoredFrom:
        selected,
      version:
        record.version,
    };
  });
}


/* ------------------------------------------------------------------ */
/* inspect/list                                                        */
/* ------------------------------------------------------------------ */

function inspect(rawName) {
  const name =
    normalizeName(rawName);

  const manifest =
    readManifest();

  const record =
    manifest.commands[name];

  if (!record) {
    throw publicError(
      `❌ ${name} não foi criado pelo Command Forge.`,
      'CMD_FORGE_NOT_MANAGED'
    );
  }

  const file =
    path.join(
      ROOT,
      record.file
    );

  return {
    ...record,
    absoluteFile:
      file,
    exists:
      fs.existsSync(file),
    history:
      history(name),
  };
}

function list() {
  const manifest =
    readManifest();

  return Object
    .values(manifest.commands)
    .sort(
      (a, b) =>
        String(a.name)
          .localeCompare(String(b.name))
    );
}


module.exports = {
  categories,
  normalizeName,
  normalizeCategory,
  add,
  update,
  remove,
  rollback,
  inspect,
  list,
  pendingStatus,
};
