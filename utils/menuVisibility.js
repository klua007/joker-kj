/**
 * utils/menuVisibility.js — QUEM PODE VER CADA COMANDO NO MENU.
 *
 * Fonte única para os três renderizadores (TEXTO, BOTÃO e HTML). Antes cada um
 * listava o catálogo inteiro: um membro comum via `&backup`, `&modohtml`,
 * `&identidade` e outros 68 comandos de dono — e 102 de admin — mesmo sem poder
 * executá-los. A execução sempre barrou (handlers/commandHandler.checkGate),
 * mas o menu mentia.
 *
 * A REGRA É A MESMA DO `checkGate` — copiar a condição para cá é o que evita o
 * menu mostrar uma coisa e o comando responder outra:
 *
 *   ownerOnly → só o dono;
 *   adminOnly → dono, ou admin/X9 dentro do grupo.
 *
 * O que NÃO entra aqui de propósito:
 *   - `groupOnly` / `privateOnly`: é o CHAT que decide, não a pessoa. Esconder
 *     `&bc` no privado faria o comando "sumir" para quem é admin de grupo;
 *   - `botAdmin`: depende de o bot ser admin NAQUELE grupo, o que muda sozinho
 *     e não é permissão de quem está lendo;
 *   - VIP/aluguel: são liberações por plano, já explicadas no próprio comando.
 *
 * Qualquer falha aqui devolve `true` (mostra o comando): um erro de permissão
 * nunca deve esvaziar o menu de alguém.
 */

'use strict';

/** O dono? Aceita tanto `ctx.isOwner` (já resolvido) quanto o cargo. */
function ehDono(ctx) {
  if (!ctx) return false;
  if (ctx.isOwner === true) return true;
  try {
    return require('./permissions').getRole(ctx) === 'owner';
  } catch (_) {
    return false;
  }
}

/**
 * Moderação do grupo? Mesma condição do gate: admin (ou X9) E dentro de grupo.
 * Em privado não existe admin, então comando `adminOnly` não é listado.
 */
function ehAdmin(ctx) {
  if (!ctx) return false;
  if (ehDono(ctx)) return true;
  if (!ctx.isGroup) return false;
  return Boolean(ctx.isAdmin || ctx.isX9);
}

/** O comando pode aparecer no menu desta pessoa? */
function podeVer(cmd, ctx) {
  if (!cmd) return false;
  if (cmd.hidden) return false;
  try {
    if (cmd.ownerOnly && !ehDono(ctx)) return false;
    if (cmd.adminOnly && !ehAdmin(ctx)) return false;
  } catch (_) {
    return true;
  }
  return true;
}

/** Filtra uma lista de comandos (aceita `undefined`). */
function filtrar(cmds, ctx) {
  return (Array.isArray(cmds) ? cmds : []).filter((cmd) => podeVer(cmd, ctx));
}

/**
 * Filtra as categorias no formato do menu (`[[id, comandos, título], …]` ou
 * `Map`), descartando categoria que ficou sem nenhum comando visível.
 * @returns {{categorias:Array, total:number}}
 */
function filtrarCategorias(cats, ctx) {
  const entries =
    cats instanceof Map ? [...cats.entries()] : Array.isArray(cats) ? cats : [];

  const categorias = [];
  let total = 0;

  for (const entrada of entries) {
    if (!entrada) continue;
    const id = entrada[0];
    const comandos = filtrar(entrada[1], ctx);
    if (!comandos.length) continue;
    total += comandos.length;
    categorias.push([id, comandos, entrada[2]]);
  }

  return { categorias, total };
}

module.exports = { ehDono, ehAdmin, podeVer, filtrar, filtrarCategorias };
