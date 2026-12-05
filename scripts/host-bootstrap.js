'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const NODE_MODULES = path.join(ROOT, 'node_modules');

const MARKER = path.join(
  ROOT,
  `.deps-${process.platform}-${process.arch}-${process.versions.modules}.ready`
);

function log(msg) {
  console.log(`[HOST] ${msg}`);
}

function baileysOk() {
  try {
    require.resolve(
      '@lucasmod/boruto-vk7-baileys/package.json',
      { paths: [ROOT] }
    );

    return true;
  } catch (_) {
    return false;
  }
}

function sqliteOk() {
  try {
    const Database = require(
      path.join(ROOT, 'node_modules', 'better-sqlite3')
    );

    const db = new Database(':memory:');
    db.close();

    return true;
  } catch (_) {
    return false;
  }
}

function depsOk() {
  return baileysOk() && sqliteOk();
}

/*
 * No Termux não mexe em nada.
 * Esse bootstrap só prepara a instalação Linux da host.
 */
if (process.platform !== 'linux') {
  log(`Ambiente ${process.platform}: nenhuma reinstalação necessária.`);
  process.exit(0);
}

if (
  fs.existsSync(MARKER) &&
  depsOk()
) {
  log('Dependências Linux já estão prontas.');
  process.exit(0);
}

if (depsOk()) {
  log('Dependências já são compatíveis com esta host.');
  fs.writeFileSync(MARKER, new Date().toISOString());
  process.exit(0);
}

log('Preparando dependências para Linux...');
log('Removendo somente node_modules incompatível do Termux...');

fs.rmSync(
  NODE_MODULES,
  {
    recursive: true,
    force: true,
  }
);

log('Executando npm install...');

const npm = spawnSync(
  'npm',
  [
    'install',
    '--no-audit',
    '--no-fund',
  ],
  {
    cwd: ROOT,
    stdio: 'inherit',
  }
);

if (npm.error) {
  console.error(
    '[HOST] ❌ Não consegui executar npm:',
    npm.error.message
  );

  process.exit(1);
}

if (npm.status !== 0) {
  console.error(
    `[HOST] ❌ npm install terminou com código ${npm.status}`
  );

  process.exit(
    npm.status || 1
  );
}

if (!baileysOk()) {
  console.error(
    '[HOST] ❌ Baileys local não foi instalado.'
  );

  console.error(
    '[HOST] Confira vendor/boruto-vk7-baileys.'
  );

  process.exit(1);
}

if (!sqliteOk()) {
  console.error(
    '[HOST] ❌ better-sqlite3 não carregou no Linux.'
  );

  process.exit(1);
}

fs.writeFileSync(
  MARKER,
  new Date().toISOString()
);

log('✅ Dependências Linux instaladas e verificadas.');
