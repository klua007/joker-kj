/**
 * menus/screens.js — telas do sistema de navegação por LISTA.
 *
 * Registra cada tela (screen) no motor utils/nav.js. Ações das linhas chamam
 * handlers de COMANDO (commandHandler.runByName) — lista e comandos
 * compartilham a MESMA lógica (nada duplicado).
 */

'use strict';

const CONFIG = require('../config');
const settings = require('../database/settings');
const nav = require('../utils/nav');
const commandHandler = require('../handlers/commandHandler');
const { registry } = require('../engine/plugins');
const { displayName } = require('../engine/interactionEngine');
const { commandEmoji } = require('../utils/commandEmoji');
const menuStyle = require('../utils/menuStyle');
const visibilidade = require('../utils/menuVisibility');
const MENUS = require('./index');

const run = (name, args = []) => (c) => commandHandler.runByName(c, name, args);
const screen = (id) => nav.openScreen;

/* --------------------------- helpers -------------------------------- */

/** Tela que lista comandos de uma categoria (gerada do registry). */
function categoryScreen(id, title, emoji, category) {
  nav.registerScreen(id, (ctx) => {
    const cmds =
      (
        registry
          .byCategory()
          .get(category) ||
        []
      ).filter(
        c =>
          !c.hidden
      );

    return {
      id,
      title,
      body:
        menuStyle.renderInteractiveCategory(
          ctx,
          title,
          category,
          cmds.length
        ),
      image: 'main',

      buttons: cmds.map((c) => {
        const alias =
          menuStyle.aliasText(
            c,
            ctx.prefix
          );

        return {
          id: `cmd_${c.name}`,

          text:
            `${commandEmoji(c)} ` +
            `${ctx.prefix}${c.name}`,

          description:
            alias
              ? `Alias: ${alias}`
              : (
                  c.description ||
                  'Executar comando'
                ),

          run: run(c.name),
        };
      }),
    };
  });
}


/** Linhas dinâmicas de uma categoria: mesma fonte do loader/registry. */
function categoryRows(ctx, category, idPrefix = 'cmd') {
  /*
   * Só entra no botão o que ESTA pessoa pode executar. A regra mora em
   * utils/menuVisibility (mesma do texto e do HTML) — antes o menu de botão
   * listava os 71 comandos de dono para qualquer membro.
   */
  const commands =
    visibilidade.filtrar(
      registry
        .byCategory()
        .get(String(category || '')) ||
      [],
      ctx
    );

  return commands.map(command => {
    const alias =
      menuStyle.aliasText(
        command,
        ctx.prefix
      );

    return {
      id:
        `${idPrefix}_${command.name}`,

      header:
        `${commandEmoji(command)} ${ctx.prefix}${command.name}`,

      title:
        String(
          command.description ||
          command.name
        ),

      description:
        alias
          ? `Alias: ${alias}`
          : (
              command.description ||
              'Executar comando'
            ),

      run:
        run(command.name),
    };
  });
}

/** Seções globais: todos os comandos carregados, sem listas manuais. */
function allCommandSections(ctx) {
  const byCategory =
    registry.byCategory();

  const ordered = [];
  const used = new Set();

  for (const menu of MENUS) {
    const rows =
      categoryRows(
        ctx,
        menu.id,
        'all'
      );

    used.add(menu.id);

    if (!rows.length) {
      continue;
    }

    ordered.push({
      title:
        `${menu.emoji || '📂'} ${menu.title || menu.id} • ${rows.length}`,
      rows,
    });
  }

  for (const [category] of byCategory) {
    if (used.has(category)) {
      continue;
    }

    const rows =
      categoryRows(
        ctx,
        category,
        'all'
      );

    if (!rows.length) {
      continue;
    }

    ordered.push({
      title:
        `📂 ${category} • ${rows.length}`,
      rows,
    });
  }

  return ordered;
}

