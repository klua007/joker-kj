/**
 * utils/interactiveMenus.js — GERENCIADOR CENTRAL DE MENUS INTERATIVOS NATIVOS.
 *
 * ── O que é ────────────────────────────────────────────────────────────────
 * Uma estrutura única para declarar menus (título, descrição, rodapé, texto do
 * botão, seções e opções), enviá-los como LISTA NATIVA do WhatsApp (a janelinha
 * que sobe por baixo da conversa) e executar a ação da opção escolhida.
 *
 * ── Como a lista é enviada (versão real do projeto) ────────────────────────
 * O projeto usa `@lucasmod/boruto-vk7-baileys` 2.1.0 (vendor/boruto-vk7-baileys).
 * Nessa versão a lista NÃO vai por `sections`/`buttonText` crus: quem traduz
 * para o protocolo é a camada `utils/interactive.js` (`sendList`), que manda
 * `interactiveButtons: [{name:'single_select', buttonParamsJson}]` — o formato
 * Native Flow. Este módulo usa ESSA camada (não reimplementa protocolo) e cai
 * para a lista clássica e depois para texto numerado, na mesma ordem.
 *
 * ── Como a resposta chega ─────────────────────────────────────────────────
 * O clique volta como `interactiveResponseMessage.nativeFlowResponseMessage`
 * (paramsJson) ou, na lista clássica, como `listResponseMessage`. Quem lê isso
 * é `utils/messages.getInteractivePayload` — a função central já existente.
 * Aqui só enriquecemos a leitura (encapsulamento e remetente) e roteamos.
 *
 * ── Estado ────────────────────────────────────────────────────────────────
 * NÃO existe "última seleção global". Cada pessoa tem sua própria pilha de
 * navegação, com chave (chat + pessoa) e expiração. A escolha de uma pessoa
 * nunca é usada para outra nem em outro chat.
 */

'use strict';

const logger = require('./logger').child('menus');

/* ------------------------------------------------------------------ */
/* Estado de navegação: (chat|pessoa) -> pilha de menus                */
/* ------------------------------------------------------------------ */

/** Quanto tempo a pilha de navegação sobrevive sem uso (\"Voltar\" funciona). */
const TTL_MS = 15 * 60 * 1000;

/** (chat|pessoa) -> { stack: [{id, at}], at } */
const sessions = new Map();

/** Menus registrados: id -> definição. */
const menus = new Map();

/** Executores de ação: key -> função(ctx, def, item). */
const registries = new Map();

/** Chave isolada por conversa E pessoa (nunca global). */
function sessionKey(ctx) {
  const chat = String((ctx && ctx.remoteJid) || '');
  const who = String((ctx && (ctx.sender || (ctx.identidades && ctx.identidades[0]))) || '');
  return `${chat}|${who}`;
}

function prune(now = Date.now()) {
  for (const [k, v] of sessions) {
    if (now - v.at > TTL_MS) sessions.delete(k);
  }
}

/** Estado atual da pessoa na conversa (nunca compartilhado). */
function stateOf(ctx) {
  prune();
  const k = sessionKey(ctx);
  let v = sessions.get(k);
  if (!v) {
    v = { stack: [], at: Date.now() };
    sessions.set(k, v);
  }
  v.at = Date.now();
  return v;
}

/** Limpa a navegação daquela pessoa naquela conversa (usado nos testes). */
function clearState(ctx) {
  sessions.delete(sessionKey(ctx));
}

/* ------------------------------------------------------------------ */
/* Registro                                                            */
/* ------------------------------------------------------------------ */

/**
 * Registra (ou substitui) um menu.
 *
 * @param {string} id
 * @param {object} def
 * @param {string} def.title        título do card (\"JOKER KJ — MENU PRINCIPAL\")
 * @param {string} def.description  corpo da mensagem
 * @param {string} [def.footer]     rodapé
 * @param {string} [def.buttonText] texto do botão que abre o seletor
 * @param {string} [def.parent]     menu para onde \"Voltar\" leva
 * @param {string} [def.image]      chave de imagem (menuImage) — ex.: 'main'
 * @param {Array}  def.sections     [{ title, rows: [{ title, description, id, action, data }] }]
 * @returns {boolean}
 */
