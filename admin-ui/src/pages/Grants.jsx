// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useRef, useState } from 'react';
import { useApi, postJson } from '../api.js';
import { useDragClose } from '../sheet.js';
import Governance from './Governance.jsx';

function initialGrantsTab() {
  try {
    const v = new URLSearchParams(window.location.search).get('tab');
    if (['pending', 'users', 'done', 'governance'].includes(v)) return v;
  } catch (_) {}
  return 'pending';
}

const LEVELS = [
  { v: 1, t: 'L1 只读（不能改文件）' },
  { v: 2, t: 'L2 沙箱执行（推荐）' },
  { v: 3, t: 'L3 重负载（1G 内存 / 满 CPU）' },
];
const DAYS = [1, 7, 14, 30, 90];
const RUNS = [{ v: '', t: '不限次数' }, { v: 1, t: '1 次' }, { v: 5, t: '5 次' }, { v: 20, t: '20 次' }];

function ago(iso) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 3600) return Math.max(1, Math.floor(s / 60)) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  return Math.floor(s / 86400) + ' 天前';
}

function until(iso) {
  if (!iso) return '长期';
  const t = new Date(iso).getTime();
  const d = Math.ceil((t - Date.now()) / 86400000);
  return d <= 0 ? '已过期' : d + ' 天后到期';
}

function fmtSec(d) {
  if (!d) return '—';
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
}



