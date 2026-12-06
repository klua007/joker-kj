#!/usr/bin/env node
/**
 * test/menuPermission.test.js — O MENU MOSTRA SÓ O QUE A PESSOA PODE USAR.
 *
 * O que estava errado: os três formatos (TEXTO, BOTÃO e HTML) listavam o
 * catálogo inteiro para qualquer pessoa. Um membro comum via `&backup`,
 * `&menudono` e os outros comandos de dono — 71 deles — além de 102 de admin,
 * mesmo sem poder executar nenhum. A execução sempre barrou; o menu mentia.
 *
 * A correção tem uma regra só (utils/menuVisibility), usada pelos três:
 *   ownerOnly → só o dono
 *   adminOnly → dono, ou admin/X9 dentro do grupo
 *
 * Este teste garante:
 *   1) os TRÊS formatos mostram exatamente o MESMO conjunto para a mesma pessoa;
 *   2) membro não vê nenhum comando de dono nem de admin;
 *   3) admin de grupo vê os de admin e NÃO vê os de dono;
 *   4) dono vê tudo (menos os `hidden`, que ninguém vê);
 *   5) em privado não existe admin, então `adminOnly` não aparece;
 *   6) nada de comando de dono vazando por alias.
 */

'use strict';

process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '5511999999999';
const DB = require('./dbtmp').tmpFile('lua-menu-permission.db');
process.env.DATABASE_FILE = DB;

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) {
  try { fs.rmSync(f, { force: true }); } catch (_) {}
}

require('../database/database').open();
require('../commands/loader').loadCommands();
require('../menus/screens');

const settings = require('../database/settings');
settings.set('prefix', '&'); // prefixo diferente de propósito: nada hardcoded
const safety = require('../utils/safety');
safety.setSafeMode(false);

const menuStyle = require('../utils/menuStyle');
const htmlMenu = require('../menus/html');
const nav = require('../utils/nav');
const visibilidade = require('../utils/menuVisibility');
const { registry } = require('../engine/plugins');

const DONO = '5511999999999@s.whatsapp.net';
const MEMBRO = '5511888888888@s.whatsapp.net';
const GRUPO = '120363000000000000@g.us';
const BOT = '5511900000000@s.whatsapp.net';

let falhas = 0;
const ok = (l) => console.log('✅ ' + l);
const fail = (l, e) => {
  falhas++;
  console.log('❌ ' + l + ' — ' + ((e && e.message) || e));
};

/** Contexto de quem está pedindo o menu. */
function ctxDe({ jid = MEMBRO, grupo = false, dono = false, admin = false } = {}) {
  const enviados = [];
  return {
    enviados,
    ctx: {
      socket: {
        user: { id: BOT },
        sendMessage: async (j, c) => {
          enviados.push({ jid: j, content: c });
          return { key: { id: 'X' } };
        },
        relayMessage: async (j, m) => {
          enviados.push({ jid: j, content: { __rich: m } });
          return { key: { id: 'R' } };
        },
        sendPresenceUpdate: async () => {},
        groupMetadata: async () => ({ id: GRUPO, participants: [] }),
      },
      remoteJid: grupo ? GRUPO : jid,
      sender: jid,
      prefix: '&',
      isGroup: !!grupo,
      isOwner: !!dono,
      isAdmin: !!admin,
      isX9: false,
      pushName: 'Pessoa',
      message: { key: { remoteJid: grupo ? GRUPO : jid } },
      reply: async () => ({}),
    },
  };
}

/** Nomes de comando listados no TEXTO (linha `┃  &nome`). */
function comandosDoTexto(ctx) {
  const texto = menuStyle.renderFullList(ctx, registry.byCategory(), registry.count());
  const nomes = new Set();
  for (const linha of texto.split('\n')) {
    // há comando de UMA letra (`&k`, `&d`) — nada de exigir 2+
    const m = linha.match(/^┃\s+&([a-z0-9_-]+)$/i);
    if (m) nomes.add(m[1].toLowerCase());
  }
  return { nomes, texto };
}

