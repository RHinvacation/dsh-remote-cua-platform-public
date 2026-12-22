// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useRef, useState } from 'react';
import { useDragClose } from '../sheet.js';
import { useApi, fmtTime } from '../api.js';

const GROUPS = [
  ['all', '全部'],
  ['register', '注册申请'],
  ['approve', '通过 / 恢复'],
  ['reject', '拒绝 / 停用'],
  ['login', '登录'],
  ['otp', '获取验证码'],
  ['fail', '失败尝试'],
  ['remove', '删除账号'],
  ['logout', '退出登录'],
  ['visit', '访问 DSH'],
  ['deny', '访问被拒'],
  ['grant', '权限'],
  ['key', 'API Key'],
  ['model', '模型'],
  ['security', '安全'],
  ['instance', '实例'],
  ['session', '会话'],
  ['syskey', '系统主 Key'],
  ['other', '其他'],
];

const NAME = {
  'login': '登录成功',
  'login.blocked': '登录被拒',
  'login.unknown': '未注册邮箱',
  'otp.request': '获取验证码',
  'otp.fail': '验证码错误',
  'otp.expired': '验证码过期',
  'otp.locked': '验证码锁定',
  'register.request': '注册申请',
  'admin.approve': '通过申请',
  'admin.reject': '拒绝申请',
  'admin.block': '停用账号',
  'admin.activate': '恢复账号',
  'admin.delete': '删除账号',
  'admin.kick': '强制下线用户',
  'admin.kick_one': '强制下线指定设备',
  'logout': '退出登录',
  'access.dsh': '访问 DSH',
  'access.denied': '访问被拒',
  'grant.request': '申请权限',
  'admin.grant': '授权变更',
  'admin.reject_grant': '驳回申请',
  'admin.revoke': '撤销授权',
  'admin.key_mode': '切换管理员 Key',
  'system.key_rotated': '轮换系统主 Key',
  'system.key_cleared': '停用并清空主 Key',
  'model.toggle': '切换模型服务',
  'console.key_help_updated': '更新 Key 帮助配置',
  'key.mode': '切换个人 Key 模式',
  'security.cred_override_removed': '清理 DSH 内 Key 覆盖',
  'key.saved': '保存 API Key',
  'key.deleted': '删除 API Key',
  'instance.restart': '重启实例',
  'session.revoke': '退出其他设备',
};
const BAD = /fail|blocked|unknown|expired|locked|reject|delete|logout|denied|cleared/;

const full = (d) => {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
};

/* 早期记录里部分动作没有写 detail：按动作补一句可读的说明，列表与详情抽屉共用 */
const DETAIL_FALLBACK = {
  'login': '邮箱验证码登录成功',
  'login.blocked': '账号状态异常，登录被拒',
  'login.unknown': '未注册邮箱尝试登录',
  'otp.request': '请求登录验证码',
  'otp.fail': '验证码错误',
  'register.request': '提交注册申请',
  'logout': '主动退出登录',
  'otp.expired': '登录验证码已过期',
  'otp.locked': '验证码错误次数过多，已锁定',
  'access.dsh': '访问 DSH',
  'grant.request': '提交权限申请',
  'key.deleted': '删除 API Key',
  'session.revoke': '退出其他设备',
};
const ACCESS_DENIED_DETAIL = {
  'dsh': '无有效 DSH 授权',
  'dsh-busy': '实例名额已满，暂时无法进入',
  'dsh-provisioning': 'DSH 实例正在开通中',
  'dsh-nokey': '无可用的模型 API Key',
  'admin': '非管理员尝试访问系统后台',
};
const OTP_DETAIL = {
  'mailed': '验证码已发送至邮箱',
  'log': '未配置邮件服务，验证码仅写入服务日志',
};
const detailOf = (a) => {
  if (!a) return '—';
  if (a.action === 'access.denied' && ACCESS_DENIED_DETAIL[a.detail]) return ACCESS_DENIED_DETAIL[a.detail];
  if (a.action === 'otp.request' && OTP_DETAIL[a.detail]) return OTP_DETAIL[a.detail];
  if (a.action === 'key.deleted' && /^\d+$/.test(String(a.detail || ''))) return '删除 API Key（影响 ' + a.detail + ' 条）';
  if (a.action === 'session.revoke' && /^\d+$/.test(String(a.detail || ''))) return '退出其他设备（' + a.detail + ' 个会话）';
  if (a.action === 'system.key_rotated') return '新 Key ' + String(a.detail || '—').replace(/\s+fp\s+/i, ' · ');
  if (a.action === 'system.key_cleared') return '原 Key ' + String(a.detail || '—').replace(/\s+fp\s+/i, ' · ');
  if (a.action === 'admin.key_mode') {
    const m = String(a.detail || '');
    if (m.startsWith('own ')) return '切换为管理员自己的 Key · ' + m.slice(4);
    if (m.startsWith('system ')) return '切换为系统主 Key · ' + m.slice(7);
    return m || '切换管理员 Key';
  }
  return (a.detail || DETAIL_FALLBACK[a.action]) || '—';
};

