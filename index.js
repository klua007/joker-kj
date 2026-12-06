/**
 * index.js — ponto de entrada do Joker KJ.
 *
 * Fluxo:
 *   1. splash profissional no terminal
 *   2. configuração + diretórios
 *   3. banco de dados
 *   4. carregamento de comandos (plugins) e menus
 *   5. interface interativa de conexão (pairing code / restauração de sessão)
 */

'use strict';

/* LUA_HOST_YTDLP_BOOTSTRAP */
(() => {
  try {
    const fs = require('fs');
    const path = require('path');

    if (process.platform !== 'linux') {
      return;
    }

    const binDir = path.join(__dirname, 'bin');

    const source =
      process.arch === 'arm64'
        ? path.join(binDir, 'yt-dlp-linux-arm64')
        : path.join(binDir, 'yt-dlp-linux-x64');

    const target =
      path.join(binDir, 'yt-dlp');

    if (!fs.existsSync(source)) {
      console.log(
        `[YOUTUBE] ⚠ yt-dlp portátil não encontrado para ${process.arch}`
      );

      return;
    }

    try {
      const precisaCopiar =
        !fs.existsSync(target) ||
        fs.statSync(target).size !== fs.statSync(source).size;

      if (precisaCopiar) {
        fs.copyFileSync(source, target);
      }

      fs.chmodSync(source, 0o755);
      fs.chmodSync(target, 0o755);

      process.env.PATH =
        `${binDir}${path.delimiter}${process.env.PATH || ''}`;

      process.env.YTDLP_PATH =
        target;

      console.log(
        `[YOUTUBE] ✅ yt-dlp portátil preparado (${process.arch})`
      );
    } catch (err) {
      console.log(
        `[YOUTUBE] ⚠ Falha preparando yt-dlp: ${err.message}`
      );
    }
  } catch (err) {
    console.log(
      `[YOUTUBE] ⚠ Bootstrap yt-dlp: ${err.message}`
    );
  }
})();


// Detecta o modo interativo ANTES de carregar o logger:
// em terminal interativo, os logs JSON vão para o arquivo (terminal limpo).
// Usa tty.isatty() porque process.stdin.isTTY é undefined no Termux.
const terminal = require('./utils/terminal');
const INTERACTIVE = terminal.isInteractive() && !process.env.LUA_NO_UI;
if (INTERACTIVE) process.env.LOG_QUIET = '1';

// O libsignal (protocolo criptográfico usado pelo Baileys) escreve direto no
// console (console.warn/console.info) mensagens internas como
// "Closing open session in favor of incoming prekey bundle" e chega a
// despejar a sessão inteira (chaves) no terminal. Em modo interativo, filtra
// SOMENTE esse ruído — o restante do console (a UI) continua intacto.
if (INTERACTIVE) {
  const NOISE = /Closing open session|Closing session/i;
  const quiet = (orig) =>
    function (...args) {
      for (const a of args) {
        if (typeof a === 'string' && NOISE.test(a)) return;
      }
      return orig.apply(console, args);
    };
  for (const m of ['log', 'info', 'warn', 'debug']) {
    const orig = console[m].bind(console);
    console[m] = quiet(orig);
  }
}


const ui = require('./connection/connectionUI');
ui.splash();

const CONFIG = require('./config');
CONFIG.helpers.ensureDirs();
ui.ok('Configuração carregada');

// Diretório temporário UTILIZÁVEL antes de qualquer coisa do Baileys: no
// Android/Termux o padrão do Node (/tmp) pode não existir e TODO envio de
// mídia (ou seja: todo download) falha com ENOENT. Ver utils/tmpdir.js.
try {
  const tmp = require('./utils/tmpdir').ensureTmpDir(CONFIG.paths.tmpDir);
  if (tmp.changed) console.log(`⚠️  TMPDIR ajustado: ${tmp.motivo}`);
} catch (_) {
  /* nunca impede o boot */
}

// single instance lock — agora DENTRO da pasta de sessão, com heartbeat e
// identidade da máquina (utils/sessionGuard.js). Duas instâncias com a mesma
// sessão derrubam uma à outra com 440 e forçam o WhatsApp a re-estabelecer a
// criptografia das conversas (os avisos repetidos de "criptografia de ponta a
// ponta"). Recusar a segunda instância é mais seguro do que as duas brigarem.
const singleInstance = require('./utils/singleInstance');
if (!singleInstance.acquireLock()) {
  // Nada de apagar sessão/credenciais aqui: só não iniciar.
  // Código 3 = "sessão ocupada", para o start.sh NÃO entrar em loop de restart
  // (reiniciar em cima de outra instância só multiplica conexões 440).
  process.exit(3);
}
ui.ok('Instância única verificada (lock na pasta da sessão)');

