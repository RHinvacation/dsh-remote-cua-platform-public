// SPDX-License-Identifier: LicenseRef-MITNC-1.0
const fs = require('fs');
const p = process.argv[2];
if (!p) { console.error('usage: dsh-strip-user-bundles.js <package.json>'); process.exit(2); }
const st = fs.statSync(p);
const j = JSON.parse(fs.readFileSync(p, 'utf8'));
const b = j && j.dsh && j.dsh.profile && j.dsh.profile.bundles;
if (!Array.isArray(b)) process.exit(0);
const drop = new Set(['@deepseek-ai/dsh-experimental-inspector-profile', '@deepseek-ai/dsh-experimental-auto-review']);
const next = b.filter((x) => !drop.has(x));
if (next.length === b.length) process.exit(0);
j.dsh.profile.bundles = next;
const tmp = p + '.strip.tmp';
fs.writeFileSync(tmp, JSON.stringify(j, null, 2) + '\n', { mode: st.mode & 0o777 });
fs.chownSync(tmp, st.uid, st.gid);
fs.renameSync(tmp, p);
