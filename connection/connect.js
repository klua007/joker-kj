/**
 * connection/connect.js — conexão principal do Joker KJ (Baileys).
 *
 * - usa EXCLUSIVAMENTE pairing code (QR desabilitado)
 * - restaura sessão automaticamente (creds persistidas)
 * - reconexão automática com backoff (apenas quando há sessão registrada)
 * - proteção contra múltiplas conexões simultâneas
 * - eventos de status para a interface de terminal (connectionUI)
 * - nunca imprime credenciais
 * - erros de conexão do Baileys são gravados em logs/baileys-*.log (observáveis)
 */

'use strict';

const fs = require('fs');
const path = require('path');

const {
  default: makeWASocket,
  useMultiFileAuthState,
  makeCacheableSignalKeyStore,
  DisconnectReason,
  Browsers,
} = require('@lucasmod/boruto-vk7-baileys');
const pino = require('pino');
const CONFIG = require('../config');
const logger = require('../utils/logger').child('connection');
const activity = require('../utils/activity');
const pairing = require('./pairing');
const sessionRecovery = require('./sessionRecovery');
const sessionBacklog = require('../utils/sessionBacklog');
const sessionGuard = require('../utils/sessionGuard');
const metaAi = require('../utils/metaAi');

let sock = null;
let lifecycleOpen = false;
let connecting = false;
let reconnectAttempts = 0;
let reconnectTimer = null;
let shutdownRequested = false;
let skipCloseHandling = false;
let sessionWasRegistered = false;
let loggedOutDetected = false; // trava: impede reconexão após logout real
let pairingCodeRequested = false; // true após gerar o código (reconexão NÃO re-gera)
let pendingPhone = null;      // número para re-tentar pairing (se necessário)
let currentPhoneDigits = null;
let lastCloseReason = null;
let socketGeneration = 0;
let activeGeneration = 0;
let reconnectInFlight = null;
const reconnectHistory = [];
let lastSessionSync = null;
let conflictDetected = false;
let openAt = 0; // quando a conexão atual abriu (para medir uptime no close)

// Versão do protocolo usada no socket ATUAL (e se foi validada como atual).
// O tratamento do 405 usa isso para decidir a retentativa controlada.
let versionSource = null;
let versionIsLatest = false;
// Retentativa controlada por 405: no máximo UMA por janela de tempo, para
// nunca entrar em ciclo de reconexão com a mesma revisão.
let revalidatedForOutdated = false;
// Revisão obtida do WhatsApp Web, guardada por processo: reconexões normais
// reaproveitam sem nova consulta de rede; a retentativa de 405 força refresco.
let cachedVersionInfo = null;

// Diagnóstico focado no caminho de entrada. Desligado por padrão para não
// acrescentar I/O ao runtime normal. Não registra texto/conteúdo de mensagens.
const SOCKET_DIAG = process.env.PERF_DEBUG === '1' || process.env.SOCKET_DIAG === '1';

/**
 * Tempos de rede do socket. Os padrões são EXATAMENTE os da biblioteca
 * (vendor/boruto-vk7-baileys/lib/Defaults) — nada muda no comportamento normal;
 * ficam aqui para poder ajustar pelo `.env` sem editar código quando o sintoma
 * é "envio pendurado" (timeout curto) ou "cai com rede ruim" (timeout longo).
 */
