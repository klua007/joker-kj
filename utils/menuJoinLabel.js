'use strict';

const settings =
  require('../database/settings');

const KEY =
  'menu_join_label';

const DEFAULT =
  '👥 *👥 Entrar no grupo*';

function clean(value) {
  return String(
    value || ''
  ).trim();
}

function get() {
  const value =
    clean(
      settings.get(
        KEY,
        DEFAULT
      )
    );

  return value || DEFAULT;
}

function set(value) {
  const v =
    clean(value);

  if (!v) {
    return false;
  }

  settings.set(
    KEY,
    v
  );

  return v;
}

function reset() {
  settings.set(
    KEY,
    DEFAULT
  );

  return DEFAULT;
}

/*
 * Corrige o título pelo LINK.
 *
 * Não depende mais da frase exata
 * "Entrar no grupo".
 *
 * Quando encontra:
 *
 * alguma linha de título
 * https://chat.whatsapp.com/...
 *
 * troca a linha imediatamente acima.
 */
function apply(text) {
  const raw =
    String(
      text || ''
    );

  if (
    !raw ||
    !/chat\.whatsapp\.com\//i.test(
      raw
    )
  ) {
    return raw;
  }

  const lines =
    raw.split('\n');

  const label =
    get();

  for (
    let i = 0;
    i < lines.length;
    i++
  ) {
    if (
      !/https?:\/\/chat\.whatsapp\.com\//i.test(
        lines[i]
      )
    ) {
      continue;
    }

    let found =
      -1;

    /*
     * Procura a linha visível imediatamente
     * anterior ao link.
     */
    for (
      let j = i - 1;
      j >= 0 &&
      j >= i - 5;
      j--
    ) {
      if (
        String(
          lines[j] || ''
        ).trim()
      ) {
        found =
          j;

        break;
      }
    }

    if (
      found >= 0
    ) {
      const previous =
        String(
          lines[found] ||
          ''
        );

      /*
       * Se parece ser o título do grupo,
       * substitui.
       */
      if (
        /entrar|grupo|oficial|👥|💌/iu.test(
          previous
        )
      ) {
        lines[found] =
          label;

        continue;
      }
    }

    /*
     * Caso não reconheça a linha antiga,
     * insere o novo título antes do link.
     *
     * Assim o comando funciona mesmo que
     * o desenho do menu seja alterado depois.
     */
    lines.splice(
      i,
      0,
      label
    );

    i++;
  }

  return lines.join('\n');
}

module.exports = {
  KEY,
  DEFAULT,
  get,
  set,
  reset,
  apply,
};