// Sessão versionada no git = o mesmo "aparelho" existindo em mais de uma
// máquina. Só avisa: nunca mexe no índice do git nem em arquivo de credencial.
try {
  const guard = require('./utils/sessionGuard');
  const earlyLog = require('./utils/logger');
  if (guard.sessionTrackedByGit()) {
    const aviso =
      'a pasta de sessão está VERSIONADA no git — um clone/cópia carrega a mesma ' +
      'identidade do WhatsApp. Tire do git na sua máquina (os arquivos continuam no disco): ' +
      'git rm -r --cached sessao && git commit -m "sessao fora do git"';
    earlyLog.warn({ sessionDir: CONFIG.paths.sessionDir }, aviso);
    console.log(`⚠️  ${aviso}`);
  }
  const conflito = guard.recentConflict();
  if (conflito) {
    const horas = Math.round((conflito.ageMs || 0) / 3600000);
    console.error('⚠️  CONFLITO DE SESSÃO nas últimas 24h (o WhatsApp trocou a conexão por outra sessão deste número).');
    console.error(`   Visto em ${conflito.at} • ${conflito.host || '?'} • instância ${conflito.instanceId || '?'} (há ~${horas}h)`);
    console.error('   Verifique se o bot roda em outro aparelho/hospedagem com a MESMA pasta de sessão.');
    console.error(`   Detalhes: ${guard.conflictFile()}`);
  }
} catch (_) {
  /* diagnóstico nunca impede o boot */
}

// ── validação do .env: nunca inicializar sem dono ──────────────────────
if (!CONFIG.owner.numbers.length) {
  console.error('ERRO: dono não configurado no .env');
  console.error('   Edite o .env e defina OWNER_NUMBER=5511999999999 (DDI+DDD+número).');
  console.error('   Para vários donos: OWNER_NUMBERS=5511999999999,5511988888888');
  process.exit(1);
}

const logger = require('./utils/logger');
const groupAccess = require('./utils/groupAccess');

// banco
const database = require('./database/database');
database.open();
ui.ok('Banco de dados conectado');

// resumo técnico do boot (stack + configuração efetiva)
const settings = require('./database/settings');
const BAILEYS_VERSION = require('@lucasmod/boruto-vk7-baileys/package.json').version;
console.log(`Baileys: @lucasmod/boruto-vk7-baileys@${BAILEYS_VERSION}`);
console.log(`Prefixo: ${CONFIG.bot.prefix}`);
console.log(`Owner: ${CONFIG.owner.numbers.length ? 'CONFIGURADO' : 'NÃO CONFIGURADO'}`);
console.log(`Botões: ${settings.buttonsEnabled() ? 'ATIVADOS' : 'DESATIVADOS'}`);

// motores de download (YouTube) — aviso imediato se faltar yt-dlp/ffmpeg no Termux
const youtubeEngine = require('./downloaders/youtube');
console.log(
  `[MOTORES] yt-dlp: ${
    youtubeEngine.ytdlpAvailable()
      ? 'DISPONÍVEL ✔ (motor principal do YouTube)'
      : 'AUSENTE ✘ → pkg install python && pip install -U yt-dlp'
  }`
);
console.log(
  `[MOTORES] ffmpeg: ${
    youtubeEngine.ffmpegAvailable()
      ? 'DISPONÍVEL ✔ (mescla vídeo+áudio e converte)'
      : 'AUSENTE ✘ → pkg install ffmpeg'
  }`
);
if (!youtubeEngine.ytdlpAvailable()) {
  console.log('[MOTORES] Sem yt-dlp, o YouTube usa o motor reserva (ytdl-core), que hoje costuma falhar');
  console.log('[MOTORES] com "Sign in to confirm you are not a bot". Rode: node scripts/downloads-doctor.js');
}

// A sessão existe no disco? Se a pasta foi esvaziada (um `pull` que traga um
// commit que apaga `sessao/`, limpeza de tmp, sync…), devolve do snapshot local
// ANTES de qualquer tentativa de conexão — sem isso o bot cairia em pareamento
// novo, criando identidade nova e reanunciando a criptografia a todos.
try {
  const rec = require('./connection/sessionRecovery');
  rec
    .restoreFromSnapshotIfEmpty()
    .then((r) => {
      if (r && r.restaurado) console.log('🛟 Sessão recuperada do snapshot local (sem novo pareamento)');
    })
    .catch(() => {});
} catch (_) {}

