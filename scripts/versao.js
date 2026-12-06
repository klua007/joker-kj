#!/usr/bin/env node
/**
 * scripts/versao.js — qual versão do WhatsApp Web o bot usaria AGORA.
 *
 * Uso:
 *   node scripts/versao.js            # consulta real (precisa de internet)
 *   node scripts/versao.js --limpo    # resultado em uma linha
 *
 * Mostra, em ordem: WA_VERSION do .env → revisão do WhatsApp Web (sw.js) →
 * versão oficial do Baileys (GitHub) → versão embutida. Diz explicitamente
 * quando a versão NÃO foi confirmada como atual.
 *
 * Funciona em Termux, Linux, Windows e hospedagem Node — nenhuma dependência
 * nova, nenhum comando de sistema.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const LIMPO = process.argv.includes('--limpo');

function header(titulo) {
  if (LIMPO) return;
  console.log('\n' + titulo);
  console.log('─'.repeat(titulo.length));
}

/* ------------------------------------------------------------------ */
/* 1) O código desta correção está instalado?                           */
/* ------------------------------------------------------------------ */

/*
 * Esta é a falha mais comum: o clone do Termux ainda está numa versão antiga
 * (main sem o commit da correção) e o require abaixo estoura
 * "Cannot find module './connection/waVersion'". Em vez de um stack trace,
 * explicamos exatamente o que fazer.
 */
const resolvedorPath = path.join(ROOT, 'connection', 'waVersion.js');
if (!fs.existsSync(resolvedorPath)) {
  console.error('❌ Esta instalação NÃO tem a correção de versão (connection/waVersion.js).');
  console.error('   O bot vai tentar conectar com a versão antiga e pode receber o erro 405.\n');
  console.error('   O código está na branch remota arena/7b5c4761-joker-kj.');
  console.error('   No Termux, dentro da pasta do bot, rode:\n');
  console.error('     git fetch origin arena/7b5c4761-joker-kj');
  console.error('     git checkout -B main origin/arena/7b5c4761-joker-kj');
  console.error('\n   (ou, se preferir manter a main intacta: git checkout -B fix-405 origin/arena/7b5c4761-joker-kj)');
  console.error('\n   Depois confirme com:  node scripts/versao.js\n');

  /*
   * Diagnóstico de leitura: mesmo sem a correção, mostramos qual versão o bot
   * anunciaria hoje (é a pergunta que trouxe o usuário até aqui). CommonJS
   * não aceita await no escopo do módulo → tudo dentro de uma função async.
   */
  (async () => {
    try {
      const fork = require('@lucasmod/boruto-vk7-baileys');
      const emb = fork.fetchLatestBaileysVersion
        ? await fork.fetchLatestBaileysVersion({ timeout: 12000 })
        : null;
      if (emb && Array.isArray(emb.version)) {
        console.log('ℹ️  Versão que a instalação ATUAL usaria: ' + emb.version.join('.') + ' (fonte: ' + (emb.source || (emb.isLatest ? 'baileys-github' : 'embutida')) + ')');
      }
      const web = fork.fetchLatestWaWebVersion ? await fork.fetchLatestWaWebVersion({ timeout: 8000 }) : null;
      if (web) {
        console.log(
          web.isLatest
            ? 'ℹ️  Revisão ATUAL do WhatsApp Web: ' + web.version.join('.') + '  → vale a pena atualizar o código'
            : 'ℹ️  Revisão do WhatsApp Web não obtida agora (' + (web.error && (web.error.reason || web.error.message)) + ')'
        );
      }
    } catch (err) {
      console.log('ℹ️  (não foi possível consultar o fork: ' + (err && err.message) + ')');
    }
    console.log('');
    process.exit(2);
  })();
} else {

/* ------------------------------------------------------------------ */
/* 2) Consulta a versão                                                 */
/* ------------------------------------------------------------------ */

let resolveVersion;
try {
  ({ resolveVersion } = require(resolvedorPath));
} catch (err) {
  console.error('❌ connection/waVersion.js existe, mas não carregou: ' + err.message);
  console.error('   Provável instalação incompleta — refaça o git pull e confira se não editou o arquivo.');
  process.exit(2);
}

let CONFIG = null;
try {
  CONFIG = require(path.join(ROOT, 'config'));
} catch (_) {
  /* config é opcional aqui: sem ela, WA_VERSION simplesmente não é lido */
}

const LABEL = {
  env: 'WA_VERSION (.env)',
  'whatsapp-web': 'WhatsApp Web Service Worker',
  'baileys-github': 'Baileys (GitHub oficial)',
  embedded: 'Baileys embutido',
};

(async () => {
  if (!LIMPO) {
    console.log('\n🃏 JOKER KJ — versão do protocolo WhatsApp');
    console.log('   node ' + process.version + ' · ' + ROOT);
  }

  const started = Date.now();
  const resultado = await resolveVersion({ envVersion: CONFIG ? CONFIG.waVersion : null });
  const ms = Date.now() - started;
  const versao = resultado.version.join('.');
  const fonte = LABEL[resultado.source] || resultado.source;

  if (LIMPO) {
    console.log(versao + ' | fonte: ' + fonte + ' | validada como atual: ' + (resultado.isLatest ? 'SIM' : 'NÃO'));
    process.exit(0);
  }

  header('RESULTADO');
  console.log('Versão do protocolo : ' + versao);
  console.log('Fonte               : ' + fonte);
  console.log('Tempo da consulta   : ' + ms + ' ms');

  if (resultado.isLatest) {
    console.log('Validada como atual : SIM (revisão lida do próprio WhatsApp Web)');
  } else if (resultado.source === 'env') {
    console.log('Validada como atual : NÃO — é o WA_VERSION fixo que você escolheu');
    console.log('\nℹ️  WA_VERSION preenchida tem prioridade sobre a detecção automática.');
    console.log('    Se quiser que o bot descubra sozinho, deixe WA_VERSION= (vazio) no .env.');
  } else {
    console.log('Validada como atual : NÃO');
    console.log('\n⚠️  A versão atual do WhatsApp Web NÃO foi consultada/confirmada.');
    console.log('    Isso acontece com internet instável, rede que bloqueia web.whatsapp.com');
    console.log('    ou (no caso de "embutida") quando nem o GitHub respondeu.');
    console.log('    O bot sobe assim, mas se aparecer erro 405 fixe a revisão no .env:');
    console.log('        WA_VERSION=2,3000,<revisão atual>');
    console.log('    Revisões recentes: https://wppconnect.io/whatsapp-versions/');
  }

  const tentativas = Array.isArray(resultado.attempts) ? resultado.attempts : [];
  if (tentativas.length) {
    header('TENTATIVAS');
    for (const t of tentativas) {
      const nome = LABEL[t.source] || t.source;
      if (t.ok) console.log('✅ ' + nome);
      else {
        const motivo = (t.error && (t.error.reason || t.error.message)) || 'falhou';
        console.log('❌ ' + nome + ' — ' + motivo);
      }
    }
  }

  if (!resultado.isLatest && resultado.source !== 'env') {
    console.log('\nPróximo passo sugerido: node scripts/versao.js de novo em alguns segundos.');
    console.log('(o teste com rede mockada é outro: node test/waVersion.test.js)\n');
    process.exit(1);
  }
  console.log('');
  process.exit(0);
})().catch((err) => {
  console.error('❌ falha inesperada: ' + (err && err.message));
  process.exit(2);
});
}
