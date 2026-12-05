'use strict';

const settings = require('../database/settings');

const KEY = 'lua_access_control_v1';

let cache = null;
let cacheAt = 0;

function empty() {
  return {
    version: 2,
    users: {},
    access: {},
    blocked: {},
    vipMenu: [],
    rentMenu: [],
  };
}

function cleanCommand(value) {
  return String(value || '')
    .trim()
    .replace(/^[!&.,/#\\]+/, '')
    .toLowerCase();
}

function normalize(raw) {
  const src =
    raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw)
      ? raw
      : {};

  const out = empty();

  if (
    src.users &&
    typeof src.users === 'object' &&
    !Array.isArray(src.users)
  ) {
    out.users = src.users;
  }

  if (
    src.blocked &&
    typeof src.blocked === 'object' &&
    !Array.isArray(src.blocked)
  ) {
    for (const [name, value] of Object.entries(src.blocked)) {
      const cmd = cleanCommand(name);

      if (cmd && value) {
        out.blocked[cmd] = true;
      }
    }
  }

  if (
    src.access &&
    typeof src.access === 'object' &&
    !Array.isArray(src.access)
  ) {
    for (const [name, value] of Object.entries(src.access)) {
      const cmd = cleanCommand(name);

      if (!cmd) continue;

      let mode =
        typeof value === 'object' && value
          ? value.mode
          : value;

      mode = String(mode || '')
        .trim()
        .toLowerCase();

      // Compatibilidade com a versão anterior:
      // "blocked" agora vira uma trava separada do acesso VIP.
      if (
        mode === 'blocked' ||
        mode === 'bloqueado'
      ) {
        out.blocked[cmd] = true;

        const previous =
          value &&
          typeof value === 'object'
            ? String(
                value.previous ||
                value.base ||
                ''
              ).toLowerCase()
            : '';

        out.access[cmd] =
          previous === 'vip'
            ? 'vip'
            : 'public';

        continue;
      }

      out.access[cmd] =
        mode === 'vip'
          ? 'vip'
          : 'public';
    }
  }

  out.vipMenu = [
    ...new Set(
      (Array.isArray(src.vipMenu)
        ? src.vipMenu
        : []
      )
        .map(cleanCommand)
        .filter(Boolean)
    ),
  ];

  out.rentMenu = [
    ...new Set(
      (Array.isArray(src.rentMenu)
        ? src.rentMenu
        : []
      )
        .map(cleanCommand)
        .filter(Boolean)
    ),
  ];

  return out;
}

function load(force = false) {
  const now = Date.now();

  if (
    !force &&
    cache &&
    now - cacheAt < 1500
  ) {
    return cache;
  }

  let data;

  try {
    const raw =
      settings.get(
        KEY,
        ''
      );

    data =
      raw
        ? JSON.parse(raw)
        : empty();
  } catch (_) {
    data = empty();
  }

  cache = normalize(data);
  cacheAt = now;

  return cache;
}

function save(data) {
  cache = normalize(data);
  cacheAt = Date.now();

  settings.set(
    KEY,
    JSON.stringify(cache)
  );

  return cache;
}

function resolveCommand(value) {
  const name =
    cleanCommand(value);

  if (!name) {
    return null;
  }

  try {
    const { registry } =
      require('../engine/plugins');

    if (
      registry &&
      typeof registry.resolveTrigger === 'function'
    ) {
      const cmd =
        registry.resolveTrigger(name);

      if (cmd) {
        return cmd;
      }
    }

    if (
      registry &&
      typeof registry.getCommand === 'function'
    ) {
      const cmd =
        registry.getCommand(name);

      if (cmd) {
        return cmd;
      }
    }
  } catch (_) {}

  return null;
}

function canonical(value) {
  const cmd =
    resolveCommand(value);

  if (!cmd) {
    return null;
  }

  return cleanCommand(
    cmd.name ||
    value
  );
}

function requireCommand(value) {
  const name =
    canonical(value);

  if (!name) {
    throw new Error(
      `Comando "${cleanCommand(value) || value}" não encontrado.`
    );
  }

  return name;
}

function identityKey(value) {
  const raw =
    String(value || '')
      .trim();

  if (!raw) {
    return '';
  }

  const user =
    raw
      .split('@')[0]
      .split(':')[0];

  const digits =
    user.replace(/\D/g, '');

  if (digits) {
    return `n:${digits}`;
  }

  return `j:${raw.toLowerCase()}`;
}

function subjectKeys(subject) {
  const values = [];

  if (
    subject &&
    typeof subject === 'object'
  ) {
    if (
      Array.isArray(subject.identidades)
    ) {
      values.push(
        ...subject.identidades
      );
    }

    for (const field of [
      'sender',
      'senderPn',
      'senderLid',
      'participant',
      'participantAlt',
      'jid',
      'userJid',
    ]) {
      if (subject[field]) {
        values.push(
          subject[field]
        );
      }
    }

    const key =
      subject.message &&
      subject.message.key;

    if (key) {
      if (key.participant) {
        values.push(
          key.participant
        );
      }

      if (key.participantAlt) {
        values.push(
          key.participantAlt
        );
      }
    }
  } else {
    values.push(subject);
  }

  return [
    ...new Set(
      values
        .map(identityKey)
        .filter(Boolean)
    ),
  ];
}

function prune(data) {
  const now = Date.now();
  let changed = false;

  for (
    const [key, record]
    of Object.entries(data.users)
  ) {
    const expiresAt =
      Number(
        record &&
        record.expiresAt
      ) || 0;

    if (
      expiresAt > 0 &&
      expiresAt <= now
    ) {
      delete data.users[key];
      changed = true;
    }
  }

  return changed;
}

function isVip(subject) {
  const data =
    load();

  if (prune(data)) {
    save(data);
  }

  return subjectKeys(subject)
    .some(
      key =>
        !!data.users[key]
    );
}

function getVip(subject) {
  const data =
    load();

  if (prune(data)) {
    save(data);
  }

  for (
    const key
    of subjectKeys(subject)
  ) {
    if (data.users[key]) {
      return data.users[key];
    }
  }

  return null;
}

function grant(
  jid,
  durationMs = 0,
  meta = {}
) {
  const key =
    identityKey(jid);

  if (!key) {
    throw new Error(
      'Usuário inválido.'
    );
  }

  const now =
    Date.now();

  const duration =
    Math.max(
      0,
      Number(durationMs) || 0
    );

  const data =
    load();

  data.users[key] = {
    jid: String(jid),
    addedAt: now,

    expiresAt:
      duration > 0
        ? now + duration
        : 0,

    source:
      String(
        meta.source ||
        'manual'
      ),

    addedBy:
      String(
        meta.addedBy ||
        ''
      ),

    note:
      String(
        meta.note ||
        ''
      ),
  };

  save(data);

  return data.users[key];
}

function revoke(subject) {
  const data =
    load();

  let removed = false;

  for (
    const key
    of subjectKeys(subject)
  ) {
    if (data.users[key]) {
      delete data.users[key];
      removed = true;
    }
  }

  if (removed) {
    save(data);
  }

  return removed;
}

function listVip() {
  const data =
    load();

  if (prune(data)) {
    save(data);
  }

  return Object.values(
    data.users
  ).sort(
    (a, b) =>
      Number(a.addedAt || 0) -
      Number(b.addedAt || 0)
  );
}

function menuKey(kind) {
  return (
    String(kind || '')
      .toLowerCase() === 'rent'
      ? 'rentMenu'
      : 'vipMenu'
  );
}

function listMenu(kind = 'vip') {
  const data =
    load();

  return [
    ...data[
      menuKey(kind)
    ],
  ];
}

function positionIndex(
  pos,
  length
) {
  const n =
    parseInt(pos, 10);

  if (
    !Number.isFinite(n) ||
    n < 1
  ) {
    return length;
  }

  return Math.min(
    length,
    n - 1
  );
}

function addMenu(
  kind,
  command,
  pos
) {
  const name =
    requireCommand(command);

  const data =
    load();

  const key =
    menuKey(kind);

  const list =
    data[key]
      .filter(
        x =>
          x !== name
      );

  list.splice(
    positionIndex(
      pos,
      list.length
    ),
    0,
    name
  );

  data[key] = list;

  save(data);

  return [
    ...data[key],
  ];
}

function removeMenu(
  kind,
  command
) {
  const name =
    requireCommand(command);

  const data =
    load();

  const key =
    menuKey(kind);

  const before =
    data[key].length;

  data[key] =
    data[key]
      .filter(
        x =>
          x !== name
      );

  if (
    data[key].length !== before
  ) {
    save(data);
    return true;
  }

  return false;
}

function moveMenu(
  kind,
  command,
  pos
) {
  const name =
    requireCommand(command);

  const data =
    load();

  const key =
    menuKey(kind);

  if (
    !data[key].includes(name)
  ) {
    throw new Error(
      `${name} não está nessa lista.`
    );
  }

  const list =
    data[key]
      .filter(
        x =>
          x !== name
      );

  list.splice(
    positionIndex(
      pos,
      list.length
    ),
    0,
    name
  );

  data[key] = list;

  save(data);

  return [
    ...data[key],
  ];
}

function getBaseAccess(command) {
  const name =
    canonical(command) ||
    cleanCommand(command);

  if (!name) {
    return 'public';
  }

  const data =
    load();

  return (
    data.access[name] === 'vip'
      ? 'vip'
      : 'public'
  );
}

function isBlocked(command) {
  const name =
    canonical(command) ||
    cleanCommand(command);

  if (!name) {
    return false;
  }

  return !!load().blocked[name];
}

function getAccess(command) {
  if (isBlocked(command)) {
    return 'blocked';
  }

  return getBaseAccess(command);
}

/*
 * setAccess é usado pelo &cmdacesso.
 *
 * Aqui VIP/PUBLIC são decisões explícitas:
 * portanto também removem um blockcmd existente.
 */
function setAccess(
  command,
  mode
) {
  const name =
    requireCommand(command);

  const value =
    String(mode || '')
      .trim()
      .toLowerCase();

  if (
    ![
      'public',
      'publico',
      'público',
      'vip',
      'blocked',
      'bloqueado',
    ].includes(value)
  ) {
    throw new Error(
      'Acesso inválido. Use: publico, vip ou bloqueado.'
    );
  }

  const data =
    load();

  if (
    value === 'blocked' ||
    value === 'bloqueado'
  ) {
    data.blocked[name] = true;
  } else {
    delete data.blocked[name];

    data.access[name] =
      value === 'vip'
        ? 'vip'
        : 'public';
  }

  save(data);

  return getAccess(name);
}

/*
 * VIPCMD altera apenas a camada VIP.
 * Se o comando estiver blockcmd, ele CONTINUA bloqueado.
 */
function setVipOnly(
  command,
  enabled
) {
  const name =
    requireCommand(command);

  const data =
    load();

  data.access[name] =
    enabled
      ? 'vip'
      : 'public';

  save(data);

  return getAccess(name);
}

function blockCommand(command) {
  const name =
    requireCommand(command);

  const data =
    load();

  data.blocked[name] = true;

  save(data);

  return name;
}

function unblockCommand(command) {
  const name =
    requireCommand(command);

  const data =
    load();

  const existed =
    !!data.blocked[name];

  delete data.blocked[name];

  if (existed) {
    save(data);
  }

  return {
    removed: existed,
    command: name,
    access:
      data.access[name] === 'vip'
        ? 'vip'
        : 'public',
  };
}

function listBlocked() {
  const data =
    load();

  return Object.keys(
    data.blocked
  )
    .filter(
      name =>
        data.blocked[name]
    )
    .sort();
}

function checkCommand(
  cmd,
  ctx
) {
  /*
   * O dono SEMPRE passa.
   * Inclusive em blockcmd.
   */
  if (
    ctx &&
    ctx.isOwner
  ) {
    return {
      ok: true,
      message: '',
    };
  }

  const name =
    canonical(
      cmd &&
      (
        cmd.name ||
        (
          Array.isArray(cmd.commands)
            ? cmd.commands[0]
            : ''
        )
      )
    ) ||
    cleanCommand(
      cmd &&
      cmd.name
    );

  if (!name) {
    return {
      ok: true,
      message: '',
    };
  }

  const data =
    load();

  /*
   * BLOCKCMD:
   * para qualquer não-dono é literalmente silencioso.
   * Não executa e não responde.
   */
  if (data.blocked[name]) {
    return {
      ok: false,
      silent: true,
      message: '',
      reason: 'blocked-command',
    };
  }

  if (
    data.access[name] === 'vip' &&
    !isVip(ctx)
  ) {
    return {
      ok: false,
      silent: false,

      message:
        '👑 *COMANDO VIP*\n\n' +
        '▸ Este comando é exclusivo para usuários VIP.',

      reason: 'vip-required',
    };
  }

  return {
    ok: true,
    message: '',
  };
}

module.exports = {
  KEY,

  cleanCommand,
  resolveCommand,
  canonical,

  isVip,
  getVip,
  grant,
  revoke,
  listVip,

  listMenu,
  addMenu,
  removeMenu,
  moveMenu,

  getAccess,
  getBaseAccess,
  setAccess,
  setVipOnly,

  isBlocked,
  blockCommand,
  unblockCommand,
  listBlocked,

  checkCommand,

  load,
};
