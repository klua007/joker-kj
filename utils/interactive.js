/**
 * utils/interactive.js — envio de menus interativos (LISTA) com fallback.
 *
 * - LISTA nativa (native flow single_select) COM cabeçalho de imagem: UMA
 *   única mensagem (foto + lista integradas) — método PRIMÁRIO quando há imagem
 * - LISTA clássica (sections/listMessage): fallback sem imagem
 * - botões (buttons message) ficam disponíveis para casos pontuais
 * - em caso de falha, envia menu numerado em texto e registra as ações
 *   para que o usuário responda com o número (fallback "comando numérico")
 */

'use strict';

const fs = require('fs');
const CONFIG = require('../config');
const logger = require('./logger').child('interactive');
const safety = require('./safety');
const promoButton = require('./promoButton');
const listCapacity = require('./listCapacity');

/**
 * Modo seguro: lista/botões nativos (interactiveMessage + nativeFlowMessage)
 * são payloads que o cliente OFICIAL do WhatsApp não produz. Enviá-los é o
 * que fazia a conta cair em "conta restrita" já no !menu. Devolvendo `false`
 * aqui, todo chamador cai automaticamente no menu TEXTUAL numerado — o
 * recurso continua funcionando, só muda o formato.
 */
function blocked() {
  if (!safety.blocksInteractive()) return false;
  logger.info('modo seguro: lista/botões nativos bloqueados (fallback textual)');
  return true;
}

/** Lê a mídia para Buffer (aceita Buffer, caminho local ou { url }). */
async function toBuffer(media) {
  try {
    if (Buffer.isBuffer(media)) return media;
    if (media && Buffer.isBuffer(media.buffer)) return media.buffer;
    const p = media && typeof media.url === 'string' ? media.url : typeof media === 'string' ? media : null;
    if (p && fs.existsSync(p)) return await fs.promises.readFile(p);
    return null;
  } catch (_) {
    return null;
  }
}

/**
 * Envia LISTA interativa nativa (single_select) com cabeçalho de imagem.
 * @returns {Promise<boolean>} true se enviou (uma única mensagem)
 */
async function sendListWithImage(sock, jid, { title, text, footer, buttonText, sections, image, quoted, idPrefix }) {
  if (blocked()) return false;

  sections = listCapacity.prepareSections(sections);

  /*
   * `buttonText` = rótulo do botão que abre o seletor ("ABRIR MENU").
   * Sem ele o botão mostrava o TÍTULO do card, o que ficava estranho e fugia
   * do padrão do WhatsApp (botão curto). `idPrefix` permite que quem chama
   * use ids já namespaceados (`lua:menu:main:`), mantendo os ids atuais
   * intactos para os menus do projeto.
   */
  const prefixId = (id) => (idPrefix ? `${idPrefix}${id}` : id);

  const buf = await toBuffer(image);
  if (!buf) return false;

  const nativeButtons = [
    {
      name: 'single_select',
      buttonParamsJson: JSON.stringify({
        title: String(buttonText || title || CONFIG.bot.name).slice(0, 24),
        sections: sections.map((s) => ({
          title: s.title || title || CONFIG.bot.name,
          rows: s.rows.map((r) => ({
            header: r.header || '',
            title: String(r.title || '').slice(0, 24),
            description: r.description
              ? String(r.description).slice(0, 72)
              : '',
            id: prefixId(r.id),
          })),
        })),
      }),
    },
  ];

  // CTA global fica LOGO ABAIXO do botão da lista.
  const promo = promoButton.nativeButton();
  if (promo) nativeButtons.push(promo);

  try {
    await sock.sendMessage(
      jid,
      {
        interactiveButtons: nativeButtons,
        image: buf,
        caption: text || '',
        title: title || CONFIG.bot.name,
        footer: footer || CONFIG.bot.name,
      },
      { quoted }
    );

    return true;
  } catch (err) {
    logger.warn(
      {
        err: err.message,
        stack: err && err.stack,
      },
      'lista nativa com imagem falhou'
    );

    if (err && err.stack) {
      require('./activity').terminalLine(
        `[SEND] STACK(lista+imagem): ${
          String(err.stack)
            .split('\n')
            .slice(0, 6)
            .join(' ⏎ ')
        }`
      );
    }

    return false;
  }
}