function register(id, def) {
  const key = String(id || '');
  if (!key) {
    logger.warn({ id }, 'menu sem id ignorado');
    return false;
  }
  if (!def || !Array.isArray(def.sections) || !def.sections.length) {
    logger.warn({ id: key }, 'menu sem seções ignorado');
    return false;
  }
  menus.set(key, {
    id: key,
    title: String(def.title || key),
    description: String(def.description || ''),
    footer: String(def.footer || ''),
    buttonText: String(def.buttonText || 'Abrir menu'),
    parent: def.parent ? String(def.parent) : null,
    image: def.image || null,
    sections: def.sections,
  });
  return true;
}

function has(id) {
  return menus.has(String(id || ''));
}

function get(id) {
  return menus.get(String(id || '')) || null;
}

function list() {
  return [...menus.keys()].sort();
}

/** Remove todos os menus/ações (testes e re-registro). */
function reset() {
  menus.clear();
  registries.clear();
  sessions.clear();
}

/* ------------------------------------------------------------------ */
/* Ações das opções                                                    */
/* ------------------------------------------------------------------ */

/**
 * Registra como executar as ações de uma opção.
 *
 * `action` é o que a opção pede; o executor recebe (ctx, def, item) e decide.
 * Assim uma opção pode abrir um submenu, rodar um comando existente, abrir um
 * card HTML, ou mandar uma mensagem — sem duplicar a lógica do recurso.
 *
 * @param {string} action
 * @param {(ctx:object, def:object, item:object)=>Promise<any>} fn
 */
function registerAction(action, fn) {
  if (typeof fn !== 'function') return false;
  registries.set(String(action), fn);
  return true;
}

/** Ações registradas (debug/auditoria). */
function actions() {
  return [...registries.keys()].sort();
}

/* ------------------------------------------------------------------ */
/* Navegação                                                           */
/* ------------------------------------------------------------------ */

function pushState(ctx, id) {
  const st = stateOf(ctx);
  const key = String(id);
  if (!st.stack.length || st.stack[st.stack.length - 1].id !== key) {
    st.stack.push({ id: key, at: Date.now() });
  }
  // pilha não precisa ser infinita: 10 níveis é mais que suficiente
  if (st.stack.length > 10) st.stack.splice(0, st.stack.length - 10);
}

/**
 * Para onde \"Voltar\" leva: o menu anterior da pilha ou o pai declarado.
 * @returns {string|null}
 */
function previousOf(ctx, id) {
  const def = get(id);
  if (def && def.parent) return def.parent;
  const st = sessions.get(sessionKey(ctx));
  if (!st || !st.stack.length) return null;
  const idx = st.stack.map((s) => s.id).lastIndexOf(String(id));
  const anterior = idx > 0 ? st.stack[idx - 1] : null;
  if (anterior) return anterior.id;
  return st.stack.length > 1 ? st.stack[st.stack.length - 2].id : null;
}

/* ------------------------------------------------------------------ */
/* Envio                                                               */
/* ------------------------------------------------------------------ */

/**
 * Envia um menu registrado como LISTA NATIVA.
 *
 * Ordem de tentativa (a mesma do projeto, nada novo de protocolo):
 *   1. lista nativa com imagem (`interactive.sendListWithImage`)
 *   2. lista nativa sem imagem (`interactive.sendList`)
 *   3. texto numerado + `numberFallback` (a resposta \"1\", \"2\"… funciona)
 *
 * @returns {Promise<{ok:boolean, mode:'list'|'text'|'none', reason?:string}>}
 */
