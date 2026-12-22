#!/usr/bin/env node
// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/*
 * DSH Remote CUA — Linux X11 native helper (JSONL stdio protocol).
 * MVP: X11 via xdotool / xprop / xwininfo / ffmpeg x11grab. No model key, no network listener.
 * Reads {id,method,params}\n frames on stdin, replies {id,result}\n or {id,error:{code,message}}\n.
 */
import { execFileSync, spawn } from 'node:child_process';
import process from 'node:process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DISPLAY = process.env.DISPLAY || ':0';
const ENV = { ...process.env, DISPLAY };
if (!ENV.XAUTHORITY) {
  try { ENV.XAUTHORITY = `${process.env.HOME || '/home/deepin'}/.Xauthority`; } catch (_) {}
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function run(bin, args, opts = {}) {
  return execFileSync(bin, args, { env: ENV, timeout: 8000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
}
function str(b) { return b.toString('utf8').replace(/\0/g, '').trim(); }

const MODS = { command: 'ctrl', control: 'ctrl', ctrl: 'ctrl', option: 'alt', alt: 'alt', shift: 'shift', win: 'super', super: 'super', meta: 'super' };
const KEYS = { enter: 'Return', return: 'Return', escape: 'Escape', esc: 'Escape', tab: 'Tab', space: 'space', backspace: 'BackSpace', delete: 'Delete', del: 'Delete', up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next', insert: 'Insert', plus: 'plus', minus: 'minus', comma: 'comma', period: 'period', slash: 'slash' };
function keyName(k) {
  const s = String(k || '');
  if (/^f([1-9]|1[0-2])$/i.test(s)) return s.toUpperCase();
  return KEYS[s.toLowerCase()] || s;
}
function keyChord(key, modifiers = []) {
  return [...modifiers.map((m) => MODS[String(m).toLowerCase()] || m), keyName(key)].join('+');
}
function buttonName(b) { return b === 'right' ? '3' : b === 'middle' ? '2' : '1'; }

function rootProp(name) {
  try { return str(run('xprop', ['-root', name])); } catch (_) { return ''; }
}
function windowIds() {
  const ids = [];
  for (const prop of ['_NET_CLIENT_LIST_STACKING', '_NET_CLIENT_LIST']) {
    const line = rootProp(prop);
    const m = line.match(/window id # (.*)$/);
    if (m) {
      for (const t of m[1].split(',')) {
        const v = t.trim();
        if (/^0x[0-9a-f]+$/i.test(v) && !ids.includes(v)) ids.push(v);
      }
    }
    if (ids.length) break;
  }
  return ids;
}
function parseXprop(text, name) {
  const line = text.split('\n').find((l) => l.startsWith(name + '(') || l.startsWith(name + '=') || l.startsWith(name + ' '));
  if (!line) return '';
  if (name === 'WM_CLASS') {
    const ms = [...line.matchAll(/=\s*"([^"]*)"/g)].map((x) => x[1]);
    return ms.join('/');
  }
  const m = line.match(/=\s*(.*)$/);
  if (!m) return '';
  return m[1].replace(/^"|"$/g, '');
}
function windowInfo(id) {
  let text = '';
  try { text = str(run('xprop', ['-id', id, '_NET_WM_NAME', 'WM_NAME', 'WM_CLASS', '_NET_WM_PID', '_NET_WM_STATE', '_NET_WM_WINDOW_TYPE'])); } catch (_) { return null; }
  let geo = {};
  try {
    const out = str(run('xdotool', ['getwindowgeometry', '--shell', id]));
    for (const l of out.split('\n')) { const i = l.indexOf('='); if (i > 0) geo[l.slice(0, i)] = l.slice(i + 1); }
  } catch (_) { return null; }
  const width = Number(geo.WIDTH), height = Number(geo.HEIGHT), x = Number(geo.X), y = Number(geo.Y);
  if (![width, height, x, y].every(Number.isFinite) || width < 20 || height < 20) return null;
  const rawTitle = parseXprop(text, '_NET_WM_NAME') || parseXprop(text, 'WM_NAME');
  const cls = parseXprop(text, 'WM_CLASS') || '';
  const parts = cls.split('/').filter(Boolean);
  const classShort = parts[0] || '';
  const classLong = parts[1] || parts[0] || 'x11';
  const pidRaw = (text.match(/_NET_WM_PID\(CARDINAL\)\s*=\s*(\d+)/) || [])[1];
  const pid = pidRaw ? Number(pidRaw) : null;
  // Skip DDE shell helper surfaces (desktop/dock) from application discovery.
  if (/^dde-shell\/(desktop|dock)$/i.test(classShort) || /^org\.deepin\.dde-shell$/i.test(classLong)) return null;
  if (/^org\.deepin\.ds\.dock$/i.test(rawTitle)) return null;
  return { windowId: id, pid, title: rawTitle || classShort || id, className: classShort || classLong, bundleId: classLong, bounds: { x, y, width, height } };
}
function windows() {
  const out = [];
  for (const id of windowIds()) { const w = windowInfo(id); if (w) out.push(w); }
  return out;
}
function runningApps() {
  const map = new Map();
  for (const w of windows()) {
    const key = w.pid ? `pid:${w.pid}` : `class:${w.bundleId}`;
    let a = map.get(key);
    if (!a) { a = { appHandle: `x11:${key}`, pid: w.pid, name: w.title || w.className, bundleId: w.bundleId, running: true, windows: [] }; map.set(key, a); }
    a.windows.push(w);
    if (a.windows.length === 1) a.name = w.title || w.className;
  }
  return [...map.values()];
}
let desktopCache = { at: 0, list: [] };
function installedApps() {
  if (Date.now() - desktopCache.at < 3000) return desktopCache.list;
  const home = process.env.HOME || '/home/deepin';
  const dirs = [
    ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':').filter(Boolean).map((d) => path.join(d, 'applications')),
    path.join(home, '.local/share/applications'),
  ];
  const seen = new Set();
  const list = [];
  for (const dir of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.desktop')); } catch (_) { continue; }
    for (const f of files) {
      try {
        const text = fs.readFileSync(path.join(dir, f), 'utf8');
        let inMain = false; let ended = false; const kv = {};
        for (const raw of text.split('\n')) {
          const l = raw.trim();
          if (!l || l.startsWith('#')) continue;
          if (l.startsWith('[')) { if (l === '[Desktop Entry]') inMain = true; else if (inMain) { ended = true; break; } continue; }
          if (!inMain || ended) continue;
          const i = l.indexOf('=');
          if (i > 0) { const k = l.slice(0, i).trim(); if (!(k in kv)) kv[k] = l.slice(i + 1).trim(); }
        }
        if (!inMain || kv.Type !== 'Application' || kv.NoDisplay === 'true' || kv.Hidden === 'true' || kv.Terminal === 'true' || !kv.Name || !kv.Exec) continue;
        if (kv.TryExec && kv.TryExec.startsWith('/') && !fs.existsSync(kv.TryExec.split(/\s+/)[0])) continue;
        const desktopId = f.replace(/\.desktop$/, '');
        if (seen.has(desktopId)) continue;
        seen.add(desktopId);
        const first = kv.Exec.replace(/^["']|["']$/g, '').split(/\s+/)[0] || '';
        const execBin = path.basename(first);
        list.push({ desktopId, desktopFile: path.join(dir, f), name: kv.Name, exec: kv.Exec, execBin, startupWMClass: kv.StartupWMClass || '', bundleId: desktopId, appHandle: 'desktop:' + desktopId, running: false, installed: true });
      } catch (_) {}
    }
  }
  desktopCache = { at: Date.now(), list };
  return list;
}
function desktopMatches(d, w) {
  const cls = String(w.bundleId || '').toLowerCase(), short = String(w.className || '').toLowerCase();
  const want = [d.bundleId, d.startupWMClass, d.execBin].filter(Boolean).map((x) => String(x).toLowerCase());
  return want.some((x) => x && (x === cls || x === short));
}
function apps() {
  const running = runningApps();
  const seen = new Set();
  for (const a of running) {
    seen.add(String(a.bundleId || '').toLowerCase());
    for (const w of a.windows) { seen.add(String(w.className || '').toLowerCase()); seen.add(String(w.bundleId || '').toLowerCase()); }
  }
  const result = [...running];
  for (const d of installedApps()) {
    const ids = [d.bundleId, d.startupWMClass, d.execBin].filter(Boolean).map((x) => x.toLowerCase());
    if (ids.some((x) => seen.has(x))) continue; // running app already listed under its X11 window handle
    result.push({ ...d, windows: [] });
  }
  return result;
}
function findApp(selector) {
  const s = String(selector || '');
  if (s.startsWith('desktop:')) {
    const id = s.slice(8);
    const d = installedApps().find((x) => x.desktopId === id);
    if (d) { const wins = windows().filter((w) => desktopMatches(d, w)); return { ...d, windows: wins, running: wins.length > 0 }; }
  }
  const all = apps();
  let a = all.find((x) => x.appHandle === s);
  if (!a) a = all.find((x) => x.bundleId === s || x.name === s || x.windows.some((w) => w.title === s || w.windowId === s));
  if (!a) a = all.find((x) => s && (x.name.toLowerCase().includes(s.toLowerCase()) || x.bundleId.toLowerCase().includes(s.toLowerCase())));
  return a || null;
}
function publicApp(a) {
  const running = a.running !== false;
  return {
    id: a.appHandle, appHandle: a.appHandle, identity: a.bundleId || null,
    name: a.name, displayName: a.name, bundleId: a.bundleId,
    isRunning: running, running, ...(a.pid ? { pid: a.pid } : {}),
    ...(a.desktopId ? { desktopId: a.desktopId } : {}),
  };
}
function publicWindow(w) { return { windowId: w.windowId, appName: w.title, title: w.title, bounds: w.bounds, isOnScreen: true, onCurrentSpace: null }; }
function appWindows(appHandle) {
  const a = findApp(appHandle);
  if (!a) throw nativeError('INVALID_APP', 'Unknown application handle: ' + appHandle);
  if (a.installed) { const wins = windows().filter((w) => desktopMatches(a, w)); return { ...a, windows: wins, running: wins.length > 0 }; }
  return a;
}
function parseDesktopExec(execLine) {
  const parts = []; const re = /"([^"]*)"|'([^']*)'|(\S+)/g; let m;
  while ((m = re.exec(execLine))) { const t = m[1] ?? m[2] ?? m[3]; if (/^%[a-zA-Z]$/.test(t)) continue; parts.push(t); }
  return parts;
}
async function launchDesktop(a) {
  const started = { appHandle: a.appHandle, name: a.name, bundleId: a.bundleId, running: true, dispatched: true, foregroundChanged: null };
  if (a.windows && a.windows.length) return started;
  try { run('gio', ['launch', a.desktopFile], { timeout: 6000 }); }
  catch (_) {
    // Fallback for minimal systems without gio: spawn the cleaned Exec command detached.
    const argv = parseDesktopExec(a.exec);
    if (!argv.length) throw nativeError('CANNOT_LAUNCH', 'No launch command for ' + a.name);
    const child = spawn(argv[0], argv.slice(1), { env: ENV, detached: true, stdio: 'ignore' });
    child.unref();
  }
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const ws = windows().filter((w) => desktopMatches(a, w));
    if (ws.length) return started;
  }
  throw nativeError('LAUNCH_TIMEOUT', 'Application did not open a matching X11 window in time: ' + a.name);
}
function pickWindow(a, windowId) {
  const w = windowId ? a.windows.find((x) => x.windowId === windowId) : a.windows[0];
  if (!w) throw nativeError('WINDOW_NOT_FOUND', 'Window not found: ' + windowId);
  return w;
}
function nativeError(code, message) { const e = new Error(message); e.code = code; return e; }
function activeWindowId() { try { return str(run('xdotool', ['getactivewindow'])); } catch (_) { return null; } }
function focusWindow(id) {
  // Best-effort focus; never block input on a WM that does not acknowledge activation.
  try { run('xdotool', ['windowactivate', '--sync', id], { timeout: 1500 }); }
  catch (_) { try { run('xdotool', ['windowfocus', '--sync', id], { timeout: 800 }); } catch (_) {} }
}
function keyDownMods(mods) { for (const m of mods) { const mm = MODS[String(m).toLowerCase()] || m; try { run('xdotool', ['keydown', mm]); } catch (_) {} } }
function keyUpMods(mods) { for (const m of [...mods].reverse()) { const mm = MODS[String(m).toLowerCase()] || m; try { run('xdotool', ['keyup', mm]); } catch (_) {} } }
function atScreen(w, params) { return { x: Math.round(w.bounds.x + Number(params.x || 0)), y: Math.round(w.bounds.y + Number(params.y || 0)) }; }
function actionResult(extra = {}) { return { dispatched: true, foregroundChanged: null, ...extra }; }

function capture(w) {
  const { x, y, width, height } = w.bounds;
  const png = run('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${width}x${height}`, '-i', `${DISPLAY}+${x},${y}`, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'], { timeout: 12000 });
  if (!png || png.length < 30 || png[0] !== 0x89 || png[1] !== 0x50) throw nativeError('SCREENSHOT_FAILED', 'ffmpeg did not return a PNG image');
  const pixelWidth = png.readUInt32BE(16), pixelHeight = png.readUInt32BE(20);
  return { mimeType: 'image/png', data: png.toString('base64'), pixelWidth, pixelHeight, windowId: w.windowId, bounds: w.bounds, coordinateSpace: 'window-pixels' };
}

async function handle(method, p = {}) {
  switch (method) {
    case 'getCapabilities':
      return { permissions: { accessibility: true, screenRecording: true }, sessionLocked: false };
    case 'permissionStatus':
      // Compatibility shim: DSH 0.3.0-rc.2 only defines darwin/windows system-permission
      // shapes. Return the Windows-compatible status shape so the CUA settings panel can
      // load; actual Linux capabilities are reported by getCapabilities().platform=linux.
      return { platform: 'windows', sessionLocked: false, captureAvailable: true, elevated: false, helper: { name: 'dsh-cua-x11', path: '/home/deepin/x11-helper.mjs' } };
    case 'listApps': return apps().map(publicApp);
    case 'findApps': { const q = p.query == null ? null : String(p.query).toLowerCase(); return apps().filter((a) => !q || a.name.toLowerCase().includes(q) || a.bundleId.toLowerCase().includes(q) || a.windows.some((w) => w.title.toLowerCase().includes(q))).slice(0, p.maxAppMatches || 50).map(publicApp); }
    case 'getApp': {
      const a = findApp(p.selector);
      if (!a) throw nativeError('APP_NOT_FOUND', 'No X11 application matches selector: ' + p.selector);
      const authId = createHash('sha256').update('dsh-cua-x11:' + a.bundleId).digest('hex');
      const running = a.installed ? !!(a.windows && a.windows.length) : true;
      return { appHandle: a.appHandle, name: a.name, bundleId: a.bundleId, running, authorization: { id: authId, name: a.name } };
    }
    case 'launchApp': {
      const a = appWindows(p.appHandle);
      if (a.windows && a.windows.length) return { appHandle: a.appHandle, name: a.name, bundleId: a.bundleId, running: true, dispatched: true, foregroundChanged: null };
      if (!a.installed || !a.desktopFile) throw nativeError('CANNOT_LAUNCH', 'Application is not running and has no launchable desktop entry');
      return await launchDesktop(a);
    }
    case 'listWindows': { const a = appWindows(p.appHandle); return a.windows.map(publicWindow); }
    case 'getState': {
      const a = appWindows(p.appHandle);
      let w = null;
      if (p.windowId) w = pickWindow(a, p.windowId);
      else { const act = activeWindowId(); w = a.windows.find((x) => x.windowId === act) || a.windows[0] || null; }
      const lines = a.windows.map((x) => `Window ${x.windowId} "${x.title}" app="${a.name}" class="${a.bundleId}" bounds=${x.bounds.width}x${x.bounds.height}+${x.bounds.x}+${x.bounds.y}${w && x.windowId === w.windowId ? ' [selected]' : ''}`);
      const tree = ['X11 application observation (no semantic accessibility tree on this provider; use screenshot + coordinate input):', ...lines].join('\n');
      return { appHandle: a.appHandle, windowId: p.windowId || null, focusedWindowId: activeWindowId(), snapshotId: 'x11-' + Date.now(), tree, windows: a.windows.map(publicWindow), truncated: false, hasUnreadableElements: true };
    }
    case 'screenshot': { const a = appWindows(p.appHandle); return capture(pickWindow(a, p.windowId)); }
    case 'activate':
    case 'show': {
      const a = appWindows(p.appHandle); const w = pickWindow(a, p.windowId);
      focusWindow(w.windowId);
      try { run('xdotool', ['windowraise', w.windowId], { timeout: 800 }); } catch (_) {}
      return { dispatched: true, foregroundChanged: true, windowId: w.windowId };
    }
    case 'mouseMove': { const a = appWindows(p.appHandle); const w = pickWindow(a, p.windowId); const pt = atScreen(w, p); run('xdotool', ['mousemove', String(pt.x), String(pt.y)]); return actionResult(); }
    case 'click': {
      const a = appWindows(p.appHandle); const w = pickWindow(a, p.windowId); const pt = atScreen(w, p); const mods = p.modifiers || [];
      focusWindow(w.windowId); run('xdotool', ['mousemove', String(pt.x), String(pt.y)]); keyDownMods(mods);
      try {
        if (p.holdMs != null && Number(p.holdMs) > 0) { const b = buttonName(p.mouseButton); run('xdotool', ['mousedown', b]); await sleep(Math.min(5000, Number(p.holdMs))); run('xdotool', ['mouseup', b]); }
        else run('xdotool', ['click', '--repeat', String(p.clickCount || 1), '--delay', '80', buttonName(p.mouseButton)]);
      } finally { keyUpMods(mods); }
      return actionResult();
    }
    case 'toggleMouse': { const a = appWindows(p.appHandle); const w = pickWindow(a, p.windowId); focusWindow(w.windowId); run('xdotool', [p.direction === 'down' ? 'mousedown' : 'mouseup', buttonName(p.mouseButton)]); return actionResult(); }
    case 'typeText': { const a = appWindows(p.appHandle); const w = pickWindow(a, p.windowId); focusWindow(w.windowId); if (p.text) run('xdotool', ['type', '--delay', '8', '--clearmodifiers', '--', String(p.text)]); return actionResult(); }
    case 'paste': { const a = appWindows(p.appHandle); const w = pickWindow(a, p.windowId); focusWindow(w.windowId); if (p.text) run('xdotool', ['type', '--delay', '5', '--clearmodifiers', '--', String(p.text)]); return actionResult({ format: p.format || 'text' }); }
    case 'pressKey': { const a = appWindows(p.appHandle); if (p.windowId) focusWindow(p.windowId); run('xdotool', ['key', '--clearmodifiers', '--delay', '15', keyChord(p.key, p.modifiers || [])]); return actionResult(); }
    case 'sendKeyEvent': { const a = appWindows(p.appHandle); if (p.windowId) focusWindow(p.windowId); run('xdotool', [p.direction === 'down' ? 'keydown' : 'keyup', keyName(p.key)]); return actionResult(); }
    case 'scroll': { const a = appWindows(p.appHandle); const w = pickWindow(a, p.windowId); const pt = atScreen(w, p); run('xdotool', ['mousemove', String(pt.x), String(pt.y)]); const dy = Math.max(-10, Math.min(10, Number(p.deltaLinesY || 0))), dx = Math.max(-10, Math.min(10, Number(p.deltaLinesX || 0))); for (let i = 0; i < Math.abs(dy); i++) run('xdotool', ['click', dy > 0 ? '5' : '4']); for (let i = 0; i < Math.abs(dx); i++) run('xdotool', ['click', dx > 0 ? '7' : '6']); return actionResult(); }
    case 'drag': {
      const a = appWindows(p.appHandle); const w = pickWindow(a, p.windowId); const mods = p.modifiers || [];
      const from = { x: Math.round(w.bounds.x + Number(p.fromX || 0)), y: Math.round(w.bounds.y + Number(p.fromY || 0)) };
      const to = { x: Math.round(w.bounds.x + Number(p.toX || 0)), y: Math.round(w.bounds.y + Number(p.toY || 0)) };
      const steps = Math.min(240, Math.max(1, Number(p.steps) || 12)); const durMs = Math.min(5000, Math.max(1, Number(p.durationMs) || 300));
      focusWindow(w.windowId); run('xdotool', ['mousemove', String(from.x), String(from.y)]); keyDownMods(mods); run('xdotool', ['mousedown', buttonName(p.mouseButton)]);
      try { for (let i = 1; i <= steps; i++) { run('xdotool', ['mousemove', String(Math.round(from.x + (to.x - from.x) * i / steps)), String(Math.round(from.y + (to.y - from.y) * i / steps))]); await sleep(durMs / steps); } } finally { run('xdotool', ['mouseup', buttonName(p.mouseButton)]); keyUpMods(mods); }
      return actionResult();
    }
    default: throw nativeError('NOT_SUPPORTED', `X11 MVP helper does not implement method: ${method}`);
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let nl;
  while ((nl = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
    if (!line) continue;
    let req;
    try { req = JSON.parse(line); } catch (_) { continue; }
    Promise.resolve().then(() => handle(req.method, req.params || {})).then((result) => {
      process.stdout.write(JSON.stringify({ id: req.id, result }) + '\n');
    }, (e) => {
      process.stdout.write(JSON.stringify({ id: req.id, error: { code: (e && e.code) || 'NATIVE_ERROR', message: String((e && e.message) || e) } }) + '\n');
    });
  }
});
process.stdin.on('end', () => process.exit(0));
process.stdout.on('error', () => process.exit(0));
