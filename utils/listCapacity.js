'use strict';

/**
 * Capacidade das listas Native Flow do Joker KJ.
 *
 * NEW_LIST_MAX_ROWS=0
 *   => sem limite imposto pelo bot.
 *
 * NEW_LIST_MAX_ROWS=600
 *   => máximo de 600 linhas.
 *
 * O WhatsApp ainda pode impor limites próprios.
 */

const DEFAULT_MAX_ROWS = 0;


function envInt(name, fallback) {
  const raw =
    String(
      process.env[name] ?? ''
    ).trim();

  if (!raw) {
    return fallback;
  }

  const value =
    Number.parseInt(
      raw,
      10
    );

  if (
    !Number.isFinite(value) ||
    value < 0
  ) {
    return fallback;
  }

  return value;
}


function maxRows() {
  return envInt(
    'NEW_LIST_MAX_ROWS',
    DEFAULT_MAX_ROWS
  );
}


function countRows(sections) {
  return (
    Array.isArray(sections)
      ? sections
      : []
  ).reduce(
    (total, section) =>
      total +
      (
        Array.isArray(
          section &&
          section.rows
        )
          ? section.rows.length
          : 0
      ),
    0
  );
}


function prepareSections(sections) {
  const source =
    (
      Array.isArray(sections)
        ? sections
        : []
    )
      .filter(Boolean)
      .map(
        section => ({
          ...section,

          rows:
            (
              Array.isArray(
                section.rows
              )
                ? section.rows
                : []
            )
              .filter(Boolean),
        })
      );

  const limit =
    maxRows();

  /*
   * 0 = sem limite interno.
   */
  if (limit === 0) {
    return source;
  }

  let remaining =
    limit;

  const output =
    [];

  for (
    const section
    of source
  ) {
    if (
      remaining <= 0
    ) {
      break;
    }

    const rows =
      section.rows.slice(
        0,
        remaining
      );

    if (!rows.length) {
      continue;
    }

    output.push({
      ...section,
      rows,
    });

    remaining -=
      rows.length;
  }

  return output;
}


module.exports = {
  DEFAULT_MAX_ROWS,

  maxRows,
  countRows,
  prepareSections,
};