function envMs(nome, padrao) {
  const n = Number(process.env[nome]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : padrao;
}
const socketInputStats = { upserts: 0, append: 0, notify: 0, other: 0, messages: 0, historyChats: 0, historyMessages: 0 };
function messageTimestampMs(value) {
  if (value == null) return null;
  const n = typeof value === 'object' && typeof value.toNumber === 'function' ? value.toNumber() : Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n < 1e12 ? n * 1000 : n;
}
function socketDiagLog(payload, message) {
  if (SOCKET_DIAG) logger.info(payload, message);
}

/*
 * WATCHDOG DE QUALIDADE DO SOCKET
 *
 * O Baileys pode continuar reportando connection=open enquanto os notify
 * chegam progressivamente atrasados. Nesse estado o commandHandler está
 * saudável, mas recebe mensagens com dezenas de segundos de atraso.
 *
 * Não usamos silêncio/inatividade como critério: grupos podem simplesmente
 * ficar sem mensagens. O sinal usado aqui é a idade das mensagens recebidas.
 *
 * Proteções anti-loop:
 * - 30 s de carência após SOCKET_OPEN;
 * - mensagens/stubs de sistema não contam;
 * - mesmo messageId só conta uma vez;
 * - 3 notify distintos >= 10 s antes de reciclar;
 * - um notify >= 30 s também caracteriza degradação severa,
 *   desde que não haja tráfego fresco há algum tempo;
 * - no máximo uma reciclagem automática por minuto.
 */
const SOCKET_HEALTH_ARM_MS = Math.max(
  10000,
  Number(process.env.SOCKET_HEALTH_ARM_MS) || 30000
);

const SOCKET_HEALTH_DELAY_MS = Math.max(
  5000,
  Number(process.env.SOCKET_HEALTH_DELAY_MS) || 10000
);

const SOCKET_HEALTH_SEVERE_MS = Math.max(
  SOCKET_HEALTH_DELAY_MS,
  Number(process.env.SOCKET_HEALTH_SEVERE_MS) || 30000
);

const SOCKET_HEALTH_WINDOW_MS = Math.max(
  15000,
  Number(process.env.SOCKET_HEALTH_WINDOW_MS) || 45000
);

const SOCKET_HEALTH_HITS = Math.max(
  2,
  Number(process.env.SOCKET_HEALTH_HITS) || 3
);

const SOCKET_HEALTH_COOLDOWN_MS = Math.max(
  30000,
  Number(process.env.SOCKET_HEALTH_COOLDOWN_MS) || 60000
);

const SOCKET_HEALTH_FRESH_MS = 3000;
const SOCKET_HEALTH_NO_FRESH_MS = 15000;
const SOCKET_HEALTH_RESTART_DELAY_MS = 1200;
const SOCKET_HEALTH_SEEN_TTL_MS = 2 * 60 * 1000;

let socketOpenedAt = 0;
let lastFreshNotifyAt = 0;
let lastHealthRecycleAt = 0;
let lastHealthCooldownLogAt = 0;
let healthRecyclePending = false;
let delayedNotifySamples = [];

const healthSeenIds = new Map();

function resetSocketHealth(at = 0) {
  socketOpenedAt = at;
  lastFreshNotifyAt = at;
  delayedNotifySamples = [];
  healthSeenIds.clear();
  healthRecyclePending = false;
}

function pruneSocketHealth(now) {
  delayedNotifySamples = delayedNotifySamples.filter(
    (entry) =>
      now - entry.at <=
      SOCKET_HEALTH_WINDOW_MS
  );

  for (const [key, expiresAt] of healthSeenIds) {
    if (expiresAt <= now) {
      healthSeenIds.delete(key);
    }
  }

  while (healthSeenIds.size > 5000) {
    const first =
      healthSeenIds.keys().next().value;

    if (first === undefined) break;
    healthSeenIds.delete(first);
  }
}

function recycleDegradedSocket(sockRef, generation, diagnostic) {
  const now = Date.now();

  if (
    healthRecyclePending ||
    shutdownRequested ||
    loggedOutDetected ||
    conflictDetected ||
    generation !== activeGeneration ||
    sockRef !== sock
  ) {
    return;
  }

  if (
    lastHealthRecycleAt &&
    now - lastHealthRecycleAt <
      SOCKET_HEALTH_COOLDOWN_MS
  ) {
    if (
      now - lastHealthCooldownLogAt >
      30000
    ) {
      lastHealthCooldownLogAt = now;

      logger.warn(
        {
          socketGeneration: generation,
          cooldownRemainingMs:
            SOCKET_HEALTH_COOLDOWN_MS -
            (now - lastHealthRecycleAt),
          ...diagnostic,
        },
        '[SOCKET_HEALTH_COOLDOWN]'
      );
    }

    return;
  }

  healthRecyclePending = true;
  lastHealthRecycleAt = now;

  logger.warn(
    {
      socketGeneration: generation,
      ...diagnostic,
    },
    '[SOCKET_HEALTH_DEGRADED]'
  );

  /*
   * Dá um intervalo mínimo para o upsert atual terminar de atravessar
   * o pipeline. Depois substitui apenas a geração atual.
   */
  setTimeout(() => {
    if (
      shutdownRequested ||
      loggedOutDetected ||
      conflictDetected ||
      generation !== activeGeneration ||
      sockRef !== sock
    ) {
      healthRecyclePending = false;
      return;
    }

    logger.warn(
      {
        socketGeneration: generation,
        ...diagnostic,
      },
      '[SOCKET_HEALTH_RECYCLE]'
    );

    lifecycleOpen = false;

    /*
     * disposeSocket remove listeners do socket velho, então o close
     * desse socket não pode disparar uma segunda reconexão.
     */
    disposeSocket();

    /*
     * scheduleReconnect já possui reconnectTimer,
     * reconnectInFlight, conflictDetected, loggedOutDetected,
     * limite de tentativas e backoff.
     */
    scheduleReconnect(1500);
  }, SOCKET_HEALTH_RESTART_DELAY_MS);
}

function observeSocketHealth(type, messages, receivedAt, sockRef, generation) {
  if (
    String(type || '').toLowerCase() !== 'notify' ||
    !lifecycleOpen ||
    generation !== activeGeneration ||
    sockRef !== sock ||
    healthRecyclePending
  ) {
    return;
  }

  const now =
    Number(receivedAt) ||
    Date.now();

  if (
    !socketOpenedAt ||
    now - socketOpenedAt <
      SOCKET_HEALTH_ARM_MS
  ) {
    return;
  }

  pruneSocketHealth(now);

  const batch =
    Array.isArray(messages)
      ? messages
      : [];

  for (const message of batch) {
    if (!message) continue;

    /*
     * Eventos de sistema, membership e falhas de decrypt não medem
     * latência real de mensagens de usuário.
     */
    if (
      message.messageStubType !== undefined &&
      message.messageStubType !== null &&
      Number(message.messageStubType) !== 0
    ) {
      continue;
    }

    const key =
      message.key ||
      {};

    const messageId =
      key.id;

    const chatJid =
      key.remoteJid;

    if (
      !messageId ||
      !chatJid
    ) {
      continue;
    }

    const healthKey =
      `${chatJid}|${messageId}`;

    /*
     * O fork pode reenviar o mesmo ID com timestamp diferente.
     * Para saúde do socket ele conta UMA vez.
     */
    if (healthSeenIds.has(healthKey)) {
      continue;
    }

    healthSeenIds.set(
      healthKey,
      now +
        SOCKET_HEALTH_SEEN_TTL_MS
    );

    const timestamp =
      messageTimestampMs(
        message.messageTimestamp
      );

    if (timestamp == null) {
      continue;
    }

    const ageMs =
      Math.max(
        0,
        now - timestamp
      );

    if (
      ageMs <=
      SOCKET_HEALTH_FRESH_MS
    ) {
      lastFreshNotifyAt = now;

      /*
       * Tráfego realmente fresco significa que o fluxo voltou
       * a acompanhar o servidor. Reinicia a janela de suspeita.
       */
      delayedNotifySamples = [];
      continue;
    }

    if (
      ageMs <
      SOCKET_HEALTH_DELAY_MS
    ) {
      continue;
    }

    delayedNotifySamples.push({
      at: now,
      ageMs,
      chatJid,
      messageId,
    });

    socketDiagLog(
      {
        socketGeneration: generation,
        ageMs,
        delayedHits:
          delayedNotifySamples.length,
        msSinceFresh:
          Math.max(
            0,
            now -
              lastFreshNotifyAt
          ),
      },
      '[SOCKET_HEALTH_SAMPLE]'
    );
  }

  pruneSocketHealth(now);

  if (!delayedNotifySamples.length) {
    return;
  }

  const msSinceFresh =
    Math.max(
      0,
      now -
        lastFreshNotifyAt
    );

  const maxAgeMs =
    Math.max(
      ...delayedNotifySamples.map(
        (entry) => entry.ageMs
      )
    );

  const distinctChats =
    new Set(
      delayedNotifySamples.map(
        (entry) => entry.chatJid
      )
    ).size;

  /*
   * Uma mensagem antiga isolada pode ser replay/sincronização tardia
   * do próprio WhatsApp. Ela não é evidência suficiente para matar
   * uma conexão saudável.
   *
   * Só reciclamos quando o atraso aparece repetidamente e em mais
   * de um chat, o que caracteriza degradação global do transporte.
   */
  const enoughEvidence =
    delayedNotifySamples.length >=
      SOCKET_HEALTH_HITS &&
    distinctChats >= 2;

  const burstDegraded =
    enoughEvidence &&
    msSinceFresh >=
      SOCKET_HEALTH_DELAY_MS;

  const severelyDegraded =
    enoughEvidence &&
    maxAgeMs >=
      SOCKET_HEALTH_SEVERE_MS &&
    msSinceFresh >=
      SOCKET_HEALTH_NO_FRESH_MS;

  if (
    !burstDegraded &&
    !severelyDegraded
  ) {
    return;
  }

  recycleDegradedSocket(
    sockRef,
    generation,
    {
      reason:
        severelyDegraded
          ? 'severe_message_delay'
          : 'repeated_message_delay',

      delayedHits:
        delayedNotifySamples.length,

      distinctChats,
      maxAgeMs,
      msSinceFresh,
      windowMs:
        SOCKET_HEALTH_WINDOW_MS,
    }
  );
}

// Limite de tentativas AUTOMÁTICAS de reconexão. Após esgotar, para de
// tentar sozinho e avisa (evita o loop infinito "reconectando...").
const MAX_RECONNECT_ATTEMPTS = 8;

// Listeners de evento registrados pelo index.js. Cada um tem UM dono —
// evita o problema de "listener que nunca roda" ou de dois handlers
// disputando o mesmo evento.
const listeners = {
  message: null,          // messages.upsert
  groupParticipants: null, // group-participants.update
  groupUpdate: null,       // groups.update
  messageUpdate: null,     // messages.update (edição/revogação) — antis de edição/apagar
  reaction: null,          // messages.reaction — anti reação
  call: null,              // call — anti chamada
};
const statusListeners = new Set();

/* --------------------------- eventos de status ----------------------- */

function emitStatus(ev) {
  for (const fn of statusListeners) {
    try {
      fn(ev);
    } catch (_) {
      /* listener não pode derrubar a conexão */
    }
  }
}

/** Registra um listener de status. Retorna função de unsubscribe. */
function setStatusListener(fn) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

/* ------------------------- logger do Baileys ------------------------- */

// O Baileys NÃO pode ficar em 'silent': erros de handshake/stream precisam
// ser observáveis. Aqui os logs dele vão para logs/baileys-YYYY-MM-DD.log
// (terminal continua limpo). Nível via BAILEYS_LOG_LEVEL (padrão: warn).
// Com LUA_DEBUG_CONN=1 os logs também aparecem no terminal (diagnóstico).
let _baileysLogger = null;
function baileysLogger() {
  if (_baileysLogger) return _baileysLogger;
  fs.mkdirSync(CONFIG.paths.logsDir, { recursive: true });
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const file = path.join(CONFIG.paths.logsDir, `baileys-${y}-${m}-${day}.log`);
  const level = process.env.BAILEYS_LOG_LEVEL || 'warn';
  // fs.createWriteStream (mesmo padrão do logger do projeto): sem o
  // comportamento "sonic boom is not ready yet" do pino.destination
  // em saídas rápidas do processo.
  const streams = [{ stream: fs.createWriteStream(file, { flags: 'a' }) }];
  if (process.env.LUA_DEBUG_CONN === '1') {
    streams.push({ stream: process.stdout, level: 'debug' });
  }
  _baileysLogger = pino(
    {
      level,
      base: undefined,
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: {
        paths: ['password', 'token', 'secret', 'credential', 'credentials', 'noiseKey', 'signalIdentities'],
        censor: '[REDACTED]',
      },
    },
    pino.multistream(streams)
  );
  return _baileysLogger;
}

/* ------------------------------ listeners ---------------------------- */

function onMessage(fn) {
  listeners.message = fn;
}
function onGroupParticipants(fn) {
  listeners.groupParticipants = fn;
}
function onGroupUpdate(fn) {
  listeners.groupUpdate = fn;
}
function onMessageUpdate(fn) {
  listeners.messageUpdate = fn;
}
function onReaction(fn) {
  listeners.reaction = fn;
}
function onCall(fn) {
  listeners.call = fn;
}

/* ------------------------------ getters ------------------------------ */

function getSocket() {
  return sock;
}

function isConnected() {
  // O lifecycle `connection.update` é a fonte canônica. Alguns builds do fork
  // não expõem `ws.readyState` de forma confiável mesmo enquanto processam DMs.
  return !!(sock && lifecycleOpen && sock.user && (!sock.ws || sock.ws.readyState === undefined || sock.ws.readyState === 1));
}

function markShutdown() {
  shutdownRequested = true;
}

function isShutdownRequested() {
  return shutdownRequested;
}

function resetReconnect() {
  reconnectAttempts = 0;
}

function phoneDigitsFromJid(jid) {
  const s = String(jid || '').split(':')[0].split('@')[0];
  return /\d/.test(s) ? s : null;
}

/** Estado atual da conexão (para a UI). */
function getStatus() {
  const jid = (sock && sock.user && sock.user.id) || null;
  return {
    connected: isConnected(),
    jid,
    phoneDigits: jid ? phoneDigitsFromJid(jid) : currentPhoneDigits,
    lastReason: lastCloseReason,
    socketGeneration: activeGeneration,
    reconnectInProgress: Boolean(reconnectInFlight || reconnectTimer || connecting),
    reconnectBlockedByConflict: conflictDetected,
    reconnectsLast5m: reconnectHistory.filter((t) => Date.now() - t < 5 * 60 * 1000).length,
    sessionSync: lastSessionSync,
  };
}

/* ------------------------------ conexão ------------------------------ */

/**
 * Encerra o socket anterior (se houver) ANTES de criar um novo.
 * Impede dois sockets simultâneos (que geram connectionReplaced/conflict).
 */
function disposeSocket() {
  if (!sock) return;
  const old = sock;
  sock = null;

  /*
   * O socket deixou de ser o socket ativo imediatamente.
   * Não carregamos estado "open" da geração anterior para a próxima.
   */
  lifecycleOpen = false;
  resetSocketHealth(0);

  // remove listeners primeiro: o 'close' do socket antigo não deve disparar
  // a reconexão nem limpar o socket novo
  try {
    old.ev.removeAllListeners();
  } catch (_) {
    /* ignora */
  }
  try {
    if (old.ws && !old.ws.isClosed && !old.ws.isClosing) old.ws.close();
  } catch (_) {
    /* ignora */
  }
  logger.info({ socketGeneration: activeGeneration }, '[SOCKET_DISPOSE]');
}

/**
 * Conecta ao WhatsApp.
 * @param {object} opts { phone } — número normalizado (somente dígitos) para
 *   gerar o pairing code. Omitido quando há sessão registrada (restauração).
 */
async function connect({ phone, revalidateVersion = false } = {}) {
  if (connecting) {
    logger.warn('já existe uma conexão em andamento (protegendo contra dupla conexão)');
    return sock;
  }

  /*
   * connect({}) também é usado pela UI e por rotinas de restauração.
   * Uma chamada duplicada NÃO pode substituir um socket que já está ONLINE.
   *
   * Novo pareamento com phone continua autorizado.
   */
  if (!phone && isConnected()) {
    logger.info(
      { socketGeneration: activeGeneration },
      '[CONNECT_SKIPPED_ALREADY_OPEN]'
    );
    return sock;
  }

  connecting = true;
  // Uma chamada explícita (menu/boot) pode tentar novamente após o operador
  // verificar processos/sessões. O scheduler nunca chega aqui enquanto o
  // conflito estiver bloqueado.
  if (conflictDetected) {
    conflictDetected = false;
    logger.info('[CONNECTION_CONFLICT_RESET] tentativa manual após conflito');
  }
  if (phone) {
    // novo pareamento solicitado explicitamente → libera a trava de logout
    // e zera o contador de reconexões (recomeço limpo)
    loggedOutDetected = false;
    reconnectAttempts = 0;
    pendingPhone = null;
    pairingCodeRequested = false;
    currentPhoneDigits = null;
  }
  emitStatus({ type: 'connecting' });
  try {
    // 1) nunca dois sockets ao mesmo tempo
    disposeSocket();

    // 2) carrega a sessão salva (se existir)
    const { state, saveCreds } = await useMultiFileAuthState(CONFIG.paths.sessionDir);
    sessionWasRegistered = !!state.creds.registered; // valor da TENTATIVA ATUAL
    logger.info({ registered: sessionWasRegistered }, 'auth state carregado');

    // 3) versão do protocolo — estratégia de prioridade em connection/waVersion.
    //    WA_VERSION (.env) válida → revisão REAL do WhatsApp Web (sw.js) →
    //    baileys-version.json oficial → versão embutida. Timeout embutido;
    //    a função NUNCA lança e registra a origem usada.
    const { resolveVersion } = require('./waVersion');
    let versionInfo = null;
    if (cachedVersionInfo && !revalidateVersion) {
      versionInfo = cachedVersionInfo;
      logger.info({ source: versionInfo.source, version: versionInfo.version.join('.') }, '[VERSION] reutilizando revisão já obtida nesta execução');
    } else {
      versionInfo = await resolveVersion({ envVersion: CONFIG.waVersion });
      // WA_VERSION manual é soberana: não guardamos como cache "detectado".
      if (versionInfo.source !== 'env') cachedVersionInfo = versionInfo;
      if (revalidateVersion) {
        logger.info({ source: versionInfo.source, validatedAsCurrent: versionInfo.isLatest }, '[VERSION] revisão reconsultada para a retentativa de 405');
      }
    }
    const version = versionInfo.version;
    versionSource = versionInfo.source;
    versionIsLatest = versionInfo.isLatest;
    logger.info(
      {
        version: version.join('.'),
        source: versionInfo.source,
        label: versionInfo.label,
        validatedAsCurrent: versionInfo.isLatest,
      },
      '[CONNECTION] versão do protocolo definida — criando socket'
    );

    // 4) cria o socket (com fingerprint e presença seguros anti-ban)
    const antiBan = require('../utils/antiBan');
    const browserConfig = antiBan.getBrowserConfig(Browsers);
    const markOnline = CONFIG.security ? CONFIG.security.markOnline : false;

    // CACHE DE METADADOS DE GRUPO: sem isto, TODO envio em grupo consulta a
    // lista de participantes AO VIVO e SEM PRAZO (Socket/messages-send.js:837 →
    // groups.js:24). Quando o servidor não responde essa consulta — acontecia no
    // grupo de comunidade/LID do dono (25/09) — o envio fica pendurado para
    // sempre: o comando roda, o bot fica "digitando…" e nada aparece no chat.
    // Com `cachedGroupMetadata` a biblioteca usa o cache e não faz a consulta.
    const groupMetadataCache = require('../utils/groupMetadataCache');
    const safeNodeCache = require('../utils/safeNodeCache');

    // INTERRUPTORES DE EMERGÊNCIA (código sem edição, só .env, e reiniciar):
    //   SAFE_CACHE=0      → volta aos caches padrão da biblioteca
    //   GROUP_META_CACHE=0 → volta à consulta de metadados ao vivo
    // Servem para ISOLAR uma suspeita em segundos, sem mexer em código.
    const semCacheSeguro = String(process.env.SAFE_CACHE || '1') === '0';
    const semCacheGrupo = String(process.env.GROUP_META_CACHE || '1') === '0';
    if (semCacheSeguro) logger.warn('SAFE_CACHE=0 — usando os caches padrão da biblioteca');
    if (semCacheGrupo) logger.warn('GROUP_META_CACHE=0 — consulta de metadados ao vivo (sem cache)');

    const generation = ++socketGeneration;
    activeGeneration = generation;
    logger.info({ socketGeneration: generation }, '[SOCKET_CREATE]');
    sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        // 3º argumento = o cache da biblioteca: usamos a versão blindada
        // (utils/safeNodeCache.js) — uma chave inválida vira "miss" em vez de
        // TypeError que derruba o envio
        keys: makeCacheableSignalKeyStore(
          state.keys,
          baileysLogger(),
          semCacheSeguro ? undefined : safeNodeCache.criar({}, 'signalStore')
        ),
      },
      printQRInTerminal: false, // QR desabilitado por design
      // tempos explícitos (padrões da biblioteca, ajustáveis por .env)
      connectTimeoutMs: envMs('WA_CONNECT_TIMEOUT_MS', 20000),
      keepAliveIntervalMs: envMs('WA_KEEPALIVE_MS', 30000),
      defaultQueryTimeoutMs: envMs('WA_QUERY_TIMEOUT_MS', 60000),
      retryRequestDelayMs: envMs('WA_RETRY_DELAY_MS', 250),
      browser: browserConfig,
      logger: baileysLogger(),
      generateHighQualityLinkPreview: false,
      syncFullHistory: false,
      markOnlineOnConnect: markOnline,
      // usado DENTRO do envio de grupo: responde do cache (fresco), renova em
      // segundo plano (vencido) ou busca com prazo (frio). NUNCA pendura.
      ...(semCacheGrupo ? {} : { cachedGroupMetadata: groupMetadataCache.cachedGroupMetadata }),
      // cache de dispositivos por usuário: é ele que estourava
      // "Cannot read properties of undefined (reading 'toString')" quando um
      // participante do grupo (modo LID) vinha sem id (NodeCache.formatKey).
      // Esta versão não lança — uma chave inválida vira um "miss".
      ...(semCacheSeguro ? {} : { userDevicesCache: safeNodeCache.criar() }),
    });
    logger.info(
      {
        browser: browserConfig[0] + ' ' + browserConfig[1],
        markOnline,
        tempos: {
          connectTimeoutMs: envMs('WA_CONNECT_TIMEOUT_MS', 20000),
          keepAliveIntervalMs: envMs('WA_KEEPALIVE_MS', 30000),
          defaultQueryTimeoutMs: envMs('WA_QUERY_TIMEOUT_MS', 60000),
          retryRequestDelayMs: envMs('WA_RETRY_DELAY_MS', 250),
        },
        sessionDir: CONFIG.paths.sessionDir,
        // inventário (contagem), para separar "sessão completa" de "restos"
        saude: sessionRecovery.sessionHealth(),
      },
      '[SOCKET_CREATE] socket criado — aguardando connection.update'
    );

    // metadados de grupo: cache + prazo nas consultas (as dos NOSSOS comandos
    // também, que até agora podiam pendurar em grupo de comunidade/LID) e
    // aquecimento em segundo plano com a lista de grupos do número.
    if (!semCacheGrupo) groupMetadataCache.attach(sock);

    // Sistema automático de avaliações: mantém o socket atual.
    try {
      require('../utils/reviews').attach(sock);
    } catch (err) {
      logger.warn(
        { err: err && err.message },
        '[REVIEW_SOCKET_ATTACH_FAILED]'
      );
    }
    // EXPERIMENTAL (selective payment/text): anexa a API de transporte
    // seletivo ao socket SEM substituí-lo (ver utils/selective.js).
    try {
      require('../utils/selective').attachToSocket(sock);
    } catch (_) {
      /* a API seletiva é opcional e nunca pode impedir a conexão */
    }
    wireEvents(sock, saveCreds, generation);

    if (!state.creds.registered) {
      if (!phone && !pairingCodeRequested) {
        const err = new Error('Número não informado para o pairing code.');
        err.code = 'PHONE_REQUIRED';
        throw err;
      }
      if (phone) {
        pendingPhone = String(phone).replace(/\D/g, '');
        currentPhoneDigits = pendingPhone;
        pairingCodeRequested = false; // novo pareamento → vai re-pedir o código
        // ⚠️ IMPORTANTE: espera o websocket abrir e o handshake concluir
        // (evento 'qr') ANTES de pedir o código. O requestPairingCode chama
        // sendNode, que lança "Connection Closed" (428) se o websocket ainda
        // não estiver aberto — isso acontecia em redes lentas (Termux/dados
        // móveis) quando o pedido era feito imediatamente após makeWASocket.
        logger.info('aguardando handshake do websocket antes de pedir o código');
        try {
          await sock.waitForConnectionUpdate(
            (u) => Boolean(u.qr) || u.connection === 'open',
            60000
          );
        } catch (e) {
          // conexão fechou durante o handshake (ex.: rate-limit) — propaga
          throw e;
        }
        const code = await pairing.requestPairingCode(sock, pendingPhone);
        pairingCodeRequested = true;
        logger.info('pairing code gerado');
        emitStatus({ type: 'pairing-code', code, phone: pendingPhone });
      } else {
        // reconexão durante pareamento (após restartRequired): o código já
        // gerado continua válido — NÃO re-pede código, apenas reconecta e
        // aguarda o servidor concluir o login.
        currentPhoneDigits =
          phoneDigitsFromJid(state.creds.me && state.creds.me.id) || pendingPhone;
        logger.info('pareamento em andamento — reconectando (código continua válido)');
        emitStatus({ type: 'awaiting-pairing' });
      }
    } else {
      pendingPhone = null;
      currentPhoneDigits = state.creds.me ? phoneDigitsFromJid(state.creds.me.id) : null;
      emitStatus({ type: 'restoring' });
      logger.info({ jid: state.creds.me && state.creds.me.id }, 'sessão restaurada — reconectando');
    }

    return sock;
  } catch (err) {
    logger.error({ err: err.message }, 'falha ao iniciar conexão');
    sock = null;
    let reason = err.message || 'erro desconhecido';
    // mensagem amigável para os erros mais comuns de pareamento
    if (phone) {
      if (/rate|overlimit|429/i.test(reason)) {
        reason = 'O WhatsApp limitou as tentativas de pareamento (rate-limit). Isso acontece após várias tentativas seguidas. AGUARDE alguns minutos — às vezes horas — antes de tentar de novo.';
      } else if (/closed|close|econn|socket|reset|refused|timed ?out/i.test(reason)) {
        reason = 'O WhatsApp fechou a conexão ao pedir o código. Causas comuns: número já em uso em outro aparelho, muitas tentativas em pouco tempo (aguarde alguns minutos) ou internet instável.';
      }
    }
    emitStatus({ type: 'failed', reason });
    // só reconecta sozinho se esta tentativa era de restauração de sessão
    // (sessionWasRegistered já reflete a tentativa atual — sem valor obsoleto)
    if (sessionWasRegistered) scheduleReconnect();
    return null;
  } finally {
    connecting = false;
  }
}

