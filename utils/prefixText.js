/**
 * utils/prefixText.js — PREFIXO ATIVO NOS TEXTOS DE AJUDA.
 *
 * Regra do dono: TODA mensagem que mostra um comando usa o prefixo ATIVO no
 * chat — o mesmo que o pipeline usa para executar (`ctx.prefix`). Nada aqui
 * fixa `!` nem qualquer caractere: o prefixo vem de
 * `settings.effectivePrefix(chatJid)` e, se o banco não estiver disponível,
 * de `CONFIG.bot.prefix`.
 *
 * Formas cobertas (é como os comandos escrevem exemplos hoje):
 *   1. crase:   `!modo texto`
 *   2. negrito: *!modo texto*
 *   3. solto:   Use !modo texto / Ex: !anti
 *
 * O que NÃO é tocado, de propósito:
 *   - `!=` / `!==` e negações em código (`if (!x)`) — não há comando depois;
 *   - URL (`https://site.com/#anchor`, `?x=1`) — âncora/query;
 *   - texto que o comando já montou com `ctx.prefix` (idempotente: o caractere
 *     ativo não está na lista de substituição).
 */

'use strict';

const CONFIG = require('../config');

/** Caracteres que podem ser prefixo de comando no projeto. */
const ACEITOS = ['!', '&', '.', '/', '#', '$', '%', '?', ',', ';', ':', '+', '-', '=', '~', '^', '@'];

// Escapa para uso DENTRO de uma classe [...] — inclusive `-` e `^`, que
// viram intervalo/negação se ficarem crus (`+` até `=` pegaria os dígitos!).
const ESC = (c) => c.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&').replace(/^\^/, '\\^');

/**
 * Prefixo efetivo do chat (mesmo do pipeline de comandos).
 *
 * `ctx.prefix` é o valor que o commandHandler resolveu PARA ESTA mensagem
 * (prefixo do chat → global → CONFIG) — é a fonte mais precisa, porque já
 * passou por todas as regras. O banco/config só entram quando o contexto não
 * traz prefixo (chamadas fora do pipeline).
 */
function prefixoDe (ctx) {
  const doContexto = ctx && typeof ctx.prefix === 'string' && ctx.prefix.trim();
  if (doContexto && ACEITOS.includes(doContexto)) return doContexto;
  try {
    const p = require('../database/settings').effectivePrefix(ctx && ctx.remoteJid);
    if (p) return String(p);
  } catch (_) { /* banco indisponível → cai no config */ }
  return String(doContexto || CONFIG.bot.prefix || '!');
}

/** Está dentro de uma URL? (não mexe em link) */
function dentroDeLink (texto, indice) {
  const antes = texto.slice(Math.max(0, indice - 300), indice);
  return /https?:\/\/\S*$/.test(antes);
}

/**
 * Reescreve os exemplos de comando com o prefixo ativo.
 * @param {string} texto mensagem do comando
 * @param {object} ctx contexto (ctx.prefix já é o do chat)
 * @returns {string}
 */
function aplicar (texto, ctx) {
  if (typeof texto !== 'string' || !texto) return texto;
  const p = prefixoDe(ctx);
  if (!ACEITOS.includes(p)) return texto; // prefixo exótico: não mexe

  // Classe de caracteres: [!&\./#...] — os OUTROS prefixos aceitos
  const alvo = '[' + ACEITOS.filter((c) => c !== p).map(ESC).join('') + ']';

  // 1) `!cmd` / *!cmd* — marcador explícito de comando (sempre converte)
  let saida = texto.replace(
    new RegExp('([`*])(' + alvo + ')(?=[A-Za-z0-9À-ÿ])', 'g'),
    (_, marcador) => marcador + p
  );

  // 2) !cmd solto — só quando é claramente comando:
  //    no começo (linha/lista/parêntese) ou depois de "Use/Envie/Digite/Ex.:"
  //    e seguido de uma palavra curta (sem virar frase comum).
  saida = saida.replace(
    new RegExp(
      '(^|[\\s(\\[|]|Use |use |Envie |envie |Digite |digite |Ex\\.: |ex\\.: |▸ )(' +
        alvo +
        ')(?=[a-zà-ÿ][a-zà-ÿ0-9]{1,24}(\\s|$|`|\\*|/|,|\\.))',
      'g'
    ),
    (tudo, antes, achado, deslocamento) => {
      if (dentroDeLink(texto, deslocamento)) return tudo;
      return antes + p;
    }
  );

  return saida;
}

/** Aplica em {text}, {caption} ou string. */
function aplicarConteudo (conteudo, ctx) {
  if (!conteudo) return conteudo;
  if (typeof conteudo === 'string') return aplicar(conteudo, ctx);
  const copia = { ...conteudo };
  for (const chave of ['text', 'caption']) {
    if (typeof copia[chave] === 'string') copia[chave] = aplicar(copia[chave], ctx);
  }
  return copia;
}

module.exports = { aplicar, aplicarConteudo, prefixoDe, ACEITOS };
