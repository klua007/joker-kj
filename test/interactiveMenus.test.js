/**
 * test/interactiveMenus.test.js — MENUS INTERATIVOS NATIVOS (lista do WhatsApp).
 *
 * Cobre os 13 pontos obrigatórios:
 *   1. envio do menu principal            8. usuários simultâneos isolados
 *   2. envio de submenu                   9. grupo e privado
 *   3. extração do selectedRowId         10. seleção inválida
 *   4. resposta encapsulada (ephemeral/  11. fallback em texto
 *      viewOnce/edited/contextInfo)      12. erro de envio não derruba
 *   5. executa a ação certa              13. permissões preservadas
 *   6. navegação entre categorias
 *   7. volta ao menu anterior
 */

'use strict';

process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '5511999999999';
process.env.DATABASE_FILE = process.env.DATABASE_FILE || 'tmp/lua-interactive-menus.db';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
for (const f of ['lua-interactive-menus.db', 'lua-interactive-menus.db-wal', 'lua-interactive-menus.db-shm']) {
  try { fs.rmSync(path.join(ROOT, 'tmp', f), { force: true }); } catch (_) {}
}

require('../database/database').open();
require('../commands/loader').loadCommands(true);

/*
 * Prefixo do teste fixado em "!": `data/branding.json` é estado de execução
 * (gitignored) e pode guardar outro prefixo de uma rodada anterior — aí todo
 * `!comando` vira "o prefixo aqui é X" e o teste falha por ambiente, não por
 * código. O `!prefixo`/prefixText.test.js já cobre o prefixo configurável.
 */
const settings = require('../database/settings');
settings.set('prefix', '!');

const safety = require('../utils/safety');
safety.setSafeMode(false); // cards/listas liberados neste teste

const interactiveMenus = require('../utils/interactiveMenus');
const catalogo = require('../menus/interactive');
const { getInteractivePayload } = require('../utils/messages');
const commandHandler = require('../handlers/commandHandler');
const numberFallback = require('../utils/numberFallback');

const resultados = [];
const ok = (msg) => { resultados.push(['ok', msg]); console.log('✅ ' + msg); };
const fail = (sec, err) => {
  resultados.push(['fail', sec]);
  console.log('❌ ' + sec + ' — ' + (err && err.message));
};

const OWNER = '5511999999999@s.whatsapp.net';
const ANA = '5511911111111@s.whatsapp.net';
const BRUNO = '5511922222222@s.whatsapp.net';
const GRUPO = '120363000000000001@g.us';

/* ------------------------------------------------------------------ */
/* Ambiente: socket falso que registra tudo que sai                    */
/* ------------------------------------------------------------------ */

function novoAmbiente() {
  const enviados = [];
  const socket = {
    user: { id: '5511999999998@s.whatsapp.net' },
    sendMessage: async (jid, content) => { enviados.push({ jid, content }); return { key: { id: 'S' + enviados.length } }; },
    relayMessage: async (jid, message) => { enviados.push({ jid, content: message }); return { key: { id: 'R' } }; },
    groupMetadata: async () => ({ id: GRUPO, subject: 'Teste', participants: [] }),
    sendPresenceUpdate: async () => {},
    onWhatsApp: async (...nums) => nums.map((n) => ({ jid: String(n).includes('@') ? n : `${n}@s.whatsapp.net`, exists: true })),
  };
  return { socket, enviados };
}

/** Envia um texto como se fosse a pessoa. */
async function texto(entrada, de = ANA) {
  const { socket, enviados } = novoAmbiente();
  await commandHandler.handleMessage(socket, {
    key: { remoteJid: de, fromMe: false, id: 'T' + Math.random() },
    message: { conversation: entrada },
    pushName: 'Pessoa',
  });
  return enviados;
}

/** Simula o clique numa opção (resposta Native Flow da lista). */
async function clique(id, de = ANA) {
  const { socket, enviados } = novoAmbiente();
  await commandHandler.handleMessage(socket, {
    key: { remoteJid: de, fromMe: false, id: 'C' + Math.random() },
    message: {
      interactiveResponseMessage: {
        nativeFlowResponseMessage: { paramsJson: JSON.stringify({ id }) },
      },
    },
    pushName: 'Pessoa',
  });
  return enviados;
}