async function send(ctx, id, opts = {}) {
  const def = get(id);
  if (!def) {
    logger.warn({ id }, 'menu não registrado');
    return { ok: false, mode: 'none', reason: 'menu não registrado' };
  }
  if (!ctx || !ctx.socket || typeof ctx.socket.sendMessage !== 'function') {
    return { ok: false, mode: 'none', reason: 'conexão indisponível' };
  }

  // monta as seções no formato que o projeto já usa (id em row.id)
  const sections = def.sections.map((section) => ({
    title: String(section.title || def.title),
    rows: (Array.isArray(section.rows) ? section.rows : []).map((row) => ({
      title: String(row.title || ''),
      description: row.description ? String(row.description) : undefined,
      id: String(row.id || ''),
      action: row.action || null,
      data: row.data || null,
    })),
  }));

  const interactive = require('./interactive');
  const menuImage = require('./menuImage');
  const numberFallback = require('./numberFallback');
  const buttons = require('./buttons');

  let img = null;
  if (def.image) {
    try {
      img = menuImage.resolve(def.image);
    } catch (_) {
      img = null;
    }
  }

  pushState(ctx, id);

  // 1) lista nativa com imagem
  if (img) {
    try {
      const ok = await interactive.sendListWithImage(ctx.socket, ctx.remoteJid, {
        title: def.title,
        text: def.description,
        footer: def.footer || undefined,
        buttonText: def.buttonText,
        // ids namespaceados: `lua:menu:main:comandos` — a rota do buttonHandler
        // reconhece o prefixo e a opção nunca colide com outros botões do bot
        idPrefix: `lua:menu:${id}:`,
        sections,
        image: img,
        quoted: ctx.message,
      });
      if (ok) {
        logger.info({ id, mode: 'list+image' }, '[MENU] lista nativa enviada');
        return { ok: true, mode: 'list' };
      }
    } catch (err) {
      logger.warn({ id, err: err && err.message }, '[MENU] lista com imagem falhou');
    }
  }

  // 2) lista nativa sem imagem
  try {
    const ok = await interactive.sendList(ctx.socket, ctx.remoteJid, {
      title: def.title,
      text: def.description,
      footer: def.footer || undefined,
      buttonText: def.buttonText,
      idPrefix: `lua:menu:${id}:`,
      sections,
      quoted: ctx.message,
    });
    if (ok) {
      logger.info({ id, mode: 'list' }, '[MENU] lista nativa enviada');
      return { ok: true, mode: 'list' };
    }
  } catch (err) {
    logger.warn({ id, err: err && err.message }, '[MENU] lista sem imagem falhou');
  }

  /*
   * 3) FALLBACK em texto numerado.
   *    Um número por opção; a execução continua no MESMO roteador
   *    (handleSelection → runAction), então não existe caminho paralelo.
   */
  try {
    const linhas = [];
    const itens = [];
    for (const section of sections) {
      linhas.push('', `*${section.title}*`, '────────────────');
      for (const row of section.rows) {
        const num = itens.length + 1;
        itens.push({
          num,
          label: row.title,
          row,
          menuId: id,
          run: (c) => handleSelection(c, `${id}:${row.id}`),
        });
        linhas.push(`${num}. ${row.title}${row.description ? `\n   _${row.description}_` : ''}`);
      }
    }

    const markup = `${def.title}\n\n${def.description}\n${linhas.join('\n')}\n\n_Responda com o número._`;

    // o menu numérico entra no MESMO fallback usado pelos menus do projeto
    numberFallback.setNumberMenu(ctx.remoteJid, itens);

    if (ctx.prefix) {
      try {
        const prefixText = require('./prefixText');
        const aplicado = prefixText.aplicar(markup, ctx);
        await ctx.reply(aplicado);
      } catch (_) {
        await ctx.reply(markup);
      }
    } else {
      await ctx.reply(markup);
    }

    if (typeof buttons.sendCategoryAsText === 'function') {
      /* nada: só garantia de que o require existe quando o módulo é usado em teste */
    }

    logger.warn({ id }, '[MENU] lista nativa recusada — usando texto numerado');
    return { ok: true, mode: 'text', reason: 'lista não suportada' };
  } catch (err) {
    logger.error({ id, err: err && err.stack }, '[MENU] não consegui enviar nem em texto');
    return { ok: false, mode: 'none', reason: (err && err.message) || 'erro de envio' };
  }
}

