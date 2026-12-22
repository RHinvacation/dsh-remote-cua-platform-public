// SPDX-License-Identifier: LicenseRef-MITNC-1.0
'use strict';
/**
 * dsh-auth v2 —— 邮箱验证码登录 + 注册审核 + 管理后台
 * 依赖：pg、nodemailer（npm i）
 * 存储：PostgreSQL
 * 端口：127.0.0.1:8082
 */
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { Pool } = require('pg');
const nodemailer = require('nodemailer');

const DIR = process.env.DSH_AUTH_DIR || '/root/dsh-auth';
const PORT = Number(process.env.DSH_AUTH_PORT || 8082);
const RELAY_PORT = Number(process.env.DSH_RELAY_PORT || 8083);
const RELAY_UPSTREAM = 'https://api.deepseek.com';
const RELAY_BASE_URL = 'http://127.0.0.1:' + RELAY_PORT + '/anthropic';
const DOMAIN = process.env.DSH_AUTH_COOKIE_DOMAIN || '.your-domain.example';
const ADMIN_EMAIL = (process.env.DSH_AUTH_ADMIN || 'admin@example.com').toLowerCase();
const SESSION_TTL_H = 7 * 24;      // 会话 7 天
const OTP_TTL_MIN = 10;            // 验证码 10 分钟
const OTP_MAX_TRY = 5;
// 跨验证码的累计失败（重发不会清零）
const otpFails = new Map();          // email -> { n, first }
const FAIL_WINDOW = 30 * 60 * 1000;  // 30 分钟窗口
const FAIL_MAX = 10;                 // 累计 10 次失败即锁

fs.mkdirSync(DIR, { recursive: true });

/* ---------- 配置 ---------- */
function readJson(p, dflt) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return dflt; }
}
const pgCfg = readJson(path.join(DIR, 'db.json'), {
  host: '127.0.0.1', port: 5432, user: 'dsh', database: 'dsh_auth',
});
const smtpCfg = readJson(path.join(DIR, 'smtp.json'), null);
const SECRET = (() => {
  const f = path.join(DIR, 'secret.key');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8').trim();
})();

const pool = new Pool(Object.assign({}, pgCfg, {
  max: 5,
  options: '-c timezone=Asia/Shanghai',
  password: pgCfg.password || fs.readFileSync(path.join(DIR, 'pgpass.txt'), 'utf8').trim(),
}));

/* ---------- 邮件 ---------- */
let mailer = null;
function initMailer() {
  if (!smtpCfg || !smtpCfg.user || !smtpCfg.pass) {
    console.log('[mail] SMTP 未配置，验证码将写入 ' + path.join(DIR, 'otp.log'));
    return;
  }
  mailer = nodemailer.createTransport({
    host: smtpCfg.host || 'smtp.qq.com',
    port: smtpCfg.port || 465,
    secure: smtpCfg.secure !== false,
    auth: { user: smtpCfg.user, pass: smtpCfg.pass },
  });
  mailer.verify().then(
    () => console.log('[mail] SMTP 就绪: ' + smtpCfg.user),
    (e) => { console.error('[mail] SMTP 校验失败: ' + e.message); mailer = null; }
  );
}
function logOtp(email, code) {
  fs.appendFileSync(path.join(DIR, 'otp.log'),
    `${new Date().toISOString()}\t${email}\t${code}\n`, { mode: 0o600 });
}

// 测试/示例域名：绝不发真实邮件，验证码只进 otp.log
const TEST_DOMAINS = (process.env.DSH_AUTH_TEST_DOMAINS ||
  'example.com,example.org,example.net,test.local,localhost')
  .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
function isTestAddr(email) {
  const d = String(email || '').toLowerCase().split('@')[1] || '';
  return TEST_DOMAINS.some((t) => d === t || d.endsWith('.' + t));
}

async function sendMail(to, subject, text, html) {
  if (isTestAddr(to)) {
    fs.appendFileSync(path.join(DIR, 'otp.log'),
      `${new Date().toISOString()}\t[skipped:test-domain]\t${to}\t${subject}\n`, { mode: 0o600 });
    return false;
  }
  if (!mailer) return false;
  try {
    await mailer.sendMail({
      from: `"导航站" <${smtpCfg.from || smtpCfg.user}>`,
      to, subject, text, html,
    });
    return true;
  } catch (e) {
    console.error('[mail] 发送失败: ' + e.message);
    return false;
  }
}

/* ---------- 系统监控 ---------- */
const { execSync } = require('child_process');
function sh(cmd, dflt, ms) {
  try { return execSync(cmd, { timeout: ms || 1500, encoding: 'utf8' }).trim(); } catch (e) { return dflt; }
}
const { exec } = require('child_process');
function shAsync(cmd, ms) {
  return new Promise((resolve) => {
    exec(cmd, { timeout: ms || 6000 }, (err, stdout) => resolve(err ? '' : String(stdout).trim()));
  });
}
function sysinfo() {
  const os = require('os');
  const load = os.loadavg()[0];
  const cores = os.cpus().length;
  const cpu = Math.min(100, Math.round((load / cores) * 100));

  let memPct = 0, memTxt = '—';
  try {
    const mi = fs.readFileSync('/proc/meminfo', 'utf8');
    const g = (k) => Number((new RegExp(k + ':\\s+(\\d+)').exec(mi) || [])[1] || 0);
    const total = g('MemTotal'), avail = g('MemAvailable') || g('MemFree');
    const used = total - avail;
    memPct = Math.round((used / total) * 100);
    memTxt = `${(used / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)}G`;
  } catch (e) {}

  let diskPct = 0, diskTxt = '—';
  const df = sh("df -kP / | tail -1", '');
  if (df) {
    const c = df.split(/\s+/);
    const used = Number(c[2]) * 1024, avail = Number(c[3]) * 1024;
    diskPct = Math.round((used / (used + avail)) * 100);
    diskTxt = `${(used / 1073741824).toFixed(0)} / ${((used + avail) / 1073741824).toFixed(0)}G`;
  }

  const up = os.uptime();
  const d = Math.floor(up / 86400), h = Math.floor((up % 86400) / 3600), m = Math.floor((up % 3600) / 60);
  const uptimeTxt = d > 0 ? `${d} 天 ${h} 时` : h > 0 ? `${h} 时 ${m} 分` : `${m} 分`;

  const svc = {};
  for (const n of ['nginx', 'dsh-auth', 'docker']) {
    svc[n] = sh(`systemctl is-active ${n}`, 'unknown') === 'active';
  }
  const pgState = sh("docker inspect -f '{{.State.Status}}' dsh-pg", 'missing');
  return { cpu, cores, load, memPct, memTxt, diskPct, diskTxt, uptimeTxt, svc, pg: pgState };
}

/* ---------- 设备识别 ---------- */
/* ---------- IP 归属地（ip-api.com，带内存缓存；失败静默返回 null） ---------- */
const GEO_CACHE = new Map();
function isPrivateIp(s) {
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fe80:|fc|fd)/i.test(s) || s === 'admin-manual' || s === 'localhost';
}
async function geoOf(ip) {
  if (!ip) return null;
  const addr = String(ip).trim();
  if (!addr) return null;
  if (isPrivateIp(addr)) return '本地';
  const hit = GEO_CACHE.get(addr);
  if (hit && Date.now() - hit.t < 6 * 3600 * 1000) return hit.geo;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2500);
    const r = await fetch('http://ip-api.com/json/' + encodeURIComponent(addr) + '?lang=zh-CN&fields=status,country,regionName,city,isp', { signal: ctl.signal });
    clearTimeout(timer);
    const j = await r.json();
    let geo = null;
    if (j && j.status === 'success') geo = [j.regionName, j.city].filter(Boolean).join(' ') || j.country || null;
    GEO_CACHE.set(addr, { t: Date.now(), geo });
    return geo;
  } catch (e) {
    GEO_CACHE.set(addr, { t: Date.now(), geo: null });
    return null;
  }
}
async function geoMapOf(rows) {
  const ips = [...new Set(rows.map((r) => r && r.ip).filter(Boolean))];
  const pairs = await Promise.all(ips.map(async (ip) => [ip, await geoOf(ip)]));
  return new Map(pairs);
}

function deviceOf(ua) {
  if (!ua) return '未知设备';
  const u = String(ua).toLowerCase();
  let os = '其他';
  if (u.includes('iphone')) os = 'iPhone';
  else if (u.includes('ipad')) os = 'iPad';
  else if (u.includes('android')) os = 'Android';
  else if (u.includes('mac os x') || u.includes('macintosh')) os = 'macOS';
  else if (u.includes('windows')) os = 'Windows';
  else if (u.includes('linux')) os = 'Linux';
  let br = '其他';
  if (u.includes('edg/')) br = 'Edge';
  else if (u.includes('chrome/') && !u.includes('chromium')) br = 'Chrome';
  else if (u.includes('firefox/')) br = 'Firefox';
  else if (u.includes('safari/') && !u.includes('chrome')) br = 'Safari';
  else if (u.includes('curl/')) br = 'curl';
  else if (u.includes('node')) br = 'node';
  const m = String(ua).match(/(?:Chrome|Edg|Firefox|Version)\/(\d+)/);
  return `${os} · ${br}${m ? ' ' + m[1] : ''}`;
}


/* ---------- 公共前端脚本 ---------- */
const SESSION_WATCH_JS = `/*! session-watch.js — 会话失效自动跳登录（门户 / 管理后台 / DSH 共用）
 *  用法：<script src="/session-watch.js" data-interval="15000" defer></script>
 *  data-* 可选：interval(ms) / endpoint / login / forbidden
 */
(function () {
  if (window.__sessionWatch) return;
  window.__sessionWatch = true;

  var el = document.currentScript;
  var d = (el && el.dataset) || {};
  var cfg = {
    interval: Number(d.interval) || 15000,
    endpoint: d.endpoint || '/_me',
    login: d.login || '/login',
    forbidden: d.forbidden || '/forbidden'
  };

  var busy = false, timer = null, stopped = false;

  // 已经在登录页 / 403 页上，不再自我跳转
  function atGate() {
    var p = location.pathname;
    return p.indexOf(cfg.login) === 0 || p.indexOf(cfg.forbidden) === 0;
  }

  function showNotice(text) {
    try {
      var id = 'sw-session-notice';
      if (document.getElementById(id)) return;
      var el = document.createElement('div');
      el.id = id;
      el.textContent = text;
      el.style.cssText = 'position:fixed;left:50%;top:20px;transform:translateX(-50%);z-index:2147483647;max-width:88vw;padding:12px 18px;border-radius:12px;background:#1f1f22;color:#fff;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;box-shadow:0 12px 32px rgba(0,0,0,.35);text-align:center;';
      if (document.body) document.body.appendChild(el);
    } catch (e) {}
  }

  function goLogin(reason) {
    if (stopped) return;
    stopped = true;
    if (timer) clearInterval(timer);
    var next = encodeURIComponent(location.pathname + location.search);
    if (reason === 'blocked') {
      showNotice('你的账号已被管理员停用，即将退出登录…');
      setTimeout(function () {
        location.replace(cfg.login + '?m=' + encodeURIComponent('你的账号已被管理员停用，暂时无法登录。') + '&k=err');
      }, 2000);
      return;
    }
    location.replace(cfg.login + '?next=' + next);
  }

  function check() {
    if (busy || stopped || atGate()) return;
    busy = true;
    fetch(cfg.endpoint, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) {
        if (r.status === 401) {
          return r.json().then(function (j) {
            goLogin(j && j.error === 'blocked' ? 'blocked' : '');
          }, function () { goLogin(''); });
        }
        else if (r.status === 403) location.reload();   // 权限被收回：让服务端渲染 403 页
      })
      .catch(function () {})
      .then(function () { busy = false; });
  }

  timer = setInterval(check, cfg.interval);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') check();
  });
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  setTimeout(check, 800);
  window.__sessionWatchCheck = check;
})();
`;

/* ---------- 导出 / 服务器日志 ---------- */
let XLSX = null;
try { XLSX = require('xlsx'); } catch (e) { console.warn('[export] xlsx 未安装，降级为 CSV'); }

const NAME_OF = {
  'login': '登录成功', 'login.blocked': '登录被拒', 'login.unknown': '未注册邮箱',
  'otp.request': '获取验证码', 'otp.fail': '验证码错误', 'otp.expired': '验证码过期',
  'otp.locked': '验证码锁定', 'register.request': '注册申请',
  'admin.approve': '通过申请', 'admin.reject': '拒绝申请', 'admin.block': '停用账号',
  'admin.activate': '恢复账号', 'admin.delete': '删除账号',
  'admin.kick': '强制下线用户', 'admin.kick_one': '强制下线指定设备', 'logout': '退出登录',
  'access.dsh': '访问 DSH', 'access.denied': '访问被拒',
  'grant.request': '申请权限', 'admin.grant': '授权变更',
  'admin.reject_grant': '驳回申请', 'admin.revoke': '撤销授权',
  'admin.key_mode': '切换管理员 Key', 'system.key_rotated': '轮换系统主 Key', 'system.key_cleared': '停用并清空主 Key',
  'key.saved': '保存 API Key', 'key.deleted': '删除 API Key', 'instance.restart': '重启实例', 'session.revoke': '退出其他设备',
  'model.toggle': '切换模型服务', 'security.cred_override_removed': '清理 DSH 内 Key 覆盖', 'console.key_help_updated': '更新 Key 帮助配置', 'key.mode': '切换个人 Key 模式',
  'admin.resource_set': '调整实例资源基线', 'admin.resource_boost': '临时加速实例资源', 'admin.resource_boost_end': '临时加速到期恢复',
};

/* ---------- 操作日志动作分类（唯一权威表） ----------
 * 每个已知动作只能且必须落在下面一个分类中；新增 audit 动作时同步维护此处与前端 Logs.jsx 的 NAME。
 * 未收录的动作不会丢失：/admin/logs 会归入 other（前端仅在 other>0 时显示「其他」筛选），并在返回的 unclassified 中列出。 */
