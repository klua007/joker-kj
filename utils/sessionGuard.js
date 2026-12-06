/**
 * utils/sessionGuard.js — UMA INSTÂNCIA POR SESSÃO (e por que isso importa).
 *
 * O PROBLEMA QUE ISSO RESOLVE
 * ---------------------------------------------------------------------------
 * Baileys é um "dispositivo" do WhatsApp: a identidade (chaves + pre-keys) é
 * única. Se dois processos usam a MESMA pasta de sessão ao mesmo tempo, os dois
 * respondem como o mesmo aparelho:
 *
 *   - o servidor derruba um deles com 440 (connectionReplaced);
 *   - os dois geram pre-keys diferentes para a mesma identidade;
 *   - o estado de criptografia dos chats é re-estabelecido;
 *   - o WhatsApp reanuncia a criptografia nas conversas e o número entra num
 *     vaivém de registro → é o que faz aparecer, repetidamente, "As mensagens e
 *     ligações agora são protegidas com a criptografia de ponta a ponta".
 *
 * O lock antigo (`utils/singleInstance`) era um PID em `tmp/.lock`: só valia
 * para o mesmo processo/máquina, sumia junto com o tmp e não tinha heartbeat —
 * um processo travado (zumbi) ou um PID reaproveitado dava falso positivo, e
 * entre Termux e hospedagem não protegia nada.
 *
 * O QUE ESTE MÓDULO FAZ
 * ---------------------------------------------------------------------------
 *   - grava o lock DENTRO da pasta de sessão (`.instance-lock.json`), então
 *     quem aponta para a mesma sessão disputa o mesmo arquivo;
 *   - carrega identidade: instanceId, pid, host, bootId, startedAt, heartbeat;
 *   - heartbeat a cada 15 s (arquivo é reescrito só com metadados);
 *   - recusa iniciar quando o lock é de uma instância VIVA (heartbeat fresco ou
 *     PID vivo na mesma máquina). Nunca apaga credenciais para "resolver".
 *   - lock obsoleto (processo morto, outra máquina sem heartbeat, outro boot do
 *     sistema) é retomado com log explícito;
 *   - NUNCA toca em creds.json, pre-keys ou qualquer arquivo de autenticação.
 *
 * LIMITE HONESTO: arquivo local não enxerga outra máquina. Para o caso
 * Termux + hospedagem a defesa é (a) não versionar a sessão, (b) o 440 do
 * servidor — que `connection/connect.js` detecta e trata como conflito, sem
 * ficar reconectando — e (c) o marcador de conflito gravado aqui
 * (`.conflict.json`), que aparece no boot seguinte e no doctor.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const CONFIG = require('../config');
const logger = require('./logger').child('instance');

const LOCK_NAME = '.instance-lock.json';
const CONFLICT_NAME = '.conflict.json';

/** Identidade desta máquina/boot (Linux: /proc; outros: hostname). */
function bootId() {
  try {
    return fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  } catch (_) {
    return 'unknown';
  }
}

