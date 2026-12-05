'use strict';

const CONFIG =
  require('../config');

const settings =
  require('../database/settings');

let vipAccess = null;
let displayName = null;

try {
  vipAccess =
    require('./vipAccess');
} catch (_) {}

try {
  ({
    displayName,
  } =
    require('../engine/interactionEngine'));
} catch (_) {}

function botName() {
  return String(
    CONFIG.bot?.name ||
    'Joker KJ'
  );
}

function botVersion() {
  return String(
    CONFIG.bot?.version ||
    '1.0.0'
  );
}

function prefix(ctx) {
  try {
    return settings.effectivePrefix();
  } catch (_) {
    return String(
      ctx?.prefix ||
      '&'
    );
  }
}

function userName(ctx) {
  try {
    if (
      typeof displayName ===
      'function'
    ) {
      const name =
        displayName(
          ctx.sender
        );

      if (name) {
        return String(name);
      }
    }
  } catch (_) {}

  const id =
    String(
      ctx?.sender ||
      ''
    ).split('@')[0];

  return (
    id
      ? `+${id}`
      : 'Usuário'
  );
}

function vip(ctx) {
  try {
    if (
      vipAccess &&
      typeof vipAccess.isVip ===
        'function'
    ) {
      return !!vipAccess.isVip(
        ctx
      );
    }
  } catch (_) {}

  return !!(
    ctx?.isVip ||
    ctx?.isOwner
  );
}

function role(ctx) {
  if (ctx?.isOwner) {
    return 'Dono';
  }

  if (
    ctx?.isAdmin ||
    ctx?.isGroupAdmin
  ) {
    return 'Administrador';
  }

  if (vip(ctx)) {
    return 'VIP';
  }

  return 'Membro';
}

function runCommand(
  name,
  args = []
) {
  return async (ctx) => {
    const handler =
      require('../handlers/commandHandler');

    return handler.runByName(
      ctx,
      name,
      args
    );
  };
}

/*
 * Cabeçalho do MENU PRINCIPAL.
 */
function mainBody(ctx) {
  return [
    '╭━━━〔 🃏 〕━━━╮',
    `┃      𝕵𝕺𝕶𝕰𝕽 𝕶𝕵      ┃`,
    '╰━━━〔 🃏 〕━━━╯',
    '',
    '♠  ♦  ♣  ♥',
    '',
    '╭━━━━━━━━━━━━━━━━━━╮',
    `┃ 🃏 〢 Usuário: ${userName(ctx)}`,
    `┃ ♠ 〢 VIP: ${vip(ctx) ? 'SIM ✓' : 'NÃO ✗'}`,
    `┃ ♦ 〢 Cargo: ${role(ctx)}`,
    `┃ ♣ 〢 Prefixo: ${prefix(ctx)}`,
    `┃ ♥ 〢 Bot: ${botName()}`,
    '╰━━━━━━━━━━━━━━━━━━╯',
    '',
    '𝑯𝑨 𝑯𝑨 𝑯𝑨...',
    '╭── ♠ 🃏 ♥ ──╮',
    '│𝑾𝑯𝒀 𝑺𝑶 𝑺𝑬𝑹𝑰𝑶𝑼𝑺?│',
    '╰── ♣ ♦ 🃏 ──╯',
  ].join('\n');
}

function rowFrom(
  original,
  id,
  header,
  title,
  description
) {
  const source =
    (
      Array.isArray(
        original.buttons
      )
        ? original.buttons
        : []
    ).find(
      item =>
        item &&
        item.id === id
    );

  if (!source) {
    return null;
  }

  return {
    ...source,

    header,
    title,
    text:
      title,

    description:
      description ||
      botName(),
  };
}