/* --------------------------- eventos Baileys ------------------------- */

/*
 * FILA DE GRAVAÇÃO DAS CREDENCIAIS
 *
 * `creds.update` pode disparar várias vezes em sequência (renovação de
 * pre-keys, mudança de identidade). Antes cada evento chamava `saveCreds` na
 * hora: duas gravações simultâneas no MESMO `creds.json` podem intercalar bytes
 * e deixar o arquivo inválido — no boot seguinte isso vira `badSession`, e um
 * novo pareamento (identidade nova) faz o WhatsApp reanunciar a criptografia
 * nas conversas.
 *
 * Agora as gravações são SERIALIZADAS (uma de cada vez, na ordem dos eventos) e
 * cada uma é medida. Nada de conteúdo/chave no log: só geração, duração e fila.
 */
let credsWriteChain = Promise.resolve();
let credsWritesPending = 0;
let credsWritesTotal = 0;

function queueCredsSave(saveCreds, generation) {
  credsWritesPending += 1;
  credsWritesTotal += 1;
  credsWriteChain = credsWriteChain.then(async () => {
    const startedAt = Date.now();
    try {
      await saveCreds();
      logger.info(
        {
          socketGeneration: generation,
          ms: Date.now() - startedAt,
          fila: credsWritesPending,
          total: credsWritesTotal,
        },
        '[CREDS_SAVE] credenciais gravadas'
      );
    } catch (err) {
      logger.error(
        {
          socketGeneration: generation,
          errorName: err && err.name,
          errorMessage: err && err.message,
          ms: Date.now() - startedAt,
        },
        '[CREDS_SAVE_ERROR] falha ao gravar credenciais'
      );
    } finally {
      credsWritesPending -= 1;
    }
  });
  return credsWriteChain;
}

