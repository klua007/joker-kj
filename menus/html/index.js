/**
 * menus/html/index.js — integração dos menus HTML (envio).
 *
 * Responsabilidade ÚNICA: montar o documento do menu pedido e entregá-lo ao
 * `utils/richHtml.js` (o mesmo caminho comprovado do `!ping2` e do `!tigrinho`,
 * que já usam `botForwardedMessage → richResponseMessage → unifiedResponse`).
 *
 * Este módulo só é carregado quando o modo HTML está ATIVO e permitido — o
 * `utils/menuFormat.js` é quem decide e faz o `require` preguiçoso. Assim, com
 * o modo desligado, nada aqui é processado (exigência do pedido).
 *
 * Nunca lança para o chamador: devolve `true` (enviado) ou `false` (não deu).
 * Quem chama faz o fallback tradicional.
 *
 * Sobre as AÇÕES do card (mudou nesta versão): o WebView do card é um sandbox
 * de origem opaca, sem rede, e não existe canal HTML→bot (ver o cabeçalho de
 * menus/html/actions.js, com a origem de cada afirmação). Por isso o card não
 * tem mais link `wa.me`: o botão "Usar" monta o comando no aparelho e deixa
 * para copiar/enviar. Também injetamos uma ALTURA FIXA (ver
 * templates.travarAltura) para o host parar de medir o conteúdo e evitar o
 * card "tremendo" ao rolar (comportamento relatado no upstream).
 */

'use strict';

const logger = require('../../utils/logger').child('menuHtml');

// O vendor NÃO comprime o stanza de saída (zlib só existe no decode.js), então
// o tamanho do card é o que vai na rede — e mensagem grande demais pode ser
// descartada pelos clientes. 120 KB continua sendo o teto conservador por card.
// Quando o catálogo passa disso, dividimos em vários cards; nenhum comando do
// registry é removido só para caber no HTML.
const MAX_BYTES_PADRAO = 120000;
// Altura fixa default do card (px) e faixa aceita: vivem em dimensoes.js —
// TODOS os números de tamanho do card ficam naquele arquivo (ver o doc dele).
const { DIM } = require('./dimensoes');
const ALTURA_PADRAO = DIM.altura;
const CAP_PADRAO = 30;
// Fração da área visível deslocada por toque nas setas ↑↓ e ←→.
// O número vive em UM lugar só: menus/html/client.js (PASSO_PADRAO = 0.7),
// que é quem emite o JS do card. Aqui só lemos o valor (e o env pode trocar).
const { PASSO_PADRAO } = require('./client');

/**
 * Altura fixa do card do MENU, em pixels (`MENU_HTML_HEIGHT` sobrescreve) —
 * definida em `./moldura.js`. Os cards dos JOGOS não usam altura declarada
 * (moldura livre: `moldura.cssLivre()`), porque o corte por altura fixa
 * escondia botões no aparelho (ver MENUS-HTML.md §2.4).
 */
const { alturaDoCard } = require('./moldura');

/** Dados do bot/chat usados pelos templates (sem nada sensível). */
/**
 * Passo das setas de rolagem (fração da área visível por toque).
 * `MENU_HTML_STEP` sobrescreve; fora de 0.05–1 volta ao padrão.
 */
function passoDoCard() {
  const bruto = Number(process.env.MENU_HTML_STEP);
  if (Number.isFinite(bruto) && bruto >= 0.05 && bruto <= 1) return bruto;
  return PASSO_PADRAO;
}

function montarInfo(ctx, kind) {
  const CONFIG = require('../../config');
  const settings = require('../../database/settings');
  let emoji = '🃏';
  try {
    emoji = require('../../utils/theme').active().emoji || '🃏';
  } catch (_) {
    /* tema indisponível: segue com o padrão */
  }
  // Identificação (solicitante/prefixo/dono/conta conectada) e aparência
  // (!temahtml) são lidas A CADA menu: troca de prefixo, dono, sessão ou tema
  // vale no próximo card. Cada uma falha sozinha, sem impedir o menu.
  let ident = null;
  try {
    ident = require('../../utils/menuIdentity').coletar(ctx);
  } catch (_) {
    ident = null;
  }
  let visual = null;
  try {
    visual = require('../../utils/htmlTheme').get();
  } catch (_) {
    visual = null;
  }
  const prefix = (ident && ident.prefixo) || settings.effectivePrefix(ctx && ctx.remoteJid) || CONFIG.bot.prefix;
  if (ident) ident.prefixo = prefix;
  return {
    ident,
    visual,
    prefix,
    // o alvo do documento (main/admin/membros/owner/categoria) define quais
    // categorias o card pode mostrar — inclusive depois de dividir em páginas
    alvoKind: kind || 'main',
    botName: CONFIG.bot.name,
    version: CONFIG.bot.version,
    botEmoji: emoji,
    altura: alturaDoCard(),
    passo: passoDoCard(),
    escopoTexto: ctx && ctx.isGroup ? 'neste grupo' : 'no privado',
  };
}


