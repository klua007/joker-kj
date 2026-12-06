/**
 * test/prefix.test.js — regressão do prefixo de comando.
 *
 * Bug real (Termux): a variável de ambiente PREFIX já existe no Termux e
 * aponta para /data/data/com.termux/files/usr. Como o dotenv não sobrescreve
 * variáveis existentes, o bot adotava esse caminho como prefixo e NENHUM
 * comando respondia.
 */
'use strict';

const assert = require('assert');

function clearCache() {
  for (const k of Object.keys(require.cache)) delete require.cache[k];
}

async function main() {
  // O branding persistido (data/branding.json) vence o .env. Para este teste
  // avaliar SÓ as variáveis de ambiente, ele é neutralizado e restaurado no fim.
  const fs = require('fs');
  const path = require('path');
  const brandingFile = path.resolve(__dirname, '..', 'data', 'branding.json');
  const brandingAntes = fs.existsSync(brandingFile)
    ? fs.readFileSync(brandingFile, 'utf8')
    : null;
  const restaurar = () => {
    if (brandingAntes !== null && !fs.existsSync(brandingFile)) {
      fs.writeFileSync(brandingFile, brandingAntes);
    }
  };
  /*
   * Neutralizar é APAGAR de verdade durante o teste. Antes só se lia o arquivo
   * e o teste passava apenas em máquina sem `data/branding.json` (que é
   * gitignored); com branding persistido o `prefix` gravado vencia o `.env` e
   * o teste falhava — foi o que aconteceu aqui. Restaura no fim.
   */
  try { if (brandingAntes !== null) fs.rmSync(brandingFile, { force: true }); } catch (_) {}

  // 1) PREFIX do Termux (caminho) NUNCA pode virar o prefixo do bot
  clearCache();
  process.env.PREFIX = '/data/data/com.termux/files/usr';
  process.env.BOT_PREFIX = ''; // isola o teste do BOT_PREFIX existente no .env
  let CONFIG = require('../config');
  assert.strictEqual(
    CONFIG.bot.prefix,
    '!',
    'PREFIX do Termux (caminho) deve cair para "!"'
  );
  console.log('✅ 1/3: PREFIX do Termux (caminho) → prefixo "!"');

  // 2) BOT_PREFIX explícito vence (mesmo com PREFIX do Termux presente)
  clearCache();
  process.env.PREFIX = '/data/data/com.termux/files/usr';
  process.env.BOT_PREFIX = '$';
  CONFIG = require('../config');
  assert.strictEqual(CONFIG.bot.prefix, '$', 'BOT_PREFIX deve vencer');
  console.log('✅ 2/3: BOT_PREFIX explícito ($) vence');

  // 3) legado PREFIX=! (sem caminho) continua funcionando
  clearCache();
  process.env.PREFIX = '!';
  process.env.BOT_PREFIX = ''; // isola o teste do BOT_PREFIX existente no .env
  CONFIG = require('../config');
  assert.strictEqual(CONFIG.bot.prefix, '!', 'PREFIX legado "!" deve funcionar');
  console.log('✅ 3/3: PREFIX legado "!" funciona');

  // 4) effectivePrefix rejeita valor corrompido/em formato de caminho no banco
  clearCache();
  delete process.env.PREFIX;
  process.env.BOT_PREFIX = ''; // isola o teste do BOT_PREFIX existente no .env
  const dbtmp = require('./dbtmp');
  process.env.DATABASE_FILE = dbtmp.tmpFile('lua-prefix-test.db');
  dbtmp.rm(process.env.DATABASE_FILE);
  CONFIG = require('../config');
  const db = require('../database/database');
  db.open();
  const settings = require('../database/settings');
  // banco vazio → prefixo padrão do CONFIG
  assert.strictEqual(settings.effectivePrefix(), CONFIG.bot.prefix, 'sem valor no banco usa CONFIG');
  // valor corrompido no banco (caminho) → ignora e usa CONFIG
  settings.set('prefix', '/data/data/com.termux/files/usr');
  assert.strictEqual(settings.effectivePrefix(), CONFIG.bot.prefix, 'valor em formato de caminho no banco deve ser ignorado');
  db.close();
  console.log('✅ 4/4: effectivePrefix ignora prefixo corrompido (caminho) no banco');

  restaurar();
  process.exit(0);
}

main().catch((err) => {
  console.error('❌', err);
  process.exit(1);
});
