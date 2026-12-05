'use strict';

const { registry } = require('../../engine/plugins');
const menuData = require('../../menus/html/data');

function countVisible() {
  return registry
    .all()
    .filter(command => command && !command.hidden)
    .length;
}

function categoryCounts() {
  const out = [];

  for (const [category, commands] of registry.byCategory()) {
    const visible = (commands || []).filter(command => command && !command.hidden);
    if (!visible.length) continue;
    out.push({ category, count: visible.length });
  }

  return out.sort((a, b) => a.category.localeCompare(b.category));
}

module.exports = [
  {
    name: 'menuaudit',
    commands: [
      'menuaudit',
      'auditaromenu',
      'auditarmenu',
    ],
    aliases: [
      'menudiag',
      'diagnosticomenu',
    ],
    category: 'owner',
    ownerOnly: true,
    description: 'Audita se os comandos carregados estão presentes nas fontes dos menus.',
    usage: '!menuaudit',
    cooldown: 3000,

    execute: async (ctx) => {
      const visible = countVisible();
      const htmlCategories = menuData.listarCategorias();
      const htmlTotal = menuData.totalDeComandos(htmlCategories);
      const skipped = registry.skippedCommands();
      const plugins = registry.pluginList();

      const problemPlugins = plugins.filter(plugin =>
        plugin && plugin.status !== 'enabled'
      );

      const categoryLines = categoryCounts().map(item =>
        `• ${item.category}: ${item.count}`
      );

      const skippedLines = skipped.slice(0, 20).map(item =>
        `• ${item.name || '?'} [${item.plugin || '?'}] — ${item.reason || 'ignorado'}`
      );

      const pluginLines = problemPlugins.slice(0, 20).map(plugin =>
        `• ${plugin.name}: ${plugin.status}`
      );

      const sourceOk = htmlTotal === visible;

      const lines = [
        '🃏 *AUDITORIA DOS MENUS*',
        '',
        `Registry: *${registry.count()}* comando(s)`,
        `Visíveis: *${visible}*`,
        `Fonte HTML: *${htmlTotal}*`,
        `Integridade registry → HTML: ${sourceOk ? '✅ OK' : '❌ DIVERGENTE'}`,
        '',
        '*Categorias:*',
        ...(categoryLines.length ? categoryLines : ['• nenhuma']),
        '',
        `*Comandos ignorados no loader:* ${skipped.length}`,
        ...(skippedLines.length ? skippedLines : ['• nenhum']),
        '',
        `*Plugins fora de enabled:* ${problemPlugins.length}`,
        ...(pluginLines.length ? pluginLines : ['• nenhum']),
        '',
        sourceOk
          ? '✅ Todo comando executável e não oculto do registry está disponível para os renderizadores de menu.'
          : '⚠️ Existe diferença entre o registry e a fonte dos menus; envie este relatório para diagnóstico.',
        '',
        'ℹ️ Se um comando não aparece aqui, ele não entrou no registry (arquivo com erro, plugin desativado, trigger duplicado ou formato inválido).',
      ];

      await ctx.reply(lines.join('\n'));
    },
  },
];
