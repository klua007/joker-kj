'use strict';

const fs = require('fs');
const CONFIG = require('../../config');

module.exports = [{
  name: 'ytcookie',
  commands: ['ytcookie', 'cookieyt', 'statusyt'],
  category: 'owner',
  description: 'Verifica o cookie e os motores do YouTube sem mostrar dados secretos.',
  ownerOnly: true,
  cooldown: 1500,

  execute: async (ctx) => {
    const cookiePath =
      CONFIG.downloader &&
      CONFIG.downloader.ytCookies
        ? CONFIG.downloader.ytCookies
        : '';

    let exists = false;
    let size = 0;
    let netscape = false;
    let youtubeLines = 0;
    let hasLogin = false;
    let hasSapisid = false;

    if (cookiePath) {
      try {
        exists = fs.existsSync(cookiePath);

        if (exists) {
          const stat = fs.statSync(cookiePath);
          size = stat.size;

          const content =
            fs.readFileSync(cookiePath, 'utf8');

          const lines =
            content.split(/\r?\n/);

          netscape =
            lines[0] === '# Netscape HTTP Cookie File' ||
            lines[0] === '# HTTP Cookie File';

          youtubeLines =
            lines.filter(
              line =>
                line.toLowerCase().includes('youtube.com')
            ).length;

          hasLogin =
            lines.some(
              line =>
                /\tLOGIN_INFO\t/i.test(line) ||
                /\tSID\t/i.test(line)
            );

          hasSapisid =
            lines.some(
              line =>
                /\tSAPISID\t/i.test(line) ||
                /\t__Secure-3PAPISID\t/i.test(line)
            );
        }
      } catch (_) {}
    }

    function yes(v) {
      return v ? '✅ SIM' : '❌ NÃO';
    }

    await ctx.reply([
      '🍪 *JOKER KJ • YOUTUBE COOKIE*',
      '',
      `▸ Configurado no .env: ${yes(!!cookiePath)}`,
      `▸ Arquivo existe: ${yes(exists)}`,
      `▸ Formato Netscape: ${yes(netscape)}`,
      `▸ Tamanho: ${size} bytes`,
      `▸ Linhas YouTube: ${youtubeLines}`,
      `▸ Cookie de login: ${yes(hasLogin)}`,
      `▸ SAPISID: ${yes(hasSapisid)}`,
      '',
      '🔐 Nenhum valor do cookie foi exibido.',
    ].join('\n'));
  },
}];
