/**
 * utils/singleInstance.js — trava de instância única (compatibilidade).
 *
 * Este módulo nasceu como um PID em `tmp/.lock`. Ele tinha três furos:
 *   1. `tmp/` pode ser limpo/apagado (ou não existir) — a trava sumia;
 *   2. só valia para a mesma máquina, o que não cobre Termux + hospedagem;
 *   3. PID é reaproveitado pelo sistema → falso "já está rodando".
 *
 * Agora a trava de verdade mora em `utils/sessionGuard.js`, DENTRO da pasta de
 * sessão (quem aponta para a mesma sessão disputa o mesmo arquivo), com
 * heartbeat, host e boot id. Este arquivo continua existindo porque o `index.js`
 * e a documentação o citam — a API é a mesma.
 */

'use strict';

const guard = require('./sessionGuard');
const logger = require('./logger').child('instance');

/**
 * Adquire a sessão. Retorna `true` quando pode seguir.
 * Se outra instância viva estiver com a sessão, registra o motivo e devolve
 * `false` — quem chama decide encerrar (o padrão do `index.js`).
 */
function acquireLock(opts = {}) {
  const force = opts.force === true || process.argv.includes('--force');
  const r = guard.acquire({ force });

  if (!r.ok) {
    const h = r.holder || {};
    logger.error(
      { existingPid: h.pid, existingHost: h.host, existingInstance: h.instanceId },
      'outra instância do bot já está rodando com esta sessão'
    );
    console.error(`\n❌ Outra instância do bot já está usando esta sessão`);
    if (h.pid) console.error(`   PID ${h.pid}${h.host ? ` • ${h.host}` : ''}${h.startedAt ? ` • desde ${h.startedAt}` : ''}`);
    console.error('   Suba UM só bot. Para verificar: npm run diagnostico');
    console.error(`   Se tiver certeza de que a outra não existe: ./start.sh --force\n`);
  }

  return r.ok;
}

function releaseLock() {
  guard.release();
}

/** Mantidos para compatibilidade com quem importa o caminho do lock. */
const LOCK_FILE = guard.lockFile();

module.exports = {
  acquireLock,
  releaseLock,
  LOCK_FILE,
};
