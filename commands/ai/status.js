'use strict';

const ai = require('../../ai');
const joker = require('../../utils/jokerVoice');

module.exports = [{
  name: 'aistatus',
  commands: ['aistatus', 'iastatus', 'jokerstatus'],
  category: 'ai',
  description: 'Mostra o estado da Mente Joker KJ.',
  usage: '!aistatus',
  cooldown: 2000,

  execute: async (ctx) => {
    const s = ai.status();
    const c = ai.character.status(ctx.remoteJid);

    await ctx.reply([
      joker.header('🧠  𝕸𝕰𝕹𝕿𝕰 𝕵𝕺𝕶𝕰𝕽'),
      '',
      joker.panel('𝙎𝙏𝘼𝙏𝙐𝙎', [
        'Motor: Groq',
        `Groq: ${s.groqConfigured ? '✅ configurada' : '❌ não configurada'}`,
        `Modelo: ${s.groqModel}`,
        `Última chamada: ${c.lastAiStatus || '—'}`,
        `Chat: ${c.enabled ? 'ativo' : 'desativado'}`,
        `Memória: ${c.memoryEnabled ? 'ativa' : 'inativa'} (${c.recentCount} recentes / ${c.memoryCount} memórias)`,
        `Estilo: ${c.styleLearningEnabled ? 'ativo' : 'inativo'}`,
        `Timeout: ${s.limits.timeoutMs / 1000}s`,
        `Cooldown: ${s.limits.cooldownMs / 1000}s`,
      ]),
      '',
      '🃏 Nenhum token ou chave é exibido aqui.',
    ].join('\n'));
  },
}];