function shortcutRows(items = []) {
  return items.map(item => ({
    id: item.id,
    title: item.text,
    description: item.description,
    run: item.run,
  }));
}

/* ------------------------- menu principal --------------------------- */

nav.registerScreen('lua_main', (ctx) => ({
  id: 'lua_main',
  title: `🃏 ${CONFIG.bot.name}`,
  header: `🃏 ${CONFIG.bot.name}`,
  body: menuStyle.renderInteractiveMain(ctx),
  listTitle: `🃏 ${CONFIG.bot.name}`,
  buttonText: '🃏 Abrir',
  image: 'main',
  buttons: [
    { id: 'menu_admin', text: '👑 Administração', description: 'Gerenciar membros e configurações', run: (c) => nav.openScreen(c, 'lua_admin_menu') },
    { id: 'menu_diversao', text: '🎮 Diversão', description: 'Jogos e comandos de entretenimento', run: (c) => nav.openScreen(c, 'lua_diversao') },
    { id: 'menu_ia', text: '🤖 IA', description: 'Ferramentas de inteligência artificial', run: (c) => nav.openScreen(c, 'lua_ia_menu') },
    { id: 'menu_downloads', text: '📥 Downloads', description: 'Músicas, vídeos e arquivos', run: (c) => nav.openScreen(c, 'lua_downloads') },
    { id: 'menu_sticker', text: '🖼️ Stickers', description: 'Criar e converter stickers', run: (c) => nav.openScreen(c, 'lua_sticker_menu') },
    { id: 'menu_grupo', text: '👥 Grupo', description: 'Ferramentas para grupos', run: (c) => nav.openScreen(c, 'lua_grupo') },
    { id: 'menu_utilidades', text: '🛠️ Utilidades', description: 'Ferramentas gerais', run: (c) => nav.openScreen(c, 'lua_utility') },
    { id: 'menu_dono', text: '👤 Dono', description: 'Comandos exclusivos do proprietário', run: (c) => nav.openScreen(c, 'lua_owner') },
    { id: 'menu_todos', text: '📚 Todos os comandos', description: 'Todos os comandos carregados, organizados por categoria', run: (c) => nav.openScreen(c, 'lua_all_commands') },
  ],
}));


/* ---------------- TODOS OS COMANDOS (100% registry) ---------------- */

nav.registerScreen('lua_all_commands', (ctx) => ({
  id: 'lua_all_commands',
  title: '📚 TODOS OS COMANDOS',
  body:
    `Todos os comandos realmente carregados pelo Joker. Total: ${registry.all().filter(c => c && !c.hidden).length}.`,
  listTitle: '📚 Todos os comandos',
  selectTitle: '📚 Todos os comandos',
  buttonText: '📚 Abrir',
  image: 'main',
  footer:
    `${CONFIG.bot.name} • ${settings.effectivePrefix(ctx.remoteJid)}`,
  sections:
    allCommandSections(ctx),
}));

/* ---------------- DIVERSÃO (submenu que agrupa lazer) --------------- */

nav.registerScreen('lua_diversao', () => ({
  id: 'lua_diversao',
  title: '🎮 DIVERSÃO',
  body: 'Jogos, zueira e entretenimento.',
  listTitle: '🎮 Diversão',
  buttonText: '🃏 Abrir',
  buttons: [
    { id: 'games', text: '🎮 Games', description: 'Jogos dentro do WhatsApp', run: (c) => nav.openScreen(c, 'lua_games') },
    { id: 'fun', text: '😂 Zueira', description: 'Diversão e interações', run: (c) => nav.openScreen(c, 'lua_fun') },
    { id: 'anime', text: '🍥 Anime', description: 'Animes, mangás e personagens', run: (c) => nav.openScreen(c, 'lua_anime') },
    { id: 'rpg', text: '⚔️ RPG & Economia', description: 'Economia, fazenda e empregos', run: (c) => nav.openScreen(c, 'lua_rpg') },
    { id: 'life', text: '🌎 Joker Life', description: 'Vida virtual: trabalho, pesca, mineração', run: (c) => nav.openScreen(c, 'lua_life') },
    { id: 'xp', text: '⭐ XP & Level', description: 'Sua progressão no bot', run: (c) => nav.openScreen(c, 'lua_xp') },
    { id: 'rankings', text: '🏆 Rankings', description: 'Top usuários do bot', run: (c) => nav.openScreen(c, 'lua_rankings') },
  ],
}));