function renderGrupo(info, kind, grupo) {
  const templates = require('./templates');

  info.grupo = grupo;

  return kind === 'admin'
    ? templates.menuAdmin(info)
    : kind === 'membros'
      ? templates.menuMembro(info)
      : kind === 'categoria'
        ? templates.menuCategoria(info, grupo.inicial)
        : templates.menuPrincipal(info);
}

function cloneCategoryWithCommands(category, commands, suffix = '') {
  const list = Array.isArray(commands) ? commands : [];
  const title = suffix
    ? `${category.title} ${suffix}`
    : category.title;

  return {
    ...category,
    title,
    label: `${category.emoji || '📂'} ${title}`,
    count: list.length,
    comandos: list,
    avisoCorte: null,
  };
}

function groupForCategories(base, categorias, title = base.titulo) {
  const list = Array.isArray(categorias) ? categorias : [];
  return {
    ...base,
    // kind do GRUPO é o alvo do card (main/admin/membros/owner/categoria) —
    // é ele que o cliente usa para filtrar o que pode aparecer
    kind: base.kind || 'main',
    titulo: title,
    categorias: list,
    inicial: list[0] ? list[0].id : '',
    total: list.reduce((n, c) => n + (c.comandos ? c.comandos.length : 0), 0),
    limitado: false,
  };
}

/**
 * Divide uma categoria só quando ela, sozinha, ultrapassa o limite seguro.
 * Nenhum comando é descartado: os pedaços viram cards separados.
 */
function splitCategoryToFit(info, kind, baseGroup, category, teto) {
  const commands = Array.isArray(category.comandos) ? category.comandos : [];
  if (!commands.length) return [];

  const fullGroup = groupForCategories(baseGroup, [category]);
  const fullHtml = renderGrupo({ ...info }, kind, fullGroup);
  if (Buffer.byteLength(fullHtml, 'utf8') <= teto) return [category];

  const chunks = [];
  let offset = 0;

  while (offset < commands.length) {
    let lo = 1;
    let hi = commands.length - offset;
    let best = 0;

    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      const probe = cloneCategoryWithCommands(category, commands.slice(offset, offset + mid));
      const probeGroup = groupForCategories(baseGroup, [probe]);
      const probeHtml = renderGrupo({ ...info }, kind, probeGroup);
      const bytes = Buffer.byteLength(probeHtml, 'utf8');

      if (bytes <= teto) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (best <= 0) {
      // Um único comando já estourou o limite: não dá para garantir Rich HTML.
      return null;
    }

    chunks.push(
      cloneCategoryWithCommands(
        category,
        commands.slice(offset, offset + best)
      )
    );

    offset += best;
  }

  if (chunks.length > 1) {
    return chunks.map((chunk, index) =>
      cloneCategoryWithCommands(
        category,
        chunk.comandos,
        `• ${index + 1}/${chunks.length}`
      )
    );
  }

  return chunks;
}

/**
 * Monta quantos cards forem necessários para mostrar 100% dos comandos.
 * O limite de bytes continua sendo respeitado; a diferença é que agora não
 * existe mais "sumir comando" por corte adaptativo.
 */