function wireEvents(sockRef, saveCreds, generation) {
  sockRef.ev.on('creds.update', (update) => {
    if (generation !== activeGeneration) {
      logger.info({ socketGeneration: generation, activeGeneration }, '[CREDS_UPDATE_IGNORED] socket antigo');
      return;
    }
    logger.info(
      { socketGeneration: generation, campos: update && typeof update === 'object' ? Object.keys(update).length : 0 },
      '[CREDS_UPDATE] atualização de credenciais recebida'
    );
    queueCredsSave(saveCreds, generation);
  });
  sockRef.ev.on('connection.update', (update) => handleConnectionUpdate(update, sockRef, generation));

  sockRef.ev.on('messages.upsert', ({ messages, type }) => {
    const receivedAt = Date.now();
    const batch = Array.isArray(messages) ? messages : [];

    /*
     * Classifica a saúde ANTES de shouldDrop().
     *
     * shouldDrop() cria tombstones para notify válido/stale. Se fizermos
     * esta consulta depois, uma mensagem legítima pareceria replay.
     *
     * healthBatch:
     *   - aceita notify real mesmo quando chegou muito atrasado;
     *   - ignora append, replay conhecido e stub de decrypt.
     *
     * accepted:
     *   - continua sendo a única lista entregue ao commandHandler.
     */
    const healthBatch = batch.filter((message) =>
      sessionBacklog.shouldObserveHealth(
        type,
        message,
        receivedAt
      )
    );

    const accepted = batch.filter((message) =>
      !sessionBacklog.shouldDrop(
        type,
        message,
        receivedAt
      )
    );

    observeSocketHealth(
      type,
      healthBatch,
      receivedAt,
      sockRef,
      generation
    );

    socketInputStats.upserts += 1;
    socketInputStats.messages += batch.length;
    if (type === 'append') socketInputStats.append += batch.length;
    else if (type === 'notify') socketInputStats.notify += batch.length;
    else socketInputStats.other += batch.length;
    socketDiagLog({ type: type || 'unknown', count: batch.length, receivedAt }, '[RAW_UPSERT]');

    const receivedAtById = new Map();
    // Esta observação ocorre antes de membershipRequests, commandHandler e do
    // logger visual. Não imprime texto nem payload da mensagem.
    for (const m of batch) {
      const key = m && m.key;
      const messageId = key && key.id;
      const chatJid = key && key.remoteJid;
      const messageTimestamp = messageTimestampMs(m && m.messageTimestamp);
      const ageMs = messageTimestamp == null ? null : Math.max(0, receivedAt - messageTimestamp);
      if (messageId) receivedAtById.set(messageId, receivedAt);
      socketDiagLog({ type: type || 'unknown', chatJid, messageId, messageTimestamp, receivedAt, ageMs }, '[RAW_MESSAGE_AGE]');
    }

    // Diagnóstico de recepção em comunidades/grupos LID (baixo ruído: só
    // dispara para mensagens LID ou stubs de cifra — o caso que investigamos).
    for (const m of accepted) {
      // Auditoria opt-in: somente nomes/tipos/presença; nunca conteúdo privado.
      metaAi.probeMessage(m);
      const jid = m.key && m.key.remoteJid;
      const participant = m.key && m.key.participant;
      const participantAlt = m.key && m.key.participantAlt;
      const lidGroup = String(jid || '').endsWith('@g.us') && (
        String(participant || '').endsWith('@lid') ||
        String(participantAlt || '').endsWith('@lid')
      );
      const isStub = m && m.messageStubType !== undefined && m.messageStubType !== null && m.messageStubType !== 0;
      if (isStub) {
        logger.info(
          {
            remoteJid: jid,
            messageStubType: m.messageStubType,
            messageStubParameters: Array.isArray(m.messageStubParameters) ? m.messageStubParameters : [],
            participant,
            keyRemoteJid: jid,
          },
          '[WA_RUNTIME] messages.upsert stub'
        );
      }
      if (lidGroup || isStub) {
        logger.info(
          { chat: jid, participant, participantAlt, type, stub: m.messageStubType },
          '[RECV] mensagem LID/cifra recebida no socket'
        );
        activity.terminalLine(
          `[RECV] socket: chat=${jid} lid=${lidGroup ? 'sim' : 'nao'} stub=${typeof m.messageStubType === 'number' ? m.messageStubType : '-'} type=${type}`
        );
      }
    }
    if (listeners.message && accepted.length) listeners.message(sockRef, accepted, type, { receivedAt, receivedAtById });
  });

  // O fork emite history sync como evento separado. Apenas resumimos; não
  // encaminhamos esse evento ao commandHandler nem ao logger visual.
  sockRef.ev.on('messaging-history.set', (data = {}) => {
    const chats = Array.isArray(data.chats) ? data.chats.length : 0;
    const messages = Array.isArray(data.messages) ? data.messages.length : 0;
    socketInputStats.historyChats += chats;
    socketInputStats.historyMessages += messages;
    socketDiagLog({ chats, messages, contacts: Array.isArray(data.contacts) ? data.contacts.length : 0, isLatest: !!data.isLatest, syncType: data.syncType }, '[HISTORY_SYNC]');
  });

  // Instrumentação runtime:  o fork também expõe pedidos como group.join-request
  // em process-message.js. Neste estágio apenas observamos; não redirecionamos
  // o fluxo automático antes de confirmar o evento real no Termux.
  sockRef.ev.on('group.join-request', (request) => {
    logger.info(
      {
        groupJid: request && request.id,
        participant: request && request.participant,
        action: request && request.action,
        method: request && request.method,
      },
      '[WA_RUNTIME] group.join-request'
    );
  });

  sockRef.ev.on('group-participants.update', (ev) => {
    if (listeners.groupParticipants) listeners.groupParticipants(sockRef, ev);
  });

  sockRef.ev.on('groups.update', (ev) => {
    if (listeners.groupUpdate) listeners.groupUpdate(sockRef, ev);
  });

  // Edição e "apagar para todos" chegam por messages.update; reações por
  // messages.reaction; chamadas por call. Sem estes listeners, os antis
  // correspondentes simplesmente não existiriam (era o caso antes).
  sockRef.ev.on('messages.update', (updates) => {
    if (listeners.messageUpdate) listeners.messageUpdate(sockRef, updates);
  });

  sockRef.ev.on('messages.reaction', (reactions) => {
    if (listeners.reaction) listeners.reaction(sockRef, reactions);
  });

  sockRef.ev.on('call', (calls) => {
    if (listeners.call) listeners.call(sockRef, calls);
  });

  if (SOCKET_DIAG) {
    const listenerCount = typeof sockRef.ev.listenerCount === 'function'
      ? sockRef.ev.listenerCount('messages.upsert')
      : (typeof sockRef.ev.listeners === 'function' ? sockRef.ev.listeners('messages.upsert').length : 'unavailable');
    logger.info({ event: 'messages.upsert', listenerCount }, '[SOCKET_LISTENERS]');
  }
}