/**
 * LISTA nativeFlow sem imagem.
 *
 * Permite colocar:
 *
 * [ Abrir lista ]
 * [ CTA grupo/canal ]
 *
 * dentro da MESMA mensagem.
 */
async function sendListNative(
  sock,
  jid,
  {
    title,
    text,
    footer,
    sections,
    quoted,
  }
) {
  if (blocked()) return false;

  sections = listCapacity.prepareSections(sections);

  const nativeButtons = [
    {
      name: 'single_select',
      buttonParamsJson: JSON.stringify({
        title: title || CONFIG.bot.name,
        sections: sections.map((s) => ({
          title: s.title || title || CONFIG.bot.name,
          rows: s.rows.map((r) => ({
            header: r.header || '',
            title: String(r.title || '').slice(0, 24),
            description: r.description
              ? String(r.description).slice(0, 72)
              : '',
            id: r.id || r.rowId,
          })),
        })),
      }),
    },
  ];

  const promo = promoButton.nativeButton();

  if (promo) {
    nativeButtons.push(promo);
  }

  try {
    await sock.sendMessage(
      jid,
      {
        text: text || '',
        title: title || CONFIG.bot.name,
        footer: footer || CONFIG.bot.name,
        interactiveButtons: nativeButtons,
      },
      { quoted }
    );

    return true;
  } catch (err) {
    logger.warn(
      {
        err: err.message,
        stack: err && err.stack,
      },
      'lista nativeFlow sem imagem falhou'
    );

    return false;
  }
}

/**
 * Envia um menu em lista (listMessage/sections — sem imagem).
 * @returns {Promise<boolean>} true se enviou a lista, false se caiu no fallback
 */
async function sendList(
  sock,
  jid,
  {
    title,
    text,
    footer,
    buttonText = 'Selecionar',
    sections,
    quoted,
    idPrefix,
  }
) {
  if (blocked()) {
    return false;
  }

  sections =
    listCapacity.prepareSections(
      sections
    );

  const safeSections =
    (
      Array.isArray(sections)
        ? sections
        : []
    )
      .filter(Boolean)
      .map(
        section => ({
          title:
            section.title ||
            title ||
            CONFIG.bot.name,

          rows:
            (
              Array.isArray(
                section.rows
              )
                ? section.rows
                : []
            )
              .filter(Boolean)
              .map(
                row => ({
                  header:
                    row.header ||
                    '',

                  title:
                    String(
                      row.title ||
                      ''
                    ).slice(
                      0,
                      24
                    ),

                  description:
                    row.description
                      ? String(
                          row.description
                        ).slice(
                          0,
                          72
                        )
                      : '',

                  id:
                    String(
                      row.id ||
                      row.rowId ||
                      ''
                    ) && (idPrefix ? `${idPrefix}${row.id || row.rowId}` : String(row.id || row.rowId || '')),
                })
              ),
        })
      );

  /*
   * PRIMEIRA tentativa:
   * Native Flow single_select.
   *
   * É o mesmo formato da lista nova
   * com imagem, só que sem mídia.
   *
   * Permite manter muito mais opções
   * dentro do seletor e evita ficar
   * trocando página toda hora.
   */
  try {
    await sock.sendMessage(
      jid,
      {
        interactiveButtons: [
          {
            name:
              'single_select',

            buttonParamsJson:
              JSON.stringify({
                title:
                  buttonText ||
                  title ||
                  CONFIG.bot.name,

                sections:
                  safeSections,
              }),
          },
        ],

        text:
          String(
            text || ''
          ),

        title:
          title ||
          CONFIG.bot.name,

        footer:
          footer ||
          CONFIG.bot.name,
      },
      {
        quoted,
      }
    );

    return true;
  } catch (err) {
    logger.warn(
      {
        err:
          err &&
          err.message,
      },
      'lista native sem imagem falhou'
    );
  }

  /*
   * Fallback clássico.
   *
   * Só tenta se for uma lista pequena.
   * Lista grande cai no fallback textual
   * do nav em vez de quebrar.
   */
  const totalRows =
    safeSections.reduce(
      (n, section) =>
        n +
        section.rows.length,
      0
    );

  if (
    totalRows > 10
  ) {
    return false;
  }

  try {
    await sock.sendMessage(
      jid,
      {
        text:
          String(
            text || ''
          ),

        footer:
          footer ||
          CONFIG.bot.name,

        title:
          title ||
          CONFIG.bot.name,

        buttonText:
          buttonText ||
          'Selecionar',

        sections:
          safeSections.map(
            section => ({
              title:
                section.title,

              rows:
                section.rows.map(
                  row => ({
                    title:
                      row.title,

                    rowId:
                      row.id,

                    description:
                      row.description ||
                      undefined,
                  })
                ),
            })
          ),
      },
      {
        quoted,
      }
    );

    return true;
  } catch (err) {
    logger.warn(
      {
        err:
          err &&
          err.message,
      },
      'lista clássica falhou, usando fallback textual'
    );

    return false;
  }
}