/* ---------------- GRUPO (submenu de ferramentas de grupo) ------------ */

nav.registerScreen('lua_grupo', () => ({
  id: 'lua_grupo',
  title: '👥 GRUPO',
  body: 'Ferramentas para grupos e membros.',
  listTitle: '👥 Grupo',
  buttonText: '🃏 Abrir',
  buttons: [
    { id: 'admin', text: '👑 Administração', description: 'Moderação e gestão do grupo', run: (c) => nav.openScreen(c, 'lua_admin_menu') },
    { id: 'members', text: '👥 Membros', description: 'Perfil, rank e XP', run: (c) => nav.openScreen(c, 'lua_members') },
    { id: 'xp', text: '⭐ XP & Level', description: 'Sua progressão no bot', run: (c) => nav.openScreen(c, 'lua_xp') },
    { id: 'rankings', text: '🏆 Rankings', description: 'Top usuários do bot', run: (c) => nav.openScreen(c, 'lua_rankings') },
  ],
}));

/* ---------------------- categorias de comandos ---------------------- */

categoryScreen('lua_commands', 'COMANDOS', '📋', 'general');
categoryScreen('lua_downloads', 'DOWNLOADS', '📥', 'downloads');
categoryScreen('lua_fun', 'DIVERSÃO', '🎮', 'fun');
categoryScreen('lua_members', 'MEMBROS', '👥', 'members');
categoryScreen('lua_utility', 'UTILIDADES', '🛠️', 'utility');
categoryScreen('lua_sticker', 'STICKERS', '🎨', 'stickers');
categoryScreen('lua_ia', 'IA & ASSISTENTE', '🤖', 'ai');
categoryScreen('lua_games', 'GAMES', '🎮', 'games');
categoryScreen('lua_anime', 'ANIME', '🍥', 'anime');
categoryScreen('lua_rpg', 'RPG & ECONOMIA', '⚔️', 'rpg');
categoryScreen('lua_admin_all', 'ADMIN — TODOS', '🛡️', 'admin');
categoryScreen('lua_life_all', 'JOKER LIFE — TODOS', '🌎', 'life');
categoryScreen('lua_owner_all', 'DONO — TODOS', '👑', 'owner');
categoryScreen('lua_rankings_all', 'RANKINGS — TODOS', '🏆', 'rankings');

/* ----------------------- IA (menu dedicado) ------------------------- */

nav.registerScreen('lua_ia_menu', (ctx) => ({
  id: 'lua_ia_menu',
  title: '🤖 MENU IA',
  body:
    'Todos os comandos de IA realmente carregados pelo Joker.',
  image: 'main',
  sections: [
    {
      title: '🤖 TODOS OS COMANDOS IA',
      rows: categoryRows(ctx, 'ai', 'ia'),
    },
  ],
}));

/* ---------------------- STICKER (menu dedicado) --------------------- */

nav.registerScreen('lua_sticker_menu', (ctx) => ({
  id: 'lua_sticker_menu',
  title: '🃏 STICKER JOKER KJ',
  body:
    'Todos os comandos de sticker realmente carregados pelo Joker.',
  image: 'sticker',
  sections: [
    {
      title: '🎨 TODOS OS COMANDOS DE STICKER',
      rows: categoryRows(ctx, 'stickers', 'sticker'),
    },
  ],
}));

