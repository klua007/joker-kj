/**
 * commands/general/modo.js — interface INDIVIDUAL de cada usuário.
 *
 *   !modo                    → mostra o modo atual e como trocar
 *   !modo texto              → TEXTO (imagem do menu + texto)
 *   !modo botao              → BOTÃO (botões nativos + lista interativa)
 *   !modo html               → HTML (card de menu)
 *
 * INTERFACES FINAIS: TEXTO · BOTÃO · HTML. O antigo "BOTÃO NOVO" foi removido
 * (virou o BOTÃO); quem tinha essa preferência é migrado automaticamente.
 *   !modo padrao|reset       → volta ao padrão (BOTÃO)
 *
 * Atalhos (mesma preferência, sem conflitar com comandos existentes):
 *   !texto                   → TEXTO
 *   !botaonovo on|off        → BOTÃO / TEXTO (alias mantido por compatibilidade)
 *   !html on|off             → HTML / TEXTO
 *   `!botao on|off`          → BOTÃO / TEXTO (o `on|off` neste comando; sem
 *                              argumento o `!botao` antigo continua com o
 *                              painel/sistema global de sempre)
 *
 * O escopo é SEMPRE o usuário que mandou o comando — nunca o grupo, nunca
 * outro participante. A escolha vale em todos os chats daquela pessoa.
 */

'use strict';

const prefs = require('../../database/userInterfacePrefs');
const userInterface = require('../../utils/userInterface');
const logger = require('../../utils/logger').child('modo');

const USAGE = [
  '🃏 *INTERFACE — SÓ SUA*',
  '',
  'Escolha como *você* vê os menus em TODOS os chats.',
  'Ninguém mais é afetado; nada aqui muda o grupo.',
  '',
  '▸ `!modo texto` — 📝 texto + imagem do menu',
  '▸ `!modo botao` — 🔘 botões nativos + lista interativa',
  '▸ `!modo html` — 🌐 card HTML (quando disponível)',
  '▸ `!modo reset` — volta ao padrão (botão/lista nativa)',
  '',
  'Atalhos: `!texto`, `!botao on|off`, `!html on|off`, `!botaonovo on|off` (mesmo BOTÃO)',
].join('\n');

function statusText(ctx, who) {
  const lines = [
    '🎛️ *SUA INTERFACE*',
    '',
    `▸ Modo: ${prefs.labelOf(who.mode)}`,
    `▸ Neste chat, efetivo: ${prefs.labelOf(who.mode)}`,
  ];

  if (who.saved && who.saved !== who.mode) {
    lines.push(`▸ Salvo: ${prefs.labelOf(who.saved)} — indisponível agora (${who.reason})`);
  }

  lines.push(
    '',
    '▸ Este é o SEU formato; os outros participantes têm o deles.',
    `▸ Trocar: \`${ctx.prefix}modo texto\` · \`${ctx.prefix}modo botao\` · \`${ctx.prefix}modo html\``
  );

  return lines.join('\n');
}

/** Guarda todas as formas de identidade conhecidas do remetente. */
function identitiesFrom(ctx) {
  const list = [];
  for (const item of ctx.identidades || []) {
    for (const alias of prefs.aliasList(item)) if (!list.includes(alias)) list.push(alias);
  }
  for (const alias of prefs.aliasList(ctx.sender)) if (!list.includes(alias)) list.push(alias);
  return list;
}

/**
 * Aplica um modo e responde com o resultado honesto (sem prometer o que o
 * contexto não suporta).
 */
async function apply(ctx, mode, opts = {}) {
  const aliases = identitiesFrom(ctx);
  let saved;
  try {
    saved = prefs.set(ctx.sender, mode, aliases);
  } catch (err) {
    const motivo =
      err && err.code === 'UI_USER_REQUIRED'
        ? 'não consegui identificar seu número'
        : (err && err.message) || 'erro no banco';
    logger.warn({ err: motivo, user: ctx.sender }, '[UI] não consegui salvar a preferência');
    return ctx.reply(`❌ Não consegui salvar sua interface: ${motivo}.`);
  }

  const who = userInterface.getUserInterface(ctx, ctx);
  const aviso = [];
  if (who.mode !== saved.mode) {
    aviso.push(
      `⚠️ *${prefs.labelOf(saved.mode)}* salvo, mas indisponível agora (${who.reason}).`,
      `▸ Enquanto isso você recebe ${prefs.labelOf(who.mode)}.`
    );
  }

  const confirmation = [
    `✅ *Sua interface: ${prefs.labelOf(saved.mode)}*`,
    '▸ Vale para VOCÊ em todos os chats (grupos e privado).',
    '▸ A escolha dos outros participantes não muda.',
    ...(aviso.length ? ['', ...aviso] : []),
    '',
    `▸ Trocar: \`${ctx.prefix}modo\` · \`${ctx.prefix}modo texto\` · \`${ctx.prefix}modo botao\` · \`${ctx.prefix}modo html\``,
    opts.extra || '',
  ]
    .filter((l) => l !== undefined && l !== null)
    .filter(Boolean)
    .join('\n');

  // Confirmação é resposta SIMPLES: sai em texto puro (com `!menu` a imagem
  // aparece). Não transformamos confirmação em menu com foto.
  return ctx.reply(confirmation);
}

