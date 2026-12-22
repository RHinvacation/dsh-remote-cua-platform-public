// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const helper = process.env.X11_HELPER || '/home/deepin/x11-helper-launch.mjs';
const p = spawn(process.execPath, [helper], { env: { ...process.env, DISPLAY: ':0', XAUTHORITY: '/home/deepin/.Xauthority' }, stdio: ['pipe', 'pipe', 'inherit'] });
let buf = ''; let id = 0; const waiters = new Map();
p.stdout.on('data', d => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const m = JSON.parse(line); const w = waiters.get(m.id); if (w) { waiters.delete(m.id); w(m); } } });
function call(method, params = {}) { const n = ++id; return new Promise((resolve, reject) => { const t = setTimeout(() => { waiters.delete(n); reject(new Error('timeout ' + method)); }, 20000); waiters.set(n, (m) => { clearTimeout(t); resolve(m); }); p.stdin.write(JSON.stringify({ id: n, method, params }) + '\n'); }); }
const out = {};
const la = await call('listApps');
if (!Array.isArray(la.result)) { console.log(JSON.stringify(la)); p.kill(); process.exit(1); }
out.total = la.result.length;
out.running = la.result.filter(a => a.isRunning).map(a => ({ id: a.id, name: a.displayName, bundleId: a.bundleId }));
out.installedSample = la.result.filter(a => !a.isRunning).slice(0, 6).map(a => ({ id: a.id, name: a.displayName, bundleId: a.bundleId, desktopId: a.desktopId }));
const targetId = process.env.TEST_APP_ID || 'dde-file-manager';
const fm = la.result.find(a => a.bundleId === targetId);
if (!fm) { out.error = targetId + ' desktop entry not found'; console.log(JSON.stringify(out, null, 2)); p.kill(); process.exit(1); }
out.chosen = { id: fm.id, name: fm.displayName, isRunning: fm.isRunning };
const ga = await call('getApp', { selector: fm.id });
out.getApp = ga.result ? { appHandle: ga.result.appHandle, running: ga.result.running, authorizationId: ga.result.authorization?.id?.slice(0, 12) } : ga.error;
if (!ga.result) { console.log(JSON.stringify(out, null, 2)); p.kill(); process.exit(1); }
const launch = await call('launchApp', { appHandle: ga.result.appHandle });
out.launchApp = launch.result || launch.error;
if (launch.result) {
  const wins = await call('listWindows', { appHandle: launch.result.appHandle });
  out.windows = wins.result ? wins.result.map(w => ({ id: w.windowId, title: w.title, bounds: w.bounds })) : wins.error;
  if (wins.result && wins.result.length) {
    await new Promise(r => setTimeout(r, 1800));
    const ss = await call('screenshot', { appHandle: launch.result.appHandle, windowId: wins.result[0].windowId });
    if (ss.result) { fs.writeFileSync('/home/deepin/x11-launched.png', Buffer.from(ss.result.data, 'base64')); out.screenshot = { pixels: [ss.result.pixelWidth, ss.result.pixelHeight], b64len: ss.result.data.length }; } else out.screenshot = ss.error;
  }
}
console.log(JSON.stringify(out, null, 2));
p.kill('SIGTERM'); setTimeout(() => process.exit(0), 300);