/* ------------------------ MÍDIA (menu dedicado) --------------------- */

nav.registerScreen('lua_media', () => ({
  id: 'lua_media',
  title: '🖼️ MÍDIA',
  body: 'Conversão e edição de mídia (responda a uma imagem/sticker para usar).',
  buttons: [
    { id: 'sticker', text: '🎨 Sticker', run: run('sticker') },
    { id: 'convert', text: '🔄 Converter (sticker → imagem)', run: run('toimg') },
    { id: 'crop', text: '✂️ Cortar', run: run('crop') },
    { id: 'resize', text: '📐 Redimensionar', run: run('resize') },
    { id: 'circle', text: '⭕ Circular', run: run('circle') },
    { id: 'text', text: '📝 Texto → Sticker', run: run('stickertext') },
    { id: 'emoji', text: '😀 Emoji → Sticker', run: run('emojisticker', ['😂']) },
    { id: 'reveal', text: '👁️ Revelar ver-uma-vez', run: run('revelar') },
    { id: 'info', text: '🔍 Informações', run: run('help', ['sticker']) },
  ],
}));

/* ----------------------- ADMIN (menu dedicado) ---------------------- */

function adminCommandRow(
  ctx,
  command,
  emoji
) {
  const aliases =
    [
      ...(
        Array.isArray(
          command.commands
        )
          ? command.commands
          : []
      ),

      ...(
        Array.isArray(
          command.aliases
        )
          ? command.aliases
          : []
      ),
    ]
      .filter(
        name =>
          name &&
          name !==
            command.name
      )
      .filter(
        (
          value,
          index,
          array
        ) =>
          array.indexOf(
            value
          ) ===
          index
      )
      .slice(
        0,
        4
      );

  let description =
    String(
      command.description ||
      `Comando ${command.name}`
    );

  if (
    aliases.length
  ) {
    description +=
      ` • Alias: ${
        aliases
          .map(
            alias =>
              `${ctx.prefix}${alias}`
          )
          .join(', ')
      }`;
  }

  return {
    id:
      `admin_cmd_${command.name}`,

    /*
     * Header aparece como a linha forte
     * no Native Flow.
     */
    header:
      `${emoji} ${ctx.prefix}${command.name}`,

    /*
     * Linha abaixo do nome.
     */
    title:
      String(
        command.description ||
        command.name
      ),

    description:
      description,

    run:
      run(
        command.name
      ),
  };
}

