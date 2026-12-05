/**
 * apps/core/components.js — componentes visuais reutilizáveis do Joker Rich UI.
 *
 * Conteúdo externo deve entrar por estes helpers: todos escapam texto/atributos.
 * HTML bruto só deve ser produzido por código interno do projeto.
 */

'use strict';

const net = require('net');
const htmlTheme = require('../../utils/htmlTheme');
const { cssLivre } = require('../../menus/html/moldura');
const menuComponents = require('../../menus/html/components');

const escapeHtml = menuComponents.escapeHtml;
const escapeAttr = menuComponents.escapeAttr;

function clamp(n, min, max) {
  const v = Number(n);
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function isPrivateHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;

  const ipType = net.isIP(host);
  if (ipType === 4) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (ipType === 6) {
    return (
      host === '::1' ||
      host === '::' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab]/.test(host) ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.')
    );
  }
  return false;
}

function safeHttpsUrl(value) {
  try {
    const u = new URL(String(value || ''));
    if (u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    if (isPrivateHost(u.hostname)) return '';
    return u.toString();
  } catch (_) {
    return '';
  }
}

function header({ title = 'JOKER KJ', subtitle = '', icon = '🃏', eyebrow = '' } = {}) {
  return (
    '<header class="jr-head">' +
      `<div class="jr-logo" aria-hidden="true">${escapeHtml(icon)}</div>` +
      '<div class="jr-head-copy">' +
        (eyebrow ? `<div class="jr-eyebrow">${escapeHtml(eyebrow)}</div>` : '') +
        `<div class="jr-title">${escapeHtml(title)}</div>` +
        (subtitle ? `<div class="jr-subtitle">${escapeHtml(subtitle)}</div>` : '') +
      '</div>' +
    '</header>'
  );
}

function footer({ context = 'app', command = '', text = '' } = {}) {
  const suffix = text || (command ? String(command).toUpperCase() : String(context || 'APP').toUpperCase());
  return (
    '<footer class="jr-footer">' +
      '<span>🃏 JOKER KJ</span>' +
      (suffix ? `<span class="jr-dot">•</span><span>${escapeHtml(suffix)}</span>` : '') +
    '</footer>'
  );
}

function progressBar(value, label = 'Progresso') {
  const n = clamp(value, 0, 100);
  const pct = Math.round(n * 10) / 10;
  return (
    '<div class="jr-progress-wrap" role="progressbar" aria-valuemin="0" aria-valuemax="100" ' +
      `aria-valuenow="${escapeAttr(String(pct))}">` +
      '<div class="jr-progress-meta">' +
        `<span>${escapeHtml(label)}</span><strong>${escapeHtml(String(pct))}%</strong>` +
      '</div>' +
      `<div class="jr-progress"><span style="width:${pct}%"></span></div>` +
    '</div>'
  );
}

function loading(message = 'Preparando...') {
  return (
    '<section class="jr-state jr-loading">' +
      '<div class="jr-spinner" aria-hidden="true"></div>' +
      `<div>${escapeHtml(message)}</div>` +
    '</section>'
  );
}

function errorState(message, detail = '') {
  return (
    '<section class="jr-state jr-error">' +
      '<div class="jr-state-icon">⚠️</div>' +
      `<strong>${escapeHtml(message || 'Algo saiu do roteiro.')}</strong>` +
      (detail ? `<small>${escapeHtml(detail)}</small>` : '') +
    '</section>'
  );
}

function gameCard({ eyebrow = '', title = '', text = '', meta = [] } = {}) {
  const items = Array.isArray(meta) ? meta.filter(Boolean) : [];
  return (
    '<section class="jr-card jr-game-card">' +
      (eyebrow ? `<div class="jr-card-eye">${escapeHtml(eyebrow)}</div>` : '') +
      (title ? `<h2>${escapeHtml(title)}</h2>` : '') +
      (text ? `<p class="jr-question">${escapeHtml(text)}</p>` : '') +
      (items.length
        ? '<div class="jr-meta">' + items.map((x) => `<span>${escapeHtml(String(x))}</span>`).join('') + '</div>'
        : '') +
    '</section>'
  );
}

function playerCard({ name = '', subtitle = '', imageUrl = '', badge = '' } = {}) {
  const url = safeHttpsUrl(imageUrl);
  return (
    '<section class="jr-card jr-player">' +
      (url
        ? `<img class="jr-avatar" src="${escapeAttr(url)}" alt="" referrerpolicy="no-referrer">`
        : '<div class="jr-avatar jr-avatar-fallback" aria-hidden="true">🃏</div>') +
      '<div class="jr-player-copy">' +
        (badge ? `<div class="jr-card-eye">${escapeHtml(badge)}</div>` : '') +
        `<h2>${escapeHtml(name || 'Desconhecido')}</h2>` +
        (subtitle ? `<p>${escapeHtml(subtitle)}</p>` : '') +
      '</div>' +
    '</section>'
  );
}

function confirmationCard({ title = 'Confirma?', text = '' } = {}) {
  return (
    '<section class="jr-card jr-confirm">' +
      `<h2>${escapeHtml(title)}</h2>` +
      (text ? `<p>${escapeHtml(text)}</p>` : '') +
    '</section>'
  );
}

function resultCard({ name = '', description = '', imageUrl = '', confidence = null, confidenceLabel = 'Confiança', questions = null } = {}) {
  const meta = [];
  if (confidence !== null && confidence !== undefined) meta.push(`${String(confidenceLabel || 'Confiança')} ${Math.round(clamp(confidence, 0, 100))}%`);
  if (questions !== null && questions !== undefined) meta.push(`${Math.max(0, Number(questions) || 0)} perguntas`);
  return (
    playerCard({
      name,
      subtitle: description,
      imageUrl,
      badge: 'EU SEI QUEM É...'
    }) +
    (meta.length ? `<div class="jr-result-meta">${meta.map((x) => `<span>${escapeHtml(x)}</span>`).join('')}</div>` : '')
  );
}

function button({ label = 'Ação', tone = 'default' } = {}) {
  const safeTone = ['default', 'good', 'bad', 'warn'].includes(tone) ? tone : 'default';
  return `<span class="jr-action jr-${safeTone}">${escapeHtml(label)}</span>`;
}

function copyButton({ label = 'Copiar', value = '' } = {}) {
  return (
    `<button type="button" class="jr-copy" data-copy="${escapeAttr(String(value || ''))}">` +
      `${escapeHtml(label)}` +
    '</button>'
  );
}

function actionPreview(actions) {
  const list = Array.isArray(actions) ? actions.filter(Boolean) : [];
  if (!list.length) return '';
  return '<div class="jr-actions-preview">' + list.map((a) => button({ label: a.label, tone: a.tone })).join('') + '</div>';
}

function baseCss() {
  const visual = htmlTheme.get();
  const theme = htmlTheme.cssOverrides(visual);
  return `${cssLivre()}
:root{${theme};--jr-bg:var(--lua-bg,#09080b);--jr-card:var(--lua-card,#151319);--jr-text:var(--lua-text,#f7f3f8);--jr-muted:var(--lua-text-secondary,#b9afb9);--jr-primary:var(--lua-primary,#8b1d35);--jr-secondary:var(--lua-secondary,#5aa071);--jr-line:var(--lua-border,rgba(255,255,255,.14));--jr-font:var(--lua-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif)}
*{box-sizing:border-box}body{background:transparent;color:var(--jr-text);font-family:var(--jr-font);font-size:14px;line-height:1.45}.jr-shell{width:100%;max-width:620px;margin:0 auto;padding:10px}.jr-panel{overflow:hidden;border:1px solid var(--jr-line);border-radius:18px;background:linear-gradient(160deg,var(--jr-card),var(--jr-bg));box-shadow:0 12px 34px rgba(0,0,0,.38)}
.jr-head{display:flex;align-items:center;gap:11px;padding:14px 15px;border-bottom:1px solid var(--jr-line);background:linear-gradient(135deg,rgba(139,29,53,.28),rgba(0,0,0,0))}.jr-logo{width:42px;height:42px;display:grid;place-items:center;border-radius:13px;background:linear-gradient(135deg,var(--jr-primary),#20121d);font-size:23px;box-shadow:0 0 18px rgba(139,29,53,.28)}.jr-head-copy{min-width:0;flex:1}.jr-eyebrow,.jr-card-eye{font-size:9px;letter-spacing:1.6px;text-transform:uppercase;color:var(--jr-muted);font-weight:800}.jr-title{font-size:18px;font-weight:900;letter-spacing:.5px}.jr-subtitle{margin-top:1px;font-size:11px;color:var(--jr-muted)}
.jr-content{padding:14px}.jr-card{padding:15px;border:1px solid var(--jr-line);border-radius:15px;background:rgba(255,255,255,.035)}.jr-card h2{margin:4px 0 8px;font-size:17px}.jr-card p{margin:0;color:var(--jr-muted)}.jr-question{font-size:19px!important;line-height:1.35!important;color:var(--jr-text)!important;font-weight:750}.jr-meta,.jr-result-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}.jr-meta span,.jr-result-meta span{padding:4px 8px;border:1px solid var(--jr-line);border-radius:999px;color:var(--jr-muted);font-size:10px;background:rgba(255,255,255,.03)}
.jr-progress-wrap{margin-top:12px}.jr-progress-meta{display:flex;justify-content:space-between;gap:10px;font-size:10px;color:var(--jr-muted);margin-bottom:5px}.jr-progress-meta strong{color:var(--jr-text)}.jr-progress{height:8px;border-radius:99px;background:rgba(255,255,255,.07);overflow:hidden;border:1px solid rgba(255,255,255,.05)}.jr-progress span{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--jr-primary),var(--jr-secondary));box-shadow:0 0 12px rgba(139,29,53,.35)}
.jr-actions-preview{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}.jr-action{padding:6px 9px;border-radius:9px;border:1px solid var(--jr-line);font-size:10px;font-weight:750;background:rgba(255,255,255,.04)}.jr-good{border-color:rgba(74,222,128,.35)}.jr-bad{border-color:rgba(248,113,113,.35)}.jr-warn{border-color:rgba(250,204,21,.35)}
.jr-player{display:flex;align-items:center;gap:13px}.jr-avatar{width:76px;height:76px;flex:0 0 76px;border-radius:14px;object-fit:cover;border:1px solid var(--jr-line);background:rgba(255,255,255,.04)}.jr-avatar-fallback{display:grid;place-items:center;font-size:34px}.jr-player-copy{min-width:0}.jr-player-copy h2{word-break:break-word}.jr-result-meta{margin:10px 0 0}.jr-state{text-align:center;padding:18px;border:1px solid var(--jr-line);border-radius:14px}.jr-state small{display:block;margin-top:6px;color:var(--jr-muted)}.jr-state-icon{font-size:25px;margin-bottom:7px}.jr-spinner{width:24px;height:24px;margin:0 auto 8px;border-radius:50%;border:3px solid rgba(255,255,255,.12);border-top-color:var(--jr-primary);animation:jrspin .8s linear infinite}@keyframes jrspin{to{transform:rotate(360deg)}}
.jr-copy{margin-top:10px;padding:7px 10px;border:1px solid var(--jr-line);border-radius:9px;color:var(--jr-text);background:rgba(255,255,255,.05);font:inherit}.jr-footer{display:flex;justify-content:center;align-items:center;gap:6px;padding:10px 12px;border-top:1px solid var(--jr-line);color:var(--jr-muted);font-size:9px;letter-spacing:1px;text-transform:uppercase}.jr-dot{opacity:.45}`;
}

function clientJs() {
  return `(function(){var bs=document.querySelectorAll('[data-copy]');for(var i=0;i<bs.length;i++){bs[i].addEventListener('click',function(){var v=this.getAttribute('data-copy')||'';var b=this;function ok(){var old=b.textContent;b.textContent='Copiado ✓';setTimeout(function(){b.textContent=old},1200)}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(v).then(ok).catch(function(){fallback(v);ok()})}else{fallback(v);ok()}})}function fallback(v){try{var t=document.createElement('textarea');t.value=v;t.style.position='fixed';t.style.opacity='0';document.body.appendChild(t);t.select();document.execCommand('copy');document.body.removeChild(t)}catch(e){}}})();`;
}

function document({ title = 'Joker KJ', headerHtml = '', bodyHtml = '', footerHtml = '', scripts = true } = {}) {
  const head = headerHtml || header({ title });
  const foot = footerHtml || footer();
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">' +
    `<title>${escapeHtml(title)}</title><style>${baseCss()}</style></head><body>` +
    '<main class="jr-shell"><section class="jr-panel">' +
    head + `<div class="jr-content">${bodyHtml}</div>` + foot +
    '</section></main>' +
    (scripts ? `<script>${clientJs()}</script>` : '') +
    '</body></html>'
  );
}

module.exports = {
  escapeHtml,
  escapeAttr,
  safeHttpsUrl,
  isPrivateHost,
  header,
  footer,
  progressBar,
  loading,
  errorState,
  gameCard,
  playerCard,
  confirmationCard,
  resultCard,
  button,
  copyButton,
  actionPreview,
  document,
};
