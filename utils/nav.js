'use strict';

const CONFIG =
  require('../config');

const logger =
  require('./logger')
    .child('nav');

const buttonHandler =
  require('../handlers/buttonHandler');

const numberFallback =
  require('./numberFallback');

const menuImage =
  require('./menuImage');

const interactive =
  require('./interactive');

const settings =
  require('../database/settings');

let luaMenuSkin = null;
let menuJoinLabel = null;

try {
  luaMenuSkin =
    require('./luaMenuSkin');
} catch (_) {}

try {
  menuJoinLabel =
    require('./menuJoinLabel');
} catch (_) {}

const builders =
  new Map();

const stack =
  new Map();

const registeredActions =
  new Set();

const NAV_IDS = {
  back:
    'lua_nav_back',

  home:
    'lua_nav_home',

  close:
    'lua_nav_close',

  next:
    'lua_nav_next',

  prev:
    'lua_nav_prev',
};

let navRegistered =
  false;

/* ============================================================
 * HELPERS
 * ========================================================== */

function registerScreen(
  id,
  builder
) {
  builders.set(
    String(id),
    builder
  );
}

function screenId(
  screen,
  action
) {
  return (
    'lua_nav_' +
    String(screen) +
    '_' +
    String(action)
      .replace(
        /[^a-z0-9_]+/gi,
        '_'
      )
      .slice(
        0,
        32
      )
  );
}

function buttonMode() {
  const mode =
    String(
      settings.get(
        'buttons_mode',
        'new'
      ) ||
      'new'
    )
      .trim()
      .toLowerCase();

  return (
    mode === 'legacy'
      ? 'legacy'
      : 'new'
  );
}

function applyJoinLabel(
  text
) {
  if (
    menuJoinLabel &&
    typeof menuJoinLabel.apply ===
      'function'
  ) {
    try {
      return menuJoinLabel.apply(
        text
      );
    } catch (_) {}
  }

  return String(
    text || ''
  );
}

function ensureNavRegistered() {
  if (navRegistered) {
    return;
  }

  navRegistered =
    true;

  /*
   * Mantém os IDs antigos funcionando
   * caso alguém toque em mensagem velha.
   *
   * ELES NÃO APARECEM MAIS
   * nos menus novos.
   */

  buttonHandler.register(
    NAV_IDS.back,
    ctx =>
      goBack(ctx)
  );

  buttonHandler.register(
    NAV_IDS.home,
    ctx =>
      require('./buttons')
        .sendMainMenu(
          ctx
        )
  );

  buttonHandler.register(
    NAV_IDS.close,
    ctx =>
      ctx.reply(
        '✅ Menu fechado.'
      )
  );

  /*
   * Mensagem antiga que ainda possua
   * paginação simplesmente recarrega
   * a tela atual inteira.
   */
  buttonHandler.register(
    NAV_IDS.next,
    async ctx => {
      const cur =
        current(ctx);

      if (cur) {
        await render(
          ctx,
          cur
        );
      }
    }
  );

  buttonHandler.register(
    NAV_IDS.prev,
    async ctx => {
      const cur =
        current(ctx);

      if (cur) {
        await render(
          ctx,
          cur
        );
      }
    }
  );
}

function current(ctx) {
  const items =
    stack.get(
      ctx.remoteJid
    ) ||
    [];

  return (
    items.length
      ? items[
          items.length - 1
        ]
      : null
  );
}

function push(
  ctx,
  id
) {
  const items =
    stack.get(
      ctx.remoteJid
    ) ||
    [];

  if (
    items.length &&
    items[
      items.length - 1
    ].id === id
  ) {
    return;
  }

  items.push({
    id,
  });

  stack.set(
    ctx.remoteJid,
    items.slice(
      -10
    )
  );
}

function pop(ctx) {
  const items =
    stack.get(
      ctx.remoteJid
    ) ||
    [];

  items.pop();

  stack.set(
    ctx.remoteJid,
    items
  );

  return (
    items.length
      ? items[
          items.length - 1
        ]
      : null
  );
}

function registerAction(
  screen,
  button
) {
  if (
    !button ||
    !button.id
  ) {
    return null;
  }

  const id =
    screenId(
      screen,
      button.id
    );

  if (
    !registeredActions.has(
      id
    )
  ) {
    registeredActions.add(
      id
    );

    if (
      typeof button.run ===
      'function'
    ) {
      buttonHandler.register(
        id,
        ctx =>
          Promise.resolve(
            button.run(
              ctx
            )
          ).catch(
            err => {
              logger.warn(
                {
                  err:
                    err?.message,
                  id,
                },
                'erro em ação do menu'
              );
            }
          )
      );
    }
  }

  return id;
}