function montarPaginas(ctx, opts = {}) {
  const data = require('./data');
  const info = montarInfo(ctx, opts.kind || 'main');
  const kind = String(opts.kind || 'main');
  const baseGroup = data.grupoDoMenu(kind === 'categoria' ? 'categoria' : kind, opts.categoria, ctx);
  // `inicial` é o foco da aba; `alvoKind` (no info) garante que as páginas
  // sejam do MESMO menu (admin continua admin, membros continua membros)
  if (opts.foco) {
    baseGroup.inicial = String(opts.foco);
    baseGroup.kind = String(opts.foco);
  }

  const teto = Number(process.env.MENU_HTML_MAX_BYTES) || MAX_BYTES_PADRAO;
  const categorias = [];

  for (const category of baseGroup.categorias || []) {
    const chunks = splitCategoryToFit(info, kind, baseGroup, category, teto);
    if (chunks === null) return [];
    categorias.push(...chunks);
  }

  if (!categorias.length) {
    const emptyGroup = groupForCategories(baseGroup, []);
    return [{
      html: renderGrupo({ ...info }, kind, emptyGroup),
      grupo: emptyGroup,
      info: { ...info, grupo: emptyGroup },
    }];
  }

  const groups = [];
  let current = [];

  for (const category of categorias) {
    // Partes da mesma categoria ficam isoladas para evitar abas repetidas
    // com o mesmo data-cat dentro do mesmo documento.
    const splitPart = /•\s*\d+\/\d+$/.test(String(category.title || ''));

    if (splitPart) {
      if (current.length) {
        groups.push(groupForCategories(baseGroup, current));
        current = [];
      }
      groups.push(groupForCategories(baseGroup, [category]));
      continue;
    }

    const candidate = [...current, category];
    const candidateGroup = groupForCategories(baseGroup, candidate);
    const candidateHtml = renderGrupo({ ...info }, kind, candidateGroup);

    if (Buffer.byteLength(candidateHtml, 'utf8') <= teto) {
      current = candidate;
      continue;
    }

    if (current.length) {
      groups.push(groupForCategories(baseGroup, current));
    }
    current = [category];
  }

  if (current.length) {
    groups.push(groupForCategories(baseGroup, current));
  }

  const totalPages = groups.length;

  return groups.map((group, index) => {
    const title = totalPages > 1
      ? `${baseGroup.titulo} • ${index + 1}/${totalPages}`
      : baseGroup.titulo;

    const pageGroup = {
      ...group,
      titulo: title,
    };

    const pageInfo = {
      ...info,
      grupo: pageGroup,
    };

    const html = renderGrupo(pageInfo, kind, pageGroup);

    if (Buffer.byteLength(html, 'utf8') > teto) {
      return null;
    }

    return {
      html,
      grupo: pageGroup,
      info: pageInfo,
    };
  }).filter(Boolean);
}

/**
 * Reduz o payload quando ele passa do teto: mantém as primeiras N linhas de
 * cada categoria e avisa na própria seção (nada de sumir com comando em
 * silêncio).
 */
function limitarCategorias(grupo, cap) {
  const data = require('./data');
  const categorias = (grupo.categorias || []).map((c) => {
      if (c.comandos.length <= cap) return c;
      return {
        ...c,
        comandos: c.comandos.slice(0, cap),
        avisoCorte: { mostrados: cap, total: c.count, atalho: data.menuCommandOf(c.id) },
      };
    });
  return {
    ...grupo,
    categorias,
    limitado: true,
    cap,
    // total = o que o card REALMENTE mostra (não confundir quem lê o log)
    total: categorias.reduce((n, c) => n + c.comandos.length, 0),
  };
}

/**
 * Monta o documento do menu pedido.
 * @param {object} ctx contexto do comando
 * @param {object} opts { kind, categoria, foco }
 * @returns {{ html: string, grupo: object, info: object }}
 */
function montarDocumento(ctx, opts = {}) {
  const data = require('./data');
  const info = montarInfo(ctx, opts.kind || 'main');
  const kind = String(opts.kind || 'main');
  const grupo = data.grupoDoMenu(kind === 'categoria' ? 'categoria' : kind, opts.categoria, ctx);
  if (opts.foco) {
    grupo.inicial = String(opts.foco);
    grupo.kind = String(opts.foco);
  }

  const html =
    renderGrupo(
      info,
      kind,
      grupo
    );

  return { html, grupo, info };
}

/**
 * Envia o menu em HTML.
 * @returns {Promise<boolean>} true se o card foi entregue ao socket
 */
