#!/usr/bin/env node
/**
 * scripts/sessao-restaurar.js — devolve a sessão a partir de uma cópia local.
 *
 * Para quê: quando a pasta da sessão ficou vazia/incompleta (um `pull` que
 * apagou `sessao/`, um zip incompleto, um `reset --hard`), a alternativa ao
 * pareamento novo é restaurar a MESMA sessão de um snapshot. Isso preserva o
 * dispositivo já registrado — e evita que o WhatsApp reanuncie a criptografia
 * em todas as conversas (que é o que o contato vê como "aviso do nada").
 *
 * Garantias:
 *   • antes de qualquer escrita, a sessão ATUAL é copiada para
 *     `backup/pre-restore-<data>/`;
 *   • nada é apagado — arquivos existentes só são sobrescritos com
 *     `--sobrescrever`;
 *   • nada é enviado para lugar nenhum; é cópia de pasta local.
 *
 * Uso:
 *   npm run sessao:restaurar                  → lista os snapshots
 *   npm run sessao:restaurar -- --ultimo      → restaura o mais recente
 *   npm run sessao:restaurar -- --de 1        → restaura o snapshot nº 1 da lista
 *   npm run sessao:restaurar -- --ultimo --sobrescrever
 */

'use strict';

const fs = require('fs');
const path = require('path');
const CONFIG = require('../config');

const dir = CONFIG.paths.sessionDir;
const backupDir = CONFIG.paths.backupDir;
const args = process.argv.slice(2);
const sobrescrever = args.includes('--sobrescrever');
const ultimo = args.includes('--ultimo');
const idxArg = args.indexOf('--de');
const escolha = idxArg >= 0 ? Number(args[idxArg + 1]) : null;

function snapshots() {
  try {
    return fs
      .readdirSync(backupDir)
      .filter((f) => f.startsWith('sessao-snapshot-'))
      .sort()
      .map((f) => path.join(backupDir, f));
  } catch (_) {
    return [];
  }
}

function resumo(pasta) {
  const tem = (re) => {
    try {
      return fs.readdirSync(pasta).filter((f) => re.test(f)).length;
    } catch (_) {
      return 0;
    }
  };
  return {
    creds: fs.existsSync(path.join(pasta, 'creds.json')),
    preKeys: tem(/^pre-key-.*\.json$/),
    identity: tem(/^identity-key-.*\.json$/),
  };
}

const lista = snapshots();

console.log('\n📂 pasta da sessão:', dir);
console.log('📦 snapshots disponíveis:', lista.length ? '' : 'nenhum\n');
lista.forEach((p, i) => {
  const r = resumo(p);
  const quando = new Date(fs.statSync(p).mtimeMs).toLocaleString();
  console.log(
    `  [${i + 1}] ${path.basename(p)}  ${quando}\n` +
      `      creds: ${r.creds ? 'sim' : 'NÃO'} • pre-keys: ${r.preKeys} • identity: ${r.identity}`
  );
});

if (!lista.length) {
  console.log('⚠️  Sem snapshot não há o que restaurar.');
  console.log('   O bot cria um snapshot automaticamente ao conectar (a cada 6h).');
  process.exit(1);
}

let alvo = null;
if (ultimo) alvo = lista[lista.length - 1];
else if (escolha && lista[escolha - 1]) alvo = lista[escolha - 1];

if (!alvo) {
  console.log('\nNada foi alterado. Para restaurar:');
  console.log('  npm run sessao:restaurar -- --ultimo');
  console.log('  npm run sessao:restaurar -- --de <n>');
  process.exit(0);
}

const r = resumo(alvo);
if (!r.creds) {
  console.error(`\n❌ ${path.basename(alvo)} não tem creds.json — não serve para restaurar.`);
  process.exit(1);
}

// 1) guarda o estado ATUAL antes de mexer em qualquer coisa
const agora = path.join(backupDir, `pre-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`);
try {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) {
    fs.mkdirSync(agora, { recursive: true });
    fs.cpSync(dir, agora, { recursive: true });
    console.log(`\n🛟 estado atual preservado em: ${agora}`);
  }
} catch (err) {
  console.error(`❌ não consegui preservar o estado atual: ${err.message}`);
  console.error('   Nada foi alterado.');
  process.exit(1);
}

// 2) copia o snapshot (nunca apaga o que já existe, salvo --sobrescrever)
try {
  fs.mkdirSync(dir, { recursive: true });
  const nomes = fs.readdirSync(alvo);
  let copiados = 0;
  let pulados = 0;
  for (const nome of nomes) {
    const origem = path.join(alvo, nome);
    const destino = path.join(dir, nome);
    const existe = fs.existsSync(destino);
    if (existe && !sobrescrever) {
      pulados += 1;
      continue;
    }
    fs.cpSync(origem, destino, { recursive: true, force: sobrescrever });
    copiados += 1;
  }
  console.log(`\n✅ restaurado de ${path.basename(alvo)}: ${copiados} item(ns) copiado(s)`);
  if (pulados) {
    console.log(`   ${pulados} item(ns) já existiam e foram mantidos (use --sobrescrever para trocar)`);
  }
  console.log('\n▶ Reinicie o bot: ./start.sh');
  console.log('  Não é necessário parear de novo: é a mesma sessão de antes.\n');
} catch (err) {
  console.error(`❌ falha ao restaurar: ${err.message}`);
  console.error(`   Estado anterior está em: ${agora}`);
  process.exit(1);
}