function mainScreen(
  ctx,
  original
) {
  const primary =
    [
      rowFrom(
        original,
        'menu_admin',
        '♠ 𝙼𝙴𝙽𝚄 𝙰𝙳𝙼',
        'Comandos administrativos',
        botName()
      ),

      rowFrom(
        original,
        'menu_diversao',
        '♦ 𝙼𝙴𝙽𝚄 𝙳𝙸𝚅𝙴𝚁𝚂𝙰̃𝙾',
        'Jogos e entretenimento',
        botName()
      ),

      rowFrom(
        original,
        'menu_ia',
        '♣ 𝙼𝙴𝙽𝚄 𝙸𝙰',
        'Inteligência artificial',
        botName()
      ),

      rowFrom(
        original,
        'menu_downloads',
        '♥ 𝙼𝙴𝙽𝚄 𝙳𝙾𝚆𝙽',
        'Músicas, vídeos e downloads',
        botName()
      ),

      rowFrom(
        original,
        'menu_sticker',
        '🃏 𝙼𝙴𝙽𝚄 𝚂𝚃𝙸𝙲𝙺𝙴𝚁',
        'Figurinhas e conversões',
        botName()
      ),

      rowFrom(
        original,
        'menu_grupo',
        '♠ 𝙼𝙴𝙽𝚄 𝙶𝚁𝚄𝙿𝙾',
        'Ferramentas para grupos',
        botName()
      ),

      rowFrom(
        original,
        'menu_utilidades',
        '♣ 𝙼𝙴𝙽𝚄 𝚄𝚃𝙸𝙻',
        'Ferramentas gerais',
        botName()
      ),

      rowFrom(
        original,
        'menu_dono',
        '♥ 𝙼𝙴𝙽𝚄 𝙳𝙾𝙽𝙾',
        'Comandos exclusivos do dono',
        botName()
      ),
    ].filter(Boolean);

  const info = [
    {
      id:
        'lua_info_owner',

      header:
        '🥀 𝙳𝙾𝙽𝙾',

      title:
        'Contato e informações do dono',

      description:
        botName(),

      run:
        runCommand(
          'owner'
        ),
    },

    {
      id:
        'lua_info_bot',

      header:
        '🃏 𝙸𝙽𝙵𝙾 𝙱𝙾𝚃',

      title:
        'Informações do bot',

      description:
        botName(),

      run:
        runCommand(
          'info'
        ),
    },

    {
      id:
        'lua_info_ping',

      header:
        '💤 𝙿𝙸𝙽𝙶',

      title:
        'Status e velocidade do bot',

      description:
        botName(),

      run:
        runCommand(
          'ping'
        ),
    },
  ];

  const credits = [
    {
      id:
        'lua_credit_owner',

      header:
        '💰 𝙲𝚁𝙸𝙰𝙳𝙾𝚁',

      title:
        'Créditos do projeto',

      description:
        botName(),

      run:
        runCommand(
          'owner'
        ),
    },
  ];

  return {
    ...original,

    title:
      `🃏 ${botName()}`,

    /*
     * É ESTE texto que aparece no topo
     * da janela igual "ABRIR MENUS"
     * do segundo print.
     */
    listTitle:
      '🃏 𝙰𝙱𝚁𝙸𝚁 𝙼𝙴𝙽𝚄𝚂',

    selectTitle:
      '🃏 𝙰𝙱𝚁𝙸𝚁 𝙼𝙴𝙽𝚄𝚂',

    buttonText:
      '🃏 𝙰𝙱𝚁𝙸𝚁',

    body:
      mainBody(
        ctx
      ),

    header:
      mainBody(
        ctx
      ),

    footer:
      `🃏 ${botName()} • ${prefix(ctx)}`,

    /*
     * O MAIN agora fica dividido igual
     * ao estilo do segundo print.
     */
    sections: [
      {
        title:
          '🃏 𝙼𝙴𝙽𝚄𝚂 𝙿𝚁𝙸𝙽𝙲𝙸𝙿𝙰𝙸𝚂',

        rows:
          primary,
      },

      {
        title:
          '♠ 𝙸𝙽𝙵𝙾𝚁𝙼𝙰ÇÕ𝙴𝚂',

        rows:
          info,
      },

      {
        title:
          '♦ 𝙲𝚁É𝙳𝙸𝚃𝙾𝚂',

        rows:
          credits,
      },
    ],
  };
}

function normalScreen(
  id,
  ctx,
  original
) {
  const titleMap = {
    lua_admin_menu:
      '🥀 𝙰𝙳𝙼𝙸𝙽𝙸𝚂𝚃𝚁𝙰ÇÃ𝙾',

    lua_diversao:
      '🃏 𝙳𝙸𝚅𝙴𝚁𝚂Ã𝙾',

    lua_ia_menu:
      '💤 𝙸𝙰',

    lua_downloads:
      '💰 𝙳𝙾𝚆𝙽𝙻𝙾𝙰𝙳𝚂',

    lua_sticker_menu:
      '🃏 𝚂𝚃𝙸𝙲𝙺𝙴𝚁𝚂',

    lua_grupo:
      '🥀 𝙶𝚁𝚄𝙿𝙾',

    lua_utility:
      '💤 𝚄𝚃𝙸𝙻𝙸𝙳𝙰𝙳𝙴𝚂',

    lua_owner:
      '💰 𝙳𝙾𝙽𝙾',

    lua_games:
      '🃏 𝙶𝙰𝙼𝙴𝚂',

    lua_rpg:
      '💰 𝚁𝙿𝙶',

    lua_life:
      '♠ 𝙹𝙾𝙺𝙴𝚁 𝙻𝙸𝙵𝙴',

    lua_anime:
      '💤 𝙰𝙽𝙸𝙼𝙴𝚂',

    lua_members:
      '🥀 𝙼𝙴𝙼𝙱𝚁𝙾𝚂',

    lua_rankings:
      '💰 𝚁𝙰𝙽𝙺𝙸𝙽𝙶𝚂',
  };

  const out = {
    ...original,
  };

  if (
    titleMap[id]
  ) {
    out.title =
      titleMap[id];

    out.listTitle =
      titleMap[id];
  }

  out.footer =
    out.footer ||
    `🃏 ${botName()} • ${prefix(ctx)}`;

  return out;
}

