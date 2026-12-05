'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const BIN = path.join(ROOT, 'bin');

fs.mkdirSync(BIN, { recursive: true });

function executableOk(cmd, args) {
  try {
    const r = spawnSync(
      cmd,
      args,
      {
        stdio: 'ignore',
        timeout: 10000,
        env: process.env,
      }
    );

    return !r.error && r.status === 0;
  } catch (_) {
    return false;
  }
}

/* ===================== FFMPEG ===================== */

function staticFfmpeg() {
  try {
    const ffmpeg = require('ffmpeg-static');

    if (
      ffmpeg &&
      fs.existsSync(ffmpeg)
    ) {
      return ffmpeg;
    }
  } catch (_) {}

  return null;
}

function prepareFfmpeg() {
  if (executableOk('ffmpeg', ['-version'])) {
    console.log('[MEDIA] ✅ FFmpeg disponível.');
    return;
  }

  let ffmpeg = staticFfmpeg();

  if (!ffmpeg) {
    console.log(
      '[MEDIA] Instalando FFmpeg portátil...'
    );

    const r = spawnSync(
      'npm',
      [
        'install',
        'ffmpeg-static@5.2.0',
        '--no-save',
        '--package-lock=false',
        '--no-audit',
        '--no-fund',
      ],
      {
        cwd: ROOT,
        stdio: 'inherit',
      }
    );

    if (
      r.error ||
      r.status !== 0
    ) {
      throw new Error(
        'não consegui instalar ffmpeg-static'
      );
    }

    ffmpeg = staticFfmpeg();
  }

  if (!ffmpeg) {
    throw new Error(
      'ffmpeg-static não encontrado'
    );
  }

  process.env.PATH =
    `${path.dirname(ffmpeg)}${path.delimiter}${process.env.PATH || ''}`;

  process.env.FFMPEG_PATH =
    ffmpeg;

  if (!executableOk('ffmpeg', ['-version'])) {
    throw new Error(
      'FFmpeg portátil não executou'
    );
  }

  console.log(
    `[MEDIA] ✅ FFmpeg portátil: ${ffmpeg}`
  );
}

/* ===================== YT-DLP ===================== */

function ytdlpPath() {
  return path.join(
    BIN,
    process.platform === 'win32'
      ? 'yt-dlp.exe'
      : 'yt-dlp'
  );
}

function ytdlpReleaseUrl() {
  if (process.platform !== 'linux') {
    return null;
  }

  if (process.arch === 'x64') {
    return (
      'https://github.com/yt-dlp/yt-dlp/' +
      'releases/latest/download/yt-dlp_linux'
    );
  }

  if (process.arch === 'arm64') {
    return (
      'https://github.com/yt-dlp/yt-dlp/' +
      'releases/latest/download/yt-dlp_linux_aarch64'
    );
  }

  return null;
}

async function downloadFile(url, dest) {
  const res = await fetch(
    url,
    {
      redirect: 'follow',
      headers: {
        'user-agent':
          'JOKER KJ-Bot-Host-Bootstrap/1.0',
      },
    }
  );

  if (!res.ok) {
    throw new Error(
      `HTTP ${res.status}`
    );
  }

  const buf =
    Buffer.from(
      await res.arrayBuffer()
    );

  if (buf.length < 1024 * 1024) {
    throw new Error(
      `arquivo yt-dlp suspeito: ${buf.length} bytes`
    );
  }

  fs.writeFileSync(
    dest,
    buf,
    {
      mode: 0o755,
    }
  );

  fs.chmodSync(
    dest,
    0o755
  );
}

async function prepareYtdlp() {
  /*
   * Se a imagem Docker já possui yt-dlp,
   * não baixa nada.
   */
  if (
    executableOk(
      'yt-dlp',
      ['--version']
    )
  ) {
    console.log(
      '[YOUTUBE] ✅ yt-dlp disponível.'
    );

    return;
  }

  const local =
    ytdlpPath();

  /*
   * Usa o binário já baixado anteriormente.
   */
  if (fs.existsSync(local)) {
    try {
      fs.chmodSync(local, 0o755);
    } catch (_) {}

    process.env.PATH =
      `${BIN}${path.delimiter}${process.env.PATH || ''}`;

    if (
      executableOk(
        'yt-dlp',
        ['--version']
      )
    ) {
      console.log(
        `[YOUTUBE] ✅ yt-dlp portátil: ${local}`
      );

      return;
    }

    try {
      fs.unlinkSync(local);
    } catch (_) {}
  }

  const url =
    ytdlpReleaseUrl();

  if (!url) {
    throw new Error(
      `arquitetura não suportada: ${process.platform}/${process.arch}`
    );
  }

  console.log(
    `[YOUTUBE] yt-dlp ausente; baixando para ${process.arch}...`
  );

  await downloadFile(
    url,
    local
  );

  process.env.PATH =
    `${BIN}${path.delimiter}${process.env.PATH || ''}`;

  if (
    !executableOk(
      'yt-dlp',
      ['--version']
    )
  ) {
    throw new Error(
      'yt-dlp foi baixado mas não executou'
    );
  }

  console.log(
    `[YOUTUBE] ✅ yt-dlp portátil: ${local}`
  );
}

/* ====================== START ====================== */

(async () => {
  try {
    prepareFfmpeg();

    await prepareYtdlp();

    console.log(
      '[MEDIA] ✅ Motores preparados.'
    );

    console.log(
      '[MEDIA] Iniciando JOKER KJ...'
    );

    const child = spawn(
      process.execPath,
      ['index.js'],
      {
        cwd: ROOT,
        stdio: 'inherit',
        env: process.env,
      }
    );

    child.on(
      'exit',
      (code, signal) => {
        if (signal) {
          process.kill(
            process.pid,
            signal
          );

          return;
        }

        process.exit(
          Number.isInteger(code)
            ? code
            : 1
        );
      }
    );
  } catch (err) {
    console.error(
      '[MEDIA] ❌ Falha preparando host:',
      err.message
    );

    process.exit(1);
  }
})();