function buildAdminSections(
  ctx
) {
  const commands =
    (
      registry
        .byCategory()
        .get(
          'admin'
        ) ||
      []
    )
      .filter(
        command =>
          command &&
          !command.hidden
      );

  const used =
    new Set();

  function take(
    predicate,
    emoji
  ) {
    return commands
      .filter(
        command => {
          if (
            used.has(
              command.name
            )
          ) {
            return false;
          }

          if (
            !predicate(
              String(
                command.name ||
                ''
              ).toLowerCase()
            )
          ) {
            return false;
          }

          used.add(
            command.name
          );

          return true;
        }
      )
      .map(
        command =>
          adminCommandRow(
            ctx,
            command,
            emoji
          )
      );
  }

  /*
   * ========================================================
   * 1. ANTIS
   * ======================================================
   */

  const antis =
    take(
      name =>
        name.startsWith(
          'anti'
        ),
      '🥀'
    );

  /*
   * ========================================================
   * 2. MODERAÇÃO
   * ======================================================
   */

  const moderationNames =
    new Set([
      'ban',
      'unban',
      'kick',
      'mute',
      'unmute',
      'promover',
      'rebaixar',
      'advertir',
      'warnings',
      'resetadv',
      'rmadv',
      'd',
      'apagar',
      'apagartudo',
      'limparchat',
      'marcar',
      'hidetag',
      'cita',
    ]);

  const moderation =
    take(
      name =>
        moderationNames.has(
          name
        ),
      '🃏'
    );

  /*
   * ========================================================
   * 3. CONFIGURAÇÕES DO GRUPO
   * ======================================================
   */

  const groupNames =
    new Set([
      'abrirgrupo',
      'fechargrupo',
      'nomegrupo',
      'descgrupo',
      'foto',
      'linkgrupo',
      'revogarlink',
      'grupo',
      'admins',
      'membros',
      'inativos',
      'horariogrupo',
      'statusgrupo',
      'enquete',
      'regras',
    ]);

  const group =
    take(
      name =>
        groupNames.has(
          name
        ),
      '💤'
    );

  /*
   * ========================================================
   * 4. ENTRADA / PEDIDOS
   * ======================================================
   */

  const entryNames =
    new Set([
      'pedidos',
      'aprovar',
      'aprovarall',
      'rejeitar',
      'rejeitarall',
      'autoaceitar',
      'captcha',
      'registrar',
      'unregistrar',
    ]);

  const entry =
    take(
      name =>
        entryNames.has(
          name
        ),
      '💰'
    );

  /*
   * ========================================================
   * 5. AUTOMAÇÃO / BOAS-VINDAS / MODOS
   * ======================================================
   */

  const automation =
    take(
      name =>
        name.startsWith(
          'auto'
        ) ||
        name.startsWith(
          'modo'
        ) ||
        name.startsWith(
          'welcome'
        ) ||
        name.startsWith(
          'goodbye'
        ) ||
        name.startsWith(
          'bemvindo'
        ) ||
        name.startsWith(
          'saiu'
        ) ||
        name.startsWith(
          'setwelcome'
        ) ||
        name.startsWith(
          'setgoodbye'
        ) ||
        [
          'simih',
          'simih2',
          'iaaleatory',
          'limitarcomandos',
          'limitecaracteres',
          'x9',
          'x9visaounica',
          'cargox9',
        ].includes(
          name
        ),
      '🥀'
    );

  /*
   * ========================================================
   * 6. QUALQUER COMANDO ADMIN RESTANTE
   * ======================================================
   */

  const others =
    take(
      () =>
        true,
      '🃏'
    );

  return [
    {
      title:
        '🥀 𝙰𝙽𝚃𝙸𝚂',

      rows:
        antis,
    },

    {
      title:
        '🃏 𝙼𝙾𝙳𝙴𝚁𝙰ÇÃ𝙾',

      rows:
        moderation,
    },

    {
      title:
        '💤 𝙶𝚁𝚄𝙿𝙾',

      rows:
        group,
    },

    {
      title:
        '💰 𝙴𝙽𝚃𝚁𝙰𝙳𝙰',

      rows:
        entry,
    },

    {
      title:
        '🥀 𝙰𝚄𝚃𝙾𝙼𝙰ÇÃ𝙾',

      rows:
        automation,
    },

    {
      title:
        '🃏 𝙾𝚄𝚃𝚁𝙾𝚂',

      rows:
        others,
    },
  ]
    .filter(
      section =>
        section.rows.length
    );
}

nav.registerScreen(
  'lua_admin_menu',
  ctx => ({
    id:
      'lua_admin_menu',

    title:
      '🥀 𝙰𝙳𝙼𝙸𝙽𝙸𝚂𝚃𝚁𝙰ÇÃ𝙾',

    listTitle:
      '🥀 𝙰𝙱𝚁𝙸𝚁 𝙰𝙳𝙼',

    selectTitle:
      '🥀 𝙰𝙱𝚁𝙸𝚁 𝙰𝙳𝙼',

    buttonText:
      '🥀 𝙰𝙱𝚁𝙸𝚁',

    body:
      [
        '╭━〔 🥀 𝙰𝙳𝙼 🥀 〕━╮',
        '┃',
        '┃ 🃏 𝙼𝚘𝚍𝚎𝚛𝚊çã𝚘',
        '┃ 💤 𝙿𝚛𝚘𝚝𝚎çã𝚘',
        '┃ 💰 𝙶𝚎𝚛𝚎𝚗𝚌𝚒𝚊𝚖𝚎𝚗𝚝𝚘',
        '┃',
        '╰━━━━━━━━━━━━━━━━━━╯',
      ].join('\n'),

    image:
      'admin',

    footer:
      `${CONFIG.bot.name} • ${settings.effectivePrefix()}`,

    /*
     * UMA lista.
     * VÁRIAS seções.
     * ZERO páginas.
     */
    sections:
      buildAdminSections(
        ctx
      ),
  })
);


