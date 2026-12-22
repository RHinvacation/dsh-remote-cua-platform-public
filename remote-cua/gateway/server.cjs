#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/*
 * Remote CUA device gateway (Linux control plane).
 *
 * - Device bridge (private PC) connects outbound: /device-gw?device=ID&token=TOKEN
 * - Linux-side CUA helper proxy connects loopback only: /provider?device=ID&token=TOKEN
 *
 * The gateway only relays stdio of the official Windows helper process. It stores
 * no screen contents or model keys and requires a per-device token. Device and
 * provider tokens are the same pairing secret (stored as SHA-256 only here).
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const WS = require(process.env.DSH_WS_MODULE || '/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/ws');

const HOST = process.env.DSH_REMOTE_CUA_HOST || '127.0.0.1';
const PORT = Number(process.env.DSH_REMOTE_CUA_PORT || 9444);
const DEVICES_FILE = process.env.DSH_REMOTE_CUA_DEVICES || '/etc/dsh-remote-cua/devices.json';
const TELEMETRY_FILE = process.env.DSH_REMOTE_CUA_TELEMETRY || '/var/lib/dsh-remote-cua/device-telemetry.json';
const USAGE_FILE = process.env.DSH_REMOTE_CUA_USAGE || '/var/lib/dsh-remote-cua/device-usage.jsonl';
const USAGE_TRIM_BYTES = 512 * 1024;
const USAGE_KEEP_LINES = 2000;
const MAX_ARGS = 24, MAX_ARG_LEN = 2048, MAX_JOBS_PER_DEVICE = 12;

function sha256(s) { return crypto.createHash('sha256').update(String(s || '')).digest('hex'); }
function safeEqHex(a, b) {
  try { const x = Buffer.from(String(a), 'hex'), y = Buffer.from(String(b), 'hex'); return x.length === y.length && crypto.timingSafeEqual(x, y); } catch (_) { return false; }
}
function loadDevices() {
  try {
    const j = JSON.parse(fs.readFileSync(DEVICES_FILE, 'utf8'));
    return (j && typeof j.devices === 'object' && j.devices) ? j.devices : {};
  } catch (_) { return {}; }
}
const devices = new Map(); // deviceId -> { ws, jobs: Set }
const jobs = new Map(); // jobId -> { pws, deviceId, closed }

function loadTelemetryFile() {
  try {
    const j = JSON.parse(fs.readFileSync(TELEMETRY_FILE, 'utf8'));
    return { devices: (j && j.devices && typeof j.devices === 'object') ? j.devices : {} };
  } catch (_) { return { devices: {} }; }
}
const telemetry = loadTelemetryFile();
function saveTelemetry() {
  try {
    fs.mkdirSync(path.dirname(TELEMETRY_FILE), { recursive: true, mode: 0o700 });
    const tmp = TELEMETRY_FILE + '.gw-' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, devices: telemetry.devices }, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(tmp, TELEMETRY_FILE);
    try { fs.chmodSync(TELEMETRY_FILE, 0o600); } catch (_) {}
  } catch (e) { log('telemetry save error:', e.message); }
}
function appendUsage(deviceId, type, detail) {
  try {
    const reg = loadDevices();
    const d = Object.hasOwn(reg, deviceId) ? reg[deviceId] : null;
    fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true, mode: 0o700 });
    fs.appendFileSync(USAGE_FILE, JSON.stringify({ ts: new Date().toISOString(), device: deviceId, owner: (d && d.owner) || '', type, detail: detail || '' }) + '\n', { mode: 0o600 });
    try { if (fs.statSync(USAGE_FILE).size > USAGE_TRIM_BYTES) { const lines = fs.readFileSync(USAGE_FILE, 'utf8').split('\n').filter(Boolean); fs.writeFileSync(USAGE_FILE, lines.slice(-USAGE_KEEP_LINES).join('\n') + '\n', { mode: 0o600 }); } } catch (_) {}
  } catch (e) { log('usage write error:', e.message); }
}
function clientIp(req) {
  const xr = String(req.headers['x-real-ip'] || '').trim();
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return (xr || xff || String(req.socket && req.socket.remoteAddress || '')).replace(/^::ffff:/, '');
}
function isPrivateIp(ip) {
  return !ip || ip === '::1' || ip.startsWith('127.') || ip.startsWith('10.') || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^169\.254\./.test(ip);
}
const geoCache = new Map();
async function geoOf(ip) {
  if (isPrivateIp(ip)) return '局域网';
  const hit = geoCache.get(ip);
  if (hit && Date.now() - hit.t < 6 * 3600 * 1000) return hit.geo;
  try {
    const r = await fetch('http://ip-api.com/json/' + encodeURIComponent(ip) + '?lang=zh-CN&fields=status,country,regionName,city,isp', { signal: AbortSignal.timeout(3500) });
    const j = await r.json();
    const geo = (j && j.status === 'success') ? ([j.regionName, j.city].filter(Boolean).join(' ') || j.country || null) : null;
    geoCache.set(ip, { t: Date.now(), geo });
    return geo;
  } catch (_) { geoCache.set(ip, { t: Date.now(), geo: null }); return null; }
}