/** Mensagem amigável (pt-BR) para um código de fechamento da conexão. */
function friendlyCloseReason(statusCode) {
  switch (statusCode) {
    case 405:
      return 'O WhatsApp recusou a conexão com status 405 (Connection Failure). Isso costuma significar que a versão do cliente (revisão do WhatsApp Web) está desatualizada ou incompatível — não é falha de internet. O bot vai tentar UMA vez com a revisão atual; se não conseguir, defina WA_VERSION no .env com uma revisão atual (ex.: 2,3000,<revisão>).';
    case 429:
      return 'O WhatsApp limitou as tentativas de pareamento (rate-limit). Aguarde alguns minutos — às vezes horas — antes de tentar de novo.';
    case DisconnectReason.connectionClosed:
      return 'O WhatsApp fechou a conexão (connectionClosed). Causas comuns: muitas tentativas em pouco tempo, número em uso em outro aparelho, ou internet instável.';
    case DisconnectReason.connectionLost: // 408 (timedOut tem o mesmo código)
      return 'Conexão perdida / tempo esgotado (timeout). Verifique a internet (prefira Wi-Fi) e tente de novo.';
    case DisconnectReason.connectionReplaced:
      return 'A conexão foi substituída (connectionReplaced) — outra sessão assumiu este número.';
    case DisconnectReason.badSession:
      return 'A sessão salva é inválida (badSession). O WhatsApp não aceita essas credenciais — use "Trocar sessão" e refaça o pareamento.';
    case DisconnectReason.multideviceMismatch:
      return 'Este número não aceita multi-dispositivo (multideviceMismatch).';
    case DisconnectReason.forbidden:
      return 'Acesso negado pelo WhatsApp (forbidden).';
    case DisconnectReason.unavailableService:
      return 'Serviço do WhatsApp indisponível no momento (unavailableService). Tente de novo em instantes.';
    default:
      return 'A conexão fechou sem um código de erro identificável (possível falha de rede). Verifique a internet.';
  }
}