/** Resposta de estado (somente leitura). */
async function showStatus(ctx) {
  const who = userInterface.getUserInterface(ctx, ctx);
  await ctx.reply(statusText(ctx, who));
}

module.exports = [
  {
    name: 'modo',
    commands: ['modo'],
    category: 'general',
    description: 'Escolhe SUA interface de menus (TEXTO, BOTÃO ou HTML).',
    usage: '!modo [texto|botao|html|reset]',
    cooldown: 1000,
    execute: async (ctx) => {
      const args = (ctx.args || []).map((a) => String(a || '').trim()).filter(Boolean);
      const raw = args.join(' ').toLowerCase();

      if (!raw || ['status', 'ver', 'info'].includes(raw)) {
        return showStatus(ctx);
      }

      if (['reset', 'padrao', 'padrão', 'default', 'limpar'].includes(raw)) {
        prefs.reset(ctx.sender);
        const who = userInterface.getUserInterface(ctx, ctx);
        return ctx.reply(
          [
            `✅ Sua interface voltou ao *padrão*: ${prefs.labelOf(who.mode)}.`,
            '▸ Imagem do menu + texto, sem precisar configurar nada.',
            '',
            `▸ Trocar de novo: \`${ctx.prefix}modo\``,
          ].join('\n')
        );
      }

      const mode = prefs.normalizeMode(raw);
      if (!mode) {
        return ctx.reply(USAGE);
      }

      return apply(ctx, mode);
    },
  },

  {
    name: 'texto',
    commands: ['texto'],
    category: 'general',
    description: 'Atalho: sua interface volta ao TEXTO (padrão).',
    usage: '!texto',
    cooldown: 1000,
    execute: async (ctx) => {
      const arg = String((ctx.args || [])[0] || '').trim().toLowerCase();
      if (arg && !['on', '1', 'ligar', 'ativar'].includes(arg)) {
        return ctx.reply('⚠️ Use `!texto` (sem argumento) para voltar ao modo TEXTO.');
      }
      return apply(ctx, 'text');
    },
  },

  {
    /*
     * COMPATIBILIDADE, NÃO INTERFACE.
     *
     * `!botaonovo` existia para a interface "BOTÃO NOVO", que foi removida.
     * O comando fica como ALIAS do BOTÃO (é o mesmo modo) — quem já usava
     * `!botaonovo on` continua sendo atendido e cai no BOTÃO.
     */
    name: 'botaonovo',
    commands: ['botaonovo', 'botãonovo'],
    category: 'general',
    description: 'Atalho antigo: ativa/desativa SUA interface de BOTÃO.',
    usage: '!botaonovo on|off',
    cooldown: 1000,
    execute: async (ctx) => {
      const arg = String((ctx.args || [])[0] || '').trim().toLowerCase();
      if (['on', '1', 'ligar', 'ativar', 'ativo'].includes(arg)) return apply(ctx, 'buttons');
      if (['off', '0', 'desligar', 'desativar'].includes(arg)) return apply(ctx, 'text');
      const who = userInterface.getUserInterface(ctx, ctx);
      return ctx.reply(
        [
          `🔘 *BOTÃO* — seu modo: ${prefs.labelOf(who.mode)}`,
          '',
          `▸ \`${ctx.prefix}botaonovo on\` — usar botões nativos`,
          `▸ \`${ctx.prefix}botaonovo off\` — voltar ao texto`,
          `▸ \`${ctx.prefix}modo\` — ver tudo`,
        ].join('\n')
      );
    },
  },

  {
    name: 'html',
    commands: ['html'],
    category: 'general',
    description: 'Atalho: ativa/desativa SUA interface de menus em HTML.',
    usage: '!html on|off',
    cooldown: 1000,
    execute: async (ctx) => {
      const arg = String((ctx.args || [])[0] || '').trim().toLowerCase();
      if (['on', '1', 'ligar', 'ativar', 'ativo'].includes(arg)) return apply(ctx, 'html');
      if (['off', '0', 'desligar', 'desativar'].includes(arg)) return apply(ctx, 'text');
      const who = userInterface.getUserInterface(ctx, ctx);
      return ctx.reply(
        [
          `🌐 *SUA INTERFACE HTML* — modo atual: ${prefs.labelOf(who.mode)}`,
          '',
          `▸ \`${ctx.prefix}html on\` — receber seus menus como card HTML`,
          `▸ \`${ctx.prefix}html off\` — voltar ao texto`,
          `▸ \`${ctx.prefix}modo\` — ver tudo`,
          '',
          '*Nada disso muda o menu do grupo para os outros.*',
        ].join('\n')
      );
    },
  },
];