function rejectUpgrade(socket, code, text) {
  try {
    socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  } catch (_) {}
  try { socket.destroy(); } catch (_) {}
}
const DEBUG = process.env.DSH_REMOTE_CUA_DEBUG === '1';
function log(...a) { console.error(new Date().toISOString(), '[cua-gw]', ...a); }
function dbg(...a) { if (DEBUG) log(...a); }

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, devices: [...devices.keys()], jobs: jobs.size }));
    return;
  }
  res.writeHead(404); res.end();
});
const wss = new WS.WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024, perMessageDeflate: false });

function validArgs(args) {
  if (!Array.isArray(args) || args.length < 1 || args.length > MAX_ARGS) return false;
  // Linux green bridge: raw native JSONL helper stream (Linux X11 provider).
  if (args.length === 1 && args[0] === '--native-stdio') return true;
  for (const a of args) {
    if (typeof a !== 'string' || a.length === 0 || a.length > MAX_ARG_LEN) return false;
    if (!/^[\x20-\x7e]+$/.test(a)) return false;
  }
  const mode = args[0];
  if (mode !== '--serve' && mode !== '--bridge') return false;
  const known = new Set(['--serve', '--bridge', '--instance-id', '--host-pid', '--runtime-key', '--connect-timeout-ms', '--grace-ms']);
  let sawMode = 0;
  for (let i = 0; i < args.length; i++) {
    if (!known.has(args[i])) return false;
    if (args[i] === '--serve' || args[i] === '--bridge') { sawMode++; continue; }
    const v = args[i + 1];
    if (v === undefined || v.startsWith('--')) return false;
    if (args[i] === '--instance-id' && !/^[0-9a-f]{32}$/.test(v)) return false;
    if (args[i] === '--runtime-key' && !/^[0-9a-f]{64}$/.test(v)) return false;
    if ((args[i] === '--connect-timeout-ms' || args[i] === '--grace-ms' || args[i] === '--host-pid') && !/^[0-9]{1,9}$/.test(v)) return false;
    i++;
  }
  return sawMode === 1;
}

function sendJson(ws, obj) {
  if (ws && ws.readyState === WS.OPEN) {
    try { ws.send(JSON.stringify(obj)); } catch (_) {}
  }
}