// comandos/plugins
const { loadCommands } = require('./commands/loader');
const { registry } = require('./engine/plugins');
loadCommands(true);
ui.ok('Plugins carregados');
ui.ok('Comandos carregados');
ui.ok('Menus carregados');
logger.info(`🃏 ${CONFIG.bot.name} v${CONFIG.bot.version} — ${registry.count()} comandos em ${registry.plugins.size} plugins`);
logger.info({ tag: 'BOOT' }, `[JOKER KJ][BOOT] Baileys: @lucasmod/boruto-vk7-baileys@${BAILEYS_VERSION}`);
// QUAL CÓDIGO ESTE PROCESSO CARREGOU. O doctor compara com o disco e diz se
// falta reiniciar (o `git pull` muda o disco, não o processo em execução — foi
// exatamente o que confundiu em 25/09/2026). Ver utils/buildInfo.js.
try {
  const info = require('./utils/buildInfo');
  const marca = info.assinatura();
  logger.info(
    { tag: 'BOOT', rev: marca.rev, mtimeMs: marca.mtimeMs },
    `[JOKER KJ][BOOT] código carregado: ${marca.rev || 'sem git'}`
  );
  ui.ok(`Código no ar: ${marca.rev || 'sem git'}`);
} catch (_) {
  /* nunca impede o boot */
}
logger.info({ tag: 'OWNER' }, '[JOKER KJ][OWNER] Owner carregado do .env');

// handlers
const commandHandler = require('./handlers/commandHandler');
const groupHandler = require('./handlers/groupHandler');
const eventHandler = require('./handlers/eventHandler');
const janitor = require('./utils/janitor');
const autobot = require('./utils/autobot');
const chatSerial = require('./utils/chatSerial');
const safety = require('./utils/safety');
const connection = require('./connection/connect');
const { cleanupTmp } = require('./utils/download');
const autoBackup = require('./utils/autoBackup');
autoBackup.startAutoBackup();

/* ------------------------- roteamento de eventos ------------------------ */

const membershipRequests = require('./utils/membershipRequests');
const membershipMonitor = require('./utils/membershipMonitor');

connection.onMessage((sock, messages, type, transportMeta = {}) => {
  for (const msg of messages) {
    const handlerQueuedAt = Date.now();
    const socketReceivedAt = transportMeta.receivedAtById && msg && msg.key
      ? transportMeta.receivedAtById.get(msg.key.id) || transportMeta.receivedAt
      : transportMeta.receivedAt;
    const chatJid = msg && msg.key && msg.key.remoteJid;
    const task = async () => {
      // O vendor entrega pedidos como stubs no mesmo pipeline de messages.upsert.
      const consumed = await membershipRequests.handleMessage(sock, msg, type);
      if (consumed) return;
      const handlerStartedAt = Date.now();
      await commandHandler.handleMessage(sock, msg, type, {
        socketReceivedAt,
        handlerQueuedAt,
        handlerStartedAt,
      });
    };
    const run = chatSerial.enqueue(chatJid, task);
    run.catch((err) => logger.error({ err: err.message, chatJid }, 'erro não tratado em mensagem'));
  }
});
connection.onGroupParticipants((sock, ev) => {
  const groupJid = ev && ev.id;
  const list = Array.isArray(ev && ev.participants) ? ev.participants : [];
  let botEnabled = true;
  try { botEnabled = groupJid ? require('./database/rental').isGroupBotEnabled(groupJid) : false; } catch (_) { botEnabled = false; }
  if (process.env.WELCOME_DEBUG === '1' || process.env.PERF_DEBUG === '1') {
    const welcomeState = groupJid ? require('./database/welcome').getState(groupJid) : {};
    logger.info({ groupJid, action: ev && ev.action, participantsCount: list.length, welcomeEnabled: !!welcomeState.welcome_enabled, botEnabled, handlerReached: botEnabled }, '[WELCOME_EVENT]');
  }
  if (!botEnabled) return;
  require('./plugins/communityAudit').handle(sock, ev).catch((err) => {
    logger.error({ err: err.message, groupJid: ev && ev.id }, '[DATABASE_AUDIT_ERROR] handler failed');
  });
  groupAccess.guardExternalEntry(sock, ev).catch((err) => {
    logger.error({ groupJid: ev && ev.id, code: err && err.code }, '[GROUP_ACCESS] entry guard failed');
  });
  groupHandler.handleGroupParticipants(sock, ev).catch((err) => {
    logger.error({ err: err.message }, 'erro em group-participants');
  });
});