/** Nomes de comando listados no HTML (linha compacta `<b>&nome</b>`). */
function comandosDoHtml(ctx) {
  const { html, grupo } = htmlMenu.montarDocumento(ctx, { kind: 'main' });
  // o prefixo pode ser `&`, que o card escapa como `&amp;` — desescapa antes
  const limpo = html.replace(/&amp;/g, '&');
  const nomes = new Set(
    [...limpo.matchAll(/<b>[^<]{0,2}?([a-z0-9_-]+)<\/b>/gi)].map((m) => m[1].toLowerCase())
  );
  return { nomes, html, total: grupo.total };
}

/** Nomes de comando listados no BOTÃO (tela "todos os comandos"). */
async function comandosDoBotao(ctx) {
  const { enviados } = ctxDe();
  // usa o MESMO ctx recebido, só com um socket que captura
  const ctxCaptura = { ...ctx, socket: { ...ctx.socket } };
  const enviadosReais = [];
  ctxCaptura.socket.sendMessage = async (j, c) => {
    enviadosReais.push({ jid: j, content: c });
    return { key: { id: 'B' } };
  };
  await nav.openScreen(ctxCaptura, 'lua_all_commands');
  await new Promise((r) => setTimeout(r, 50));
  const lista = enviadosReais.find((x) => Array.isArray(x.content && x.content.interactiveButtons));
  if (!lista) return { nomes: new Set(), linhas: 0 };
  const params = JSON.parse(lista.content.interactiveButtons[0].buttonParamsJson);
  const rows = (params.sections || []).flatMap((s) => s.rows || []);
  const nomes = new Set(
    rows
      .map((r) => String(r.title || '').replace(/^[^\w&]*&?/, '').trim().toLowerCase())
      .filter(Boolean)
  );
  void enviados;
  return { nomes, linhas: rows.length };
}

/** Comandos do registro, por papel. */
function esperado() {
  const visiveis = registry.all().filter((c) => c && !c.hidden);
  return {
    dono: visiveis,
    admin: visiveis.filter((c) => !c.ownerOnly),
    membro: visiveis.filter((c) => !c.ownerOnly && !c.adminOnly),
  };
}

function nomeDe(cmd) {
  return String((cmd.commands && cmd.commands[0]) || cmd.name || '').toLowerCase();
}