/* ----------------------- JOKER KJ WELCOME (menu dedicado) ----------------- */

nav.registerScreen('lua_welcome', () => ({
  id: 'lua_welcome',
  title: '🃏 JOKER KJ WELCOME',
  body: 'Cards visuais de entrada e saída do grupo (tema Joker: preto, carmesim e marfim).',
  image: 'admin',
  buttons: [
    { id: 'welcome', text: '🃏 Boas-vindas', run: run('welcome') },
    { id: 'goodbye', text: '🌑 Despedida', run: run('goodbye') },
    { id: 'templates', text: '🎨 Templates', run: run('welcome', ['template']) },
    { id: 'config', text: '⚙️ Configuração', run: run('welcome', ['status']) },
    { id: 'preview', text: '🖼️ Prévia da card', run: run('welcome', ['preview']) },
    { id: 'setwelcome', text: '🖊️ Mensagem de texto', run: run('setwelcome') },
    { id: 'setgoodbye', text: '🖊️ Despedida de texto', run: run('setgoodbye') },
  ],
}));

/* ----------------------- AUTOMOD (menu dedicado) -------------------- */

nav.registerScreen('lua_automod', () => ({
  id: 'lua_automod',
  title: '🤖 AUTOMOD V2',
  body: '🛡️ Sistema avançado de antis com ação configurável (ban/warn/mute/delete + purge).\n\nToque em um anti para configurar, ou use:\n!anti lista — ver todos\n!anti antilink on ban --purge 10 — bane e apaga 10 msgs\n!anti antipix on warn\n!anti antisticker on mute --purge',
  buttons: [
    { id: 'anti_lista', text: '📋 Listar todos antis', run: run('anti', ['lista']) },
    { id: 'antilink', text: '🔗 Anti-link', run: run('anti', ['config', 'antilink']) },
    { id: 'antiinvite', text: '📱 Anti-invite', run: run('anti', ['config', 'antiinvite']) },
    { id: 'antipix', text: '💸 Anti-pix/pagamento', run: run('anti', ['config', 'antipix']) },
    { id: 'antispam', text: '📨 Anti-spam', run: run('anti', ['config', 'antispam']) },
    { id: 'antiflood', text: '📢 Anti-flood', run: run('anti', ['config', 'antiflood']) },
    { id: 'antiimagem', text: '🖼️ Anti-imagem', run: run('anti', ['config', 'antiimagem']) },
    { id: 'antivideo', text: '🎬 Anti-vídeo', run: run('anti', ['config', 'antivideo']) },
    { id: 'antiaudio', text: '🎵 Anti-áudio', run: run('anti', ['config', 'antiaudio']) },
    { id: 'antidocumento', text: '📄 Anti-documento', run: run('anti', ['config', 'antidocumento']) },
    { id: 'antisticker', text: '🎨 Anti-sticker', run: run('anti', ['config', 'antisticker']) },
    { id: 'antiviewonce', text: '👁️ Anti-view-once', run: run('anti', ['config', 'antiviewonce']) },
    { id: 'antimedia', text: '🖼️ Anti-mídia', run: run('anti', ['config', 'antimedia']) },
    { id: 'antiparentese', text: '🔤 Anti-parêntese', run: run('anti', ['config', 'antiparentese']) },
    { id: 'antilocalizacao', text: '📍 Anti-localização', run: run('anti', ['config', 'antilocalizacao']) },
    { id: 'anticontato', text: '👤 Anti-contato', run: run('anti', ['config', 'anticontato']) },
    { id: 'antifake', text: '🌎 Anti-fake', run: run('anti', ['config', 'antifake']) },
    { id: 'antibot', text: '🤖 Anti-bot', run: run('anti', ['config', 'antibot']) },
    { id: 'antitoxic', text: '🤬 Anti-tóxico', run: run('anti', ['config', 'antitoxic']) },
    { id: 'antipalavrao', text: '🤬 Anti-palavrão', run: run('anti', ['config', 'antipalavrao']) },
    { id: 'autobot', text: '🤖 Painel AutoBot', run: run('autobot') },
    { id: 'statusgrupo', text: '📊 Status do grupo', run: run('statusgrupo') },
    // uma entrada só para as duas formas: marcada (qualquer admin) e em lote
    // (@user + quantidade). Sem marcação o comando explica como marcar.
    { id: 'apagar', text: '🗑️ Apagar mensagem (marcada/@user)', run: run('apagar') },
    { id: 'antireset', text: '♻️ Resetar todos', run: run('anti', ['reset']) },
  ],
}));

