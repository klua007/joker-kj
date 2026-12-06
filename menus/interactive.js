/**
 * menus/interactive.js — CATÁLOGO DOS MENUS INTERATIVOS NATIVOS do Joker KJ.
 *
 * Cada opção é ligada a um recurso que JÁ EXISTE no projeto. Nada aqui inventa
 * link, canal, painel ou comando: quando algo não está configurado no bot, a
 * opção responde com uma mensagem honesta explicando como configurar.
 *
 * Estrutura da navegação:
 *
 *   main                    MENU PRINCIPAL
 *   ├── canal               CANAL OFICIAL (link configurado / como configurar)
 *   ├── comandos            MENU DE COMANDOS
 *   │   ├── geral / downloads / diversao / admin / sistema / utilidades / ia
 *   │   │   └── <comando escolhido>  → roda o comando de verdade
 *   │   └── voltar → main
 *   ├── games               MINI GAMES (jogos reais do registro)
 *   ├── alugar              ALUGAR BOT (catálogo/valores do !aluguel)
 *   ├── painel              ABRIR PAINEL (comando !central / !painel)
 *   ├── prefixo             COPIAR PREFIXO (prefixo efetivo, fácil de copiar)
 *   └── info                SOBRE O BOT (ajuda, modo, prefixo)
 *
 * As respostas seguem o MESMO caminho dos comandos: nada duplica lógica —
 * cada ação chama o utilitário/comando que já existe.
 */

'use strict';

const interactiveMenus = require('../utils/interactiveMenus');

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Prefixo efetivo do chat (o mesmo que o pipeline usa). */
function prefixo(ctx) {
  try {
    return require('../database/settings').effectivePrefix(ctx && ctx.remoteJid);
  } catch (_) {
    return (ctx && ctx.prefix) || '!';
  }
}

/** Lista só os triggers PRINCIPAIS de uma categoria (sem aliases). */
function comandosDaCategoria(categoria, ctx) {
  const { registry } = require('../engine/plugins');
  const lista = registry.byCategory().get(String(categoria)) || [];
  // mesma regra de visibilidade do texto/botão/HTML
  return require('../utils/menuVisibility').filtrar(lista, ctx);
}

function triggerOf(cmd) {
  return (cmd && cmd.commands && cmd.commands[0]) || (cmd && cmd.name) || '';
}

/** Roda um comando existente pelo nome (mesmas permissões do comando). */
async function runComando(ctx, nome, args = []) {
  const handler = require('../handlers/commandHandler');
  return handler.runByName(ctx, nome, args);
}

/* ------------------------------------------------------------------ */
/* Ações                                                               */
/* ------------------------------------------------------------------ */

let acoesRegistradas = false;

