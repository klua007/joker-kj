'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG = require('../config');

const FILE =
  path.resolve(
    CONFIG.paths.root,
    'data',
    'branding.json'
  );

function envText(key, fallback) {
  const v =
    process.env[key];

  return String(
    v === undefined ||
    v === null ||
    v === ''
      ? fallback
      : v
  ).trim();
}

function envPrefix() {
  const custom =
    envText(
      'BOT_PREFIX',
      ''
    );

  if (custom) {
    return custom;
  }

  const legacy =
    String(
      process.env.PREFIX ||
      ''
    ).trim();

  if (
    legacy &&
    !legacy.includes('/') &&
    legacy.length <= 3
  ) {
    return legacy;
  }

  return '!';
}

function defaults() {
  return {
    botName:
      envText(
        'BOT_NAME',
        'Joker KJ'
      ),

    devName:
      envText(
        'AUTHOR_NAME',
        'Joker KJ Dev'
      ),

    ownerName:
      envText(
        'OWNER_NAME',
        'Dono'
      ),

    prefix:
      envPrefix(),

    menuImage:
      '',
  };
}

function readRaw() {
  try {
    if (
      !fs.existsSync(FILE)
    ) {
      return {};
    }

    const raw =
      JSON.parse(
        fs.readFileSync(
          FILE,
          'utf8'
        )
      );

    return (
      raw &&
      typeof raw === 'object' &&
      !Array.isArray(raw)
        ? raw
        : {}
    );
  } catch (_) {
    return {};
  }
}

function current() {
  const base =
    defaults();

  const raw =
    readRaw();

  return {
    botName:
      String(
        raw.botName ||
        base.botName
      ).trim(),

    devName:
      String(
        raw.devName ||
        base.devName
      ).trim(),

    ownerName:
      String(
        raw.ownerName ||
        base.ownerName
      ).trim(),

    prefix:
      String(
        raw.prefix ||
        base.prefix
      ).trim(),

    menuImage:
      String(
        raw.menuImage ||
        ''
      ).trim(),

    updatedAt:
      raw.updatedAt ||
      null,
  };
}

function write(data) {
  fs.mkdirSync(
    path.dirname(FILE),
    {
      recursive: true,
    }
  );

  const tmp =
    FILE + '.tmp';

  const out = {
    ...data,

    updatedAt:
      new Date()
        .toISOString(),
  };

  fs.writeFileSync(
    tmp,
    JSON.stringify(
      out,
      null,
      2
    )
  );

  fs.renameSync(
    tmp,
    FILE
  );

  return out;
}

function apply(data) {
  const d =
    data ||
    current();

  if (
    CONFIG.bot
  ) {
    CONFIG.bot.name =
      d.botName;

    CONFIG.bot.author =
      d.devName;

    CONFIG.bot.prefix =
      d.prefix;
  }

  if (
    CONFIG.owner
  ) {
    CONFIG.owner.name =
      d.ownerName;
  }

  /*
   * O Welcome tinha um nome próprio copiado
   * durante o boot. Atualiza ele também.
   */
  if (
    CONFIG.welcome
  ) {
    CONFIG.welcome.botName =
      d.botName;
  }

  return d;
}

function validateName(
  value,
  field
) {
  const v =
    String(
      value ||
      ''
    )
      .replace(
        /[\r\n\t]+/g,
        ' '
      )
      .replace(
        /\s{2,}/g,
        ' '
      )
      .trim();

  if (!v) {
    throw new Error(
      `${field} não pode ficar vazio.`
    );
  }

  if (
    v.length > 50
  ) {
    throw new Error(
      `${field} deve ter no máximo 50 caracteres.`
    );
  }

  return v;
}

function update(patch) {
  const old =
    current();

  const next = {
    ...old,
    ...patch,
  };

  const saved =
    write(next);

  apply(saved);

  return saved;
}

function setBotName(value) {
  return update({
    botName:
      validateName(
        value,
        'Nome do bot'
      ),
  });
}

function setDevName(value) {
  return update({
    devName:
      validateName(
        value,
        'Nome do dev'
      ),
  });
}

function setOwnerName(value) {
  return update({
    ownerName:
      validateName(
        value,
        'Nome do dono'
      ),
  });
}

function setPrefix(value) {
  const p =
    String(
      value ||
      ''
    ).trim();

  if (!p) {
    throw new Error(
      'Prefixo vazio.'
    );
  }

  if (
    p.length > 3
  ) {
    throw new Error(
      'O prefixo deve ter no máximo 3 caracteres.'
    );
  }

  /*
   * Banco = fonte usada pelo commandHandler.
   * branding.json = fonte usada no boot antes
   * do banco estar disponível.
   */
  require(
    '../database/settings'
  ).set(
    'prefix',
    p
  );

  return update({
    prefix: p,
  });
}

function setMenuImage(value) {
  let p =
    String(
      value ||
      ''
    ).trim();

  if (!p) {
    return update({
      menuImage: '',
    });
  }

  if (
    path.isAbsolute(p)
  ) {
    const relative =
      path.relative(
        CONFIG.paths.root,
        p
      );

    /*
     * Salva relativo quando está dentro do projeto.
     * Assim funciona no Termux e depois no
     * /home/container sem guardar caminho Android.
     */
    if (
      relative &&
      !relative.startsWith('..') &&
      !path.isAbsolute(relative)
    ) {
      p = relative;
    }
  }

  return update({
    menuImage: p,
  });
}

function menuImagePath() {
  const raw =
    current().menuImage;

  if (!raw) {
    return '';
  }

  return (
    path.isAbsolute(raw)
      ? raw
      : path.resolve(
          CONFIG.paths.root,
          raw
        )
  );
}

function resetBotName() {
  return update({
    botName:
      defaults().botName,
  });
}

function resetDevName() {
  return update({
    devName:
      defaults().devName,
  });
}

function resetOwnerName() {
  return update({
    ownerName:
      defaults().ownerName,
  });
}

function resetMenuImage() {
  return update({
    menuImage: '',
  });
}

module.exports = {
  FILE,

  current,
  apply,
  update,

  setBotName,
  setDevName,
  setOwnerName,
  setPrefix,
  setMenuImage,

  resetBotName,
  resetDevName,
  resetOwnerName,
  resetMenuImage,

  menuImagePath,
};