function screen(
  id,
  original,
  ctx
) {
  if (
    id ===
    'lua_main'
  ) {
    return mainScreen(
      ctx,
      original
    );
  }

  return normalScreen(
    id,
    ctx,
    original
  );
}

/* ============================================================
 * MENU TEXTO / MENU COMPLETO
 * ========================================================== */

const CATEGORY = [
  [
    /GERAL/i,
    '🃏',
    '𝙂𝙀𝙍𝘼𝙇',
  ],

  [
    /DONO/i,
    '💰',
    '𝘿𝙊𝙉𝙊',
  ],

  [
    /ADMIN/i,
    '🥀',
    '𝘼𝘿𝙈𝙄𝙉𝙄𝙎𝙏𝙍𝘼ÇÃ𝙊',
  ],

  [
    /MEMBRO/i,
    '💤',
    '𝙈𝙀𝙈𝘽𝙍𝙊𝙎',
  ],

  [
    /DOWNLOAD/i,
    '💰',
    '𝘿𝙊𝙒𝙉𝙇𝙊𝘼𝘿𝙎',
  ],

  [
    /FIGURINHA|STICKER/i,
    '🃏',
    '𝙁𝙄𝙂𝙐𝙍𝙄𝙉𝙃𝘼𝙎',
  ],

  [
    /GAME/i,
    '🃏',
    '𝙂𝘼𝙈𝙀𝙎',
  ],

  [
    /\bRPG\b/i,
    '💰',
    '𝙍𝙋𝙂',
  ],

  [
    /JOKER LIFE|LIFE/i,
    '🥀',
    '𝙅𝙊𝙆𝙀𝙍 𝙇𝙄𝙁𝙀',
  ],

  [
    /ANIME/i,
    '💤',
    '𝘼𝙉𝙄𝙈𝙀𝙎',
  ],

  [
    /\bIA\b/i,
    '💤',
    '𝙄𝘼',
  ],

  [
    /BRINCADEIRA|ZOEIRA/i,
    '🃏',
    '𝘽𝙍𝙄𝙉𝘾𝘼𝘿𝙀𝙄𝙍𝘼𝙎',
  ],

  [
    /UTILIDADE/i,
    '💤',
    '𝙐𝙏𝙄𝙇𝙄𝘿𝘼𝘿𝙀𝙎',
  ],

  [
    /RANKING/i,
    '💰',
    '𝙍𝘼𝙉𝙆𝙄𝙉𝙂𝙎',
  ],

  [
    /\bINFO\b/i,
    '🥀',
    '𝙄𝙉𝙁𝙊',
  ],
];

function categoryHeader(
  line
) {
  for (
    const [
      re,
      emoji,
      title,
    ]
    of CATEGORY
  ) {
    if (
      re.test(
        line
      )
    ) {
      return (
        `╭━〔 ${emoji} ${title} ${emoji} 〕━╮`
      );
    }
  }

  return line;
}

function skinText(text) {
  return String(
    text ||
    ''
  )
    .split('\n')
    .map(
      line => {
        if (
          /^╭・・・⪩/.test(
            line
          )
        ) {
          return categoryHeader(
            line
          );
        }

        if (
          /^│°ꨄ‍\s*&/.test(
            line
          )
        ) {
          return line.replace(
            /^│°ꨄ‍\s*/,
            '┃ 🥀 '
          );
        }

        if (
          /↳\s*Alias:/i.test(
            line
          )
        ) {
          return line
            .replace(
              /^│°ꨄ‍\s*/,
              '┃    '
            )
            .replace(
              /↳\s*Alias:/i,
              '↳ 💤 𝙰𝚕𝚒𝚊𝚜:'
            );
        }

        if (
          /^╰━━━━/.test(
            line
          )
        ) {
          return (
            '╰━━━━━━━━━━━━━━━━━━╯'
          );
        }

        return line;
      }
    )
    .join('\n');
}

module.exports = {
  screen,
  skinText,
  mainBody,
};