async function enviar(ctx, opts = {}) {
  try {
    /*
     * ANTI-SPAM HTML:
     *
     * Um comando de menu deve produzir UM card Rich HTML. A versão anterior
     * dividia automaticamente o catálogo em 2/3/4 cards para obedecer ao teto
     * conservador de 120 KB; isso parecia spam no WhatsApp e ainda era seguido
     * por um CTA de divulgação separado.
     *
     * Aqui o documento completo continua vindo da MESMA fonte dinâmica do
     * registry, portanto nenhum comando some. Se o card crescer além de um
     * limite duro de proteção, voltamos ao menu tradicional em vez de disparar
     * várias mensagens.
     */
    const pagina = montarDocumento(ctx, opts);
    if (!pagina || !pagina.html || pagina.html.length < 64) return false;

    const { html, grupo, info } = pagina;
    const bytes = Buffer.byteLength(html, 'utf8');
    const hardMaxRaw = Number(process.env.MENU_HTML_HARD_MAX_BYTES);
    const hardMax = Number.isFinite(hardMaxRaw) && hardMaxRaw >= 65536
      ? Math.floor(hardMaxRaw)
      : 512000;
    // Teto conservador POR CARD: o stanza vai sem compressão e mensagem grande
    // demais pode ser descartada pelo cliente. Documento maior que isso NÃO
    // volta ao texto: é dividido em cards coerentes (nada de comando sumir).
    const tetoPorCard = Number(process.env.MENU_HTML_MAX_BYTES) || MAX_BYTES_PADRAO;

    if (bytes > tetoPorCard) {
      /*
       * O documento inteiro passou do teto seguro de UM card (ex.: catálogo
       * com centenas de comandos). Antes isso voltava ao menu tradicional e a
       * escolha `!modo html` do usuário era silenciosamente ignorada (o card
       * de `!menuadm` saía com 191 KB).
       *
       * Agora dividimos em cards coerentes (por categoria, sem cortar nenhum
       * comando: `montarPaginas` já faz o fatiamento e o rótulo • i/n). Cada
       * página respeita o teto; se alguma categoria sozinha não couber, o
       * retorno é `false` e o chamador usa o texto (fallback honesto).
       */
      const paginas = montarPaginas(ctx, opts).filter(Boolean);
      if (!paginas.length) {
        logger.warn(
          { bytes, tetoPorCard, hardMax, kind: opts.kind, comandos: grupo.total || 0 },
          'menu HTML excedeu o limite e não pôde ser dividido — usando o tradicional'
        );
        return false;
      }

      const richHtml = require('../../utils/richHtml');
      const semEmoji = !!(info && info.visual && info.visual.emojis === false);
      let enviados = 0;

      for (const page of paginas) {
        const pageBytes = Buffer.byteLength(page.html, 'utf8');
        if (pageBytes > hardMax) {
          logger.warn({ pageBytes, hardMax, kind: opts.kind }, 'card HTML ainda acima do limite duro — tradicional');
          return enviados > 0;
        }
        await richHtml.sendHtml(ctx.socket, ctx.remoteJid, page.html, {
          title: semEmoji ? page.grupo.titulo : `🃏 ${page.grupo.titulo}`,
          trustedSources: ['nixel.dev'],
        });
        enviados += 1;
      }

      logger.info(
        { bytes, paginas: enviados, comandos: grupo.total || 0, kind: opts.kind || 'main' },
        'menu HTML enviado em cards por categoria (catálogo maior que um card)'
      );
      return enviados > 0;
    }

    if (bytes > hardMax) {
      logger.warn({ bytes, hardMax, kind: opts.kind }, 'menu HTML acima do limite duro — usando o tradicional');
      return false;
    }

    const richHtml = require('../../utils/richHtml');
    const semEmoji = !!(info && info.visual && info.visual.emojis === false);

    await richHtml.sendHtml(ctx.socket, ctx.remoteJid, html, {
      title: semEmoji ? grupo.titulo : `🃏 ${grupo.titulo}`,
      trustedSources: ['nixel.dev'],
    });

    logger.info(
      { bytes, comandos: grupo.total || 0, kind: opts.kind || 'main' },
      'menu HTML enviado em card único'
    );

    /*
     * Não chama promoButton.sendStandalone() aqui.
     * O CTA separado era justamente a mensagem extra (grupo/canal/código de
     * convite) que aparecia depois do menu HTML. A divulgação continua intacta
     * nos formatos textual/native onde ela pode ficar integrada à resposta.
     */
    return true;
  } catch (err) {
    logger.warn(
      { err: err && err.message, kind: opts.kind },
      'menu HTML não pôde ser enviado — usando o tradicional'
    );
    return false;
  }
}

module.exports = {
  enviar,
  montarDocumento,
  montarPaginas,
  renderGrupo,
  montarInfo,
  alturaDoCard,
  passoDoCard,
  limitarCategorias,
  ALTURA_PADRAO,
  PASSO_PADRAO,
};