/* ------------------------ DONO (menu dedicado) ---------------------- */

nav.registerScreen('lua_owner', (ctx) => {
  const shortcuts = [
    { id: 'lifeadmin', text: '🎮 Joker Life Admin', description: 'Painel administrativo do Joker Life', run: (c) => nav.openScreen(c, 'lua_admin') },
    { id: 'audit', text: '🔎 Auditoria dos menus', description: 'Confere registry, plugins e comandos ignorados', run: run('menuaudit') },
  ];

  return {
    id: 'lua_owner',
    title: '👑 MENU DO DONO',
    body:
      'Controle total do bot. A lista abaixo é gerada diretamente do registry e inclui todo comando de dono carregado.',
    image: 'admin',
    sections: [
      {
        title: '⚡ ATALHOS',
        rows: shortcutRows(shortcuts),
      },
      {
        title: `👑 TODOS OS COMANDOS DO DONO • ${categoryRows(ctx, 'owner', 'owner').length}`,
        rows: categoryRows(ctx, 'owner', 'owner'),
      },
    ].filter(section => section.rows.length),
  };
});

nav.registerScreen('lua_config', () => ({
  id: 'lua_config',
  title: '⚙️ CONFIGURAÇÕES',
  body: 'Configurações do bot e dos botões.',
  image: 'main',
  buttons: [
    { id: 'config', text: '⚙️ Ver configuração', run: run('config') },
    { id: 'botao_on', text: '🔘 Botões: ligar', run: run('botao', ['on']) },
    { id: 'botao_off', text: '🔘 Botões: desligar', run: run('botao', ['off']) },
    { id: 'lermais', text: '📖 Ler mais', run: run('lermais') },
    { id: 'prefix', text: '🔤 Prefixo', run: run('prefix') },
  ],
}));

/* ------------------------ XP / ECONOMIA / RANK ---------------------- */

nav.registerScreen('lua_xp', (ctx) => ({
  id: 'lua_xp',
  title: '⭐ XP & LEVEL',
  body: 'Veja sua progressão no bot e no Joker Life.',
  image: 'profile',
  buttons: [
    { id: 'level', text: '📈 Meu nível', run: run('level') },
    { id: 'xp', text: '✨ Meu XP', run: run('xp') },
    { id: 'rank', text: '🏅 Minha posição', run: run('rank') },
    { id: 'vida', text: '🎮 Nível do Joker Life', run: run('vida') },
  ],
}));

