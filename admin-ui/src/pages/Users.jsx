// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useRef, useState } from 'react';
import { useApi, postAction, postJson, fmtDay, fmtTime } from '../api.js';
import { useDragClose } from '../sheet.js';

const LABEL = { pending: '待审核', active: '正常', blocked: '停用', rejected: '已拒绝' };
const ACT = {
  'login': '登录成功', 'login.blocked': '登录被拒', 'login.unknown': '未注册邮箱',
  'otp.request': '获取验证码', 'otp.fail': '验证码错误', 'otp.expired': '验证码过期',
  'otp.locked': '验证码锁定', 'register.request': '注册申请',
  'admin.approve': '通过申请', 'admin.reject': '拒绝申请', 'admin.block': '停用账号',
  'admin.activate': '恢复账号', 'admin.delete': '删除账号',
  'admin.kick': '强制下线', 'admin.kick_one': '下线设备', 'logout': '退出登录',
  'access.dsh': '访问 DSH', 'access.denied': '越权访问',
  'key.saved': '保存 API Key', 'key.deleted': '删除 API Key',
  'grant.request': '申请权限', 'admin.grant': '授权变更', 'admin.revoke': '撤销授权',
  'admin.reject_grant': '驳回申请', 'instance.restart': '重启实例', 'session.revoke': '退出其他设备',
};
/* 部分早期记录没有 detail：按动作补一句说明 */
const DETAIL_FALLBACK = {
  'login': '邮箱验证码登录成功', 'login.unknown': '未注册邮箱尝试登录',
  'register.request': '提交注册申请', 'logout': '主动退出登录',
  'otp.expired': '登录验证码已过期', 'otp.locked': '验证码错误次数过多，已锁定',
};
const detailOf = (a) => (a && (a.detail || DETAIL_FALLBACK[a.action])) || '';
const fmtFull = (d) => {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
};
const fmtShort = (d) => fmtFull(d).slice(5, 16);
const BAD = /fail|blocked|unknown|expired|locked|reject|delete|kick|denied/;
const TABS = [
  ['all', '系统用户'], ['pending', '待审核'], ['active', '正常'],
  ['blocked', '停用'], ['rejected', '已拒绝'],
];