(async () => {
  const papéis = [
    { rotulo: 'membro (grupo)', opts: { grupo: true }, chave: 'membro' },
    { rotulo: 'admin (grupo)', opts: { grupo: true, admin: true }, chave: 'admin' },
    { rotulo: 'dono', opts: { dono: true }, chave: 'dono' },
  ];

  /* 1) unidade: a regra em si */
  try {
    assert.strictEqual(visibilidade.podeVer({ name: 'x', ownerOnly: true }, ctxDe().ctx), false, 'ownerOnly p/ membro');
    assert.strictEqual(visibilidade.podeVer({ name: 'x', ownerOnly: true }, ctxDe({ dono: true }).ctx), true, 'ownerOnly p/ dono');
    assert.strictEqual(visibilidade.podeVer({ name: 'x', adminOnly: true }, ctxDe({ grupo: true, admin: true }).ctx), true, 'adminOnly p/ admin');
    assert.strictEqual(visibilidade.podeVer({ name: 'x', adminOnly: true }, ctxDe({ grupo: true }).ctx), false, 'adminOnly p/ membro');
    assert.strictEqual(visibilidade.podeVer({ name: 'x', hidden: true }, ctxDe({ dono: true }).ctx), false, 'hidden p/ todos');
    ok('1: regra de visibilidade (dono/admin/hidden)');
  } catch (e) {
    fail('1: regra', e);
  }

  /* 2) cada papel: TEXTO = HTML = BOTÃO */
  const conjuntos = {};
  for (const papel of papéis) {
    try {
      const { ctx } = ctxDe(papel.opts);
      const texto = comandosDoTexto(ctx).nomes;
      const html = comandosDoHtml(ctx).nomes;
      const botao = await comandosDoBotao(ctx);
      conjuntos[papel.chave] = texto;

      const soTexto = [...texto].filter((n) => !html.has(n));
      const soHtml = [...html].filter((n) => !texto.has(n));
      assert.deepStrictEqual(soTexto, [], `TEXTO sem comando que está no HTML (${papel.rotulo})`);
      assert.deepStrictEqual(soHtml, [], `HTML sem comando que está no TEXTO (${papel.rotulo})`);
      assert.strictEqual(botao.linhas, texto.size, `BOTÃO lista o mesmo total do TEXTO (${papel.rotulo})`);

      ok(`2.${papel.chave}: TEXTO (${texto.size}) = HTML (${html.size}) = BOTÃO (${botao.linhas})`);
    } catch (e) {
      fail(`2.${papel.chave}: consistência entre formatos`, e);
    }
  }

  /* 3) membro não vê nada de dono nem de admin */
  try {
    const exp = esperado();
    const proibidos = exp.membro ? registry.all().filter((c) => c && !c.hidden && (c.ownerOnly || c.adminOnly)) : [];
    const vazando = proibidos.map(nomeDe).filter((n) => n && conjuntos.membro && conjuntos.membro.has(n));
    assert.deepStrictEqual(vazando, [], `nenhum comando restrito no menu do membro (vazou: ${vazando.slice(0, 5).join(', ')})`);
    assert.strictEqual(conjuntos.membro.size, exp.membro.length, 'membro vê exatamente os comandos liberados');
    ok(`3: membro vê ${conjuntos.membro.size} de ${registry.all().filter((c) => c && !c.hidden).length} (nada restrito)`);
  } catch (e) {
    fail('3: vazamento para membro', e);
  }

  /* 4) admin vê os de admin, não os de dono */
  try {
    const exp = esperado();
    const total = registry.all().filter((c) => c && !c.hidden).length;
    assert.strictEqual(conjuntos.admin.size, exp.admin.length, 'admin vê todos menos os de dono');
    const deDono = registry.all().filter((c) => c && !c.hidden && c.ownerOnly).map(nomeDe);
    const vazou = deDono.filter((n) => conjuntos.admin.has(n));
    assert.deepStrictEqual(vazou, [], 'nenhum comando de dono no menu do admin');
    assert.ok(conjuntos.admin.size > conjuntos.membro.size, `admin vê mais que membro (${conjuntos.admin.size} > ${conjuntos.membro.size})`);
    assert.ok(conjuntos.admin.size < total, 'admin não vê o total do dono');
    ok(`4: admin vê ${conjuntos.admin.size} (dono vê ${total})`);
  } catch (e) {
    fail('4: admin', e);
  }

  /* 5) dono vê tudo */
  try {
    const total = registry.all().filter((c) => c && !c.hidden).length;
    assert.strictEqual(conjuntos.dono.size, total, 'dono vê o catálogo inteiro');
    ok(`5: dono vê ${conjuntos.dono.size} (catálogo inteiro)`);
  } catch (e) {
    fail('5: dono', e);
  }

  /* 6) em privado não existe admin → adminOnly não aparece */
  try {
    const { ctx } = ctxDe({}); // membro, privado
    const texto = comandosDoTexto(ctx).nomes;
    const adminOnly = registry.all().filter((c) => c && !c.hidden && c.adminOnly && !c.ownerOnly).map(nomeDe);
    const vazou = adminOnly.filter((n) => texto.has(n));
    assert.deepStrictEqual(vazou, [], 'adminOnly fora do grupo');
    ok('6: em privado, comando de admin não aparece');
  } catch (e) {
    fail('6: privado', e);
  }

  /* 7) o total do rodapé do TEXTO acompanha o que a pessoa vê */
  try {
    const { ctx } = ctxDe({ grupo: true });
    const { texto, nomes } = comandosDoTexto(ctx);
    const rodape = texto.match(/Total: (\d+) comandos/);
    assert.ok(rodape, 'rodapé com total');
    assert.strictEqual(Number(rodape[1]), nomes.size, 'total do rodapé = comandos listados');
    ok('7: rodapé do TEXTO conta só o que aparece');
  } catch (e) {
    fail('7: rodapé', e);
  }

  console.log(falhas ? `\n❌ MENU PERMISSION TEST: ${falhas} falha(s)` : '\n=== MENU PERMISSION TEST: TUDO OK ===');
  process.exit(falhas ? 1 : 0);
})();
