'use strict';

const CONFIG =
  require('../config');

const settings =
  require('../database/settings');

const MENUS =
  require('../menus');

const joker =
  require('./jokerVoice');

const visibilidade =
  require('./menuVisibility');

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

/**
 * Bloco de menu.
 *
 * Antes: cada linha ganhava um naipe rotativo (`♠ 〢`, `♦ 〢`, …) e todas as
 * linhas ficavam com o mesmo peso visual — o resultado era um "bloco de texto"
 * compacto e difícil de ler, justamente o que o dono reclamou.
 *
 * Agora a hierarquia é explícita:
 *   ┃  !play              ← comando (monoespaçado, em destaque)
 *   ┃  └ Reproduz música  ← descrição (recuada, abaixo)
 *
 * O espaçamento entre comandos é uma linha em branco: no WhatsApp é o único
 * recurso confiável de respiro (não há margem real no texto).
 */
function section(
  name,
  lines = []
) {
  const corpo = [];

  for (const linha of lines) {
    if (linha === null || linha === undefined) continue;
    const texto = String(linha);
    if (!texto) {
      // separador pedido explicitamente pela lista
      if (corpo.length && corpo[corpo.length - 1] !== '') corpo.push('');
      continue;
    }
    corpo.push(`┃  ${texto}`);
  }

  return [
    `╭───「 ${name} 」───╮`,
    '┃',
    ...corpo,
    '┃',
    '╰───────────────────╯',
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

/**
 * Linhas de UM comando: o comando e, abaixo, a descrição REAL do registro.
 *
 * Aliases saíram daqui de propósito. O menu principal lista ~470 comandos; a
 * linha "↳ Alias: …" quase dobrou o tamanho da mensagem e afogava o que
 * importa (o comando e o que ele faz). Aliases continuam existindo e
 * executando normalmente — o `!help <comando>` mostra todos.
 */
function commandLines(
  cmd,
  prefix
) {
  const name =
    primary(cmd);

  if (!name) {
    return [];
  }

  const descricao =
    clean(cmd && cmd.description);

  const lines = [
    `${prefix}${name}`,
  ];

  if (descricao) {
    const curta =
      descricao.length > 72
        ? descricao.slice(0, 69).trimEnd() + '…'
        : descricao;

    lines.push(
      `   └ ${curta}`,
      ''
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

  // só entra no menu o que ESTA pessoa pode executar (dono/admin)
  for (
    const cmd
    of visibilidade.filtrar(cmds, ctx)
  ) {
    const bloco =
      commandLines(
        cmd,
        prefix
      );

    // separa comandos com UMA linha em branco (respiro), sem deixar buraco
    // no fim do bloco
    if (bloco.length) {
      if (lines.length && lines[lines.length - 1] !== '') lines.push('');
      lines.push(...bloco);
    }
  }

  while (lines.length && lines[lines.length - 1] === '') lines.pop();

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
      visibilidade.filtrar(
        commands,
        ctx
      );

    if (!visible.length) {
      continue;
    }

    const lines = [];

    for (
      const cmd
      of visible
    ) {
      const bloco =
        commandLines(
          cmd,
          prefix
        );

      if (bloco.length) {
        if (lines.length && lines[lines.length - 1] !== '') lines.push('');
        lines.push(...bloco);
      }
    }

    while (lines.length && lines[lines.length - 1] === '') lines.pop();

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

  /*
   * O total mostrado é o que a pessoa REALMENTE vê nesta chamada — não o
   * `total` do registro (que inclui comandos de dono/admin para todo mundo).
   */
  const visiveis = orderedCategories(cats).reduce(
    (n, [, commands]) =>
      n +
      visibilidade.filtrar(
        commands,
        ctx
      ).length,
    0
  );

  blocks.push(
    section(
      '𝙄𝙉𝙁𝙊',
      [
        `Total: ${visiveis} comandos`,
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