let instanceId = null;
function currentInstanceId() {
  if (!instanceId) instanceId = `${os.hostname()}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
  return instanceId;
}

function sessionDir() {
  return CONFIG.paths.sessionDir;
}

function lockFile(dir = sessionDir()) {
  return path.join(dir, LOCK_NAME);
}

function conflictFile(dir = sessionDir()) {
  return path.join(dir, CONFLICT_NAME);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return null;
  }
}

/** PID existe? (só faz sentido na MESMA máquina) */
function pidAlive(pid) {
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM'; // existe, mas é de outro usuário
  }
}

/**
 * O processo do PID ainda é o bot? Evita falso positivo de PID reaproveitado
 * (o número do PID é reciclado pelo sistema e um processo qualquer "provaria"
 * a instância viva). Lê /proc/<pid>/cmdline — só o NOME do script, nada de
 * conteúdo de mensagem.
 */
function pidLooksLikeBot(pid) {
  try {
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8');
    return /index\.js|start-with-media/.test(cmd);
  } catch (_) {
    // sem /proc (Termux antigo/Android): confia no kill(0)
    return pidAlive(pid);
  }
}

/** Lock de outra instância que ainda está viva AGORA? */
function isLive(lock, now = Date.now()) {
  if (!lock || !lock.instanceId) return false;
  const sameHost = lock.host === os.hostname();
  const sameBoot = !lock.bootId || !bootId() || lock.bootId === 'unknown' || lock.bootId === bootId();
  const heartbeatAge = now - Number(lock.heartbeatAt || lock.startedAt || 0);
  const freshHeartbeat = Number.isFinite(heartbeatAge) && heartbeatAge >= 0 && heartbeatAge < 90 * 1000;

  if (sameHost) {
    // mesma máquina: PID vivo é a prova mais forte
    if (lock.pid && lock.pid !== process.pid) {
      if (sameBoot && pidLooksLikeBot(lock.pid)) return true;
      if (!sameBoot && freshHeartbeat) return true;
      return freshHeartbeat; // processo pode ter trocado de PID (supervisor)
    }
    return freshHeartbeat;
  }
  // outra máquina: não há como checar PID — vale o heartbeat
  return freshHeartbeat;
}

let heartbeatTimer = null;
let heldLock = null;

/** Escreve o lock de forma atômica (tmp + rename). */
function writeLock() {
  const dir = sessionDir();
  const payload = {
    instanceId: currentInstanceId(),
    pid: process.pid,
    host: os.hostname(),
    bootId: bootId(),
    node: process.version,
    startedAt: heldLock ? heldLock.startedAt : new Date().toISOString(),
    heartbeatAt: new Date().toISOString(),
    sessionDir: dir,
  };
  const file = lockFile(dir);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2));
  fs.renameSync(tmp, file);
  heldLock = payload;
}

function startHeartbeat() {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    try {
      writeLock();
    } catch (err) {
      logger.warn({ err: err && err.message }, '[INSTANCE] falha no heartbeat do lock');
    }
  }, 15 * 1000);
  if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();
}

/**
 * Adquire o lock da sessão.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.force] ignora uma instância viva (uso consciente)
 * @returns {{ok:boolean, reason?:string, holder?:object, stale?:boolean}}
 *   Nunca lança e NUNCA apaga credenciais.
 */
function acquire(opts = {}) {
  const dir = sessionDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    logger.warn({ err: err && err.message, dir }, '[INSTANCE] não consegui criar a pasta da sessão');
    return { ok: false, reason: `pasta da sessão inacessível: ${err && err.message}` };
  }

  const file = lockFile(dir);
  const atual = readJson(file);

  if (atual && atual.instanceId !== currentInstanceId() && isLive(atual)) {
    if (!opts.force) {
      logger.error(
        {
          holder: {
            instanceId: atual.instanceId,
            pid: atual.pid,
            host: atual.host,
            startedAt: atual.startedAt,
            heartbeatAt: atual.heartbeatAt,
          },
          sessionDir: dir,
        },
        '[INSTANCE] recusando iniciar: a sessão já está em uso por outra instância viva'
      );
      return { ok: false, reason: 'sessão em uso por outra instância', holder: atual };
    }
    logger.warn({ holder: atual.instanceId }, '[INSTANCE] --force: assumindo sessão que já está em uso');
  } else if (atual && atual.instanceId !== currentInstanceId()) {
    logger.warn(
      {
        stale: {
          instanceId: atual.instanceId,
          pid: atual.pid,
          host: atual.host,
          heartbeatAt: atual.heartbeatAt,
        },
      },
      '[INSTANCE] lock obsoleto (processo encerrado) — retomando a sessão'
    );
  }

  try {
    writeLock();
    startHeartbeat();
    logger.info(
      {
        instanceId: currentInstanceId(),
        pid: process.pid,
        host: os.hostname(),
        sessionDir: dir,
      },
      '[INSTANCE_START] sessão reservada por esta instância'
    );
    return { ok: true, stale: Boolean(atual) };
  } catch (err) {
    logger.warn({ err: err && err.message, dir }, '[INSTANCE] não consegui gravar o lock (seguindo)');
    return { ok: true, reason: `lock não gravado: ${err && err.message}` };
  }
}

/** Libera só o lock DESTA instância (nunca o de outra). */
function release() {
  try {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    const file = lockFile();
    const atual = readJson(file);
    if (atual && atual.instanceId === currentInstanceId()) {
      fs.rmSync(file, { force: true });
      logger.info({ instanceId: currentInstanceId() }, '[INSTANCE] lock liberado');
    }
  } catch (_) {}
}

/**
 * Marca (sem apagar nada) que o servidor acusou conflito de sessão (440).
 * Serve de evidência no próximo boot e no `npm run diagnostico`.
 */
function markConflict(details = {}) {
  try {
    fs.mkdirSync(sessionDir(), { recursive: true });
    const payload = {
      at: new Date().toISOString(),
      instanceId: currentInstanceId(),
      pid: process.pid,
      host: os.hostname(),
      ...details,
      hint:
        'O WhatsApp trocou a conexão por outra sessão deste número. Verifique se o bot está ' +
        'rodando em outro aparelho/hospedagem com a mesma pasta de sessão.',
    };
    fs.writeFileSync(conflictFile(), JSON.stringify(payload, null, 2));
  } catch (_) {}
}

/** Conflito recente (para avisar no boot)? */
function recentConflict(maxAgeMs = 24 * 60 * 60 * 1000) {
  const c = readJson(conflictFile());
  if (!c || !c.at) return null;
  const age = Date.now() - new Date(c.at).getTime();
  return Number.isFinite(age) && age >= 0 && age < maxAgeMs ? { ...c, ageMs: age } : null;
}

/**
 * A pasta de sessão está versionada no git? (credencial dentro do repositório é
 * a origem do "duas máquinas com a mesma identidade"). Só LEITURA: não mexe em
 * índice, não apaga arquivo.
 */
function sessionTrackedByGit() {
  try {
    const { spawnSync } = require('child_process');
    const rel = path.relative(CONFIG.paths.root || process.cwd(), sessionDir());
    if (!rel || rel.startsWith('..')) return false;
    const r = spawnSync('git', ['ls-files', '--error-unmatch', `${rel}/creds.json`], {
      cwd: CONFIG.paths.root || process.cwd(),
      timeout: 4000,
      stdio: ['ignore', 'ignore', 'ignore'],
    });
    return r.status === 0;
  } catch (_) {
    return false;
  }
}

/**
 * Estado atual da trava, só para diagnóstico (`npm run diagnostico`).
 * Não adquire nada, não altera arquivo.
 */
function status() {
  const dir = sessionDir();
  const lock = readJson(lockFile(dir));
  if (!lock) return { live: false, exists: false };
  const live = !!(lock.pid && pidAlive(lock.pid) && pidLooksLikeBot(lock.pid));
  return {
    live,
    exists: true,
    pid: lock.pid,
    host: lock.host,
    instanceId: lock.instanceId,
    startedAt: lock.startedAt,
    heartbeatAt: lock.heartbeatAt,
    staleMs: lock.heartbeatAt ? Date.now() - Date.parse(lock.heartbeatAt) : null,
  };
}

module.exports = {
  LOCK_NAME,
  CONFLICT_NAME,
  acquire,
  release,
  markConflict,
  recentConflict,
  sessionTrackedByGit,
  status,
  currentInstanceId,
  lockFile,
  conflictFile,
  isLive,
  bootId,
  pidLooksLikeBot,
};
