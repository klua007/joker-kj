#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.join(ROOT, 'backup', `branding-joker-kj-${stamp}`);

function mkdir(p) { fs.mkdirSync(p, { recursive: true }); }
function backup(file) {
  if (!fs.existsSync(file)) return;
  mkdir(backupDir);
  fs.copyFileSync(file, path.join(backupDir, path.basename(file)));
}

function patchEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return false;
  backup(file);
  let s = fs.readFileSync(file, 'utf8');
  const set = (key, value, onlyIfLegacy = false) => {
    const re = new RegExp(`^${key}=.*$`, 'm');
    const m = s.match(re);
    if (m) {
      if (onlyIfLegacy && !/lua/i.test(m[0])) return;
      s = s.replace(re, `${key}=${value}`);
    } else {
      s += `${s.endsWith('\n') ? '' : '\n'}${key}=${value}\n`;
    }
  };
  set('BOT_NAME', 'Joker KJ');
  set('AUTHOR_NAME', 'Joker KJ Dev', true);
  set('WELCOME_BOTNAME', 'Joker KJ');
  set('MENU_IMAGE', './assets/menu.jpg');
  fs.writeFileSync(file, s);
  return true;
}

function patchRuntimeBranding() {
  const file = path.join(ROOT, 'data', 'branding.json');
  let obj = {};
  if (fs.existsSync(file)) {
    backup(file);
    try { obj = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { obj = {}; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) obj = {};
  obj.botName = 'Joker KJ';
  if (!obj.devName || /^lua(?:\s+dev)?$/i.test(String(obj.devName).trim())) obj.devName = 'Joker KJ Dev';
  obj.menuImage = '';
  obj.updatedAt = new Date().toISOString();
  mkdir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}


function migrateLegacyPublicFiles() {
  const oldReadme = path.join(ROOT, 'README_LUA_LIFE.md');
  if (!fs.existsSync(oldReadme)) return;
  mkdir(backupDir);
  fs.copyFileSync(oldReadme, path.join(backupDir, 'README_LUA_LIFE.md'));
  fs.unlinkSync(oldReadme);
}

function removeLegacyMenuCustom() {
  const assets = path.join(ROOT, 'assets');
  for (const ext of ['jpg','jpeg','png','webp']) {
    const file = path.join(assets, `menu-custom.${ext}`);
    if (!fs.existsSync(file)) continue;
    mkdir(backupDir);
    fs.copyFileSync(file, path.join(backupDir, `menu-custom.${ext}`));
    fs.unlinkSync(file);
  }
}

patchEnv();
patchRuntimeBranding();
migrateLegacyPublicFiles();
removeLegacyMenuCustom();

console.log('🃏 Joker KJ: branding runtime aplicado.');
console.log(`♠ Backup: ${path.relative(ROOT, backupDir) || backupDir}`);
console.log('♦ BOT_NAME = Joker KJ');
console.log('♣ menuImage runtime resetado para assets/menu.jpg');
console.log('♣ README público legado migrado para Joker KJ quando presente.');
console.log('♥ IDs, comandos, aliases, banco e sessão não foram alterados.');