function Detail({ email, me, onClose, onChanged, onDeleted }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const sheetRef = useDragClose(onClose);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    let alive = true;
    fetch(`/auth-api/admin/user?email=${encodeURIComponent(email)}`, {
      credentials: 'same-origin', cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => { if (alive) { setD(j); setErr(''); } })
      .catch(() => alive && setErr('加载失败'));
    const onEsc = (e) => e.key === 'Escape' && onCloseRef.current();
    document.addEventListener('keydown', onEsc);
    return () => { alive = false; document.removeEventListener('keydown', onEsc); };
  }, [email]);

  const kickOne = async (s) => {
    if (!confirm(`下线这台设备？\n${s.device} · ${s.ip || '未知 IP'}`)) return;
    setBusy('s' + s.ids.join(','));
    try {
      await postJson('/auth-api/admin/session', { email, ids: s.ids });
      setBusy('');
      // 只把这一台设备从当前详情里移除，并通知外层把该用户在线数局部减去（不重拉整页）
      setD((prev) => (prev ? { ...prev, sessions: prev.sessions.filter((x) => x !== s) } : prev));
      onChanged && onChanged(email, (u) => ({ online: Math.max(0, (u.online || 0) - (Array.isArray(s.ids) ? s.ids.length : 1)) }));
    } catch (e) { alert(e.message); setBusy(''); }
  };

  const kickAll = async () => {
    if (!confirm(`让 ${email} 的所有设备立即下线？`)) return;
    setBusy('all');
    try {
      await postAction(email, 'kick');
      setBusy('');
      setD((prev) => (prev ? { ...prev, sessions: [] } : prev));
      onChanged && onChanged(email, { online: 0 });
    } catch (e) { alert(e.message); setBusy(''); }
  };

  const accountAction = async (action) => {
    if (busy) return;
    if (action === 'delete' && !confirm(`确定删除 ${email}？此操作会移除账号及相关访问授权，无法恢复。`)) return;
    if (action === 'block' && !confirm(`停用 ${email}？该用户将无法继续访问，已在线设备会被下线。`)) return;
    setBusy('a' + action);
    try {
      await postAction(email, action);
      setBusy('');
      if (action === 'delete') { onDeleted && onDeleted(email); onClose(); return; }
      const next = action === 'block' ? 'blocked' : action === 'reject' ? 'rejected' : 'active';
      setD((prev) => (prev ? { ...prev, user: { ...prev.user, status: next } } : prev));
      onChanged && onChanged(email, action === 'block' ? { status: 'blocked', online: 0 } : { status: next });
      if (action === 'block' || action === 'kick') setD((prev) => (prev ? { ...prev, sessions: [] } : prev));
    } catch (e) { alert(e.message); setBusy(''); }
  };

  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet" ref={sheetRef}>
        <div className="sheet-head">
          <div>
            <b>{email}</b>
            {email === me ? <span className="pill admin" style={{ marginLeft: 8 }}>管理员</span> : null}
          </div>
          <button className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>

        {err && <div className="empty">{err}</div>}
        {!d && !err && <div className="empty">加载中…</div>}
        {d && (
          <>
            <div className="kv">
              <div><span>状态</span><b><span className={'pill ' + d.user.status}>{LABEL[d.user.status]}</span></b></div>
              <div><span>注册时间</span><b className="mono">{fmtFull(d.user.created_at)}</b></div>
              <div><span>最近登录</span><b className="mono">{d.user.last_login ? fmtFull(d.user.last_login) : '—'}</b></div>
              <div><span>最近 IP</span><b className="mono">{d.user.last_ip || '—'}</b></div>
            </div>
            {email !== me && (
              <div className="uc-detail-acts">
                {d.user.status === 'pending' && (<>
                  <button type="button" className="primary" disabled={!!busy} onClick={() => accountAction('approve')}>{busy === 'aapprove' ? '处理中…' : '通过'}</button>
                  <button type="button" disabled={!!busy} onClick={() => accountAction('reject')}>{busy === 'areject' ? '处理中…' : '拒绝'}</button>
                </>)}
                {d.user.status === 'active' && <button type="button" disabled={!!busy} onClick={() => accountAction('block')}>{busy === 'ablock' ? '处理中…' : '停用账号'}</button>}
                {(d.user.status === 'blocked' || d.user.status === 'rejected') && <button type="button" disabled={!!busy} onClick={() => accountAction('activate')}>{busy === 'aactivate' ? '处理中…' : '恢复账号'}</button>}
                <button type="button" className="danger" disabled={!!busy} onClick={() => accountAction('delete')}>{busy === 'adelete' ? '删除中…' : '删除账号'}</button>
              </div>
            )}

            <div className="sec-t">
              在线设备 <span>{d.sessions.length}</span>
              {email !== me && d.sessions.length > 0 && (
                <button className="danger sm right" disabled={busy === 'all'} onClick={kickAll}>
                  全部下线
                </button>
              )}
            </div>
            <div className="mini-list">
              {d.sessions.length === 0 && <div className="empty-s">暂无活跃会话</div>}
              {d.sessions.map((s, i) => (
                <div className="mini-row dev-row" key={i}>
                  <span className="dev">
                    {s.device}
                    {s.current ? <span className="pill active cur">当前</span> : null}
                  </span>
                  <span className="ip">{s.ip || '—'}{s.geo ? <em className="ev-geo">{s.geo}</em> : null}</span>
                  <span className="tm">{fmtFull(s.last_seen)}</span>
                  {!s.current && email !== me && (
                    <button className="danger sm" disabled={busy === 's' + s.ids.join(',')}
                      onClick={() => kickOne(s)}>下线</button>
                  )}
                </div>
              ))}
            </div>

            <div className="sec-t">活动记录 <span>{d.activity.length}</span></div>
            <div className="ev-list">
              {d.activity.length === 0 && <div className="empty-s">暂无记录</div>}
              {d.activity.map((a, i) => (
                <div className={'ev' + (BAD.test(a.action) ? ' bad' : '') + (a.action === 'logout' ? ' act-logout' : '')} key={i}>
                  <div className="ev-main">
                    <span className="ev-act">{ACT[a.action] || a.action}</span>
                    <span className="ev-time">{fmtFull(a.created_at)}</span>
                  </div>
                  <div className="ev-meta">
                    {detailOf(a) ? <span className="ev-detail">{detailOf(a)}</span> : null}
                    <span className="ev-env">{[a.device, a.ip, a.geo].filter(Boolean).join(' · ')}</span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </aside>
    </>
  );
}


export default function Users() {
  const { data, err } = useApi('/auth-api/admin/users', 5000);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [sel, setSel] = useState(null);
  const [userList, setUserList] = useState(null);
  useEffect(() => { if (data && data.users) setUserList(data.users); }, [data]);

  if (err) return <div className="empty">{err}</div>;
  if (!data) return <div className="empty">加载中…</div>;

  const users = userList || data.users;
  const me = data.me;
  /* 只改被操作的那一个用户（局部更新，不重拉整张列表） */
  const patchUser = (email, patch) => setUserList((prev) => (prev || data.users).map((u) => (u.email === email ? { ...u, ...(typeof patch === 'function' ? patch(u) : patch) } : u)));
  // 只有通过管理员审核的账号才是系统用户（正常/停用）；待审核与已拒绝只是注册申请，不计入系统用户。
  const isSystemUser = (u) => u.status !== 'pending' && u.status !== 'rejected';
  const counts = { all: users.filter(isSystemUser).length, pending: 0, active: 0, blocked: 0, rejected: 0 };
  users.forEach((u) => { counts[u.status] = (counts[u.status] || 0) + 1; });
  const shown = users.filter(
    (u) => ((tab === 'all') ? isSystemUser(u) : u.status === tab) &&
      (!q || u.email.toLowerCase().includes(q.toLowerCase()))
  );

  const run = async (email, action) => {
    if (action === 'delete' && !confirm(`确定删除 ${email}？`)) return;
    if (action === 'kick' && !confirm(`让 ${email} 的所有设备立即下线？`)) return;
    setBusy(email + action);
    try {
      await postAction(email, action);
      setBusy('');
      if (action === 'delete') setUserList((prev) => (prev || data.users).filter((u) => u.email !== email));
      else if (action === 'kick') patchUser(email, { online: 0 });
      else if (action === 'block') patchUser(email, { status: 'blocked' });
      else if (action === 'reject') patchUser(email, { status: 'rejected' });
      else patchUser(email, { status: 'active' });
    } catch (e) { alert(e.message); setBusy(''); }
  };

  const Btn = ({ email, action, label, danger, primary }) => (
    <button className={(danger ? 'danger ' : '') + (primary ? 'primary' : '')} disabled={busy === email + action}
      onClick={(e) => { e.stopPropagation(); run(email, action); }}>{label}</button>
  );

  return (
    <>
      <div className="page-head">
        <h1>系统用户管理</h1>
        <p>已开通的系统账号与访问状态 · 待审核注册在「待审核」页签审批 · 点任意用户查看设备 / IP / 活动记录</p>
      </div>

      <div className="ufilters">
        <div className="toolbar chipsrow uf-chips">
          {TABS.map(([k, label]) => (
            <button key={k} className={'chip-btn' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>
              {label}<span className="cn">{counts[k] || 0}</span>
            </button>
          ))}
        </div>
        <div className="toolbar usearch uf-search">
          <input className="search" placeholder="搜索邮箱" value={q}
            onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <div className="list">
        {shown.length === 0 && <div className="empty">没有匹配的用户</div>}
        {shown.map((u) => {
          const admin = u.role === 'admin';
          return (
            <div className="ucard" key={u.email} role="button" tabIndex={0}
              onClick={() => setSel(u.email)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(u.email); } }}>
              <div className="uc-head">
                <b className="em">{u.email}</b>
                {admin ? <span className="pill admin">管理员</span> : null}
                <span className="uc-status"><span className={'pill ' + u.status}>{LABEL[u.status] || u.status}</span></span>
                <span className="uc-chev" aria-hidden="true">›</span>
              </div>
              <div className="uc-meta">
                {u.online > 0
                  ? <span className="online"><i />{u.online} 在线</span>
                  : <span className="offline">离线</span>}
                <span>{u.last_login ? `最近登录 ${fmtShort(u.last_login)}` : '从未登录'}</span>
                {u.last_ip ? <span className="mono uc-ip">最近 IP {u.last_ip}</span> : null}
              </div>
              <div className="uc-acts" onClick={(e) => e.stopPropagation()}>
                {u.status === 'pending' && (<>
                  <Btn email={u.email} action="approve" label="通过" primary />
                  <Btn email={u.email} action="reject" label="拒绝" />
                </>)}
                {u.status === 'active' && u.email !== me && <Btn email={u.email} action="block" label="停用" />}
                {(u.status === 'blocked' || u.status === 'rejected') && <Btn email={u.email} action="activate" label="恢复" />}
                {u.email !== me && u.online > 0 && <Btn email={u.email} action="kick" label="下线" />}
                {u.email !== me && <Btn email={u.email} action="delete" label="删除" danger />}
                {u.email === me ? <span className="uc-hint">点卡片查看在线设备 / IP / 活动记录</span> : null}
              </div>
            </div>
          );
        })}
      </div>

      {sel && <Detail email={sel} me={me} onClose={() => setSel(null)} onChanged={patchUser} onDeleted={(email) => setUserList((prev) => (prev || data.users).filter((u) => u.email !== email))} />}
    </>
  );
}
