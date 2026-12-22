#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/*
 * DSH Remote CUA — Linux green bridge.
 * Outbound-only WSS to the cloud device gateway; runs the local X11 native helper
 * as a child for authorized `--native-stdio` jobs and relays stdio as base64 frames.
 * No inbound listener, no model key, no DSH installation required on the Linux PC.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2);
let cfgPath = process.env.DSH_CUA_LINUX_CONFIG || path.join(os.homedir(), '.dsh-cua-linux', 'bridge.json');
for (let i = 0; i < args.length; i++) if (args[i] === '--config' && args[i + 1]) cfgPath = args[++i];
let cfg;
try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) { console.error('[cua-linux-bridge] cannot read config', cfgPath, e.message); process.exit(1); }
if (!cfg.gateway || !cfg.device || !cfg.token) { console.error('[cua-linux-bridge] config needs gateway/device/token'); process.exit(1); }
const helper = cfg.helper || path.join(path.dirname(new URL(import.meta.url).pathname), 'x11-helper.mjs');
const childEnv = { ...process.env, DISPLAY: cfg.display || process.env.DISPLAY || ':0', XAUTHORITY: cfg.xauthority || process.env.XAUTHORITY || path.join(os.homedir(), '.Xauthority') };
const jobs = new Map();
let ws = null;
let stopped = false;

function log(...a) { console.error(new Date().toISOString(), '[cua-linux-bridge]', ...a); }
function send(obj) { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(obj)); } catch (_) {} } }
function b64(buf) { return Buffer.from(buf).toString('base64'); }

function collectDeviceMeta() {
  let macs = [];
  try {
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list || []) {
        if (!a || a.internal || !a.mac || a.mac === '00:00:00:00:00:00') continue;
        const m = a.mac.toUpperCase();
        if (!macs.includes(m)) macs.push(m);
      }
    }
  } catch (_) {}
  let osVersion = '';
  try {
    const rel = fs.readFileSync('/etc/os-release', 'utf8');
    const m = rel.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
    if (m && m[1]) osVersion = m[1];
  } catch (_) {}
  try { if (os.release && os.release()) osVersion = osVersion ? osVersion + ' · ' + os.release() : os.release(); } catch (_) {}
  if (!osVersion) { try { osVersion = os.type(); } catch (_) {} }
  return {
    mac: macs.join(', '),
    os: (() => { try { return String(os.type() || '').toLowerCase(); } catch (_) { return 'linux'; } })(),
    osVersion,
    hostname: (() => { try { return os.hostname(); } catch (_) { return ''; } })(),
    arch: os.arch(),
    bridgeVersion: '1.1.2-linux',
  };
}

function startJob(id, a) {
  if (!Array.isArray(a) || a.length !== 1 || a[0] !== '--native-stdio') { send({ type: 'error', id, message: 'invalid linux helper arguments' }); return; }
  let child;
  try { child = spawn(process.execPath, [helper], { env: childEnv, stdio: ['pipe', 'pipe', 'pipe'] }); }
  catch (e) { send({ type: 'error', id, message: 'spawn helper failed: ' + e.message }); return; }
  const job = { child, closed: false };
  jobs.set(id, job);
  child.stdout.on('data', (d) => send({ type: 'stdout', id, data: b64(d) }));
  child.stderr.on('data', (d) => send({ type: 'stderr', id, data: b64(d) }));
  child.stdin.on('error', () => {});
  child.on('error', (e) => { if (!job.closed) { job.closed = true; jobs.delete(id); send({ type: 'error', id, message: e.message }); } });
  child.on('exit', (code, sig) => {
    if (job.closed) return;
    job.closed = true; jobs.delete(id);
    send({ type: 'exit', id, code: typeof code === 'number' ? code : 1 });
  });
}
function stopJob(id, killNow = false) {
  const j = jobs.get(id); if (!j) return;
  try { j.child.stdin.end(); } catch (_) {}
  if (killNow) { try { j.child.kill('SIGTERM'); } catch (_) {} setTimeout(() => { try { j.child.kill('SIGKILL'); } catch (_) {} }, 1500).unref(); }
  else setTimeout(() => { try { j.child.kill('SIGTERM'); } catch (_) {} }, 1500).unref();
}
function handleMessage(raw) {
  let m; try { m = JSON.parse(typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8')); } catch (_) { return; }
  if (!m || typeof m.type !== 'string') return;
  if (m.type === 'exec') { if (typeof m.id === 'string') startJob(m.id, m.args); return; }
  if (m.type === 'stdin' && typeof m.id === 'string') {
    const j = jobs.get(m.id); if (j && typeof m.data === 'string') { try { j.child.stdin.write(Buffer.from(m.data, 'base64')); } catch (_) {} }
    return;
  }
  if (m.type === 'stdin-end' && typeof m.id === 'string') { const j = jobs.get(m.id); if (j) { try { j.child.stdin.end(); } catch (_) {} } return; }
  if (m.type === 'close' && typeof m.id === 'string') { stopJob(m.id, false); return; }
}

function connect() {
  if (stopped) return;
  let url;
  try {
    const u = new URL(cfg.gateway);
    u.searchParams.set('device', cfg.device); u.searchParams.set('token', cfg.token);
    url = u.toString();
  } catch (e) { log('bad gateway url', e.message); process.exit(1); }
  const sock = new WebSocket(url);
  ws = sock;
  sock.addEventListener('open', () => { log('connected to gateway as device', cfg.device); send({ type: 'hello', meta: collectDeviceMeta() }); });
  sock.addEventListener('message', (ev) => handleMessage(ev.data));
  sock.addEventListener('error', (e) => { log('socket error:', (e && e.message) || 'connection failed'); });
  sock.addEventListener('close', () => {
    if (ws === sock) ws = null;
    for (const id of [...jobs.keys()]) stopJob(id, true);
    if (stopped) return;
    log('connection closed; reconnecting in 2s');
    // Keep the event loop alive while waiting to reconnect (no unref!), otherwise a
    // revoked/restarted gateway would make the bridge process exit silently.
    setTimeout(connect, 2000);
  });
}
process.on('SIGINT', () => { stopped = true; for (const id of [...jobs.keys()]) stopJob(id, true); try { ws?.close(); } catch (_) {} process.exit(0); });
process.on('SIGTERM', () => process.emit('SIGINT'));
connect();