const LOG_GROUPS = {
  register: ['register.request'],
  approve: ['admin.approve', 'admin.activate'],
  reject: ['admin.reject', 'admin.block'],
  login: ['login'],
  otp: ['otp.request'],
  fail: ['login.blocked', 'login.unknown', 'otp.fail', 'otp.expired', 'otp.locked'],
  remove: ['admin.delete'],
  logout: ['logout'],
  visit: ['access.dsh'],
  deny: ['access.denied'],
  grant: ['grant.request', 'admin.grant', 'admin.reject_grant', 'admin.revoke'],
  key: ['key.saved', 'key.deleted', 'admin.key_mode', 'console.key_help_updated', 'key.mode'],
  model: ['model.toggle'],
  security: ['security.cred_override_removed'],
  instance: ['instance.restart', 'admin.resource_set', 'admin.resource_boost', 'admin.resource_boost_end'],
  session: ['session.revoke', 'admin.kick', 'admin.kick_one'],
  syskey: ['system.key_rotated', 'system.key_cleared'],
};
const LOG_KNOWN_ACTIONS = Array.from(new Set(Object.values(LOG_GROUPS).flat()));

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const t = String(v).replace(/\r?\n/g, ' ').replace(/"/g, '""');
  return /[",\n]/.test(t) ? '"' + t + '"' : t;
}
function toCsv(rows) {
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
function sendSheet(res, name, sheets, asciiName) {
  // sheets: [{ name, rows: [[...]], cols: [width...] }]
  if (!XLSX) return res.end('xlsx unavailable');
  const wb = XLSX.utils.book_new();
  sheets.forEach((sh) => {
    const ws = XLSX.utils.aoa_to_sheet(sh.rows);
    if (sh.cols) ws['!cols'] = sh.cols.map((w) => ({ wch: w }));
    ws['!freeze'] = { xSplit: 0, ySplit: 1 };
    XLSX.utils.book_append_sheet(wb, ws, sh.name);
  });
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
  const ascii = asciiName || name.replace(/[^\x20-\x7e]/g, '_');
  res.writeHead(200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition':
      `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Content-Length': buf.length,
    'Cache-Control': 'no-store',
  });
  res.end(buf);
}

function csvHeaders(res, name) {
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${name}"`,
    'Cache-Control': 'no-store',
  });
}

const LOG_SOURCE_DEFS = [
  { id: 'dsh-auth', label: '账号服务 (dsh-auth)', cmd: (n) => `journalctl -u dsh-auth -n ${n} --no-pager -o short-iso` },
  { id: 'dsh-web', label: 'DSH 主服务应用日志 (dsh-web)', cmd: (n) => `tail -n ${n} /home/dsh/.dsh-web.log 2>/dev/null || echo '(暂无 dsh-web 应用日志)'` },
  { id: 'dsh-entry', label: 'DSH 入口 (dsh-entry)', cmd: (n) => `journalctl -u dsh-entry -n ${n} --no-pager -o short-iso` },
  { id: 'dsh-users', label: '用户 DSH 实例', cmd: (n) => `journalctl -u 'dsh-user@*' -n ${n} --no-pager -o short-iso 2>/dev/null || echo '(暂无用户实例日志)'` },
  { id: 'postgres', label: 'PostgreSQL (dsh-pg)', cmd: (n) => `journalctl CONTAINER_NAME=dsh-pg -n ${n} --no-pager -o short-iso 2>/dev/null || echo '(暂无数据库日志)'` },
  { id: 'docker', label: 'Docker 引擎', cmd: (n) => `journalctl -u docker -t dockerd -n ${n} --no-pager -o short-iso 2>/dev/null || echo '(暂无 Docker 引擎日志)'` },
  { id: 'nginx-error', label: 'nginx 错误日志', cmd: (n) => `tail -n ${n} /var/log/nginx/error.log 2>/dev/null || echo '(暂无 nginx 错误日志)'` },
  { id: 'nginx-access', label: 'nginx 访问日志', cmd: (n) => `tail -n ${n} /var/log/nginx/access.log 2>/dev/null || echo '(暂无 nginx 访问日志)'` },
  { id: 'secure', label: '安全认证日志 (secure)', cmd: (n) => `tail -n ${n} /var/log/secure 2>/dev/null || echo '(暂无安全认证日志)'` },
  { id: 'syslog', label: '系统日志 (messages)', cmd: (n) => `tail -n ${n} /var/log/messages 2>/dev/null || journalctl -k -n ${n} --no-pager -o short-iso` },
  { id: 'cron', label: '计划任务日志 (cron)', cmd: (n) => `tail -n ${n} /var/log/cron 2>/dev/null || echo '(暂无计划任务日志)'` },
];

/* 已映射的用户实例列表（供「用户 DSH 实例」分类下的用户选择器使用；不在分类栏里按用户扩张按钮） */
function listLogUsers() {
  const out = [];
  try {
    const lines = fs.readFileSync('/etc/dsh/users.map', 'utf8').trim().split('\n').filter(Boolean);
    const seen = new Set();
    for (const line of lines) {
      const [email, unit] = line.split(/\s+/);
      if (!email || !unit || unit === 'dsh' || !/^dsh_[a-z0-9]+$/i.test(unit) || seen.has(unit)) continue;
      seen.add(unit);
      out.push({ email, unit });
    }
  } catch (e) {}
  return out;
}


const PAGE_CSS = `
:root{color-scheme:light dark;--bg:#fafafa;--card:#fff;--fg:#1d1d1f;--fg2:#6e6e73;--fg3:#a1a1a6;--line:#ececf0;--accent:#4d6bfe;--soft:#f4f4f6}
@media (prefers-color-scheme: dark){:root{--bg:#151517;--card:#1c1c1e;--fg:#f9fafb;--fg2:#a8a9ad;--fg3:#6e6f76;--line:#2c2d31;--accent:#6b85ff;--soft:#232326}}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--fg);font:14.5px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.box{width:min(420px,100%);background:var(--card);border:1px solid var(--line);border-radius:14px;padding:26px 24px 20px}
.icon{width:44px;height:44px;margin:0 auto 14px;display:grid;place-items:center;border-radius:12px;background:var(--soft);color:var(--accent)}
.icon svg{width:22px;height:22px;display:block}
h1{font-size:17px;margin:0 0 6px;font-weight:600;letter-spacing:-.2px;text-align:center}
.sub{color:var(--fg2);font-size:13px;margin:0 0 18px;text-align:center;line-height:1.65}
.rows{border:1px solid var(--line);border-radius:10px;overflow:hidden;margin-bottom:16px}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 13px;font-size:13px}
.row+.row{border-top:1px solid var(--line)}
.row .k{color:var(--fg3);flex:none}
.row .v{color:var(--fg);text-align:right;font-weight:500}
.row .v.dim{color:var(--fg3);font-weight:400}
.tag{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:6px;font-size:12px;font-weight:500;background:var(--soft);color:var(--fg2)}
.tag.ok{color:#30a46c}.tag.warn{color:#f5a524}.tag.bad{color:#e5484d}
input{width:100%;padding:10px 12px;border-radius:9px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font:inherit;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;outline:none;transition:border-color .15s}
input:focus{border-color:var(--accent)}
button{margin-top:10px;padding:9px 18px;border-radius:9px;border:1px solid var(--line);background:var(--soft);color:var(--fg);cursor:pointer;font:inherit;font-size:13.5px;width:100%;transition:opacity .15s}
button.primary{border-color:transparent;background:var(--accent);color:#fff;font-weight:500}
button.primary:hover{opacity:.92}
button.danger{color:#e5484d;border-color:transparent;background:transparent;margin-top:6px}
button.danger:hover{background:rgba(229,72,77,.08)}
button:disabled{opacity:.5;cursor:not-allowed}
.note{margin-top:14px;padding-top:14px;border-top:1px solid var(--line);font-size:12px;color:var(--fg3);line-height:1.6}
#msg{font-size:12.5px;color:var(--fg2);margin-top:8px;min-height:16px;text-align:center}
.foot{margin-top:14px;text-align:center}
a{color:var(--fg3);font-size:12.5px;text-decoration:none}
a:hover{color:var(--fg2)}
a.btn{display:block;width:100%;padding:9px 18px;border-radius:9px;background:var(--accent);color:#fff;font-size:13.5px;font-weight:500;text-align:center}
a.btn:hover{opacity:.92;color:#fff}
`;

/* ---------- 用户 API Key ---------- */
const KEY_RE = /^sk-[A-Za-z0-9_-]{16,}$/;
const keyCipherKey = () => crypto.createHash('sha256').update(SECRET).digest();

function encryptKey(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyCipherKey(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
function decryptKey(blob) {
  const b = Buffer.from(blob, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', keyCipherKey(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
const maskKey = (k) => k.slice(0, 5) + '…' + k.slice(-4);

function ownerKey() {
  try { return fs.readFileSync('/etc/dsh/master.key', 'utf8').trim() || null; } catch (e) { return null; }
}
async function ownKey(email) {
  const r = await pool.query('SELECT key_cipher FROM user_keys WHERE email=$1', [email]);
  if (!r.rowCount) return null;
  try { return decryptKey(r.rows[0].key_cipher); } catch (e) { return null; }
}
/* 普通用户的 Key 使用模式：own=优先自己的 Key；owner=优先站长共享 Key（未授权/不可用时回落） */
async function getUserKeyMode(email) {
  try {
    const r = await pool.query('SELECT mode FROM user_key_modes WHERE email=$1', [email]);
    return (r.rowCount && r.rows[0].mode === 'owner') ? 'owner' : 'own';
  } catch (e) { return 'own'; }
}
async function setUserKeyMode(email, mode) {
  const m = mode === 'owner' ? 'owner' : 'own';
  await pool.query(
    `INSERT INTO user_key_modes(email, mode, updated_at) VALUES($1,$2,now())
     ON CONFLICT(email) DO UPDATE SET mode=$2, updated_at=now()`, [email, m]);
  return m;
}
async function resolveUserKey(email) {
  const own = await ownKey(email);
  const g = await activeGrant(email);
  const allowOwner = !!(g && g.allow_owner_key);
  const owner = allowOwner ? ownerKey() : null;
  const mode = await getUserKeyMode(email);
  if (mode === 'owner' && owner) return { key: owner, source: 'owner', mode, own: !!own, allowOwner };
  if (own) return { key: own, source: 'own', mode, own: true, allowOwner };
  if (owner) return { key: owner, source: 'owner', mode, own: false, allowOwner };
  return { key: null, source: 'none', mode, own: !!own, allowOwner };
}
// 实际生效的 key：按用户的 Key 模式选择，并做不可用时的回落
async function effectiveKey(email) {
  const r = await resolveUserKey(email);
  return r.key ? { key: r.key, source: r.source } : null;
}

/* ---------- 模型服务偏好（按账号；默认启用 DeepSeek API；仅用户本人生效） ---------- */
async function getModelEnabled(email) {
  try {
    const r = await pool.query('SELECT deepseek_enabled FROM model_prefs WHERE email=$1', [email]);
    return r.rowCount ? r.rows[0].deepseek_enabled !== false : true;
  } catch (e) { return true; }
}
async function setModelEnabled(email, enabled) {
  await pool.query(
    `INSERT INTO model_prefs(email, deepseek_enabled, updated_at) VALUES($1,$2,now())
     ON CONFLICT(email) DO UPDATE SET deepseek_enabled=$2, updated_at=now()`, [email, !!enabled]);
}
async function adminEffectiveKeyValue() {
  const mode = await getAdminKeyMode();
  if (mode === 'own') { try { const k = await ownKey(ADMIN_EMAIL); if (k) return k; } catch (e) {} }
  return ownerKey();
}
/* DeepSeek /models 列表缓存（按 Key 指纹缓存 60 秒；仅返回模型 id，不返回 Key） */
const modelListCache = new Map();
async function fetchDeepSeekModels(key) {
  if (!key) return { ok: false, models: [], error: '未配置可用 Key' };
  const id = keyFingerprint(key);
  const c = modelListCache.get(id);
  if (c && Date.now() - c.at < 60000) return c.result;
  let result;
  try {
    const r = await fetch('https://api.deepseek.com/models', {
      headers: { 'Authorization': 'Bearer ' + key, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      result = { ok: false, models: [], error: (r.status === 401 || r.status === 403) ? 'API Key 无效或已失效' : ('模型列表获取失败（HTTP ' + r.status + '）') };
    } else {
      const j = await r.json();
      const models = (Array.isArray(j.data) ? j.data : [])
        .map((x) => x && typeof x.id === 'string' ? x.id.trim() : '')
        .filter((x) => x.length > 0 && x.length <= 100);
      result = { ok: true, models: Array.from(new Set(models)), error: null };
    }
  } catch (e) { result = { ok: false, models: [], error: '模型服务暂不可用' }; }
  modelListCache.set(id, { at: Date.now(), result });
  if (modelListCache.size > 100) {
    const arr = Array.from(modelListCache.entries()).sort((a, b) => a[1].at - b[1].at);
    for (let i = 0; i < arr.length - 60; i++) modelListCache.delete(arr[i][0]);
  }
  return result;
}

/* ---------- 个人控制台 API Key 页右侧说明内容（系统后台可配置） ---------- */
const DEFAULT_KEY_HELP = {
  title: '关于 API Key',
  intro: 'API Key 用于让你的 DSH 实例调用 DeepSeek 模型。Key 会加密保存在本站，只注入到你自己的实例。',
  how: {
    title: '如何获取',
    items: [
      '登录 platform.deepseek.com',
      '左侧进入 API keys → 点击 创建 API key',
      '复制 sk- 开头的那串字符',
      '回到本页，粘贴并保存',
    ],
  },
  security: {
    title: '安全提示',
    items: [
      '不要与他人共享，也不要提交到 Git 仓库或公开的代码里。',
      '本站以 AES-256-GCM 加密保存，仅你本人与运维可读，页面不会回显完整明文。',
      '只注入你自己的实例，不会写入别人的实例。',
    ],
  },
  faq: {
    title: '常见问题',
    items: [
      { q: '保存后多久生效？', a: '实例会自动重启，几秒后生效，无需手动操作。', admin_a: '若当前处于「使用我自己的 Key」模式，保存后会重启你的管理员 DSH 生效；若使用默认的系统主 Key，则只保存备用，可随时在上方「模型服务」区域切换。' },
      { q: '删除后就失效了吗？', a: '不是。这里删除只是移除本站保存的副本；要让 Key 彻底失效，请到 DeepSeek 开放平台吊销。', admin_a: '' },
      { q: '什么是站长共享 Key？', a: '若管理员授权，你可以直接使用站长配置的 Key，无需自己填写；填入自己的 Key 后会覆盖它。', admin_a: '' },
    ],
  },
  links: [{ label: '前往 DeepSeek 开放平台 ↗', url: 'https://platform.deepseek.com/api_keys' }],
};
function cleanHelpText(v, max) {
  return String(v == null ? '' : v).replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().slice(0, max);
}
function normalizeKeyHelp(input, base) {
  const d = base || DEFAULT_KEY_HELP;
  const src = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {};
  const srcHow = (src.how && typeof src.how === 'object') ? src.how : {};
  const srcSec = (src.security && typeof src.security === 'object') ? src.security : {};
  const srcFaq = (src.faq && typeof src.faq === 'object') ? src.faq : {};
  function cleanLines(v, fallback) {
    if (!Array.isArray(v)) return fallback.map((x) => String(x));
    const out = [];
    for (const x of v) {
      if (out.length >= 30) break;
      if (typeof x !== 'string' && typeof x !== 'number') continue;
      const t = cleanHelpText(x, 500);
      if (!t) continue;
      for (const line of t.split('\n')) {
        const z = line.trim().slice(0, 300);
        if (z && out.length < 30) out.push(z);
      }
    }
    return out;
  }
  let faqItems;
  if (Array.isArray(srcFaq.items)) {
    faqItems = [];
    for (const it of srcFaq.items) {
      if (!it || typeof it !== 'object') continue;
      if (faqItems.length >= 30) break;
      const q = cleanHelpText(it.q, 120);
      const a = cleanHelpText(it.a, 1200);
      if (!q || !a) continue;
      faqItems.push({ q, a, admin_a: cleanHelpText(it.admin_a, 1200) });
    }
  } else {
    faqItems = d.faq.items.map((x) => ({ q: x.q, a: x.a, admin_a: x.admin_a || '' }));
  }
  const dLinks = Array.isArray(d.links) && d.links.length ? d.links : DEFAULT_KEY_HELP.links;
  let links = [];
  if (Array.isArray(src.links)) {
    for (const it of src.links) {
      if (links.length >= 20) break;
      if (!it || typeof it !== 'object') continue;
      const label = cleanHelpText(it.label, 100);
      const url = cleanHelpText(it.url, 500);
      if (!label || !/^https?:\/\/[^\s]+$/i.test(url)) continue;
      links.push({ label, url });
    }
  } else if (src.link && typeof src.link === 'object') {
    // 兼容旧版单链接配置：enabled=false 或无效旧链接则回落到默认链接（至少保留 1 个）
    const label = cleanHelpText(src.link.label, 100);
    const url = cleanHelpText(src.link.url, 500);
    if (src.link.enabled !== false && label && /^https?:\/\/[^\s]+$/i.test(url)) links.push({ label, url });
  }
  if (!links.length) links = dLinks.map((x) => ({ label: x.label, url: x.url }));
  return {
    title: cleanHelpText(src.title, 80) || d.title,
    intro: typeof src.intro === 'string' ? cleanHelpText(src.intro, 1200) : d.intro,
    how: { title: cleanHelpText(srcHow.title, 60) || d.how.title, items: cleanLines(srcHow.items, d.how.items) },
    security: { title: cleanHelpText(srcSec.title, 60) || d.security.title, items: cleanLines(srcSec.items, d.security.items) },
    faq: { title: cleanHelpText(srcFaq.title, 60) || d.faq.title, items: faqItems },
    links,
  };
}
function validateKeyHelpLinks(rawLinks) {
  if (!Array.isArray(rawLinks)) return '缺少底部链接列表';
  if (rawLinks.length < 1) return '底部链接至少保留 1 个';
  if (rawLinks.length > 20) return '底部链接最多 20 个';
  for (let i = 0; i < rawLinks.length; i++) {
    const it = rawLinks[i];
    if (!it || typeof it !== 'object') return '第 ' + (i + 1) + ' 个底部链接格式不正确';
    if (!cleanHelpText(it.label, 100)) return '第 ' + (i + 1) + ' 个底部链接缺少文字';
    if (!/^https?:\/\/[^\s]+$/i.test(cleanHelpText(it.url, 500))) return '第 ' + (i + 1) + ' 个底部链接地址必须以 http:// 或 https:// 开头';
  }
  return null;
}
async function getKeyHelpConfig() {
  try {
    const r = await pool.query("SELECT value, updated_at FROM app_settings WHERE key='console_key_help'");
    if (!r.rowCount) return { config: normalizeKeyHelp(null), updated_at: null };
    let raw = null;
    try { raw = JSON.parse(r.rows[0].value); } catch (e) {}
    return { config: normalizeKeyHelp(raw), updated_at: r.rows[0].updated_at };
  } catch (e) {
    return { config: normalizeKeyHelp(null), updated_at: null };
  }
}
async function setKeyHelpConfig(raw) {
  const cfg = normalizeKeyHelp(raw);
  await pool.query("INSERT INTO app_settings(key,value,updated_at) VALUES('console_key_help',$1,now()) ON CONFLICT(key) DO UPDATE SET value=$1, updated_at=now()", [JSON.stringify(cfg)]);
  return cfg;
}
function resolveKeyHelpForUser(cfg, isAdmin) {
  const c = cfg || normalizeKeyHelp(null);
  return {
    title: c.title,
    intro: c.intro,
    how: c.how,
    security: c.security,
    faq: { title: c.faq.title, items: c.faq.items.map((x) => ({ q: x.q, a: (isAdmin && x.admin_a) ? x.admin_a : x.a })) },
    links: c.links,
  };
}

/* 非管理员自己的 key 才查余额；站长 key 不查也不返回余额 */
const balanceCache = new Map();   // sha256(key) 前 24 位 -> { at, result }
async function ownKeyBalance(key) {
  const id = crypto.createHash('sha256').update(String(key)).digest('hex').slice(0, 24);
  const now = Date.now();
  const c = balanceCache.get(id);
  if (c && now - c.at < 60000) return c.result;
  let result;
  try {
    const r = await fetch('https://api.deepseek.com/user/balance', {
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + key, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) {
      result = { ok: false, error: (r.status === 401 || r.status === 403) ? 'API Key 无效或已失效' : ('余额查询失败（HTTP ' + r.status + '）') };
    } else {
      const j = await r.json();
      const items = Array.isArray(j.balance_infos) ? j.balance_infos.filter((x) => x && typeof x.currency === 'string').map((x) => ({
        currency: x.currency, total: String(x.total_balance == null ? '0' : x.total_balance),
        granted: String(x.granted_balance == null ? '0' : x.granted_balance),
        topped_up: String(x.topped_up_balance == null ? '0' : x.topped_up_balance),
      })) : [];
      result = { ok: true, available: !!j.is_available, items };
    }
  } catch (e) {
    result = { ok: false, error: '余额服务暂不可用' };
  }
  balanceCache.set(id, { at: now, result });
  if (balanceCache.size > 200) {
    const entries = Array.from(balanceCache.entries()).sort((a, b) => a[1].at - b[1].at);
    for (let i = 0; i < entries.length - 100; i++) balanceCache.delete(entries[i][0]);
  }
  return result;
}
/* ---------- 管理员 Key 来源只读识别（P0，仅掩码 + 不可逆指纹，不返回明文） ---------- */
let __yamlParser;
try { __yamlParser = require('/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/yaml'); } catch (e) { __yamlParser = null; }
function keyFingerprint(k) {
  return crypto.createHash('sha256').update(String(k)).digest('hex').slice(0, 12);
}
function keySourceInfo(k, maskedOverride) {
  if (!k) return { configured: false, masked: null, fingerprint: null, length: 0 };
  return { configured: true, masked: maskedOverride || maskKey(String(k)), fingerprint: keyFingerprint(k), length: String(k).length };
}
function readDshStoredKey(homeDir) {
  const file = path.join(homeDir || '/home/dsh', '.dsh', '.credentials.yaml');
  try {
    const txt = fs.readFileSync(file, 'utf8');
    let value = null;
    if (__yamlParser && typeof __yamlParser.parse === 'function') {
      const doc = __yamlParser.parse(txt);
      if (doc && doc.refs && typeof doc.refs.DEEPSEEK_API_KEY === 'string') value = doc.refs.DEEPSEEK_API_KEY;
    } else {
      const m = txt.match(/^\s{2}DEEPSEEK_API_KEY:\s*['"]?([^'"\s]+)['"]?\s*$/m);
      if (m) value = m[1];
    }
    value = value ? String(value).trim() : '';
    return { value: value || null, file: file };
  } catch (e) { return { value: null, file: file }; }
}
function readDshWebEnvKey() {
  try {
    const pid = sh('systemctl show -p MainPID --value dsh-web', '', 2000).trim();
    if (!pid || pid === '0') return null;
    const raw = fs.readFileSync('/proc/' + pid + '/environ', 'utf8');
    for (const item of raw.split('\0')) {
      if (item.indexOf('DEEPSEEK_API_KEY=') === 0) {
        const v = item.slice('DEEPSEEK_API_KEY='.length).trim();
        if (v) return v;
      }
    }
  } catch (e) {}
  return null;
}
async function getAdminKeyMode() {
  try {
    const r = await pool.query("SELECT value FROM app_settings WHERE key='admin_key_mode'");
    return (r.rows[0] && r.rows[0].value === 'own') ? 'own' : 'system';
  } catch (e) { return 'system'; }
}
async function setAdminKeyMode(mode) {
  await pool.query(
    "INSERT INTO app_settings(key,value,updated_at) VALUES('admin_key_mode',$1,now()) ON CONFLICT(key) DO UPDATE SET value=$1, updated_at=now()",
    [mode === 'own' ? 'own' : 'system']);
}
async function validateDeepSeekKey(key) {
  try {
    const r = await fetch('https://api.deepseek.com/models', {
      headers: { 'Authorization': 'Bearer ' + key, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (r.ok) return { ok: true };
    if (r.status === 401 || r.status === 403) return { ok: false, error: '该 Key 未通过 DeepSeek 校验（无效或已失效）' };
    return { ok: false, error: 'DeepSeek 校验失败（HTTP ' + r.status + '），请稍后重试' };
  } catch (e) { return { ok: false, error: '无法连接 DeepSeek 进行 Key 校验，请稍后重试' }; }
}
async function waitAdminDshKeyApplied(expectedFp, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 30000)) {
    const cur = readDshWebEnvKey();
    // 新进程环境已换到目标 Key，且 3080 监听已恢复，才认为切换完成
    if (cur && keyFingerprint(cur) === expectedFp && portAlive(3080)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
/* 把管理员 dsh-web 的生效 Key 写入 root 0600 环境文件 /etc/dsh/keys/dsh.env，并重启 dsh-web 使环境变量生效。
 * 注意 DSH credentials-local 优先级：凭据文件 refs > 进程环境变量；因此 .credentials.yaml 中不能保留 DEEPSEEK_API_KEY ref（迁移时已清除）。 */
async function applyAdminDshKey(mode) {
  const effMode = mode === 'own' ? 'own' : 'system';
  let key = null;
  if (effMode === 'own') {
    const own = await ownKey(ADMIN_EMAIL);
    if (!own) { const err = new Error('请先在控制台「我的 API Key」保存自己的 Key'); err.status = 400; throw err; }
    key = own;
  } else {
    key = ownerKey();
    if (!key) { const err = new Error('系统主 Key 未配置（/etc/dsh/master.key）'); err.status = 500; throw err; }
  }
  if (!writeKeyEnv('dsh', key)) { const err = new Error('写入管理员 Key 环境文件失败'); err.status = 500; throw err; }
  await setAdminKeyMode(effMode);
  try { exec('systemctl restart dsh-web', () => {}); } catch (e) {}
  const fp = keyFingerprint(key);
  const applied = await waitAdminDshKeyApplied(fp, 30000);
  return { mode: effMode, source: effMode, masked: maskKey(key), fingerprint: fp, applied };
}

function execP(cmd, timeoutMs) {
  return new Promise((resolve) => {
    try { exec(cmd, { timeout: timeoutMs || 20000 }, (err) => resolve(!err)); } catch (e) { resolve(false); }
  });
}
function writeMasterKeyFile(newKey) {
  const f = '/etc/dsh/master.key';
  if (newKey) {
    const tmp = f + '.tmp-' + process.pid;
    try {
      fs.writeFileSync(tmp, String(newKey).trim() + '\n', { mode: 0o600 });
      fs.chmodSync(tmp, 0o600);
      try { fs.chownSync(tmp, 0, 0); } catch (e) {}
      fs.renameSync(tmp, f);
    } catch (e) { try { fs.unlinkSync(tmp); } catch (e2) {} throw e; }
  } else {
    try { fs.unlinkSync(f); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
}
async function markSystemKeyChanged(fp) {
  const at = new Date().toISOString();
  try {
    await pool.query("INSERT INTO app_settings(key,value,updated_at) VALUES('system_key_updated_at',$1,now()) ON CONFLICT(key) DO UPDATE SET value=$1, updated_at=now()", [at]);
    await pool.query("INSERT INTO app_settings(key,value,updated_at) VALUES('system_key_fingerprint',$1,now()) ON CONFLICT(key) DO UPDATE SET value=$1, updated_at=now()", [fp || '']);
  } catch (e) {}
}
async function waitAdminDshEnvCleared(timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 30000)) {
    const cur = readDshWebEnvKey();
    if (!cur && portAlive(3080)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
/* 扫描用户/管理员的 DSH 凭据文件，只移除值等于 oldKey 的 refs.DEEPSEEK_API_KEY，避免本地文件继续持有旧的系统主 Key */
function scrubOldMasterFromCredentials(oldKey, homes) {
  const scrubbed = [];
  if (!oldKey || !__yamlParser || typeof __yamlParser.parseDocument !== 'function') return scrubbed;
  for (const u of homes) {
    const home = u === 'dsh' ? '/home/dsh' : '/home/' + u;
    const f = home + '/.dsh/.credentials.yaml';
    try {
      if (!fs.existsSync(f)) continue;
      const txt = fs.readFileSync(f, 'utf8');
      if (!txt.includes('DEEPSEEK_API_KEY')) continue;
      const doc = __yamlParser.parseDocument(txt);
      if (doc.errors && doc.errors.length) continue;
      if (doc.getIn(['refs', 'DEEPSEEK_API_KEY']) !== oldKey) continue;
      doc.deleteIn(['refs', 'DEEPSEEK_API_KEY']);
      let refs = doc.get('refs', true);
      if (!refs || (refs.items && refs.items.length === 0)) doc.set('refs', doc.createNode({}));
      const out = doc.toString({ lineWidth: 0 });
      const back = __yamlParser.parse(out);
      if (back && back.refs && Object.keys(back.refs).length) continue;
      const st = fs.statSync(f);
      const tmp = f + '.tmp-' + process.pid;
      fs.writeFileSync(tmp, out, { mode: st.mode });
      try { fs.chmodSync(tmp, st.mode); fs.chownSync(tmp, st.uid, st.gid); } catch (e) {}
      fs.renameSync(tmp, f);
      scrubbed.push(u);
    } catch (e) {}
  }
  return scrubbed;
}
/* 清理用户在 DSH 原生「模型」页写入的 refs.DEEPSEEK_API_KEY，确保统一受控 env 生效；保存其他浏览器会话记录 */
function scrubManagedCredentialOverride(unixUser) {
  try {
    if (!__yamlParser || typeof __yamlParser.parseDocument !== 'function') return false;
    const home = unixUser === 'dsh' ? '/home/dsh' : '/home/' + unixUser;
    const f = home + '/.dsh/.credentials.yaml';
    if (!fs.existsSync(f)) return false;
    const txt = fs.readFileSync(f, 'utf8');
    if (!txt.includes('DEEPSEEK_API_KEY')) return false;
    const doc = __yamlParser.parseDocument(txt);
    if (doc.errors && doc.errors.length) return false;
    if (!doc.hasIn(['refs', 'DEEPSEEK_API_KEY'])) return false;
    doc.deleteIn(['refs', 'DEEPSEEK_API_KEY']);
    let refs = doc.get('refs', true);
    if (!refs || (refs.items && refs.items.length === 0)) doc.set('refs', doc.createNode({}));
    const out = doc.toString({ lineWidth: 0 });
    const back = __yamlParser.parse(out);
    if (back && back.refs && Object.keys(back.refs).length) return false;
    const st = fs.statSync(f);
    const tmp = f + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, out, { mode: st.mode });
    try { fs.chmodSync(tmp, st.mode); fs.chownSync(tmp, st.uid, st.gid); } catch (e) {}
    fs.renameSync(tmp, f);
    return true;
  } catch (e) { return false; }
}
/* 每 15 秒巡检所有已映射用户 + 管理员：DSH 原生页面写入的模型 Key 会被清除，并重启对应实例确保受控 env 立即生效 */
let credGuardBusy = false;
async function credentialGuardOnce() {
  if (credGuardBusy) return;
  credGuardBusy = true;
  try {
    const targets = [{ unit: 'dsh', email: ADMIN_EMAIL }];
    try {
      const lines = fs.readFileSync('/etc/dsh/users.map', 'utf8').trim().split('\n').filter(Boolean);
      const seen = new Set(['dsh']);
      for (const line of lines) {
        const [email, unit] = line.split(/\s+/);
        if (!email || !unit || unit === 'dsh' || !/^dsh_[a-z0-9]+$/i.test(unit) || seen.has(unit)) continue;
        seen.add(unit);
        targets.push({ unit, email });
      }
    } catch (e) {}
    for (const t of targets) {
      if (!scrubManagedCredentialOverride(t.unit)) continue;
      audit(t.email || 'system', 'security.cred_override_removed', '清理 DSH 内写入的 Key，统一配置生效', '127.0.0.1', 'dsh-auth-credential-guard');
      try {
        if (t.unit === 'dsh') exec('systemctl restart dsh-web', () => {});
        else if (runningInstanceUsers().includes(t.unit)) exec(`systemctl restart dsh-user@${t.unit}`, () => {});
      } catch (e) {}
    }
  } finally { credGuardBusy = false; }
}

async function systemKeyInfo() {
  const key = ownerKey();
  let updatedAt = null;
  try {
    const r = await pool.query("SELECT value FROM app_settings WHERE key='system_key_updated_at'");
    if (r.rows[0] && r.rows[0].value) updatedAt = r.rows[0].value;
  } catch (e) {}
  if (!updatedAt) { try { updatedAt = fs.statSync('/etc/dsh/master.key').mtime.toISOString(); } catch (e) {} }
  let ownerFallbackUsers = [];
  try {
    const r = await pool.query(
      `SELECT DISTINCT g.email FROM grants g
       WHERE g.capability='dsh.access' AND g.revoked_at IS NULL
         AND (g.expires_at IS NULL OR g.expires_at > now())
         AND g.allow_owner_key = true
         AND (NOT EXISTS (SELECT 1 FROM user_keys k WHERE k.email = g.email)
              OR EXISTS (SELECT 1 FROM user_key_modes m WHERE m.email = g.email AND m.mode = 'owner'))
       ORDER BY g.email`);
    ownerFallbackUsers = r.rows.map((x) => x.email);
  } catch (e) {}
  const mode = await getAdminKeyMode();
  let balance = null;
  if (key) {
    try { balance = await ownKeyBalance(key); } catch (e) { balance = { ok: false, error: '余额服务暂不可用' }; }
  }
  return {
    ok: true, configured: !!key,
    masked: key ? maskKey(key) : null, fingerprint: key ? keyFingerprint(key) : null,
    updated_at: updatedAt,
    admin_mode: mode, admin_uses_system_key: mode === 'system',
    owner_fallback_users: ownerFallbackUsers,
    balance,
  };
}

/* ---------- 本地 Anthropic 兼容模型代理（仅监听 127.0.0.1） ---------- */
function startRelayServer() {
  const relay = http.createServer(async (req, res) => {
    const reply = (status, obj) => {
      if (res.headersSent) { try { res.end(); } catch (e) {} return; }
      const body = JSON.stringify(obj);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
      res.end(body);
    };
    try {
      const h = req.headers || {};
      let token = '';
      if (typeof h['x-api-key'] === 'string') token = h['x-api-key'].trim();
      else if (typeof h.authorization === 'string' && /^Bearer\s+/i.test(h.authorization)) token = h.authorization.replace(/^Bearer\s+/i, '').trim();
      if (!token) return reply(401, { type: 'error', error: { type: 'authentication_error', message: 'missing relay token' } });
      const tr = await pool.query(
        `SELECT email FROM relay_tokens WHERE token_hash=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`,
        [relayTokenHash(token)]);
      if (!tr.rowCount) return reply(401, { type: 'error', error: { type: 'authentication_error', message: 'relay token revoked or invalid' } });
      const email = tr.rows[0].email;
      const g = await activeGrant(email);
      const own = await ownKey(email);
      const kmode = await getUserKeyMode(email);
      const master = ownerKey();
      const allowed = !!(g && g.allow_owner_key && master && (kmode === 'owner' || !own));
      if (!allowed) return reply(403, { type: 'error', error: { type: 'permission_error', message: 'shared key not authorized' } });
      let reqPath = req.url || '/';
      if (reqPath.includes('..') || !(reqPath.startsWith('/anthropic/') || reqPath === '/anthropic' || reqPath.startsWith('/models'))) {
        return reply(404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } });
      }
      const upstreamUrl = new URL(reqPath, RELAY_UPSTREAM);
      const headers = {};
      for (const [k, v] of Object.entries(h)) {
        if (v === undefined) continue;
        const lk = k.toLowerCase();
        if (lk === 'host' || lk === 'connection' || lk === 'proxy-connection' || lk === 'keep-alive' || lk === 'upgrade' || lk === 'transfer-encoding' || lk === 'expect' || lk === 'content-length') continue;
        if (lk === 'x-api-key' || lk === 'authorization') continue;
        headers[k] = v;
      }
      headers['x-api-key'] = master;
      if (h.authorization !== undefined) headers['authorization'] = 'Bearer ' + master;
      headers['host'] = upstreamUrl.host;
      if (h['content-length'] !== undefined) headers['content-length'] = h['content-length'];
      const up = https.request({ hostname: upstreamUrl.hostname, port: 443, path: upstreamUrl.pathname + upstreamUrl.search, method: req.method, headers }, (upRes) => {
        const rh = {};
        for (const [k, v] of Object.entries(upRes.headers)) {
          if (v === undefined) continue;
          const lk = k.toLowerCase();
          if (lk === 'connection' || lk === 'keep-alive' || lk === 'transfer-encoding' || lk === 'upgrade' || lk === 'proxy-connection') continue;
          rh[k] = v;
        }
        res.writeHead(upRes.statusCode || 502, rh);
        upRes.pipe(res);
        upRes.on('error', () => { try { res.destroy(); } catch (e) {} });
      });
      up.on('error', (e) => {
        if (!res.headersSent) reply(502, { type: 'error', error: { type: 'api_error', message: 'upstream model service unavailable' } });
        else { try { res.destroy(); } catch (e2) {} }
      });
      req.on('aborted', () => { try { up.destroy(); } catch (e) {} });
      res.on('close', () => { if (!res.writableEnded) { try { up.destroy(); } catch (e) {} } });
      req.pipe(up);
    } catch (e) {
      console.error('[relay]', e && e.message);
      reply(500, { type: 'error', error: { type: 'api_error', message: 'relay error' } });
    }
  });
  relay.on('clientError', (err, socket) => { try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch (e) {} });
  relay.listen(RELAY_PORT, '127.0.0.1', () => console.log(`[relay] model relay listening on 127.0.0.1:${RELAY_PORT} -> ${RELAY_UPSTREAM}`));
  relay.on('error', (e) => console.error('[relay] listen:', e.message));
  return relay;
}

/* 系统主 Key 轮换/停用后的全网传播：
 * 1) 管理员 DSH 处于 system 模式 → 重写 /etc/dsh/keys/dsh.env（或移除）并重启 dsh-web；
 * 2) 普通用户：自己有 Key 的保持自己的 Key；无自己 Key 且授权允许站长 Key 的写入新主 Key；
 *    任何 env 中残留旧主 Key 的实例改为其当前应生效的 Key，否则清空并停止实例；
 * 3) 清理所有用户（含管理员）DSH 凭据文件里值等于旧主 Key 的 refs；
 * 4) 所有仍持有旧主 Key 的运行中用户实例重启（或停用）以让旧 Key 从进程环境消失。 */
async function propagateMasterKeyChange(oldKey, newKey) {
  const result = { admin_restarted: false, admin_applied: null, users: [], scrubbed_credentials: [] };
  const mode = await getAdminKeyMode();
  let lines = [];
  try { lines = fs.readFileSync('/etc/dsh/users.map', 'utf8').trim().split('\n').filter(Boolean); } catch (e) {}
  const homes = Array.from(new Set(['dsh', ...lines.map((l) => l.split(/\s+/)[1]).filter(Boolean)]));
  const scrubbed = scrubOldMasterFromCredentials(oldKey, homes);
  result.scrubbed_credentials = scrubbed;
  const scrubbedSet = new Set(scrubbed);

  if (mode === 'system') {
    if (newKey) { writeKeyEnv('dsh', newKey); } else { dropKeyEnv('dsh'); }
    try { exec('systemctl restart dsh-web', () => {}); } catch (e) {}
    result.admin_restarted = true;
    if (newKey) result.admin_applied = await waitAdminDshKeyApplied(keyFingerprint(newKey), 30000);
    else result.admin_applied = await waitAdminDshEnvCleared(30000);
  } else if (scrubbedSet.has('dsh')) {
    // 管理员使用自己的 Key，但凭据文件里残留过旧系统主 Key → 重启以清除内存中的旧 Key
    try { exec('systemctl restart dsh-web', () => {}); } catch (e) {}
    result.admin_restarted = true;
  }

  for (const line of lines) {
    const parts = line.split(/\s+/);
    const email = parts[0], unixUser = parts[1], port = Number(parts[2]) || 0;
    if (!email || !unixUser || unixUser === 'dsh' || email === ADMIN_EMAIL) continue;
    const beforeKey = currentKeyEnv(unixUser), beforeBase = currentBaseEnv(unixUser);
    let synced;
    try { synced = await syncOrdinaryUserEnv(email, unixUser); } catch (e) { synced = { key: '', relay: false }; }
    const afterKey = currentKeyEnv(unixUser), afterBase = currentBaseEnv(unixUser);
    const envChanged = beforeKey !== afterKey || beforeBase !== afterBase;
    const hasKey = !!afterKey;
    if (!envChanged && !scrubbedSet.has(unixUser)) continue;
    const inst = { user: unixUser, port };
    const running = runningInstanceUsers().includes(unixUser) || (port && portAlive(port));
    let restarted = false, stopped = false;
    if (running) {
      if (hasKey) {
        restarted = await execP(`systemctl restart dsh-user@${unixUser}`, 20000);
        dshLastUse.set(email, Date.now());
      } else {
        stopped = await execP(`systemctl stop dsh-user@${unixUser}`, 15000);
      }
    }
    const action = envChanged ? (hasKey ? (synced && synced.relay ? 'relay_token' : 'own_key') : 'cleared') : 'restart_cleared_ref';
    result.users.push({ email, user: unixUser, action, restarted, stopped });
  }
  return result;
}

async function adminKeyReport() {
  const mode = await getAdminKeyMode();
  const systemKey = ownerKey();
  const dshStored = readDshStoredKey('/home/dsh');
  const envKey = readDshWebEnvKey();
  let consoleKey = null, consoleMasked = null, consoleUpdated = null;
  try { consoleKey = await ownKey(ADMIN_EMAIL); } catch (e) {}
  try {
    const kr = await pool.query('SELECT key_masked, updated_at FROM user_keys WHERE email=$1', [ADMIN_EMAIL]);
    if (kr.rowCount) { consoleMasked = kr.rows[0].key_masked || null; consoleUpdated = kr.rows[0].updated_at || null; }
  } catch (e) {}
  const sysI = keySourceInfo(systemKey);
  const dshI = keySourceInfo(dshStored.value);
  dshI.path = dshStored.file;
  const envI = keySourceInfo(envKey);
  envI.scope = 'dsh-web 进程环境（/etc/dsh/keys/dsh.env）';
  const conI = keySourceInfo(consoleKey, consoleMasked);
  conI.updated_at = consoleUpdated || null;
  // DeepSeek provider's credentials-local precedence: stored refs (file) > inherited process env > .env fallbacks
  let effective = null;
  if (dshI.configured) {
    effective = { id: 'dsh_credentials_override', origin: 'self', origin_label: '自建（DSH 内凭据文件，覆盖受控配置）', short_label: 'DSH 内自建（覆盖）', masked: dshI.masked, fingerprint: dshI.fingerprint };
  } else if (envI.configured) {
    const matchesSystem = sysI.configured && envI.fingerprint === sysI.fingerprint;
    const matchesConsole = conI.configured && envI.fingerprint === conI.fingerprint;
    if (matchesSystem) {
      effective = { id: 'system', origin: 'system', origin_label: '系统配置（系统主 Key）', short_label: '系统主 Key', masked: envI.masked, fingerprint: envI.fingerprint };
    } else if (matchesConsole) {
      effective = { id: 'own', origin: 'self', origin_label: '自建（管理员自己的 Key）', short_label: '管理员自己的 Key', masked: envI.masked, fingerprint: envI.fingerprint };
    } else {
      effective = { id: 'env_unknown', origin: 'self', origin_label: '受控环境变量（未知 Key）', short_label: '环境变量 Key', masked: envI.masked, fingerprint: envI.fingerprint };
    }
  }
  let consoleStatus = 'none';
  if (conI.configured) {
    if (!effective) consoleStatus = 'not_effective';
    else if (effective.fingerprint === conI.fingerprint) consoleStatus = 'in_sync';
    else if (mode === 'system') consoleStatus = 'saved_not_active';
    else consoleStatus = 'mismatch';
  }
  let systemStatus = 'none';
  if (sysI.configured) systemStatus = effective ? (effective.fingerprint === sysI.fingerprint ? 'in_use' : 'not_used') : 'not_used';
  const warnings = [];
  if (!effective) warnings.push('未检测到管理员 DSH 当前生效的 DeepSeek API Key');
  if (dshI.configured) warnings.push('DSH 内凭据文件（.dsh/.credentials.yaml）写入了 DEEPSEEK_API_KEY，会覆盖受控配置；请在控制台「我的 API Key」重新应用模式或移除 DSH 内的 Key');
  if (mode === 'system' && effective && effective.fingerprint !== sysI.fingerprint) warnings.push('当前模式为系统主 Key，但管理员 DSH 实际生效的不是系统主 Key');
  if (mode === 'own' && effective && (!conI.configured || effective.fingerprint !== conI.fingerprint)) warnings.push('当前模式为管理员自己的 Key，但实际生效的与控制台「我的 API Key」保存的不一致');
  if (mode === 'own' && !conI.configured) warnings.push('当前模式为管理员自己的 Key，但控制台尚未保存自己的 Key');
  return {
    ok: true, checked_at: new Date().toISOString(), mode,
    effective, sources: { system: sysI, dsh_credentials: dshI, env: envI, console: conI },
    console_status: consoleStatus, system_status: systemStatus, warnings,
  };
}

function writeKeyEnv(unixUser, key, baseURL) {
  try {
    fs.mkdirSync('/etc/dsh/keys', { recursive: true, mode: 0o700 });
    const f = '/etc/dsh/keys/' + unixUser + '.env';
    let txt = 'DEEPSEEK_API_KEY=' + key + '\n';
    if (baseURL) txt += 'DEEPSEEK_BASE_URL=' + baseURL + '\n';
    fs.writeFileSync(f, txt, { mode: 0o600 });
    exec('chown root:root ' + f + ' && chmod 600 ' + f, () => {});
    return true;
  } catch (e) { return false; }
}
function dropKeyEnv(unixUser) {
  try { fs.unlinkSync('/etc/dsh/keys/' + unixUser + '.env'); } catch (e) {}
}

/* ---------- 每用户实例 ---------- */
function dshInstance(email) {
  try {
    const lines = fs.readFileSync('/etc/dsh/users.map', 'utf8').trim().split('\n');
    for (const line of lines) {
      const [e, u, p] = line.split(/\s+/);
      if (e === email) return { user: u, port: Number(p) };
    }
  } catch (e) {}
  return null;
}
const dshLastUse = new Map();               // email -> 上次访问时间
const dshProvisioning = new Map();         // email -> 上次触发 provision 的时间，防止开通中并发重复开通
const MAX_INSTANCES = Number(process.env.DSH_MAX_INSTANCES || 2);
const IDLE_MS = Number(process.env.DSH_IDLE_MS || 60 * 60 * 1000);   // 空闲 60 分钟才回收

function runningInstanceUsers() {
  const out = sh(`systemctl list-units --type=service --state=running 'dsh-user@*' --no-legend 2>/dev/null`, '', 4000);
  const users = [];
  out.split('\n').forEach((line) => {
    const m = line.match(/dsh-user@([^\s]+)\.service/);
    if (m) users.push(m[1]);
  });
  return users;
}
function emailOfUnixUser(unixUser) {
  try {
    const lines = fs.readFileSync('/etc/dsh/users.map', 'utf8').trim().split('\n');
    for (const line of lines) {
      const [e, u] = line.split(/\s+/);
      if (u === unixUser) return e;
    }
  } catch (e) {}
  return null;
}
function unixNameForEmail(email) {
  return 'dsh_' + crypto.createHash('sha1').update(String(email)).digest('hex').slice(0, 8);
}
function currentKeyEnv(unixUser) {
  try {
    const txt = fs.readFileSync('/etc/dsh/keys/' + unixUser + '.env', 'utf8');
    const m = txt.match(/^DEEPSEEK_API_KEY=(.*)$/m);
    return m ? m[1] : '';
  } catch (e) { return ''; }
}
function currentBaseEnv(unixUser) {
  try {
    const txt = fs.readFileSync('/etc/dsh/keys/' + unixUser + '.env', 'utf8');
    const m = txt.match(/^DEEPSEEK_BASE_URL=(.*)$/m);
    return m ? m[1].trim() : '';
  } catch (e) { return ''; }
}

/* ---------- 站长共享 Key 模型代理：普通用户实例只拿内部令牌，不拿主 Key ---------- */
let relaySecretCache = null;
function relaySecret() {
  if (relaySecretCache) return relaySecretCache;
  const f = '/etc/dsh/relay.key';
  try {
    let v = fs.readFileSync(f, 'utf8').trim();
    if (!/^[0-9a-f]{64}$/.test(v)) throw new Error('bad relay key');
    relaySecretCache = v;
  } catch (e) {
    const v = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync('/etc/dsh', { recursive: true, mode: 0o755 });
    fs.writeFileSync(f, v + '\n', { mode: 0o600 });
    try { fs.chownSync(f, 0, 0); } catch (e2) {}
    relaySecretCache = v;
  }
  return relaySecretCache;
}
function relayTokenFor(email) {
  return 'sk-dxw-relay-' + crypto.createHmac('sha256', relaySecret()).update('dsh-relay:' + email).digest('hex');
}
function relayTokenHash(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}
async function ensureRelayToken(email) {
  const token = relayTokenFor(email);
  await pool.query(
    `INSERT INTO relay_tokens(token_hash, email, revoked_at, expires_at) VALUES($1, $2, NULL, NULL)
     ON CONFLICT(token_hash) DO UPDATE SET email=EXCLUDED.email, revoked_at=NULL, expires_at=NULL`,
    [relayTokenHash(token), email]);
  return token;
}
async function revokeRelayToken(email) {
  try {
    const token = relayTokenFor(email);
    await pool.query('UPDATE relay_tokens SET revoked_at=now() WHERE token_hash=$1 OR (email=$2 AND revoked_at IS NULL)', [relayTokenHash(token), email]);
  } catch (e) {}
}
/* 普通用户实例 env：站长共享 Key -> 内部令牌 + 本地代理 BASE_URL；自己的 Key -> 原样直连 */
async function syncOrdinaryUserEnv(email, unixUser) {
  if (!unixUser || unixUser === 'dsh' || email === ADMIN_EMAIL) return { key: currentKeyEnv(unixUser), relay: false };
  let r = null;
  try { r = await resolveUserKey(email); } catch (e) { r = null; }
  if (!r || !r.key) {
    await revokeRelayToken(email);
    dropKeyEnv(unixUser);
    return { key: '', relay: false };
  }
  if (r.source === 'owner') {
    const token = await ensureRelayToken(email);
    if (currentKeyEnv(unixUser) !== token || currentBaseEnv(unixUser) !== RELAY_BASE_URL) writeKeyEnv(unixUser, token, RELAY_BASE_URL);
    return { key: token, relay: true };
  }
  await revokeRelayToken(email);
  if (currentKeyEnv(unixUser) !== r.key || currentBaseEnv(unixUser)) writeKeyEnv(unixUser, r.key);
  return { key: r.key, relay: false };
}
/* 把实例的 key env 同步为当前 Key 模式对应的 Key；grant 由 provision 统一起动，tab 开关时仅在变化且实例在跑时重启一次 */
async function syncInstanceKey(email, allowOwner, restartIfChanged) {
  const u = unixNameForEmail(email);
  const beforeKey = currentKeyEnv(u), beforeBase = currentBaseEnv(u);
  const res = await syncOrdinaryUserEnv(email, u);
  const changed = beforeKey !== currentKeyEnv(u) || beforeBase !== currentBaseEnv(u);
  if (changed && restartIfChanged) {
    const inst = dshInstance(email);
    if (inst && inst.port !== 3080 && runningInstanceUsers().includes(inst.user)) {
      dshLastUse.set(email, Date.now());
      try { exec(`systemctl restart dsh-user@${inst.user}`, () => {}); } catch (e) {}
    }
  }
  return { changed, hasKey: !!currentKeyEnv(u), relay: !!res.relay };
}
function instanceRunning(inst) {
  if (!inst) return false;
  if (inst.port === 3080) return true;                       // 站长实例常驻
  return portAlive(inst.port) || runningInstanceUsers().includes(inst.user);
}

const tokenCache = new Map();   // port -> { token, at }
function dshToken(inst) {
  if (!inst) return null;
  const unit = inst.port === 3080 ? 'dsh-web' : `dsh-user@${inst.user}`;
  const startAt = sh(`systemctl show -p ActiveEnterTimestamp --value ${unit} 2>/dev/null`, '', 2000).trim();
  if (!startAt) return null;

  const c = tokenCache.get(inst.port);
  if (c && c.startAt === startAt && Date.now() - c.at < 30000) return c.token;

  // 关键：只认本次启动之后打印的 token，避免把上一次进程的旧 token 发出去（会 401 死循环）
  const since = startAt.replace(/^\w+\s+/, '').replace(/\s+[A-Z]{2,4}$/, '').trim();
  const cmd = inst.port === 3080
    ? `grep -o 'token=[A-Za-z0-9_-]*' /home/dsh/.dsh-web.log 2>/dev/null | tail -1`
    : `journalctl -u ${unit} --since "${since}" --no-pager 2>/dev/null | grep -o 'token=[A-Za-z0-9_-]*' | tail -1`;
  const out = sh(cmd, '', 8000);
  const token = out ? out.replace('token=', '').trim() || null : null;
  // 只缓存已就绪的 token；null 不缓存，否则启动期间会把「未就绪」缓存 30 秒，实例好了还要白等
  if (token) tokenCache.set(inst.port, { token, at: Date.now(), startAt });
  else tokenCache.delete(inst.port);
  return token;
}

function portAlive(port) {
  const out = sh(`ss -lntH 2>/dev/null | awk '{print $4}' | grep -c ":${port}$"`, '', 2000);
  return Number(out) > 0;
}
function ensureInstance(inst) {
  if (!inst || inst.port === 3080) return true;      // 站长实例常驻
  if (portAlive(inst.port)) return true;
  try { exec(`systemctl start dsh-user@${inst.user}`, () => {}); } catch (e) {}
  return false;
}

/* ---------- 授权 ---------- */
async function activeGrant(email) {
  const r = await pool.query(
    `SELECT * FROM grants
     WHERE email = $1 AND capability = 'dsh.access' AND revoked_at IS NULL
       AND (expires_at IS NULL OR expires_at > now())
     ORDER BY level DESC, id DESC LIMIT 1`, [email]);
  return r.rows[0] || null;
}
async function grantInfo(email) {
  const g = await activeGrant(email);
  if (!g) return { has: false };
  return {
    has: true, id: g.id, level: g.level,
    expires_at: g.expires_at,
    max_runs: g.max_runs,
    used_runs: g.used_runs,
    remaining: g.max_runs === null ? null : Math.max(0, g.max_runs - g.used_runs),
    granted_by: g.granted_by,
    allow_full_access: !!g.allow_full_access,
    full_access_expires_at: g.full_access_expires_at || null,
    full_access_active: fullAccessActiveOf(g),
  };
}

/* ---------- 普通用户完全权限授权（root 写状态文件，DSH Host 守卫每次工具调用前读取） ---------- */
const FULL_ACCESS_DIR = '/etc/dsh/full-access';
function fullAccessExpiryOf(g) {
  let t = null;
  for (const v of [g && g.full_access_expires_at, g && g.expires_at]) {
    if (!v) continue;
    const ms = new Date(v).getTime();
    if (!Number.isFinite(ms)) continue;
    if (t === null || ms < t) t = ms;
  }
  return t;
}
function fullAccessActiveOf(g) {
  if (!(g && g.allow_full_access)) return false;
  const t = fullAccessExpiryOf(g);
  return t === null || t > Date.now();
}
function ensureFullAccessDir() {
  try {
    fs.mkdirSync(FULL_ACCESS_DIR, { recursive: true, mode: 0o755 });
    fs.chmodSync(FULL_ACCESS_DIR, 0o755);
    const adminFile = path.join(FULL_ACCESS_DIR, 'dsh.json');
    const adminData = JSON.stringify({ version: 1, exempt: true, role: 'admin' }) + '\n';
    if (!fs.existsSync(adminFile) || fs.readFileSync(adminFile, 'utf8') !== adminData) {
      fs.writeFileSync(adminFile, adminData, { mode: 0o644 });
    }
    fs.chmodSync(adminFile, 0o644);
  } catch (e) { console.error('[full-access] ensure dir:', e.message); }
}
function fullAccessStateFile(email) {
  const inst = dshInstance(email);
  if (!inst || inst.port === 3080) return null;
  return path.join(FULL_ACCESS_DIR, inst.user + '.json');
}
function writeFullAccessState(email, expiresAt) {
  const f = fullAccessStateFile(email);
  if (!f) return;
  ensureFullAccessDir();
  const payload = JSON.stringify({ version: 1, email, allowed: true, expires_at: expiresAt ? new Date(expiresAt).toISOString() : null }) + '\n';
  fs.writeFileSync(f, payload, { mode: 0o644 });
  fs.chmodSync(f, 0o644);
}
function removeFullAccessState(email) {
  try { const f = fullAccessStateFile(email); if (f) fs.unlinkSync(f); } catch (e) {}
}
async function syncFullAccessState(email) {
  try {
    const g = await activeGrant(email);
    if (g && g.allow_full_access) {
      const exp = fullAccessExpiryOf(g);
      if (exp === null || exp > Date.now()) { writeFullAccessState(email, exp); return; }
    }
    removeFullAccessState(email);
  } catch (e) { console.error('[full-access] sync:', email, e.message); }
}
async function syncAllFullAccessStates() {
  ensureFullAccessDir();
  try {
    const rows = (await pool.query("SELECT email FROM users WHERE role <> 'admin'")).rows;
    for (const r of rows) await syncFullAccessState(r.email);
  } catch (e) { console.error('[full-access] sync all:', e.message); }
}

/* ---------- 实例资源调度（systemd cgroup：基线 + 临时加速自动回退） ---------- */
const RESOURCE_DEFAULTS = {
  admin: { memory_high_mb: 768, memory_max_mb: 1024, cpu_pct: 100, tasks_max: 512 },
};
function resourceTargetOf(key) {
  const k = String(key || '');
  if (k === 'admin') return { subject: 'admin', label: '管理员实例', unit: 'dsh-web', isAdmin: true };
  const email = k.toLowerCase();
  const inst = dshInstance(email);
  if (!inst || inst.port === 3080) return null;
  return { subject: email, label: email, unit: 'dsh-user@' + inst.user, isAdmin: false };
}
function parseMemMb(v) {
  const n = Number(v); if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n / 1048576);
}
function parseCpuPct(v) {
  const m = String(v || '').trim().match(/^([0-9.]+)(ms|s|us|ns)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const us = m[2] === 's' ? n * 1e6 : m[2] === 'ms' ? n * 1e3 : m[2] === 'us' ? n : n / 1e3;
  return Math.round(us / 10000);
}
function readUnitResources(unit) {
  try {
    const out = sh(`systemctl show -p MemoryHigh -p MemoryMax -p CPUQuotaPerSecUSec -p TasksMax ${unit}`, '', 3000);
    const map = {};
    for (const line of out.split('\n')) { const i = line.indexOf('='); if (i > 0) map[line.slice(0, i)] = line.slice(i + 1); }
    return {
      memory_high_mb: parseMemMb(map.MemoryHigh), memory_max_mb: parseMemMb(map.MemoryMax),
      cpu_pct: parseCpuPct(map.CPUQuotaPerSecUSec),
      tasks_max: Number.isFinite(Number(map.TasksMax)) && Number(map.TasksMax) > 0 ? Number(map.TasksMax) : null,
    };
  } catch (e) { return null; }
}
function normalizeResourceValues(body) {
  const mh = Number(body.memory_high_mb), mm = Number(body.memory_max_mb), cpu = Number(body.cpu_pct), tasks = Number(body.tasks_max);
  if (![mh, mm, cpu, tasks].every(Number.isFinite)) return { error: '资源参数必须是数字' };
  const v = { memory_high_mb: Math.round(mh), memory_max_mb: Math.round(mm), cpu_pct: Math.round(cpu), tasks_max: Math.round(tasks) };
  if (v.memory_max_mb < 128 || v.memory_max_mb > 4096) return { error: '内存上限需在 128–4096 MB 之间' };
  if (v.memory_high_mb < 64 || v.memory_high_mb > v.memory_max_mb) return { error: 'MemoryHigh 需在 64 MB 到 MemoryMax 之间' };
  if (v.cpu_pct < 10 || v.cpu_pct > 400) return { error: 'CPU 配额需在 10%–400% 之间' };
  if (v.tasks_max < 32 || v.tasks_max > 4096) return { error: '任务数上限需在 32–4096 之间' };
  return { values: v };
}
function resourceProps(v) { return `MemoryHigh=${v.memory_high_mb}M MemoryMax=${v.memory_max_mb}M CPUQuota=${v.cpu_pct}% TasksMax=${v.tasks_max}`; }
async function applyUnitResources(unit, v, persistBase) {
  if (persistBase) {
    try {
      const dir = `/etc/systemd/system/${unit}.service.d`;
      fs.mkdirSync(dir, { recursive: true, mode: 0o755 });
      const f = path.join(dir, 'zz-resource.conf');
      fs.writeFileSync(f, `# dsh-auth resource scheduler\n[Service]\nMemoryHigh=${v.memory_high_mb}M\nMemoryMax=${v.memory_max_mb}M\nCPUQuota=${v.cpu_pct}%\nTasksMax=${v.tasks_max}\n`, { mode: 0o644 });
      await execP('systemctl daemon-reload', 5000);
    } catch (e) { console.error('[resource] dropin:', e.message); }
  }
  return await execP(`systemctl set-property --runtime ${unit} ${resourceProps(v)}`, 6000);
}
function resourceDefaultOf(target) {
  // 默认配额 = systemd 单元基础值 + 开通脚本写入的等级 drop-in（不包含资源调度器自己的 zz-resource.conf）。
  if (target.isAdmin) return { ...RESOURCE_DEFAULTS.admin };
  let level = 2;
  try {
    const inst = String(target.unit || '').split('@')[1] || '';
    const n = Number(fs.readFileSync(`/home/${inst}/.dsh-level`, 'utf8').trim());
    if ([1, 2, 3].includes(n)) level = n;
  } catch (e) {}
  return { memory_high_mb: 420, memory_max_mb: level === 3 ? 1024 : 512, cpu_pct: 100, tasks_max: 256 };
}
async function resourceBaseOf(policy, target) {
  if (policy && policy.memory_max_mb != null) return { memory_high_mb: policy.memory_high_mb, memory_max_mb: policy.memory_max_mb, cpu_pct: policy.cpu_pct, tasks_max: policy.tasks_max };
  if (target.isAdmin) return { ...RESOURCE_DEFAULTS.admin };
  const cur = readUnitResources(target.unit);
  if (!cur || cur.memory_max_mb == null) return { memory_high_mb: 420, memory_max_mb: 512, cpu_pct: 100, tasks_max: 256 };
  return { memory_high_mb: cur.memory_high_mb ?? Math.max(64, Math.round(cur.memory_max_mb * 0.82)), memory_max_mb: cur.memory_max_mb, cpu_pct: cur.cpu_pct ?? 100, tasks_max: cur.tasks_max ?? 256 };
}
const resourceUsagePrev = new Map();
function readUnitUsage(unit) {
  try {
    const out = sh(`systemctl show -p MemoryCurrent -p CPUUsageNSec -p TasksCurrent -p ActiveState ${unit}`, '', 3000);
    const map = {};
    for (const line of out.split('\n')) { const i = line.indexOf('='); if (i > 0) map[line.slice(0, i)] = line.slice(i + 1).trim(); }
    const memRaw = Number(map.MemoryCurrent);
    const memory_mb = Number.isFinite(memRaw) && memRaw >= 0 ? Math.round(memRaw / 1048576 * 10) / 10 : null;
    const tasksRaw = Number(map.TasksCurrent);
    const tasks = Number.isFinite(tasksRaw) && tasksRaw >= 0 ? tasksRaw : null;
    let cpuRaw = Number(map.CPUUsageNSec);
    if (!Number.isFinite(cpuRaw)) {
      // 较旧 systemd 不提供 CPUUsageNSec，改读主进程 /proc/<pid>/stat 的 utime+stime（CLK_TCK=100）
      try {
        const pid = Number(sh(`systemctl show -p MainPID --value ${unit}`, '', 1000).trim());
        if (Number.isFinite(pid) && pid > 0) {
          const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
          const parts = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
          const ticks = Number(parts[11]) + Number(parts[12]);
          if (Number.isFinite(ticks)) cpuRaw = ticks * 1e7;
        }
      } catch (e) { cpuRaw = NaN; }
    }
    const now = Date.now();
    let cpu_pct = null;
    const prev = resourceUsagePrev.get(unit);
    if (Number.isFinite(cpuRaw) && prev && now > prev.at && cpuRaw >= prev.cpuNs) {
      cpu_pct = Math.round((cpuRaw - prev.cpuNs) / ((now - prev.at) * 1e6) * 10) / 10;
    }
    if (Number.isFinite(cpuRaw)) resourceUsagePrev.set(unit, { cpuNs: cpuRaw, at: now });
    return { memory_mb, cpu_pct, tasks, state: map.ActiveState || null, sampled_at: now };
  } catch (e) { return null; }
}
function hostResourceSnapshot() {
  let memTotal = 0, memAvail = 0;
  try {
    const txt = fs.readFileSync('/proc/meminfo', 'utf8');
    const mt = txt.match(/^MemTotal:\s+(\d+)\s+kB/m); const ma = txt.match(/^MemAvailable:\s+(\d+)\s+kB/m);
    if (mt) memTotal = Math.round(Number(mt[1]) / 1024); if (ma) memAvail = Math.round(Number(ma[1]) / 1024);
  } catch (e) {}
  let load1 = null;
  try { load1 = Number(fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0]); } catch (e) {}
  return { cpus: require('os').cpus().length, mem_total_mb: memTotal, mem_available_mb: memAvail, load1: Number.isFinite(load1) ? load1 : null };
}

async function restoreExpiredResourceBoosts() {
  const rows = (await pool.query('SELECT * FROM resource_policies WHERE boost_until IS NOT NULL AND boost_until <= now()')).rows;
  for (const p of rows) {
    try {
      const t = resourceTargetOf(p.subject);
      const base = { memory_high_mb: p.memory_high_mb, memory_max_mb: p.memory_max_mb, cpu_pct: p.cpu_pct, tasks_max: p.tasks_max };
      if (t) await applyUnitResources(t.unit, base, false);
      await pool.query('UPDATE resource_policies SET boost_memory_high_mb=NULL, boost_memory_max_mb=NULL, boost_cpu_pct=NULL, boost_tasks_max=NULL, boost_until=NULL, updated_at=now() WHERE subject=$1', [p.subject]);
      audit('dsh-auth', 'admin.resource_boost_end', `${p.subject} 临时加速到期，已恢复基线`, '127.0.0.1', 'resource-scheduler');
    } catch (e) { console.error('[resource] restore:', p.subject, e.message); }
  }
}

/* ---------- 服务健康 ---------- */
function shNum(s) { const n = Number(String(s).trim()); return Number.isFinite(n) ? n : null; }

function portMap() {
  const out = {};
  sh('ss -lntp 2>/dev/null', '').split('\n').forEach((line) => {
    const ps = line.match(/:(\d+)\s/);
    if (!ps) return;
    const pm = line.match(/\("([^"]+)"/);
    const proc = pm ? pm[1].replace(/^.*\//, '') : 'unknown';
    const port = Number(ps[1]);
    (out[proc] = out[proc] || []).push(port);
  });
  return out;
}

function sysdUnit(name) {
  const active = sh(`systemctl is-active ${name}`, 'unknown');
  const pid = shNum(sh(`systemctl show -p MainPID --value ${name}`, '0'));
  const secs = shNum(sh(`ps -o etimes= -p ${pid || 0}`, ''));
  const sinceRaw = secs ? new Date(Date.now() - secs * 1000).toISOString() : '';
  const restarts = shNum(sh(`systemctl show -p NRestarts --value ${name}`, '0')) || 0;
  let rss = null;
  if (pid) {
    const kb = shNum(sh(`ps -o rss= -p ${pid}`, ''));
    if (kb) rss = Math.round(kb / 1024);
  }
  return {
    ok: active === 'active',
    state: active,
    pid: pid || null,
    since: sinceRaw || null,
    restarts,
    rss,
  };
}

async function probe(url, host) {
  const flag = url.startsWith('https') ? '-sk' : '-s';
  const out = await shAsync(
    `curl ${flag} -o /dev/null -m 5 -w '%{http_code} %{time_total}' -H 'Host: ${host}' ${url}`, 7000);
  const [code, t] = out.split(' ');
  return { code: Number(code) || 0, ms: Math.round(Number(t) * 1000) || null };
}

const dshSeen = new Map();   // email -> 上次记录 DSH 访问的时间
const metricHistory = [];
function sampleMetrics() {
  try {
    const s = sysinfo();
    metricHistory.push({
      t: Date.now(),
      cpu: s.cpu,
      mem: s.memPct,
      disk: s.diskPct,
      load: Number(s.load.toFixed(2)),
    });
    while (metricHistory.length > 480) metricHistory.shift();  // 480 × 30s = 4 小时
  } catch (e) {}
}
let hardwareCache = null;
function getHardwareInfo() {
  if (hardwareCache) return hardwareCache;
  const hw = { cpu: {}, memory: {}, virtualization: {} };
  try {
    const ci = fs.readFileSync('/proc/cpuinfo', 'utf8');
    const mm = ci.match(/^model name\s*:\s*(.+)$/m);
    const vm = ci.match(/^vendor_id\s*:\s*(.+)$/m);
    const fm = ci.match(/^cpu MHz\s*:\s*([\d.]+)$/m);
    hw.cpu.model = mm ? mm[1].trim() : '未知处理器';
    hw.cpu.vendor = vm ? vm[1].trim() : '';
    hw.cpu.mhz = fm ? Math.round(Number(fm[1])) : null;
    hw.cpu.logical = require('os').cpus().length;
  } catch (e) {}
  try {
    const raw = sh('LC_ALL=C lscpu', '', 4000);
    const m = {};
    for (const line of raw.split('\n')) {
      const i = line.indexOf(':');
      if (i > 0) m[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
    const num = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
    hw.cpu.arch = m['Architecture'] || '';
    hw.cpu.sockets = num(m['Socket(s)'], 1);
    hw.cpu.cores_per_socket = num(m['Core(s) per socket'], hw.cpu.logical || 1);
    hw.cpu.threads_per_core = num(m['Thread(s) per core'], 1);
    hw.cpu.physical_cores = hw.cpu.sockets * hw.cpu.cores_per_socket;
    hw.cpu.hypervisor = m['Hypervisor vendor'] || '';
    if (!hw.cpu.model || hw.cpu.model === '未知处理器') hw.cpu.model = m['Model name'] || '未知处理器';
    if (!hw.cpu.vendor) hw.cpu.vendor = m['Vendor ID'] || '';
    hardwareCache = null;
  } catch (e) {}
  try {
    const raw = sh('LC_ALL=C dmidecode -t 17 2>/dev/null', '', 4000);
    const blocks = raw.split(/Memory Device\s*\n/).slice(1);
    const modules = [];
    let totalGb = 0;
    for (const b of blocks) {
      const x = {};
      for (const line of b.split('\n')) { const mm = line.match(/^\s*([^:]+):\s*(.*)$/); if (mm) x[mm[1].trim()] = mm[2].trim(); }
      const sizeTxt = x['Size'] || '';
      if (!sizeTxt || /No Module|Not Installed|0\s*MB/i.test(sizeTxt)) continue;
      const sm = sizeTxt.match(/([\d.]+)\s*(KB|MB|GB|TB)/i);
      let gb = 0;
      if (sm) { const v = Number(sm[1]); const u = sm[2].toUpperCase(); gb = u === 'TB' ? v * 1024 : u === 'GB' ? v : u === 'MB' ? v / 1024 : v / 1048576; }
      if (gb > 0) totalGb += gb;
      modules.push({
        size: sizeTxt, size_gb: gb ? Math.round(gb * 100) / 100 : null,
        locator: x['Locator'] || '', type: x['Type'] || '', type_detail: x['Type Detail'] || '',
        speed: x['Speed'] || '', configured_speed: x['Configured Memory Speed'] || '',
        manufacturer: x['Manufacturer'] || '', part_number: x['Part Number'] || '',
        rank: x['Rank'] || '', form_factor: x['Form Factor'] || '',
      });
    }
    if (modules.length) {
      hw.memory.modules = modules;
      hw.memory.count = modules.length;
      hw.memory.dmi_total_gb = totalGb || null;
      const first = modules[0];
      hw.memory.type = first.type || '';
      hw.memory.type_detail = first.type_detail || '';
      hw.memory.speed = first.speed || '';
      hw.memory.manufacturer = first.manufacturer || '';
      hw.memory.part_number = first.part_number || '';
      hw.memory.locator = first.locator || '';
      hw.memory.ddr = /DDR\s*\d+/i.test([first.type, first.type_detail].join(' ')) ? (first.type || '') : '';
    }
  } catch (e) {}
  try {
    const raw = sh('LC_ALL=C dmidecode -t 16 2>/dev/null', '', 4000);
    const em = raw.match(/Error Correction Type:\s*(.+)$/m);
    if (em) hw.memory.ecc = em[1].trim();
  } catch (e) {}
  try {
    const mi = fs.readFileSync('/proc/meminfo', 'utf8');
    const m = mi.match(/^MemTotal:\s+(\d+)\s+kB/m);
    if (m) hw.memory.total_mb = Math.round(Number(m[1]) / 1024);
  } catch (e) {}
  for (const f of ['sys_vendor', 'product_name', 'product_version', 'bios_vendor']) {
    try { hw.virtualization[f] = fs.readFileSync('/sys/class/dmi/id/' + f, 'utf8').trim(); } catch (e) {}
  }
  try {
    const raw = sh('LC_ALL=C lsblk -J -b -o NAME,KNAME,SIZE,ROTA,TYPE,TRAN,MODEL,VENDOR,MOUNTPOINT,SERIAL 2>/dev/null', '', 4000);
    const parsed = JSON.parse(raw);
    const fmtSize = (bytes) => {
      const n = Number(bytes);
      if (!Number.isFinite(n) || n <= 0) return '';
      if (n >= 1073741824) return (Math.round(n / 1073741824 * 10) / 10) + ' GB';
      return (Math.round(n / 1048576)) + ' MB';
    };
    const vendorName = (v) => {
      const x = String(v || '').trim();
      if (!x) return '';
      const l = x.toLowerCase();
      if (l.includes('1af4')) return 'VirtIO';
      if (l === '0x8086') return 'Intel';
      if (l === '0x15ad') return 'VMware';
      if (l === '0x1b36' || l === '0x1b36'.replace('0x','')) return 'QEMU';
      return x;
    };
    const disks = [];
    for (const d of parsed.blockdevices || []) {
      if (d.type !== 'disk') continue;
      const vendor = vendorName(d.vendor);
      let model = d.model ? String(d.model).trim() : '';
      const modelExposed = !!model;
      if (!model && vendor === 'VirtIO') model = 'VirtIO Block Device';
      if (!model) model = '未暴露';
      let bs = null;
      try { bs = Number(fs.readFileSync('/sys/block/' + d.name + '/queue/logical_block_size', 'utf8').trim()) || null; } catch (e) {}
      const parts = (d.children || []).filter((c) => c.type === 'part').map((c) => ({
        name: c.name, path: '/dev/' + (c.kname || c.name), mountpoint: c.mountpoint || '',
        size: fmtSize(c.size), size_gb: Math.round(Number(c.size) / 1073741824 * 10) / 10,
      }));
      disks.push({
        name: d.name, path: '/dev/' + (d.kname || d.name), model, model_exposed: modelExposed,
        vendor, tran: d.tran || (vendor === 'VirtIO' ? 'virtio' : ''), serial: d.serial || '',
        size: fmtSize(d.size), size_gb: Math.round(Number(d.size) / 1073741824 * 10) / 10,
        rotational_flag: d.rota === true || d.rota === 1 || d.rota === '1',
        block_size: bs, partitions: parts,
      });
    }
    hw.disk = { count: disks.length, disks, primary: disks.find((x) => x.partitions.some((p) => p.mountpoint === '/')) || disks[0] || null };
  } catch (e) {}
  hardwareCache = hw;
  return hw;
}
let networkCache = { at: 0, ttl: 0, data: null };
async function getNetworkInfo() {
  if (networkCache.data && Date.now() - networkCache.at < networkCache.ttl) return networkCache.data;
  const net = { interfaces: [], ipv6: {}, geo: null };
  try {
    const nis = require('os').networkInterfaces();
    const isV6 = (a) => a.family === 'IPv6' || a.family === 6;
    const isV4 = (a) => a.family === 'IPv4' || a.family === 4;
    const isGlobal6 = (addr) => !/^fe80:/i.test(addr) && addr !== '::1';
    for (const [name, addrs] of Object.entries(nis)) {
      if (name === 'lo' || !addrs || !addrs.length) continue;
      const v4 = addrs.filter(isV4), v6 = addrs.filter(isV6);
      const oper = sh(`cat /sys/class/net/${name}/operstate 2>/dev/null`, '', 500).trim() || '';
      net.interfaces.push({
        name, mac: (v4[0] || addrs[0] || {}).mac || '',
        ipv4: v4.map((a) => a.cidr || a.address), address4: v4[0] ? v4[0].address : null,
        cidr4: v4[0] ? v4[0].cidr || '' : '', netmask: v4[0] ? v4[0].netmask || '' : '',
        ipv6_global: v6.map((a) => a.address).filter(isGlobal6),
        ipv6_link_local: v6.map((a) => a.address).filter((a) => !isGlobal6(a)),
        oper,
      });
    }
    const routes = sh("LC_ALL=C ip -o route show default 2>/dev/null | awk '{print $5; exit}'", '', 1500).trim();
    const defName = routes.split('\n')[0] || '';
    net.main = net.interfaces.find((i) => i.name === defName)
      || net.interfaces.find((i) => !/^docker|^br-|^veth/i.test(i.name))
      || net.interfaces[0] || null;
    const global6 = Array.from(new Set(net.interfaces.flatMap((i) => i.ipv6_global)));
    const link6 = Array.from(new Set(net.interfaces.flatMap((i) => i.ipv6_link_local)));
    net.ipv6 = { public: global6.length > 0, global: global6, link_local: link6, note: global6.length ? '已配置公网 IPv6' : '未配置公网 IPv6（仅有链路本地地址 fe80::/10）' };
  } catch (e) {}
  const md = {};
  try {
    const keys = ['eipv4', 'public-ipv4', 'private-ipv4', 'region-id', 'zone-id', 'network-type', 'vpc-id', 'vswitch-id', 'instance-id', 'hostname'];
    for (const k of keys) {
      const t = sh(`curl -s -m 2 http://100.100.100.200/latest/meta-data/${k} 2>/dev/null`, '', 2500).trim();
      md[k] = /^[A-Za-z0-9_.:-]+$/.test(t) && t.length <= 128 ? t : '';
    }
  } catch (e) {}
  net.metadata = md;
  let pub = md.eipv4 || md['public-ipv4'] || '';
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(pub)) {
    try { const t = sh('curl -4 -s -m 3 https://api.ipify.org 2>/dev/null', '', 3500).trim(); if (/^\d{1,3}(\.\d{1,3}){3}$/.test(t)) pub = t; } catch (e) {}
  }
  net.public_ipv4 = pub || null;
  net.private_ipv4 = md['private-ipv4'] || (net.main ? net.main.address4 : null);
  if (pub) {
    try {
      const r = await fetch('http://ip-api.com/json/' + encodeURIComponent(pub) + '?lang=zh-CN&fields=status,country,countryCode,regionName,city,isp,org,as,asname,timezone,lat,lon,hosting,proxy,mobile,query', { signal: AbortSignal.timeout(3500) });
      const j = await r.json();
      if (j && j.status === 'success') {
        net.geo = {
          country: j.country || '', country_code: j.countryCode || '', region: j.regionName || '', city: j.city || '',
          isp: j.isp || '', org: j.org || '', as: j.as || '', asname: j.asname || '', timezone: j.timezone || '',
          lat: j.lat ?? null, lon: j.lon ?? null, hosting: !!j.hosting, proxy: !!j.proxy, mobile: !!j.mobile, query: j.query || pub,
          source: 'ip-api.com',
        };
      }
    } catch (e) {}
  }
  networkCache = { at: Date.now(), ttl: net.geo ? 6 * 3600 * 1000 : 10 * 60 * 1000, data: net };
  return net;
}
let healthCache = { at: 0, data: null };
let healthBusy = false;
async function health(force) {
  // 有数据就先返回；超过 5 秒则在后台刷新（stale-while-revalidate）
  if (!force && healthCache.data) {
    if (Date.now() - healthCache.at > 5000 && !healthBusy) {
      healthBusy = true;
      health(true).catch(() => {}).finally(() => { healthBusy = false; });
    }
    return healthCache.data;
  }
  const ports = portMap();
  const host = 'your-domain.example';

  const services = [
    { id: 'nginx', label: 'nginx', kind: 'systemd', ports: [80, 443], ...sysdUnit('nginx') },
    { id: 'dsh-auth', label: '账号服务', kind: 'systemd', ports: [8082], ...sysdUnit('dsh-auth') },
    { id: 'dsh-web', label: 'DSH 主服务', kind: 'systemd', ports: [3080], ...sysdUnit('dsh-web') },
    { id: 'dsh-entry', label: 'DSH 入口', kind: 'systemd', ports: [8081], ...sysdUnit('dsh-entry') },
    { id: 'docker', label: 'Docker', kind: 'systemd', ports: [], ...sysdUnit('docker') },
  ];

  // postgres 容器
  const pgStatus = sh("docker inspect -f '{{.State.Status}}' dsh-pg", 'missing', 4000);
  const pgStarted = sh("docker inspect -f '{{.State.StartedAt}}' dsh-pg", '', 4000);
  const pgImage = sh("docker inspect -f '{{.Config.Image}}' dsh-pg", '', 4000);
  const pgMem = sh("docker stats --no-stream --format '{{.MemUsage}}' dsh-pg", '', 6000);
  const pgVersion = sh("docker exec dsh-pg psql -U dsh -d dsh_auth -tAc 'show server_version'", '', 4000);
  services.push({
    id: 'postgres', label: 'PostgreSQL', kind: 'docker',
    ok: pgStatus === 'running', state: pgStatus, pid: null,
    since: pgStarted || null, restarts: null, rss: null,
    ports: [5432], detail: pgVersion ? 'v' + String(pgVersion).trim() : '',
    mem: pgMem || '', image: pgImage || '',
  });

  // 外发邮件
  const smtpOk = !!mailer;
  services.push({
    id: 'smtp', label: 'SMTP 外发', kind: 'external',
    ok: smtpOk, state: smtpOk ? 'connected' : 'unconfigured',
    detail: smtpCfg ? smtpCfg.user : '',
    ports: [465], pid: null, since: null, restarts: null, rss: null,
  });

  const [p1, p2, p3, p4] = await Promise.all([
    probe('https://127.0.0.1/', host),
    probe('https://127.0.0.1/login', host),
    probe('http://127.0.0.1:8082/_auth', host),
    probe('https://127.0.0.1/', 'dsh.your-domain.example'),
  ]);
  const probes = [
    { name: '门户 HTTPS', ...p1 },
    { name: '登录页', ...p2 },
    { name: '账号 API', ...p3 },
    { name: 'DSH 站点', ...p4 },
  ];

  // 一次 psql 调用拿全部数据库指标（原来 7 次 docker exec ≈ 7 秒）
  let db = {};
  try {
    const raw = sh("docker exec dsh-pg psql -U dsh -d dsh_auth -tAc \"select json_build_object("
      + "'version', current_setting('server_version'),"
      + "'size', pg_size_pretty(pg_database_size('dsh_auth')),"
      + "'conns', (select count(*) from pg_stat_activity),"
      + "'maxConns', current_setting('max_connections')::int,"
      + "'users', (select count(*) from users),"
      + "'audit', (select count(*) from audit),"
      + "'auditToday', (select count(*) from audit where created_at > date_trunc('day', now())),"
      + "'sessions', (select count(*) from sessions),"
      + "'tables', (select coalesce(json_agg(row_to_json(t)), '[]'::json) from (select relname as name, n_live_tup as rows, pg_size_pretty(pg_total_relation_size(relid)) as size from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 12) t))\"", '', 6000);
    if (raw) db = JSON.parse(raw);
  } catch (e) {}

  const memInfo = (() => {
    try {
      const mi = fs.readFileSync('/proc/meminfo', 'utf8');
      const g = (k) => Number((new RegExp(k + ':\\s+(\\d+)').exec(mi) || [])[1] || 0);
      const total = g('MemTotal'), avail = g('MemAvailable') || g('MemFree');
      return { total: Math.round(total / 1024), used: Math.round((total - avail) / 1024) };
    } catch (e) { return { total: 0, used: 0 }; }
  })();

  const payload = {
    host: sh('hostname', ''),
    kernel: sh('uname -r', ''),
    os: (sh("grep PRETTY_NAME /etc/os-release | cut -d'=' -f2", '') || '').replace(/"/g, ''),
    uptime: (() => {
      const up = require('os').uptime();
      const d = Math.floor(up / 86400), h = Math.floor((up % 86400) / 3600), m = Math.floor((up % 3600) / 60);
      return d > 0 ? `${d} 天 ${h} 时` : h > 0 ? `${h} 时 ${m} 分` : `${m} 分`;
    })(),
    load: require('os').loadavg().map((n) => Number(n.toFixed(2))),
    mem: memInfo,
    disk: (() => {
      const raw = sh("df -kP / | tail -1", '', 3000).split(/\s+/);
      const used = Number(raw[2]) * 1024;
      const total = Number(raw[3]) * 1024 + used;
      return {
        usedGb: +(used / 1073741824).toFixed(1),
        totalGb: +(total / 1073741824).toFixed(1),
        pct: total ? Math.round((used / total) * 100) : 0,
      };
    })(),
    services,
    probes,
    db,
    ports,
    hardware: getHardwareInfo(),
    network: await getNetworkInfo(),
    history: metricHistory.slice(-120),   // 最近 1 小时
  };
  healthCache = { at: Date.now(), data: payload };
  return payload;
}

/* ---------- DB ---------- */
async function initDb() {
  await pool.query(`ALTER TABLE audit ADD COLUMN IF NOT EXISTS ua text;
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen timestamptz DEFAULT now();`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      email       text PRIMARY KEY,
      role        text NOT NULL DEFAULT 'user',
      status      text NOT NULL DEFAULT 'pending',
      created_at  timestamptz NOT NULL DEFAULT now(),
      last_login  timestamptz,
      last_ip     text
    );
    CREATE TABLE IF NOT EXISTS otp (
      id          bigserial PRIMARY KEY,
      email       text NOT NULL,
      hash        text NOT NULL,
      exp         timestamptz NOT NULL,
      tries       int NOT NULL DEFAULT 0,
      used        boolean NOT NULL DEFAULT false,
      ip          text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS otp_email_idx ON otp (email, created_at DESC);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash  text PRIMARY KEY,
      email       text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      exp         timestamptz NOT NULL,
      ip          text,
      ua          text
    );
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS id bigserial;
    CREATE TABLE IF NOT EXISTS app_settings (
      key         text PRIMARY KEY,
      value       text NOT NULL,
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS model_prefs (
      email            text PRIMARY KEY,
      deepseek_enabled boolean NOT NULL DEFAULT true,
      updated_at       timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS user_key_modes (
      email       text PRIMARY KEY,
      mode        text NOT NULL DEFAULT 'own',
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS grants (
      id          bigserial PRIMARY KEY,
      email       text NOT NULL,
      capability  text NOT NULL DEFAULT 'dsh.access',
      level       int  NOT NULL DEFAULT 2,
      max_runs    int,
      used_runs   int  NOT NULL DEFAULT 0,
      expires_at  timestamptz,
      granted_by  text,
      revoked_at  timestamptz,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS grants_email_idx ON grants (email);
    CREATE TABLE IF NOT EXISTS grant_requests (
      id          bigserial PRIMARY KEY,
      email       text NOT NULL,
      capability  text NOT NULL DEFAULT 'dsh.access',
      reason      text,
      status      text NOT NULL DEFAULT 'pending',
      reviewed_by text,
      reviewed_at timestamptz,
      grant_id    bigint,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS user_keys (
      email        text PRIMARY KEY,
      key_cipher   text NOT NULL,
      key_masked   text NOT NULL,
      created_at   timestamptz NOT NULL DEFAULT now(),
      updated_at   timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE grants ADD COLUMN IF NOT EXISTS allow_owner_key boolean NOT NULL DEFAULT false;
    ALTER TABLE grants ADD COLUMN IF NOT EXISTS allow_full_access boolean NOT NULL DEFAULT false;
    ALTER TABLE grants ADD COLUMN IF NOT EXISTS full_access_expires_at timestamptz;
    ALTER TABLE grants ADD COLUMN IF NOT EXISTS active_until timestamptz;
    CREATE TABLE IF NOT EXISTS resource_policies (
      subject              text PRIMARY KEY,
      memory_high_mb       integer,
      memory_max_mb        integer,
      cpu_pct              integer,
      tasks_max            integer,
      boost_memory_high_mb integer,
      boost_memory_max_mb  integer,
      boost_cpu_pct        integer,
      boost_tasks_max      integer,
      boost_until          timestamptz,
      updated_at           timestamptz NOT NULL DEFAULT now(),
      updated_by           text
    );
    CREATE TABLE IF NOT EXISTS plugin_governance (
      scope       text PRIMARY KEY,
      tier        text NOT NULL DEFAULT 'inherit',
      updated_at  timestamptz NOT NULL DEFAULT now(),
      updated_by  text
    );
    CREATE TABLE IF NOT EXISTS plugin_whitelist (
      name        text PRIMARY KEY,
      added_at    timestamptz NOT NULL DEFAULT now(),
      added_by    text
    );
    CREATE TABLE IF NOT EXISTS relay_tokens (
      token_hash  text PRIMARY KEY,
      email       text NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      revoked_at  timestamptz,
      expires_at  timestamptz
    );
    CREATE INDEX IF NOT EXISTS relay_tokens_email ON relay_tokens(email);
    CREATE TABLE IF NOT EXISTS audit (
      id          bigserial PRIMARY KEY,
      actor       text,
      action      text NOT NULL,
      detail      text,
      ip          text,
      created_at  timestamptz NOT NULL DEFAULT now()
    );
  `);
  // 只有站主邮箱能是管理员：数据库级硬约束（不依赖应用层）
  const adminLit = ADMIN_EMAIL.replace(/'/g, "''");
  await pool.query(`DO $$ BEGIN
      ALTER TABLE users ADD CONSTRAINT only_owner_is_admin
        CHECK (role <> 'admin' OR email = '${adminLit}');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN check_violation THEN NULL;
    END $$;`);
  await pool.query(
    `INSERT INTO users (email, role, status) VALUES ($1,'admin','active')
     ON CONFLICT (email) DO UPDATE SET role='admin'`,
    [ADMIN_EMAIL]
  );
  // 兜底：任何历史/异常数据里非站主的管理员一律降级
  await pool.query(
    `UPDATE users SET role='user' WHERE role='admin' AND email <> $1`, [ADMIN_EMAIL]);
  pool.on('connect', (c) => { c.query("SET TIME ZONE 'Asia/Shanghai'").catch(() => {}); });
  await pool.query("ALTER DATABASE dsh_auth SET timezone TO 'Asia/Shanghai'").catch(() => {});
  await pool.query('DELETE FROM otp WHERE created_at < now() - interval \'1 day\'');
  await pool.query('DELETE FROM sessions WHERE exp < now()');
}
function audit(actor, action, detail, ip, ua) {
  try {
    pool.query('INSERT INTO audit (actor, action, detail, ip, ua) VALUES ($1,$2,$3,$4,$5)',
      [actor, action, detail, ip, ua || null]).catch(() => {});
  } catch (e) { /* 审计失败不影响主流程 */ }
}

/* ---------- 插件与连接器治理：全局模式 / 每用户档位 / 管理员白名单 ---------- */
const PLUGIN_POLICY_DIR = '/etc/dsh/plugin-policy';
const GOV_GLOBAL_SCOPE = '__global__';
const GOV_GLOBAL_TIERS = ['self', 'whitelist', 'locked'];
const GOV_USER_TIERS = ['inherit', 'self', 'whitelist', 'locked'];
const GOV_TIER_LABELS = {
  inherit: '跟随全局',
  self: '自主管理',
  whitelist: '白名单档',
  locked: '只读锁定档',
};
// 核心运行组件与安全守卫永远允许，避免白名单误操作把 DSH 本体或安全插件卸掉。
const GOV_ESSENTIAL = [
  '@dxw/dsh-models-settings',
  // Remote CUA providers are platform capabilities available to every user (each user binds only their own device).
  '@dxw/dsh-cua-remote',
  '@dxw/dsh-cua-linux',
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
];
function govIsEssential(name) { return GOV_ESSENTIAL.includes(name); }
// 管理员白名单的中文说明（覆盖当前内置/探针包；未知自定义包回退为通用说明）。
const GOV_PACKAGE_INFO = {
  '@deepseek-ai/dsh-base': { title: 'DSH 基础运行包', category: '基础组件', description: 'DSH 会话、工具调用与核心运行时；缺少它实例无法启动。' },
  '@deepseek-ai/dsh-web-app': { title: 'DSH Web 应用', category: '基础组件', description: '网页控制台、会话界面与核心侧栏，提供聊天、插件入口等基础页面。' },
  '@dxw/dsh-models-settings': { title: '模型配置只读守卫', category: '安全守卫', description: '把 DeepSeek 模型配置外部化并保持只读，账号只能使用管理员分配的密钥与模型设置。' },
  '@dxw/dsh-cua-remote': { title: '远程 CUA · Windows', category: '远程桌面', description: '让智能体通过绿色 Bridge 操作已配对的 Windows 10/11 电脑；每个账号可配对多台，当前设备在后台切换。' },
  '@dxw/dsh-cua-linux': { title: '远程 CUA · Linux X11', category: '远程桌面', description: '让智能体通过绿色 Bridge 操作已配对的 deepin/Linux X11 电脑；支持截图、键鼠输入与应用启动。' },
  'dshmarket': { title: '插件市场运行库', category: '插件与扩展', description: '插件市场功能依赖的安装、索引与页面组件；是否显示市场入口由「插件市场」bundle 控制。' },
  '@deepseek-ai/dsh-experimental-plugin-market-bundle': { title: '插件市场', category: '插件与扩展', description: '在插件页开启插件市场入口，可浏览、安装和更新社区插件。' },
  '@deepseek-ai/dsh-client-ui-connectors': { title: '连接器', category: '插件与扩展', description: '在插件页启用连接器和自定义 MCP 服务，接入外部工具与数据源。' },
  '@deepseek-ai/dsh-subagent-claude-code': { title: 'Claude Code 子智能体', category: '子智能体', description: '把单个任务委派给 Claude Code，并使用其原生认证与设置。' },
  '@deepseek-ai/dsh-subagent-codex': { title: 'Codex 子智能体', category: '子智能体', description: '把单个任务委派给 Codex，并使用其原生认证与设置。' },
  '@deepseek-ai/dsh-experimental-terminal-bundle': { title: '持久终端', category: '效率工具', description: '在侧栏打开持久终端，智能体可跨多次工具调用保留会话，用户也可接管输入。' },
  '@deepseek-ai/dsh-timeline': { title: '时间线', category: '效率工具', description: '在长程任务中维护待办事项与实时进度，替代普通待办工具。' },
  '@deepseek-ai/dsh-experimental-session-titles-bundle': { title: '随对话更新标题', category: '体验增强', description: '根据完整对话自动生成并更新会话标题，而不是只依据第一条消息。' },
  '@deepseek-ai/dsh-experimental-cot-translation-bundle': { title: '思考过程机器翻译', category: '体验增强', description: '把展开的思考过程翻译为设定语言，可切换查看原文。' },
  '@deepseek-ai/dsh-session-auto-resume': { title: '会话续跑', category: '效率工具', description: 'DSH 重启后自动继续此前仍在执行的会话；会产生新的模型调用。' },
  '@deepseek-ai/dsh-experimental-forge-bundle': { title: '变更请求与工作树', category: '开发协作', description: '集中查看 GitHub PR / GitLab MR、评审意见与代码差异，并用独立工作树隔离任务。' },
  '@deepseek-ai/dsh-experimental-voice-input-bundle': { title: '语音输入', category: '体验增强', description: '启用语音转写输入；可使用已登录账号的云端识别或本地 SenseVoice 模型。' },
};
const GOV_SKELETON_DIR = '/srv/dsh-skel/profiles/web';
const GOV_DSH_DIST_NM = '/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules';
function govReadJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (_) { return null; } }
function govPackageLocation(name) {
  const dist = path.join(GOV_DSH_DIST_NM, name, 'package.json');
  if (fs.existsSync(dist)) { const m = govReadJson(dist); if (m) return { manifest: m, root: 'dsh-dist', dir: path.dirname(dist) }; }
  const sk = path.join(GOV_SKELETON_DIR, 'node_modules', name, 'package.json');
  if (fs.existsSync(sk)) { const m = govReadJson(sk); if (m) return { manifest: m, root: 'skeleton', dir: path.dirname(sk) }; }
  return null;
}
function govSkeletonManifest() {
  const j = govReadJson(path.join(GOV_SKELETON_DIR, 'package.json')) || {};
  return {
    deps: (j.dependencies && typeof j.dependencies === 'object') ? j.dependencies : {},
    bundles: Array.isArray(j.dsh?.profile?.bundles) ? j.dsh.profile.bundles : [],
  };
}
function govPackageEnabledUsers(name) {
  let enabled = 0, total = 0;
  for (const m of govUsersMap()) {
    const info = cuaLinuxHome(m.user);
    if (!info) continue;
    const j = govReadJson(path.join(info.home, '.dsh', 'profiles', 'web', 'package.json'));
    if (!j) continue;
    total++;
    const b = Array.isArray(j.dsh?.profile?.bundles) ? j.dsh.profile.bundles : [];
    if (b.includes(name)) enabled++;
  }
  return { enabled, total };
}
function govPackageEnabledCounts() {
  const counts = {};
  let total = 0;
  for (const m of govUsersMap()) {
    const info = cuaLinuxHome(m.user);
    if (!info) continue;
    const j = govReadJson(path.join(info.home, '.dsh', 'profiles', 'web', 'package.json'));
    if (!j) continue;
    total++;
    const b = Array.isArray(j.dsh?.profile?.bundles) ? j.dsh.profile.bundles : [];
    for (const n of new Set(b)) counts[n] = (counts[n] || 0) + 1;
  }
  return { counts, total };
}
function govPackageMeta(name, countsInfo = null) {
  const hit = GOV_PACKAGE_INFO[name];
  const loc = govPackageLocation(name);
  const manifest = loc?.manifest || null;
  const sk = govSkeletonManifest();
  const spec = typeof sk.deps[name] === 'string' ? sk.deps[name] : null;
  let source;
  if (loc && loc.root === 'dsh-dist') source = { type: 'builtin', label: 'DSH 官方内置（随运行时提供）', path: loc.dir };
  else if (spec && spec.startsWith('link:')) source = { type: 'link', label: '本地链接（link）', spec, path: spec.slice(5) };
  else if (loc) source = { type: 'npm', label: 'npm 依赖', spec: spec || null, path: loc.dir };
  else source = { type: 'missing', label: '尚未全局安装', spec: spec || null, path: null };
  let repo = null;
  if (manifest && manifest.repository) repo = typeof manifest.repository === 'string' ? manifest.repository : (manifest.repository.url || null);
  const userCounts = countsInfo ? { enabled: countsInfo.counts[name] || 0, total: countsInfo.total } : govPackageEnabledUsers(name);
  const fallbackDesc = manifest && typeof manifest.description === 'string' ? manifest.description.trim() : '';
  return {
    name,
    title: hit?.title || name,
    category: hit?.category || '自定义包',
    description: hit?.description || fallbackDesc || '自定义安装的插件包；暂无内置说明，可在其 npm 页面或 package.json 查看详情。',
    manifestDescription: fallbackDesc || null,
    isBundle: !!(manifest && manifest.dsh && manifest.dsh.bundle),
    globalInstalled: !!loc,
    globalEnabled: sk.bundles.includes(name),
    globalCore: govIsEssential(name),
    userEnabled: userCounts.enabled,
    userTotal: userCounts.total,
    version: manifest?.version || null,
    license: manifest?.license || null,
    homepage: manifest?.homepage || null,
    repository: repo,
    author: manifest?.author ? (typeof manifest.author === 'string' ? manifest.author : manifest.author.name || null) : null,
    source,
  };
}
function govValidName(name) {
  return typeof name === 'string' && name.length >= 1 && name.length <= 214
    && /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(name)
    && !name.includes('..');
}
function govWriteOwnedJson(file, obj, uid, gid, mode, pretty = true) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = file + '.gov-' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, pretty ? 2 : 0) + '\n', { mode: mode || 0o600 });
  try { fs.chownSync(tmp, uid, gid); fs.chmodSync(tmp, mode || 0o600); } catch (_) {}
  fs.renameSync(tmp, file);
  try { fs.chownSync(file, uid, gid); fs.chmodSync(file, mode || 0o600); } catch (_) {}
}
function govRemoveFromUserHolds(home, uid, gid, name) {
  const hp = path.join(home, '.dsh', 'plugin-governance-holds.json');
  const h = govReadJson(hp);
  if (!h) return;
  let changed = false;
  if (Array.isArray(h.bundles) && h.bundles.includes(name)) { h.bundles = h.bundles.filter((x) => x !== name); changed = true; }
  if (h.deps && typeof h.deps === 'object' && Object.hasOwn(h.deps, name)) { delete h.deps[name]; changed = true; }
  if (!changed) return;
  const empty = Object.keys(h.deps || {}).length === 0 && (!Array.isArray(h.bundles) || h.bundles.length === 0);
  if (empty) { try { fs.unlinkSync(hp); } catch (_) {} }
  else govWriteOwnedJson(hp, { version: 1, deps: h.deps || {}, bundles: Array.isArray(h.bundles) ? h.bundles : [] }, uid, gid, 0o600);
}
function govGlobalSetBundle(name, enable) {
  const guard = '@dxw/dsh-models-settings';
  const skPath = path.join(GOV_SKELETON_DIR, 'package.json');
  const skJ = govReadJson(skPath);
  if (!skJ) throw new Error('无法读取 skeleton package.json');
  const skSt = fs.statSync(skPath);
  skJ.dsh = skJ.dsh || {}; skJ.dsh.profile = skJ.dsh.profile || {};
  const oldSk = Array.isArray(skJ.dsh.profile.bundles) ? skJ.dsh.profile.bundles : [];
  let nextSk = oldSk.filter((x) => x !== name && x !== guard);
  if (enable) nextSk.push(name);
  nextSk.push(guard);
  if (JSON.stringify(oldSk) !== JSON.stringify(nextSk)) {
    skJ.dsh.profile.bundles = nextSk;
    govWriteOwnedJson(skPath, skJ, skSt.uid, skSt.gid, skSt.mode & 0o777);
  }
  for (const m of govUsersMap()) {
    const info = cuaLinuxHome(m.user);
    if (!info) continue;
    const pd = path.join(info.home, '.dsh', 'profiles', 'web');
    const pkgPath = path.join(pd, 'package.json');
    const st = (() => { try { return fs.statSync(pd); } catch (_) { return null; } })();
    const j = govReadJson(pkgPath);
    if (!st || !j) continue;
    j.dsh = j.dsh || {}; j.dsh.profile = j.dsh.profile || {};
    const old = Array.isArray(j.dsh.profile.bundles) ? j.dsh.profile.bundles : [];
    let next = old.filter((x) => x !== name && x !== guard);
    if (enable) next.push(name);
    next.push(guard);
    if (JSON.stringify(old) !== JSON.stringify(next)) {
      j.dsh.profile.bundles = next;
      const mode = (() => { try { return fs.statSync(pkgPath).mode & 0o777; } catch (_) { return 0o600; } })();
      govWriteOwnedJson(pkgPath, j, st.uid, st.gid, mode);
    }
    if (!enable) govRemoveFromUserHolds(info.home, st.uid, st.gid, name);
  }
  return govRestartUsers(govUsersMap().map((m) => m.email));
}
function govGlobalInstallPackage(name) {
  const pnpm = fs.existsSync('/usr/local/bin/pnpm') ? '/usr/local/bin/pnpm' : 'pnpm';
  const sk = cp.spawnSync(pnpm, ['add', name], { cwd: GOV_SKELETON_DIR, timeout: 180000, encoding: 'utf8', env: Object.assign({}, process.env, { CI: '1' }) });
  const tail = (s) => String(s || '').trim().split('\n').slice(-4).join('\n').slice(-600);
  if (sk.status !== 0) throw new Error('全局安装失败：' + (tail(sk.stderr) || tail(sk.stdout) || 'pnpm 返回非零状态'));
  const warnings = [];
  const runuser = ['/usr/sbin/runuser', '/bin/runuser', '/usr/bin/runuser'].find((p) => fs.existsSync(p)) || 'runuser';
  for (const m of govUsersMap()) {
    const info = cuaLinuxHome(m.user);
    if (!info) continue;
    const dir = path.join(info.home, '.dsh', 'profiles', 'web');
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    const r = cp.spawnSync(runuser, ['-u', m.user, '--', 'env', 'HOME=' + info.home, 'PATH=/usr/local/bin:/usr/bin:/bin', pnpm, 'add', name], { cwd: dir, timeout: 180000, encoding: 'utf8' });
    if (r.status !== 0) warnings.push(m.user + ' 安装失败：' + (tail(r.stderr) || tail(r.stdout) || '非零状态'));
  }
  return { warnings };
}
function govUsersMap() {
  const out = [];
  const seen = new Set();
  try {
    const lines = fs.readFileSync('/etc/dsh/users.map', 'utf8').trim().split('\n').filter(Boolean);
    for (const line of lines) {
      const [email, user, port, level] = line.split(/\s+/);
      if (!email || !user || !/^dsh_[0-9a-f]{8}$/.test(user) || seen.has(email)) continue;
      seen.add(email);
      out.push({ email: email.toLowerCase(), user, port: Number(port) || 0, level: Number(level) || 2 });
    }
  } catch (e) {}
  return out;
}
function govBaselineWhitelist() {
  const names = new Set(GOV_ESSENTIAL);
  try {
    const j = JSON.parse(fs.readFileSync('/srv/dsh-skel/profiles/web/package.json', 'utf8'));
    for (const n of Object.keys(j.dependencies || {})) if (govValidName(n)) names.add(n);
    const b = (j.dsh && j.dsh.profile && Array.isArray(j.dsh.profile.bundles)) ? j.dsh.profile.bundles : [];
    for (const n of b) if (govValidName(n)) names.add(n);
  } catch (e) {}
  return [...names].sort();
}
function govProfileNames(homeDir, names) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(homeDir, '.dsh', 'profiles', 'web', 'package.json'), 'utf8'));
    for (const n of Object.keys(j.dependencies || {})) if (govValidName(n)) names.add(n);
    const b = (j.dsh && j.dsh.profile && Array.isArray(j.dsh.profile.bundles)) ? j.dsh.profile.bundles : [];
    for (const n of b) if (govValidName(n)) names.add(n);
  } catch (e) {}
}
async function initPluginGovernance() {
  await pool.query("INSERT INTO plugin_governance(scope,tier,updated_at,updated_by) VALUES($1,'self',now(),'system') ON CONFLICT(scope) DO NOTHING", [GOV_GLOBAL_SCOPE]);
  const cnt = Number((await pool.query('SELECT count(*)::int AS n FROM plugin_whitelist')).rows[0].n);
  if (cnt === 0) {
    const names = govBaselineWhitelist();
    for (const name of names) {
      await pool.query('INSERT INTO plugin_whitelist(name,added_by) VALUES($1,$2) ON CONFLICT(name) DO NOTHING', [name, 'system:baseline']);
    }
    console.log('[plugin-governance] seeded baseline whitelist: ' + names.length + ' packages');
  }
}
async function pluginGovSnapshot() {
  const rows = (await pool.query('SELECT scope,tier,updated_at,updated_by FROM plugin_governance')).rows;
  const g = rows.find((r) => r.scope === GOV_GLOBAL_SCOPE);
  const globalTier = g && GOV_GLOBAL_TIERS.includes(g.tier) ? g.tier : 'self';
  const overrides = new Map();
  for (const r of rows) {
    if (r.scope === GOV_GLOBAL_SCOPE) continue;
    overrides.set(r.scope, GOV_USER_TIERS.includes(r.tier) ? r.tier : 'inherit');
  }
  const whitelistRows = (await pool.query('SELECT name,added_at,added_by FROM plugin_whitelist ORDER BY name')).rows;
  const allowed = whitelistRows.map((r) => r.name).filter(govValidName);
  return { globalTier, overrides, whitelistRows, allowed, allowedSet: new Set(allowed) };
}
function govEffectiveTier(email, snap) {
  const o = snap.overrides.get(email) || 'inherit';
  if (o === 'self') return 'self';
  if (o === 'whitelist') return 'whitelist';
  if (o === 'locked') return 'locked';
  return (snap.globalTier === 'whitelist' || snap.globalTier === 'locked') ? snap.globalTier : 'self';
}
async function syncPluginPolicies(snapArg) {
  const snap = snapArg || await pluginGovSnapshot();
  const mapped = govUsersMap();
  const dir = PLUGIN_POLICY_DIR;
  fs.mkdirSync(dir, { recursive: true, mode: 0o711 });
  try { fs.chmodSync(dir, 0o711); fs.chownSync(dir, 0, 0); } catch (e) {}
  // 始终包含 essentials；保留管理员白名单名称供运行时插件管理器使用。
  const allowed = [...new Set([...GOV_ESSENTIAL, ...snap.allowed])].sort();
  const seen = new Set();
  for (const m of mapped) {
    if (seen.has(m.user)) continue;
    seen.add(m.user);
    const override = snap.overrides.get(m.email) || 'inherit';
    const mode = govEffectiveTier(m.email, snap);
    const data = {
      version: 1,
      username: m.user,
      email: m.email,
      mode,
      override,
      globalTier: snap.globalTier,
      whitelist: allowed,
      essential: GOV_ESSENTIAL,
      updatedAt: new Date().toISOString(),
    };
    const file = path.join(dir, m.user + '.json');
    const tmp = file + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o644 });
    try { fs.chownSync(tmp, 0, 0); fs.chmodSync(tmp, 0o644); } catch (e) {}
    fs.renameSync(tmp, file);
    try { fs.chownSync(file, 0, 0); fs.chmodSync(file, 0o644); } catch (e) {}
  }
  return snap;
}
function govRestartUsers(emails) {
  const running = new Set(runningInstanceUsers());
  let n = 0;
  for (const email of new Set(emails || [])) {
    if (!email) continue;
    const inst = dshInstance(email);
    if (!inst || inst.port === 3080) continue;
    if (!(running.has(inst.user) || portAlive(inst.port))) continue;
    dshLastUse.set(email, Date.now());
    try { exec(`systemctl restart dsh-user@${inst.user}`, () => {}); n++; } catch (e) {}
  }
  return n;
}
async function pluginGovernancePayload() {
  const snap = await pluginGovSnapshot();
  const usersRows = (await pool.query("SELECT email,status,created_at FROM users WHERE role <> 'admin' AND status NOT IN ('pending','rejected') ORDER BY created_at DESC")).rows;
  const mapped = govUsersMap();
  const mm = new Map(mapped.map((u) => [u.email, u]));
  const running = new Set(runningInstanceUsers());
  const users = usersRows.map((u) => {
    const m = mm.get(u.email);
    const override = snap.overrides.get(u.email) || 'inherit';
    return {
      email: u.email, status: u.status,
      linuxUser: m ? m.user : null, provisioned: !!m,
      override, overrideLabel: GOV_TIER_LABELS[override] || override,
      effectiveTier: govEffectiveTier(u.email, snap),
      running: m ? (running.has(m.user) || portAlive(m.port)) : false,
    };
  });
  // 已授权但尚未在 users 表出现的映射用户也列出（保险）
  for (const m of mapped) {
    if (!users.some((u) => u.email === m.email)) {
      const override = snap.overrides.get(m.email) || 'inherit';
      users.push({ email: m.email, status: 'mapped', linuxUser: m.user, provisioned: true, override, overrideLabel: GOV_TIER_LABELS[override] || override, effectiveTier: govEffectiveTier(m.email, snap), running: running.has(m.user) || portAlive(m.port) });
    }
  }
  const names = new Set(snap.allowed);
  for (const n of GOV_ESSENTIAL) names.add(n);
  for (const n of govBaselineWhitelist()) names.add(n);
  for (const m of mapped) govProfileNames('/home/' + m.user, names);
  return {
    globalTier: snap.globalTier,
    globalModeLabel: snap.globalTier === 'whitelist' ? '管理员白名单' : snap.globalTier === 'locked' ? '只读锁定档' : '每用户自主管理',
    whitelist: snap.allowed,
    whitelistRows: snap.whitelistRows,
    users,
    inventory: [...names].sort(),
    packageInfo: (() => { const countsInfo = govPackageEnabledCounts(); return Object.fromEntries([...names].sort().map((n) => [n, govPackageMeta(n, countsInfo)])); })(),
    essential: GOV_ESSENTIAL,
    tiers: GOV_USER_TIERS,
    labels: Object.assign({}, GOV_TIER_LABELS, { _global_self: '每用户自主管理', _global_whitelist: '管理员白名单', _global_locked: '只读锁定档' }),
  };
}

/* ---------- 远程 CUA 受控设备管理 ---------- */
const CUA_REGISTRY_FILE = '/etc/dsh-remote-cua/devices.json';
const CUA_SECRETS_FILE = '/etc/dsh-remote-cua/token-secrets.json';
const CUA_TELEMETRY_FILE = '/var/lib/dsh-remote-cua/device-telemetry.json';
const CUA_USAGE_FILE = '/var/lib/dsh-remote-cua/device-usage.jsonl';
const CUA_PROVIDER_CFG = {
  windows: { file: 'remote-cua.json', provider: '@dxw/dsh-cua-remote', label: 'Windows 10/11' },
  linux: { file: 'remote-cua-linux.json', provider: '@dxw/dsh-cua-linux', label: 'Linux X11' },
};

function cuaReadRegistry() {
  try {
    const j = JSON.parse(fs.readFileSync(CUA_REGISTRY_FILE, 'utf8'));
    return (j && j.devices && typeof j.devices === 'object' && !Array.isArray(j.devices)) ? j.devices : {};
  } catch (_) { return {}; }
}
function cuaSaveRegistry(devices) {
  fs.mkdirSync(path.dirname(CUA_REGISTRY_FILE), { recursive: true, mode: 0o700 });
  const tmp = CUA_REGISTRY_FILE + '.ui-' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ devices }, null, 2) + '\n', { mode: 0o600 });
  try { fs.chownSync(tmp, 0, 0); fs.chmodSync(tmp, 0o600); } catch (_) {}
  fs.renameSync(tmp, CUA_REGISTRY_FILE);
  try { fs.chownSync(CUA_REGISTRY_FILE, 0, 0); fs.chmodSync(CUA_REGISTRY_FILE, 0o600); } catch (_) {}
}
function cuaReadTokens() {
  try {
    const j = JSON.parse(fs.readFileSync(CUA_SECRETS_FILE, 'utf8'));
    return (j && j.tokens && typeof j.tokens === 'object' && !Array.isArray(j.tokens)) ? j.tokens : {};
  } catch (_) { return {}; }
}
function cuaSaveTokens(tokens) {
  fs.mkdirSync(path.dirname(CUA_SECRETS_FILE), { recursive: true, mode: 0o700 });
  const tmp = CUA_SECRETS_FILE + '.ui-' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify({ tokens }, null, 2) + '\n', { mode: 0o600 });
  try { fs.chownSync(tmp, 0, 0); fs.chmodSync(tmp, 0o600); } catch (_) {}
  fs.renameSync(tmp, CUA_SECRETS_FILE);
  try { fs.chownSync(CUA_SECRETS_FILE, 0, 0); fs.chmodSync(CUA_SECRETS_FILE, 0o600); } catch (_) {}
}
function cuaSetToken(id, token) { const t = cuaReadTokens(); t[id] = token; cuaSaveTokens(t); }
function cuaDeleteToken(id) { const t = cuaReadTokens(); if (Object.hasOwn(t, id)) { delete t[id]; cuaSaveTokens(t); } }
function cuaReadTelemetry() {
  try {
    const j = JSON.parse(fs.readFileSync(CUA_TELEMETRY_FILE, 'utf8'));
    return (j && j.devices && typeof j.devices === 'object') ? j.devices : {};
  } catch (_) { return {}; }
}
function cuaReadUsageMap(limit = 25) {
  const map = {};
  try {
    const lines = fs.readFileSync(CUA_USAGE_FILE, 'utf8').split('\n').filter(Boolean).slice(-4000);
    for (const line of lines) {
      try {
        const r = JSON.parse(line);
        if (!r || typeof r.device !== 'string') continue;
        const arr = map[r.device] || (map[r.device] = []);
        arr.push({ ts: r.ts, type: r.type, detail: r.detail || '' });
      } catch (_) {}
    }
    for (const id of Object.keys(map)) map[id] = map[id].slice(-limit).reverse();
  } catch (_) {}
  return map;
}
function cuaAppendUsage(deviceId, rec, type, detail) {
  try {
    fs.mkdirSync(path.dirname(CUA_USAGE_FILE), { recursive: true, mode: 0o700 });
    fs.appendFileSync(CUA_USAGE_FILE, JSON.stringify({ ts: new Date().toISOString(), device: deviceId, owner: (rec && rec.owner) || '', type, detail: detail || '' }) + '\n', { mode: 0o600 });
    try { fs.chmodSync(CUA_USAGE_FILE, 0o600); } catch (_) {}
  } catch (_) {}
}
function cuaLinuxHome(user) {
  try {
    const pw = fs.readFileSync('/etc/passwd', 'utf8').split('\n').map((l) => l.split(':')).find((p) => p[0] === user);
    if (!pw || !pw[5] || !fs.existsSync(pw[5])) return null;
    return { home: pw[5], uid: Number(pw[2]), gid: Number(pw[3]) };
  } catch (_) { return null; }
}
function cuaUserOfEmail(email) {
  if (!email) return null;
  if (email === ADMIN_EMAIL) return 'dsh';
  const m = govUsersMap().find((x) => x.email === email);
  return m ? m.user : null;
}
function cuaLoadUserConfig(linuxUser, platform) {
  const info = cuaLinuxHome(linuxUser);
  if (!info) return null;
  const p = path.join(info.home, '.dsh', platform === 'linux' ? 'remote-cua-linux.json' : 'remote-cua.json');
  try { return { info, path: p, data: JSON.parse(fs.readFileSync(p, 'utf8')) }; } catch (_) { return { info, path: p, data: null }; }
}
function cuaInferPlatform(id, rec) {
  if (rec && (rec.platform === 'windows' || rec.platform === 'linux')) return rec.platform;
  const tel = cuaReadTelemetry()[id];
  if (tel && (tel.os === 'linux' || tel.os === 'windows')) return tel.os;
  const user = (rec && rec.linuxUser) || cuaUserOfEmail(rec && rec.owner);
  if (user) {
    for (const platform of ['linux', 'windows']) {
      const cfg = cuaLoadUserConfig(user, platform);
      if (cfg && cfg.data && cfg.data.device === id) return platform;
    }
  }
  return 'windows';
}
function cuaConfigState(id, rec, platform) {
  const cfg = cuaLoadUserConfig(rec.linuxUser, platform);
  return !!(cfg && cfg.data && cfg.data.device === id && typeof cfg.data.token === 'string');
}
function cuaActivePlatform(linuxUser) {
  const info = cuaLinuxHome(linuxUser);
  if (!info) return 'windows';
  try {
    const j = JSON.parse(fs.readFileSync(path.join(info.home, '.dsh', 'profiles', 'web', 'package.json'), 'utf8'));
    const b = Array.isArray(j?.dsh?.profile?.bundles) ? j.dsh.profile.bundles : [];
    if (b.includes('@dxw/dsh-cua-linux')) return 'linux';
    return 'windows';
  } catch (_) { return 'windows'; }
}
function cuaDeviceIsActive(id, rec, platform) {
  const user = rec.linuxUser || cuaUserOfEmail(rec.owner);
  if (!user) return false;
  return cuaActivePlatform(user) === platform && cuaConfigState(id, rec, platform);
}
function cuaHydrateTokens() {
  const reg = cuaReadRegistry();
  const tokens = cuaReadTokens();
  let changed = false;
  for (const [id, rec] of Object.entries(reg)) {
    if (typeof tokens[id] === 'string' && tokens[id]) continue;
    const user = (rec && rec.linuxUser) || cuaUserOfEmail(rec && rec.owner);
    if (!user) continue;
    for (const platform of ['windows', 'linux']) {
      const cfg = cuaLoadUserConfig(user, platform);
      if (cfg && cfg.data && cfg.data.device === id && typeof cfg.data.token === 'string' && cfg.data.token) {
        tokens[id] = cfg.data.token; changed = true; break;
      }
    }
  }
  if (changed) cuaSaveTokens(tokens);
  return tokens;
}
function cuaWriteProviderConfig(linuxUser, platform, deviceId, token) {
  const info = cuaLinuxHome(linuxUser);
  if (!info) throw new Error('Linux 用户不存在：' + linuxUser);
  const dir = path.join(info.home, '.dsh');
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, CUA_PROVIDER_CFG[platform].file);
  const data = { gateway: 'ws://127.0.0.1:9444/provider', device: deviceId, token };
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  try { fs.chownSync(p, info.uid, info.gid); fs.chmodSync(p, 0o600); } catch (_) {}
  return p;
}
function cuaRemoveProviderConfigs(linuxUser, deviceId) {
  const info = cuaLinuxHome(linuxUser);
  if (!info) return [];
  const removed = [];
  for (const platform of ['windows', 'linux']) {
    const p = path.join(info.home, '.dsh', CUA_PROVIDER_CFG[platform].file);
    try {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (j && j.device === deviceId) { fs.unlinkSync(p); removed.push(CUA_PROVIDER_CFG[platform].file); }
    } catch (_) {}
  }
  return removed;
}
function cuaRemainingPlatforms(linuxUser) {
  const out = [];
  for (const platform of ['windows', 'linux']) {
    const cfg = cuaLoadUserConfig(linuxUser, platform);
    if (cfg && cfg.data && typeof cfg.data.token === 'string' && cfg.data.device) out.push(platform);
  }
  return out;
}
function cuaSwitchProvider(platform, linuxUser) {
  try {
    const r = cp.spawnSync('/usr/local/bin/dsh-remote-cua-switch', [platform, linuxUser], { timeout: 30000, encoding: 'utf8' });
    return { ok: r.status === 0, stdout: String(r.stdout || '').trim().slice(-300), stderr: String(r.stderr || '').trim().slice(-300) };
  } catch (e) { return { ok: false, stderr: String(e && e.message || e) }; }
}
function cuaRestartGateway() {
  const r = cp.spawnSync('systemctl', ['restart', 'dsh-remote-cua-gateway'], { timeout: 15000, encoding: 'utf8' });
  return r.status === 0;
}
function cuaGatewayHealth() {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const req = http.get('http://127.0.0.1:9444/health', { timeout: 800 }, (res) => {
        let s = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { s += c; if (s.length > 65536) req.destroy(); });
        res.on('end', () => { try { const j = JSON.parse(s); finish({ devices: new Set(Array.isArray(j.devices) ? j.devices : []), jobs: Number(j.jobs) || 0 }); } catch (_) { finish({ devices: new Set(), jobs: 0 }); } });
      });
      req.on('timeout', () => { req.destroy(); finish({ devices: new Set(), jobs: 0 }); });
      req.on('error', () => finish({ devices: new Set(), jobs: 0 }));
    } catch (_) { finish({ devices: new Set(), jobs: 0 }); }
  });
}
function cuaPairingPayload(req, deviceId, token, platform) {
  // The WebSocket gateway is served by the dsh.* virtual host; the bare console domain does not proxy /device-gw.
  const publicHost = process.env.DSH_PUBLIC_HOST || 'dsh.your-domain.example';
  const base = process.env.DSH_PUBLIC_URL || ('https://' + publicHost);
  const gateway = base.replace(/^http/, 'ws').replace(/\/+$/, '') + '/device-gw';
  return {
    device: deviceId,
    platform,
    token,
    gateway,
    config: { gateway, device: deviceId, token },
  };
}
function cuaValidDeviceId(id) {
  return /^[a-z0-9][a-z0-9._-]{1,47}$/i.test(String(id || ''));
}
async function cuaDevicesPayload(req, ownerEmail = null) {
  const reg = cuaReadRegistry();
  const tokens = cuaHydrateTokens();
  const telemetry = cuaReadTelemetry();
  const usageMap = cuaReadUsageMap(25);
  const health = await cuaGatewayHealth();
  const entries = ownerEmail
    ? Object.entries(reg).filter(([, rec]) => String((rec && rec.owner) || '').toLowerCase() === String(ownerEmail).toLowerCase())
    : Object.entries(reg);
  const devices = entries.map(([id, rec]) => {
    const platform = cuaInferPlatform(id, rec);
    const configPresent = cuaConfigState(id, rec, platform);
    const active = cuaDeviceIsActive(id, rec, platform);
    const t = (telemetry[id] && typeof telemetry[id] === 'object') ? telemetry[id] : {};
    return {
      id,
      owner: rec.owner || '',
      linuxUser: rec.linuxUser || '',
      platform,
      platformLabel: CUA_PROVIDER_CFG[platform].label,
      enabled: rec.enabled !== false,
      revokedAt: rec.revokedAt || null,
      createdAt: rec.createdAt || null,
      rotatedAt: rec.rotatedAt || null,
      online: rec.enabled !== false && health.devices.has(id),
      keyId: String(rec.tokenHash || '').slice(0, 12),
      configPresent,
      paired: !!(tokens[id] || configPresent),
      active,
      ip: t.ip || null,
      geo: t.geo || null,
      mac: t.mac || null,
      os: t.os || null,
      osVersion: t.osVersion || null,
      hostname: t.hostname || null,
      arch: t.arch || null,
      bridgeVersion: t.bridgeVersion || null,
      lastSeenAt: t.lastSeenAt || null,
      connectedAt: t.connectedAt || null,
      lastDisconnectAt: t.lastDisconnectAt || null,
      lastJobAt: t.lastJobAt || null,
      jobCount: Number(t.jobCount) || 0,
      usage: usageMap[id] || [],
    };
  }).sort((a, b) => Number(b.active) - Number(a.active) || Number(b.online) - Number(a.online) || String(a.id).localeCompare(String(b.id)));
  const usersRows = (await pool.query("SELECT email,role,status FROM users WHERE status IN ('active','blocked') ORDER BY (role='admin') DESC, email ASC")).rows;
  const accounts = [];
  for (const u of (ownerEmail ? [] : usersRows)) {
    const email = String(u.email || '').toLowerCase();
    const linuxUser = cuaUserOfEmail(email);
    if (!linuxUser) continue;
    const home = cuaLinuxHome(linuxUser);
    const provisioned = !!(home && fs.existsSync(path.join(home.home, '.dsh', 'profiles', 'web', 'package.json')));
    if (!provisioned) continue;
    const boundDevices = devices.filter((d) => d.enabled && (d.owner === email || d.linuxUser === linuxUser)).map((d) => d.id);
    accounts.push({ email, role: u.role, status: u.status, linuxUser, boundDevices });
  }
  return { devices, accounts, gateway: { jobs: health.jobs, online: [...health.devices].sort() } };
}

/* ---------- 工具 ---------- */
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 1e5) req.destroy(); });
    req.on('end', () => resolve(new URLSearchParams(d)));
  });
}
function send(res, code, body, headers) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, headers || {}));
  res.end(body);
}
function redirect(res, loc, headers) {
  res.writeHead(303, Object.assign({ Location: loc }, headers || {}));
  res.end();
}
function json(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}
function readJsonBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch (e) { resolve({}); } });
  });
}
function cookie(token, maxAge) {
  return `dsh_sid=${token}; Domain=${DOMAIN}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function getCookie(req, name) {
  const m = new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

async function getSession(req) {
  const token = getCookie(req, 'dsh_sid');
  if (!token) return null;
  const { rows } = await pool.query(
    `SELECT s.email, s.exp, u.role, u.status FROM sessions s
     JOIN users u ON u.email = s.email
     WHERE s.token_hash = $1 AND s.exp > now()`, [sha(token)]);
  if (!rows.length) return null;
  const r = rows[0];
  if (r.status !== 'active') return null;
  pool.query(
    `UPDATE sessions SET last_seen = now()
     WHERE token_hash = $1 AND (last_seen IS NULL OR last_seen < now() - interval '5 minutes')`,
    [sha(token)]).catch(() => {});
  return { email: r.email, role: r.role };
}
async function newSession(email, ip, ua) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO sessions (token_hash, email, exp, ip, ua)
     VALUES ($1,$2, now() + interval '${SESSION_TTL_H} hours', $3, $4)`,
    [sha(token), email, ip, (ua || '').slice(0, 200)]);
  return token;
}

/* ---------- 限流 ---------- */
const hits = new Map();
function tooMany(key, max, winMs) {
  const now = Date.now();
  const a = (hits.get(key) || []).filter((t) => now - t < winMs);
  a.push(now);
  hits.set(key, a);
  return a.length > max;
}

/* ---------- 页面 ---------- */
const CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1d1d1f;--fg2:#6e6e73;--fg3:#a1a1a6;--line:#e6e6ea;--field:#fff;--btn:#1d1d1f;--btnfg:#fff;--hover:#f5f5f7;--ok:#1a7f37;--bad:#c0392b}
@media (prefers-color-scheme:dark){:root{--bg:#151517;--fg:#f9fafb;--fg2:#b4b5ba;--fg3:#8a8b91;--line:#3c3d40;--field:#1c1c1f;--btn:#f9fafb;--btnfg:#151517;--hover:#26262a;--ok:#3fb950;--bad:#f85149}}
*{box-sizing:border-box}
body{
  margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
  background:var(--bg);color:var(--fg);padding:24px;
  font:14px/1.65 -apple-system,BlinkMacSystemFont,"SF Pro SC","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
  -webkit-font-smoothing:antialiased;
}
.card{width:100%;max-width:360px}
h1{margin:0 0 4px;font-size:20px;font-weight:600;letter-spacing:-.02em}
.sub{margin:0 0 20px;font-size:12.5px;color:var(--fg2)}
label{display:block;margin:12px 0 6px;font-size:12px;color:var(--fg2)}
input{width:100%;padding:9px 11px;border-radius:8px;border:1px solid var(--line);background:var(--field);color:var(--fg);font-size:13.5px;outline:none}
input:focus{border-color:var(--fg3)}
input.code{letter-spacing:.35em;font-size:19px;text-align:center;font-family:ui-monospace,Menlo,monospace}
button{width:100%;margin-top:18px;padding:10px;border:0;border-radius:8px;background:var(--btn);color:var(--btnfg);font-size:13.5px;font-weight:500;cursor:pointer}
.alt{margin-top:16px;font-size:12.5px;color:var(--fg2);text-align:center}
.alt a{color:var(--fg);text-decoration:none;border-bottom:1px solid var(--line)}
.msg{margin:0 0 16px;padding:9px 11px;border-radius:8px;font-size:12.5px;background:var(--hover);color:var(--fg2);border:1px solid var(--line)}
.msg.err{border-color:var(--bad);color:var(--bad)}
.msg.ok{border-color:var(--ok);color:var(--ok)}
`;
const GATE_PORTAL = 'https://your-domain.example';
const FAVICON_LINKS = '<link rel="icon" href="/favicon.svg" type="image/svg+xml">'
  + '<link rel="icon" href="/favicon.ico" sizes="any">'
  + '<link rel="icon" href="/favicon-64.png" type="image/png" sizes="64x64">'
  + '<link rel="apple-touch-icon" href="/favicon-180.png">';

/* ---------- 通用状态页组件（dsh-auth 极简页：403 / API Key / 排队 / 启动 / 权限申请） ---------- */
const GATE_CSS = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1a1a1c;--fg2:#6b6c72;--fg3:#9b9ca2;--line:#e6e6ea;--card:#f4f4f6;--hover:#ececef;--accent:#4d6bfe;--ok:#1a7f37;--warn:#9a6700;--bad:#c0392b}
@media (prefers-color-scheme: dark){:root{--bg:#151517;--fg:#f9fafb;--fg2:#b4b5ba;--fg3:#8a8b91;--line:#2f3034;--card:#202124;--hover:#2a2b2e;--accent:#6b85ff;--ok:#3fb950;--warn:#d29922;--bad:#f85149}}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:32px 20px;background:var(--bg);color:var(--fg);font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
.wrap{width:100%;max-width:420px;text-align:center}
.badge{width:48px;height:48px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:var(--card);color:var(--fg2);margin-bottom:18px}
.ring{width:20px;height:20px;border-radius:50%;border:2px solid var(--line);border-top-color:var(--fg2);animation:gate-spin .8s linear infinite}
@keyframes gate-spin{to{transform:rotate(360deg)}}
.code{font-size:11.5px;letter-spacing:.16em;color:var(--fg3);font-weight:500}
h1{font-size:24px;line-height:1.35;letter-spacing:-.02em;margin:8px 0;font-weight:600}
.desc{margin:0 auto;max-width:350px;color:var(--fg2);font-size:13.5px;line-height:1.7}
.panel{margin-top:22px}
.state{display:inline-flex;align-items:center;gap:8px;padding:7px 14px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--fg2);font-size:12.5px;line-height:1.5}
.state i{width:6px;height:6px;border-radius:50%;background:var(--accent);flex:0 0 6px;display:inline-block}
.state.pending i{background:var(--warn)}
.state.ok i{background:var(--ok)}
.form{text-align:left;background:var(--card);border-radius:16px;padding:14px}
.form label{display:block;font-size:12px;color:var(--fg3);margin:0 0 8px 2px}
textarea{display:block;width:100%;min-height:88px;resize:vertical;padding:11px 12px;border-radius:11px;border:1px solid var(--line);background:var(--bg);color:var(--fg);font:inherit;font-size:13px;line-height:1.65;outline:none;transition:border-color .15s}
textarea::placeholder{color:var(--fg3)}
textarea:focus{border-color:var(--fg3)}
.formfoot{display:flex;align-items:center;gap:10px;margin-top:10px}
.msg{flex:1;min-width:0;font-size:12px;color:var(--fg3);line-height:1.5}
.msg.bad{color:var(--bad)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:38px;padding:0 22px;border-radius:999px;border:1px solid var(--fg);background:var(--fg);color:var(--bg);font:inherit;font-size:13.5px;font-weight:500;line-height:1;text-decoration:none;white-space:nowrap;cursor:pointer;transition:opacity .15s}
.btn:hover{opacity:.86}
.btn:active{transform:scale(.98)}
.btn:disabled{opacity:.45;cursor:default}
.btn.sm{height:34px;padding:0 16px;font-size:12.5px}
.actions{margin-top:22px;display:flex;justify-content:center;align-items:center;gap:8px;flex-wrap:wrap}
.actions-extra,.actions-rest{display:flex;justify-content:center;align-items:center;gap:8px}
.btn.ghost{background:transparent;color:var(--fg);border-color:var(--line)}
.btn.ghost:hover{opacity:1;border-color:var(--fg3);background:var(--card)}
.who{margin-top:26px;font-size:12px;color:var(--fg3)}
.who b{font-weight:500;color:var(--fg2);margin-left:6px}
[hidden]{display:none !important}
@media (prefers-reduced-motion: reduce){.ring{animation:none}}
@media (max-width:420px){h1{font-size:22px}.formfoot{flex-wrap:wrap}.msg{flex:1 1 100%}.formfoot .btn{width:100%}.actions{flex-direction:column;gap:10px}.actions-extra,.actions-rest{width:100%}.actions-rest{flex-wrap:nowrap}}
`;

function gateIcon(kind) {
  if (kind === 'key') {
    return '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 7a4 4 0 1 0-3.6 5.9L5 19.3V21h2v-2h2v-2h2l1.4-1.4A4 4 0 0 0 15 7Z"/><circle cx="15" cy="7" r=".6" fill="currentColor"/></svg>';
  }
  if (kind === 'clock') {
    return '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
  }
  if (kind === 'ring') return '<span class="ring"></span>';
  return '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.5" r="1.2" fill="currentColor" stroke="none"/></svg>';
}

/* 底部操作区：默认「返回导航页」为主按钮 +「返回控制台」为描边次按钮；extra 可放页面自己的主按钮 */
function portalActions(o) {
  o = o || {};
  const primary = o.primary || 'nav';
  const nav = '<a class="' + (primary === 'nav' ? 'btn' : 'btn ghost') + '" href="' + GATE_PORTAL + '/">返回导航页</a>';
  const con = '<a class="btn ghost" href="' + GATE_PORTAL + '/home/dashboard/">返回控制台</a>';
  const extra = o.extra ? '<div class="actions-extra">' + o.extra + '</div>' : '';
  const rest = '<div class="actions-rest">' + nav + con + '</div>';
  return extra + rest;
}

function gatePage(o) {
  o = o || {};
  return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noai, noimageai">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(o.title || '') + '</title>'
    + FAVICON_LINKS
    + '<style>' + GATE_CSS + '</style>' + (o.headExtra || '') + '</head><body><div class="wrap">'
    + '<span class="badge" aria-hidden="true">' + gateIcon(o.icon || 'lock') + '</span>'
    + '<div class="code">' + esc(o.eyebrow || '') + '</div>'
    + '<h1>' + esc(o.h1 || '') + '</h1>'
    + '<p class="desc">' + (o.desc || '') + '</p>'
    + (o.body || '')
    + '<div class="actions">' + portalActions(o) + '</div>'
    + (o.who ? '<div class="who">当前账号<b>' + esc(o.who) + '</b></div>' : '')
    + (o.scripts ? '<script>' + o.scripts + '</script>' : '')
    + '</div></body></html>';
}

/* 申请说明表单 + 提交脚本（403 页与 /dsh-request 共用同一套 id 与提交逻辑） */
const GRANT_FORM_HTML = '<div class="state" id="state" hidden><i></i><span id="stateText"></span></div>'
  + '<div class="form" id="apply" hidden><label for="reason">申请说明</label>'
  + '<textarea id="reason" maxlength="500" placeholder="说明用途，例如：需要跑数据分析脚本"></textarea>'
  + '<div class="formfoot"><span class="msg" id="msg"></span><button type="button" class="btn sm" id="applyBtn">提交申请</button></div></div>';

const GRANT_SUBMIT_SCRIPT = `
  function bindGrantApply(){
    var msg=document.getElementById('msg'),reason=document.getElementById('reason'),btn=document.getElementById('applyBtn'),form=document.getElementById('apply'),state=document.getElementById('state'),stateText=document.getElementById('stateText');
    if(!btn) return;
    btn.onclick=function(){
      var r=reason.value.trim();
      if(r.length<2){ msg.textContent='请先说明用途（至少 2 个字）'; msg.className='msg bad'; reason.focus(); return; }
      btn.disabled=true; msg.textContent='提交中…'; msg.className='msg';
      fetch('/auth-api/grant/request',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({reason:r})})
        .then(function(res){ return res.json().then(function(jj){ return {ok:res.ok,j:jj}; }); })
        .then(function(x){
          if(x.ok){ form.hidden=true; stateText.textContent='已提交申请，等待管理员审批'; state.className='state pending'; state.hidden=false; }
          else { msg.textContent=x.j.error||'提交失败'; msg.className='msg bad'; }
          btn.disabled=false;
        })
        .catch(function(){ msg.textContent='提交失败，请稍后再试'; msg.className='msg bad'; btn.disabled=false; });
    };
  }
`;

function page(title, body) {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noai, noimageai">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
${FAVICON_LINKS}
<style>${CSS}</style></head><body>${body}</body></html>`;
}
function loginPage(msg, kind) {
  return page('登录', `<div class="card">
<h1>登录</h1><p class="sub">输入邮箱，我们会发一封验证码邮件</p>
${msg ? `<div class="msg ${kind || ''}">${esc(msg)}</div>` : ''}
<form method="post" action="/login">
  <label>邮箱</label><input name="email" type="email" autocomplete="username" required autofocus>
  <button type="submit">发送验证码</button>
</form>
<p class="alt">还没有账号？<a href="/register">申请注册</a></p>
</div>`);
}
function verifyPage(email, msg) {
  return page('输入验证码', `<div class="card">
<h1>输入验证码</h1><p class="sub">验证码已发送至 ${esc(email)}，10 分钟内有效</p>
${msg ? `<div class="msg err">${esc(msg)}</div>` : ''}
<form method="post" action="/login/verify">
  <input type="hidden" name="email" value="${esc(email)}">
  <label>6 位验证码</label>
  <input class="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autofocus>
  <button type="submit">登录</button>
</form>
<p class="alt"><a href="/login">换个邮箱</a></p>
</div>`);
}
function registerPage(msg, kind) {
  return page('申请注册', `<div class="card">
<h1>申请注册</h1><p class="sub">提交后需管理员审核，通过后即可用验证码登录</p>
${msg ? `<div class="msg ${kind || ''}">${esc(msg)}</div>` : ''}
<form method="post" action="/register">
  <label>邮箱</label><input name="email" type="email" autocomplete="username" required autofocus>
  <button type="submit">提交申请</button>
</form>
<p class="alt">已有账号？<a href="/login">登录</a></p>
</div>`);
}

/* ---------- 每发一条对话扣一次：代理 POST /api/session/prompt ---------- */
function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let len = 0; let done = false;
    req.on('data', (c) => {
      if (done) return;
      len += c.length;
      if (len > limit) { done = true; reject(Object.assign(new Error('body too large'), { tooLarge: true })); try { req.destroy(); } catch (e) {} return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!done) { done = true; resolve(Buffer.concat(chunks)); } });
    req.on('error', (e) => { if (!done) { done = true; reject(e); } });
  });
}
/* 用 DSH 同一套 RPC 错误信封（HTTP 200 + result.ok=false）返回，前端能显示可读错误而不是网络异常 */
function rpcFailure(res, rpcId, code, message, details) {
  const body = { type: 'server-response', rpcId: (typeof rpcId === 'string' && rpcId) ? rpcId : 'invalid', result: { ok: false, error: { code: code, message: message, details: details || {} } } };
  const buf = Buffer.from(JSON.stringify(body));
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(buf.length), 'Cache-Control': 'no-store' });
  res.end(buf);
}
async function handlePromptProxy(req, res) {
  let bodyBuf;
  try { bodyBuf = await readRawBody(req, 25 * 1024 * 1024); }
  catch (e) { res.writeHead(e && e.tooLarge ? 413 : 400, { 'Content-Type': 'application/json' }); res.end('{"error":"bad request"}'); return; }
  let env = null;
  try { env = JSON.parse(bodyBuf.toString('utf8')); } catch (e) {}
  const rpcId = env && typeof env.rpcId === 'string' ? env.rpcId : '';
  const s = await getSession(req);
  if (!s) return rpcFailure(res, rpcId, 'auth/login-required', '登录已过期，请刷新页面重新登录');
  if (!env || env.type !== 'client-request' || env.method !== 'session/prompt') return rpcFailure(res, rpcId, 'gateway/bad-request', '无效的请求');
  const inst = dshInstance(s.email);
  if (!inst) return rpcFailure(res, rpcId, 'dsh/warming', 'DSH 实例正在准备中，请稍后再发送');
  dshLastUse.set(s.email, Date.now());   // 真正发送对话 → 活跃，重置空闲计时
  if (!(await getModelEnabled(s.email))) {
    return rpcFailure(res, rpcId, 'model/disabled', '模型服务已停用，请在「设置 → 模型」或控制台「我的 API Key」中重新启用');
  }
  let reservedGrantId = null;
  if (s.role !== 'admin') {
    const g = await activeGrant(s.email);
    if (!g) return rpcFailure(res, rpcId, 'quota/no-grant', '暂无有效的 DSH 授权，请联系管理员');
    if (g.max_runs != null && g.used_runs >= g.max_runs) {
      return rpcFailure(res, rpcId, 'quota/exhausted', '授权次数已用完（已用 ' + g.used_runs + ' / ' + g.max_runs + ' 次），请联系管理员重新授权');
    }
    // 发送前先原子预扣 1 次，避免并发发送超额；如果 DSH 没有受理（忙/模型不可用等）或请求失败，再退还
    const q = await pool.query(
      `UPDATE grants SET used_runs = used_runs + 1
       WHERE id = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
         AND (max_runs IS NULL OR used_runs < max_runs)
       RETURNING id`, [g.id]);
    if (!q.rowCount) return rpcFailure(res, rpcId, 'quota/exhausted', '授权次数已用完，请联系管理员重新授权');
    reservedGrantId = g.id;
  }
  const refund = async () => {
    if (!reservedGrantId) return;
    const id = reservedGrantId; reservedGrantId = null;
    try { await pool.query('UPDATE grants SET used_runs = GREATEST(0, used_runs - 1) WHERE id = $1', [id]); } catch (e) {}
  };
  try {
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) {
      const lk = k.toLowerCase();
      if (lk === 'host' || lk === 'content-length' || lk === 'connection' || lk === 'transfer-encoding' || lk === 'keep-alive' || lk === 'upgrade' || lk === 'proxy-connection' || lk === 'accept-encoding') continue;
      if (v !== undefined) headers[k] = v;
    }
    headers['host'] = req.headers.host || 'dsh.your-domain.example';
    headers['content-length'] = String(bodyBuf.length);
    headers['accept-encoding'] = 'identity';
    const up = await new Promise((resolve, reject) => {
      const rq = http.request({ host: '127.0.0.1', port: inst.port, path: '/api/session/prompt', method: 'POST', headers: headers }, resolve);
      rq.on('error', reject);
      rq.setTimeout(120000, () => { try { rq.destroy(new Error('upstream timeout')); } catch (e) {} });
      rq.end(bodyBuf);
    });
    const rbuf = await new Promise((resolve, reject) => {
      const chunks = [];
      up.on('data', (c) => chunks.push(c));
      up.on('end', () => resolve(Buffer.concat(chunks)));
      up.on('error', reject);
    });
    let accepted = false;
    try {
      const rj = JSON.parse(rbuf.toString('utf8'));
      accepted = up.statusCode >= 200 && up.statusCode < 300 && rj && rj.type === 'server-response' && rj.result && rj.result.ok === true;
    } catch (e) {}
    if (!accepted) await refund(); else reservedGrantId = null;   // 受理成功：保留本次扣减
    const outHeaders = {};
    for (const [k, v] of Object.entries(up.headers)) {
      const lk = k.toLowerCase();
      if (lk === 'transfer-encoding' || lk === 'connection' || lk === 'content-length' || lk === 'keep-alive') continue;
      outHeaders[k] = v;
    }
    outHeaders['content-length'] = String(rbuf.length);
    outHeaders['cache-control'] = 'no-store';
    res.writeHead(up.statusCode || 200, outHeaders);
    res.end(rbuf);
  } catch (e) {
    await refund();
    if (!res.headersSent) rpcFailure(res, rpcId, 'dsh/unavailable', 'DSH 实例暂时不可用，请稍后重试');
  }
}

/* ---------- 路由 ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = (req.headers['x-real-ip'] || req.socket.remoteAddress || '').toString();
  const p = url.pathname;

  try {
    /* ---- DSH 侧栏扩充脚本/样式（公开静态文件，nginx 精确 location 代理到这里） ---- */
    if ((p === '/dsh-extras.js' || p === '/dsh-extras.css') && (req.method === 'GET' || req.method === 'HEAD')) {
      try {
        const ext = p === '/dsh-extras.js' ? 'js' : 'css';
        const body = fs.readFileSync(path.join(DIR, 'dsh-extras.' + ext));
        res.writeHead(200, {
          'Content-Type': ext === 'js' ? 'application/javascript; charset=utf-8' : 'text/css; charset=utf-8',
          'Content-Length': String(body.length),
          'Cache-Control': 'no-store',
        });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch (e) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); }
      return;
    }

    /* ---- 站点图标：dsh 子域的门户/状态页也能显示门户同款 favicon ---- */
    if ((p === '/favicon.svg' || p === '/favicon.ico' || p === '/favicon-64.png' || p === '/favicon-180.png') && (req.method === 'GET' || req.method === 'HEAD')) {
      try {
        const body = fs.readFileSync(path.join(DIR, p.slice(1)));
        const ext = p.slice(p.lastIndexOf('.') + 1);
        const ctype = ext === 'svg' ? 'image/svg+xml' : ext === 'ico' ? 'image/x-icon' : 'image/png';
        res.writeHead(200, {
          'Content-Type': ctype,
          'Content-Length': String(body.length),
          'Cache-Control': 'public, max-age=86400',
        });
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch (e) { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); }
      return;
    }

    /* ---- 每发一条对话扣一次：仅 nginx 内部 location 转发到这里 ---- */
    if (p === '/__dsh_prompt_proxy' && req.method === 'POST') { await handlePromptProxy(req, res); return; }

    /* ---- 本机 provision 完成后的策略快照同步钩子（只写 root-owned 策略文件，不读/改数据库以外内容） ---- */
    if (p === '/_internal/sync-plugin-policies' && req.method === 'POST') {
      const ra = String(req.socket.remoteAddress || '');
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ra)) return json(res, 403, { error: 'forbidden' });
      await syncPluginPolicies();
      return json(res, 200, { ok: true });
    }

    /* ---- nginx auth_request ---- */
    if (p === '/_auth') {
      const s = await getSession(req);
      const scope0 = String(url.searchParams.get('scope') || 'portal');
      if (!s) {
        // dsh 子域用 403 + 提示头，nginx 才能和「DSH 自己要 token 的 401」区分开
        if (scope0 === 'dsh') { res.writeHead(403, { 'X-Auth-Need': 'login' }); return res.end(); }
        res.writeHead(401); return res.end();
      }
      const scope = scope0;
      let dshGrant = null;   // scope=dsh 时当前生效的授权（含 30 分钟使用窗口）
      if (scope === 'dsh') {
        // 管理员天然放行；其他人必须有有效授权
        if (s.role !== 'admin') {
          dshGrant = await activeGrant(s.email);
          if (!dshGrant) {
            audit(s.email, 'access.denied', 'dsh', ip, req.headers['user-agent']);
            res.writeHead(403, { 'X-Auth-Need': 'forbidden' });
            return res.end();
          }
        }
        // 找到该用户的实例；没在跑就先拉起，返回 503 让前端等待
        const inst = dshInstance(s.email);
        if (!inst) {
          // 已授权但实例还没建：有名额就立即开通，显示"正在创建"，不是"人数已满"
          const busy = runningInstanceUsers().length >= MAX_INSTANCES;
          audit(s.email, 'access.denied', busy ? 'dsh-busy' : 'dsh-provisioning', ip, req.headers['user-agent']);
          if (!busy) {
            const lastProv = dshProvisioning.get(s.email) || 0;
            if (Date.now() - lastProv > 30000) {
              dshProvisioning.set(s.email, Date.now());
              try { exec(`/usr/local/bin/dsh-provision.sh ${s.email} ${dshGrant ? dshGrant.level : 2}`, () => {}); } catch (e) {}
            }
            dshLastUse.set(s.email, Date.now());
          }
          res.writeHead(403, { 'X-Auth-Need': busy ? 'busy' : 'warming' });
          return res.end();
        }
        // 没有可用 key（自己没填，且授权没开兜底）→ 直接挡在门外；站长不受限
        const eff = s.role === 'admin' ? { key: ownerKey(), source: 'owner' } : await effectiveKey(s.email);
        if (!eff || (!eff.key && s.role !== 'admin')) {
          audit(s.email, 'access.denied', 'dsh-nokey', ip, req.headers['user-agent']);
          res.writeHead(403, { 'X-Auth-Need': 'nokey' });
          return res.end();
        }
        if (s.role === 'admin') {
          if (eff.key && currentKeyEnv(inst.user) !== eff.key) writeKeyEnv(inst.user, eff.key);
        } else if (inst.port !== 3080) {
          try { await syncOrdinaryUserEnv(s.email, inst.user); } catch (e) {}
        }

        // 只有真实进入/操作才刷新空闲计时：根文档加载、非 GET 的用户操作（发送/保存等）。
        // DSH 页面后台的 GET 轮询（如 /api/experimental-inspector/bootstrap）不视为活跃，避免倒计时被不断重置。
        {
          const origUri = String(req.headers['x-original-uri'] || '').split('?')[0];
          const origMethod = String(req.headers['x-original-method'] || 'GET').toUpperCase();
          const isDocEntry = origUri === '/' || origUri === '/index.html';
          const isUserAction = origMethod !== 'GET' && origMethod !== 'HEAD' && origMethod !== 'OPTIONS';
          if (isDocEntry || isUserAction) dshLastUse.set(s.email, Date.now());
        }
        if (inst.port !== 3080 && !instanceRunning(inst)) {
          // 并发上限：已有 N 个实例在跑就拒绝，避免 OOM
          if (runningInstanceUsers().length >= MAX_INSTANCES) {
            res.writeHead(403, { 'X-Auth-Need': 'busy' });
            return res.end();
          }
          ensureInstance(inst);
        }

      }
      if (scope === 'admin' && s.role !== 'admin') {              // 登录了但不是管理员 → 403
        audit(s.email, 'access.denied', 'admin', ip, req.headers['user-agent']);
        res.writeHead(403);
        return res.end();
      }
      const inst2 = scope === 'dsh' ? dshInstance(s.email) : null;
      const hdrs = { 'X-Auth-Email': s.email, 'X-Auth-Role': s.role };
      if (inst2) {
        hdrs['X-DSH-Port'] = String(inst2.port);
        const tk = dshToken(inst2);
        if (tk) {
          hdrs['X-DSH-Token'] = tk;
        } else if (scope === 'dsh') {
          // 实例还在启动（token 还没打出来）→ 让前端等，不要跳到空 token
          res.writeHead(403, { 'X-Auth-Need': 'warming' });
          return res.end();
        }
      }
      // 次数改为「每发一条对话」在 /api/session/prompt 代理里扣；进入页面/加载资源不再扣次数。
      // 真正进入 DSH 才记录访问日志（10 分钟内只记一次）
      if (scope === 'dsh' && s.role !== 'admin' && inst2) {
        const last = dshSeen.get('a:' + s.email) || 0;
        if (Date.now() - last > 10 * 60 * 1000) {
          dshSeen.set('a:' + s.email, Date.now());
          audit(s.email, 'access.dsh', 'web', ip, req.headers['user-agent']);
        }
      }
      res.writeHead(204, hdrs);
      return res.end();
    }

    if (p === '/home/dashboard/' || p === '/home/dashboard' || p === '/my-key') {
      const uk = await getSession(req);
      if (!uk) return redirect(res, '/login?next=' + encodeURIComponent(p === '/my-key' ? '/my-key' : '/home/dashboard/'));

      // /my-key 只做「填写/删除 Key」
      if (p === '/my-key') { return redirect(res, 'https://your-domain.example/home/dashboard/key'); }
      if (false) { // 旧 HTML 页已废弃
        const krow = (await pool.query('SELECT key_masked, updated_at FROM user_keys WHERE email=$1', [uk.email])).rows[0] || null;
        const kbody = [
          '<div class="icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 7a4 4 0 1 0-3.6 5.9L5 19.3V21h2v-2h2v-2h2l1.4-1.4A4 4 0 0 0 15 7Z"/><circle cx="15" cy="7" r=".6" fill="currentColor"/></svg></div>',
          '<h1>我的 API Key</h1>',
          '<p class="sub">' + (krow ? '已保存 <b>' + esc(krow.key_masked) + '</b>' : '尚未填写自己的 Key') + '</p>',
          '<input id="k" type="password" placeholder="sk-..." autocomplete="off" spellcheck="false">',
          '<button class="primary" id="save">保存</button>',
          krow ? '<button class="danger" id="del">删除我的 Key</button>' : '',
          '<div id="msg"></div>',
          '<div class="note">Key 加密保存在本站，仅注入到你自己的实例。删除只移除本站副本；要彻底失效请到 DeepSeek 平台吊销。</div>',
          '<div class="foot"><a href="/home/dashboard/">← 返回我的控制台</a></div>',
        ].join('');
        const kjs = [
          'var m=document.getElementById("msg"),k=document.getElementById("k"),sv=document.getElementById("save"),dl=document.getElementById("del");',
          'function done(t,ok){m.textContent=t;if(ok)setTimeout(function(){location.reload();},1200);}',
          'sv.onclick=function(){var v=k.value.trim();if(!v){m.textContent="请先粘贴 key";return;}sv.disabled=true;',
          'fetch("/auth-api/my/key",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({key:v})})',
          '.then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j};});})',
          '.then(function(x){done(x.ok?"已保存":(x.j.error||"保存失败"),x.ok);sv.disabled=false;})',
          '.catch(function(){m.textContent="保存失败";sv.disabled=false;});};',
          'if(dl)dl.onclick=function(){if(!confirm("删除后将无法使用 DSH，确定？"))return;dl.disabled=true;',
          'fetch("/auth-api/my/key/delete",{method:"POST",credentials:"same-origin"})',
          '.then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j};});})',
          '.then(function(x){done(x.ok?"已删除":(x.j.error||"删除失败"),x.ok);dl.disabled=false;})',
          '.catch(function(){m.textContent="删除失败";dl.disabled=false;});};',
        ].join('');
        return send(res, 200, '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noai, noimageai">'
          + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>我的 API Key</title>'
          + FAVICON_LINKS
          + '<style>' + PAGE_CSS + '</style></head><body><div class="box">' + kbody + '</div>'
          + '<script>' + kjs + '</script></body></html>');
      }

      const row = (await pool.query('SELECT key_masked, updated_at FROM user_keys WHERE email=$1', [uk.email])).rows[0] || null;
      const isAdmin = uk.role === 'admin';
      const g = isAdmin ? null : await activeGrant(uk.email);
      const hasOwner = !!ownerKey();
      const inst = dshInstance(uk.email);
      const running = inst ? (inst.port === 3080 ? true : portAlive(inst.port)) : false;

      const levelTxt = ['', 'L1 只读', 'L2 沙箱', 'L3 重负载', 'L4 管理员'];
      const daysLeft = g && g.expires_at ? Math.ceil((new Date(g.expires_at) - Date.now()) / 86400000) : null;
      const runsLeft = g && g.max_runs != null ? Math.max(0, g.max_runs - g.used_runs) : null;

      let permV = '<span class="tag warn">未授权</span>';
      if (isAdmin) permV = '<span class="tag ok">管理员 · 不受限</span>';
      else if (g) permV = '<span class="tag ok">已授权 · ' + (levelTxt[g.level] || 'L' + g.level) + '</span>';

      let keyV = '<span class="tag">未配置</span>';
      if (row) keyV = '<span class="tag ok">我的 key · ' + esc(row.key_masked) + '</span>';
      else if (isAdmin) keyV = hasOwner ? '<span class="tag ok">站长 key</span>' : '<span class="tag warn">未配置</span>';
      else if (g && g.allow_owner_key) keyV = hasOwner ? '<span class="tag ok">站长共享 key</span>' : '<span class="tag bad">站长尚未配置</span>';

      const runV = inst
        ? (running ? '<span class="tag ok">运行中</span>' : '<span class="tag">已停止（访问时自动启动）</span>')
        : '<span class="tag">尚未创建</span>';

      const rows = [
        ['访问权限', permV],
        ['到期', g && g.expires_at ? new Date(g.expires_at).toLocaleDateString('zh-CN') + (daysLeft != null ? ' · 还剩 ' + daysLeft + ' 天' : '') : (isAdmin ? '长期' : '—')],
        ['使用次数', runsLeft != null ? '剩 ' + runsLeft + ' 次' : (isAdmin || g ? '不限' : '—')],
        ['我的 Key', keyV],
        ['我的实例', runV],
      ].map(([k, v]) => '<div class="row"><span class="k">' + k + '</span><span class="v">' + v + '</span></div>').join('');

      const canUse = isAdmin || (g && (row || (g.allow_owner_key && hasOwner)));
      const enter = 'https://dsh.' + (process.env.DSH_HOST || 'your-domain.example') + '/';

      const body = [
        '<div class="icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'
          + '<path d="M15 7a4 4 0 1 0-3.6 5.9L5 19.3V21h2v-2h2v-2h2l1.4-1.4A4 4 0 0 0 15 7Z"/><circle cx="15" cy="7" r=".6" fill="currentColor"/></svg></div>',
        '<h1>我的控制台</h1>',
        '<p class="sub">' + esc(uk.email) + ' · 权限、Key、实例都在这里</p>',
        '<div class="rows">' + rows + '</div>',

        canUse
          ? '<a class="btn" href="' + enter + '">进入 DSH</a>'
          : (g ? '<a class="btn" href="/my-key#key">填写 API Key 后才能使用</a>' : '<a class="btn" href="/dsh-request">申请 DSH 权限</a>'),

        row
          ? '<div class="sep"></div><div class="lbl">更换或删除 Key</div>'
          : '<div class="sep"></div><div class="lbl">' + (g ? '填入你自己的 Key（可选，优先于站长共享）' : '填入你自己的 Key') + '</div>',
        '<input id="k" type="password" placeholder="sk-..." autocomplete="off" spellcheck="false">',
        '<button class="primary" id="save">保存 Key</button>',
        row ? '<button class="danger" id="del">删除我的 Key</button>' : '',
        '<div id="msg"></div>',
        '<div class="note">Key 会加密保存在本站，仅注入到你自己的实例。删除只移除本站副本；要彻底失效请到 DeepSeek 平台吊销。</div>',
        '<div class="foot"><a href="https://your-domain.example/">返回导航页</a></div>',
      ].join('');

      const js = [
        'var m=document.getElementById("msg"),k=document.getElementById("k"),sv=document.getElementById("save"),dl=document.getElementById("del");',
        'function done(t,ok){m.textContent=t;if(ok)setTimeout(function(){location.reload();},1200);}',
        'if(sv)sv.onclick=function(){var v=k.value.trim();if(!v){m.textContent="请先粘贴 key";return;}sv.disabled=true;',
        'fetch("/auth-api/my/key",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({key:v})})',
        '.then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j};});})',
        '.then(function(x){done(x.ok?"已保存":(x.j.error||"保存失败"),x.ok);sv.disabled=false;})',
        '.catch(function(){m.textContent="保存失败";sv.disabled=false;});};',
        'if(dl)dl.onclick=function(){if(!confirm("删除后将无法使用 DSH，确定？"))return;dl.disabled=true;',
        'fetch("/auth-api/my/key/delete",{method:"POST",credentials:"same-origin"})',
        '.then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j};});})',
        '.then(function(x){done(x.ok?"已删除":(x.j.error||"删除失败"),x.ok);dl.disabled=false;})',
        '.catch(function(){m.textContent="删除失败";dl.disabled=false;});};',
      ].join('');

      return send(res, 200, '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="robots" content="noai, noimageai">'
        + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>我的控制台</title>'
        + FAVICON_LINKS
        + '<style>' + PAGE_CSS + '</style></head><body><div class="box">' + body + '</div>'
        + '<script>' + js + '</script></body></html>');
    }

    if (p === '/dsh-nokey') {
      const uk2 = await getSession(req);
      const hasGrantRow = uk2 ? await activeGrant(uk2.email) : null;
      const ownerMissing = !!(hasGrantRow && hasGrantRow.allow_owner_key && !ownerKey());
      const title = ownerMissing ? '管理员尚未配置共享 Key' : '还差一把 API Key';
      const desc = ownerMissing
        ? '你的账号已授权使用站长提供的 Key，但站长还没把 Key 配置到服务器。请联系管理员，或填入你自己的 API Key 直接使用。'
        : '本站不提供公共 Key。填入你自己的 DeepSeek API Key 即可开始使用 —— 它会加密保存在本站，只用于你自己的 DSH 实例。';
      const keyBtn = '<a class="btn" href="' + GATE_PORTAL + '/home/dashboard/key">填写我的 API Key</a>';
      return send(res, 200, gatePage({
        title, eyebrow: 'DSH · API KEY', icon: 'key', h1: title, desc,
        extra: keyBtn, primary: 'ghost', who: uk2 ? uk2.email : '',
      }));
    }

    if (p === '/dsh-request') {
      const us2 = await getSession(req);
      if (!us2) return redirect(res, '/login?next=' + encodeURIComponent('/dsh-request'));
      const info = us2.role === 'admin' ? { has: true, level: 4 } : await grantInfo(us2.email);
      const pend = (await pool.query(
        "SELECT id FROM grant_requests WHERE email=$1 AND status='pending' LIMIT 1", [us2.email])).rowCount > 0;
      const state = us2.role === 'admin' ? 'admin' : info.has ? 'granted' : pend ? 'pending' : 'none';
      const levelTxt = ['', 'L1 只读', 'L2 沙箱执行', 'L3 受限出网', 'L4 管理员'];
      let h1, desc, body = '', scripts = '';
      if (state === 'admin') {
        h1 = '你是管理员，不受限'; desc = '可以直接使用 DSH。';
      } else if (state === 'granted') {
        h1 = '已开通 · ' + (levelTxt[info.level] || 'L' + info.level);
        desc = '剩余 ' + (info.remaining === null ? '不限' : info.remaining + ' 次') + ' · '
          + (info.expires_at ? '到 ' + new Date(info.expires_at).toLocaleString('zh-CN', { hour12: false }) : '长期有效');
      } else if (state === 'pending') {
        h1 = '申请已提交，等待审批'; desc = '管理员处理后会通知你，通常一天内。';
        body = '<div class="panel"><div class="state pending"><i></i><span>正在等待管理员审批</span></div></div>';
      } else {
        h1 = '尚未开通 DSH 访问'; desc = 'DSH 能执行命令、读写文件，所以需要按需申请；批准后会给你一段时间的访问权。';
        body = '<div class="panel" id="panel">' + GRANT_FORM_HTML + '</div>';
        scripts = GRANT_SUBMIT_SCRIPT + "\ndocument.getElementById('apply').hidden=false; bindGrantApply();";
      }
      return send(res, 200, gatePage({
        title: 'DSH 权限', eyebrow: 'DSH · ACCESS', icon: 'lock', h1, desc, body, who: us2.email, scripts,
      }));
    }

    if (p === '/dsh-busy') {
      return send(res, 200, gatePage({
        title: '实例已满', eyebrow: 'DSH · BUSY', icon: 'clock', h1: '当前使用人数已满',
        desc: '同时最多 2 个人使用 DSH 实例（4G 内存限制）。<br>页面每 10 秒自动重试，有人退出后会自动排上。<br>刚开通权限的话，请稍等十几秒再刷新（实例正在创建）。',
        headExtra: '<meta http-equiv="refresh" content="10;url=/">',
      }));
    }

    if (p === '/dsh-warming') {
      return send(res, 200, gatePage({
        title: '正在启动', eyebrow: 'DSH · STARTING', icon: 'ring', h1: '正在准备你的 DSH 实例',
        desc: '实例正在启动，通常十几秒即可完成；页面会自动刷新，就绪后直接进入。',
        headExtra: '<meta http-equiv="refresh" content="1;url=/">',
      }));
    }

    if (p === '/session-watch.js') {
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
      });
      return res.end(SESSION_WATCH_JS);
    }

    if (p === '/forbidden') {
      const s = await getSession(req);
      const host = String(req.headers.host || '').toLowerCase();
      const isDsh = host.startsWith('dsh.');
      const title = isDsh ? '暂无 DSH 访问权限' : '暂无访问权限';
      const desc = isDsh
        ? '你已登录，但当前账号还没有 DSH 访问权限。<br>提交申请并通过管理员审批后，即可访问。'
        : '你已登录，但当前账号没有访问这个页面的权限。<br>需要权限请联系站长。';
      const scripts = `
(function(){
  var isDsh = ISDSH_VALUE;
  var panel=document.getElementById('panel'),state=document.getElementById('state'),stateText=document.getElementById('stateText'),applyBox=document.getElementById('apply'),msg=document.getElementById('msg');
  var LEVELS=['','L1 只读','L2 沙箱','L3 重负载'];
  function setState(text,tone){ stateText.textContent=text; state.className='state '+(tone||''); state.hidden=false; panel.hidden=false; }
  function showForm(){ state.hidden=true; applyBox.hidden=false; panel.hidden=false; }
  fetch('/auth-api/my/grant',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(j){
    if(!j||j.role==='admin')return;
    if(j.grant&&j.grant.has){ setState('你已有 DSH 授权（'+(LEVELS[j.grant.level]||('L'+j.grant.level))+'）','ok'); return; }
    if(j.request&&j.request.status==='pending'){ setState('已提交申请，等待管理员审批','pending'); return; }
    showForm();
  }).catch(function(){ if(isDsh){ showForm(); } });
  bindGrantApply();
})();
`.replace('ISDSH_VALUE', isDsh ? 'true' : 'false');
      return send(res, 403, gatePage({
        title: '无权访问', eyebrow: '403 · FORBIDDEN', icon: 'lock', h1: title, desc, who: s ? s.email : '',
        body: '<div class="panel" id="panel" hidden>' + GRANT_FORM_HTML + '</div>',
        scripts: GRANT_SUBMIT_SCRIPT + scripts,
      }));
    }

    if (p === '/login' && req.method === 'GET') return send(res, 200, loginPage(url.searchParams.get('m'), url.searchParams.get('k')));

    // 导航页顶部账号区用：返回当前会话
    if (p === '/_me') {
      const s = await getSession(req);
      if (s) {
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        return res.end(JSON.stringify({ email: s.email, role: s.role }));
      }
      // 会话已失效：判断是否因账号被停用，便于前端给出明确提示
      let reason = '';
      try {
        const token = getCookie(req, 'dsh_sid');
        if (token) {
          const rr = (await pool.query(
            `SELECT u.status FROM sessions s JOIN users u ON u.email = s.email
             WHERE s.token_hash = $1 ORDER BY s.exp DESC LIMIT 1`, [sha(token)])).rows[0];
          if (rr && rr.status === 'blocked') reason = 'blocked';
        }
      } catch (e) {}
      res.writeHead(401, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      return res.end(JSON.stringify({ error: reason || 'unauthorized' }));
    }

    if (p === '/login' && req.method === 'POST') {
      const f = await readBody(req);
      const email = (f.get('email') || '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return send(res, 400, loginPage('邮箱格式不正确', 'err'));
      if (tooMany('otp:' + email, 3, 10 * 60 * 1000) || tooMany('otpip:' + ip, 8, 10 * 60 * 1000))
        return send(res, 429, loginPage('发送太频繁，请 10 分钟后再试', 'err'));
      const { rows } = await pool.query('SELECT status FROM users WHERE email=$1', [email]);
      // 统一响应：未注册 / 待审核 / 被拒 / 停用 都进同一个验证码页，差异只写审计
      const blocked = !rows.length ? 'unknown' : rows[0].status !== 'active' ? rows[0].status : null;
      if (blocked) {
        audit(email, blocked === 'unknown' ? 'login.unknown' : 'login.blocked',
          blocked === 'unknown' ? null : blocked, ip, req.headers['user-agent']);
        return send(res, 200, verifyPage(email, ''));
      }
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      await pool.query(
        `INSERT INTO otp (email, hash, exp, ip) VALUES ($1,$2, now() + interval '${OTP_TTL_MIN} minutes', $3)`,
        [email, hmac(email + ':' + code), ip]);
      const okMail = await sendMail(email, '登录验证码',
        `你的登录验证码是 ${code}，${OTP_TTL_MIN} 分钟内有效。`,
        `<div style="font:15px/1.6 -apple-system,Segoe UI,sans-serif;color:#1d1d1f">
           <p>登录验证码</p>
           <p style="font:600 30px/1.2 ui-monospace,Menlo,monospace;letter-spacing:.2em">${code}</p>
           <p style="color:#6e6e73;font-size:13px">${OTP_TTL_MIN} 分钟内有效，请勿转发给任何人。</p></div>`);
      if (!okMail) logOtp(email, code);
      audit(email, 'otp.request', okMail ? 'mailed' : 'log', ip, req.headers['user-agent']);
      return send(res, 200, verifyPage(email, okMail ? '' : '邮件发送失败，请联系管理员从服务器日志取码'));
    }

    // 直达验证码页（不重发码）：/login/verify?email=xxx
    if (p === '/login/verify' && req.method === 'GET') {
      const e = String(url.searchParams.get('email') || '').trim().toLowerCase();
      if (!EMAIL_RE.test(e)) return redirect(res, '/login');
      return send(res, 200, verifyPage(e, ''));
    }

    if (p === '/login/verify' && req.method === 'POST') {
      const f = await readBody(req);
      const email = (f.get('email') || '').trim().toLowerCase();
      const code = (f.get('code') || '').trim();
      if (!/^\d{6}$/.test(code)) return send(res, 400, verifyPage(email, '验证码格式不对'));
      const { rows } = await pool.query(
        `SELECT id, hash, tries FROM otp
         WHERE email=$1 AND used=false AND exp > now()
         ORDER BY created_at DESC LIMIT 1`, [email]);
      const acc = otpFails.get(email);
      if (acc && Date.now() - acc.first < FAIL_WINDOW && acc.n >= FAIL_MAX) {
        audit(email, 'otp.locked', 'cumulative=' + acc.n, ip, req.headers['user-agent']);
        return send(res, 429, verifyPage(email, '尝试次数过多，请 30 分钟后再试'));
      }
      if (!rows.length) { audit(email, 'otp.expired', null, ip, req.headers['user-agent']); return send(res, 400, verifyPage(email, '验证码已过期，请重新获取')); }
      const rec = rows[0];
      if (rec.tries >= OTP_MAX_TRY) { audit(email, 'otp.locked', null, ip, req.headers['user-agent']); return send(res, 429, verifyPage(email, '尝试次数过多，请重新获取')); }
      if (rec.hash !== hmac(email + ':' + code)) {
        await pool.query('UPDATE otp SET tries = tries + 1 WHERE id=$1', [rec.id]);
        const prev = otpFails.get(email);
        if (prev && Date.now() - prev.first < FAIL_WINDOW) prev.n += 1;
        else otpFails.set(email, { n: 1, first: Date.now() });
        audit(email, 'otp.fail', 'tries=' + (rec.tries + 1) + ' total=' + otpFails.get(email).n, ip, req.headers['user-agent']);
        return send(res, 401, verifyPage(email, '验证码不正确'));
      }
      await pool.query('UPDATE otp SET used=true WHERE id=$1', [rec.id]);
      otpFails.delete(email);
      await pool.query('UPDATE users SET last_login=now(), last_ip=$2 WHERE email=$1', [email, ip]);
      const token = await newSession(email, ip, req.headers['user-agent']);
      audit(email, 'login', null, ip, req.headers['user-agent']);
      return redirect(res, '/', { 'Set-Cookie': cookie(token, SESSION_TTL_H * 3600) });
    }

    if (p === '/register' && req.method === 'GET')
      return send(res, 200, registerPage(url.searchParams.get('m'), url.searchParams.get('k')));

    if (p === '/register' && req.method === 'POST') {
      const f = await readBody(req);
      const email = (f.get('email') || '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) return send(res, 400, registerPage('邮箱格式不正确', 'err'));
      if (tooMany('reg:' + ip, 10, 60 * 60 * 1000)) return send(res, 429, registerPage('提交太频繁', 'err'));
      const { rows } = await pool.query('SELECT status FROM users WHERE email=$1', [email]);
      if (rows.length) {
        const st = rows[0].status;
        const tip = st === 'active' ? '该邮箱已注册，直接登录即可' : st === 'pending' ? '该邮箱已在审核中' : '该邮箱已被停用';
        return send(res, 409, registerPage(tip, 'err'));
      }
      await pool.query("INSERT INTO users (email, role, status) VALUES ($1,'user','pending')", [email]);
      audit(email, 'register.request', null, ip, req.headers['user-agent']);
      if (!isTestAddr(email)) {
        await sendMail(ADMIN_EMAIL, '新的注册申请：' + email,
          `有人申请注册导航站：${email}\n请到后台审核：https://your-domain.example/admin`,
          `<p>新的注册申请：<b>${esc(email)}</b></p><p><a href="https://your-domain.example/admin">去后台审核</a></p>`);
      }
      return send(res, 200, registerPage('申请已提交，等待管理员审核（通过后会邮件通知）', 'ok'));
    }

    if (p === '/logout') {
      const token = getCookie(req, 'dsh_sid');
      if (token) {
        const st = await getSession(req);
        await pool.query('DELETE FROM sessions WHERE token_hash=$1', [sha(token)]);
        if (st) audit(st.email, 'logout', null, ip, req.headers['user-agent']);
      }
      return redirect(res, '/login', { 'Set-Cookie': cookie('', 0) });
    }

    /* ---- 管理后台 JSON API（供 React 前端） ---- */
    if (p.startsWith('/auth-api/')) {
      const us = await getSession(req);
      if (!us) return json(res, 401, { error: 'unauthorized' });
      // 普通用户可用的接口（其余 /auth-api/ 一律管理员）
      const userApi = p === '/auth-api/my/grant' || p === '/auth-api/grant/request'
        || p === '/auth-api/my/key' || p === '/auth-api/my/key/delete' || p === '/auth-api/my/key-mode'
        || p === '/auth-api/my/touch'
        || p === '/auth-api/my/dsh-status' || p === '/auth-api/my/model-prefs'
        || p === '/auth-api/my/activity' || p === '/auth-api/my/requests'
        || p === '/auth-api/my/instance/restart' || p === '/auth-api/my/sessions' || p === '/auth-api/my/sessions/revoke'
        || p === '/auth-api/my/cua/devices' || p === '/auth-api/my/cua/devices/add' || p === '/auth-api/my/cua/devices/action';
      if (!userApi && us.role !== 'admin') return json(res, 403, { error: 'forbidden' });

      if (p === '/auth-api/admin/stats') {
        const range = String(url.searchParams.get('range') || '14d');
        const scope = String(url.searchParams.get('scope') || 'all');
        const SCOPE = {
          all: ['login', 'register.request'],
          login: ['login'],
          register: ['register.request'],
          otp: ['otp.request'],
          fail: ['login.blocked', 'login.unknown', 'otp.fail', 'otp.expired', 'otp.locked'],
        };
        const acts = SCOPE[scope] || SCOPE.all;

        // 预设区间：{ start, end, bucket, n }
        const R = {
          today:     { start: "date_trunc('day', now())",                                   bucket: 'hour', n: 24 },
          yesterday: { start: "date_trunc('day', now()) - interval '1 day'",
                       end:   "date_trunc('day', now())",                                     bucket: 'hour', n: 24 },
          '7d':      { start: "now() - interval '6 days'",                                  bucket: 'day',  n: 7 },
          '14d':     { start: "now() - interval '13 days'",                                 bucket: 'day',  n: 14 },
          '30d':     { start: "now() - interval '29 days'",                                 bucket: 'day',  n: 30 },
          month:     { start: "date_trunc('month', now())",                                 bucket: 'day',  n: 31 },
          lastMonth: { start: "date_trunc('month', now()) - interval '1 month'",
                       end:   "date_trunc('month', now())",                                   bucket: 'day',  n: 31 },
        };
        const cfg = R[range] || R['14d'];
        const endSql = cfg.end || 'now()';

        const FMT = cfg.bucket === 'hour' ? "'HH24:00'" : "'MM-DD'";
        const sql = `SELECT to_char(date_trunc('${cfg.bucket}', created_at), ${FMT}) AS d,
                            count(*) FILTER (WHERE action = ANY($1))::int AS n,
                            count(*) FILTER (WHERE action = 'login')::int AS lg,
                            count(*) FILTER (WHERE action = 'register.request')::int AS rg
                     FROM audit WHERE created_at >= ${cfg.start} AND created_at < ${endSql}
                     GROUP BY 1`;
        const rows = (await pool.query(sql, [acts])).rows;
        const map = new Map(rows.map((r) => [r.d, r]));

        const p2 = (n) => String(n).padStart(2, '0');
        const series = [];
        if (cfg.bucket === 'hour') {
          for (let h = 0; h < 24; h++) {
            const key = p2(h) + ':00';
            const r = map.get(key) || {};
            series.push({ key, v: Number(r.n || 0), lg: Number(r.lg || 0), rg: Number(r.rg || 0) });
          }
        } else {
          const now = new Date();
          let startAt, stop;
          if (cfg.end) {
            // 有明确结束时间（昨天 / 上月）
            stop = new Date(now);
            if (range === 'lastMonth') {
              startAt = new Date(now.getFullYear(), now.getMonth() - 1, 1);
              stop = new Date(now.getFullYear(), now.getMonth(), 1);
            } else {                       // yesterday
              startAt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
              stop = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            }
          } else if (range === 'month') {
            startAt = new Date(now.getFullYear(), now.getMonth(), 1);
            stop = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
          } else {
            const m = cfg.start.match(/'(\d+) days'/);
            const back = m ? Number(m[1]) : 13;
            startAt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
            stop = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
          }
          const days = [];
          const cur = new Date(startAt);
          while (cur < stop && days.length < 40) {
            days.push(`${p2(cur.getMonth() + 1)}-${p2(cur.getDate())}`);
            cur.setDate(cur.getDate() + 1);
          }
          days.forEach((key) => {
            const r = map.get(key) || {};
            series.push({ key, v: Number(r.n || 0), lg: Number(r.lg || 0), rg: Number(r.rg || 0) });
          });
        }

        const counts = { pending: 0, active: 0, blocked: 0, rejected: 0 };
        (await pool.query('SELECT status, count(*)::int AS n FROM users GROUP BY status')).rows
          .forEach((r) => { counts[r.status] = r.n; });

        const today = (await pool.query(
          `SELECT count(*) FILTER (WHERE action='login')::int AS logins,
                  count(*) FILTER (WHERE action='otp.request')::int AS otps
           FROM audit WHERE created_at > now() - interval '1 day'`)).rows[0];

        const sy = sysinfo();
        return json(res, 200, {
          email: us.email,
          range, scope, bucket: cfg.bucket,
          counts,
          today: { logins: today.logins || 0, otps: today.otps || 0 },
          series,
          sys: {
            cpu: sy.cpu, cores: sy.cores, load: Number(sy.load.toFixed(2)),
            memPct: sy.memPct, memTxt: sy.memTxt,
            diskPct: sy.diskPct, diskTxt: sy.diskTxt,
            uptime: sy.uptimeTxt,
            svc: {
              nginx: sy.svc.nginx, auth: sy.svc['dsh-auth'], docker: sy.svc.docker,
              pg: sy.pg === 'running', smtp: !!mailer,
            },
          },
        });
      }

      if (p === '/auth-api/admin/users') {
        const rows = (await pool.query(
          `SELECT u.email, u.role, u.status, u.created_at, u.last_login, u.last_ip,
                  (SELECT count(*) FROM sessions s WHERE s.email = u.email AND s.exp > now())::int AS online
           FROM users u ORDER BY
           CASE u.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 WHEN 'blocked' THEN 2 ELSE 3 END,
           u.created_at DESC`)).rows;
        return json(res, 200, { me: us.email, users: rows });
      }

      if (p === '/auth-api/admin/logs') {
        const limit = Math.min(500, Math.max(1, Number(url.searchParams.get('limit') || 80)));
        const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
        const group = String(url.searchParams.get('group') || 'all');
        const q = String(url.searchParams.get('q') || '').trim();
        const actor = String(url.searchParams.get('actor') || '').trim().toLowerCase();
        const from = String(url.searchParams.get('from') || '').trim();
        const to = String(url.searchParams.get('to') || '').trim();
        const GROUPS = LOG_GROUPS;
        const cond = []; const args = [];
        const push = (v) => { args.push(v); return '$' + args.length; };
        if (group === 'other') cond.push('NOT (action = ANY(' + push(LOG_KNOWN_ACTIONS) + '))');
        else if (GROUPS[group]) cond.push('action = ANY(' + push(GROUPS[group]) + ')');
        if (actor) cond.push('lower(actor) = ' + push(actor));
        if (from) cond.push('created_at >= ' + push(from) + '::timestamptz');
        if (to) cond.push('created_at < ' + push(to) + '::timestamptz');
        if (q) {
          const ph = push('%' + q.replace(/[%_]/g, '') + '%');
          cond.push('(actor ILIKE ' + ph + ' OR detail ILIKE ' + ph + ' OR ip ILIKE ' + ph + ' OR action ILIKE ' + ph + ')');
        }
        const w = cond.length ? ' WHERE ' + cond.join(' AND ') : '';
        const total = Number((await pool.query('SELECT count(*)::int AS n FROM audit' + w, args)).rows[0].n);
        const lim = push(limit); const off = push(offset);
        const rows = (await pool.query(
          'SELECT actor, action, detail, ip, ua, created_at FROM audit' + w + ' ORDER BY id DESC LIMIT ' + lim + ' OFFSET ' + off,
          args)).rows;

        // 各分类总数（一次聚合，少来回）
        const agg = (await pool.query(
          `SELECT action, count(*)::int AS n FROM audit GROUP BY action`)).rows;
        const byAct = Object.fromEntries(agg.map((r) => [r.action, r.n]));
        const counts = { all: agg.reduce((a, r) => a + r.n, 0) };
        for (const [k, list] of Object.entries(GROUPS || {})) {
          counts[k] = list.reduce((a, x) => a + (byAct[x] || 0), 0);
        }
        const knownActSet = new Set(LOG_KNOWN_ACTIONS);
        const unclassifiedArr = agg.filter((r) => !knownActSet.has(r.action));
        counts.other = unclassifiedArr.reduce((a, r) => a + r.n, 0);
        const gmapLogs = await geoMapOf(rows);
        return json(res, 200, {
          group, counts, total, offset, limit,
          unclassified: unclassifiedArr.map((r) => ({ action: r.action, n: r.n })),
          logs: rows.map((r) => ({ ...r, device: deviceOf(r.ua), geo: gmapLogs.get(r.ip) || null })),
        });
      }

      if (p === '/auth-api/admin/export') {
        const type = String(url.searchParams.get('type') || 'logs');
        const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');

        if (type === 'logs') {
          const group = String(url.searchParams.get('group') || 'all');
          const acts = LOG_GROUPS[group];
          let rows;
          if (group === 'other') {
            rows = await pool.query(
              `SELECT created_at, action, actor, detail, ip, ua FROM audit
               WHERE NOT (action = ANY($1)) ORDER BY id DESC LIMIT 5000`, [LOG_KNOWN_ACTIONS]);
          } else {
            rows = await pool.query(
              acts
                ? `SELECT created_at, action, actor, detail, ip, ua FROM audit
                   WHERE action = ANY($1) ORDER BY id DESC LIMIT 5000`
                : `SELECT created_at, action, actor, detail, ip, ua FROM audit
                   ORDER BY id DESC LIMIT 5000`, acts ? [acts] : []);
          }
          const head = [['时间', '动作', '动作码', '操作者', '对象/详情', 'IP', '设备', 'User-Agent']];
          const body = rows.rows.map((r) => [
            new Date(r.created_at).toLocaleString('zh-CN', { hour12: false }),
            (NAME_OF[r.action] || r.action), r.action, r.actor, r.detail, r.ip,
            deviceOf(r.ua), r.ua,
          ]);
          const fmt = String(url.searchParams.get('format') || 'xlsx');
          const sheetRows = head.concat(body);
          if (fmt === 'csv') {
            csvHeaders(res, `logs-${group}-${stamp}.csv`);
            return res.end(toCsv(sheetRows));
          }
          return sendSheet(res, `日志-${group}-${stamp}.xlsx`, [{
            name: '操作日志',
            rows: sheetRows,
            cols: [20, 14, 18, 28, 28, 17, 24, 62],
          }], `logs-${group}-${stamp}.xlsx`);
        }

        if (type === 'health') {
          const h = await health();
          const head = [['分类', '名称', '状态', '端口', 'PID', '内存', '运行时长', '重启次数', '详情']];
          const svc = h.services.map((x) => [
            '服务', x.label, x.ok ? '正常' : '异常',
            (x.ports || []).join(' / '), x.pid || '', x.rss ? x.rss + ' MB' : (x.mem || ''),
            x.since ? new Date(x.since).toLocaleString('zh-CN', { hour12: false }) : '',
            x.restarts === null || x.restarts === undefined ? '' : x.restarts,
            x.detail || x.image || '',
          ]);
          const probe = h.probes.map((x) => ['探测', x.name, x.code ? 'HTTP ' + x.code : '无响应', '', '', x.ms + ' ms', '', '', '']);
          const sys = [
            ['系统', '主机', h.host, '', '', '', '', '', ''],
            ['系统', '系统版本', h.os, '', '', '', '', '', ''],
            ['系统', '内核', h.kernel, '', '', '', '', '', ''],
            ['系统', '运行时长', h.uptime, '', '', '', '', '', ''],
            ['系统', '负载 1/5/15', h.load.join(' / '), '', '', '', '', '', ''],
            ['系统', '内存', h.mem.used + ' / ' + h.mem.total + ' MB', '', '', '', '', '', ''],
            ['系统', '磁盘', h.disk.usedGb + ' / ' + h.disk.totalGb + ' GB (' + h.disk.pct + '%)', '', '', '', '', '', ''],
            ['数据库', '版本', h.db.version || '', '', '', '', '', '', ''],
            ['数据库', '占用', h.db.size || '', '', '', '', '', '', ''],
            ['数据库', '连接数', h.db.conns ?? '', '', '', '', '', '', ''],
          ];
          const fmt = String(url.searchParams.get('format') || 'xlsx');
          const rows = head.concat(sys, svc, probe);
          if (fmt === 'csv') {
            csvHeaders(res, `health-${stamp}.csv`);
            return res.end(toCsv(rows));
          }
          return sendSheet(res, `服务监控-${stamp}.xlsx`, [
            { name: '系统概览', rows: [
                ['项目', '值'],
                ['主机', h.host], ['系统', h.os], ['内核', h.kernel],
                ['运行时长', h.uptime], ['负载 1/5/15', h.load.join(' / ')],
                ['内存', h.mem.used + ' / ' + h.mem.total + ' MB'],
                ['磁盘', h.disk.usedGb + ' / ' + h.disk.totalGb + ' GB (' + h.disk.pct + '%)'],
                ['数据库版本', h.db.version || ''], ['数据库占用', h.db.size || ''],
                ['数据库连接', h.db.conns ?? ''], ['审计记录', h.db.audit ?? ''],
              ], cols: [18, 46] },
            { name: '服务', rows: [
                ['服务', '状态', '端口', 'PID', '内存', '运行时长', '重启次数', '详情'],
                ...h.services.map((x) => [
                  x.label, x.ok ? '正常' : '异常', (x.ports || []).join(' / '),
                  x.pid || '', x.rss ? x.rss + ' MB' : (x.mem || ''),
                  x.since ? new Date(x.since).toLocaleString('zh-CN', { hour12: false }) : '',
                  x.restarts ?? '', x.detail || x.image || '',
                ]),
              ], cols: [16, 10, 16, 10, 22, 22, 12, 30] },
            { name: '探测', rows: [
                ['探测点', '状态码', '耗时'],
                ...h.probes.map((x) => [x.name, x.code || '无响应', x.ms != null ? x.ms + ' ms' : '—']),
              ], cols: [18, 12, 12] },
          ], `health-${stamp}.xlsx`);
        }

        return json(res, 400, { error: 'unknown type' });
      }

      if (p === '/auth-api/admin/serverlog') {
        const src = String(url.searchParams.get('src') || 'dsh-auth');
        const lines = Math.min(500, Math.max(20, Number(url.searchParams.get('lines') || 200)));
        const defs = LOG_SOURCE_DEFS;
        const def = defs.find((d) => d.id === src);
        if (!def) return json(res, 400, { error: 'bad source' });
        const users = listLogUsers();
        let cmd = def.cmd(lines);
        let selectedUser = null;
        const unit = String(url.searchParams.get('unit') || '').trim();
        if (src === 'dsh-users' && unit) {
          selectedUser = users.find((u) => u.unit === unit) || null;
          if (!selectedUser) return json(res, 400, { error: 'bad unit' });
          cmd = `journalctl -u dsh-user@${selectedUser.unit} -n ${lines} --no-pager -o short-iso 2>/dev/null || echo '(暂无该用户实例日志)'`;
        }
        const out = await shAsync(cmd, 8000);
        const text = out.replace(/\x1b\[[0-9;]*m/g, '');
        return json(res, 200, {
          src, label: selectedUser ? ('用户实例 · ' + selectedUser.email) : def.label, lines,
          unit: selectedUser ? selectedUser.unit : '',
          sources: defs.map((d) => ({ id: d.id, label: d.label })),
          users,
          text: text || '(空)',
        });
      }

      /* ---- DSH 侧栏：用量 / 密钥来源 / 余额（非管理员自己的 key 才查余额） ---- */
      if (p === '/auth-api/my/dsh-status' && req.method === 'GET') {
        if (us.role === 'admin') {
          let adminKey = null;
          try { adminKey = await adminKeyReport(); } catch (e) { adminKey = null; }
          const enabled = await getModelEnabled(us.email);
          const akey = await adminEffectiveKeyValue();
          const minfo = await fetchDeepSeekModels(akey);
          return json(res, 200, {
            ok: true, role: 'admin', admin: true, email: ADMIN_EMAIL, grant: null,
            key_source: adminKey && adminKey.effective ? adminKey.effective.id : 'none',
            key_label: adminKey && adminKey.effective ? adminKey.effective.origin_label : '未检测到',
            key_masked: adminKey && adminKey.effective ? adminKey.effective.masked : null,
            balance: null, pending_request: null, latest_request: null,
            deepseek_enabled: enabled, models: minfo.models || [], models_error: minfo.error || null,
            owner_key_available: !!ownerKey(),
            admin_key: adminKey,
          });
        }
        const g = await activeGrant(us.email);
        const eff = await effectiveKey(us.email);
        let keySource = 'none', keyLabel = '未配置密钥', keyMasked = null;
        if (eff && eff.key) {
          if (eff.source === 'own') { keySource = 'own'; keyLabel = '我的密钥'; } else { keySource = 'owner'; keyLabel = '站长密钥'; }
        }
        if (keySource === 'own') {
          try { const kr = await pool.query('SELECT key_masked FROM user_keys WHERE email=$1', [us.email]); keyMasked = kr.rows[0] ? kr.rows[0].key_masked : null; } catch (e) {}
        }
        let balance = null;
        if (keySource === 'own') balance = await ownKeyBalance(eff.key);   // 站长 key 不返回余额
        const pr = (await pool.query("SELECT id,reason,status,created_at FROM grant_requests WHERE email=$1 AND status='pending' ORDER BY id DESC LIMIT 1", [us.email])).rows[0] || null;
        const lr = (await pool.query("SELECT id,reason,status,reviewed_at,created_at FROM grant_requests WHERE email=$1 ORDER BY id DESC LIMIT 1", [us.email])).rows[0] || null;
        const enabled = await getModelEnabled(us.email);
        const minfo = await fetchDeepSeekModels(eff && eff.key ? eff.key : null);
        return json(res, 200, {
          ok: true, role: 'user', admin: false, email: us.email,
          grant: g ? { id: g.id, level: g.level, max_runs: g.max_runs, used_runs: g.used_runs, remaining: g.max_runs == null ? null : Math.max(0, g.max_runs - g.used_runs), exhausted: g.max_runs != null && g.used_runs >= g.max_runs, expires_at: g.expires_at, allow_owner_key: !!g.allow_owner_key } : null,
          key_source: keySource, key_label: keyLabel, key_masked: keyMasked,
          balance, pending_request: pr, latest_request: lr,
          deepseek_enabled: enabled, models: minfo.models || [], models_error: minfo.error || null,
          owner_key_available: !!ownerKey(),
          key_mode: await getUserKeyMode(us.email),
          own_key_saved: !!(await ownKey(us.email)),
        });
      }

      /* ---- 我自己的授权 ---- */
      if (p === '/auth-api/admin/key-help' && req.method === 'GET') {
        const cur = await getKeyHelpConfig();
        return json(res, 200, { ok: true, config: cur.config, defaults: normalizeKeyHelp(null), updated_at: cur.updated_at });
      }
      if (p === '/auth-api/admin/key-help' && req.method === 'POST') {
        const body = await readJsonBody(req);
        if (!body || typeof body.config !== 'object' || body.config === null) return json(res, 400, { error: '缺少 config' });
        const linkErr = validateKeyHelpLinks(body.config.links);
        if (linkErr) return json(res, 400, { error: linkErr });
        const cfg = await setKeyHelpConfig(body.config);
        audit(us.email, 'console.key_help_updated', '更新 API Key 帮助内容', ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, config: cfg, defaults: normalizeKeyHelp(null), updated_at: new Date().toISOString() });
      }

      if (p === '/auth-api/my/key-mode' && req.method === 'POST') {
        if (us.role === 'admin') return json(res, 400, { error: '管理员请使用管理员生效 Key 切换' });
        const body = await readJsonBody(req);
        const mode = body && (body.mode === 'owner' || body.mode === 'own') ? body.mode : null;
        if (!mode) return json(res, 400, { error: 'mode 必须是 own 或 owner' });
        const own = await ownKey(us.email);
        const g = await activeGrant(us.email);
        const owner = ownerKey();
        if (mode === 'owner') {
          if (!(g && g.allow_owner_key)) return json(res, 400, { error: '管理员未授权使用站长共享 Key' });
          if (!owner) return json(res, 400, { error: '站长尚未配置共享 Key' });
        } else if (!own) {
          return json(res, 400, { error: '请先在控制台保存自己的 API Key' });
        }
        const prev = await resolveUserKey(us.email);
        if (prev.mode === mode && prev.source === mode) {
          return json(res, 200, { ok: true, key_mode: mode, key_source: prev.source, restarted: false, unchanged: true });
        }
        const targetKey = mode === 'owner' ? owner : own;
        await setUserKeyMode(us.email, mode);
        const inst = dshInstance(us.email);
        let restarted = false;
        if (inst && inst.port !== 3080) {
          await syncOrdinaryUserEnv(us.email, inst.user);
          const running = runningInstanceUsers().includes(inst.user) || portAlive(inst.port);
          if (running) {
            dshLastUse.set(us.email, Date.now());
            restarted = await execP(`systemctl restart dsh-user@${inst.user}`, 20000);
          }
        }
        audit(us.email, 'key.mode', mode + ' ' + maskKey(targetKey), ip, req.headers['user-agent']);
        const after = await resolveUserKey(us.email);
        return json(res, 200, { ok: true, key_mode: mode, key_source: after.source, restarted });
      }

      if (p === '/auth-api/my/touch' && req.method === 'POST') {
        // DSH 页面内的真实用户交互心跳（前端已做节流）；只刷新空闲计时，不写审计、不影响授权次数
        const ti = dshInstance(us.email);
        if (ti && ti.port !== 3080) dshLastUse.set(us.email, Date.now());
        return json(res, 200, { ok: true });
      }

      if (p === '/auth-api/my/model-prefs' && req.method === 'GET') {
        return json(res, 200, { ok: true, deepseek_enabled: await getModelEnabled(us.email) });
      }
      if (p === '/auth-api/my/model-prefs' && req.method === 'POST') {
        const body = await readJsonBody(req);
        if (typeof body.enabled !== 'boolean') return json(res, 400, { error: 'enabled 必须是布尔值' });
        await setModelEnabled(us.email, body.enabled);
        audit(us.email, 'model.toggle', 'deepseek ' + (body.enabled ? 'enabled' : 'disabled'), ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, deepseek_enabled: await getModelEnabled(us.email) });
      }

      if (p === '/auth-api/my/key' && req.method === 'GET') {
        const row = (await pool.query('SELECT key_masked, created_at, updated_at FROM user_keys WHERE email=$1', [us.email])).rows[0] || null;
        const g = await activeGrant(us.email);
        let adminInfo = null;
        if (us.role === 'admin') {
          try {
            const rep = await adminKeyReport();
            adminInfo = { mode: rep.mode, effective: rep.effective, console_status: rep.console_status, system_status: rep.system_status, warnings: rep.warnings, has_own_key: rep.sources.console.configured, system_masked: rep.sources.system.configured ? rep.sources.system.masked : null };
          } catch (e) {}
        }
        return json(res, 200, {
          has: !!row,
          masked: row ? row.key_masked : null,
          created_at: row ? row.created_at : null,
          updated_at: row ? row.updated_at : null,
          allow_owner_key: !!(g && g.allow_owner_key),
          owner_key_available: !!ownerKey(),
          is_admin: us.role === 'admin',
          admin_key: adminInfo,
          key_mode: us.role === 'admin' ? 'own' : await getUserKeyMode(us.email),
          effective_source: us.role === 'admin' ? null : (await resolveUserKey(us.email)).source,
          key_help: resolveKeyHelpForUser((await getKeyHelpConfig()).config, us.role === 'admin'),
        });
      }

      if (p === '/auth-api/my/key' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const plain = String(body.key || '').trim();
        if (!KEY_RE.test(plain)) return json(res, 400, { error: '格式不对，应以 sk- 开头且至少 19 位' });
        const isAdminRole = us.role === 'admin';
        let adminMode = null;
        if (isAdminRole) {
          adminMode = await getAdminKeyMode();
          const v = await validateDeepSeekKey(plain);
          if (!v.ok) return json(res, 400, { error: v.error || '该 Key 未通过 DeepSeek 校验，未保存' });
        }
        const masked = maskKey(plain);
        await pool.query(
          `INSERT INTO user_keys (email, key_cipher, key_masked, updated_at)
           VALUES ($1,$2,$3, now())
           ON CONFLICT (email) DO UPDATE SET key_cipher=$2, key_masked=$3, updated_at=now()`,
          [us.email, encryptKey(plain), masked]);
        audit(us.email, 'key.saved', masked, ip, req.headers['user-agent']);
        if (isAdminRole) {
          // 默认系统主 Key：当前模式为 own 时立即应用并重启 dsh-web；模式为 system 时只保存备用，不打断管理员 DSH
          let applied = false;
          if (adminMode === 'own') {
            try { const r = await applyAdminDshKey('own'); applied = !!r.applied; } catch (e) { applied = false; }
          }
          return json(res, 200, { ok: true, masked, is_admin: true, admin_mode: adminMode, applied });
        }
        const curMode = await getUserKeyMode(us.email);
        const cg = await activeGrant(us.email);
        const ownerActive = !!(curMode === 'owner' && cg && cg.allow_owner_key && ownerKey());
        if (ownerActive) {
          // 当前使用站长共享 Key：新保存/更新的自己的 Key 先作为备用，不覆盖正在使用的 env
          return json(res, 200, { ok: true, masked, key_mode: 'owner', applied: false });
        }
        if (curMode === 'owner') await setUserKeyMode(us.email, 'own');
        const inst = dshInstance(us.email);
        let applied = false;
        if (inst && inst.port !== 3080) {
          await syncOrdinaryUserEnv(us.email, inst.user);
          exec(`systemctl restart dsh-user@${inst.user}`, () => {});
          applied = true;
        }
        return json(res, 200, { ok: true, masked, key_mode: 'own', applied });
      }

      if (p === '/auth-api/my/key/delete' && req.method === 'POST') {
        const r = await pool.query('DELETE FROM user_keys WHERE email=$1', [us.email]);
        audit(us.email, 'key.deleted', String(r.rowCount), ip, req.headers['user-agent']);
        if (us.role === 'admin') {
          const mode = await getAdminKeyMode();
          let fallback = null, applied = false;
          if (mode === 'own') {
            // 删除正在使用的管理员自己的 Key → 自动回退系统主 Key 并重启 dsh-web
            fallback = ownerKey() ? 'system' : 'none';
            if (fallback === 'system') {
              try { const rr = await applyAdminDshKey('system'); applied = !!rr.applied; } catch (e) { applied = false; }
            } else {
              dropKeyEnv('dsh'); await setAdminKeyMode('system');
              try { exec('systemctl restart dsh-web', () => {}); } catch (e) {}
            }
          }
          return json(res, 200, { ok: true, is_admin: true, admin_mode: fallback || mode, fallback, applied });
        }
        const rk = await resolveUserKey(us.email);
        const inst = dshInstance(us.email);
        if (inst && inst.port !== 3080) {
          const synced = await syncOrdinaryUserEnv(us.email, inst.user);
          if (synced.key) {
            const running = runningInstanceUsers().includes(inst.user) || portAlive(inst.port);
            if (running) {
              dshLastUse.set(us.email, Date.now());
              try { exec(`systemctl restart dsh-user@${inst.user}`, () => {}); } catch (e) {}
            }
          } else {
            exec(`systemctl stop dsh-user@${inst.user}`, () => {});
          }
        }
        return json(res, 200, { ok: true, key_mode: rk.mode, effective_source: rk.source });
      }

      if (p === '/auth-api/my/sessions') {
        const ck = String(req.headers.cookie || '');
        const mm = ck.match(/(?:^|;\s*)dsh_sid=([^;]+)/);
        const cur = mm ? sha(decodeURIComponent(mm[1])) : '';
        const rr = await pool.query(
          `SELECT id, created_at, exp, ip, ua, last_seen, (token_hash=$2) AS current
           FROM sessions WHERE email=$1 AND exp > now() ORDER BY created_at DESC`, [us.email, cur]);
        const gmap = await geoMapOf(rr.rows);
        return json(res, 200, { items: rr.rows.map((r) => ({ ...r, geo: gmap.get(r.ip) || null })) });
      }

      if (p === '/auth-api/my/sessions/revoke' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const ck = String(req.headers.cookie || '');
        const mm = ck.match(/(?:^|;\s*)dsh_sid=([^;]+)/);
        const cur = mm ? sha(decodeURIComponent(mm[1])) : '';
        let r2;
        if (body.id) {
          r2 = await pool.query('DELETE FROM sessions WHERE email=$1 AND id=$2 AND token_hash<>$3', [us.email, Number(body.id), cur]);
        } else {
          r2 = await pool.query('DELETE FROM sessions WHERE email=$1 AND token_hash<>$2', [us.email, cur]);
        }
        audit(us.email, 'session.revoke', String(r2.rowCount), ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, revoked: r2.rowCount });
      }
      if (p === '/auth-api/my/activity') {
        const prefix = String(url.searchParams.get('prefix') || '').trim();
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 30)));
        const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
        const cond = ['actor=$1']; const args = [us.email];
        if (prefix) { args.push(prefix.replace(/%/g, '') + '%'); cond.push('action LIKE $' + args.length); }
        const w = cond.join(' AND ');
        const total = Number((await pool.query('SELECT count(*)::int AS n FROM audit WHERE ' + w, args)).rows[0].n);
        args.push(limit); args.push(offset);
        const r2 = await pool.query(
          'SELECT action, detail, ip, ua, created_at FROM audit WHERE ' + w + ' ORDER BY id DESC LIMIT $' + (args.length - 1) + ' OFFSET $' + args.length, args);
        const gmap = await geoMapOf(r2.rows);
        return json(res, 200, { items: r2.rows.map((r) => ({ ...r, device: deviceOf(r.ua), geo: gmap.get(r.ip) || null })), total, limit, offset });
      }

      if (p === '/auth-api/my/requests') {
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20) || 20));
        const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
        const total = Number((await pool.query(
          'SELECT count(*)::int AS n FROM grant_requests WHERE email=$1', [us.email])).rows[0].n);
        const r2 = await pool.query(
          `SELECT id, status, reason, created_at, reviewed_at FROM grant_requests WHERE email=$1 ORDER BY id DESC LIMIT $2 OFFSET $3`,
          [us.email, limit, offset]);
        return json(res, 200, { items: r2.rows, total, limit, offset });
      }

      if (p === '/auth-api/my/instance/restart' && req.method === 'POST') {
        const inst = dshInstance(us.email);
        if (!inst) return json(res, 400, { error: '你还没有实例，请先申请权限' });
        if (us.role !== 'admin') {
          const g2 = await activeGrant(us.email);
          if (!g2) return json(res, 403, { error: '没有有效授权' });
          const eff2 = await effectiveKey(us.email);
          if (!eff2) return json(res, 403, { error: '请先填写 API Key' });
        }
        const unit = inst.port === 3080 ? 'dsh-web' : 'dsh-user@' + inst.user;
        exec('systemctl restart ' + unit, () => {});
        audit(us.email, 'instance.restart', unit, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true });
      }

      if (p === '/auth-api/my/grant') {
        const info = await grantInfo(us.email);
        const req = (await pool.query(
          `SELECT id, status, reason, created_at FROM grant_requests
           WHERE email = $1 ORDER BY id DESC LIMIT 1`, [us.email])).rows[0] || null;
        return json(res, 200, {
          email: us.email, role: us.role,
          grant: info,
          instance: (() => { const i = dshInstance(us.email); if (!i) return null; const run = i.port === 3080 ? true : (instanceRunning(i) || portAlive(i.port)); let mem = null, started = null; try { const u = i.port === 3080 ? 'dsh-web' : 'dsh-user@' + i.user; mem = Number(sh(`systemctl show -p MemoryCurrent --value ${u}`, '', 2000).trim()) || null; started = sh(`systemctl show -p ActiveEnterTimestamp --value ${u}`, '', 2000).trim() || null; } catch (e) {} let last = dshLastUse.get(us.email) || 0; if (run && us.role !== 'admin' && !last) { last = Date.now(); dshLastUse.set(us.email, last); } return { running: run, memory: mem, started: started, idle_left: run && us.role !== 'admin' && last ? Math.max(0, Math.ceil((last + IDLE_MS - Date.now()) / 1000)) : null }; })() ,
          request: req,
          canApply: us.role !== 'admin' && !info.has && (!req || req.status === 'pending' ? !req || req.status !== 'pending' : true),
        });
      }

      if (p === '/auth-api/grant/request' && req.method === 'POST') {
        if (us.role === 'admin') return json(res, 400, { error: '管理员无需申请' });
        const body = await readJsonBody(req);
        const reason = String(body.reason || '')
          .replace(/[\u0000-\u001f\u007f]/g, ' ')
          .trim()
          .slice(0, 500);
        if (reason.length < 2) return json(res, 400, { error: '请说明用途（至少 2 个字）' });
        const curG = await activeGrant(us.email);
        if (curG && (curG.max_runs == null || curG.used_runs < curG.max_runs)) return json(res, 400, { error: '你已有有效授权且还有剩余次数' });
        const pending = await pool.query(
          "SELECT id FROM grant_requests WHERE email=$1 AND status='pending' LIMIT 1", [us.email]);
        if (pending.rowCount) return json(res, 400, { error: '已有待审批的申请' });
        const r = await pool.query(
          `INSERT INTO grant_requests (email, reason) VALUES ($1,$2) RETURNING id`, [us.email, reason]);
        audit(us.email, 'grant.request', 'dsh.access', ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, id: r.rows[0].id });
      }

      /* ---- 管理员：授权管理 ---- */
      if (p === '/auth-api/admin/governance' && req.method === 'GET') {
        return json(res, 200, await pluginGovernancePayload());
      }

      if (p === '/auth-api/admin/governance/global' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const tier = String(body.tier || '');
        if (!GOV_GLOBAL_TIERS.includes(tier)) return json(res, 400, { error: '全局默认档位只能是 self、whitelist 或 locked' });
        const snap = await pluginGovSnapshot();
        await pool.query(
          `INSERT INTO plugin_governance(scope,tier,updated_at,updated_by) VALUES($1,$2,now(),$3)
           ON CONFLICT(scope) DO UPDATE SET tier=EXCLUDED.tier, updated_at=now(), updated_by=EXCLUDED.updated_by`,
          [GOV_GLOBAL_SCOPE, tier, us.email]);
        const next = await syncPluginPolicies();
        // 只有跟随全局的用户受影响（显式 self/whitelist/locked 的用户不被这次默认值改动）
        const mapped = govUsersMap();
        const affected = mapped.filter((m) => (snap.overrides.get(m.email) || 'inherit') === 'inherit').map((m) => m.email);
        const restarted = govRestartUsers(affected);
        audit(us.email, 'admin.plugin_governance', '全局默认模式=' + tier + '；重启实例 ' + restarted + ' 个', ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, restarted, ...(await pluginGovernancePayload()) });
      }

      if (p === '/auth-api/admin/governance/user' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').toLowerCase();
        const tier = String(body.tier || '');
        if (!email || !GOV_USER_TIERS.includes(tier)) return json(res, 400, { error: '无效的用户档位' });
        if (email === ADMIN_EMAIL) return json(res, 400, { error: '管理员不受普通用户档位约束' });
        const target = (await pool.query('SELECT email,role,status FROM users WHERE email=$1', [email])).rows[0];
        if (!target || !['active', 'blocked'].includes(target.status)) return json(res, 404, { error: '该邮箱尚未通过注册审核，不是系统用户' });
        if (target.role === 'admin') return json(res, 400, { error: '不能给管理员账号设置普通用户档位' });
        const snap = await pluginGovSnapshot();
        const beforeTier = govEffectiveTier(email, snap);
        await pool.query(
          `INSERT INTO plugin_governance(scope,tier,updated_at,updated_by) VALUES($1,$2,now(),$3)
           ON CONFLICT(scope) DO UPDATE SET tier=EXCLUDED.tier, updated_at=now(), updated_by=EXCLUDED.updated_by`,
          [email, tier, us.email]);
        const next = await syncPluginPolicies();
        const afterTier = govEffectiveTier(email, next);
        const restarted = (beforeTier !== afterTier) ? govRestartUsers([email]) : 0;
        audit(us.email, 'admin.plugin_governance', email + ' 档位=' + tier + '（生效=' + afterTier + '）；重启实例 ' + restarted + ' 个', ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, restarted, ...(await pluginGovernancePayload()) });
      }

      if (p === '/auth-api/admin/governance/users/batch' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const tier = String(body.tier || '');
        const emails = [...new Set((Array.isArray(body.emails) ? body.emails : []).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))];
        if (!emails.length) return json(res, 400, { error: '请先选择要设置的用户' });
        if (emails.length > 500) return json(res, 400, { error: '单次最多批量设置 500 个用户' });
        if (!GOV_USER_TIERS.includes(tier)) return json(res, 400, { error: '无效的用户档位' });
        if (emails.includes(ADMIN_EMAIL)) return json(res, 400, { error: '管理员不受普通用户档位约束' });
        const rows = (await pool.query("SELECT email,role,status FROM users WHERE email = ANY($1::text[])", [emails])).rows;
        const valid = new Set(rows.filter((r) => r.role !== 'admin' && ['active', 'blocked'].includes(r.status)).map((r) => String(r.email).toLowerCase()));
        for (const m of govUsersMap()) if (m.email && m.email !== ADMIN_EMAIL) valid.add(m.email);
        const invalid = emails.filter((e) => !valid.has(e));
        if (invalid.length) return json(res, 400, { error: '包含无效或未通过审核的用户：' + invalid.slice(0, 3).join('、') + (invalid.length > 3 ? ' 等' : '') });
        const snap = await pluginGovSnapshot();
        const before = new Map(emails.map((e) => [e, govEffectiveTier(e, snap)]));
        for (const email of emails) {
          await pool.query(
            `INSERT INTO plugin_governance(scope,tier,updated_at,updated_by) VALUES($1,$2,now(),$3)
             ON CONFLICT(scope) DO UPDATE SET tier=EXCLUDED.tier, updated_at=now(), updated_by=EXCLUDED.updated_by`,
            [email, tier, us.email]);
        }
        const next = await syncPluginPolicies();
        const affected = emails.filter((e) => before.get(e) !== govEffectiveTier(e, next));
        const restarted = govRestartUsers(affected);
        audit(us.email, 'admin.plugin_governance_batch', `${emails.length} 个用户档位=${tier}；重启实例 ${restarted} 个`, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, updated: emails.length, restarted, ...(await pluginGovernancePayload()) });
      }

      if (p === '/auth-api/admin/governance/whitelist' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const action = String(body.action || '');
        const name = String(body.name || '').trim();
        if (!['add', 'remove'].includes(action)) return json(res, 400, { error: 'action 只能是 add 或 remove' });
        if (!govValidName(name)) return json(res, 400, { error: '包名格式无效（例如 dshmarket 或 @scope/pkg）' });
        if (action === 'remove' && govIsEssential(name)) return json(res, 400, { error: '核心运行组件/安全守卫始终允许，不能从白名单移除' });
        if (action === 'add') {
          await pool.query('INSERT INTO plugin_whitelist(name,added_by) VALUES($1,$2) ON CONFLICT(name) DO NOTHING', [name, us.email]);
        } else {
          await pool.query('DELETE FROM plugin_whitelist WHERE name=$1', [name]);
        }
        const next = await syncPluginPolicies();
        const mapped = govUsersMap();
        const affected = mapped.filter((m) => govEffectiveTier(m.email, next) !== 'self').map((m) => m.email);
        const restarted = govRestartUsers(affected);
        audit(us.email, 'admin.plugin_governance', '白名单' + (action === 'add' ? '添加 ' : '移除 ') + name + '；重启实例 ' + restarted + ' 个', ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, restarted, ...(await pluginGovernancePayload()) });
      }

      if (p === '/auth-api/admin/governance/packages/action' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        const action = String(body.action || '');
        if (!govValidName(name)) return json(res, 400, { error: '包名格式无效' });
        if (!['install', 'enable', 'disable'].includes(action)) return json(res, 400, { error: '未知的包操作' });
        const meta = govPackageMeta(name);
        let restarted = 0;
        let warnings = [];
        try {
          if (action === 'install') {
            if (meta.globalInstalled) return json(res, 400, { error: '该包已全局安装或随 DSH 运行时提供，无需重复安装' });
            const r = govGlobalInstallPackage(name);
            warnings = r.warnings || [];
            audit(us.email, 'admin.plugin_global_install', `全局安装 ${name}` + (warnings.length ? `；${warnings.length} 个用户安装警告` : ''), ip, req.headers['user-agent']);
          } else {
            if (meta.globalCore) return json(res, 400, { error: '核心组件由系统固定启用，不能在这里启用或停用' });
            if (!meta.globalInstalled) return json(res, 400, { error: '该包尚未全局安装，请先执行全局安装' });
            if (!meta.isBundle) return json(res, 400, { error: '该包不是 DSH 插件 bundle，不能全局启用或停用' });
            if (action === 'enable') {
              const snap = await pluginGovSnapshot();
              if (snap.globalTier !== 'self' && !snap.allowedSet.has(name) && !govIsEssential(name)) {
                return json(res, 400, { error: '当前全局默认为白名单档/只读锁定档，请先允许该包进入白名单后再全局启用' });
              }
            }
            restarted = govGlobalSetBundle(name, action === 'enable');
            audit(us.email, 'admin.plugin_global_' + action, `全局${action === 'enable' ? '启用' : '停用'} ${name}；重启实例 ${restarted} 个`, ip, req.headers['user-agent']);
          }
        } catch (e) {
          return json(res, 500, { error: String(e && e.message || e) });
        }
        return json(res, 200, { ok: true, restarted, warnings, ...(await pluginGovernancePayload()) });
      }

      /* ---- 用户自管：远程 CUA 受控设备（只能操作 owner 为自己账号的设备） ---- */
      if (p === '/auth-api/my/cua/devices' && req.method === 'GET') {
        return json(res, 200, await cuaDevicesPayload(req, us.email));
      }

      if (p === '/auth-api/my/cua/devices/add' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const id = String(body.id || '').trim();
        const platform = String(body.platform || 'windows');
        if (!cuaValidDeviceId(id)) return json(res, 400, { error: '设备 ID 只能包含字母、数字、点、下划线、短横线，长度 2–48 位，且以字母或数字开头' });
        if (!['windows', 'linux'].includes(platform)) return json(res, 400, { error: '电脑类型只能是 Windows 或 Linux X11' });
        if (us.role !== 'admin') { const g = await activeGrant(us.email); if (!g) return json(res, 403, { error: '当前账号没有有效的 DSH 授权，暂时无法配对受控设备' }); }
        const email = String(us.email || '').trim().toLowerCase();
        const linuxUser = cuaUserOfEmail(email);
        const info = linuxUser ? cuaLinuxHome(linuxUser) : null;
        if (!linuxUser || !info || !fs.existsSync(path.join(info.home, '.dsh', 'profiles', 'web', 'package.json'))) return json(res, 400, { error: '当前账号尚未开通可用的 DSH 实例，无法配对受控设备' });
        const reg = cuaReadRegistry();
        if (Object.hasOwn(reg, id)) return json(res, 400, { error: '该设备 ID 已被使用，请换一个更独特的 ID（例如加上姓名后缀）' });
        const token = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        reg[id] = { owner: email, linuxUser, tokenHash, enabled: true, platform, createdAt: new Date().toISOString(), createdBy: email };
        cuaSaveRegistry(reg);
        cuaSetToken(id, token);
        try { cuaWriteProviderConfig(linuxUser, platform, id, token); }
        catch (e) { delete reg[id]; cuaSaveRegistry(reg); cuaDeleteToken(id); return json(res, 500, { error: '写入账号配对配置失败：' + e.message }); }
        const switched = cuaSwitchProvider(platform, linuxUser);
        cuaAppendUsage(id, reg[id], 'add', '添加受控设备并设为当前');
        audit(email, 'user.cua_device_add', `用户自助添加设备 ${id}（${platform}）`, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, pairing: cuaPairingPayload(req, id, token, platform), switched, ...(await cuaDevicesPayload(req, email)) });
      }

      if (p === '/auth-api/my/cua/devices/action' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const id = String(body.id || '').trim();
        const action = String(body.action || '');
        const email = String(us.email || '').trim().toLowerCase();
        const reg = cuaReadRegistry();
        if (!Object.hasOwn(reg, id)) return json(res, 404, { error: '设备不存在' });
        const rec = reg[id];
        if (String((rec && rec.owner) || '').toLowerCase() !== email) return json(res, 404, { error: '设备不存在' });
        if (us.role !== 'admin') { const g = await activeGrant(us.email); if (!g) return json(res, 403, { error: '当前账号没有有效的 DSH 授权，无法管理受控设备' }); }
        const platform = cuaInferPlatform(id, rec);
        const linuxUser = rec.linuxUser || cuaUserOfEmail(rec.owner);
        cuaHydrateTokens();
        if (action === 'revoke') {
          rec.enabled = false; rec.revokedAt = new Date().toISOString();
          cuaSaveRegistry(reg);
          cuaRestartGateway();
          cuaAppendUsage(id, rec, 'revoke', '撤销远程访问');
          audit(email, 'user.cua_device_revoke', `用户撤销设备 ${id} 访问`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, ...(await cuaDevicesPayload(req, email)) });
        }
        if (action === 'enable') {
          const tokens = cuaReadTokens();
          if (!linuxUser || !tokens[id]) return json(res, 400, { error: '该设备缺少配对凭证，请重新生成配对凭证' });
          rec.enabled = true; delete rec.revokedAt;
          cuaSaveRegistry(reg);
          cuaRestartGateway();
          let switched = null;
          if (cuaDeviceIsActive(id, rec, platform)) switched = cuaSwitchProvider(platform, linuxUser);
          cuaAppendUsage(id, rec, 'enable', '恢复访问');
          audit(email, 'user.cua_device_enable', `用户恢复设备 ${id} 访问`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, switched, ...(await cuaDevicesPayload(req, email)) });
        }
        if (action === 'rotate') {
          if (!linuxUser) return json(res, 400, { error: '设备未绑定有效账号，无法重新配对' });
          const wasActive = cuaDeviceIsActive(id, rec, platform);
          const token = crypto.randomBytes(32).toString('hex');
          rec.tokenHash = crypto.createHash('sha256').update(token).digest('hex');
          rec.enabled = true; delete rec.revokedAt;
          rec.platform = platform; rec.rotatedAt = new Date().toISOString();
          cuaSaveRegistry(reg);
          cuaSetToken(id, token);
          let switched = null;
          if (wasActive) {
            try { cuaWriteProviderConfig(linuxUser, platform, id, token); }
            catch (e) { return json(res, 500, { error: '写入账号配对配置失败：' + e.message }); }
          }
          cuaRestartGateway();
          if (wasActive) switched = cuaSwitchProvider(platform, linuxUser);
          cuaAppendUsage(id, rec, 'rotate', '重新生成配对凭证');
          audit(email, 'user.cua_device_rotate', `用户重新配对设备 ${id}`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, pairing: cuaPairingPayload(req, id, token, platform), switched, ...(await cuaDevicesPayload(req, email)) });
        }
        if (action === 'setActive') {
          if (!linuxUser) return json(res, 400, { error: '设备未绑定有效账号' });
          if (rec.enabled === false) return json(res, 400, { error: '该设备已撤销访问，请先恢复访问再设为当前设备' });
          const tokens = cuaReadTokens();
          if (!tokens[id]) return json(res, 400, { error: '该设备缺少配对凭证，请重新配对' });
          try { cuaWriteProviderConfig(linuxUser, platform, id, tokens[id]); }
          catch (e) { return json(res, 500, { error: '写入账号配对配置失败：' + e.message }); }
          const switched = cuaSwitchProvider(platform, linuxUser);
          cuaAppendUsage(id, rec, 'setActive', '设为当前使用设备');
          audit(email, 'user.cua_device_activate', `用户设备 ${id} 设为当前设备`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, switched, ...(await cuaDevicesPayload(req, email)) });
        }
        if (action === 'remove') {
          const wasActive = cuaDeviceIsActive(id, rec, platform);
          cuaAppendUsage(id, rec, 'remove', '删除设备并解除账号绑定');
          delete reg[id];
          cuaSaveRegistry(reg);
          cuaDeleteToken(id);
          const removed = linuxUser ? cuaRemoveProviderConfigs(linuxUser, id) : [];
          cuaRestartGateway();
          let switched = null;
          if (linuxUser && wasActive) {
            const tokens = cuaReadTokens();
            const remaining = Object.entries(reg).filter(([, r]) => r && r.enabled !== false && r.linuxUser === linuxUser);
            let next = 'windows';
            let picked = null;
            for (const [rid, rr] of remaining) {
              const rp = cuaInferPlatform(rid, rr);
              if (tokens[rid]) {
                try { cuaWriteProviderConfig(linuxUser, rp, rid, tokens[rid]); picked = { id: rid, platform: rp }; break; }
                catch (_) {}
              }
            }
            if (picked) next = picked.platform;
            switched = cuaSwitchProvider(next, linuxUser);
          }
          audit(email, 'user.cua_device_remove', `用户移除设备 ${id}（移除配置 ${removed.join(',') || '无'}）`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, removed, switched, ...(await cuaDevicesPayload(req, email)) });
        }
        return json(res, 400, { error: '未知的设备操作' });
      }

      /* ---- 管理员：远程 CUA 受控设备（兼容旧接口；后台界面不再暴露） ---- */
      if (p === '/auth-api/admin/cua/devices' && req.method === 'GET') {
        return json(res, 200, await cuaDevicesPayload(req));
      }

      if (p === '/auth-api/admin/cua/devices/add' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const id = String(body.id || '').trim();
        const platform = String(body.platform || 'windows');
        const email = String(body.email || '').trim().toLowerCase();
        if (!cuaValidDeviceId(id)) return json(res, 400, { error: '设备 ID 只能包含字母、数字、点、下划线、短横线，长度 2–48 位' });
        if (!['windows', 'linux'].includes(platform)) return json(res, 400, { error: '设备类型只能是 Windows 或 Linux X11' });
        if (!email) return json(res, 400, { error: '请选择绑定的系统用户账号' });
        const account = (await pool.query('SELECT email,role,status FROM users WHERE email=$1', [email])).rows[0];
        if (!account || !['active', 'blocked'].includes(account.status)) return json(res, 400, { error: '请选择有效的系统用户账号' });
        const linuxUser = cuaUserOfEmail(email);
        const info = linuxUser ? cuaLinuxHome(linuxUser) : null;
        if (!linuxUser || !info || !fs.existsSync(path.join(info.home, '.dsh', 'profiles', 'web', 'package.json'))) return json(res, 400, { error: '该账号尚未开通可用的 DSH 实例' });
        const reg = cuaReadRegistry();
        if (Object.hasOwn(reg, id)) return json(res, 400, { error: '设备 ID 已存在；如需更换电脑凭证请使用「重新配对」，或换一个设备 ID' });
        const token = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        reg[id] = { owner: email, linuxUser, tokenHash, enabled: true, platform, createdAt: new Date().toISOString(), createdBy: us.email };
        cuaSaveRegistry(reg);
        cuaSetToken(id, token);
        try { cuaWriteProviderConfig(linuxUser, platform, id, token); }
        catch (e) { delete reg[id]; cuaSaveRegistry(reg); cuaDeleteToken(id); return json(res, 500, { error: '写入账号配对配置失败：' + e.message }); }
        const switched = cuaSwitchProvider(platform, linuxUser);
        audit(us.email, 'admin.cua_device_add', `设备 ${id} 绑定 ${email}（${platform}）` + (switched.ok ? '' : '；用户实例切换警告'), ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, pairing: cuaPairingPayload(req, id, token, platform), switched, ...(await cuaDevicesPayload(req)) });
      }

      if (p === '/auth-api/admin/cua/devices/action' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const id = String(body.id || '').trim();
        const action = String(body.action || '');
        const reg = cuaReadRegistry();
        if (!Object.hasOwn(reg, id)) return json(res, 404, { error: '设备不存在' });
        const rec = reg[id];
        const platform = cuaInferPlatform(id, rec);
        const linuxUser = rec.linuxUser || cuaUserOfEmail(rec.owner);
        cuaHydrateTokens();
        if (action === 'revoke') {
          rec.enabled = false; rec.revokedAt = new Date().toISOString();
          cuaSaveRegistry(reg);
          cuaRestartGateway();
          audit(us.email, 'admin.cua_device_revoke', `设备 ${id} 撤销访问`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, ...(await cuaDevicesPayload(req)) });
        }
        if (action === 'enable') {
          const tokens = cuaReadTokens();
          if (!linuxUser || !tokens[id]) return json(res, 400, { error: '该设备缺少配对凭证，请重新生成配对凭证' });
          rec.enabled = true; delete rec.revokedAt;
          cuaSaveRegistry(reg);
          cuaRestartGateway();
          let switched = null;
          if (cuaDeviceIsActive(id, rec, platform)) switched = cuaSwitchProvider(platform, linuxUser);
          audit(us.email, 'admin.cua_device_enable', `设备 ${id} 恢复访问`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, switched, ...(await cuaDevicesPayload(req)) });
        }
        if (action === 'rotate') {
          if (!linuxUser) return json(res, 400, { error: '设备未绑定有效账号，无法重新配对' });
          const wasActive = cuaDeviceIsActive(id, rec, platform);
          const token = crypto.randomBytes(32).toString('hex');
          rec.tokenHash = crypto.createHash('sha256').update(token).digest('hex');
          rec.enabled = true; delete rec.revokedAt;
          rec.platform = platform; rec.rotatedAt = new Date().toISOString();
          cuaSaveRegistry(reg);
          cuaSetToken(id, token);
          let switched = null;
          if (wasActive) {
            try { cuaWriteProviderConfig(linuxUser, platform, id, token); }
            catch (e) { return json(res, 500, { error: '写入账号配对配置失败：' + e.message }); }
          }
          cuaRestartGateway();
          if (wasActive) switched = cuaSwitchProvider(platform, linuxUser);
          audit(us.email, 'admin.cua_device_rotate', `设备 ${id} 重新生成配对凭证`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, pairing: cuaPairingPayload(req, id, token, platform), switched, ...(await cuaDevicesPayload(req)) });
        }
        if (action === 'setActive') {
          if (!linuxUser) return json(res, 400, { error: '设备未绑定有效账号' });
          if (rec.enabled === false) return json(res, 400, { error: '该设备已撤销访问，请先恢复访问再设为当前设备' });
          const tokens = cuaReadTokens();
          if (!tokens[id]) return json(res, 400, { error: '该设备缺少配对凭证，请重新配对' });
          try { cuaWriteProviderConfig(linuxUser, platform, id, tokens[id]); }
          catch (e) { return json(res, 500, { error: '写入账号配对配置失败：' + e.message }); }
          const switched = cuaSwitchProvider(platform, linuxUser);
          audit(us.email, 'admin.cua_device_activate', `设备 ${id} 设为 ${rec.owner || linuxUser} 的当前设备`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, switched, ...(await cuaDevicesPayload(req)) });
        }
        if (action === 'remove') {
          const wasActive = cuaDeviceIsActive(id, rec, platform);
          delete reg[id];
          cuaSaveRegistry(reg);
          cuaDeleteToken(id);
          const removed = linuxUser ? cuaRemoveProviderConfigs(linuxUser, id) : [];
          cuaRestartGateway();
          let switched = null;
          if (linuxUser && wasActive) {
            const tokens = cuaReadTokens();
            const remaining = Object.entries(reg).filter(([, r]) => r && r.enabled !== false && (r.linuxUser === linuxUser || (rec.owner && r.owner === rec.owner)));
            let next = 'windows';
            let picked = null;
            for (const [rid, rr] of remaining) {
              const rp = cuaInferPlatform(rid, rr);
              if (tokens[rid]) {
                try { cuaWriteProviderConfig(linuxUser, rp, rid, tokens[rid]); picked = { id: rid, platform: rp }; break; }
                catch (_) {}
              }
            }
            if (picked) next = picked.platform;
            switched = cuaSwitchProvider(next, linuxUser);
          }
          audit(us.email, 'admin.cua_device_remove', `设备 ${id} 解除绑定（移除配置 ${removed.join(',') || '无'}）`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, removed, switched, ...(await cuaDevicesPayload(req)) });
        }
        return json(res, 400, { error: '未知的设备操作' });
      }

      if (p === '/auth-api/admin/resources' && req.method === 'GET') {
        const usp = new URL(req.url, 'http://localhost').searchParams;
        const q = String(usp.get('q') || '').trim().toLowerCase().slice(0, 80);
        const group = ['all', 'running', 'boost', 'admin'].includes(usp.get('group')) ? usp.get('group') : 'all';
        const pageSize = Math.min(50, Math.max(1, Number(usp.get('pageSize')) || 8));
        const pageReq = Math.max(1, Number(usp.get('page')) || 1);
        const rows = (await pool.query('SELECT * FROM resource_policies')).rows;
        const pmap = new Map(rows.map((r) => [r.subject, r]));
        const userRows = (await pool.query("SELECT email FROM users WHERE role <> 'admin' ORDER BY email")).rows;
        const runningUsers = new Set(runningInstanceUsers());
        const nowMs = Date.now();
        const boostSet = new Set(rows.filter((r) => r.boost_until && new Date(r.boost_until).getTime() > nowMs).map((r) => r.subject));
        const allDescs = [];
        for (const raw of [{ key: 'admin' }, ...userRows.map((u) => ({ key: u.email }))]) {
          const t = resourceTargetOf(raw.key);
          if (!t) continue;
          const running = t.isAdmin ? true : runningUsers.has(String(t.unit).split('@')[1]);
          allDescs.push({ t, running, boosting: boostSet.has(t.subject) });
        }
        const counts = { all: allDescs.length, running: allDescs.filter((x) => x.running).length, boosting: allDescs.filter((x) => x.boosting).length };
        let filtered = allDescs;
        if (q) filtered = filtered.filter((x) => (x.t.subject + ' ' + x.t.label + ' ' + x.t.unit).toLowerCase().includes(q));
        if (group === 'running') filtered = filtered.filter((x) => x.running);
        else if (group === 'boost') filtered = filtered.filter((x) => x.boosting);
        else if (group === 'admin') filtered = filtered.filter((x) => x.t.isAdmin);
        const total = filtered.length;
        const pages = Math.max(1, Math.ceil(total / pageSize));
        const page = Math.min(pageReq, pages);
        const slice = filtered.slice((page - 1) * pageSize, page * pageSize);
        const targets = [];
        for (const { t } of slice) {
          const p = pmap.get(t.subject) || null;
          const cur = readUnitResources(t.unit);
          const base = p && p.memory_max_mb != null
            ? { memory_high_mb: p.memory_high_mb, memory_max_mb: p.memory_max_mb, cpu_pct: p.cpu_pct, tasks_max: p.tasks_max }
            : (t.isAdmin ? { ...RESOURCE_DEFAULTS.admin } : cur);
          let boost = null;
          if (p && p.boost_until && new Date(p.boost_until).getTime() > Date.now()) {
            boost = { memory_high_mb: p.boost_memory_high_mb, memory_max_mb: p.boost_memory_max_mb, cpu_pct: p.boost_cpu_pct, tasks_max: p.boost_tasks_max, until: p.boost_until };
          }
          targets.push({ key: t.subject, label: t.label, isAdmin: t.isAdmin, unit: t.unit, base, current: cur, boost, usage: readUnitUsage(t.unit) });
        }
        return json(res, 200, { ok: true, targets, host: hostResourceSnapshot(), now: Date.now(), page, pageSize, pages, total, counts, group, q });
      }

      if (p === '/auth-api/admin/resources/base' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const t = resourceTargetOf(body.target);
        if (!t) return json(res, 400, { error: '实例不存在' });
        const nv = normalizeResourceValues(body);
        if (nv.error) return json(res, 400, { error: nv.error });
        const v = nv.values;
        const ok = await applyUnitResources(t.unit, v, true);
        if (!ok) return json(res, 500, { error: 'systemd 应用资源限制失败' });
        await pool.query(
          `INSERT INTO resource_policies(subject, memory_high_mb, memory_max_mb, cpu_pct, tasks_max, boost_memory_high_mb, boost_memory_max_mb, boost_cpu_pct, boost_tasks_max, boost_until, updated_at, updated_by)
           VALUES($1,$2,$3,$4,$5,NULL,NULL,NULL,NULL,NULL,now(),$6)
           ON CONFLICT(subject) DO UPDATE SET memory_high_mb=$2, memory_max_mb=$3, cpu_pct=$4, tasks_max=$5, boost_memory_high_mb=NULL, boost_memory_max_mb=NULL, boost_cpu_pct=NULL, boost_tasks_max=NULL, boost_until=NULL, updated_at=now(), updated_by=$6`,
          [t.subject, v.memory_high_mb, v.memory_max_mb, v.cpu_pct, v.tasks_max, us.email]);
        audit(us.email, 'admin.resource_set', `${t.subject} 基线 内存${v.memory_high_mb}/${v.memory_max_mb}MB CPU${v.cpu_pct}% 任务${v.tasks_max}`, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, current: readUnitResources(t.unit) });
      }

      if (p === '/auth-api/admin/resources/boost' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const t = resourceTargetOf(body.target);
        if (!t) return json(res, 400, { error: '实例不存在' });
        const minutes = Math.min(1440, Math.max(1, Math.round(Number(body.minutes) || 0)));
        if (!minutes) return json(res, 400, { error: '加速时长需为 1–1440 分钟' });
        const nv = normalizeResourceValues(body);
        if (nv.error) return json(res, 400, { error: nv.error });
        const b = nv.values;
        let pol = (await pool.query('SELECT * FROM resource_policies WHERE subject=$1', [t.subject])).rows[0] || null;
        const base = await resourceBaseOf(pol, t);
        if (!pol) {
          pol = (await pool.query(
            `INSERT INTO resource_policies(subject, memory_high_mb, memory_max_mb, cpu_pct, tasks_max, updated_at, updated_by)
             VALUES($1,$2,$3,$4,$5,now(),$6) RETURNING *`,
            [t.subject, base.memory_high_mb, base.memory_max_mb, base.cpu_pct, base.tasks_max, us.email])).rows[0];
          await applyUnitResources(t.unit, base, true);
        }
        const until = new Date(Date.now() + minutes * 60000);
        await pool.query(
          `UPDATE resource_policies SET boost_memory_high_mb=$2, boost_memory_max_mb=$3, boost_cpu_pct=$4, boost_tasks_max=$5, boost_until=$6, updated_at=now(), updated_by=$7 WHERE subject=$1`,
          [t.subject, b.memory_high_mb, b.memory_max_mb, b.cpu_pct, b.tasks_max, until, us.email]);
        const ok = await applyUnitResources(t.unit, b, false);
        if (!ok) return json(res, 500, { error: 'systemd 应用临时加速失败' });
        audit(us.email, 'admin.resource_boost', `${t.subject} ${minutes}分钟 内存${b.memory_high_mb}/${b.memory_max_mb}MB CPU${b.cpu_pct}% 任务${b.tasks_max}`, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, boost_until: until.toISOString(), current: readUnitResources(t.unit) });
      }

      if (p === '/auth-api/admin/resources/cancel-boost' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const t = resourceTargetOf(body.target);
        if (!t) return json(res, 400, { error: '实例不存在' });
        const pol = (await pool.query('SELECT * FROM resource_policies WHERE subject=$1', [t.subject])).rows[0] || null;
        if (!pol) return json(res, 400, { error: '该实例没有已保存的资源基线' });
        const base = await resourceBaseOf(pol, t);
        const ok = await applyUnitResources(t.unit, base, false);
        await pool.query('UPDATE resource_policies SET boost_memory_high_mb=NULL, boost_memory_max_mb=NULL, boost_cpu_pct=NULL, boost_tasks_max=NULL, boost_until=NULL, updated_at=now() WHERE subject=$1', [t.subject]);
        if (!ok) return json(res, 500, { error: 'systemd 恢复基线失败' });
        audit(us.email, 'admin.resource_boost_end', `${t.subject} 手动结束临时加速，已恢复基线`, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, current: readUnitResources(t.unit) });
      }

      if (p === '/auth-api/admin/resources/reset' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const t = resourceTargetOf(body.target);
        if (!t) return json(res, 400, { error: '实例不存在' });
        const def = resourceDefaultOf(t);
        // 1) 清掉资源调度器持久化 drop-in（保留 level.conf 等等级/权限配置）
        const dropin = `/etc/systemd/system/${t.unit}.service.d/zz-resource.conf`;
        let removed = false;
        try { fs.unlinkSync(dropin); removed = true; } catch (e) { if (e && e.code !== 'ENOENT') throw e; }
        await execP('systemctl daemon-reload', 5000);
        // 2) 清掉数据库中的自定义基线与临时加速（到期巡检因此也不会再恢复旧基线）
        await pool.query('DELETE FROM resource_policies WHERE subject=$1', [t.subject]);
        // 3) 运行中的实例立即应用默认配额；未运行的实例在下次启动时直接继承已恢复的 systemd 配置
        const active = t.isAdmin || sh(`systemctl is-active ${t.unit}`, '', 2000) === 'active';
        if (active) {
          const ok = await applyUnitResources(t.unit, def, false);
          if (!ok) return json(res, 500, { error: '已清除自定义基线，但 systemd 应用默认配额失败' });
        }
        audit(us.email, 'admin.resource_reset', `${t.subject} 重置为默认配额 内存${def.memory_high_mb}/${def.memory_max_mb}MB CPU${def.cpu_pct}% 任务${def.tasks_max}${removed ? '（已移除自定义 drop-in）' : ''}`, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, defaults: def, active, removedDropin: removed, current: readUnitResources(t.unit) });
      }

      if (p === '/auth-api/admin/grants') {
        const requests = (await pool.query(
          `SELECT r.*, u.status AS user_status FROM grant_requests r
           LEFT JOIN users u ON u.email = r.email
           ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.id DESC LIMIT 100`)).rows;
        const grants = (await pool.query(
          `SELECT * FROM grants ORDER BY id DESC LIMIT 100`)).rows;
        const users = (await pool.query(
          `SELECT u.email, u.status, u.role,
                  (SELECT json_build_object('level',g.level,'expires_at',g.expires_at,
                          'max_runs',g.max_runs,'used_runs',g.used_runs,'id',g.id,
                          'allow_owner_key', g.allow_owner_key,
                          'allow_full_access', g.allow_full_access,
                          'full_access_expires_at', g.full_access_expires_at)
                   FROM grants g WHERE g.email=u.email AND g.revoked_at IS NULL
                     AND (g.expires_at IS NULL OR g.expires_at > now())
                   ORDER BY g.id DESC LIMIT 1) AS grant
           FROM users u WHERE u.status NOT IN ('pending','rejected') ORDER BY u.created_at DESC`)).rows;
        // 补上每个人的 key 状态
        try {
          const keys = await pool.query('SELECT email, key_masked, updated_at FROM user_keys');
          const km = new Map(keys.rows.map(r => [r.email, r]));
          users.forEach(u => { const k = km.get(u.email); u.own_key = k ? k.key_masked : null; u.key_updated = k ? k.updated_at : null; });
        } catch (e) {}
        // 最近处理：全部授权相关操作（来自审计日志），而不仅是走申请流程的记录
        let recent = [];
        try {
          const aud = await pool.query(
            `SELECT id, created_at, actor, action, detail, ip FROM audit
             WHERE action IN ('admin.grant','admin.revoke','admin.reject_grant')
             ORDER BY id DESC LIMIT 50`);
          recent = aud.rows.map((a) => {
            const d = String(a.detail || '');
            const mm = d.match(/^([^\s]+@[^\s]+)/);
            const email = mm ? mm[1] : d;
            let type = 'grant', label = '授予权限', tone = 'ok', summary = '';
            if (a.action === 'admin.revoke') {
              type = 'revoke'; label = '撤销授权'; tone = 'bad';
              const cm = d.match(/\((\d+)\)\s*$/);
              summary = '撤销 ' + (cm ? cm[1] : '0') + ' 个有效授权';
            } else if (a.action === 'admin.reject_grant') {
              type = 'reject'; label = '驳回申请'; tone = 'bad';
              summary = '未授予权限';
            } else if (/完全权限=(开|关)/.test(d)) {
              const on = /完全权限=开/.test(d);
              type = on ? 'full_on' : 'full_off';
              label = on ? '开启完全权限' : '关闭完全权限';
              tone = on ? 'warn' : 'muted';
              const fm = d.match(/完全权限=开（([^）]+)）/);
              summary = on ? '完全权限：' + (fm ? fm[1] : '已允许') : '已关闭普通用户的完全权限';
            } else if (/兜底=(开|关)/.test(d)) {
              const on = /兜底=开/.test(d);
              type = on ? 'owner_on' : 'owner_off';
              label = on ? '开启站长 key 兜底' : '关闭站长 key 兜底';
              tone = on ? 'ok' : 'muted';
              summary = '站长 key 兜底：' + (on ? '允许使用' : '不允许使用');
            } else {
              const pm = d.match(/\bL([1-3])\s+(\d+)天\s+(\S+)次/);
              if (pm) summary = 'L' + pm[1] + ' · ' + pm[2] + ' 天 · ' + (pm[3] === '∞' ? '不限次数' : pm[3] + ' 次');
              else summary = d.replace(email, '').trim() || '已授予访问权限';
            }
            return { id: 'op' + a.id, created_at: a.created_at, actor: a.actor, action: a.action, type, label, tone, email, summary, detail: d };
          });
          recent.forEach((op) => {
            if (op.type !== 'grant' && op.type !== 'reject') return;
            const want = op.type === 'grant' ? 'approved' : 'rejected';
            const rq = requests.find((r) => r.status === want && r.email === op.email
              && r.reviewed_at && Math.abs(new Date(r.reviewed_at) - new Date(op.created_at)) < 5000);
            if (rq) { op.reason = rq.reason || ''; op.request_id = rq.id; op.source = '用户申请 #' + rq.id; if (op.type === 'grant') op.label = '通过申请'; }
            else op.source = '管理员直接操作';
          });
        } catch (e) {}
        return json(res, 200, { requests, grants, users, me: us.email, recent });
      }

      if (p === '/auth-api/admin/allow-full-access' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').toLowerCase();
        if (!email || email === ADMIN_EMAIL) return json(res, 400, { error: 'bad request' });
        const on = body.allow === true;
        const g = await activeGrant(email);
        if (!g) return json(res, 400, { error: '该用户没有有效的 DSH 授权' });
        if (on) {
          let mins = null, expires = null;
          const m = Number(body.minutes);
          if (Number.isFinite(m) && m > 0) {
            mins = Math.min(43200, Math.max(1, Math.round(m)));
            expires = new Date(Date.now() + mins * 60000);
          }
          await pool.query('UPDATE grants SET allow_full_access=true, full_access_expires_at=$2 WHERE id=$1', [g.id, expires]);
          const effectiveExpiry = fullAccessExpiryOf({ ...g, allow_full_access: true, full_access_expires_at: expires });
          writeFullAccessState(email, effectiveExpiry);
          audit(us.email, 'admin.grant', `${email} 完全权限=开（${mins ? mins + '分钟' : '跟随授权'}）`, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, allow_full_access: true, full_access_expires_at: expires, full_access_active: true });
        }
        await pool.query(
          `UPDATE grants SET allow_full_access=false, full_access_expires_at=NULL
           WHERE email=$1 AND capability='dsh.access' AND revoked_at IS NULL`, [email]);
        removeFullAccessState(email);
        audit(us.email, 'admin.grant', `${email} 完全权限=关`, ip, req.headers['user-agent']);
        // 撤销后立即重启运行中的用户实例，终止已经打开的完全权限终端/后台进程
        try {
          const inst = dshInstance(email);
          if (inst && inst.port !== 3080 && (runningInstanceUsers().includes(inst.user) || portAlive(inst.port))) {
            dshLastUse.set(email, Date.now());
            exec(`systemctl restart dsh-user@${inst.user}`, () => {});
          }
        } catch (e) {}
        return json(res, 200, { ok: true, allow_full_access: false, full_access_active: false });
      }

      if (p === '/auth-api/admin/allow-owner-key' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const email = String(body.email || '').toLowerCase();
        const on = body.allow === true;
        await pool.query(
          `UPDATE grants SET allow_owner_key=$2
           WHERE email=$1 AND capability='dsh.access' AND revoked_at IS NULL`, [email, on]);
        try { await syncInstanceKey(email, on, true); } catch (e) {}
        audit(us.email, 'admin.grant', `${email} 兜底=${on ? '开' : '关'}`, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, allow_owner_key: on });
      }

      if (p === '/auth-api/admin/grant' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const target = String(body.email || '').toLowerCase();
        const action = String(body.action || '');
        if (!target) return json(res, 400, { error: 'bad request' });

        if (action === 'approve' || action === 'grant') {
          const days = Math.min(365, Math.max(1, Number(body.days) || 7));
          const runs = body.runs ? Math.min(1000, Math.max(1, Number(body.runs))) : null;
          const level = Math.min(3, Math.max(1, Number(body.level) || 2));
          // 已有有效授权先撤销，避免叠加
          await pool.query(
            `UPDATE grants SET revoked_at = now()
             WHERE email=$1 AND capability='dsh.access' AND revoked_at IS NULL`, [target]);
          removeFullAccessState(target);   // 新授权默认关闭完全权限，必须清理旧授权留下的状态文件
          const allowOwner = body.allow_owner_key === true;
          const g = await pool.query(
            `INSERT INTO grants (email, capability, level, max_runs, expires_at, granted_by, allow_owner_key)
             VALUES ($1,'dsh.access',$2,$3, now() + ($4 || ' days')::interval, $5, $6)
             RETURNING id, expires_at`,
            [target, level, runs, String(days), us.email, allowOwner]);
          if (body.request_id) {
            await pool.query(
              `UPDATE grant_requests SET status='approved', reviewed_by=$2, reviewed_at=now(), grant_id=$3
               WHERE id=$1`, [Number(body.request_id), us.email, g.rows[0].id]);
          }
          audit(us.email, 'admin.grant', `${target} L${level} ${days}天 ${runs || '∞'}次`, ip, req.headers['user-agent']);
          // 先把生效的 key（自己的优先，否则允许时用站长 key）写好，再让 provision 一次性启动；
          // 不再「启动后 12 秒再 grant 重启一次」，避免每次授权白等一整轮冷启动。
          try {
            await syncInstanceKey(target, allowOwner, false);
            dshProvisioning.set(target, Date.now());
            exec(`/usr/local/bin/dsh-provision.sh ${target} ${level}`, () => {});
            dshLastUse.set(target, Date.now());   // 给新实例一个完整空闲窗口
          } catch (e) {}
          return json(res, 200, { ok: true, grant: g.rows[0] });
        }

        if (action === 'reject') {
          if (body.request_id) {
            await pool.query(
              `UPDATE grant_requests SET status='rejected', reviewed_by=$2, reviewed_at=now()
               WHERE id=$1`, [Number(body.request_id), us.email]);
          }
          audit(us.email, 'admin.reject_grant', target, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true });
        }

        if (action === 'revoke') {
          const r = await pool.query(
            `UPDATE grants SET revoked_at = now()
             WHERE email=$1 AND revoked_at IS NULL`, [target]);
          removeFullAccessState(target);
          await revokeRelayToken(target);
          audit(us.email, 'admin.revoke', `${target} (${r.rowCount})`, ip, req.headers['user-agent']);
          const instR = dshInstance(target);
          if (instR && instR.port !== 3080) {
            exec(`/usr/local/bin/dsh-key-lifecycle.sh revoke ${target}`, () => {});  // 删 key + 停实例
            dshLastUse.delete(target);
          }
          return json(res, 200, { ok: true, revoked: r.rowCount });
        }

        return json(res, 400, { error: 'unknown action' });
      }

      if (p === '/auth-api/admin/system-key' && req.method === 'GET') {
        return json(res, 200, await systemKeyInfo());
      }

      if (p === '/auth-api/admin/system-key' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const plain = String(body.key || '').trim();
        if (!KEY_RE.test(plain)) return json(res, 400, { error: '格式不对，应以 sk- 开头且至少 19 位' });
        const oldKey = ownerKey();
        if (oldKey && plain === oldKey) return json(res, 400, { error: '新 Key 与当前系统主 Key 相同，无需轮换' });
        const v = await validateDeepSeekKey(plain);
        if (!v.ok) return json(res, 400, { error: (v.error || '该 Key 未通过 DeepSeek 校验') + '，系统主 Key 未变更' });
        try { writeMasterKeyFile(plain); } catch (e) { return json(res, 500, { error: '写入系统主 Key 失败：' + e.message }); }
        await markSystemKeyChanged(keyFingerprint(plain));
        let prop = { admin_restarted: false, admin_applied: null, users: [], scrubbed_credentials: [] };
        try { prop = await propagateMasterKeyChange(oldKey, plain); } catch (e) {}
        audit(us.email, 'system.key_rotated', maskKey(plain) + ' fp ' + keyFingerprint(plain), ip, req.headers['user-agent']);
        return json(res, 200, {
          ok: true, configured: true, masked: maskKey(plain), fingerprint: keyFingerprint(plain),
          propagation: { admin_restarted: !!prop.admin_restarted, admin_applied: prop.admin_applied, users: prop.users || [], scrubbed_credentials: prop.scrubbed_credentials || [] },
        });
      }

      if (p === '/auth-api/admin/system-key/clear' && req.method === 'POST') {
        const oldKey = ownerKey();
        if (!oldKey) return json(res, 400, { error: '系统主 Key 当前未配置' });
        try { writeMasterKeyFile(null); } catch (e) { return json(res, 500, { error: '清空系统主 Key 失败：' + e.message }); }
        await markSystemKeyChanged('');
        let prop = { admin_restarted: false, admin_applied: null, users: [], scrubbed_credentials: [] };
        try { prop = await propagateMasterKeyChange(oldKey, null); } catch (e) {}
        audit(us.email, 'system.key_cleared', maskKey(oldKey) + ' fp ' + keyFingerprint(oldKey), ip, req.headers['user-agent']);
        return json(res, 200, {
          ok: true, configured: false,
          propagation: { admin_restarted: !!prop.admin_restarted, admin_applied: prop.admin_applied, users: prop.users || [], scrubbed_credentials: prop.scrubbed_credentials || [] },
        });
      }

      if (p === '/auth-api/admin/system-key/logs' && req.method === 'GET') {
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 20)));
        const offset = Math.max(0, Number(url.searchParams.get('offset') || 0));
        const rows = (await pool.query(
          `SELECT actor, action, detail, ip, ua, created_at FROM audit
           WHERE action IN ('system.key_rotated', 'system.key_cleared')
           ORDER BY id DESC LIMIT $1 OFFSET $2`, [limit, offset])).rows;
        const totalRow = await pool.query("SELECT count(*)::int AS n FROM audit WHERE action IN ('system.key_rotated', 'system.key_cleared')");
        const gmap = await geoMapOf(rows);
        return json(res, 200, {
          ok: true, total: totalRow.rows[0] ? totalRow.rows[0].n : rows.length, limit, offset,
          logs: rows.map((r) => ({ ...r, device: deviceOf(r.ua), geo: gmap.get(r.ip) || null })),
        });
      }

      if (p === '/auth-api/admin/key-mode' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const mode = body.mode === 'own' ? 'own' : 'system';
        try {
          if (mode === 'own') {
            const own = await ownKey(ADMIN_EMAIL);
            if (!own) return json(res, 400, { error: '请先在控制台「我的 API Key」保存自己的 Key' });
            const v = await validateDeepSeekKey(own);
            if (!v.ok) return json(res, 400, { error: v.error || '自己的 Key 未通过 DeepSeek 校验，未切换' });
          }
          const r = await applyAdminDshKey(mode);
          audit(us.email, 'admin.key_mode', mode + ' ' + r.masked, ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, ...r, restarting: true });
        } catch (e) { return json(res, e.status || 500, { error: e.message || '切换失败' }); }
      }

      if (p === '/auth-api/admin/key-origin' && req.method === 'GET') {
        return json(res, 200, await adminKeyReport());
      }

      if (p === '/auth-api/admin/health') {
        return json(res, 200, await health());
      }

      if (p === '/auth-api/admin/user') {
        const email = String(url.searchParams.get('email') || '').toLowerCase();
        if (!email) return json(res, 400, { error: 'email required' });
        const u = (await pool.query(
          'SELECT email, role, status, created_at, last_login, last_ip FROM users WHERE email=$1',
          [email])).rows[0];
        if (!u) return json(res, 404, { error: 'not found' });

        const cur = getCookie(req, 'dsh_sid');
        const curHash = cur ? sha(cur) : '';
        const sess = (await pool.query(
          `SELECT id, token_hash, ip, ua, created_at, last_seen FROM sessions
           WHERE email=$1 AND exp > now() ORDER BY last_seen DESC NULLS LAST`, [email])).rows;
        const acts = (await pool.query(
          `SELECT action, detail, ip, ua, created_at FROM audit
           WHERE actor=$1 OR detail=$1 ORDER BY id DESC LIMIT 40`, [email])).rows;

        // 会话按「设备 + IP」去重，保留最后一次活跃
        const seen = new Map();
        sess.forEach((r) => {
          const dev = deviceOf(r.ua);
          const key = dev + '|' + (r.ip || '');
          const cur = r.token_hash === curHash;
          const prev = seen.get(key);
          const at = r.last_seen || r.created_at;
          if (!prev || new Date(at) > new Date(prev.last_seen)) {
            seen.set(key, {
              device: dev, ip: r.ip || '',
              created_at: r.created_at, last_seen: at,
              current: cur || (prev ? prev.current : false),
              ids: [r.id].concat(prev ? prev.ids : []).filter((x) => x != null),
            });
          } else {
            if (cur) prev.current = true;
            if (r.id != null) prev.ids.push(r.id);
          }
        });

        const sortedSessions = [...seen.values()].sort(
          (a, b) => new Date(b.last_seen) - new Date(a.last_seen));
        const gmapUser = await geoMapOf(sortedSessions.concat(acts));
        return json(res, 200, {
          user: u,
          sessions: sortedSessions.map((s) => ({ ...s, geo: gmapUser.get(s.ip) || null })),
          activity: acts.map((r) => ({
            action: r.action, detail: r.detail, ip: r.ip, ua: r.ua,
            device: deviceOf(r.ua), geo: gmapUser.get(r.ip) || null,
            created_at: r.created_at,
          })),
        });
      }

      if (p === '/auth-api/admin/action' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const target = String(body.email || '').toLowerCase();
        const action = String(body.action || '');
        const ALLOW = ['approve', 'reject', 'block', 'activate', 'delete', 'kick'];
        if (!target || !ALLOW.includes(action)) return json(res, 400, { error: 'bad request' });
        if (target === us.email) return json(res, 400, { error: '不能操作自己' });

        if (action === 'kick') {
          if (target === us.email) return json(res, 400, { error: '不能下线自己，请用退出登录' });
          const r = await pool.query('DELETE FROM sessions WHERE email=$1', [target]);
          audit(us.email, 'admin.kick', target + ' (' + r.rowCount + ' 个会话)', ip, req.headers['user-agent']);
          return json(res, 200, { ok: true, removed: r.rowCount });
        }

        if (action === 'delete') await pool.query('DELETE FROM users WHERE email=$1', [target]);
        else {
          const st = (action === 'approve' || action === 'activate') ? 'active'
            : action === 'reject' ? 'rejected' : 'blocked';
          await pool.query('UPDATE users SET status=$2 WHERE email=$1', [target, st]);
        }
        if (action === 'approve' || action === 'activate') {
          sendMail(target, '账号已开通',
            '你的导航站账号已通过审核，现在可以登录：https://your-domain.example/login',
            '<p>你的导航站账号已通过审核。</p><p><a href="https://your-domain.example/login">点此登录</a></p>')
            .catch(() => {});
        }
        if (action === 'block') {
          // 停用即强制下线：把该用户全部会话置为过期（保留行用于 /_me 告知「已被停用」）
          await pool.query('UPDATE sessions SET exp = now() WHERE email=$1', [target]);
          sendMail(target, '账号已被停用',
            '你的导航站账号已被管理员停用，暂时无法登录。如有疑问，请联系管理员。',
            '<p>你的导航站账号已被管理员停用，暂时无法登录。</p><p>如有疑问，请联系管理员。</p>')
            .catch(() => {});
        }
        audit(us.email, 'admin.' + action, target, ip, req.headers['user-agent']);
        return json(res, 200, { ok: true });
      }

      if (p === '/auth-api/admin/session' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const target = String(body.email || '').toLowerCase();
        const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter(Number.isFinite) : [];
        if (!target || !ids.length) return json(res, 400, { error: 'bad request' });
        const r = await pool.query(
          'DELETE FROM sessions WHERE email=$1 AND id = ANY($2::bigint[])', [target, ids]);
        audit(us.email, 'admin.kick_one', target + ' (' + r.rowCount + ' 个会话)', ip, req.headers['user-agent']);
        return json(res, 200, { ok: true, removed: r.rowCount });
      }

      return json(res, 404, { error: 'not found' });
    }

    /* /admin 由 nginx 直接提供静态 SPA，此处不再有服务端渲染后台 */
    if (p === '/admin' || p.startsWith('/admin/')) {
      return json(res, 404, { error: 'not here' });
    }
    redirect(res, '/login');
  } catch (e) {
    console.error('[err]', e);
    send(res, 500, page('出错了', `<div class="card"><h1>服务异常</h1><p class="sub">${esc(e.message)}</p></div>`));
  }
});