function normalizeRow(
  screen,
  row
) {
  const id =
    registerAction(
      screen,
      row
    );

  if (!id) {
    return null;
  }

  return {
    id,

    header:
      String(
        row.header ||
        ''
      ),

    title:
      String(
        row.title ||
        row.text ||
        'Opção'
      ),

    description:
      row.description
        ? String(
            row.description
          )
        : undefined,

    run:
      row.run,
  };
}

/*
 * Se a tela já possui:
 *
 * sections: [
 *   { title, rows }
 * ]
 *
 * preserva.
 *
 * Caso contrário, transforma os buttons
 * em UMA seção única.
 */
function buildSections(
  id,
  screen
) {
  if (
    Array.isArray(
      screen.sections
    ) &&
    screen.sections.length
  ) {
    return screen.sections
      .map(
        section => ({
          title:
            String(
              section.title ||
              screen.listTitle ||
              screen.title ||
              CONFIG.bot.name
            ),

          rows:
            (
              Array.isArray(
                section.rows
              )
                ? section.rows
                : []
            )
              .map(
                row =>
                  normalizeRow(
                    id,
                    row
                  )
              )
              .filter(
                Boolean
              ),
        })
      )
      .filter(
        section =>
          section.rows.length
      );
  }

  const buttons =
    (
      Array.isArray(
        screen.buttons
      )
        ? screen.buttons
        : []
    )
      .filter(
        Boolean
      );

  return [
    {
      title:
        String(
          screen.listTitle ||
          screen.title ||
          CONFIG.bot.name
        ),

      rows:
        buttons
          .map(
            row =>
              normalizeRow(
                id,
                row
              )
          )
          .filter(
            Boolean
          ),
    },
  ];
}

/* ============================================================
 * ABRIR TELA
 * ========================================================== */

async function openScreen(
  ctx,
  id
) {
  ensureNavRegistered();

  id =
    String(id);

  if (
    !builders.has(
      id
    )
  ) {
    logger.warn(
      {
        id,
      },
      'tela não registrada'
    );

    await ctx.reply(
      '⚠️ Menu indisponível.'
    );

    return false;
  }

  push(
    ctx,
    id
  );

  return render(
    ctx,
    {
      id,
    }
  );
}

/* ============================================================
 * LEGACY
 *
 * Legacy possui limite técnico pequeno.
 *
 * Para respeitar "SEM PÁGINAS":
 * se houver mais de 3 opções,
 * usa UMA mensagem textual numerada.
 * ========================================================== */

async function renderLegacy(
  ctx,
  screen,
  sections
) {
  const flat =
    sections.flatMap(
      section =>
        section.rows
    );

  if (
    flat.length <= 3
  ) {
    const ok =
      await interactive.sendButtons(
        ctx.socket,
        ctx.remoteJid,
        {
          text:
            applyJoinLabel(
              screen.body ||
              screen.title ||
              CONFIG.bot.name
            ),

          footer:
            screen.footer ||
            CONFIG.bot.name,

          headerType:
            1,

          headerText:
            screen.title ||
            CONFIG.bot.name,

          buttons:
            flat.map(
              row => ({
                id:
                  row.id,

                label:
                  row.header ||
                  row.title,
              })
            ),

          quoted:
            ctx.message,
        }
      );

    if (ok) {
      return true;
    }
  }

  return fallbackText(
    ctx,
    screen,
    sections
  );
}

/* ============================================================
 * RENDER NOVO / LISTA
 *
 * SEM PAGINAÇÃO.
 * ========================================================== */

async function render(
  ctx,
  entry
) {
  const id =
    String(
      entry.id
    );

  const builder =
    builders.get(
      id
    );

  if (!builder) {
    return false;
  }

  let screen;

  try {
    screen =
      builder(
        ctx
      ) ||
      {};

    if (
      luaMenuSkin &&
      typeof luaMenuSkin.screen ===
        'function'
    ) {
      screen =
        luaMenuSkin.screen(
          id,
          screen,
          ctx
        ) ||
        screen;
    }
  } catch (err) {
    logger.error(
      {
        id,
        err:
          err?.message,
      },
      'erro ao montar tela'
    );

    await ctx.reply(
      '⚠️ Erro ao montar o menu.'
    );

    return false;
  }

  const sections =
    buildSections(
      id,
      screen
    );

  if (
    buttonMode() ===
    'legacy'
  ) {
    return renderLegacy(
      ctx,
      screen,
      sections
    );
  }

  return sendNewList(
    ctx,
    screen,
    sections
  );
}

/* ============================================================
 * NATIVE FLOW
 * ========================================================== */