function registrarAcoes() {
  if (acoesRegistradas) return;
  acoesRegistradas = true;

  /* ---- navegação ---- */
  interactiveMenus.registerAction('menu', async (ctx, def, row) => {
    await interactiveMenus.send(ctx, row.data.menu);
  });

  interactiveMenus.registerAction('back', async (ctx, def) => {
    const anterior = interactiveMenus.previousOf(ctx, def.id);
    if (anterior && interactiveMenus.has(anterior)) {
      await interactiveMenus.send(ctx, anterior);
      return;
    }
    await interactiveMenus.send(ctx, 'main');
  });

  /* ---- CANAL OFICIAL ---- */
  interactiveMenus.registerAction('canal', async (ctx) => {
    const promo = require('../utils/promoButton');
    const cfg = promo.getConfig();
    if (!cfg.configured) {
      await ctx.reply(
        [
          '📢 *CANAL OFICIAL*',
          '',
          'Este bot ainda não tem canal/grupo oficial configurado pelo dono.',
          '',
          `▸ Para configurar: *${prefixo(ctx)}divulgar canal <link>*`,
          `▸ Ver o comando: *${prefixo(ctx)}help divulgar*`,
        ].join('\n')
      );
      return;
    }
    // mesma função do botão integrado de divulgação (CTA nativo com fallback)
    const enviado = await promo.send(ctx);
    if (enviado) return;
    await ctx.reply(promo.textFallback ? promo.textFallback(cfg) : `${cfg.label}: ${cfg.url}`);
  });

  /* ---- MENU DE COMANDOS → CATEGORIA → COMANDO ---- */
  const CATEGORIAS = {
    geral: { titulo: 'GERAL', desc: 'Comandos do dia a dia (menu, ajuda, prefixo, info).' },
    downloads: { titulo: 'DOWNLOADS', desc: 'Músicas, vídeos e arquivos.' },
    diversao: { titulo: 'BRINCADEIRAS', desc: 'Jogos, brincadeiras e interações.' },
    admin: { titulo: 'ADMINISTRAÇÃO', desc: 'Moderação e configuração do grupo.' },
    sistema: { titulo: 'SISTEMA', desc: 'Ferramentas internas, dono e diagnósticos.' },
    utilidades: { titulo: 'UTILIDADES', desc: 'Ferramentas úteis do dia a dia.' },
    ia: { titulo: 'INTELIGÊNCIA ARTIFICIAL', desc: 'Chat, tradução, resumo e código com IA.' },
  };

  // categorias do menu → categoria REAL do registro
  const CAT_ORIGEM = {
    geral: 'general',
    downloads: 'downloads',
    diversao: 'fun',
    admin: 'admin',
    sistema: 'owner',
    utilidades: 'utility',
    ia: 'ai',
  };

  interactiveMenus.registerAction('categoria', async (ctx, def, row) => {
    const chave = row.data && row.data.categoria;
    const origem = CAT_ORIGEM[chave];
    if (!origem) {
      await ctx.reply('⚠️ Categoria desconhecida.');
      return;
    }
    const cmds = comandosDaCategoria(origem, ctx);
    if (!cmds.length) {
      await ctx.reply(`⚠️ A categoria *${CATEGORIAS[chave].titulo}* não tem comandos carregados.`);
      return;
    }
    /*
     * O seletor nativo rola sozinho, então cabe a categoria INTEIRA (até o
     * limite de segurança do próprio WhatsApp, aplicado em utils/listCapacity).
     * Antes eu cortava em 8, o que escondia comandos e fazia a opção "ping"
     * parecer inexistente quando ela estava em outra categoria.
     */
    const rows = cmds.map((cmd) => ({
      title: String(triggerOf(cmd)).slice(0, 24),
      description: String(cmd.description || '').slice(0, 72),
      id: `cmd_${cmd.name}`,
      action: 'comando',
      data: { comando: cmd.name },
    }));

    const def2 = {
      id: `cmd_${chave}`,
      title: `MENU DE COMANDOS — ${CATEGORIAS[chave].titulo}`,
      description: CATEGORIAS[chave].desc,
      footer: 'JOKER KJ',
      buttonText: 'ESCOLHER COMANDO',
      parent: 'comandos',
      image: 'main',
      sections: [
        { title: `${CATEGORIAS[chave].titulo} (${rows.length})`, rows },
        {
          title: 'NAVEGAÇÃO',
          rows: [
            { title: '📋 Ver menu completo', description: 'Todos os comandos num card', id: 'todos', action: 'comando', data: { comando: 'menucompleto' } },
            { title: '⬅️ Voltar', description: 'Menu de comandos', id: 'voltar2', action: 'back' },
            { title: '🏠 Menu principal', description: 'Início', id: 'inicio', action: 'menu', data: { menu: 'main' } },
          ],
        },
      ],
    };
    if (!interactiveMenus.has(def2.id)) interactiveMenus.register(def2.id, def2);
    await interactiveMenus.send(ctx, def2.id);
  });

  interactiveMenus.registerAction('comando', async (ctx, def, row) => {
    const nome = row.data && row.data.comando;
    if (!nome) return;
    const { registry } = require('../engine/plugins');
    if (!registry.resolveTrigger(nome)) {
      await ctx.reply(`⚠️ O comando *${nome}* não está carregado neste bot.`);
      return;
    }
    await runComando(ctx, nome, (row.data && row.data.args) || []);
  });

  /* ---- MINI GAMES ---- */
  interactiveMenus.registerAction('games', async (ctx) => {
    const cmds = comandosDaCategoria('games', ctx);
    if (!cmds.length) {
      await ctx.reply('⚠️ Nenhum jogo carregado neste bot.');
      return;
    }
    const rows = cmds.slice(0, 8).map((cmd) => ({
      title: String(triggerOf(cmd)).slice(0, 24),
      description: String(cmd.description || '').slice(0, 72),
      id: `game_${cmd.name}`,
      action: 'comando',
      data: { comando: cmd.name },
    }));
    rows.push({ title: '⬅️ Voltar', description: 'Menu principal', id: 'voltar', action: 'back' });

    const def = {
      id: 'games_lista',
      title: 'MINI GAMES',
      description: 'Escolha um jogo para começar.',
      footer: 'JOKER KJ',
      buttonText: 'ESCOLHER JOGO',
      parent: 'main',
      image: 'main',
      sections: [{ title: 'JOGOS DISPONÍVEIS', rows }],
    };
    if (!interactiveMenus.has(def.id)) interactiveMenus.register(def.id, def);
    await interactiveMenus.send(ctx, def.id);
  });

  /* ---- ALUGAR BOT ---- */
  interactiveMenus.registerAction('alugar', async (ctx) => {
    const rental = require('../database/rental');
    const fmt = (cents, cur) => rental.formatMoney(cents, cur);
    const itens = rental.getCatalog(false).slice(0, 8);
    const rows = itens.map((item) => ({
      title: String(item.label || item.key).slice(0, 24),
      description: fmt(item.price_cents, item.currency),
      id: `aluguel_${item.key}`,
      action: 'aluguel_item',
      data: { chave: item.key },
    }));
    rows.push({ title: '⬅️ Voltar', description: 'Menu principal', id: 'voltar', action: 'back' });

    const def = {
      id: 'alugar_lista',
      title: 'ALUGAR BOT',
      description: 'Valores e opções de aluguel configurados pelo dono.',
      footer: 'JOKER KJ',
      buttonText: 'VER VALORES',
      parent: 'main',
      image: 'main',
      sections: [{ title: 'PLANOS E SERVIÇOS', rows }],
    };
    if (!interactiveMenus.has(def.id)) interactiveMenus.register(def.id, def);
    await interactiveMenus.send(ctx, def.id);
  });

  interactiveMenus.registerAction('aluguel_item', async (ctx, def, row) => {
    const chave = row.data && row.data.chave;
    const rental = require('../database/rental');
    const item = rental.getCatalog(false).find((i) => i.key === chave);
    if (!item) {
      await ctx.reply('⚠️ Esse item não está mais no catálogo.');
      return;
    }
    await ctx.reply(
      [
        '🃏 *JOKER KJ • ALUGUEL*',
        '',
        `▸ Item: ${item.label || item.key}`,
        `▸ Valor: ${rental.formatMoney(item.price_cents, item.currency)}`,
        '',
        `▸ Falar com o dono: *${prefixo(ctx)}dono*`,
        `▸ Catálogo completo: *${prefixo(ctx)}aluguel*`,
      ].join('\n')
    );
  });

  /* ---- ABRIR PAINEL ---- */
  interactiveMenus.registerAction('painel', async (ctx) => {
    const { registry } = require('../engine/plugins');
    if (!registry.resolveTrigger('central')) {
      await ctx.reply('⚠️ O painel (central) não está carregado neste bot.');
      return;
    }
    await runComando(ctx, 'central');
  });

  /* ---- COPIAR PREFIXO ---- */
  interactiveMenus.registerAction('prefixo', async (ctx) => {
    const p = prefixo(ctx);
    await ctx.reply(
      [
        '📋 *PREFIXO DO BOT*',
        '',
        `*${p}*`,
        '',
        `▸ Exemplo: *${p}menu*`,
        `▸ Ajuda: *${p}help <comando>*`,
        '',
        '_Toque no valor acima para copiar._',
      ].join('\n')
    );
  });

  /* ---- SOBRE O BOT ---- */
  interactiveMenus.registerAction('sobre', async (ctx) => {
    const CONFIG = require('../config');
    const { registry } = require('../engine/plugins');
    const prefs = require('../database/userInterfacePrefs');
    const ui = require('../utils/userInterface');
    const who = ui.getUserInterface(ctx, ctx);
    await ctx.reply(
      [
        `🃏 *${CONFIG.bot.name}*`,
        '',
        `▸ Versão: ${CONFIG.bot.version}`,
        `▸ Prefixo: *${prefixo(ctx)}*`,
        `▸ Comandos carregados: ${registry.count()}`,
        `▸ Sua interface: ${prefs.labelOf(who.mode)} (*${prefixo(ctx)}modo*)`,
        '',
        `▸ Ajuda de um comando: *${prefixo(ctx)}help <comando>*`,
      ].join('\n')
    );
  });
}