connection.onGroupUpdate((sock, ev) => {
  groupHandler.handleGroupUpdate(sock, ev).catch((err) => {
    logger.error({ err: err.message }, 'erro em groups.update');
  });
});

// Eventos usados pelos antis que não podem ser decididos pela mensagem:
// edição/revogação (anti editar/apagar), reação (anti reação) e chamada.
connection.onMessageUpdate((sock, updates) => {
  eventHandler.handleMessageUpdate(sock, updates).catch((err) => {
    logger.error({ err: err.message }, 'erro em messages.update');
  });
});

connection.onReaction((sock, reactions) => {
  eventHandler.handleReactions(sock, reactions).catch((err) => {
    logger.error({ err: err.message }, 'erro em messages.reaction');
  });
});

connection.onCall((sock, calls) => {
  eventHandler.handleCalls(sock, calls).catch((err) => {
    logger.error({ err: err.message }, 'erro em call');
  });
});

/* ---------------------- AutoBot + faxina de memória ---------------------- */

// Cria as chaves padrão dos recursos globais e garante que o núcleo do
// AutoBot está carregado antes de qualquer mensagem chegar.
autobot.boot();
ui.ok(`AutoBot pronto (${autobot.FEATURES.length} recursos)`);

const policy = safety.summary();
if (policy.safeMode) {
  console.log('   🛡️  MODO SEGURO ligado: sem cards HTML, sem menu por lista/botões e sem pagamento.');
} else {
  console.log('   🖼️  Cards HTML e menu por botões ATIVOS (padrão).');
}

// UM timer para todas as limpezas de memória (utils/janitor).
janitor.start();
// Um único monitor lógico; após reconnect ele consulta connection.getSocket().
membershipMonitor.start(() => connection.getSocket());

/* --------------------------- limpeza de tmp ----------------------------- */

setInterval(() => {
  try {
    cleanupTmp(30 * 60 * 1000);
  } catch (_) {}
}, 15 * 60 * 1000).unref();

/* --------------------------- erros globais ------------------------------ */

process.on('unhandledRejection', (reason) => {
  logger.error({ err: (reason && reason.message) || String(reason) }, 'unhandledRejection');
});

process.on('uncaughtException', (err) => {
  // o bot NUNCA deve morrer por uma exceção não capturada
  logger.error({ err: err.message, stack: err.stack }, 'uncaughtException (ignorada)');
});

/* -------------------------- desligamento limpo -------------------------- */

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'desligando...');
  try {
    const autoBackup = require('./utils/autoBackup');
    autoBackup.stopAutoBackup();
  } catch (_) {}
  try {
    const singleInstance = require('./utils/singleInstance');
    singleInstance.releaseLock();
  } catch (_) {}
  try {
    await connection.shutdown();
  } catch (_) {}
  try {
    database.close();
  } catch (_) {}
  setTimeout(() => process.exit(0), 300);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

/*
 * Saída do processo — o elo que faltava no diagnóstico.
 *
 * "A sessão cai e eu tenho que iniciar de novo" quase sempre é o PROCESSO
 * morrendo (Termux matando por bateria, supervisor, OOM, exceção em callback
 * nativo), e não o socket fechando: sem este handler, o log terminava no meio,
 * sem dizer que o processo tinha saído nem com qual código.
 *
 * `exit` é síncrono: só libera o lock e escreve uma linha. Nada de conteúdo.
 */
process.on('exit', (code) => {
  try {
    require('./utils/sessionGuard').release();
  } catch (_) {}
  try {
    logger.info(
      {
        instanceId: require('./utils/sessionGuard').currentInstanceId(),
        pid: process.pid,
        exitCode: code,
        uptimeMs: Math.round(process.uptime() * 1000),
      },
      '[PROCESS_EXIT] processo do bot encerrado'
    );
    // o descritor pode estar em buffer: force a escrita antes de morrer
    if (typeof logger.flush === 'function') logger.flush();
  } catch (_) {}
});

/* --------------------------- interface / conexão ------------------------ */

ui.ok('Sistema de conexão iniciado');
ui.run().catch((err) => {
  logger.error({ err: err.message }, 'erro na interface de terminal');
});