function FullAccessSelect({ value, disabled, onChange, timedUntil }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const opts = [
    { v: 'off', l: '完全权限：关闭' },
    ...(value === 'timed' ? [{ v: 'timed', l: '已开启至 ' + fmtSec(timedUntil), d: true }] : []),
    { v: 'follow', l: '完全权限：跟随授权' },
    { v: '60', l: '完全权限：1 小时' },
    { v: '1440', l: '完全权限：24 小时' },
  ];
  const cur = opts.find((o) => o.v === value) || opts[0];
  return (
    <div className={'gfa-dd' + (open ? ' open' : '')} ref={ref}>
      <button type="button" className="gfa-trigger" disabled={disabled} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => setOpen((x) => !x)}>
        <span>{cur.l}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 4.5 3 3 3-3" /></svg>
      </button>
      {open ? (
        <div className="gfa-menu" role="listbox" aria-label="完全权限授权">
          {opts.map((o) => (
            <button type="button" key={o.v} role="option" aria-selected={o.v === value} disabled={!!o.d}
              className={'gfa-opt' + (o.v === value ? ' on' : '') + (o.d ? ' dim' : '')}
              onClick={() => { if (o.d) return; setOpen(false); onChange(o.v); }}>
              <span>{o.l}</span>
              {o.v === value ? <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function fullAccessView(g) {
  if (!g || !g.allow_full_access) return { active: false, value: 'off' };
  const now = Date.now();
  const faExp = g.full_access_expires_at ? new Date(g.full_access_expires_at).getTime() : null;
  const grantExp = g.expires_at ? new Date(g.expires_at).getTime() : null;
  const active = (!faExp || faExp > now) && (!grantExp || grantExp > now);
  if (!active) return { active: false, value: 'off' };
  return { active: true, value: faExp ? 'timed' : 'follow' };
}

function grantState(g) {
  if (!g) return '';
  const now = new Date();
  if (g.revoked_at) return '已撤销';
  if (g.expires_at && new Date(g.expires_at) < now) return '已过期';
  if (g.max_runs != null && (g.used_runs || 0) >= g.max_runs) return '次数已用完';
  return '有效';
}


/* ---------- 管理员 / 无需改授权：直接展示账号详情 ---------- */
const BAD_ACT = /fail|blocked|unknown|expired|locked|reject|delete|kick|denied/;
const ROLE_LABEL = { admin: '管理员', user: '普通用户' };
const STATUS_LABEL = { pending: '待审核', active: '正常', blocked: '停用', rejected: '已拒绝' };
const ACT_LABEL = {
  'login': '登录成功', 'login.blocked': '登录被拒', 'login.unknown': '未注册邮箱',
  'otp.request': '获取验证码', 'otp.fail': '验证码错误', 'otp.expired': '验证码过期',
  'otp.locked': '验证码锁定', 'register.request': '注册申请', 'logout': '退出登录',
  'access.dsh': '访问 DSH', 'access.denied': '越权访问', 'key.saved': '保存 API Key', 'key.deleted': '删除 API Key',
  'admin.approve': '通过申请', 'admin.reject': '拒绝申请', 'admin.block': '停用账号', 'admin.activate': '恢复账号', 'admin.delete': '删除账号',
  'admin.kick': '强制下线', 'admin.kick_one': '下线设备', 'instance.restart': '重启实例',
  'admin.grant': '授权变更', 'admin.revoke': '撤销授权', 'admin.reject_grant': '驳回申请',
  'grant.request': '申请权限', 'session.revoke': '退出其他设备', 'otp.locked': '验证码锁定',
};

function AdminDetail({ email, onClose }) {
  const sheetRef = useDragClose(onClose);
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    fetch(`/auth-api/admin/user?email=${encodeURIComponent(email)}`, { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => { if (alive) setD(j); })
      .catch(() => { if (alive) setErr('加载失败'); });
    const onEsc = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onEsc);
    return () => { alive = false; document.removeEventListener('keydown', onEsc); };
  }, [email, onClose]);
  const u = d ? d.user : null;
  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet sheet-det sheet-fill" ref={sheetRef}>
        <div className="sheet-head">
          <div className="ev-title">
            <b>{email}</b>
            <code>{u && u.role === 'admin' ? '管理员' : '用户'}</code>
          </div>
          <button className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        {err ? <div className="empty-s">{err}</div> : !d ? (
          <div className="empty-s"><i className="spinner" />正在加载详情…</div>
        ) : (
          <>
            <div className="kv">
              <div><span>状态</span><b>{STATUS_LABEL[u.status] || u.status}</b></div>
              <div><span>角色</span><b>{ROLE_LABEL[u.role] || u.role}</b></div>
              <div><span>注册时间</span><b className="mono">{fmtSec(u.created_at)}</b></div>
              <div><span>最近登录</span><b className="mono">{u.last_login ? fmtSec(u.last_login) : '—'}</b></div>
              <div><span>最近 IP</span><b className="mono">{u.last_ip || '—'}</b></div>
            </div>
            <div className="sec-t">在线设备 <span>{d.sessions.length}</span></div>
            <div className="gwho">
              {d.sessions.length === 0 ? <div className="empty-s">暂无在线设备</div> : d.sessions.map((s, i) => (
                <div className="gwho-item" key={i}>
                  <b>{s.device || '未知设备'}{s.current ? <span className="cur-dev"> · 当前设备</span> : null}</b>
                  <p>{s.ip || '—'}{s.geo ? ' · ' + s.geo : ''} · {fmtSec(s.last_seen)}</p>
                </div>
              ))}
            </div>
            <div className="sec-t">最近活动 <span>{d.activity.length}</span></div>
            <div className="gwho gwho-act">
              {d.activity.length === 0 ? <div className="empty-s">暂无活动记录</div> : d.activity.slice(0, 15).map((a, i) => (
                <div className={'gwho-item ad-ev' + (BAD_ACT.test(a.action) ? ' bad' : '') + (a.action === 'logout' ? ' act-logout' : '')} key={i}>
                  <div className="ad-ev-head">
                    <b>{ACT_LABEL[a.action] || a.action}</b>
                    <span className="ad-ev-time">{fmtSec(a.created_at)}</span>
                  </div>
                  {a.detail ? <div className="ad-ev-detail">{a.detail}</div> : null}
                  <div className="ad-ev-env">{[a.device || '未知设备', a.ip, a.geo].filter(Boolean).join(' · ')}</div>
                </div>
              ))}
            </div>
          </>
        )}
      </aside>
    </>
  );
}

/* ---------- 最近处理 · 详情抽屉 ---------- */
function OpDetail({ op, onClose }) {
  const sheetRef = useDragClose(onClose);
  useEffect(() => {
    const onEsc = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);
  const toneColor = op.tone === 'ok' ? 'var(--ok)' : op.tone === 'bad' ? 'var(--bad)' : 'var(--fg2)';
  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet sheet-det" ref={sheetRef}>
        <div className="sheet-head">
          <div className="ev-title">
            <b>{op.label}</b>
            <code>{op.action}</code>
          </div>
          <button className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="kv">
          <div><span>对象账号</span><b>{op.email || '—'}</b></div>
          <div><span>操作类型</span><b style={{ color: toneColor }}>{op.label}</b></div>
          <div><span>处理时间</span><b className="mono">{fmtSec(op.created_at)}</b></div>
          <div><span>处理人</span><b>{op.actor || '—'}</b></div>
          {op.summary ? <div><span>{op.type === 'grant' ? '授权参数' : '说明'}</span><b>{op.summary}</b></div> : null}
          {op.source ? <div><span>操作来源</span><b>{op.source}</b></div> : null}
        </div>
        {op.reason ? (
          <>
            <div className="sec-t">申请理由</div>
            <div className="gwhy">{op.reason}</div>
          </>
        ) : null}
        <div className="sec-t">原始记录</div>
        <div className="gwhy">{op.detail || '—'}</div>
      </aside>
    </>
  );
}

/* ---------- 通用：下拉（与筛选栏 / 分页器同款 .dd 组件） ---------- */
function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 5" /></svg>
  );
}
function Dropdown({ value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const cur = options.find((o) => o.v === value) || options[0];
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onEsc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onEsc); };
  }, [open]);
  return (
    <div className="dd" ref={ref}>
      <button className={'dd-btn' + (open ? ' on' : '')} onClick={() => setOpen(!open)}>
        {cur.t}<i className="caret" />
      </button>
      {open && (
        <div className="dd-menu">
          {options.map((o) => (
            <button key={String(o.v)} className={'dd-item' + (o.v === value ? ' on' : '')}
              onClick={() => { onChange(o.v); setOpen(false); }}>
              <span>{o.t}</span>{o.v === value ? <Check /> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- 审批 / 授予 抽屉：查看申请 + 设置授权参数 + 同意/拒绝 ---------- */
function ReviewSheet({ mode, items, onClose, batch, onDone }) {
  const sheetRef = useDragClose(onClose);
  const [days, setDays] = useState(7);
  const [runs, setRuns] = useState('');
  const [level, setLevel] = useState(2);
  const [ownKey, setOwnKey] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    const onEsc = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);

  const many = !!batch || mode === 'batch' || items.length > 1;
  const title = mode === 'grant' ? (many ? '批量授权' : '授予访问权限') : (many ? '批量审批' : '审批申请');

  const approve = async () => {
    setErr(''); setBusy('approve');
    try {
      for (const it of items) {
        if (mode === 'grant') {
          await postJson('/auth-api/admin/grant', { email: it.email, action: 'grant', days, runs: runs || null, level, allow_owner_key: ownKey });
        } else {
          await postJson('/auth-api/admin/grant', { email: it.email, action: 'approve', days, runs: runs || null, level, allow_owner_key: ownKey, request_id: it.id });
        }
      }
      onClose();
      if (onDone) onDone();
    } catch (e) {
      setErr(e.message || '操作失败');
      setBusy('');
    }
  };

  const revoke = async () => {
    setErr(''); setBusy('revoke');
    try {
      await postJson('/auth-api/admin/grant', { email: items[0].email, action: 'revoke' });
      onClose();
      if (onDone) onDone();
    } catch (e) {
      setErr(e.message || '操作失败');
      setBusy('');
    }
  };

  const reject = async () => {
    setErr(''); setBusy('reject');
    try {
      for (const it of items) await postJson('/auth-api/admin/grant', { email: it.email, action: 'reject', request_id: it.id });
      onClose();
      if (onDone) onDone();
    } catch (e) {
      setErr(e.message || '操作失败');
      setBusy('');
    }
  };

  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet sheet-det" ref={sheetRef}>
        <div className="sheet-head">
          <div className="ev-title">
            <b>{title}</b>
            <code>{many ? items.length + ' 条' : (mode === 'grant' ? 'grant' : 'pending')}</code>
          </div>
          <button className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>

        {many ? (
          <>
            <div className="sec-t">待审批申请 <span>{items.length} 条</span></div>
            <div className="gwho">
              {items.map((it) => (
                <div className="gwho-item" key={it.id || it.email}>
                  <b>{it.email}</b>
                  <p>{mode === 'grant' ? '将授予访问权限' : (it.reason || '未填写申请理由')}</p>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="kv">
              <div><span>{mode === 'grant' ? '账号' : '申请人'}</span><b>{items[0].email}</b></div>
              {mode !== 'grant' && items[0].created_at ? (
                <div><span>申请时间</span><b className="mono">{fmtSec(items[0].created_at)}</b></div>
              ) : null}
              {mode === 'grant' && items[0].grant ? (
                <div><span>当前授权</span><b>L{items[0].grant.level} · {items[0].grant.max_runs == null ? '不限次' : `剩 ${Math.max(0, items[0].grant.max_runs - items[0].grant.used_runs)} 次`} · {until(items[0].grant.expires_at)}</b></div>
              ) : null}
            </div>
            {mode !== 'grant' ? (
              <>
                <div className="sec-t">申请理由</div>
                <div className={'gwhy' + (items[0].reason ? '' : ' empty')}>{items[0].reason || '未填写申请理由'}</div>
              </>
            ) : null}
          </>
        )}

        <div className="sec-t">授权参数</div>
        <div className="gset">
          <div className="gset-row">
            <span>有效期</span>
            <Dropdown value={days} options={DAYS.map((d) => ({ v: d, t: d + ' 天' }))} onChange={(v) => setDays(Number(v))} />
          </div>
          <div className="gset-row">
            <span>使用次数</span>
            <Dropdown value={runs} options={RUNS} onChange={(v) => setRuns(v)} />
          </div>
          <div className="gset-row">
            <span>权限等级</span>
            <Dropdown value={level} options={LEVELS} onChange={(v) => setLevel(Number(v))} />
          </div>
          <div className="gset-row">
            <span>允许用站长 key 兜底</span>
            <label className="gsw tip" data-tip="用户没填自己的 key 时，用站长的 key 兜底">
              <input type="checkbox" role="switch" aria-checked={ownKey} checked={ownKey} onChange={(e) => setOwnKey(e.target.checked)} />
              <i />
            </label>
          </div>
        </div>

        <div className="gsheet-acts">
          <button className="gbtn" disabled={!!busy} onClick={onClose}>取消</button>
          {mode !== 'grant' ? (
            <button className="gbtn danger" disabled={!!busy} onClick={reject}>
              {busy === 'reject' ? '处理中…' : (many ? `批量拒绝（${items.length}）` : '拒绝')}
            </button>
          ) : null}
          {mode === 'grant' && !many && items[0].grant ? (
            <button className="gbtn danger" disabled={!!busy} onClick={revoke}>
              {busy === 'revoke' ? '处理中…' : '撤销授权'}
            </button>
          ) : null}
          <button className="gbtn primary grow" disabled={!!busy} onClick={approve}>
            {busy === 'approve' ? '处理中…' : (mode === 'grant' ? (many ? `批量授权（${items.length}）` : (items[0].grant ? '重新授权' : '确认授予')) : (many ? `批量同意并授权（${items.length}）` : '同意并授权'))}
          </button>
        </div>
        {err ? <div className="gerr">{err}</div> : null}
        <p className="ghint">将授予：{days} 天 · {runs ? runs + ' 次' : '不限次数'} · L{level}{ownKey ? ' · 允许用站长 key' : ''}</p>
      </aside>
    </>
  );
}

export default function Grants() {
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState(initialGrantsTab);
  // 插件治理页不依赖授权列表轮询，暂停 5 秒轮询，避免每次刷新触发无意义的重渲染。
  const { data, err } = useApi('/auth-api/admin/grants?_=' + tick, tab === 'governance' ? 0 : 5000);
  const [busy, setBusy] = useState('');
  const [dlg, setDlg] = useState(null);
  const [sel, setSel] = useState(() => new Set());
  const [selU, setSelU] = useState(() => new Set());
  const [doneSel, setDoneSel] = useState(null);
  const [adminSel, setAdminSel] = useState(null);
  const switchTab = (next) => {
    setTab(next);
    try {
      const u = new URL(window.location.href);
      if (next === 'pending') u.searchParams.delete('tab');
      else u.searchParams.set('tab', next);
      window.history.replaceState(null, '', u.pathname + u.search + u.hash);
    } catch (_) {}
  };

  if (err) return <div className="empty">{err}</div>;
  if (!data) return <div className="empty">加载中…</div>;

  const pending = data.requests.filter((r) => r.status === 'pending');
  const recent = data.recent || [];
  const granted = data.users.filter((u) => u.grant).length;

  const toggleOwner = async (u, on) => {
    setBusy('o' + u.email);
    try { await postJson('/auth-api/admin/allow-owner-key', { email: u.email, allow: on }); setBusy(''); setTick((n) => n + 1); }
    catch (e) { alert(e.message); setBusy(''); }
  };

  const setFullAccess = async (u, v) => {
    if (busy) return;
    setBusy('f' + u.email);
    try {
      const allow = v !== 'off';
      const minutes = v === '60' ? 60 : v === '1440' ? 1440 : null;
      await postJson('/auth-api/admin/allow-full-access', { email: u.email, allow, minutes });
      setBusy(''); setTick((n) => n + 1);
    } catch (e) { alert(e.message); setBusy(''); }
  };

  const act = async (body, key) => {
    setBusy(key);
    try { await postJson('/auth-api/admin/grant', body); setBusy(''); setTick((n) => n + 1); }
    catch (e) { alert(e.message); setBusy(''); }
  };

  const toggleOne = (id, on) => setSel((prev) => {
    const n = new Set(prev);
    if (on) n.add(id); else n.delete(id);
    return n;
  });
  const allOn = pending.length > 0 && sel.size === pending.length;
  const toggleAll = () => setSel(allOn ? new Set() : new Set(pending.map((r) => r.id)));

  const openOne = (r) => setDlg({ mode: 'approve', items: [r] });
  const openBatch = () => setDlg({ mode: 'batch', items: pending.filter((r) => sel.has(r.id)) });

  const grantable = data.users.filter((u) => u.role !== 'admin' && !u.grant);
  const toggleU = (email, on) => setSelU((prev) => {
    const n = new Set(prev);
    if (on) n.add(email); else n.delete(email);
    return n;
  });
  const allUOn = grantable.length > 0 && grantable.every((u) => selU.has(u.email));
  const toggleAllU = () => setSelU(allUOn ? new Set() : new Set(grantable.map((u) => u.email)));
  const openBatchGrant = () => setDlg({ mode: 'grant', batch: true, items: grantable.filter((u) => selU.has(u.email)).map((u) => ({ email: u.email })) });
  const openGrant = (u) => setDlg({ mode: 'grant', items: [{ email: u.email, grant: u.grant || null }] });

  return (
    <>
      <div className="page-head">
        <h1>访问与治理</h1>
        <p>DSH 访问授权、插件与自动化治理、并发上限 2 · 管理员不受限</p>
      </div>

      <div className="gtabs" role="tablist">
        <button role="tab" aria-selected={tab === 'pending'} className={'gtab' + (tab === 'pending' ? ' on' : '')} onClick={() => switchTab('pending')}>
          待审批 <span>{pending.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'users'} className={'gtab' + (tab === 'users' ? ' on' : '')} onClick={() => switchTab('users')}>
          用户授权 <span>{granted}/{data.users.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'done'} className={'gtab' + (tab === 'done' ? ' on' : '')} onClick={() => switchTab('done')}>
          最近处理 <span>{recent.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'governance'} className={'gtab' + (tab === 'governance' ? ' on' : '')} onClick={() => switchTab('governance')}>
          插件治理
        </button>
      </div>

      {tab === 'pending' && (
        <>
          <div className="gtool">
            <label className="gchk tip" data-tip="全选 / 取消全选待审批申请">
              <input type="checkbox" checked={allOn} onChange={toggleAll} />全选
            </label>
            <button className={'gbtn sm' + (sel.size ? ' primary' : '')} disabled={sel.size === 0} onClick={openBatch}>
              批量审批{sel.size ? `（${sel.size}）` : ''}
            </button>
            <span className="gtool-hint">点卡片查看申请详情并审批</span>
          </div>
          <div className="list">
            {pending.length === 0 && <div className="empty-s" style={{ padding: '12px 4px' }}>没有待审批的申请</div>}
            {pending.map((r) => (
              <div className={'gcard gcard-click' + (sel.has(r.id) ? ' selected' : '')} key={r.id}
                role="button" tabIndex={0} onClick={() => openOne(r)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openOne(r); } }}>
                <div className="gc-head">
                  <label className="gchk gpick tip" data-tip="勾选后可批量审批" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={sel.has(r.id)} onChange={(e) => toggleOne(r.id, e.target.checked)} />
                  </label>
                  <b>{r.email}</b>
                  <span className="tm">{ago(r.created_at)}</span>
                  <span className="gcard-chev" aria-hidden="true">›</span>
                </div>
                <div className="gc-tags"><span className="pill admin">申请 DSH 权限</span></div>
                {r.reason ? <div className="gc-reason"><span>申请理由</span><p>{r.reason}</p></div> : null}
              </div>
            ))}
          </div>
        </>
      )}

      {tab === 'users' && (
        <>
          {grantable.length > 0 ? (
            <div className="gtool">
              <label className="gchk tip" data-tip="全选 / 取消全选未授权用户">
                <input type="checkbox" checked={allUOn} onChange={toggleAllU} />全选
              </label>
              <button className={'gbtn sm' + (selU.size ? ' primary' : '')} disabled={selU.size === 0} onClick={openBatchGrant}>
                批量授权{selU.size ? `（${selU.size}）` : ''}
              </button>
              <span className="gtool-hint">点用户卡片可单独授予 / 调整授权</span>
            </div>
          ) : null}
          <div className="list">
          {data.users.map((u) => {
            const admin = u.role === 'admin';
            const g = u.grant;
            const remain = g && g.max_runs != null ? Math.max(0, g.max_runs - g.used_runs) : null;
            return (
              <div className={'guser' + (selU.has(u.email) ? ' selected' : '')} key={u.email}
                role="button" tabIndex={0}
                onClick={() => { if (admin) setAdminSel(u.email); else openGrant(u); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (admin) setAdminSel(u.email); else openGrant(u); } }}>
                <div className="gu-head">
                  {!admin && !g ? (
                    <label className="gchk gpick tip" data-tip="勾选后可批量授权" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selU.has(u.email)} onChange={(e) => toggleU(u.email, e.target.checked)} />
                    </label>
                  ) : null}
                  <b className="em">{u.email}</b>
                  {admin ? <span className="pill admin">管理员</span> : null}
                  <span className="gu-status">
                    {admin ? <span className="pill active">不受限</span> : g ? <span className="pill active">L{g.level}</span> : <span className="pill blocked">未授权</span>}
                  </span>
                  <span className="gcard-chev" aria-hidden="true">›</span>
                </div>

                {admin ? (
                  <div className="gu-meta"><span>管理员账号</span><span>全部权限不受限</span><span>点卡片查看账号详情</span></div>
                ) : g ? (
                  <div className="gu-meta gu-meta-grid">
                    <span><b>{g.max_runs == null ? '不限次数' : `剩 ${remain} / ${g.max_runs} 次`}</b></span>
                    {g.used_runs ? <span>已用 {g.used_runs} 次</span> : null}
                    <span><b>{g.expires_at ? until(g.expires_at) : '长期有效'}</b></span>
                    {g.expires_at ? <span className="mono">{fmtSec(g.expires_at)} 截止</span> : null}
                  </div>
                ) : (
                  <div className="gu-meta"><span>尚未获得授权</span><span>点卡片选择授权参数</span></div>
                )}

                {!admin ? (
                  <div className="gu-acts" onClick={(e) => e.stopPropagation()}>
                    <span className={'tagk tip ' + (u.own_key ? 'own' : (g && g.allow_owner_key ? 'owner' : 'none'))}
                      data-tip={u.own_key ? '用户自己的 key：' + u.own_key : (g && g.allow_owner_key ? '使用站长 key 兜底' : '没有可用 key')}>
                      {u.own_key ? `自己 key ${u.own_key}` : (g && g.allow_owner_key ? '站长 key 兜底' : '无 key')}
                    </span>
                    {u.own_key && u.key_updated ? <span className="gu-keytime">更新于 {fmtSec(u.key_updated)}</span> : null}
                    {g ? (
                      <label className="gsw-lab tip" data-tip="用户没填自己的 key 时，用站长的 key 兜底">
                        <span className="gsw">
                          <input type="checkbox" role="switch" aria-checked={!!g.allow_owner_key} checked={!!g.allow_owner_key}
                            disabled={busy === 'o' + u.email}
                            onChange={(e) => toggleOwner(u, e.target.checked)} />
                          <i />
                        </span>
                        站长 key
                      </label>
                    ) : null}
                    {g ? (() => {
                      const fa = fullAccessView(g);
                      return (
                        <div className="gfa-lab">
                          <FullAccessSelect value={fa.value} disabled={busy === 'f' + u.email}
                            timedUntil={g.full_access_expires_at} onChange={(v) => setFullAccess(u, v)} />
                        </div>
                      );
                    })() : null}
                    {u.email !== data.me && (
                      g ? (
                        <button className="gbtn danger sm" disabled={busy === 'v' + u.email}
                          onClick={() => act({ email: u.email, action: 'revoke' }, 'v' + u.email)}>撤销</button>
                      ) : (
                        <button className="gbtn primary sm" disabled={busy === 'g' + u.email}
                          onClick={() => openGrant(u)}>授予</button>
                      )
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
          </div>
        </>
      )}

      {tab === 'done' && (
        <div className="list">
          {recent.length === 0 && <div className="empty-s" style={{ padding: '12px 4px' }}>暂无处理记录</div>}
          {recent.map((op) => (
            <div className="row probe clickable" key={op.id} role="button" tabIndex={0}
              onClick={() => setDoneSel(op)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDoneSel(op); } }}>
              <div className="pr-head">
                <b className="em">{op.email || '—'}</b>
                <span className={'pill ' + (op.tone === 'ok' ? 'active' : op.tone === 'bad' ? 'blocked' : 'admin')}>{op.label}</span>
                <span className="tm">{fmtSec(op.created_at)}</span>
              </div>
              {op.reason ? <div className="pr-reason"><i className="pr-k">申请理由</i>{op.reason}</div> : null}
              <div className="pr-meta">
                <div className="pr-grant"><span><b>{op.summary || '—'}</b></span></div>
                {op.actor ? <div className="pr-by"><i>处理人</i><b>{op.actor}</b></div> : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'governance' && <div className="gov-embedded"><Governance embedded /></div>}

      {dlg ? <ReviewSheet mode={dlg.mode} batch={dlg.batch} items={dlg.items} onClose={() => setDlg(null)} onDone={() => setTick((n) => n + 1)} /> : null}
      {doneSel ? <OpDetail op={doneSel} onClose={() => setDoneSel(null)} /> : null}
      {adminSel ? <AdminDetail email={adminSel} onClose={() => setAdminSel(null)} /> : null}
    </>
  );
}
