// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { spawn } from 'node:child_process';
const helper = process.env.X11_HELPER || '/home/deepin/x11-helper.mjs';
const p = spawn(process.execPath, [helper], { env: { ...process.env, DISPLAY: process.env.DISPLAY || ':0', XAUTHORITY: process.env.XAUTHORITY || '/home/deepin/.Xauthority' }, stdio: ['pipe', 'pipe', 'inherit'] });
let buf = ''; let id = 0; const waiters = new Map();
p.stdout.on('data', d => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); const m = JSON.parse(line); const w = waiters.get(m.id); if (w) { waiters.delete(m.id); w(m); } } });
function call(method, params = {}) { const n = ++id; return new Promise((resolve) => { waiters.set(n, resolve); p.stdin.write(JSON.stringify({ id: n, method, params }) + '\n'); }); }
const out = {};
out.caps = (await call('getCapabilities')).result;
const la = await call('listApps'); out.apps = (la.result || []).map(a => ({ id: a.id, name: a.name, bundleId: a.bundleId }));
const app = (la.result || [])[0];
if (!app) { out.error = 'no apps discovered'; console.log(JSON.stringify(out, null, 2)); p.kill(); process.exit(1); }
const wins = await call('listWindows', { appHandle: app.appHandle }); out.windows = (wins.result || []).map(w => ({ id: w.windowId, title: w.title, bounds: w.bounds }));
const w = (wins.result || [])[0];
const st = await call('getState', { appHandle: app.appHandle, windowId: w.windowId });
out.state = st.result ? { windowId: st.result.windowId, snapshotId: st.result.snapshotId, tree: st.result.tree.slice(0, 220) } : st;
const ss = await call('screenshot', { appHandle: app.appHandle, windowId: w.windowId });
out.screenshot = ss.result ? { mimeType: ss.result.mimeType, b64len: ss.result.data.length, pixelWidth: ss.result.pixelWidth, pixelHeight: ss.result.pixelHeight, windowId: ss.result.windowId, bounds: ss.result.bounds, coordinateSpace: ss.result.coordinateSpace } : ss;
console.log(JSON.stringify(out, null, 2));
p.kill();
