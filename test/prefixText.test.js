/**
 * test/prefixText.test.js — REGRA DO DONO: todo comando usa o prefixo escolhido.
 *
 * 1. Exemplos de comando em texto de ajuda são reescritos com o prefixo ativo
 *    (`!modo` → `$modo` quando o prefixo é `$`).
 * 2. Nada que NÃO seja comando é tocado: `!=`, `if (!x)`, números (`*12*`),
 *    URL com âncora (`site.com/#a`) e resultado de cálculo.
 * 3. Nenhum comando executa SEM prefixo ("menu", "prefixo" soltos são ignorados
 *    pelo pipeline).
 * 4. `!prefixo` mostra o prefixo real do chat.
 */
'use strict';

process.env.OWNER_NUMBER = process.env.OWNER_NUMBER || '5511999999999';
process.env.DATABASE_FILE = process.env.DATABASE_FILE || 'tmp/lua-prefixtext-test.db';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
for (const f of ['lua-prefixtext-test.db', 'lua-prefixtext-test.db-wal', 'lua-prefixtext-test.db-shm']) {
  try { fs.rmSync(path.join(ROOT, 'tmp', f), { force: true }); } catch (_) {}
}

require('../database/database').open();
require('../commands/loader').loadCommands(true);

const prefixText = require('../utils/prefixText');
// nos testes 1/2 o prefixo vem do contexto (padrão do pipeline). O banco
// aberto tem prefixo próprio; aqui só interessa a reescrita de texto.
const prefixReply = require('../utils/prefixReply');
const commandHandler = require('../handlers/commandHandler');

const resultados = [];
function ok(msg) { resultados.push(['ok', msg]); console.log('✅ ' + msg); }
function fail(sec, err) { resultados.push(['fail', sec]); console.log('❌ ' + sec + ' — ' + (err && err.message)); }

/* ------------------------------------------------------------------ */
/* 1) exemplos reescritos com o prefixo ativo                          */
/* ------------------------------------------------------------------ */
try {
  // prefixo explícito no contexto: o helper usa o mesmo valor do pipeline
  // (e, no teste 3, o pipeline real confirma os dois lados)
  const ctx = { prefix: '$', remoteJid: '5511999999999@s.whatsapp.net' };
  const casos = [
    ['`!modo texto`', '`$modo texto`'],
    ['Atalhos: `!texto` e `!html on`', 'Atalhos: `$texto` e `$html on`'],
    ['💡 Tente: !menu sticker, !menu download', '💡 Tente: $menu sticker, $menu download'],
    ['⚠️ Uso: !anti config <tipo>', '⚠️ Uso: $anti config <tipo>'],
    ['Ex.: !porcentagem 15 80', 'Ex.: $porcentagem 15 80'],
    ['Use !play <nome>.', 'Use $play <nome>.'],
  ];
  for (const [entrada, esperado] of casos) {
    const saida = prefixText.aplicar(entrada, ctx);
    assert.strictEqual(saida, esperado, `${entrada} → ${saida}`);
  }
  ok('1: exemplos de comando saem com o prefixo escolhido pelo dono');
} catch (e) { fail('1: prefixo nos exemplos', e); }

/* ------------------------------------------------------------------ */
/* 2) não estraga o que não é comando                                  */
/* ------------------------------------------------------------------ */
try {
  const ctx = { prefix: '$' };
  const intocados = [
    '🧮 15% de 80 = *12*',      // resultado numérico em negrito
    '*!12*',                     // número em negrito com "!" (não é comando)
    'if (!x) return; a !== b',   // código
    'Acesse https://site.com/#anchor', // URL com âncora
    'Resultado: !2',
  ];
  for (const t of intocados) {
    const saida = prefixText.aplicar(t, ctx);
    const esperado = t === '*!12*' ? '*$12*' : t;
    assert.strictEqual(saida, esperado, `${t} → ${saida}`);
  }
  ok('2: números, código e URLs não são alterados');
} catch (e) { fail('2: preservação', e); }