(async () => {
  try {
    await initDb();
    initMailer();
    await initPluginGovernance().catch((e) => console.error('[plugin-governance] init failed:', e.message));
    await syncPluginPolicies().catch((e) => console.error('[plugin-governance] sync failed:', e.message));
    await syncAllFullAccessStates().catch(() => {});
    startRelayServer();
    server.listen(PORT, '127.0.0.1', () => {

sampleMetrics();
setInterval(sampleMetrics, 30000).unref?.();

// 空闲回收：15 分钟没人访问就停实例（省内存）
setInterval(() => {
  try {
    const now = Date.now();
    // 先清理授权已失效的用户（过期/撤销/次数用完）
    (async () => {
      try {
        const { rows } = await pool.query(
          `SELECT u.email, u.dsh_user FROM users u
           LEFT JOIN LATERAL (
             SELECT g.level, g.expires_at, g.max_runs, g.used_runs, g.revoked_at
             FROM grants g WHERE g.email = u.email AND g.capability = 'dsh.access'
             ORDER BY g.id DESC LIMIT 1) g ON true
           WHERE u.role <> 'admin'`);
        for (const r of rows) {
          const g = r.g;
          const valid = g && !g.revoked_at && (!g.expires_at || new Date(g.expires_at) > new Date())
                        && (g.max_runs == null || g.used_runs < g.max_runs);
          if (!valid) {
            const inst = dshInstance(r.email);
            if (inst && inst.port !== 3080 && instanceRunning(inst)) {
              exec(`/usr/local/bin/dsh-key-lifecycle.sh revoke ${r.email}`, () => {});
              console.log(`[reap] 授权失效，收回 key 与实例：${r.email}`);
            }
          }
        }
      } catch (e) {}
    })();

    runningInstanceUsers().forEach((u) => {
      const email = emailOfUnixUser(u);
      // auth 重启/实例由外部启动时内存里没有上次访问时间：先给一个完整空闲窗口，不能当成「从未访问」马上误杀
      if (email && !dshLastUse.has(email)) { dshLastUse.set(email, now); return; }
      const last = email ? (dshLastUse.get(email) || 0) : 0;
      if (now - last > IDLE_MS) {
        exec(`systemctl stop dsh-user@${u}`, () => {});
        if (email) dshLastUse.delete(email);
        const mins = last ? Math.round((now - last) / 60000) : null;
        console.log(`[reap] 停止空闲实例 dsh-user@${u}（${mins === null ? '从未访问' : '空闲 ' + mins + ' 分钟'}）`);
      }
    });
  } catch (e) {}
}, 60000).unref?.();

// 资源调度：每 15 秒检查临时加速到期并自动恢复基线
setInterval(() => { restoreExpiredResourceBoosts().catch(() => {}); }, 15000).unref?.();

// 插件治理：定期把数据库中的最终策略快照同步到 root-owned 文件（覆盖新开通用户；幂等）
setInterval(() => { syncPluginPolicies().catch(() => {}); }, 30000).unref?.();

// 凭据保护：启动后巡检一次，之后每 15 秒巡检（DSH 原生模型页写入的 Key 会被清理，统一 env 生效）
setTimeout(() => { credentialGuardOnce().catch(() => {}); }, 3000);
setInterval(() => { credentialGuardOnce().catch(() => {}); }, 15000).unref?.();

// 预热 health 缓存，并每 20 秒后台刷新（用户永远命中缓存）
setTimeout(() => { health(true).catch(() => {}); }, 1500);
setInterval(() => {
  if (!healthBusy) { healthBusy = true; health(true).catch(() => {}).finally(() => { healthBusy = false; }); }
}, 20000).unref?.();
      console.log(`dsh-auth v2 listening on 127.0.0.1:${PORT} admin=${ADMIN_EMAIL} smtp=${smtpCfg ? 'cfg' : 'none'}`);
    });
  } catch (e) {
    console.error('[boot] DB 初始化失败:', e.message);
    process.exit(1);
  }
})();