/**
 * Trata atualizações de conexão (abertura, fechamento, logout, restart).
 */
function handleConnectionUpdate(update, sockRef, generation = activeGeneration) {
  const { connection, lastDisconnect } = update || {};
  const error = lastDisconnect && lastDisconnect.error;
  const statusCode = error && error.output ? error.output.statusCode : undefined;
  const reason = statusCode != null ? (DisconnectReason[statusCode] || String(statusCode)) : 'unknown';
  const diagnostic = {
    socketGeneration: generation,
    connection: connection || null,
    isNewLogin: Boolean(update && update.isNewLogin),
    qrPresent: Boolean(update && update.qr),
    lastDisconnectPresent: Boolean(lastDisconnect),
    statusCode: statusCode == null ? null : statusCode,
    reasonName: reason,
    errorName: error && error.name,
    errorMessage: error && error.message,
    willReconnect: Boolean(connection === 'close' && statusCode !== DisconnectReason.loggedOut),
    reconnectSource: 'connection.update',
  };
  if (connection === 'close' || connection === 'open' || process.env.SOCKET_DIAG === '1') logger.info(diagnostic, '[CONNECTION_STATE]');
  if (generation !== activeGeneration) {
    logger.info({ socketGeneration: generation, activeGeneration }, '[STALE_CONNECTION_UPDATE_IGNORED]');
    return;
  }

  if (connection === 'connecting') {
    logger.info('connection.update: connecting (handshake em andamento)');
    return;
  }

  if (connection === 'open') {
    const openedAt = Date.now();

    lifecycleOpen = true;
    resetSocketHealth(openedAt);
    sessionBacklog.markSessionOnline(openedAt);
    resetReconnect();
    // conexão validada: uma futura crise de 405 (horas depois) pode ter a sua
    // própria retentativa controlada — o limite é por crise, não por processo
    revalidatedForOutdated = false;
    sessionWasRegistered = true;
    pendingPhone = null;
    pairingCodeRequested = false;
    currentPhoneDigits = phoneDigitsFromJid(sockRef.user && sockRef.user.id) || currentPhoneDigits;
    lastSessionSync = { generation, state: 'open', at: new Date().toISOString() };
    openAt = openedAt;
    logger.info(
      {
        socketGeneration: generation,
        instanceId: sessionGuard.currentInstanceId(),
        pid: process.pid,
        jid: sockRef.user && sockRef.user.id,
        registered: sessionWasRegistered,
        sessao: sessionWasRegistered ? 'restaurada' : 'pareamento novo',
      },
      '[SOCKET_OPEN] conexão aberta'
    );
    // Diagnóstico de identidade LID (comunidades dependem do LID da sessão).
    logger.info(
      { id: sockRef.user && sockRef.user.id, lid: sockRef.user && sockRef.user.lid, hasLid: !!(sockRef.user && sockRef.user.lid) },
      'identidade do bot (id + lid)'
    );
    sessionRecovery.backupCreds().catch(() => {});
    // cópia da pasta INTEIRA da sessão (chaves/pre-keys), no máximo a cada 6h:
    // é o que permite recuperar a sessão se uma atualização mexer nos arquivos
    sessionRecovery.snapshotSession().catch(() => {});
    // Horário automático dos grupos (!horariogrupo): re-arma as programações
    // salvas e reconcilia o estado UMA vez (boot e reconexões, sem duplicar).
    try {
      require('../utils/groupSchedule').onConnected();
    } catch (err) {
      logger.warn({ err: err && err.message }, 'horário dos grupos: falha ao recuperar programações');
    }
    emitStatus({ type: 'open', jid: sockRef.user && sockRef.user.id });
    return;
  }

  if (connection === 'close') {
    lifecycleOpen = false;
    resetSocketHealth(0);
    lastCloseReason = reason;
    reconnectHistory.push(Date.now());
    while (reconnectHistory.length && Date.now() - reconnectHistory[0] > 5 * 60 * 1000) reconnectHistory.shift();
    const uptimeMs = openAt ? Date.now() - openAt : null;
    logger.warn(
      {
        socketGeneration: generation,
        instanceId: sessionGuard.currentInstanceId(),
        pid: process.pid,
        statusCode: statusCode == null ? null : statusCode,
        codeName: reason,
        reasonText: error && error.message,
        uptimeMs,
        willReconnect: statusCode !== DisconnectReason.loggedOut &&
          statusCode !== DisconnectReason.connectionReplaced &&
          statusCode !== DisconnectReason.badSession &&
          statusCode !== DisconnectReason.forbidden &&
          statusCode !== DisconnectReason.multideviceMismatch,
      },
      '[SOCKET_CLOSE] conexão fechada'
    );
    if (sockRef === sock) sock = null; // só limpa se for o socket ATUAL (evita soquete antigo apagar o novo)

    if (skipCloseHandling) {
      skipCloseHandling = false;
      return;
    }
    if (shutdownRequested) return;

    /*
     * 405 — VERSÃO DO CLIENTE REJEITADA
     *
     * O servidor respondeu `CB:failure reason=405` (ou rejeitou o upgrade do
     * WebSocket com 405): a revisão anunciada não é mais aceita. NÃO é falha
     * de internet.
     *
     * Regra anti-loop: no máximo UMA retentativa controlada por processo,
     * reconsultando a revisão real do WhatsApp Web. Se essa revisão não puder
     * ser obtida (ou já era a usada), paramos com diagnóstico — nunca
     * reconectamos repetidamente com a mesma versão.
     */
    if (statusCode === 405) {
      logger.error(
        { socketGeneration: generation, statusCode, reason, versionSource, versionIsLatest },
        '[CONNECTION_405_CLIENT_OUTDATED] versão do cliente rejeitada pelo WhatsApp'
      );
      logger.warn(
        'a versão anunciada pode estar desatualizada/incompatível; isso NÃO indica problema de internet'
      );
      if (revalidatedForOutdated) {
        logger.error(
          'já houve uma retentativa com a revisão atual — parando para não repetir a mesma versão em ciclo'
        );
        emitStatus({
          type: 'failed',
          reason:
            friendlyCloseReason(405) +
            ' Já tentamos reconsultar a revisão atual; o problema persiste. Não há novas tentativas automáticas.',
        });
        return;
      }
      revalidatedForOutdated = true;
      logger.info('reconsultando a revisão do WhatsApp Web antes da única retentativa controlada');
      scheduleReconnect(3000, { revalidateVersion: true });
      return;
    }

    if (statusCode === 429) {
      // WhatsApp limitou tentativas de pareamento
      logger.warn('rate-limit (429) — WhatsApp limitou tentativas de pareamento');
      emitStatus({ type: 'failed', reason: friendlyCloseReason(429) });
      if (!sessionWasRegistered) {
        pendingPhone = null;
        pairingCodeRequested = false;
        return;
      }
      // sessão registrada: 429 é recuperável → cai no bloco de reconexão abaixo
    }

    if (
      DisconnectReason.connectionReplaced != null &&
      statusCode === DisconnectReason.connectionReplaced
    ) {
      // 440 é conflito real: outra sessão/processo assumiu o número. Não fazer
      // loop de reconexão, não apagar auth e não disputar a sessão.
      conflictDetected = true;
      reconnectAttempts = 0;
      // evidência em arquivo (a sessão é compartilhada com outra instância)
      sessionGuard.markConflict({ statusCode, reason, uptimeMs });
      logger.error(
        {
          socketGeneration: generation,
          statusCode,
          reason,
          instanceId: sessionGuard.currentInstanceId(),
          host: require('os').hostname(),
          dica: 'outra instância do bot está usando o mesmo número/sessão (Termux ou hospedagem)',
        },
        '[CONNECTION_CONFLICT_STOPPED] 440: conexão assumida por outra sessão — não reconectando'
      );
      emitStatus({ type: 'failed', reason: friendlyCloseReason(statusCode) });
      return;
    }

    if (statusCode === DisconnectReason.loggedOut) {
      // logout real: credenciais invalidadas — NUNCA reconecta sozinho
      loggedOutDetected = true;
      pendingPhone = null;
      pairingCodeRequested = false;
      currentPhoneDigits = null;
      logger.warn('sessão encerrada (loggedOut) — credenciais invalidadas');
      sessionRecovery.handleLogout().catch(() => {});
      reconnectAttempts = 0;
      emitStatus({ type: 'logged-out' });
      return;
    }

    if (statusCode === DisconnectReason.restartRequired) {
      // O WhatsApp pede reinício APÓS o pareamento dar certo (o código foi
      // aceito). Reconecta — o login então conclui e vira 'open'. NUNCA
      // tratar isso como falha (era o bug que abortava o pareamento).
      logger.info('servidor pediu reinício (pareamento concluído) — reconectando');
      scheduleReconnect(3000);
      return;
    }

    // fechamentos NÃO recuperáveis sem novo pareamento: mostra a causa e PARA
    if (
      statusCode === DisconnectReason.badSession ||
      statusCode === DisconnectReason.forbidden ||
      statusCode === DisconnectReason.multideviceMismatch
    ) {
      logger.warn({ reason }, 'fechamento não recuperável — encerrando tentativas');
      pendingPhone = null;
      pairingCodeRequested = false;
      emitStatus({ type: 'failed', reason: friendlyCloseReason(statusCode) });
      return;
    }

    // fechamento recuperável COM sessão registrada: reconecta
    if (sessionWasRegistered) {
      emitStatus({ type: 'close', reason });
      scheduleReconnect();
      return;
    }

    // pareamento em andamento (sem sessão registrada) e a conexão fechou por
    // um motivo NÃO tratado acima: mostra a causa clara e PARA (não fica
    // pendurado em "Aguardando autenticação" nem entra em loop).
    pendingPhone = null;
    pairingCodeRequested = false;
    emitStatus({ type: 'failed', reason: friendlyCloseReason(statusCode) });
  }
}