const fmtFull = (d) => {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
};

function Row({ a, onOpen }) {
  return (
    <div className={'row log clickable' + (BAD.test(a.action) ? ' bad' : '')} onClick={() => onOpen(a)}>
      <span className="tm">{fmtFull(a.created_at)}</span>
      <span className="ac">{NAME[a.action] || a.action}</span>
      <span className="em2">
        <span className="lg-actor">{a.actor || '—'}</span>
        <span className="lg-detail">{detailOf(a)}</span>
        <span className="lg-ip">{a.ip || '—'}{a.geo ? <em>{a.geo}</em> : null}</span>
        <span className="lg-dev">{a.device || '—'}</span>
      </span>
    </div>
  );
}

function Detail({ a, onClose }) {
  const sheetRef = useDragClose(onClose);
  const [copyMsg, setCopyMsg] = useState('');
  const copyUa = async () => {
    try { await navigator.clipboard.writeText(a.ua); setCopyMsg('已复制 ✓'); }
    catch (e) { setCopyMsg('复制失败'); }
    setTimeout(() => setCopyMsg(''), 1600);
  };
  useEffect(() => {
    const onEsc = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);

  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet sheet-det" ref={sheetRef}>
        <div className="sheet-head">
          <div className="ev-title">
            <b className={BAD.test(a.action) ? 'bad' : ''}>{NAME[a.action] || a.action}</b>
            <code>{a.action}</code>
          </div>
          <button className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>

        <div className="kv">
          <div><span>发生时间</span><b className="mono">{full(a.created_at)}</b></div>
          <div><span>操作者</span><b className="mono">{a.actor || '—'}</b></div>
          <div><span>对象 / 详情</span><b>{detailOf(a)}</b></div>
          <div><span>IP</span><b className="mono">{a.ip || '—'}</b></div>
          <div><span>IP 归属地</span><b>{a.geo || '—'}</b></div>
          <div><span>设备</span><b>{a.device || '—'}</b></div>
        </div>

        {a.ua ? (
          <>
            <div className="sec-t">User-Agent <span>原始</span><button className={'ua-copy tip below' + (copyMsg ? ' ok' : '')} onClick={copyUa} data-tip="复制 User-Agent">{copyMsg || '复制'}</button></div>
            <div className="ua-box">{a.ua}</div>
          </>
        ) : (
          <div className="empty-s">该事件没有记录 User-Agent（早期数据或非浏览器请求）</div>
        )}
      </aside>
    </>
  );
}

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
    if (!open) return;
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
            <button key={o.v} className={'dd-item' + (o.v === value ? ' on' : '')}
              onClick={() => { onChange(o.v); setOpen(false); }}>
              <span>{o.t}</span>{o.v === value ? <Check /> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const RANGES = [
  { v: 'all', t: '全部时间' },
  { v: '24h', t: '近 24 小时' },
  { v: '7d', t: '近 7 天' },
  { v: '30d', t: '近 30 天' },
];
export default function Logs() {
  const [group, setGroup] = useState(() => {
    try {
      const g = new URLSearchParams(window.location.search).get('group');
      return g && GROUPS.some((x) => x[0] === g) ? g : 'all';
    } catch (e) { return 'all'; }
  });
  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [range, setRange] = useState('all');
  const [sel, setSel] = useState(null);
  const [logs, setLogs] = useState(null);
  const [counts, setCounts] = useState(null);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const fromISO = () => {
    if (range === 'all') return '';
    const h = range === '24h' ? 24 : range === '7d' ? 24 * 7 : 24 * 30;
    return new Date(Date.now() - h * 3600 * 1000).toISOString();
  };
  const params = (off, lim) => {
    const p = new URLSearchParams({ group, limit: String(lim), offset: String(off) });
    if (appliedQ.trim()) p.set('q', appliedQ.trim());
    const f = fromISO(); if (f) p.set('from', f);
    return p.toString();
  };
  const mobile = () => window.innerWidth <= 760;
  const MOB_PS = 20;
  const load = (pg, ps, append) => {
    setLoading(true);
    fetch('/auth-api/admin/logs?' + params((pg - 1) * ps, ps), { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('加载失败'); return r.json(); })
      .then((j) => {
        setCounts(j.counts); setTotal(j.total || 0); setErr('');
        setLogs((prev) => (append && prev ? prev.concat(j.logs || []) : (j.logs || [])));
      })
      .catch((e) => setErr(String(e.message || e)))
      .then(() => setLoading(false));
  };

  useEffect(() => { setPage(1); setLogs(null); load(1, mobile() ? MOB_PS : pageSize, false); }, [group, range, appliedQ, pageSize]);
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return;
      if (mobile()) { if (!loading) load(1, Math.min(100, Math.max(MOB_PS, (logs || []).length)), false); }
      else load(page, pageSize, false);
    }, 8000);
    return () => clearInterval(t);
  }, [group, range, appliedQ, pageSize, page, logs, loading]);

  /* 移动端：滚动到底自动取下一批（每次 20 条，追加） */
  useEffect(() => {
    if (!mobile()) return undefined;
    const main = document.body || document.documentElement;
    const onScroll = () => {
      if (loading || !logs || logs.length >= total) return;
      const nearBottom = main.scrollTop + main.clientHeight >= main.scrollHeight - 200;
      if (nearBottom) {
        const nextPg = Math.floor(logs.length / MOB_PS) + 1;
        load(nextPg, MOB_PS, true);
      }
    };
    main.addEventListener('scroll', onScroll);
    return () => main.removeEventListener('scroll', onScroll);
  }, [logs, total, loading, group, range, appliedQ]);

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const go = (p) => {
    if (p < 1 || p > pages || p === page) return;
    setPage(p); setLogs(null); load(p, pageSize);
  };
  const nums = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - page) <= 2) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }

  const exp = '/auth-api/admin/export?type=logs&format=xlsx&' + params(0, 1).replace(/&?(offset|limit)=\d+/g, '');

  return (
    <>
      <div className="page-head">
        <h1>操作日志</h1>
        <p>点任意一条查看完整详情（含原始 UA）</p>
        <a className="ghost export" href={exp}>导出 Excel</a>
      </div>

      <div className="toolbar chipsrow">
        {GROUPS.filter(([k]) => k !== 'other' || (counts && (counts.other || 0) > 0)).map(([k, label]) => (
          <button key={k} className={'chip-btn' + (group === k ? ' on' : '')} onClick={() => setGroup(k)}>
            {label}
            {counts ? <span className="cn">{counts[k] ?? 0}</span> : null}
          </button>
        ))}
      </div>
      <div className="toolbar" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        <input value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') setAppliedQ(q); }}
          placeholder="搜索 邮箱 / IP / 详情 / 动作码"
          className="logsearch" />
        <button className="chip-btn on logsearch-btn" onClick={() => setAppliedQ(q)}>搜索</button>
        {appliedQ ? <button className="chip-btn logsearch-btn" onClick={() => { setQ(''); setAppliedQ(''); }}>清除</button> : null}
        <Dropdown value={range} options={RANGES} onChange={setRange} />
        <span style={{ marginLeft: 'auto', fontSize: 12.5, opacity: .6, whiteSpace: 'nowrap' }}>共 {total} 条{appliedQ ? ' · 关键字「' + appliedQ + '」' : ''}</span>
      </div>

      {err && <div className="empty">{err}</div>}
      {!err && !logs && <div className="empty">加载中…</div>}
      {logs && (
        <div className="list loglist">
          {logs.length === 0 && <div className="empty">没有符合条件的记录</div>}
          <div className="row log log-head"><span>时间</span><span>动作</span><span className="em2"><span>账号</span><span>详情</span><span>IP</span><span>设备</span></span></div>
          {logs.map((a, i) => <Row key={i} a={a} onOpen={setSel} />)}
        </div>
      )}

      {logs && mobile() ? (
        <div className="m-more">{loading ? '加载中…' : (logs.length >= total ? '已加载全部 ' + total + ' 条' : '上滑加载更多（已显示 ' + logs.length + ' / ' + total + '）')}</div>
      ) : null}

      <div className="pager">
        <span className="pg-info">第 {page} / {pages} 页 · 共 {total} 条</span>
        <Dropdown value={pageSize} options={[{ v: 20, t: '20 条 / 页' }, { v: 50, t: '50 条 / 页' }, { v: 100, t: '100 条 / 页' }]} onChange={(v) => setPageSize(Number(v))} />
        <div className="pg-btns">
          <button disabled={loading || page <= 1} onClick={() => go(page - 1)}>上一页</button>
          {nums.map((n, idx) => n === '…'
            ? <span key={'e' + idx} className="pg-gap">…</span>
            : <button key={n} className={n === page ? 'on' : ''} disabled={loading} onClick={() => go(n)}>{n}</button>)}
          <button disabled={loading || page >= pages} onClick={() => go(page + 1)}>下一页</button>
        </div>
      </div>

      {sel && <Detail a={sel} onClose={() => setSel(null)} />}
    </>
  );
}
