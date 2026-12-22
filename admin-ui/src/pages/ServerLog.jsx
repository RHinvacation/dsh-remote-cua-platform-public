// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '../api.js';

const ERR_RE = /(\[err\]|error|Error|failed|failure|fatal|panic|Traceback|refused|timeout|denied)/;
const WARN_RE = /(warn|Warn|WARN|deprecated|retry|retrying|slow)/;
const lvOf = (s) => (ERR_RE.test(s) ? 'err' : WARN_RE.test(s) ? 'warn' : '');

// journalctl 格式: 2026-12-14T13:44:08+0800 host systemd[1]: message
const JOURNAL = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})\S*\s+(\S+)\s+([^\s:]+(?:\[\d+\])?):\s?([\s\S]*)$/;
// syslog / messages / secure / cron 格式: Dec 15 19:08:45 host sshd[123]: message
const SYSLOG = /^([A-Z][a-z]{2})\s+(\d{1,2})\s+(\d{2}:\d{2}:\d{2})\s+(\S+)\s+([^\s:]+(?:\[\d+\])?):\s?([\s\S]*)$/;
const MONTHS = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
// nginx error: 2026/12/15 19:08:45 [error] 123#0: message
const NGINX_ERR = /^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}:\d{2}:\d{2})\s+\[(\w+)\]\s*([\s\S]*)$/;

function parse(line) {
  const m = line.match(JOURNAL);
  if (m) {
    const [, date, ts, , proc, msg] = m;
    return { raw: line, date, ts, proc: proc.replace(/\[\d+\]$/, ''), msg, lv: lvOf(msg) };
  }
  const sl = line.match(SYSLOG);
  if (sl) {
    const [, mon, day, ts, , proc, msg] = sl;
    const date = new Date().getFullYear() + '-' + (MONTHS[mon] || '01') + '-' + String(day).padStart(2, '0');
    return { raw: line, date, ts, proc: proc.replace(/\[\d+\]$/, ''), msg, lv: lvOf(msg) };
  }
  const ne = line.match(NGINX_ERR);
  if (ne) {
    const [, y, mo, d, ts, level, msg] = ne;
    return { raw: line, date: `${y}-${mo}-${d}`, ts, proc: 'nginx', msg: `[${level}] ${msg}`, lv: lvOf(`[${level}] ${msg}`) };
  }
  // dsh-web 应用日志 / nginx access.log 等无统一前缀的原始行：保持原文，不做时间猜测
  return { raw: line, date: '', ts: '', proc: '', msg: line, lv: lvOf(line) };
}


const LINE_OPTIONS = [
  { v: 50, t: '最近 50 行' },
  { v: 200, t: '最近 200 行' },
  { v: 500, t: '最近 500 行' },
];

function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 5" /></svg>
  );
}

