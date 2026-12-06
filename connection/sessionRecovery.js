/**
 * connection/sessionRecovery.js — restauração e recuperação de sessão.
 *
 * REGRA DE OURO (aprendida na prática, e agora escrita no código):
 * **credencial NUNCA é apagada por rotina automática.**
 *
 * O que existia antes: ao receber `loggedOut` (401), `handleLogout()` fazia
 * `unlink` em `creds.json` e `creds.json.bak`. Um 401 pode acontecer por motivo
 * alheio à validade real das chaves — inclusive quando DUAS instâncias disputam
 * a mesma sessão, quando o aparelho dorme no meio da renovação, ou quando o
 * usuário mexeu no WhatsApp principal. Apagar as credenciais nesse momento:
 *
 *   1. destrói uma sessão que poderia voltar;
 *   2. obriga um novo pareamento — e cada novo pareamento cria uma identidade
 *      NOVA, que faz o WhatsApp re-estabelecer a criptografia e reanunciar
 *      "As mensagens e ligações agora são protegidas com a criptografia de
 *      ponta a ponta" em todas as conversas;
 *   3. em caso de conflito entre instâncias, transforma um problema temporário
 *      em perda definitiva.
 *
 * Hoje: as credenciais inválidas são MOVIDAS para `<sessao>/_invalid/` (com
 * data), e só a ação explícita do dono (`!trocar sessão`) remove a sessão ativa.
 *
 * Também mora aqui o `snapshotSession()`: cópia de segurança da pasta inteira
 * (não só do creds.json) feita no máximo a cada 6 h e mantendo as 2 últimas.
 * É dela que sai a recuperação quando uma atualização do git mexe por engano na
 * pasta (foi o que aconteceu com o `sessao/` versionado).
 */

'use strict';

const fs = require('fs');
const path = require('path');
const CONFIG = require('../config');
const logger = require('../utils/logger').child('session');

const SNAPSHOT_INTERVAL_MS = 6 * 60 * 60 * 1000;
const SNAPSHOT_KEEP = 2;

function credsFile() {
  return path.join(CONFIG.paths.sessionDir, 'creds.json');
}

/** A sessão existe e está registrada? */
function hasRegisteredSession() {
  try {
    if (!fs.existsSync(credsFile())) return false;
    const creds = JSON.parse(fs.readFileSync(credsFile(), 'utf8'));
    return !!(creds && creds.registered && creds.me);
  } catch (_) {
    return false;
  }
}

/** Backup do creds.json para a pasta backup/ (sem logar conteúdo). */
async function backupCreds() {
  try {
    if (!fs.existsSync(credsFile())) return null;
    const dest = path.join(CONFIG.paths.backupDir, `creds-backup-${Date.now()}.json`);
    fs.copyFileSync(credsFile(), dest);
    // mantém apenas os 5 backups mais recentes
    const files = fs
      .readdirSync(CONFIG.paths.backupDir)
      .filter((f) => f.startsWith('creds-backup-'))
      .sort();
    while (files.length > 5) {
      fs.unlinkSync(path.join(CONFIG.paths.backupDir, files.shift()));
    }
    logger.info('backup de credenciais criado');
    return dest;
  } catch (err) {
    logger.warn({ err: err.message }, 'falha ao criar backup de credenciais');
    return null;
  }
}

/**
 * Cópia de segurança da PASTA inteira da sessão (chaves, pre-keys, creds…).
 * Throttle de 6 h; mantém as 2 mais recentes. Nunca apaga a sessão ativa.
 */
async function snapshotSession(force = false) {
  try {
    const dir = CONFIG.paths.sessionDir;
    if (!fs.existsSync(path.join(dir, 'creds.json'))) return null;

    const base = CONFIG.paths.backupDir;
    fs.mkdirSync(base, { recursive: true });

    const existentes = fs
      .readdirSync(base)
      .filter((f) => f.startsWith('sessao-snapshot-'))
      .sort();

    if (!force && existentes.length) {
      const ultimo = path.join(base, existentes[existentes.length - 1]);
      const idade = Date.now() - fs.statSync(ultimo).mtimeMs;
      if (idade < SNAPSHOT_INTERVAL_MS) return ultimo;
    }

    const destino = path.join(base, `sessao-snapshot-${Date.now()}`);
    fs.mkdirSync(destino, { recursive: true });

    // copia a pasta, ignorando o lock/confirmador de instância (metadados)
    const ignorar = new Set(['.instance-lock.json', '.conflict.json']);
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ignorar.has(item.name)) continue;
      try {
        fs.cpSync(path.join(dir, item.name), path.join(destino, item.name), { recursive: true });
      } catch (_) {}
    }

    // mantém as N mais recentes
    const todos = fs
      .readdirSync(base)
      .filter((f) => f.startsWith('sessao-snapshot-'))
      .sort();
    while (todos.length > SNAPSHOT_KEEP) {
      fs.rmSync(path.join(base, todos.shift()), { recursive: true, force: true });
    }

    logger.info({ destino: path.basename(destino) }, '[SESSION_SNAPSHOT] cópia da sessão criada');
    return destino;
  } catch (err) {
    logger.warn({ err: err && err.message }, '[SESSION_SNAPSHOT] não consegui copiar a sessão');
    return null;
  }
}

/** Snapshot mais recente (ou null). */
function latestSnapshot() {
  try {
    const base = CONFIG.paths.backupDir;
    const todos = fs
      .readdirSync(base)
      .filter((f) => f.startsWith('sessao-snapshot-'))
      .sort();
    return todos.length ? path.join(base, todos[todos.length - 1]) : null;
  } catch (_) {
    return null;
  }
}