/* --------------------------- reconexão ------------------------------- */

/** Reconexão com backoff exponencial (5s → 60s). */
function scheduleReconnect(minDelay = 0, opts = {}) {
  if (isConnected()) {
    logger.info({ reason: 'already_open', socketGeneration: activeGeneration }, '[RECONNECT_SKIPPED]');
    return;
  }
  if (shutdownRequested || reconnectTimer || reconnectInFlight || loggedOutDetected || conflictDetected) {
    if (conflictDetected) logger.warn({ reason: 'connectionReplaced', socketGeneration: activeGeneration }, '[RECONNECT_BLOCKED]');
    return;
  }
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    logger.error('muitas tentativas de reconexão sem sucesso — encerrando tentativas automáticas');
    emitStatus({
      type: 'failed',
      reason: 'Não foi possível reconectar após várias tentativas. A sessão pode estar inválida — troque a sessão (menu) ou apague a pasta session/ e refaça o pareamento.',
    });
    return;
  }
  const base = 5000;
  const delay = minDelay || Math.min(base * Math.pow(2, reconnectAttempts), 60000);
  reconnectAttempts++;
  logger.info({ delayMs: delay, tentativa: reconnectAttempts }, 'reconexão agendada');
  emitStatus({ type: 'reconnecting', delay, attempt: reconnectAttempts });
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconnectInFlight = connect({ revalidateVersion: Boolean(opts.revalidateVersion) }).catch((err) => {
      logger.error({ errorName: err.name, errorMessage: err.message }, '[RECONNECT_ERROR]');
    }).finally(() => {
      reconnectInFlight = null;

      /*
       * Se a tentativa terminou sem abrir o socket, o scheduleReconnect()
       * chamado dentro de connect() pode ter sido bloqueado enquanto
       * reconnectInFlight ainda estava ativo. Reavalia agora, já fora da
       * tentativa anterior. As próprias travas de scheduleReconnect evitam
       * duplicação, logout, conflito e excesso de tentativas.
       */
      /*
       * connect() retorna o socket antes do evento connection=open.
       * Portanto !isConnected() sozinho NÃO significa falha: o socket
       * pode simplesmente estar em handshake.
       *
       * Só encadeamos outra tentativa aqui quando connect() realmente
       * terminou sem deixar socket ativo. Se houver socket conectando e
       * ele fechar depois, connection.update/close agenda a reconexão.
       */
      if (
        !sock &&
        !isConnected() &&
        sessionWasRegistered &&
        !shutdownRequested &&
        !loggedOutDetected &&
        !conflictDetected
      ) {
        scheduleReconnect();
      }
    });
  }, delay);
}