/* 站内统一下拉（.dd / .dd-btn / .dd-menu / .dd-item），替代原生 select */
function Dropdown({ value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const cur = options.find((o) => o.v === value) || options[0];
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onEsc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onEsc);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('touchstart', onDown); document.removeEventListener('keydown', onEsc); };
  }, [open]);
  return (
    <div className="dd" ref={ref}>
      <button className={'dd-btn' + (open ? ' on' : '')} onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
        {cur.t}<i className="caret" />
      </button>
      {open && (
        <div className="dd-menu" role="listbox">
          {options.map((o) => (
            <button key={String(o.v)} className={'dd-item' + (o.v === value ? ' on' : '')} role="option" aria-selected={o.v === value}
              onClick={() => { onChange(o.v); setOpen(false); }}>
              <span>{o.t}</span>{o.v === value ? <Check /> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* 可搜索的用户实例选择器：用户数量增长时仍只占一个控件，不扩张分类栏 */
function UserSelect({ value, users, onChange }) {
  const [open, setOpen] = useState(false);
  const [kw, setKw] = useState('');
  const ref = useRef(null);
  const selected = users.find((u) => u.unit === value);
  const curLabel = selected ? selected.email : '全部用户实例';
  useEffect(() => {
    if (!open) return undefined;
    setKw('');
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onEsc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onEsc);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('touchstart', onDown); document.removeEventListener('keydown', onEsc); };
  }, [open]);
  const q = kw.trim().toLowerCase();
  const list = users.filter((u) => !q || u.email.toLowerCase().includes(q));
  return (
    <div className="dd sl-userdd" ref={ref}>
      <button type="button" className={'dd-btn' + (open ? ' on' : '')} onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open}>
        <span className="sl-ud-email">{curLabel}</span><i className="caret" />
      </button>
      {open && (
        <div className="dd-menu sl-ud-menu" role="listbox">
          <div className="sl-ud-search">
            <input className="sl-ud-input" autoFocus value={kw} onChange={(e) => setKw(e.target.value)} placeholder="搜索邮箱…" aria-label="搜索用户邮箱" />
          </div>
          <div className="sl-ud-list">
            {!q ? (
              <button type="button" className={'dd-item' + (!value ? ' on' : '')} role="option" aria-selected={!value} onClick={() => { onChange(''); setOpen(false); }}>
                <span>全部用户实例</span>{!value ? <Check /> : null}
              </button>
            ) : null}
            {list.map((u) => (
              <button type="button" key={u.unit} className={'dd-item' + (value === u.unit ? ' on' : '')} role="option" aria-selected={value === u.unit} onClick={() => { onChange(u.unit); setOpen(false); }}>
                <span>{u.email}</span>{value === u.unit ? <Check /> : null}
              </button>
            ))}
            {list.length === 0 ? <div className="sl-ud-empty">没有匹配的用户</div> : null}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ServerLog() {
  const [src, setSrc] = useState('dsh-auth');
  const [unit, setUnit] = useState('');
  const [lines, setLines] = useState(200);
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const [lv, setLv] = useState('all');
  const { data, err, loading, at } = useApi(`/auth-api/admin/serverlog?src=${src}&lines=${lines}${src === 'dsh-users' && unit ? '&unit=' + encodeURIComponent(unit) : ''}&_=${tick}`, 10000);
  const clock = (t) => { const d = new Date(t); const p2 = (n) => String(n).padStart(2, '0'); return `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };

  const rows = useMemo(() => {
    if (!data) return [];
    // 过滤 journalctl 的头部说明行（-- Logs begin at ...），它不是日志
    const all = data.text.split('\n')
      .filter((l) => l && !/^-- Logs begin at /.test(l))
      .map(parse);
    const kw = q.trim().toLowerCase();
    return all.filter((r) => {
      if (lv !== 'all' && r.lv !== lv) return false;
      if (kw && !r.raw.toLowerCase().includes(kw)) return false;
      return true;
    });
  }, [data, q, lv]);

  const counts = useMemo(() => {
    const c = { err: 0, warn: 0 };
    (data ? data.text.split('\n').filter((l) => l && !/^-- Logs begin at /.test(l)).map(parse) : [])
      .forEach((r) => { if (c[r.lv] !== undefined) c[r.lv]++; });
    return c;
  }, [data]);

  const exportLog = () => {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
    const blob = new Blob([rows.map((r) => r.raw).join('\n')], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${data ? data.src : 'log'}-${stamp}.log`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };

  let lastDate = '';
  const body = rows.map((r, i) => {
    const showDate = r.date && r.date !== lastDate;
    if (r.date) lastDate = r.date;
    return (
      <div key={i} className="logrow-wrap">
        {showDate && <div className="logdate">{r.date}</div>}
        <div className={'logrow' + (r.lv ? ' ' + r.lv : '')}>
          <span className="lt">{r.ts}</span>
          <span className="lp">{r.proc}</span>
          <span className="lm">{r.msg}</span>
        </div>
      </div>
    );
  });

  return (
    <>
      <div className="page-head">
        <h1>服务器日志</h1>
        <p>journalctl / 服务日志 / nginx 日志 · 每 10 秒自动刷新 · 只读</p>
        <button className="export" onClick={exportLog} disabled={!rows.length}>导出日志</button>
      </div>

      <div className="toolbar chipsrow sl-chips">
        {(data ? data.sources : [{ id: 'dsh-auth', label: '账号服务' }]).map((s) => (
          <button key={s.id} className={'chip-btn' + (src === s.id ? ' on' : '')}
            onClick={() => { if (s.id !== src) { setUnit(''); setSrc(s.id); } }}>{s.label}</button>
        ))}
      </div>

      {src === 'dsh-users' ? (
        <div className="sl-userscope">
          <span className="sl-userscope-label">查看实例</span>
          <UserSelect value={unit} users={data && Array.isArray(data.users) ? data.users : []} onChange={(v) => setUnit(v)} />
          <span className="sl-userscope-hint">{unit ? '仅显示该用户的 DSH 实例日志' : '显示全部已映射用户的 DSH 实例日志'}</span>
        </div>
      ) : null}

      <div className="logcard">
        <div className="logbar">
          <div className="loglines">
            <Dropdown value={lines} options={LINE_OPTIONS} onChange={(v) => setLines(Number(v))} />
          </div>
          <i className="lb-break" aria-hidden="true" />

          <div className="lvf">
            <button className={'lv-btn' + (lv === 'all' ? ' on' : '')} onClick={() => setLv('all')}>
              全部 <span>{rows.length && lv === 'all' ? rows.length : ''}</span>
            </button>
            <button className={'lv-btn err' + (lv === 'err' ? ' on' : '')} onClick={() => setLv('err')}>
              错误 <span>{counts.err}</span>
            </button>
            <button className={'lv-btn warn' + (lv === 'warn' ? ' on' : '')} onClick={() => setLv('warn')}>
              警告 <span>{counts.warn}</span>
            </button>
          </div>

          <div className="searchwrap">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round">
              <circle cx="7" cy="7" r="4.2" /><path d="m10.2 10.2 3 3" />
            </svg>
            <input className="search" placeholder="过滤关键字" value={q}
              onChange={(e) => setQ(e.target.value)} />
          </div>

          <button className={'ghost' + (loading ? ' is-loading' : '')} onClick={() => setTick((n) => n + 1)} disabled={loading}>
            {loading ? <i className="spinner" /> : (
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5V6h-3.5" />
              </svg>
            )}
            {loading ? '刷新中…' : '刷新'}
          </button>

          <span className="dim">
            {loading ? (
              <span className="logstate loading"><i className="spinner" />加载中…</span>
            ) : data ? (
              <span className="logstate ok"><i className="okdot" />已加载 <span className="cnt">{rows.length} 行</span>{at ? ` · ${clock(at)} 更新` : ''}</span>
            ) : null}
          </span>
        </div>

        {err && <div className="empty">{err}</div>}
        {!err && !data && loading && <div className="empty logstate loading"><i className="spinner" />正在加载日志…</div>}
        {!err && !data && !loading && <div className="empty">暂无日志</div>}
        {data && <div className="logbody">{rows.length ? body : <div className="empty-s">没有匹配的日志</div>}</div>}
      </div>
    </>
  );
}
