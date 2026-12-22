// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const helper = process.env.X11_HELPER || '/home/deepin/x11-helper.mjs';
const p = spawn(process.execPath, [helper], { env: { ...process.env, DISPLAY: ':0', XAUTHORITY: '/home/deepin/.Xauthority' }, stdio: ['pipe', 'pipe', 'inherit'] });
let buf = ''; let id = 0; const waiters = new Map();
p.stdout.on('data', d => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const m = JSON.parse(line); const w = waiters.get(m.id); if (w) { waiters.delete(m.id); w(m); } } });
function call(method, params = {}) { const n = ++id; return new Promise((resolve, reject) => { const t = setTimeout(() => { waiters.delete(n); reject(new Error('timeout ' + method)); }, 20000); waiters.set(n, (m) => { clearTimeout(t); resolve(m); }); p.stdin.write(JSON.stringify({ id: n, method, params }) + '\n'); }); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const apps = (await call('listApps')).result;
const term = apps.find(a => /deepin-terminal/i.test(a.bundleId || '') || /终端/.test(a.name));
if (!term) { console.log('NO_TERMINAL', apps); p.kill(); process.exit(1); }
const ga = await call('getApp', { selector: term.id }); console.log('getApp', JSON.stringify(ga.result || ga.error));
const appHandle = ga.result.appHandle;
const wins = (await call('listWindows', { appHandle })).result; console.log('windows', wins.map(w => ({ id: w.windowId, title: w.title, bounds: w.bounds })));
const w = wins[0]; const windowId = w.windowId;
const ss0 = await call('screenshot', { appHandle, windowId }); fs.writeFileSync('/home/deepin/x11-before.png', Buffer.from(ss0.result.data, 'base64'));
// click inside terminal near bottom, then type a harmless echo command and Return.
const click = await call('click', { appHandle, windowId, x: Math.round(w.bounds.width * 0.35), y: Math.round(w.bounds.height * 0.82), mouseButton: 'left', clickCount: 1 });
console.log('click', JSON.stringify(click.result || click.error));
const typed = await call('typeText', { appHandle, windowId, text: 'echo DXW_INPUT_OK' });
console.log('typeText', JSON.stringify(typed.result || typed.error));
const key = await call('pressKey', { appHandle, windowId, key: 'Return' });
console.log('pressKey', JSON.stringify(key.result || key.error));
await sleep(1200);
const ss1 = await call('screenshot', { appHandle, windowId }); fs.writeFileSync('/home/deepin/x11-after.png', Buffer.from(ss1.result.data, 'base64'));
console.log('saved screenshots', ss0.result.data.length, ss1.result.data.length, 'pixels', ss1.result.pixelWidth, ss1.result.pixelHeight);
p.kill('SIGTERM');
setTimeout(() => process.exit(0), 300);
