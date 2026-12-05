'use strict';

const CONFIG =
  require('../config');

const settings =
  require('../database/settings');

const MENUS =
  require('../menus');

const joker =
  require('./jokerVoice');

const TITLES = {
  general: '𝙂𝙀𝙍𝘼𝙇',
  owner: '𝘿𝙊𝙉𝙊',
  admin: '𝘼𝘿𝙈𝙄𝙉𝙄𝙎𝙏𝙍𝘼ÇÃ𝙊',
  members: '𝙈𝙀𝙈𝘽𝙍𝙊𝙎',
  downloads: '𝘿𝙊𝙒𝙉𝙇𝙊𝘼𝘿𝙎',
  stickers: '𝙁𝙄𝙂𝙐𝙍𝙄𝙉𝙃𝘼𝙎',
  games: '𝙂𝘼𝙈𝙀𝙎',
  rpg: '𝙍𝙋𝙂',
  life: '𝕵𝕺𝕶𝕰𝕽 𝕷𝕴𝕱𝕰',
  anime: '𝘼𝙉𝙄𝙈𝙀𝙎',
  ai: '𝕸𝕰𝕹𝕿𝕰 𝕵𝕺𝕶𝕰𝕽',
  fun: '𝘽𝙍𝙄𝙉𝘾𝘼𝘿𝙀𝙄𝙍𝘼𝙎',
  utility: '𝙐𝙏𝙄𝙇𝙄𝘿𝘼𝘿𝙀𝙎',
  settings: '𝘾𝙊𝙉𝙁𝙄𝙂𝙐𝙍𝘼ÇÕ𝙀𝙎',
  rankings: '𝙍𝘼𝙉𝙆𝙄𝙉𝙂𝙎',
};

function title(
  category,
  fallback = ''
) {
  return (
    TITLES[
      String(
        category ||
        ''
      ).toLowerCase()
    ] ||
    String(
      fallback ||
      category ||
      'MENU'
    ).toUpperCase()
  );
}

function clean(value) {
  return String(value || '')
    .replace(
      /[\r\n\t]+/g,
      ' '
    )
    .trim();
}

function userName(ctx) {
  try {
    const {
      displayName,
    } =
      require(
        '../engine/interactionEngine'
      );

    const value =
      clean(
        displayName(
          ctx.sender
        )
      );

    if (value) {
      return value;
    }
  } catch (_) {}

  const push =
    clean(
      ctx.pushName ||
      ctx.senderName ||
      ctx.name
    );

  if (push) {
    return push;
  }

  const digits =
    String(
      ctx.sender ||
      ''
    )
      .split('@')[0]
      .split(':')[0];

  return (
    digits
      ? `@${digits}`
      : 'Usuário'
  );
}

function isVip(ctx) {
  if (
    ctx &&
    ctx.isOwner
  ) {
    return true;
  }

  try {
    return !!require(
      './vipAccess'
    ).isVip(ctx);
  } catch (_) {
    return false;
  }
}

function cargo(ctx) {
  if (ctx.isOwner) {
    return 'Dono';
  }

  if (ctx.isAdmin) {
    return 'Administrador';
  }

  if (isVip(ctx)) {
    return 'VIP';
  }

  return 'Membro';
}

function library() {
  const engine =
    String(
      process.env.WHATSAPP_ENGINE ||
      ''
    ).trim();

  return (
    engine
      ? engine.toUpperCase()
      : 'JOKER KJ Engine'
  );
}

function section(
  name,
  lines = []
) {
  const suits = ['♠', '♦', '♣', '♥', '🃏'];

  return [
    `╭━━〔 🃏 ${name} 〕━━╮`,

    ...lines.map(
      (line, index) =>
        `┃ ${suits[index % suits.length]} 〢 ${line}`
    ),

    '╰━━━━━━━━━━━━━━━━━━╯',
  ].join('\n');
}

function renderWelcome(ctx) {
  const prefix = settings.effectivePrefix();

  return [
    joker.header('🃏  𝙈𝙀𝙉𝙐  𝙋𝙍𝙄𝙉𝘾𝙄𝙋𝘼𝙇'),
    '',
    joker.panel('𝙋𝙀𝙍𝙁𝙄𝙇', [
      `Bot: ${CONFIG.bot.name}`,
      `Usuário: ${userName(ctx)}`,
      `Cargo: ${cargo(ctx)}`,
      `Prefixo: ${prefix}`,
      `Versão: ${CONFIG.bot.version}`,
    ]),
    '',
    joker.LAUGH,
    joker.SUITS,
  ].join('\n');
}

function primary(cmd) {
  return (
    (
      Array.isArray(
        cmd &&
        cmd.commands
      ) &&
      cmd.commands[0]
    ) ||
    (
      cmd &&
      cmd.name
    ) ||
    ''
  );
}

