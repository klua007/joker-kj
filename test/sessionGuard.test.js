#!/usr/bin/env node
/**
 * test/sessionGuard.test.js — A SESSÃO NÃO É DERRUBADA PELO PRÓPRIO BOT.
 *
 * Guarda as decisões que vieram da investigação dos dois sintomas:
 *
 *   (a) "a sessão cai sozinha e perde o pareamento"
 *   (b) "os contatos recebem o aviso de criptografia/empresa segura sem falar nada"
 *
 * Cada verificação abaixo corresponde a uma forma concreta de o bot se
 * auto-sabotar. Se uma regressão trouxer qualquer uma delas de volta, este
 * teste falha:
 *
 *   1) duas instâncias com a MESMA pasta de sessão → a segunda é recusada
 *      (antes: dois sockets no mesmo número → 440 → um cai → reanúncio);
 *   2) lock de processo morto é retomado (não trava o bot no boot);
 *   3) `--force` é explícito e ainda assim não apaga credenciais;
 *   4) `markConflict` grava evidência do 440 e `recentConflict` a devolve;
 *   5) `handleLogout` ARQUIVA credenciais em `_invalid/` — NUNCA apaga
 *      (antes: `unlink` em creds.json punha a sessão a perder);
 *   6) `snapshotSession` copia a pasta inteira e mantém só as N mais recentes;
 *   7) o arquivo do lock não contém nada de credencial;
 *   8) a pasta de sessão fora do git é reconhecida como tal.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'joker-sessao-'));
const SESSAO = path.join(SANDBOX, 'sessao');
const BACKUP = path.join(SANDBOX, 'backup');

// a sessão do teste é um diretório temporário — nada toca a sessão real
process.env.SESSION_DIR = SESSAO;
process.env.LOG_DIR = path.join(SANDBOX, 'logs');
process.env.DATABASE_FILE = path.join(SANDBOX, 'teste.db');
try {
  require('../config').paths.backupDir = BACKUP; // usado pelo snapshot
} catch (_) {
  fs.mkdirSync(BACKUP, { recursive: true });
}
fs.mkdirSync(SESSAO, { recursive: true });
fs.mkdirSync(BACKUP, { recursive: true });

const assert = require('assert');
const guard = require('../utils/sessionGuard');
const recovery = require('../connection/sessionRecovery');

let falhas = 0;
const ok = (l) => console.log('✅ ' + l);
const fail = (l, e) => {
  falhas++;
  console.log('❌ ' + l + ' — ' + ((e && e.message) || e));
};

/** Espera o processo filho existir e ter cmdline de bot até N ms. */
function esperarPid(pid, ms = 3000) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) {
    try {
      if (fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').length) return true;
    } catch (_) {}
    // eslint-disable-next-line no-empty
    const t = Date.now();
    while (Date.now() - t < 50) {}
  }
  return false;
}

