/** Conversa com a Mente Joker. */
'use strict';

const CONFIG = require('../../config');
const ai = require('../../ai');
const errorHandler = require('../../handlers/errorHandler');
const { sendLongMessage } = require('../../utils/aiResponse');
const joker = require('../../utils/jokerVoice');

module.exports = [{
  name: 'ia',
  commands: ['ia', 'ai', 'ask', 'perguntar', 'chat', 'joker', 'coringa'],
  category: 'ai',
  description: 'Conversa com a Mente Joker KJ.',
  usage: '!ia <pergunta>',
  cooldown: CONFIG.ai.cooldownMs,

  execute: async (ctx) => {
    const sub = String(ctx.args[0] || '').toLowerCase();

    if (['on', 'off', 'status'].includes(sub) && ctx.args.length === 1) {
      if (sub === 'status') {
        const s = ai.character.status(ctx.remoteJid);
        return ctx.reply(joker.panel('𝕸𝕰𝕹𝕿𝕰 𝕵𝕺𝕶𝕰𝕽', [
          `Estado: ${s.enabled ? 'ativa' : 'desativada'}`,
          'Motor: Groq',
          `Groq: ${s.groqConfigured ? 'configurada' : 'não configurada'}`,
          `Modelo: ${s.model}`,
          `Última chamada: ${s.lastAiStatus || '—'}`,
          `Memória: ${s.memoryEnabled ? 'ativa' : 'inativa'}`,
          `Estilo: ${s.styleLearningEnabled ? 'aprendizado ativo' : 'aprendizado inativo'}`,
        ]));
      }

      if (ctx.isGroup && !ctx.isOwner && !ctx.isAdmin) {
        return ctx.reply('🃏 Essa carta não é sua. Só owner ou admin pode mudar a Mente Joker neste grupo.');
      }

      ai.character.setEnabled(ctx.remoteJid, sub === 'on');
      return ctx.reply(
        sub === 'on'
          ? '🃏 *Mente Joker ativada.*\n\n♠ O caos voltou a pensar.'
          : '🃏 *Mente Joker desativada neste chat.*'
      );
    }

    const text = ctx.args.join(' ').trim();
    const quoted = ctx.message && (ctx.message.extendedTextMessage || ctx.message.imageMessage);

    if (!text && quoted) {
      return ctx.reply('👁️ Ainda não vejo imagens neste fluxo. Me manda o texto e eu jogo com as cartas que tenho.');
    }

    if (!text) {
      return ctx.reply(`🃏 Fala comigo.\n\n♠ Exemplo: ${ctx.prefix}ia como otimizar este código?`);
    }

    await ctx.reply(joker.phrase('thinking'));

    try {
      const r = await ai.character.ask({
        chatId: ctx.remoteJid,
        userId: ctx.sender,
        text,
        mode: 'chat',
        participant: ctx.sender,
      });

      if (!r.ok) return ctx.reply(r.message);
      const meta = r.provider === 'groq' ? `\n\n_🃏 ${r.model} · ${r.latencyMs}ms_` : '';
      await sendLongMessage(ctx, r.text + meta);
    } catch (err) {
      await errorHandler.handle(ctx, err, { name: 'ia' });
    }
  },
}];
