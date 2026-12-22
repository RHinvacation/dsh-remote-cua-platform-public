// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/** Host half of the models-settings bundle.
 *
 * Also enforces the site's full-access authorization policy for ordinary users:
 * any tool call whose session resolves to `danger-full-access` is denied unless
 * root-owned dsh-auth state for this OS user allows it and has not expired.
 * Admin account (OS user `dsh`) is exempt and keeps direct full access.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const GUARD_DIR = '/etc/dsh/full-access';
const ADMIN_USER = 'dsh';
const DENY_REASON = '完全权限未获管理员授权或授权已到期。请切换到「工作区内修改」或「仅可查看」；如需使用完全权限，请联系管理员在系统后台开启。';

/** @type {string[]} */
export const inject = ['tools', 'sandboxPolicy'];

export function apply(ctx) {
  let username = '';
  try { username = os.userInfo().username || process.env.USER || ''; } catch (e) { username = process.env.USER || ''; }

  ctx.tools.guard((exec) => {
    const agent = exec && exec.agent;
    const session = agent && agent.session;
    if (!session) return undefined;

    let mode = null;
    try { mode = ctx.sandboxPolicy.resolve({ session }).mode; } catch (e) { return undefined; }
    if (mode !== 'danger-full-access') return undefined;

    // 管理员账号直接允许；普通用户必须读取 root 写入的授权状态。
    if (username === ADMIN_USER || process.env.DSH_FULL_ACCESS_EXEMPT === '1') return undefined;

    let state = null;
    try {
      state = JSON.parse(fs.readFileSync(path.join(GUARD_DIR, username + '.json'), 'utf8'));
    } catch (e) { state = null; }

    // 仅 root-owned 文件；dsh-auth 只为管理员写入 exempt，普通用户状态只能是 allowed + expires_at。
    if (state && state.exempt === true && username === ADMIN_USER) return undefined;

    const expires = state && state.expires_at != null ? Date.parse(state.expires_at) : null;
    const valid = !!(state
      && state.allowed === true
      && (state.expires_at == null || (Number.isFinite(expires) && expires > Date.now())));
    if (valid) return undefined;

    return {
      reason: DENY_REASON,
      info: { name: 'FullAccessNotAuthorizedError', code: 'FULL_ACCESS_NOT_AUTHORIZED' },
    };
  });
}