(async () => {
  /* 1) acquire cria o lock dentro da pasta de sessão */
  try {
    const r = guard.acquire();
    assert.strictEqual(r.ok, true, 'primeira instância deve adquirir');
    const lock = JSON.parse(fs.readFileSync(guard.lockFile(), 'utf8'));
    assert.strictEqual(lock.pid, process.pid, 'lock é deste processo');
    assert.strictEqual(lock.sessionDir, SESSAO, 'lock aponta a pasta de sessão');
    assert.ok(lock.host && lock.bootId && lock.instanceId, 'lock tem host/boot/instância');
    assert.ok(!('creds' in lock) && !('key' in lock), 'lock não guarda credencial');
    ok('1: lock criado DENTRO da pasta de sessão, sem dado de credencial');
  } catch (e) {
    fail('1: acquire', e);
  }

  /* 2) segunda instância VIVA na mesma pasta é recusada */
  let filho = null;
  try {
    const falso = path.join(SANDBOX, 'index.js');
    fs.writeFileSync(falso, 'setInterval(() => {}, 1000);\n');
    filho = spawn(process.execPath, [falso], { stdio: 'ignore' });
    assert.ok(esperarPid(filho.pid), 'processo de teste não subiu');

    // simula a instância do outro processo sobre a MESMA pasta
    fs.writeFileSync(
      guard.lockFile(),
      JSON.stringify({
        instanceId: `outra-${filho.pid}`,
        pid: filho.pid,
        host: os.hostname(),
        bootId: guard.bootId(),
        startedAt: new Date().toISOString(),
        heartbeatAt: new Date().toISOString(),
        sessionDir: SESSAO,
      })
    );

    const r = guard.acquire();
    assert.strictEqual(r.ok, false, 'deveria RECUSAR com instância viva');
    assert.ok(/em uso/i.test(String(r.reason)), 'motivo explica que está em uso');
    assert.strictEqual(r.holder.pid, filho.pid, 'lock informa quem está usando');
    const st = guard.status();
    assert.strictEqual(st.live, true, 'diagnóstico vê a instância viva');
    ok('2: segunda instância com a MESMA sessão é recusada (antes: 440 e reanúncio)');
  } catch (e) {
    fail('2: instância duplicada', e);
  }

  /* 3) lock de processo morto é retomado, sem `--force` */
  try {
    fs.writeFileSync(
      guard.lockFile(),
      JSON.stringify({
        instanceId: 'instancia-morta',
        pid: 999999,
        host: os.hostname(),
        bootId: guard.bootId(),
        startedAt: new Date(Date.now() - 3600e3).toISOString(),
        heartbeatAt: new Date(Date.now() - 3600e3).toISOString(),
        sessionDir: SESSAO,
      })
    );
    const r = guard.acquire();
    assert.strictEqual(r.ok, true, 'lock obsoleto deve ser retomado');
    const st = guard.status();
    assert.strictEqual(st.pid, process.pid, 'lock agora é deste processo');
    ok('3: lock de processo encerrado é retomado (bot não fica preso no boot)');
  } catch (e) {
    fail('3: lock obsoleto', e);
  } finally {
    if (filho) {
      try {
        filho.kill('SIGKILL');
      } catch (_) {}
    }
  }

  /* 4) --force assume, e mesmo assim não mexe em credencial */
  try {
    const creds = { registered: true, me: { id: '5511999999999@s.whatsapp.net' } };
    fs.writeFileSync(path.join(SESSAO, 'creds.json'), JSON.stringify(creds));
    const antes = fs.readFileSync(path.join(SESSAO, 'creds.json'), 'utf8');
    const r = guard.acquire({ force: true });
    assert.strictEqual(r.ok, true, '--force deve assumir');
    const depois = fs.readFileSync(path.join(SESSAO, 'creds.json'), 'utf8');
    assert.strictEqual(depois, antes, '--force não pode alterar credenciais');
    ok('4: --force assume a sessão sem tocar em creds.json');
  } catch (e) {
    fail('4: --force', e);
  }

  /* 5) conflito 440 fica registrado como evidência */
  try {
    guard.markConflict({ statusCode: 440, reason: 'connectionReplaced', uptimeMs: 12345 });
    const c = guard.recentConflict();
    assert.ok(c, 'recentConflict devolve o registro');
    assert.strictEqual(c.statusCode, 440, 'código 440 preservado');
    assert.strictEqual(c.reason, 'connectionReplaced', 'motivo preservado');
    assert.ok(c.at && c.host, 'registro tem data e máquina');
    const bruto = fs.readFileSync(guard.conflictFile(), 'utf8');
    assert.ok(!/creds|key|token/i.test(bruto), 'registro de conflito não guarda segredo');
    ok('5: 440 registrado com data/motivo/máquina — evidência para o próximo boot');
  } catch (e) {
    fail('5: markConflict', e);
  }

  /* 6) logout ARQUIVA credenciais (não apaga) */
  try {
    const r = await recovery.handleLogout();
    assert.deepStrictEqual(r.arquivados, ['creds.json'], 'creds.json arquivado');
    assert.ok(!fs.existsSync(path.join(SESSAO, 'creds.json')), 'saiu do caminho do Baileys');
    const invalidos = path.join(SESSAO, '_invalid');
    assert.ok(fs.existsSync(invalidos), 'pasta _invalid criada');
    const dentro = fs.readdirSync(invalidos, { recursive: true }).map(String);
    assert.ok(
      dentro.some((f) => f.endsWith('creds.json')),
      'creds.json continua no disco (arquivado, não apagado)'
    );
    ok('6: logout ARQUIVA em _invalid/ — credencial nunca é apagada');
  } catch (e) {
    fail('6: handleLogout', e);
  }

  /* 7) snapshot copia a pasta inteira e mantém só as N mais recentes */
  try {
    const preKeys = path.join(SESSAO, 'pre-key-1.json');
    fs.writeFileSync(path.join(SESSAO, 'creds.json'), JSON.stringify({ registered: true, me: { id: 'x@s.whatsapp.net' } }));
    fs.writeFileSync(preKeys, JSON.stringify({ private: 'nao-logar' }));

    const dir = await recovery.snapshotSession(true);
    assert.ok(dir && fs.existsSync(dir), 'snapshot criado');
    assert.ok(fs.existsSync(path.join(dir, 'creds.json')), 'snapshot tem creds.json');
    assert.ok(fs.existsSync(path.join(dir, 'pre-key-1.json')), 'snapshot tem pre-keys');
    assert.ok(!fs.existsSync(path.join(dir, '.instance-lock.json')), 'metadado de lock fica fora');

    // cria mais snapshots do que o limite e confere a poda
    for (let i = 0; i < 4; i++) {
      const fake = path.join(BACKUP, `sessao-snapshot-${Date.now() + i + 1}`);
      fs.mkdirSync(fake, { recursive: true });
      fs.writeFileSync(path.join(fake, 'creds.json'), '{}');
    }
    await recovery.snapshotSession(true);
    const restantes = fs.readdirSync(BACKUP).filter((f) => f.startsWith('sessao-snapshot-'));
    assert.ok(restantes.length <= 2, `poda de snapshots (ficaram ${restantes.length})`);
    ok('7: snapshot da pasta inteira + poda das cópias antigas');
  } catch (e) {
    fail('7: snapshotSession', e);
  }

  /* 8) release só libera o próprio lock e não remove credencial */
  try {
    guard.acquire({ force: true });
    guard.release();
    assert.ok(!fs.existsSync(guard.lockFile()), 'lock removido no release');
    assert.ok(fs.existsSync(path.join(SESSAO, 'creds.json')), 'creds.json intacto no release');
    ok('8: release libera só o lock; sessão permanece no disco');
  } catch (e) {
    fail('8: release', e);
  }

  /* 9) pasta de sessão fora do git é reconhecida */
  try {
    const rastreada = guard.sessionTrackedByGit();
    assert.strictEqual(typeof rastreada, 'boolean', 'sessionTrackedByGit devolve booleano');
    ok(`9: verificação de sessão versionada funciona (rastreada=${rastreada})`);
  } catch (e) {
    fail('9: sessionTrackedByGit', e);
  }

  /* 10) pasta esvaziada por um pull → devolvida do snapshot, sem pareamento */
  try {
    // deixa um snapshot íntegro antes de "perder" a pasta
    await recovery.snapshotSession(true);
    fs.rmSync(SESSAO, { recursive: true, force: true });
    fs.mkdirSync(SESSAO, { recursive: true });

    const r = await recovery.restoreFromSnapshotIfEmpty();
    assert.strictEqual(r.restaurado, true, 'deveria restaurar do snapshot');
    assert.ok(fs.existsSync(path.join(SESSAO, 'creds.json')), 'creds.json devolvido ao disco');
    assert.ok(/sessao-snapshot-/.test(String(r.origem)), 'origem é um snapshot local');

    // com sessão presente, não mexe em nada
    const mtime = fs.statSync(path.join(SESSAO, 'creds.json')).mtimeMs;
    const r2 = await recovery.restoreFromSnapshotIfEmpty();
    assert.strictEqual(r2.restaurado, false, 'sessão presente não deve ser sobrescrita');
    assert.strictEqual(fs.statSync(path.join(SESSAO, 'creds.json')).mtimeMs, mtime, 'arquivo intacto');
    ok('10: pasta esvaziada é restaurada do snapshot local (sem novo pareamento)');
  } catch (e) {
    fail('10: restoreFromSnapshotIfEmpty', e);
  }

  /* limpeza */
  try {
    fs.rmSync(SANDBOX, { recursive: true, force: true });
  } catch (_) {}

  console.log(falhas ? `\n❌ SESSION GUARD TEST: ${falhas} falha(s)` : '\n=== SESSION GUARD TEST: TUDO OK ===');
  process.exit(falhas ? 1 : 0);
})();
