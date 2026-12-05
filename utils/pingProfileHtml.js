'use strict';

const os = require('os');
const richHtml = require('./richHtml');

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

function uptime(sec) {
  let s = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60); s %= 60;

  const out = [];
  if (d) out.push(`${d}d`);
  if (h) out.push(`${h}h`);
  if (m) out.push(`${m}m`);
  if (s || !out.length) out.push(`${s}s`);

  return out.join(' ');
}

function pingStatus(ms) {
  const n = Number(ms) || 0;
  if (n <= 100) return { emoji: '🟢', texto: 'Excelente' };
  if (n <= 250) return { emoji: '🟡', texto: 'Normal' };
  if (n <= 500) return { emoji: '🟠', texto: 'Alto' };
  return { emoji: '🔴', texto: 'Instável' };
}

async function imageData(url) {
  if (!url || typeof url !== 'string') return '';
  if (url.startsWith('data:image')) return url;

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) return '';

    const buffer = Buffer.from(await response.arrayBuffer());
    const type = response.headers.get('content-type') || 'image/jpeg';

    return `data:${type};base64,${buffer.toString('base64')}`;
  } catch (_) {
    return '';
  }
}

async function avatar(socket, jid) {
  if (!socket || typeof socket.profilePictureUrl !== 'function') return '';

  try {
    const url = await socket.profilePictureUrl(jid, 'image');
    return await imageData(url);
  } catch (_) {
    return '';
  }
}