nav.registerScreen('lua_economia', (ctx) => ({
  id: 'lua_economia',
  title: '💰 ECONOMIA',
  body: 'Sua vida financeira no Joker Life.',
  image: 'main',
  buttons: [
    { id: 'saldo', text: '💰 Saldo', run: run('saldo') },
    { id: 'banco', text: '🏦 Banco', run: run('banco') },
    { id: 'patrimonio', text: '📊 Patrimônio', run: run('patrimonio') },
    { id: 'mercado', text: '📈 Mercado', run: run('mercado') },
    { id: 'diario', text: '🎁 Presente diário', run: run('daily') },
    { id: 'cassino', text: '🎰 Cassino', run: run('cassino') },
    { id: 'tigrinho', text: '🐯 Tigrinho', run: run('tigrinho') },
    { id: 'cripto', text: '🪙 Criptomoedas', run: run('cripto') },
    { id: 'investir', text: '📈 Investir', run: run('investir') },
    { id: 'investimentos', text: '📊 Meus investimentos', run: run('investimentos') },
  ],
}));

nav.registerScreen('lua_rankings', (ctx) => {
  const types = ['xp', 'rpg', 'dinheiro', 'patrimonio', 'level', 'fazenda', 'conquistas'];
  const labels = { xp: '🏆 XP', rpg: '⚔️ RPG', dinheiro: '💰 Mais ricos', patrimonio: '🏠 Patrimônio', level: '⭐ Level', fazenda: '🌾 Fazenda', conquistas: '🏆 Conquistas' };
  return {
    id: 'lua_rankings',
    title: '🏆 RANKINGS',
    body: 'Escolha o ranking.',
    image: 'main',
    buttons: [
      ...types.map((t) => ({ id: t, text: labels[t], run: run('ranking', [t]) })),
      { id: 'all', text: '📋 Todos os comandos', run: (c) => nav.openScreen(c, 'lua_rankings_all') },
    ],
  };
});

/* --------------------------- JOKER LIFE ------------------------------ */

nav.registerScreen('lua_life', (ctx) => {
  const shortcuts = [
    { id: 'economia', text: '💰 Economia', description: 'Abrir painel de economia', run: (c) => nav.openScreen(c, 'lua_economia') },
    { id: 'ranking', text: '🏅 Ranking', description: 'Abrir rankings', run: (c) => nav.openScreen(c, 'lua_rankings') },
  ];

  const rows =
    categoryRows(
      ctx,
      'life',
      'life'
    );

  return {
    id: 'lua_life',
    title: '🎮 JOKER LIFE',
    body:
      'Sua vida virtual no WhatsApp. Todos os comandos carregados da categoria aparecem abaixo.',
    image: 'life',
    sections: [
      {
        title: '⚡ ATALHOS',
        rows: shortcutRows(shortcuts),
      },
      {
        title: `🎮 TODOS OS COMANDOS JOKER LIFE • ${rows.length}`,
        rows,
      },
    ].filter(section => section.rows.length),
  };
});

/* ------------------------- JOKER KJ ADMIN (dono) ------------------------- */

nav.registerScreen('lua_admin', (ctx) => ({
  id: 'lua_admin',
  title: '👑 JOKER KJ ADMIN',
  body: 'Painel administrativo do Joker Life (apenas dono).',
  image: 'admin',
  buttons: [
    { id: 'players', text: '👥 Jogadores', run: run('player') },
    { id: 'economia', text: '💰 Economia', run: run('economia') },
    { id: 'mercado', text: '🏪 Mercado', run: run('mercado') },
    { id: 'eventos', text: '🎮 Eventos', run: run('evento') },
    { id: 'stats', text: '📊 Estatísticas', run: run('economia') },
    { id: 'logs', text: '📜 Logs', run: run('economy') },
  ],
}));

/* --------------------------- pré-carrega ---------------------------- */

// garante que os handlers legacy (lua_commands, lua_config…) continuem ativos
module.exports = nav;
