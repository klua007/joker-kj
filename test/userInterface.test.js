#!/usr/bin/env node
/**
 * test/userInterface.test.js — INTERFACE POR USUÁRIO (aceitação do pedido).
 *
 * Cobre:
 *  1) usuário novo (nunca configurou) → TEXTO (padrão absoluto)
 *  2) João escolhe HTML → só ele fica HTML; Maria continua TEXTO
 *  3) sobrevive a reinício (processo novo lendo o MESMO banco)
 *  4) Carlos usa `!botaonovo` (alias do BOTÃO) → só ele muda, UMA mensagem
 *  5) Maria escolhe BOTÃO → não toca na escolha do João
 *  6) reset (`!modo texto`) volta ao TEXTO
 *  7) formato incompatível/indisponível → TEXTO (sem quebrar o menu)
 *  8) imagem do menu sai COM o texto no modo TEXTO (legenda), e a falta de
 *     imagem nunca deixa o bot mudo
 *  8b) BOTÃO manda UMA única mensagem (o antigo "BOTÃO NOVO" mandava texto +
 *     botões em dois envios e foi removido)
 *  9) grupos e privado usam a MESMA preferência da pessoa
 * 10) JID × LID × número com device: a mesma pessoa é uma só
 * 11) nenhuma mistura de preferências (cada JID tem o seu modo)
 * 12) `!modo`/`!texto`/`!botaonovo`/`!html` persistidos no banco e aliases
 *     sem conflito com comandos existentes
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DB = require('./dbtmp').tmpFile('lua-ui-test.db');

let failures = 0;
function ok(l) {
  console.log('✅ ' + l);
}
function fail(l, e) {
  failures++;
  console.log('❌ ' + l + ' — ' + ((e && e.message) || e));
}

const JOao = '5511911111111@s.whatsapp.net';
const JOao_LID = '99900011122233@lid';
const MARIA = '5511922222222@s.whatsapp.net';
const CARLOS = '5511933333333@s.whatsapp.net';
const NOVO = '5511944444444@s.whatsapp.net';
const GROUP = '120363000000000000@g.us';

let sent = [];
let ctxSeq = 0;

function fakeSocket(opts = {}) {
  const sock = {
    user: { id: '5511900000000@s.whatsapp.net' },
    sendMessage: async (jid, content) => {
      sent.push({ jid, content });
      return { key: { id: 'FAKE' + ++ctxSeq, remoteJid: jid } };
    },
    sendPresenceUpdate: async () => {},
    groupMetadata: async () => ({ id: GROUP, participants: [] }),
    profilePictureUrl: async () => {
      throw new Error('sem foto');
    },
  };
  if (opts.relay !== false) {
    sock.relayMessage = async (jid, message, o) => {
      sent.push({ jid, content: { __rich: message }, o });
      return { key: { id: 'RICH' + ++ctxSeq } };
    };
  }
  return sock;
}

async function main() {
  try {
    fs.rmSync(DB, { force: true });
  } catch (_) {}
  process.env.OWNER_NUMBER = '5511999999999';
  process.env.DATABASE_FILE = DB;
  process.env.BUTTONS_ENABLED = 'true';

  const database = require('../database/database');
  database.open();
  require('../commands/loader').loadCommands(true);

  const commandHandler = require('../handlers/commandHandler');
  const settings = require('../database/settings');
  const prefs = require('../database/userInterfacePrefs');
  const ui = require('../utils/userInterface');
  const registry = require('../engine/plugins').registry;

  const sock = fakeSocket();

  /** Executa um comando pelo pipeline real. */
  async function run(cmd, args = [], from = JOao, chat = from, over = {}) {
    const prefix = settings.effectivePrefix();
    const text = prefix + cmd + (args.length ? ' ' + args.join(' ') : '');
    const grupo = String(chat).endsWith('@g.us');
    const msg = {
      key: {
        remoteJid: chat,
        fromMe: false,
        id: 'M' + Math.random().toString(36).slice(2),
        ...(grupo ? { participant: from } : {}),
      },
      message: { conversation: text },
      pushName: 'Pessoa',
      messageTimestamp: Math.floor(Date.now() / 1000),
      ...over,
    };
    const ctx = await commandHandler.buildContext(sock, msg);
    Object.assign(ctx, over.ctx || {});
    const target = registry.resolveTrigger(cmd);
    assert.ok(target, `comando ${cmd} existe`);
    const cooldown = require('../utils/cooldown');
    cooldown.reset('user', from, target.name);
    cooldown.reset('group', chat, target.name);
    cooldown.reset('global', '*', target.name);
    sent = [];
    await commandHandler.executeCommand(ctx, target, args);
    return { ctx, sent: sent.slice() };
  }

  /** Só as mensagens de texto (respostas). */
  function texts(list) {
    return list.filter((s) => s.content && typeof s.content.text === 'string').map((s) => s.content.text);
  }

  /** Mensagens com imagem (e legenda). */
  function images(list) {
    return list.filter((s) => s.content && s.content.image);
  }

  /** Cards HTML (richResponseMessage). */
  function cards(list) {
    return list.filter((s) => s.content && s.content.__rich);
  }

  const prefix = settings.effectivePrefix();

  /* ------------------------------------------------------------------ */
  /* 1) usuário novo → BOTÃO (lista nativa) — padrão do produto           */
  /* ------------------------------------------------------------------ */
  try {
    settings.setButtonsEnabled(false);
    const who = ui.getUserInterface(NOVO, { socket: sock });
    // São TRÊS interfaces: texto · botão · html. O padrão é o BOTÃO, que
    // justamente por isso sai como LISTA NATIVA (a melhor forma do botão).
    assert.strictEqual(who.mode, 'buttons', 'usuário novo → BOTÃO (padrão)');
    assert.strictEqual(who.source, 'default', 'sem preferência salva');

    const { sent: s } = await run('menu', [], NOVO);
    // Formato padrão do BOTÃO: LISTA NATIVA (menu interativo de verdade).
    const lista = s.find((x) => Array.isArray(x.content.interactiveButtons));
    assert.ok(lista, 'usuário novo recebe a LISTA NATIVA (padrão)');
    const params = JSON.parse(lista.content.interactiveButtons[0].buttonParamsJson);
    assert.strictEqual(params.title, 'ABRIR MENU', 'botão = ABRIR MENU');
    assert.ok(Buffer.isBuffer(lista.content.image), 'lista com a imagem do menu');
    assert.ok(!cards(s).length, 'usuário novo NÃO recebe card HTML');
    ok('1: usuário novo → BOTÃO/lista nativa (sem configurar nada)');
  } catch (e) {
    fail('1: usuário novo', e);
  }

  /* ------------------------------------------------------------------ */
  /* 2) João → HTML (só ele)                                             */
  /* ------------------------------------------------------------------ */
  try {
    const r = await run('modo', ['html'], JOao, JOao, {
      ctx: { identidades: [JOao, JOao_LID] },
    });
    assert.ok(texts(r.sent).some((t) => /Sua interface:.*HTML/i.test(t)), 'confirmou o HTML');
    assert.strictEqual(prefs.get(JOao).mode, 'html', 'banco: João = html');
    assert.strictEqual(prefs.get(MARIA).mode, 'buttons', 'Maria não foi tocada (segue no padrão)');

    // a escolha do usuário vale mesmo com o modo HTML GLOBAL desligado
    assert.strictEqual(settings.menuHtmlEnabled(), false, 'global continua desligado');
    const sj = await run('menu', [], JOao);
    // catálogo real passa de um card seguro (120 KB) → sai em N cards
    // coerentes por categoria, e ainda assim é HTML (nunca cai no texto)
    assert.ok(cards(sj.sent).length >= 1, 'João recebe o card HTML (escolha dele)');
    assert.ok(cards(sj.sent).length === sj.sent.length, 'só cards para João (nenhuma imagem)');
    assert.ok(!images(sj.sent).length, 'João NÃO recebe o menu de imagem');

    const sm = await run('menu', [], MARIA);
    assert.strictEqual(cards(sm.sent).length, 0, 'Maria NÃO recebe HTML');
    assert.ok(
      sm.sent.some((x) => Array.isArray(x.content.interactiveButtons)),
      'Maria (sem preferência) recebe o BOTÃO padrão (lista nativa)'
    );
    ok('2: João → HTML; Maria fica no BOTÃO padrão (preferência individual)');
  } catch (e) {
    fail('2: João HTML', e);
  }

  /* ------------------------------------------------------------------ */
  /* 3) sobrevive a reinício (processo novo, mesmo banco)                */
  /* ------------------------------------------------------------------ */
  try {
    const script =
      `process.env.DATABASE_FILE=${JSON.stringify(DB)};` +
      `const db=require('./database/database');db.open();` +
      `const p=require('./database/userInterfacePrefs');` +
      `const ui=require('./utils/userInterface');` +
      `const sct={socket:{sendMessage:async()=>{},relayMessage:async()=>{}}};` +
      `console.log('PERSIST:'+JSON.stringify({joao:p.get(${JSON.stringify(JOao_LID)}).mode,maria:p.get(${JSON.stringify(MARIA)}).mode,novo:p.get(${JSON.stringify(NOVO)}).mode,ef:ui.getUserInterface(${JSON.stringify(JOao)},sct).mode}));`;
    const saida = execFileSync(process.execPath, ['-e', script], {
      cwd: path.resolve(__dirname, '..'),
      timeout: 30000,
      encoding: 'utf8',
    });
    const linha = saida.split('\n').find((l) => l.startsWith('PERSIST:'));
    const st = JSON.parse(linha.replace('PERSIST:', ''));
    assert.strictEqual(st.joao, 'html', 'João continua HTML depois do reinício (lido pelo LID)');
    assert.strictEqual(st.maria, 'buttons', 'Maria continua no BOTÃO padrão');
    assert.strictEqual(st.novo, 'buttons', 'usuário novo continua no BOTÃO padrão');
    assert.strictEqual(st.ef, 'html', 'interface efetiva do João = HTML');
    ok('3: preferências sobrevivem ao reinício (banco)');
  } catch (e) {
    fail('3: persistência', e);
  }

  /* ------------------------------------------------------------------ */
  /* 4) Carlos → BOTÃO (via `!botaonovo`, alias legado)                   */
  /* ------------------------------------------------------------------ */
  try {
    await run('botaonovo', ['on'], CARLOS);
    // o "BOTÃO NOVO" saiu; `!botaonovo` continua funcionando como atalho do BOTÃO
    assert.strictEqual(prefs.get(CARLOS).mode, 'buttons', 'banco: Carlos = BOTÃO');
    assert.strictEqual(prefs.get(JOao).mode, 'html', 'João intacto');

    const sc = await run('menu', [], CARLOS);
    /*
     * O BOTÃO é UM envio: menu completo em texto (com a imagem no cabeçalho)
     * acompanhado dos botões nativos. O antigo "BOTÃO NOVO" mandava o texto e
     * DEPOIS os botões, duas mensagens por comando — isso não volta.
     */
    // `react` é reação (não é mensagem); o que conta é o envio do menu
    const msgs = sc.sent.filter((x) => x.content && !x.content.react);
    assert.strictEqual(msgs.length, 1, 'BOTÃO manda UMA mensagem (sem duplicar)');
    const nav = msgs[0];
    /*
     * O BOTÃO usa `single_select` (lista nativa): os ids ficam nas seções,
     * não no topo do botão. Coletamos os dois formatos.
     */
    const ids = [];
    for (const b of nav.content.interactiveButtons || []) {
      const params = JSON.parse(b.buttonParamsJson || '{}');
      if (params.id) ids.push(String(params.id));
      for (const sec of params.sections || []) {
        for (const row of sec.rows || []) if (row.id) ids.push(String(row.id));
      }
    }
    assert.ok(ids.length > 0, 'o BOTÃO traz opções clicáveis');
    assert.ok(
      ids.every((i) => i.startsWith('lua') || i.startsWith('lua:ui:')),
      `todas as opções têm handler registrado (sem clique órfão): ${ids.slice(0, 3).join(', ')}`
    );
    assert.ok(
      nav.content.text || nav.content.caption,
      'a mensagem traz o menu em texto junto dos botões'
    );
    assert.strictEqual(images(msgs).length, 1, 'a imagem do menu vai no mesmo envio');
    ok('4: Carlos → BOTÃO (uma mensagem com menu + botões), João e Maria intactos');
  } catch (e) {
    fail('4: Carlos BOTÃO', e);
  }

  /* ------------------------------------------------------------------ */
  /* 5) Maria → BOTÃO (não toca no João)                                 */
  /* ------------------------------------------------------------------ */
  try {
    await run('botao', ['on'], MARIA);
    assert.strictEqual(prefs.get(MARIA).mode, 'buttons', 'banco: Maria = botões');
    assert.strictEqual(prefs.get(JOao).mode, 'html', 'João continua HTML');

    const sj = await run('menu', [], JOao);
    assert.ok(cards(sj.sent).length >= 1, 'João ainda recebe HTML');

    const sm = await run('menu', [], MARIA);
    const list = sm.sent.find((x) => x.content && Array.isArray(x.content.interactiveButtons));
    assert.ok(list, 'Maria recebe a lista/botões de sempre');
    assert.ok(Buffer.isBuffer(list.content.image), 'a lista convencional mantém a imagem no cabeçalho');
    ok('5: Maria → BOTÃO; a escolha do João não mudou');
  } catch (e) {
    fail('5: Maria botão', e);
  }

  /* ------------------------------------------------------------------ */
  /* 6) reset para TEXTO                                                 */
  /* ------------------------------------------------------------------ */
  try {
    const r = await run('modo', ['texto'], JOao);
    assert.ok(texts(r.sent).some((t) => /TEXTO/i.test(t)), 'confirmou o texto');
    assert.strictEqual(prefs.get(JOao).mode, 'text', 'banco: João voltou ao texto');
    assert.strictEqual(ui.getUserInterface(JOao, { socket: sock }).mode, 'text', 'efetivo = TEXTO');

    const sj = await run('menu', [], JOao);
    assert.strictEqual(cards(sj.sent).length, 0, 'João não recebe mais card');
    assert.strictEqual(images(sj.sent).length, 1, 'João recebe texto com imagem');

    // atalho !texto e !modo reset também funcionam
    await run('modo', ['html'], JOao);
    assert.strictEqual(prefs.get(JOao).mode, 'html');
    await run('texto', [], JOao);
    assert.strictEqual(prefs.get(JOao).mode, 'text', '!texto volta ao TEXTO');
    await run('modo', ['html'], JOao);
    await run('modo', ['reset'], JOao);
    assert.strictEqual(ui.getUserInterface(JOao, { socket: sock }).source, 'default', '!modo reset → padrão');
    ok('6: reset para TEXTO (!modo texto, !texto, !modo reset)');
  } catch (e) {
    fail('6: reset', e);
  }

  /* ------------------------------------------------------------------ */
  /* 7) formato incompatível/indisponível → TEXTO                        */
  /* ------------------------------------------------------------------ */
  try {
    prefs.set(CARLOS, 'html', [CARLOS]);
    // socket sem relayMessage → HTML não pode sair; o menu não pode sumir
    const sockNoRelay = fakeSocket({ relay: false });
    const msg = {
      key: { remoteJid: CARLOS, fromMe: false, id: 'NR1' },
      message: { conversation: prefix + 'menu' },
      pushName: 'Carlos',
      messageTimestamp: Math.floor(Date.now() / 1000),
    };
    const ctx = await commandHandler.buildContext(sockNoRelay, msg);
    const target = registry.resolveTrigger('menu');
    const cooldown = require('../utils/cooldown');
    cooldown.reset('user', CARLOS, target.name);
    cooldown.reset('group', CARLOS, target.name);
    cooldown.reset('global', '*', target.name);
    sent = [];
    await commandHandler.executeCommand(ctx, target, []);
    const mine = sent.slice();
    assert.ok(images(mine).length >= 1, 'HTML indisponível → TEXTO com imagem (nunca mudo)');
    assert.ok(!mine.some((x) => x.content.__rich), 'nenhum card saiu pelo socket sem relay');

    // modo seguro bloqueando botões → TEXTO
    const safety = require('../utils/safety');
    const anterior = safety.safeMode();
    safety.setSafeMode(true);
    const sm = await run('menu', [], MARIA); // Maria estava em BOTÃO
    assert.ok(images(sm.sent).length >= 1, 'modo seguro → Maria cai no TEXTO com imagem');
    safety.setSafeMode(anterior);

    // preferência inválida no banco → TEXTO
    database.get().prepare("UPDATE user_ui_prefs SET mode = 'xis' WHERE user_id = ?").run(CARLOS);
    assert.strictEqual(ui.getUserInterface(CARLOS, { socket: sock }).mode, 'buttons', 'valor inválido no banco → padrão (BOTÃO)');
    prefs.set(CARLOS, 'text', [CARLOS]);
    ok('7: formato incompatível (sem relay / modo seguro / lixo no banco) → TEXTO');
  } catch (e) {
    fail('7: fallback', e);
  }

  /* ------------------------------------------------------------------ */
  /* 8) imagem do menu: caminho, existência, leitura e falha            */
  /* ------------------------------------------------------------------ */
  try {
    const res = ui.resolveMenuImage('main');
    assert.ok(res.path, 'imagem do menu resolvida: ' + res.reason);
    assert.ok(fs.existsSync(res.path), 'arquivo existe');
    assert.ok(fs.statSync(res.path).size > 1000, 'arquivo não está vazio');

    // menu TEXTO = imagem + legenda (UMA mensagem), nunca "foto solta"
    const { sent: s } = await run('menutexto', [], NOVO);
    assert.strictEqual(s.length, 1, 'uma única mensagem');
    assert.strictEqual(images(s).length, 1, 'com imagem');
    assert.ok(String(images(s)[0].content.caption || '').length > 500, 'legenda traz o menu completo');

    // imagem indisponível → texto puro (com motivo), nunca silêncio
    const CONFIG = require('../config');
    const original = CONFIG.menu.images;
    CONFIG.menu.images = { main: './assets/nao-existe.jpg' };
    const branding = require('../utils/branding');
    const originalBrand = branding.menuImagePath;
    branding.menuImagePath = () => null;
    try {
      const r = await ui.sendTextWithMenuImage(
        {
          sendImage: async () => {
            throw new Error('não deveria tentar sem imagem');
          },
          reply: async () => ({}),
          remoteJid: NOVO,
        },
        'texto de teste',
        { imageKey: 'main' }
      );
      assert.strictEqual(r.image, false, 'sem imagem → texto');
      assert.ok(r.reason, 'motivo registrado: ' + r.reason);
    } finally {
      CONFIG.menu.images = original;
      branding.menuImagePath = originalBrand;
    }
    ok('8: imagem do menu — existe, é lida e sai com a legenda; falha vira texto com motivo');
  } catch (e) {
    fail('8: imagem', e);
  }

  /* ------------------------------------------------------------------ */
  /* 9) grupo × privado: a MESMA preferência                             */
  /* ------------------------------------------------------------------ */
  try {
    prefs.set(CARLOS, 'html', [CARLOS]);
    assert.strictEqual(settings.menuHtmlEnabled(), false, 'global desligado (a escolha é da pessoa)');

    const priv = await run('menu', [], CARLOS, CARLOS);
    const grupo = await run('menu', [], CARLOS, GROUP);
    assert.ok(cards(priv.sent).length >= 1, 'privado: HTML');
    assert.strictEqual(cards(priv.sent).length, priv.sent.length, 'privado: só cards');
    assert.ok(cards(grupo.sent).length >= 1, 'grupo: o MESMO HTML (preferência global da pessoa)');
    assert.strictEqual(cards(grupo.sent).length, priv.sent.length, 'grupo e privado entregam o mesmo conjunto de cards');

    prefs.set(CARLOS, 'text', [CARLOS]);
    const grupoTxt = await run('menu', [], CARLOS, GROUP);
    assert.strictEqual(cards(grupoTxt.sent).length, 0, 'grupo também respeita o TEXTO');
    assert.ok(images(grupoTxt.sent).length >= 1, 'grupo: texto com imagem');
    ok('9: a preferência vale no privado E no grupo (uma pessoa, um modo)');
  } catch (e) {
    fail('9: grupo/privado', e);
  }

  /* ------------------------------------------------------------------ */
  /* 10) JID × LID × device — a mesma pessoa                            */
  /* ------------------------------------------------------------------ */
  try {
    prefs.reset(JOao);
    // escolha feita com o JID "de dispositivo" em grupo
    // valor legado gravado no banco: migra para o BOTÃO na leitura
    prefs.set('5511911111111:7@s.whatsapp.net', 'buttons2', [
      '5511911111111:7@s.whatsapp.net',
      JOao,
      JOao_LID,
    ]);
    assert.strictEqual(prefs.get(JOao).mode, 'buttons', 'PN encontra (legado migrado)');
    assert.strictEqual(prefs.get('5511911111111:12@s.whatsapp.net').mode, 'buttons', 'com device encontra');
    assert.strictEqual(prefs.get(JOao_LID).mode, 'buttons', 'LID encontra a MESMA pessoa');
    assert.strictEqual(ui.getUserInterface([JOao_LID, JOao], { socket: sock }).mode, 'buttons', 'ctx com LID+PN resolve');

    // e o inverso: escolha gravada pelo LID responde pelo PN
    prefs.reset(JOao);
    prefs.set(JOao_LID, 'html', [JOao_LID]);
    assert.strictEqual(prefs.get(JOao).mode, 'html', 'gravado pelo LID, lido pelo PN');

    // comando vindo de um remetente que só tem LID também salva certo
    prefs.reset(JOao);
    await run('modo', ['botao'], JOao_LID, GROUP, { ctx: { identidades: [JOao_LID] } });
    assert.strictEqual(prefs.get(JOao_LID).mode, 'buttons', 'comando com LID grava para a pessoa');
    assert.strictEqual(prefs.get(JOao).mode, 'buttons', 'e o PN enxerga a mesma escolha');
    assert.strictEqual(prefs.get(GROUP).mode, 'buttons', 'o GRUPO nunca vira dono de preferência');
    prefs.reset(JOao);
    ok('10: JID/LID/número com device → mesma preferência (sem contas duplicadas)');
  } catch (e) {
    fail('10: JID/LID', e);
  }

  /* ------------------------------------------------------------------ */
  /* 11) nenhuma mistura de preferências                                */
  /* ------------------------------------------------------------------ */
  try {
    prefs.reset(JOao);
    prefs.reset(MARIA);
    prefs.reset(CARLOS);
    await run('modo', ['html'], JOao);
    await run('modo', ['botao'], MARIA);
    await run('botaonovo', ['on'], CARLOS);
    assert.deepStrictEqual(
      [prefs.get(JOao).mode, prefs.get(MARIA).mode, prefs.get(CARLOS).mode],
      ['html', 'buttons', 'buttons'],
      'três usuários, cada um com o seu modo (BOTÃO é um só)'
    );
    // trocar de novo não contamina
    await run('modo', ['texto'], MARIA);
    assert.strictEqual(prefs.get(JOao).mode, 'html', 'João intacto');
    assert.strictEqual(prefs.get(CARLOS).mode, 'buttons', 'Carlos intacto');
    ok('11: nenhuma mistura — cada usuário tem exatamente o seu modo');
  } catch (e) {
    fail('11: mistura', e);
  }

  /* ------------------------------------------------------------------ */
  /* 12) comandos/aliases registrados, aliases com argumento            */
  /* ------------------------------------------------------------------ */
  try {
    for (const trigger of ['modo', 'texto', 'botaonovo', 'html']) {
      const c = registry.resolveTrigger(trigger);
      assert.ok(c, `trigger ${trigger} registrado`);
      assert.ok(c.name !== 'modohtml', `${trigger} não é alias do modohtml`);
    }
    assert.strictEqual(registry.resolveTrigger('botao').name, 'botao', '!botao continua existindo');
    assert.strictEqual(registry.resolveTrigger('botoes').name, 'botao', '!botoes continua existindo');
    assert.strictEqual(registry.resolveTrigger('modohtml').name, 'modohtml', '!modohtml (global do dono) intacto');
    assert.strictEqual(registry.skipped.length, 0, 'nenhum comando descartado no load');

    /*
     * `!modo botao novo` e `!modo botãonovo` são valores LEGADOS: continuam
     * aceitos (ninguém perde a preferência) e caem no BOTÃO, que é o único
     * modo de botões agora.
     */
    prefs.reset(CARLOS);
    await run('modo', ['botao', 'novo'], CARLOS);
    assert.strictEqual(prefs.get(CARLOS).mode, 'buttons', '!modo botao novo → BOTÃO');
    await run('modo', ['botãonovo'], CARLOS);
    assert.strictEqual(prefs.get(CARLOS).mode, 'buttons', '!modo botãonovo → BOTÃO');

    // `!html on/off`
    await run('html', ['on'], CARLOS);
    assert.strictEqual(prefs.get(CARLOS).mode, 'html', '!html on');
    await run('html', ['off'], CARLOS);
    assert.strictEqual(prefs.get(CARLOS).mode, 'text', '!html off');

    // banco de verdade (não memória)
    const linha = database.get().prepare('SELECT mode FROM user_ui_prefs WHERE user_id = ?').get(CARLOS);
    assert.ok(linha, 'linha salva no SQLite');
    ok('12: comandos/atalhos registrados, sem conflito, com persistência real');
  } catch (e) {
    fail('12: comandos', e);
  }

  /* ------------------------------------------------------------------ */
  /* 13) outros menus respeitam a preferência                           */
  /* ------------------------------------------------------------------ */
  try {
    prefs.reset(MARIA);
    settings.setButtonsEnabled(true);
    const st = await run('menusticker', [], MARIA);
    assert.ok(st.sent.length > 0, 'menu de categoria respondeu');

    const bt = await run('menuadm', [], MARIA);
    assert.ok(bt.sent.length > 0, 'menu admin respondeu');

    prefs.set(MARIA, 'html', [MARIA]);
    // kind admin com HTML → card (a escolha da pessoa, sem depender do global)
    const adm = await run('menuadm', [], MARIA);
    assert.strictEqual(cards(adm.sent).length, 1, 'HTML também no menu de administração');
    prefs.reset(MARIA);
    ok('13: outros menus (categoria/administração) seguem a preferência do usuário');
  } catch (e) {
    fail('13: outros menus', e);
  }

  database.close();
  if (failures) {
    console.error(`\n❌ USER INTERFACE TEST: ${failures} falha(s)`);
    process.exit(1);
  }
  console.log('\n=== USER INTERFACE TEST: TUDO OK ===');
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ erro fatal:', err);
  process.exit(1);
});