/**
 * Arquiva credenciais invalidadas (NÃO apaga). Move `creds.json*` para
 * `<sessao>/_invalid/<data>/`, que fica fora do caminho que o Baileys lê.
 * @returns {{arquivados:string[], destino:string|null}}
 */
async function handleLogout() {
  const arquivados = [];
  let destino = null;
  try {
    const dir = CONFIG.paths.sessionDir;
    const alvos = ['creds.json', 'creds.json.bak'].filter((f) => fs.existsSync(path.join(dir, f)));

    if (!alvos.length) {
      logger.warn('[SESSION_ARCHIVE] nada para arquivar (sem creds.json)');
      return { arquivados, destino };
    }

    // guarda uma cópia íntegra ANTES de mexer em qualquer coisa
    await snapshotSession(true);

    destino = path.join(dir, '_invalid', new Date().toISOString().replace(/[:.]/g, '-'));
    fs.mkdirSync(destino, { recursive: true });

    for (const f of alvos) {
      fs.renameSync(path.join(dir, f), path.join(destino, f));
      arquivados.push(f);
    }

    logger.warn(
      { arquivados, destino: path.relative(dir, destino) },
      '[SESSION_ARCHIVE] credenciais invalidadas arquivadas (não apagadas)'
    );
    return { arquivados, destino };
  } catch (err) {
    logger.error({ err: err && err.message }, '[SESSION_ARCHIVE] falha ao arquivar credenciais');
    return { arquivados, destino };
  }
}

/**
 * Rede de segurança de BOOT: se a pasta da sessão ficou sem `creds.json` mas
 * existe um snapshot íntegro tirado nesta máquina, devolve a sessão em vez de
 * pedir pareamento novo.
 *
 * Por que isso é necessário: `sessao/` já esteve VERSIONADA no git; um `pull`
 * (ou `update.sh`) que traga o commit que a remove apaga os arquivos do disco —
 * e o bot, sem credenciais, pediria um pareamento novo (identidade nova,
 * criptografia reanunciada a todos os contatos). Aqui o arquivo é recolocado a
 * partir da cópia local da MESMA sessão; não é pareamento nem recriação.
 *
 * Desligar: SESSION_AUTO_RESTORE=0 no .env.
 *
 * @returns {{restaurado:boolean, origem?:string, motivo?:string}}
 */
async function restoreFromSnapshotIfEmpty() {
  const ligado = process.env.SESSION_AUTO_RESTORE !== '0';
  if (!ligado) return { restaurado: false, motivo: 'SESSION_AUTO_RESTORE=0' };

  const destino = CONFIG.paths.sessionDir;
  try {
    if (fs.existsSync(path.join(destino, 'creds.json'))) {
      return { restaurado: false, motivo: 'sessão presente' };
    }
  } catch (_) {}

  const origem = latestSnapshot();
  if (!origem) return { restaurado: false, motivo: 'sem snapshot' };

  try {
    if (!fs.existsSync(path.join(origem, 'creds.json'))) {
      return { restaurado: false, motivo: 'snapshot sem creds.json' };
    }
    fs.mkdirSync(destino, { recursive: true });
    fs.cpSync(origem, destino, { recursive: true, force: false, errorOnExist: false });
    logger.warn(
      { origem: path.basename(origem), destino },
      '[SESSION_RESTORE] pasta da sessão estava vazia — devolvida do snapshot local (sem novo pareamento)'
    );
    return { restaurado: true, origem };
  } catch (err) {
    logger.error({ err: err && err.message }, '[SESSION_RESTORE] falha ao devolver a sessão do snapshot');
    return { restaurado: false, motivo: err && err.message };
  }
}

/**
 * Inventário da sessão — SÓ CONTAGEM, nunca conteúdo.
 *
 * Serve para uma pergunta que decide se o WhatsApp vai reanunciar o aparelho:
 * "esta pasta tem uma sessão COMPLETA ou só restos?" Uma sessão viva tem
 * `creds.json` + `identity-key-*.json` + dezenas de `pre-key-*.json`. Quando o
 * `creds.json` existe mas as pre-keys sumiram (git reset, zip parcial, cópia
 * interrompida), o Baileys gera chaves novas no boot, o dispositivo "muda" e
 * todo contato recebe de novo o aviso de criptografia.
 *
 * @returns {{creds:boolean, registered:boolean, identityKeys:number, preKeys:number,
 *            appStateKeys:number, completa:boolean}}
 */
function sessionHealth() {
  const dir = CONFIG.paths.sessionDir;
  const ler = (re) => {
    try {
      return fs.readdirSync(dir).filter((f) => re.test(f)).length;
    } catch (_) {
      return 0;
    }
  };
  let registered = false;
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'creds.json'), 'utf8'));
    registered = !!(c && c.registered && c.me);
  } catch (_) {}
  const identityKeys = ler(/^identity-key-.*\.json$/);
  const preKeys = ler(/^pre-key-.*\.json$/);
  const appStateKeys = ler(/^app-state-sync-key-.*\.json$/);
  return {
    creds: fs.existsSync(path.join(dir, 'creds.json')),
    registered,
    identityKeys,
    preKeys,
    appStateKeys,
    // sessão completa = registrada e com chaves de verdade
    completa: registered && identityKeys > 0 && preKeys > 0,
  };
}

module.exports = {
  sessionHealth,
  restoreFromSnapshotIfEmpty,
  hasRegisteredSession,
  backupCreds,
  snapshotSession,
  latestSnapshot,
  handleLogout,
  credsFile,
};