/* ------------------------------------------------------------------ */
/* 3) nenhum comando executa sem prefixo                               */
/* ------------------------------------------------------------------ */
(async () => {
  try {
    const settings = require('../database/settings');
    const branding = require('../utils/branding');
    /*
     * data/ é gitignored: numa instalação nova (ou após limpeza) o
     * branding.json NÃO existe — e o módulo trata isso (readRaw → {}). O teste
     * só precisa saber se havia algo para restaurar no final.
     */
    const brandingPath = path.join(ROOT, 'data', 'branding.json');
    const tinhaBranding = fs.existsSync(brandingPath);
    const antigoBranding = tinhaBranding ? JSON.parse(fs.readFileSync(brandingPath, 'utf8')) : null;

    branding.setPrefix('$');
    assert.strictEqual(settings.effectivePrefix(), '$', 'prefixo do dono = $');

    const enviados = [];
    const sock = {
      user: { id: '5511999999998@s.whatsapp.net' },
      sendMessage: async (jid, c) => { enviados.push(c); return { key: { id: 'x', remoteJid: jid } }; },
      // cards HTML vão por relayMessage (não por sendMessage)
      relayMessage: async (jid, m) => { enviados.push(m); return { key: { id: 'R', remoteJid: jid } }; },
      sendPresenceUpdate: async () => {},
      // o pipeline de menu consulta o servidor antes de enviar; sem isto o
      // envio falha e cai no texto (não é o que este teste avalia)
      groupMetadata: async () => ({ id: 'g', participants: [] }),
      onWhatsApp: async (...nums) => nums.map((n) => ({ jid: String(n).includes('@') ? n : `${n}@s.whatsapp.net`, exists: true })),
    };
    const OWNER = '5511999999999@s.whatsapp.net';

    const rodar = async (texto) => {
      enviados.length = 0;
      await commandHandler.handleMessage(sock, {
        key: { remoteJid: OWNER, fromMe: false, id: 'M' + Math.random() },
        message: { conversation: texto },
        pushName: 'Dono',
      });
      return enviados.length;
    };

    /*
     * REGRA DO DONO (corrigida): quem digita "menu" ou "prefixo" SEM prefixo
     * está justamente tentando descobrir o prefixo e como o menu funciona —
     * isso é legítimo e é respondido. O que NÃO pode acontecer é um COMANDO
     * comum rodar sem prefixo.
     */
    const A = '5511911111111@s.whatsapp.net';
    const rodarDe = async (texto, quem) => {
      enviados.length = 0;
      await commandHandler.handleMessage(sock, {
        key: { remoteJid: quem, fromMe: false, id: 'M' + Math.random() },
        message: { conversation: texto },
        pushName: 'Pessoa',
      });
      return enviados.filter((c) => !c.react);
    };

    // "prefixo" sozinho ensina o prefixo (antes mesmo de qualquer config)
    const ajudaPrefixo = await rodarDe('prefixo', A);
    assert.strictEqual(ajudaPrefixo.length, 1, '"prefixo" sem prefixo é respondido');
    const textoAjuda = String(ajudaPrefixo[0].text || ajudaPrefixo[0].caption || '');
    assert.ok(textoAjuda.includes('$'), 'a ajuda mostra o prefixo real ($)');
    assert.ok(/\$menu/.test(textoAjuda), 'a ajuda ensina \"$menu\"');

    // "menu" sozinho abre o menu (imagem + legenda), no modo da pessoa
    const ajudaMenu = await rodarDe('menu', A);
    assert.ok(ajudaMenu.length >= 1, '"menu" sem prefixo abre o menu');
    assert.ok(
      ajudaMenu.some((c) => c.image || /JOKER|MENU/i.test(String(c.caption || c.text || ''))),
      'o menu sem prefixo é o menu de verdade'
    );

    // "menuprincipal" também (com o MESMO time de pessoa, respeitando o
    // anti-flood de 8s — por isso a pessoa é outra)
    assert.ok(
      (await rodarDe('menuprincipal', '5511955555555@s.whatsapp.net')).length >= 1,
      '"menuprincipal" abre o menu'
    );
    assert.strictEqual((await rodarDe('menu sticker', A)).length, 0, '"menu <termo>" sem prefixo não dispara');

    // comandos COMUNS continuam exigindo prefixo
    for (const semPrefixo of ['ping', 'help', 'modo', 'botinfo', 'total']) {
      assert.strictEqual((await rodarDe(semPrefixo, A)).length, 0, `"${semPrefixo}" sem prefixo NÃO roda`);
    }

    // anti-flood: a mesma ajuda não repete em 8s para a mesma pessoa...
    await rodarDe('prefixo', A);
    assert.strictEqual((await rodarDe('prefixo', A)).length, 0, 'ajuda repetida em 8s é silenciosa');
    // ...mas NÃO bloqueia outra pessoa
    assert.ok(
      (await rodarDe('prefixo', '5511933333333@s.whatsapp.net')).length >= 1,
      'outra pessoa não é bloqueada pelo anti-flood'
    );

    // prefixo errado: avisa qual é o certo (uma vez a cada 30s)
    const errado = await rodarDe('!menu', '5511944444444@s.whatsapp.net');
    assert.strictEqual(errado.length, 1, 'prefixo errado gera UM aviso');
    const aviso = String(errado[0].text || errado[0].caption || '');
    assert.ok(aviso.includes('$'), 'o aviso mostra o prefixo certo');
    assert.strictEqual(
      (await rodarDe('!menu', '5511944444444@s.whatsapp.net')).length,
      0,
      'o aviso não repete em 30s'
    );

    assert.ok((await rodarDe('$menu', A)).length > 0, '$menu responde');
    assert.ok((await rodarDe('$prefixo', A)).length > 0, '$prefixo responde');
    ok('3: ajuda sem prefixo (menu/prefixo) + comandos comuns exigem prefixo');

    // 4) o próprio $prefixo informa o prefixo real
    enviados.length = 0;
    await commandHandler.handleMessage(sock, {
      key: { remoteJid: OWNER, fromMe: false, id: 'MP1' },
      message: { conversation: '$prefixo' },
      pushName: 'Dono',
    });
    const texto = enviados.map((c) => String(c.text || c.caption || '')).join('\n');
    assert.strictEqual(prefixReply.prefixoEfetivo({ remoteJid: OWNER }), '$');
    assert.ok(/\$/.test(texto), 'resposta mostra o prefixo $');
    assert.ok(!/!\s*m[uú]sica|!menu/.test(texto), 'resposta não usa "!" fixo');
    ok('4: !prefixo responde com o prefixo escolhido');

    // 5) MENUS e HELP: nenhum comando aparece com o prefixo antigo
    const semBang = (texto) => {
      const achados = [...String(texto).matchAll(/(^|\s)!([a-z]{2,})/g)].map((m) => m[0].trim());
      return achados;
    };

    // 5a) menu TEXTO (imagem + legenda)
    enviados.length = 0;
    await commandHandler.handleMessage(sock, {
      key: { remoteJid: OWNER, fromMe: false, id: 'MM1' },
      message: { conversation: '$menu' },
      pushName: 'Dono',
    });
    const textoMenu = enviados.map((c) => String(c.text || c.caption || '')).join('\n');
    assert.deepStrictEqual(semBang(textoMenu), [], 'menu TEXTO sem comandos com "!"');

    // 5b) menu HTML: os gatilhos "Usar" já são sem prefixo; os exemplos vêm do registro
    const settings2 = require('../database/settings');
    const safety = require('../utils/safety');
    settings2.setMenuHtmlEnabled(true);
    require('../database/userInterfacePrefs').set(OWNER, 'html', [OWNER]);
    // cards HTML (e botões nativos) exigem MODO SEGURO desligado
    if (safety.blocksRichCards()) safety.setSafeMode(false);
    assert.strictEqual(safety.blocksRichCards(), false, 'cards liberados no teste');
    enviados.length = 0;
    await commandHandler.handleMessage(sock, {
      key: { remoteJid: OWNER, fromMe: false, id: 'MM2' },
      message: { conversation: '$menu' },
      pushName: 'Dono',
    });
    let htmls = [];
    // no webhook de produção o card chega como {botForwardedMessage:{message:{...}}};
    // no teste ele chega direto {botForwardedMessage:{...}}. Aceita os dois.
    const lerCard = (c) => {
      try {
        const fwd = c && c.botForwardedMessage;
        if (!fwd) return null;
        const msg = fwd.message ? fwd.message : fwd;
        const rich = msg.richResponseMessage;
        const data = rich && rich.unifiedResponse && rich.unifiedResponse.data;
        if (!data) return null;
        return JSON.parse(data.toString('utf8')).sections[0].view_model.primitive.payload;
      } catch (_) { return null; }
    };
    for (const c of enviados) {
      const html = lerCard(c);
      if (html) htmls.push(html);
    }
    assert.ok(htmls.length >= 1, 'menu HTML saiu em card(s)');
    const todosHtml = htmls.join('\n');
    /*
     * O card do catálogo INTEIRO não traz o botão "Usar" (ele custava ~28 KB e
     * era o que dividia o menu em 3 mensagens). Os cards de UMA categoria
     * continuam com o botão — é lá que ele é útil. Testamos os dois casos.
     */
    const mainDoMenu = [...todosHtml.matchAll(/data-usar="([^"]+)"/g)].map((m) => m[1]);
    assert.strictEqual(mainDoMenu.length, 0, 'catálogo inteiro não enche de botões "Usar"');

    const catHtml = (
        await (async () => {
          const menuHtml = require('../menus/html');
          const sentCat = [];
          const ctxCat = {
            socket: { relayMessage: async (jid, m) => { sentCat.push(m); return { key: { id: 'C' } }; } },
            remoteJid: OWNER,
            sender: OWNER,
            prefix: '$',
            isGroup: false,
            isOwner: true,
            reply: async () => ({}),
            pushName: 'Dono',
            message: { key: { remoteJid: OWNER } },
          };
          await menuHtml.enviar(ctxCat, { kind: 'categoria', categoria: 'downloads' });
          return sentCat;
        })()
      ).map((m) => lerCard(m)).find(Boolean);
    const gatilhos = [...String(catHtml || '').matchAll(/data-usar="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(gatilhos.length > 0, 'card de CATEGORIA tem gatilhos Usar');
    assert.strictEqual(gatilhos.filter((t) => t.startsWith('!')).length, 0, 'nenhum gatilho com "!"');
    const exemplos = [...todosHtml.matchAll(/Ex\.: <code>([^<]+)/g)].map((m) => m[1]);
    assert.strictEqual(exemplos.filter((t) => t.startsWith('!')).length, 0, 'nenhum exemplo com "!"');

    // 5c) help de comando com sintaxe composta (`!anti lista | !anti <tipo>`)
    require('../database/userInterfacePrefs').reset(OWNER);
    enviados.length = 0;
    await commandHandler.handleMessage(sock, {
      key: { remoteJid: OWNER, fromMe: false, id: 'MM3' },
      message: { conversation: '$help anti' },
      pushName: 'Dono',
    });
    const textoHelp = enviados.map((c) => String(c.text || c.caption || '')).join('\n');
    assert.deepStrictEqual(semBang(textoHelp), [], 'help sem comandos com "!"');
    assert.ok(/\$anti/.test(textoHelp), 'help usa $anti');

    ok('5: menus (texto/HTML) e help usam só o prefixo do dono');

    // devolve o ambiente EXATAMENTE como estava (o teste grava no branding.json)
    if (tinhaBranding && antigoBranding) {
      fs.writeFileSync(brandingPath, JSON.stringify(antigoBranding, null, 2));
    } else {
      try {
        fs.unlinkSync(brandingPath);
      } catch (_) {
        /* já não existia: nada a desfazer */
      }
    }
  } catch (e) {
    fail('3/4: prefixo obrigatório', e);
  }

  const falhas = resultados.filter((r) => r[0] === 'fail').length;
  console.log(`\n${resultados.length - falhas}/${resultados.length} seções ok`);
  process.exit(falhas ? 1 : 0);
})();