function build(data) {
  const ping = Math.max(0, Number(data.ping) || 0);
  const quality = pingStatus(ping);

  const foto = data.avatar
    ? `<img class="avatar" src="${esc(data.avatar)}" alt="">`
    : `<div class="avatar fallback">👤</div>`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>JOKER KJ • Ping</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:100%;background:#05030a;color:#f7f4ff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
body{padding:8px}
.lua{width:100%;max-width:500px;margin:0 auto;padding:14px;border-radius:22px;background:radial-gradient(circle at top right,rgba(143,82,255,.25),transparent 34%),linear-gradient(145deg,#110a1e,#07040d);border:1px solid rgba(174,116,255,.35);box-shadow:0 14px 35px rgba(0,0,0,.48)}
.top{display:flex;align-items:center;justify-content:space-between;padding-bottom:12px}
.brand{font-size:15px;font-weight:900;letter-spacing:.6px}
.online{padding:5px 8px;border-radius:999px;font-size:9px;font-weight:900;color:#b8ffce;border:1px solid rgba(88,255,144,.25);background:rgba(88,255,144,.08)}
.profile{display:flex;gap:12px;align-items:center;padding:12px;border-radius:16px;background:rgba(255,255,255,.035);border:1px solid rgba(174,116,255,.18)}
.avatar{width:52px;height:52px;flex-shrink:0;border-radius:50%;object-fit:cover;border:2px solid #9b62ff;box-shadow:0 0 16px rgba(155,98,255,.35)}
.fallback{display:flex;align-items:center;justify-content:center;background:#1b102b;font-size:23px}
.profile-main{min-width:0}
.name{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:15px;font-weight:900}
.id{margin-top:3px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:9px;color:#a99dbd}
.role{display:inline-block;margin-top:6px;padding:3px 7px;border-radius:999px;font-size:8px;font-weight:900;color:#dbc9ff;background:rgba(146,82,255,.16)}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin-top:8px}
.card{min-width:0;padding:9px;border-radius:13px;background:rgba(255,255,255,.035);border:1px solid rgba(174,116,255,.16)}
.card-title{margin-bottom:7px;font-size:8px;font-weight:900;letter-spacing:1px;color:#b886ff}
.row{display:flex;align-items:center;justify-content:space-between;gap:7px;margin-top:5px}
.label{flex-shrink:0;font-size:9px;color:#998da9}
.value{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:right;font-size:10px;font-weight:800}
.about{margin-top:8px;padding:9px;border-radius:13px;background:rgba(255,255,255,.025);color:#bdb2ca;font-size:9px}
.ping{margin-top:10px;padding:11px;text-align:center;border-radius:15px;background:linear-gradient(135deg,rgba(120,64,255,.14),rgba(183,99,255,.08));border:1px solid rgba(174,116,255,.27)}
.ping-label{font-size:8px;letter-spacing:1.4px;color:#a797bd}
.ping-value{margin-top:3px;font-size:28px;font-weight:950;color:#cb9cff;text-shadow:0 0 14px rgba(189,116,255,.42)}
.ping-quality{margin-top:2px;font-size:9px;font-weight:800}
.timer{height:3px;margin-top:8px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,.07)}
.timer>div{width:100%;height:100%;transform-origin:left center;background:linear-gradient(90deg,#7c3cff,#d09cff);box-shadow:0 0 9px rgba(195,128,255,.55);animation:luaPingTimer 5s linear forwards}
@keyframes luaPingTimer{from{transform:scaleX(1)}to{transform:scaleX(0)}}
.footer{margin-top:9px;text-align:center;font-size:7px;letter-spacing:1px;color:#746a83}
@media(max-width:350px){.grid{grid-template-columns:1fr}}
</style>
</head>
<body>
<div class="lua">
<div class="top">
<div class="brand">🃏 JOKER KJ • STATUS</div>
<div class="online">● ONLINE</div>
</div>

<div class="profile">
${foto}
<div class="profile-main">
<div class="name">${esc(data.nome)}</div>
<div class="id">ID • ${esc(data.id)}</div>
<div class="role">${esc(data.cargo)}</div>
</div>
</div>

<div class="grid">
<div class="card">
<div class="card-title">PERFIL</div>
<div class="row"><span class="label">Nível</span><span class="value">${esc(data.level)}</span></div>
<div class="row"><span class="label">XP</span><span class="value">${esc(data.xp)}</span></div>
<div class="row"><span class="label">Reputação</span><span class="value">⭐ ${esc(data.reputacao)}</span></div>
</div>

<div class="card">
<div class="card-title">ECONOMIA</div>
<div class="row"><span class="label">Carteira</span><span class="value">${esc(data.carteira)}</span></div>
<div class="row"><span class="label">Banco</span><span class="value">${esc(data.banco)}</span></div>
<div class="row"><span class="label">Gold</span><span class="value">${data.gold ? '✅ Sim' : '—'}</span></div>
</div>

<div class="card">
<div class="card-title">RPG</div>
<div class="row"><span class="label">Nível</span><span class="value">${esc(data.rpgLevel)}</span></div>
<div class="row"><span class="label">Profissão</span><span class="value">${esc(data.profissao)}</span></div>
<div class="row"><span class="label">Mensagens</span><span class="value">${esc(data.mensagens)}</span></div>
</div>

<div class="card">
<div class="card-title">JOKER KJ</div>
<div class="row"><span class="label">Prefixo</span><span class="value">${esc(data.prefixo)}</span></div>
<div class="row"><span class="label">Uptime</span><span class="value">${esc(data.uptime)}</span></div>
<div class="row"><span class="label">Comandos</span><span class="value">${esc(data.comandos)}</span></div>
</div>

<div class="card">
<div class="card-title">SISTEMA</div>
<div class="row"><span class="label">Node</span><span class="value">${esc(data.node)}</span></div>
<div class="row"><span class="label">RAM</span><span class="value">${esc(data.ram)}</span></div>
<div class="row"><span class="label">Plataforma</span><span class="value">${esc(data.plataforma)}</span></div>
</div>

<div class="card">
<div class="card-title">CONEXÃO</div>
<div class="row"><span class="label">Bot</span><span class="value">🟢 Online</span></div>
<div class="row"><span class="label">Conta</span><span class="value">${esc(data.bot)}</span></div>
<div class="row"><span class="label">Hora</span><span class="value">${esc(data.hora)}</span></div>
</div>
</div>

${data.sobre ? `<div class="about">💬 ${esc(data.sobre)}</div>` : ''}

<div class="ping">
<div class="ping-label">⚡ PING DE AGORA</div>
<div class="ping-value">${ping} ms</div>
<div class="ping-quality">${quality.emoji} ${quality.texto}</div>
<div class="timer"><div></div></div>
</div>

<div class="footer">🃏 JOKER KJ • WHY SO SERIOUS?</div>
</div>
</body>
</html>`;
}

async function send(ctx, data) {
  const foto = await avatar(ctx.socket, ctx.sender);

  const html = build({
    ...data,
    avatar: foto,
  });

  await richHtml.sendHtml(
    ctx.socket,
    ctx.remoteJid,
    html,
    {
      title: '🃏 JOKER KJ • PING',
    }
  );

  return true;
}

module.exports = {
  build,
  send,
  pingStatus,
  uptime,
};