/* ------------------------------------------------------------------ */
/* Registro do catálogo                                                */
/* ------------------------------------------------------------------ */

function registrarMenus() {
  // MENU PRINCIPAL
  interactiveMenus.register('main', {
    title: `${(require('../config').bot.name || 'JOKER KJ').toUpperCase()} — MENU PRINCIPAL`,
    description: 'Seja bem-vindo! Escolha uma das opções abaixo para continuar.',
    footer: 'JOKER KJ',
    buttonText: 'ABRIR MENU',
    image: 'main',
    sections: [
      {
        title: 'OPÇÕES PRINCIPAIS',
        rows: [
          { title: 'CANAL OFICIAL', description: 'Canal/grupo oficial do bot', id: 'canal', action: 'canal' },
          { title: 'MENU DE COMANDOS', description: 'Todos os comandos por categoria', id: 'comandos', action: 'menu', data: { menu: 'comandos' } },
          { title: 'MINI GAMES', description: 'Jogos para jogar no chat', id: 'games', action: 'games' },
          { title: 'ALUGAR BOT', description: 'Planos e valores', id: 'alugar', action: 'alugar' },
          { title: 'ABRIR PAINEL', description: 'Central estratégica do bot', id: 'painel', action: 'painel' },
          { title: 'COPIAR PREFIXO', description: 'Mostra o prefixo para copiar', id: 'prefixo', action: 'prefixo' },
        ],
      },
      {
        title: 'AJUDA',
        rows: [
          { title: 'SOBRE O BOT', description: 'Versão, comandos e sua interface', id: 'sobre', action: 'sobre' },
        ],
      },
    ],
  });

  // MENU DE COMANDOS (categorias)
  interactiveMenus.register('comandos', {
    title: 'MENU DE COMANDOS',
    description: 'Selecione a categoria que deseja consultar.',
    footer: 'JOKER KJ',
    buttonText: 'VER CATEGORIAS',
    parent: 'main',
    image: 'main',
    sections: [
      {
        title: 'CATEGORIAS',
        rows: [
          { title: 'GERAL', description: 'Menu, ajuda, prefixo, info', id: 'geral', action: 'categoria', data: { categoria: 'geral' } },
          { title: 'DOWNLOADS', description: 'Músicas, vídeos e arquivos', id: 'downloads', action: 'categoria', data: { categoria: 'downloads' } },
          { title: 'BRINCADEIRAS', description: 'Jogos e diversão', id: 'diversao', action: 'categoria', data: { categoria: 'diversao' } },
          { title: 'ADMINISTRAÇÃO', description: 'Moderação e config do grupo', id: 'admin', action: 'categoria', data: { categoria: 'admin' } },
          { title: 'SISTEMA', description: 'Ferramentas do dono/diagnóstico', id: 'sistema', action: 'categoria', data: { categoria: 'sistema' } },
          { title: 'UTILIDADES', description: 'Ferramentas do dia a dia', id: 'utilidades', action: 'categoria', data: { categoria: 'utilidades' } },
          { title: 'INTELIGÊNCIA ARTIFICIAL', description: 'IA, tradução e resumo', id: 'ia', action: 'categoria', data: { categoria: 'ia' } },
          { title: 'MINI GAMES', description: 'Jogos do bot', id: 'games', action: 'games' },
        ],
      },
      {
        title: 'NAVEGAÇÃO',
        rows: [
          { title: '⬅️ VOLTAR AO MENU PRINCIPAL', description: 'Início', id: 'voltar', action: 'back' },
        ],
      },
    ],
  });
}

/**
 * Registra tudo (menus + ações). Idempotente: pode ser chamado a cada abertura.
 * @returns {boolean} true se registrou agora
 */
let pronto = false;
function ensureRegistered() {
  if (pronto) return false;
  registrarAcoes();
  registrarMenus();
  pronto = true;
  return true;
}

/** Só para testes: permite registrar de novo depois de um reset. */
function resetForTests() {
  pronto = false;
  acoesRegistradas = false;
  interactiveMenus.reset();
}

module.exports = {
  ensureRegistered,
  resetForTests,
  prefixo,
};