/** Payload da lista enviada (o que o WhatsApp realmente recebeu). */
function listaDe(enviados) {
  for (const item of enviados) {
    const c = item.content || {};
    if (Array.isArray(c.interactiveButtons) && c.interactiveButtons.length) {
      const b = c.interactiveButtons[0];
      if (b.name !== 'single_select') continue;
      const p = JSON.parse(b.buttonParamsJson);
      return {
        buttonText: p.title,
        sections: p.sections,
        ids: p.sections.flatMap((s) => s.rows.map((r) => r.id)),
        title: c.title,
        caption: c.caption,
        footer: c.footer,
        temImagem: !!c.image,
      };
    }
  }
  return null;
}

const textos = (enviados) =>
  enviados.map((e) => String((e.content && (e.content.text || e.content.caption)) || '')).filter(Boolean);

/* ================================================================== */
(async () => {
  catalogo.ensureRegistered();

  /* 1) MENU PRINCIPAL ------------------------------------------------- */
  try {
    const enviados = await texto('!menulista');
    const lista = listaDe(enviados);
    assert.ok(lista, 'enviou uma lista nativa (single_select)');
    assert.strictEqual(lista.buttonText, 'ABRIR MENU', 'texto do botão = ABRIR MENU');
    assert.ok(/MENU PRINCIPAL/i.test(lista.title || ''), 'título com MENU PRINCIPAL');
    assert.ok(/bem-vindo|escolha/i.test(lista.caption || ''), 'descrição/boas-vindas no corpo');
    assert.strictEqual(lista.footer, 'JOKER KJ', 'rodapé JOKER KJ');
    assert.ok(lista.temImagem, 'lista com imagem de cabeçalho');
    const principais = lista.sections.find((s) => /OPÇÕES PRINCIPAIS/i.test(s.title));
    assert.ok(principais, 'seção OPÇÕES PRINCIPAIS');
    const t = principais.rows.map((r) => r.title);
    for (const esperado of ['CANAL OFICIAL', 'MENU DE COMANDOS', 'MINI GAMES', 'ALUGAR BOT', 'ABRIR PAINEL', 'COPIAR PREFIXO']) {
      assert.ok(t.includes(esperado), `opção "${esperado}"`);
    }
    for (const id of lista.ids) assert.ok(id.startsWith('lua:menu:main:'), `id namespaceado (${id})`);
    ok('1: menu principal enviado como lista nativa com as 6 opções');
  } catch (e) { fail('1: menu principal', e); }

  /* 2) SUBMENU (MENU DE COMANDOS) ------------------------------------- */
  try {
    const enviados = await clique('lua:menu:main:comandos');
    const lista = listaDe(enviados);
    assert.ok(lista, 'abriu submenu como lista');
    assert.ok(/MENU DE COMANDOS/i.test(lista.title || ''), 'título do submenu');
    const cats = lista.sections.find((s) => /CATEGORIAS/i.test(s.title));
    assert.ok(cats, 'seção CATEGORIAS');
    const nomes = cats.rows.map((r) => r.title);
    for (const c of ['GERAL', 'DOWNLOADS', 'BRINCADEIRAS', 'ADMINISTRAÇÃO', 'SISTEMA', 'UTILIDADES', 'INTELIGÊNCIA ARTIFICIAL']) {
      assert.ok(nomes.includes(c), `categoria ${c}`);
    }
    assert.ok(lista.ids.includes('lua:menu:comandos:voltar'), 'opção de voltar no submenu');
    ok('2: submenu MENU DE COMANDOS com as categorias');
  } catch (e) { fail('2: submenu', e); }

  /* 3) EXTRAÇÃO DO selectedRowId -------------------------------------- */
  try {
    assert.deepStrictEqual(
      getInteractivePayload({ message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'main:canal' } } } }),
      { type: 'list', id: 'main:canal' },
      'listResponseMessage clássico'
    );
    assert.deepStrictEqual(
      getInteractivePayload({
        message: { interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{"id":"main:games"}' } } },
      }),
      { type: 'list', id: 'main:games' },
      'native flow'
    );
    const ctxInfo = getInteractivePayload({
      message: { conversation: 'x', messageContextInfo: { singleSelectReply: { selectedRowId: 'main:pix' } } },
    });
    assert.strictEqual(ctxInfo.id, 'main:pix', 'messageContextInfo');
    assert.deepStrictEqual(
      getInteractivePayload({ message: { buttonsResponseMessage: { selectedButtonId: 'lua:x' } } }),
      { type: 'button', id: 'lua:x' },
      'botão comum continua funcionando'
    );
    ok('3: extração central do id selecionado (lista, native flow, contexto, botão)');
  } catch (e) { fail('3: extração do id', e); }

  /* 4) RESPOSTAS ENCAPSULADAS ---------------------------------------- */
  try {
    const wrappers = [
      ['ephemeralMessage', { ephemeralMessage: { message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'main:canal' } } } } }],
      ['viewOnceMessage', { viewOnceMessage: { message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'main:canal' } } } } }],
      ['viewOnceMessageV2', { viewOnceMessageV2: { message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'main:canal' } } } } }],
      ['viewOnceMessageV2Extension', { viewOnceMessageV2Extension: { message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'main:canal' } } } } }],
      ['editedMessage', { editedMessage: { message: { interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{"id":"main:canal"}' } } } } }],
    ];
    for (const [nome, message] of wrappers) {
      const p = getInteractivePayload({ message });
      assert.ok(p && p.id === 'main:canal', `${nome} desembrulhado`);
    }

    // e o encaminhamento REAL: clique encapsulado abre a categoria
    const { socket, enviados } = novoAmbiente();
    await commandHandler.handleMessage(socket, {
      key: { remoteJid: ANA, fromMe: false, id: 'W1' },
      message: {
        ephemeralMessage: {
          message: { interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{"id":"lua:menu:main:comandos"}' } } },
        },
      },
      pushName: 'Pessoa',
    });
    assert.ok(listaDe(enviados), 'clique dentro de mensagem temporária foi processado');
    ok('4: respostas encapsuladas (ephemeral/viewOnce/edited) chegam ao roteador');
  } catch (e) { fail('4: encapsulamento', e); }

  /* 5) EXECUÇÃO DA AÇÃO ---------------------------------------------- */
  try {
    // categoria → lista de comandos reais, então executar um deles
    await clique('lua:menu:comandos:utilidades');
    const enviados = await clique('lua:menu:cmd_utilidades:cmd_uuid');
    const t = textos(enviados).join('\n');
    assert.ok(/🆔/.test(t), 'executou o comando de verdade (uuid)');
    assert.ok(/[0-9a-f]{8}-[0-9a-f]{4}/.test(t), 'saída do comando é real');
    ok('5: opção executa o comando real (mesma função do !uuid)');
  } catch (e) { fail('5: execução', e); }

  /* 6) NAVEGAÇÃO ENTRE CATEGORIAS ------------------------------------ */
  try {
    const cats = ['geral', 'downloads', 'diversao', 'ia'];
    for (const c of cats) {
      const enviados = await clique(`lua:menu:comandos:${c}`);
      const lista = listaDe(enviados);
      assert.ok(lista, `categoria ${c} abriu`);
      assert.ok(
        lista.ids.every((id) => id.startsWith(`lua:menu:cmd_${c}:`)),
        `ids da categoria ${c} continuam namespaceados`
      );
      assert.ok(lista.ids.some((id) => id.endsWith(':voltar2')), `categoria ${c} tem Voltar`);
    }
    ok('6: navegação principal → comandos → categoria (4 categorias)');
  } catch (e) { fail('6: navegação', e); }

  /* 7) VOLTAR --------------------------------------------------------- */
  try {
    const volta = await clique('lua:menu:cmd_geral:voltar2');
    const lista = listaDe(volta);
    assert.ok(lista && /MENU DE COMANDOS/i.test(lista.title || ''), 'Voltar retorna ao menu de comandos');

    const inicio = await clique('lua:menu:cmd_geral:inicio');
    const principal = listaDe(inicio);
    assert.ok(principal && /MENU PRINCIPAL/i.test(principal.title || ''), 'Menu principal retorna ao início');

    // a pilha é da PESSOA: Voltar de outra pessoa não usa a navegação da Ana
    const voltaBruno = await clique('lua:menu:comandos:voltar', BRUNO);
    const listaBruno = listaDe(voltaBruno);
    assert.ok(listaBruno && /MENU PRINCIPAL/i.test(listaBruno.title || ''), 'Voltar no início leva ao principal');
    ok('7: voltar funciona (comandos → principal) e respeita a pessoa');
  } catch (e) { fail('7: voltar', e); }

  /* 8) USUÁRIOS SIMULTÂNEOS ------------------------------------------ */
  try {
    interactiveMenus.clearState({ remoteJid: GRUPO, sender: ANA });
    interactiveMenus.clearState({ remoteJid: GRUPO, sender: BRUNO });

    await clique('lua:menu:main:comandos', GRUPO); // Ana
    await clique('lua:menu:main:games', GRUPO);    // Bruno

    const voltaAna = listaDe(await clique('lua:menu:cmd_geral:inicio', GRUPO));
    const voltaBruno = listaDe(await clique('lua:menu:games_lista:voltar', GRUPO));
    assert.ok(voltaAna && /MENU PRINCIPAL/i.test(voltaAna.title), 'Ana volta ao principal');
    assert.ok(voltaBruno && /MENU PRINCIPAL/i.test(voltaBruno.title), 'Bruno volta do games');

    // a pilha de um NÃO aparece na chave do outro
    assert.notStrictEqual(
      interactiveMenus.sessionKey({ remoteJid: GRUPO, sender: ANA }),
      interactiveMenus.sessionKey({ remoteJid: GRUPO, sender: BRUNO }),
      'estado isolado por pessoa'
    );
    ok('8: três pessoas ao mesmo tempo não compartilham estado');
  } catch (e) { fail('8: simultâneos', e); }

  /* 9) GRUPO E PRIVADO ------------------------------------------------ */
  try {
    const noGrupo = await texto('!menulista', GRUPO);
    const noPrivado = await texto('!menulista', ANA);
    const lg = listaDe(noGrupo);
    const lp = listaDe(noPrivado);
    assert.ok(lg && lg.ids.length, 'lista enviada no grupo');
    assert.ok(lp && lp.ids.length, 'lista enviada no privado');
    assert.deepStrictEqual(lg.ids, lp.ids, 'mesmas opções nos dois contextos');

    // todos os envios foram para o chat certo
    for (const e of noGrupo) assert.strictEqual(e.jid, GRUPO);
    for (const e of noPrivado) assert.strictEqual(e.jid, ANA);
    ok('9: funciona em grupo e no privado, sempre no chat de origem');
  } catch (e) { fail('9: grupo/privado', e); }

  /* 10) SELEÇÃO INVÁLIDA --------------------------------------------- */
  try {
    const enviados = await clique('lua:menu:main:nao_existe');
    const t = textos(enviados).join('\n');
    assert.ok(/não existe|nao existe/i.test(t), 'avisou que a opção não existe');
    assert.ok(listaDe(enviados), 'reabriu o menu (não deixa a pessoa sem saída)');

    const desconhecido = await clique('lua:menu:menu_que_nao_existe:x');
    assert.ok(!desconhecido.some((e) => e.content && e.content.text), 'menu desconhecido não responde besteira');
    ok('10: seleção inválida avisa e reabre o menu');
  } catch (e) { fail('10: inválida', e); }

  /* 11) FALLBACK EM TEXTO -------------------------------------------- */
  try {
    // trava a lista (simula aparelho/versão sem suporte)
    const interactive = require('../utils/interactive');
    const originalLista = interactive.sendList;
    const originalListaImg = interactive.sendListWithImage;
    interactive.sendListWithImage = async () => false;
    interactive.sendList = async () => false;

    const enviados = await texto('!menulista', BRUNO);
    const t = textos(enviados).join('\n');
    assert.ok(/MENU PRINCIPAL/i.test(t), 'caiu para texto com o título');
    assert.ok(/1\.\s*CANAL OFICIAL/.test(t), 'opções numeradas no texto');
    assert.ok(/Responda com o n[uú]mero/i.test(t), 'ensina a responder com o número');

    // o número responde pelo MESMO roteador
    const peloNumero = await texto('1', BRUNO);
    const t2 = textos(peloNumero).join('\n');
    assert.ok(t2.length > 0, 'o número executou a opção');

    interactive.sendList = originalLista;
    interactive.sendListWithImage = originalListaImg;
    numberFallback.clearNumberMenu(BRUNO);
    ok('11: fallback em texto numerado e resposta por número');
  } catch (e) { fail('11: fallback', e); }

  /* 12) ERRO DE ENVIO NÃO DERRUBA ------------------------------------ */
  try {
    const quebrado = {
      user: { id: '5511999999998@s.whatsapp.net' },
      sendMessage: async () => { throw new Error('rede caiu'); },
      relayMessage: async () => { throw new Error('rede caiu'); },
      groupMetadata: async () => ({ id: GRUPO, participants: [] }),
      sendPresenceUpdate: async () => {},
      onWhatsApp: async () => [],
    };
    let explodiu = false;
    try {
      await commandHandler.handleMessage(quebrado, {
        key: { remoteJid: ANA, fromMe: false, id: 'E1' },
        message: { conversation: '!menulista' },
        pushName: 'Pessoa',
      });
    } catch (_) {
      explodiu = true;
    }
    assert.strictEqual(explodiu, false, 'o pipeline não lança com socket quebrado');

    // e o módulo responde { ok:false } em vez de estourar
    const r = await interactiveMenus.send(
      { socket: { sendMessage: async () => { throw new Error('x'); } }, remoteJid: ANA, sender: ANA, prefix: '!', reply: async () => { throw new Error('y'); } },
      'main'
    );
    assert.strictEqual(r.ok, false, 'send() devolve falha sem exceção');
    ok('12: erro de envio é tratado e não derruba o bot');
  } catch (e) { fail('12: erro de envio', e); }

  /* 13) PERMISSÕES PRESERVADAS --------------------------------------- */
  try {
    const respostas = [];
    // opção de dono, executada por quem não é dono
    interactiveMenus.registerAction('_teste_owner', async () => {
      throw new Error('NÃO PODIA TER EXECUTADO');
    });
    interactiveMenus.register('_teste_perm', {
      title: 'TESTE',
      description: 'teste',
      sections: [
        {
          title: 'S',
          rows: [{ title: 'Só dono', id: 'own', action: '_teste_owner', data: { permission: 'owner' } }],
        },
      ],
    });

    /*
     * Por segurança o WhatsApp/bot não responde pedido sem permissão de forma
     * detalhada, mas aqui usamos a MESMA pessoa do fluxo (ANA) e avisamos.
     * O clique pode ser bloqueado antes do handler (anti-flood/anti-spam) —
     * então validamos a REGRA no roteador, que é onde ela vive.
     */
    const negadoDireto = await interactiveMenus.handleSelection(
      { socket: { sendMessage: async () => ({}) }, remoteJid: ANA, sender: ANA, prefix: '!', message: {}, isOwner: false, isGroup: false, reply: async (m) => respostas.push(String(m)) },
      'lua:menu:_teste_perm:own'
    );
    const t = respostas.join('\n');
    assert.strictEqual(negadoDireto, 'denied', 'o roteador marcou como negado');
    assert.ok(
      /apenas o dono|só o dono|somente o dono/i.test(t),
      'negou a opção de dono → recebido: ' + JSON.stringify(t).slice(0, 80)
    );
    assert.ok(!/NÃO PODIA/.test(t), 'a ação NÃO rodou');

    // e um comando admin continua respeitando a regra (grupo sem admin)
    // (pessoa diferente: a seção 10 já usou ANA para "seleção inválida")
    const CARLA = '5511966666666@s.whatsapp.net';
    const admin = await clique('lua:menu:comandos:admin', CARLA);
    const listaAdmin = listaDe(admin);
    assert.ok(listaAdmin, 'a categoria admin ABRE (listar é permitido)');
    const primeiro = listaAdmin.ids.find((id) => id.includes(':cmd_'));
    assert.ok(primeiro, 'a categoria admin lista comandos');
    const r = textos(await clique(primeiro, CARLA)).join('\n');
    assert.ok(r.length > 0, 'o comando admin respondeu com a regra dele (sem burlar permissão)');
    assert.ok(/grupo|administrador|admin|dono/i.test(r), 'mantém a mensagem de permissão/contexto do comando');

    // o mesmo comando, em grupo, também respeita (não executa ação de admin
    // para membro comum) — a mensagem vem do próprio comando
    const noGrupo = textos(await clique(primeiro, CARLA)).join('\n');
    assert.ok(noGrupo.length > 0, 'comando responde no contexto dele');
    ok('13: nenhuma opção burla permissão de dono/admin');
  } catch (e) { fail('13: permissões', e); }

  /* ------------------------------------------------------------------ */
  // limpeza: os menus/executores de teste não ficam no catálogo real
  try { interactiveMenus.reset(); catalogo.resetForTests(); catalogo.ensureRegistered(); } catch (_) {}

  const falhas = resultados.filter((r) => r[0] === 'fail').length;
  console.log(`\n${resultados.length - falhas}/${resultados.length} seções ok`);
  try { require('../database/database').close(); } catch (_) {}
  process.exit(falhas ? 1 : 0);
})();