function handleProvider(ws, deviceId) {
  let jobId = null;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw.toString()); } catch (_) { return; }
    if (!m || typeof m.type !== 'string') return;
    if (m.type === 'exec') {
      if (jobId !== null) return sendJson(ws, { type: 'error', message: 'one exec per provider connection' });
      if (!validArgs(m.args)) return sendJson(ws, { type: 'error', message: 'invalid helper arguments' });
      const dev = devices.get(deviceId);
      if (!dev || dev.ws.readyState !== WS.OPEN) return sendJson(ws, { type: 'error', message: 'device offline' });
      if (dev.jobs.size >= MAX_JOBS_PER_DEVICE) return sendJson(ws, { type: 'error', message: 'device busy' });
      jobId = randomUUID();
      dbg('provider exec', deviceId, jobId.slice(0,8), 'mode', m.args[0], 'argc', m.args.length);
      dev.jobs.add(jobId);
      jobs.set(jobId, { pws: ws, deviceId, closed: false });
      sendJson(ws, { type: 'accepted', id: jobId });
      sendJson(dev.ws, { type: 'exec', id: jobId, args: m.args });
      const tprev = telemetry.devices[deviceId] || {};
      telemetry.devices[deviceId] = { ...tprev, lastJobAt: new Date().toISOString(), jobCount: (Number(tprev.jobCount) || 0) + 1 };
      saveTelemetry();
      appendUsage(deviceId, 'job', '远程任务 · ' + String(m.args[0] || 'exec'));
      return;
    }
    if (jobId === null) return;
    const dev = devices.get(deviceId);
    if (!dev) return;
    if (m.type === 'stdin' || m.type === 'stdin-end' || m.type === 'close') {
      dbg('p->d', m.type, jobId.slice(0,8), typeof m.data === 'string' ? m.data.length : 0);
      sendJson(dev.ws, { type: m.type, id: jobId, data: typeof m.data === 'string' ? m.data : undefined });
    }
  });
  ws.on('close', () => {
    if (jobId !== null) dbg('provider ws closed', jobId.slice(0,8));
    if (jobId === null) return;
    const j = jobs.get(jobId);
    if (!j) return;
    jobs.delete(jobId);
    const dev = devices.get(deviceId);
    if (dev) {
      dev.jobs.delete(jobId);
      sendJson(dev.ws, { type: 'close', id: jobId });
    }
  });
  ws.on('error', () => {});
}