/**
 * BOTÕES NATIVOS (BOTÃO NOVO) — texto do menu + até 3 botões interativos,
 * com a imagem do menu no cabeçalho quando disponível.
 *
 * É o formato mais leve (não abre seletor nem card): o texto completo continua
 * na mensagem e os botões atuam como atalhos.
 *
 * @returns {Promise<boolean>} true = enviou
 */
async function sendQuickButtons(
  sock,
  jid,
  {
    text,
    title,
    footer,
    buttons,
    image,
    quoted,
  } = {}
) {
  if (blocked()) return false;

  const list =
    (Array.isArray(buttons) ? buttons : [])
      .filter(Boolean)
      .slice(0, 3);

  if (!list.length) return false;

  const buf = image ? await toBuffer(image) : null;

  const payload = {
    interactiveButtons: list,
    title: title || CONFIG.bot.name,
    footer: footer || CONFIG.bot.name,
  };

  // o vendor põe a legenda no corpo quando há mídia e `caption` é usado
  if (buf) {
    payload.image = buf;
    payload.caption = String(text || '');
  } else {
    payload.text = String(text || '');
  }

  try {
    await sock.sendMessage(jid, payload, { quoted });
    return true;
  } catch (err) {
    logger.warn(
      {
        err: err && err.message,
      },
      'botões nativos (BOTÃO NOVO) falharam'
    );
    return false;
  }
}


/**
 * Envia mensagem com botões (máx. 3).
 * headerType: 1 = texto, 4 = imagem.
 */
async function sendButtons(
  sock,
  jid,
  {
    text,
    footer,
    buttons,
    headerType = 1,
    headerText,
    image,
    quoted,
  }
) {
  if (blocked()) {
    return false;
  }

  try {
    const list =
      Array.isArray(buttons)
        ? buttons
        : [];

    let finalHeaderType =
      Number(headerType) || 1;

    let imageBuffer = null;

    if (
      finalHeaderType === 4 &&
      image
    ) {
      imageBuffer =
        await toBuffer(image);

      if (!imageBuffer) {
        finalHeaderType = 1;
      }
    }

    const payload = {
      text:
        String(text || ''),

      footer:
        footer ||
        CONFIG.bot.name,

      buttons:
        list
          .slice(0, 3)
          .map((b) => ({
            buttonId:
              String(
                b.id || ''
              ),

            buttonText: {
              displayText:
                String(
                  b.label ||
                  b.text ||
                  b.title ||
                  'Opção'
                ).slice(0, 24),
            },

            type: 1,
          })),

      headerType:
        finalHeaderType,
    };

    if (
      finalHeaderType === 1
    ) {
      payload.headerText =
        String(
          headerText || ''
        );
    }

    if (
      finalHeaderType === 4 &&
      imageBuffer
    ) {
      payload.image =
        imageBuffer;
    }

    await sock.sendMessage(
      jid,
      payload,
      {
        quoted,
      }
    );

    return true;
  } catch (err) {
    logger.warn(
      {
        err:
          err &&
          err.message,
      },
      'botões legacy falharam, usando fallback'
    );

    return false;
  }
}


module.exports = {
  sendQuickButtons,
  sendList,
  sendListNative,
  sendListWithImage,
  sendButtons,
};
