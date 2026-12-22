// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const p = spawn(process.execPath, ['/home/deepin/x11-helper.mjs'], { env: { ...process.env, DISPLAY: ':0', XAUTHORITY: '/home/deepin/.Xauthority' }, stdio: ['pipe', 'pipe', 'inherit'] });
let buf = ''; let id = 0; const waiters = new Map();
p.stdout.on('data', d => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const m = JSON.parse(line); const w = waiters.get(m.id); if (w) { waiters.delete(m.id); w(m); } } });
function call(method, params = {}) { const n = ++id; return new Promise((resolve, reject) => { const t = setTimeout(() => { waiters.delete(n); reject(new Error('timeout ' + method)); }, 15000); waiters.set(n, (m) => { clearTimeout(t); resolve(m); }); p.stdin.write(JSON.stringify({ id: n, method, params }) + '\n'); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const out = {};
const apps = (await call('listApps')).result;
const term = apps.find(a => /deepin-terminal/i.test(a.bundleId || ''));
if (!term) { console.log('NO_TERMINAL'); p.kill(); process.exit(1); }
const appHandle = (await call('getApp', { selector: term.id })).result.appHandle;
const w = (await call('listWindows', { appHandle })).result[0]; const windowId = w.windowId;
const shot = async (name) => { const r = await call('screenshot', { appHandle, windowId }); if (r.result) fs.writeFileSync('/home/deepin/' + name, Buffer.from(r.result.data, 'base64')); return r; };
// fill terminal with many lines, then scroll to top using wheel up (button 4 = negative deltaLinesY here)
out.typeFill = (await call('typeText', { appHandle, windowId, text: 'seq 1 55' })).result;
out.enterFill = (await call('pressKey', { appHandle, windowId, key: 'Return' })).result;
await sleep(500);
await shot('x11-filled.png');
out.scroll = (await call('scroll', { appHandle, windowId, x: 500, y: 300, deltaLinesX: 0, deltaLinesY: -8 })).result;
await sleep(300);
await shot('x11-scrolled.png');
// paste via helper (xdotool type fallback), then run
out.paste = (await call('paste', { appHandle, windowId, text: 'echo PASTE_OK', format: 'text' })).result;
out.enterPaste = (await call('pressKey', { appHandle, windowId, key: 'Return' })).result;
await sleep(300);
out.sendKeyDown = (await call('sendKeyEvent', { appHandle, windowId, key: 'x', direction: 'down' })).result;
out.sendKeyUp = (await call('sendKeyEvent', { appHandle, windowId, key: 'x', direction: 'up' })).result;
out.mouseMove = (await call('mouseMove', { appHandle, windowId, x: 200, y: 200 })).result;
out.toggleDown = (await call('toggleMouse', { appHandle, windowId, mouseButton: 'left', direction: 'down' })).result;
out.toggleUp = (await call('toggleMouse', { appHandle, windowId, mouseButton: 'left', direction: 'up' })).result;
out.drag = (await call('drag', { appHandle, windowId, fromX: 20, fromY: 20, toX: 420, toY: 20, durationMs: 200, steps: 6 })).result;
await sleep(400);
await shot('x11-more.png');
console.log(JSON.stringify(out));
p.kill('SIGTERM'); setTimeout(() => process.exit(0), 300);