/* ---------------------- trocar / restaurar sessão -------------------- */

/**
 * Encerra a sessão atual e remove as credenciais salvas
 * (o usuário deverá fazer novo pairing code).
 */
async function changeSession() {
  skipCloseHandling = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (sock) {
    try {
      await sock.logout(); // invalida a sessão no servidor
    } catch (_) {
      /* ignora */
    }
    try {
      sock.ev.removeAllListeners();
    } catch (_) {
      /* ignora */
    }
    try {
      sock.ws && sock.ws.close();
    } catch (_) {
      /* ignora */
    }
    sock = null;
  }
  await sessionRecovery.handleLogout();
  pendingPhone = null;
  pairingCodeRequested = false;
  currentPhoneDigits = null;
  sessionWasRegistered = false;
  loggedOutDetected = false;
  skipCloseHandling = false; // não deixar a trava pendurada para o próximo fechamento
  emitStatus({ type: 'logged-out' });
}

/** Reconecta usando a sessão salva (se existir). */
async function restoreSession() {
  return connect({});
}

/* ----------------------------- desligamento -------------------------- */

async function shutdown() {
  markShutdown();
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (sock) {
    try {
      sock.ev.removeAllListeners();
    } catch (_) {
      /* ignora */
    }
    // NÃO chama logout(): preserva a sessão para o próximo boot
    try {
      sock.ws && sock.ws.close();
    } catch (_) {
      /* ignora */
    }
    sock = null;
  }
  logger.info('conexão encerrada');
}

module.exports = {
  connect,
  onMessageUpdate,
  onReaction,
  onCall,
  shutdown,
  changeSession,
  restoreSession,
  getSocket,
  getSocketInputStats: () => ({ ...socketInputStats }),
  isConnected,
  onMessage,
  onGroupParticipants,
  onGroupUpdate,
  setStatusListener,
  getStatus,
  markShutdown,
  isShutdownRequested,
  handleConnectionUpdate,
  resetReconnect,
  /* diagnóstico/ testes — não usados pelo runtime de comandos */
  _internal: {
    get versionSource() {
      return versionSource;
    },
    get versionIsLatest() {
      return versionIsLatest;
    },
    get revalidatedForOutdated() {
      return revalidatedForOutdated;
    },
    get cachedVersionInfo() {
      return cachedVersionInfo;
    },
    set cachedVersionInfo(value) {
      cachedVersionInfo = value;
    },
    resetForTests() {
      revalidatedForOutdated = false;
      cachedVersionInfo = null;
      versionSource = null;
      versionIsLatest = false;
    },
  },
};