async function sendNewList(
  ctx,
  screen,
  sections
) {
  const title =
    String(
      screen.selectTitle ||
      screen.listTitle ||
      screen.title ||
      CONFIG.bot.name
    );

  const body =
    applyJoinLabel(
      screen.body ||
      ''
    );

  const footer =
    screen.footer ||
    `${CONFIG.bot.name} • ${settings.effectivePrefix()}`;

  /*
   * Força imagem também nas categorias
   * sem imagem própria.
   *
   * Isso prioriza o Native Flow
   * igual ao print que você mostrou.
   */
  const imageRef =
    screen.image ||
    'main';

  const img =
    typeof imageRef ===
      'string' &&
    imageRef.includes('/')
      ? imageRef
      : menuImage.resolve(
          imageRef
        );

  let ok =
    false;

  if (img) {
    ok =
      await interactive.sendListWithImage(
        ctx.socket,
        ctx.remoteJid,
        {
          title,

          text:
            body,

          footer,

          sections,

          image:
            img,

          quoted:
            ctx.message,
        }
      );
  }

  /*
   * Caso não tenha imagem ou o Native Flow
   * com mídia não seja aceito.
   *
   * Continua tentando a lista normal,
   * MAS NÃO cria páginas.
   */
  if (!ok) {
    ok =
      await interactive.sendList(
        ctx.socket,
        ctx.remoteJid,
        {
          title,

          text:
            body,

          footer,

          buttonText:
            screen.buttonText ||
            '🃏 Abrir',

          sections,

          quoted:
            ctx.message,
        }
      );
  }

  if (ok) {
    return true;
  }

  /*
   * Último fallback:
   * UMA mensagem.
   * Continua sem páginas.
   */
  return fallbackText(
    ctx,
    screen,
    sections
  );
}

/* ============================================================
 * FALLBACK ÚNICO
 * ========================================================== */

async function fallbackText(
  ctx,
  screen,
  sections
) {
  const actions =
    [];

  const lines =
    [];

  for (
    const section
    of sections
  ) {
    lines.push(
      '',
      `*${section.title}*`,
      '────────────────'
    );

    for (
      const row
      of section.rows
    ) {
      const num =
        actions.length + 1;

      actions.push({
        num,

        label:
          row.header ||
          row.title,

        run:
          row.run ||
          null,
      });

      lines.push(
        `${num}. ${
          row.header ||
          row.title
        }`
      );

      if (
        row.description
      ) {
        lines.push(
          `   ${
            row.description
          }`
        );
      }
    }
  }

  numberFallback.setNumberMenu(
    ctx.remoteJid,
    actions
  );

  const fallbackTextValue =
    [
      `*${screen.title || CONFIG.bot.name}*`,

      screen.body
        ? applyJoinLabel(
            screen.body
          )
        : '',

      ...lines,

      '',
      '_Responda com o número._',
    ]
      .filter(
        value =>
          value !==
          ''
      )
      .join('\n');

  /*
   * Se uma lista Native Flow muito grande
   * for recusada pelo WhatsApp,
   * preserva TODAS as opções no fallback.
   */
  const maxChars =
    3400;

  const chunks =
    [];

  let current =
    '';

  for (
    const line
    of fallbackTextValue.split(
      '\n'
    )
  ) {
    const candidate =
      current
        ? `${current}\n${line}`
        : line;

    if (
      candidate.length >
        maxChars &&
      current
    ) {
      chunks.push(
        current
      );

      current =
        line;
    } else {
      current =
        candidate;
    }
  }

  if (current) {
    chunks.push(
      current
    );
  }

  for (
    const chunk
    of chunks
  ) {
    await ctx.reply(
      chunk
    );
  }

  return false;
}

/* ============================================================
 * COMPATIBILIDADE
 * ========================================================== */

async function goBack(
  ctx
) {
  const previous =
    pop(
      ctx
    );

  if (
    previous
  ) {
    return render(
      ctx,
      previous
    );
  }

  return require('./buttons')
    .sendMainMenu(
      ctx
    );
}

function clearStack(
  chatId
) {
  stack.delete(
    chatId
  );
}

async function sendButtons(
  ctx,
  {
    title,
    body,
    footer,
    buttons,
    buttonText,
  }
) {
  const rows =
    (
      buttons ||
      []
    )
      .filter(
        Boolean
      )
      .map(
        button => ({
          id:
            button.id,

          header:
            button.header ||
            '',

          title:
            button.title ||
            button.text,

          description:
            button.description,
        })
      );

  return interactive.sendList(
    ctx.socket,
    ctx.remoteJid,
    {
      title:
        title ||
        CONFIG.bot.name,

      text:
        body,

      footer:
        footer ||
        CONFIG.bot.name,

      buttonText:
        buttonText ||
        '🃏 Abrir',

      sections: [
        {
          title:
            title ||
            CONFIG.bot.name,

          rows,
        },
      ],

      quoted:
        ctx.message,
    }
  );
}

module.exports = {
  registerScreen,
  openScreen,
  render,
  goBack,
  clearStack,
  NAV_IDS,
  screenId,
  sendButtons,
};
