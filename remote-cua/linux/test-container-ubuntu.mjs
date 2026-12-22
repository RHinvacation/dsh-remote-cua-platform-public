// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/* Generic non-deepin X11 regression: run inside Ubuntu 24.04 + Xvfb + openbox + xterm. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const helper = process.env.X11_HELPER || '/tmp/x11-helper.mjs';
const p = spawn(process.execPath, [helper], { env: { ...process.env, DISPLAY: process.env.DISPLAY || ':99' }, stdio: ['pipe', 'pipe', 'inherit'] });
let buf = ''; let id = 0; const waiters = new Map();
p.stdout.on('data', d => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const m = JSON.parse(line); const w = waiters.get(m.id); if (w) { waiters.delete(m.id); w(m); } } });
function call(method, params = {}) { const n = ++id; return new Promise((resolve, reject) => { const t = setTimeout(() => { waiters.delete(n); reject(new Error('timeout ' + method)); }, 20000); waiters.set(n, (m) => { clearTimeout(t); resolve(m); }); p.stdin.write(JSON.stringify({ id: n, method, params }) + '\n'); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = {};
const caps = await call('getCapabilities'); out.caps = caps.result;
const la = await call('listApps');
if (!Array.isArray(la.result)) { console.log(JSON.stringify({ out, error: la })); p.kill(); process.exit(1); }
out.apps = la.result.map(a => ({ id: a.id, name: a.displayName, bundleId: a.bundleId, isRunning: a.isRunning }));
const term = la.result.find(a => /xterm/i.test(a.bundleId || '') || a.isRunning);
if (!term) { console.log(JSON.stringify({ out, error: 'no xterm app discovered' })); p.kill(); process.exit(1); }
const ga = await call('getApp', { selector: term.id });
if (!ga.result) { console.log(JSON.stringify({ out, error: ga.error })); p.kill(); process.exit(1); }
const appHandle = ga.result.appHandle; out.getApp = { appHandle, running: ga.result.running };
const wins = await call('listWindows', { appHandle }); out.windows = (wins.result || []).map(w => ({ id: w.windowId, title: w.title, bounds: w.bounds }));
if (!wins.result || !wins.result.length) { console.log(JSON.stringify(out)); p.kill(); process.exit(1); }
const w = wins.result[0];
out.state = (await call('getState', { appHandle, windowId: w.windowId })).result?.windowId;
const ss0 = await call('screenshot', { appHandle, windowId: w.windowId });
if (ss0.result) { fs.writeFileSync('/tmp/ubuntu-before.png', Buffer.from(ss0.result.data, 'base64')); out.before = { pixels: [ss0.result.pixelWidth, ss0.result.pixelHeight], bytes: ss0.result.data.length }; } else out.before = ss0.error;
out.click = (await call('click', { appHandle, windowId: w.windowId, x: Math.round(w.bounds.width * 0.4), y: Math.round(w.bounds.height * 0.85), mouseButton: 'left', clickCount: 1 })).result;
out.typeText = (await call('typeText', { appHandle, windowId: w.windowId, text: 'echo UBUNTU_X11_OK' })).result;
out.pressKey = (await call('pressKey', { appHandle, windowId: w.windowId, key: 'Return' })).result;
await sleep(700);
const ss1 = await call('screenshot', { appHandle, windowId: w.windowId });
if (ss1.result) { fs.writeFileSync('/tmp/ubuntu-after.png', Buffer.from(ss1.result.data, 'base64')); out.after = { pixels: [ss1.result.pixelWidth, ss1.result.pixelHeight], bytes: ss1.result.data.length }; } else out.after = ss1.error;
console.log(JSON.stringify(out, null, 2));
p.kill('SIGTERM'); setTimeout(() => process.exit(0), 300);