/* ------------------------------------------------------------------ */
/* Resposta da pessoa                                                  */
/* ------------------------------------------------------------------ */

/**
 * Resolve o id escolhido para {menuId, rowId}.
 * O id enviado na lista é `<menuId>:<rowId>` (ex.: `main:comandos`).
 */
function splitId(raw) {
  const value = String(raw || '');
  const i = value.indexOf(':');
  if (i <= 0) return { menuId: null, rowId: value };
  return { menuId: value.slice(0, i), rowId: value.slice(i + 1) };
}

/** Acha a opção pelo menu + id da linha. */
function findItem(menuId, rowId) {
  const def = get(menuId);
  if (!def) return null;
  for (const section of def.sections) {
    for (const row of section.rows || []) {
      if (String(row.id) === String(rowId)) return { def, row, section };
    }
  }
  return null;
}

/**
 * Executa a ação de uma seleção já recebida.
 * @returns {Promise<'ok'|'invalid'|'denied'|'error'>}
 */
async function runAction(ctx, menuId, rowId) {
  const found = findItem(menuId, rowId);
  if (!found) {
    logger.warn({ menuId, rowId }, '[MENU] opção inexistente');
    try {
      await ctx.reply('⚠️ Essa opção não existe mais. Vou reabrir o menu.');
      await send(ctx, menuId in menus ? menuId : 'main');
    } catch (_) {}
    return 'invalid';
  }

  const { def, row } = found;

  // permissão: a opção respeita as MESMAS regras dos comandos
  const need = row.data && row.data.permission;
  if (need === 'owner' && !ctx.isOwner) {
    await ctx.reply('🚫 Apenas o dono do bot pode usar essa opção.');
    return 'denied';
  }
  if (need === 'admin' && !(ctx.isAdmin || ctx.isOwner || ctx.isX9)) {
    await ctx.reply('🚫 Apenas administradores do grupo podem usar essa opção.');
    return 'denied';
  }

  const incoming = `lua:menu:${menuId}:${rowId}`;
  const action = String(row.action || '');
  const exec = registries.get(action);

  if (!exec) {
    logger.warn({ menuId, rowId, action }, '[MENU] opção sem executor registrado');
    try {
      await ctx.reply('⚠️ Essa opção ainda não está conectada neste bot.');
    } catch (_) {}
    return 'invalid';
  }

  try {
    await exec(ctx, def, row, { incoming });
    return 'ok';
  } catch (err) {
    logger.error({ menuId, rowId, action, err: err && err.stack }, '[MENU] ação falhou');
    try {
      await ctx.reply('❌ Não consegui executar essa opção agora. Tente de novo em instantes.');
    } catch (_) {}
    return 'error';
  }
}

/**
 * Roteador único para qualquer resposta de menu — venha da lista nativa
 * (id `lua:menu:...`), do texto numerado (id `main:comandos`) ou de um botão.
 *
 * @param {object} ctx contexto do commandHandler
 * @param {string} rawId id da opção escolhida
 * @returns {Promise<'ok'|'invalid'|'denied'|'error'|'ignored'>}
 */
async function handleSelection(ctx, rawId) {
  let id = String(rawId || '');
  if (!id) return 'ignored';

  // id vindo da lista/botão: lua:menu:<menu>:<row>
  const prefixo = 'lua:menu:';
  if (id.startsWith(prefixo)) id = id.slice(prefixo.length);

  // id vindo do texto numerado: <menu>:<row>
  const { menuId, rowId } = splitId(id);
  if (!menuId || !rowId) return 'ignored';
  if (!has(menuId)) return 'ignored';

  return runAction(ctx, menuId, rowId);
}

module.exports = {
  register,
  registerAction,
  has,
  get,
  list,
  reset,
  actions,
  send,
  handleSelection,
  runAction,
  previousOf,
  clearState,
  splitId,
  findItem,
  sessionKey,
  TTL_MS,
};