function handleDevice(ws, deviceId, req) {
  const prev = devices.get(deviceId);
  if (prev && prev.ws !== ws && prev.ws.readyState === WS.OPEN) {
    // A newer bridge instance replaces the old one; fail old jobs cleanly.
    for (const id of [...prev.jobs]) failJob(id, 'device reconnected');
    try { prev.ws.close(4001, 'replaced'); } catch (_) {}
  }
  const rec = { ws, jobs: new Set() };
  devices.set(deviceId, rec);
  const ip = clientIp(req || { headers: {}, socket: {} });
  const now = new Date().toISOString();
  const tprev = telemetry.devices[deviceId] || {};
  telemetry.devices[deviceId] = { ...tprev, ip: ip || null, userAgent: String((req && req.headers && req.headers['user-agent']) || '').slice(0, 200), connectedAt: now, lastSeenAt: now };
  saveTelemetry();
  appendUsage(deviceId, 'connect', 'Bridge 上线' + (ip ? ' · ' + ip : ''));
  geoOf(ip).then((geo) => {
    if (geo != null) {
      telemetry.devices[deviceId] = { ...(telemetry.devices[deviceId] || {}), geo };
      saveTelemetry();
    }
  });
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw.toString()); } catch (_) { return; }
    if (m && m.type === 'hello' && m.meta && typeof m.meta === 'object') {
      const meta = {};
      for (const k of ['mac', 'os', 'osVersion', 'hostname', 'arch', 'bridgeVersion']) {
        if (typeof m.meta[k] === 'string' && m.meta[k].trim()) meta[k] = m.meta[k].trim().slice(0, 240);
      }
      telemetry.devices[deviceId] = { ...(telemetry.devices[deviceId] || {}), ...meta, metaAt: new Date().toISOString() };
      saveTelemetry();
      appendUsage(deviceId, 'info', '设备信息上报 · ' + (meta.osVersion || meta.os || '系统信息') + (meta.mac ? ' · ' + meta.mac : ''));
      return;
    }
    if (!m || typeof m.type !== 'string' || typeof m.id !== 'string') return;
    const j = jobs.get(m.id);
    if (!j || j.deviceId !== deviceId) return;
    if (m.type === 'stdout' || m.type === 'stderr') {
      dbg('d->p', m.type, m.id.slice(0,8), typeof m.data === 'string' ? m.data.length : 0);
      if (typeof m.data === 'string') sendJson(j.pws, { type: m.type, data: m.data });
    } else if (m.type === 'exit') {
      dbg('d->p exit', m.id.slice(0,8), m.code);
      jobs.delete(m.id); rec.jobs.delete(m.id);
      sendJson(j.pws, { type: 'exit', code: typeof m.code === 'number' ? m.code : 1 });
      try { j.pws.close(); } catch (_) {}
    } else if (m.type === 'error') {
      dbg('d->p error', m.id.slice(0,8), m.message);
      jobs.delete(m.id); rec.jobs.delete(m.id);
      sendJson(j.pws, { type: 'error', message: String(m.message || 'bridge error').slice(0, 500) });
      try { j.pws.close(); } catch (_) {}
    }
  });
  ws.on('close', () => {
    if (devices.get(deviceId) === rec) {
      devices.delete(deviceId);
      telemetry.devices[deviceId] = { ...(telemetry.devices[deviceId] || {}), lastDisconnectAt: new Date().toISOString() };
      saveTelemetry();
      appendUsage(deviceId, 'disconnect', 'Bridge 离线');
    }
    for (const id of [...rec.jobs]) failJob(id, 'device disconnected');
  });
  ws.on('error', () => {});
}
function failJob(id, message) {
  const j = jobs.get(id);
  if (!j) return;
  jobs.delete(id);
  const dev = devices.get(j.deviceId);
  if (dev) dev.jobs.delete(id);
  sendJson(j.pws, { type: 'error', message });
  try { j.pws.close(); } catch (_) {}
  const devRec = dev; // device rec already may be removed
}

server.on('upgrade', (req, socket, head) => {
  let u;
  try { u = new URL(req.url, 'http://127.0.0.1'); } catch (_) { return rejectUpgrade(socket, 400, 'Bad Request'); }
  if (u.pathname !== '/device-gw' && u.pathname !== '/provider') return rejectUpgrade(socket, 404, 'Not Found');
  if (u.pathname === '/provider' && req.socket.remoteAddress && !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
    return rejectUpgrade(socket, 403, 'Forbidden');
  }
  const deviceId = u.searchParams.get('device') || '';
  const token = u.searchParams.get('token') || '';
  if (!/^[a-z0-9][a-z0-9._-]{1,47}$/i.test(deviceId) || !token) return rejectUpgrade(socket, 401, 'Unauthorized');
  const reg = loadDevices();
  const d = Object.hasOwn(reg, deviceId) ? reg[deviceId] : null;
  if (!d || d.enabled === false || typeof d.tokenHash !== 'string' || !safeEqHex(sha256(token), d.tokenHash)) {
    return rejectUpgrade(socket, 401, 'Unauthorized');
  }
  if (u.pathname === '/provider') {
    const dev = devices.get(deviceId);
    if (!dev || dev.ws.readyState !== WS.OPEN) return rejectUpgrade(socket, 503, 'Device Offline');
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, deviceId, u.pathname);
  });
});
wss.on('connection', (ws, req, deviceId, pathname) => {
  if (pathname === '/device-gw') handleDevice(ws, deviceId, req);
  else handleProvider(ws, deviceId);
});

server.listen(PORT, HOST, () => log(`listening on ${HOST}:${PORT}, devicesFile=${DEVICES_FILE}`));
server.on('error', (e) => { log('server error', e.message); process.exit(1); });
process.on('SIGTERM', () => { server.close(); process.exit(0); });
