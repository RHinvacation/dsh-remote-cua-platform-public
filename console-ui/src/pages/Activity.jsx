// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useMemo, useState } from 'react';
import { ACT_BAD, ACT_GROUPS, ACT_NAME, actDetail, actGroup, deviceOf, Dropdown, fmtFull, Sheet } from '../ui.jsx';

const PAGE_SIZES = [{ v: 20, t: '20 条 / 页' }, { v: 50, t: '50 条 / 页' }, { v: 100, t: '100 条 / 页' }];

function UaBlock({ ua }) {
  const [msg, setMsg] = useState('');
  const copy = async () => {
    try { await navigator.clipboard.writeText(ua); setMsg('已复制 ✓'); }
    catch (e) { setMsg('复制失败'); }
    setTimeout(() => setMsg(''), 1600);
  };
  return (
    <>
      <div className="sec-t">User-Agent <span>原始</span>
        <button type="button" className={'ua-copy' + (msg ? ' ok' : '')} onClick={copy} title="复制 User-Agent">{msg || '复制'}</button>
      </div>
      <div className="ua-box">{ua}</div>
    </>
  );
}

export default function Activity({ me }) {
  const [items, setItems] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [group, setGroup] = useState('all');
  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sel, setSel] = useState(null);

  const fetchAll = async () => {
    const first = await fetch('/auth-api/my/activity?limit=100&offset=0', { credentials: 'same-origin', cache: 'no-store' });
    if (!first.ok) throw new Error('加载失败');
    const j0 = await first.json();
    let all = j0.items || [];
    const total = Number(j0.total || all.length);
    let guard = 0;
    while (all.length < total && guard < 40) {
      const r = await fetch('/auth-api/my/activity?limit=100&offset=' + all.length, { credentials: 'same-origin', cache: 'no-store' });
      if (!r.ok) break;
      const j = await r.json();
      const more = j.items || [];
      if (!more.length) break;
      all = all.concat(more);
      guard += 1;
    }
    return all;
  };

  useEffect(() => {
    let alive = true;
    const run = async (silent) => {
      if (!silent) setLoading(true);
      try {
        const all = await fetchAll();
        if (alive) { setItems(all); setErr(''); }
      } catch (e) {
        if (alive && !silent) setErr('加载失败');
      } finally {
        if (alive && !silent) setLoading(false);
      }
    };
    run(false);
    const t = setInterval(() => { if (!document.hidden) run(true); }, 15000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const allItems = items || [];
  const counts = useMemo(() => {
    const c = { all: allItems.length };
    ACT_GROUPS.forEach((g) => { if (g.k !== 'all') c[g.k] = 0; });
    allItems.forEach((a) => { const g = actGroup(a.action); c[g] = (c[g] || 0) + 1; });
    return c;
  }, [items]);

  const ql = appliedQ.trim().toLowerCase();
  const filtered = useMemo(() => allItems.filter((a) => {
    if (group !== 'all' && actGroup(a.action) !== group) return false;
    if (!ql) return true;
    const hay = [ACT_NAME[a.action] || '', a.action || '', a.detail || '', actDetail(a), a.ip || '', a.geo || '', a.device || '', deviceOf(a.ua)].join(' ').toLowerCase();
    return hay.includes(ql);
  }), [items, group, ql]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPage = Math.min(page, pages);
  const rows = filtered.slice((curPage - 1) * pageSize, curPage * pageSize);
  useEffect(() => { if (page > pages) setPage(pages); }, [pages, page]);

  const nums = [];
  for (let i = 1; i <= pages; i++) {
    if (i === 1 || i === pages || Math.abs(i - curPage) <= 2) nums.push(i);
    else if (nums[nums.length - 1] !== '…') nums.push('…');
  }
  const pickGroup = (k) => { setGroup(k); setPage(1); };
  const applySearch = () => { setAppliedQ(q); setPage(1); };
  const clearSearch = () => { setQ(''); setAppliedQ(''); setPage(1); };

  return (
    <div className="cx">
      <div className="page-head">
        <h1>我的活动</h1>
        <p>{me.email} · 共 {items ? allItems.length : '…'} 条记录 · 每 15 秒自动刷新 · 点任意一条查看完整详情</p>
      </div>

      <div className="cx-filters">
        <div className="toolbar chipsrow cx-chips">
          {ACT_GROUPS.filter((g) => g.k === 'all' || (counts[g.k] || 0) > 0).map((g) => (
            <button type="button" key={g.k} className={'chip-btn' + (group === g.k ? ' on' : '')} onClick={() => pickGroup(g.k)}>
              {g.t}<span className="cn">{counts[g.k] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="cx-searchwrap">
          <input className="cx-search" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') applySearch(); }}
            placeholder="搜索动作 / 详情 / IP" aria-label="搜索活动记录" />
          <button type="button" className="chip-btn on cx-search-btn" onClick={applySearch}>搜索</button>
          {appliedQ ? <button type="button" className="chip-btn cx-search-btn" onClick={clearSearch}>清除</button> : null}
        </div>
      </div>

      {err && <div className="empty">{err}</div>}
      {!err && !items && <div className="empty">加载中…</div>}
      {items && (
        <div className="cx-actlist">
          <div className="cx-actrow cx-acthead">
            <span>时间</span><span>动作</span><span>详情</span><span>IP / 归属地</span>
          </div>
          {rows.length === 0 && <div className="empty">没有符合条件的记录</div>}
          {rows.map((a, i) => (
            <button type="button" key={a.created_at + '|' + a.action + '|' + i}
              className={'cx-actrow' + (ACT_BAD.test(a.action) ? ' bad' : '')} onClick={() => setSel(a)}>
              <span className="cx-at">{fmtFull(a.created_at)}</span>
              <span className="cx-aa">{ACT_NAME[a.action] || a.action}</span>
              <span className="cx-ad">{actDetail(a)}</span>
              <span className="cx-aip">{a.ip || '—'}{a.geo ? <em>{a.geo}</em> : null}</span>
            </button>
          ))}
        </div>
      )}

      {items && (
        <div className="pager">
          <span className="pg-info">第 {curPage} / {pages} 页 · 共 {filtered.length} 条{appliedQ ? ' · 关键字「' + appliedQ + '」' : ''}</span>
          <Dropdown value={pageSize} options={PAGE_SIZES} onChange={(v) => { setPageSize(Number(v)); setPage(1); }} />
          <div className="pg-btns">
            <button type="button" disabled={curPage <= 1} onClick={() => setPage(curPage - 1)}>上一页</button>
            {nums.map((n, idx) => n === '…'
              ? <span key={'e' + idx} className="pg-gap">…</span>
              : <button type="button" key={n} className={n === curPage ? 'on' : ''} onClick={() => setPage(n)}>{n}</button>)}
            <button type="button" disabled={curPage >= pages} onClick={() => setPage(curPage + 1)}>下一页</button>
          </div>
        </div>
      )}

      {sel && (
        <Sheet
          title={<><b className={ACT_BAD.test(sel.action) ? 'bad' : ''}>{ACT_NAME[sel.action] || sel.action}</b><code>{sel.action}</code></>}
          onClose={() => setSel(null)}>
          <div className="kv">
            <div><span>发生时间</span><b className="mono">{fmtFull(sel.created_at)}</b></div>
            <div><span>对象 / 详情</span><b>{actDetail(sel)}</b></div>
            <div><span>IP</span><b className="mono">{sel.ip || '—'}</b></div>
            <div><span>IP 归属地</span><b>{sel.geo || '—'}</b></div>
            <div><span>设备</span><b>{sel.device || deviceOf(sel.ua)}</b></div>
          </div>
          {sel.ua ? <UaBlock ua={sel.ua} /> : <div className="empty-s">该事件没有记录 User-Agent（早期数据或非浏览器请求）</div>}
        </Sheet>
      )}
    </div>
  );
}