function aliases(
  cmd,
  prefix = ''
) {
  const main =
    String(
      primary(cmd)
    ).toLowerCase();

  const seen =
    new Set();

  const values = [
    ...(
      Array.isArray(
        cmd &&
        cmd.commands
      )
        ? cmd.commands
        : []
    ),

    ...(
      Array.isArray(
        cmd &&
        cmd.aliases
      )
        ? cmd.aliases
        : []
    ),
  ];

  return values
    .map(
      x =>
        String(x || '')
          .trim()
    )
    .filter(Boolean)
    .filter(
      x => {
        const key =
          x.toLowerCase();

        if (
          key === main ||
          seen.has(key)
        ) {
          return false;
        }

        seen.add(key);
        return true;
      }
    )
    .map(
      x =>
        `${prefix}${x}`
    );
}

function aliasText(
  cmd,
  prefix = ''
) {
  return aliases(
    cmd,
    prefix
  ).join(', ');
}

function commandLines(
  cmd,
  prefix
) {
  const name =
    primary(cmd);

  if (!name) {
    return [];
  }

  const lines = [
    `${prefix}${name}`,
  ];

  const list =
    aliases(
      cmd,
      prefix
    );

  if (list.length) {
    lines.push(
      `   ↳ Alias: ${list.join(', ')}`
    );
  }

  return lines;
}

function orderedCategories(cats) {
  const map =
    cats instanceof Map
      ? cats
      : new Map(
          cats ||
          []
        );

  const out = [];
  const used =
    new Set();

  for (
    const menu
    of MENUS
  ) {
    if (!map.has(menu.id)) {
      continue;
    }

    out.push([
      menu.id,
      map.get(menu.id),
      menu.title,
    ]);

    used.add(menu.id);
  }

  for (
    const [
      category,
      commands,
    ]
    of map.entries()
  ) {
    if (
      used.has(category)
    ) {
      continue;
    }

    out.push([
      category,
      commands,
      category,
    ]);
  }

  return out;
}

/*
 * MENU DE BOTÕES:
 * NÃO repete as categorias no corpo.
 * Elas já aparecem na lista interativa.
 */
function renderInteractiveMain(ctx) {
  const prefix =
    settings.effectivePrefix();

  return [
    renderWelcome(ctx),

    section(
      '𓆩ꨄ𓆪 𝙈𝙀𝙉𝙐 𝙄𝙉𝙏𝙀𝙍𝘼𝙏𝙄𝙑𝙊 𓆩ꨄ𓆪',
      [
        'Escolha uma categoria abaixo.',
        `Menu texto: ${prefix}menutexto`,
        `Todos comandos: ${prefix}menucompleto`,
      ]
    ),
  ].join('\n');
}

function renderInteractiveCategory(
  ctx,
  categoryTitle,
  category,
  count
) {
  const prefix =
    settings.effectivePrefix();

  return section(
    title(
      category,
      categoryTitle
    ),
    [
      `${count} comando(s) disponível(is).`,
      'Escolha o comando na lista.',
      `Menu principal: ${prefix}menu`,
    ]
  );
}

/*
 * TEXTO:
 * SÓ comandos.
 * Nada de [1], [2], "digite um número".
 */
function renderCategoryText(
  ctx,
  category,
  categoryTitle,
  cmds
) {
  const prefix =
    settings.effectivePrefix();

  const lines = [];

  for (
    const cmd
    of cmds || []
  ) {
    lines.push(
      ...commandLines(
        cmd,
        prefix
      )
    );
  }

  return [
    renderWelcome(ctx),

    section(
      title(
        category,
        categoryTitle
      ),
      lines
    ),
  ].join('\n');
}

function renderFullList(
  ctx,
  cats,
  total
) {
  const prefix =
    settings.effectivePrefix();

  const blocks = [
    renderWelcome(ctx),
  ];

  for (
    const [
      category,
      commands,
      label,
    ]
    of orderedCategories(cats)
  ) {
    const visible =
      (commands || [])
        .filter(
          cmd =>
            cmd &&
            !cmd.hidden
        );

    if (!visible.length) {
      continue;
    }

    const lines = [];

    for (
      const cmd
      of visible
    ) {
      lines.push(
        ...commandLines(
          cmd,
          prefix
        )
      );
    }

    blocks.push(
      section(
        title(
          category,
          label
        ),
        lines
      )
    );
  }

  blocks.push(
    section(
      '𝙄𝙉𝙁𝙊',
      [
        `Total: ${total} comandos`,
        `Ajuda: ${prefix}help <comando>`,
        `Botões: ${prefix}menubotao`,
      ]
    )
  );

  return blocks.join('\n\n');
}

function renderMainText(
  ctx,
  cats,
  total
) {
  return renderFullList(
    ctx,
    cats,
    total
  );
}

module.exports = {
  renderWelcome,
  section,
  title,

  primary,
  aliases,
  aliasText,

  renderInteractiveMain,
  renderInteractiveCategory,

  renderCategoryText,
  renderFullList,
  renderMainText,
};
