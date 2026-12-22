// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { useApi } from '../api.js';
import { useDragClose } from '../sheet.js';

const PAGE_SIZE = 8;

function fmtLogTime(d) {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
}

function fmtSec(d) {
  if (!d) return '—';
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:${p(x.getSeconds())}`;
}

function keyChangeDetail(a) {
  const d = String(a.detail || '—').replace(/\s+fp\s+/i, ' · ');
  return (a.action === 'system.key_cleared' ? '原 Key ' : '新 Key ') + d;
}

function keyChangeLabel(a) {
  if (a.action === 'system.key_rotated') return '轮换系统主 Key';
  if (a.action === 'system.key_cleared') return '停用并清空主 Key';
  return a.action || '—';
}

function fmtBalance(b) {
  if (!b) return '—';
  if (b.ok === false) return '—';
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) return '—';
  return items.map((x) => {
    const sym = x.currency === 'CNY' ? '¥' : x.currency === 'USD' ? '$' : (x.currency ? x.currency + ' ' : '');
    const n = Number(x.total);
    return sym + (isFinite(n) ? n.toFixed(2) : String(x.total || '0'));
  }).join(' / ');
}

function ChangeDetail({ a, onClose }) {
  const sheetRef = useDragClose(onClose);
  const [copyMsg, setCopyMsg] = useState('');
  const cleared = a.action === 'system.key_cleared';
  useEffect(() => {
    const onEsc = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);
  const copyUa = async () => {
    try { await navigator.clipboard.writeText(a.ua || ''); setCopyMsg('已复制 ✓'); }
    catch (e) { setCopyMsg('复制失败'); }
    setTimeout(() => setCopyMsg(''), 1600);
  };
  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet sheet-det" ref={sheetRef}>
        <div className="sheet-head">
          <div className="ev-title">
            <b className={cleared ? 'sk-bad-text' : ''}>{keyChangeLabel(a)}</b>
            <code>{a.action}</code>
          </div>
          <button type="button" className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>

        <div className="kv">
          <div><span>发生时间</span><b className="mono">{fmtSec(a.created_at)}</b></div>
          <div><span>动作</span><b>{keyChangeLabel(a)}</b></div>
          <div><span>生效 / 清理 Key</span><b className="mono">{keyChangeDetail(a)}</b></div>
          <div><span>操作人</span><b className="mono">{a.actor || '—'}</b></div>
          <div><span>IP</span><b className="mono">{a.ip || '—'}</b></div>
          <div><span>IP 归属地</span><b>{a.geo || '—'}</b></div>
          <div><span>设备</span><b>{a.device || '—'}</b></div>
        </div>

        <div className="sec-t">变更说明</div>
        <div className="sk-detail-note">
          {cleared
            ? '停用并清空系统主 Key：已移除 /etc/dsh/master.key 与受控环境文件，管理员「系统主 Key」模式和使用站长 Key 兜底的运行中实例被清理/停止。管理员自己保存的 Key 与用户自己的 Key 不受影响。'
            : '轮换系统主 Key：先校验新 Key，再替换 /etc/dsh/master.key 并同步受控环境文件；处于系统主 Key 模式的管理员 DSH 与使用站长 Key 兜底的受影响用户实例会重启生效。'}
        </div>

        {a.ua ? (
          <>
            <div className="sec-t">User-Agent <span>原始</span><button type="button" className={'ua-copy tip below' + (copyMsg ? ' ok' : '')} onClick={copyUa} data-tip="复制 User-Agent">{copyMsg || '复制'}</button></div>
            <div className="ua-box">{a.ua}</div>
          </>
        ) : (
          <div className="empty-s">该变更记录没有记录 User-Agent</div>
        )}

        <div className="sk-detail-link-wrap">
          <a className="sk-detail-link" href="/admin/logs?group=syskey">在操作日志中查看原始记录 →</a>
        </div>
      </aside>
    </>
  );
}

function FallbackUsersSheet({ users, onClose }) {
  const sheetRef = useDragClose(onClose);
  const [q, setQ] = useState('');
  const list = Array.isArray(users) ? users : [];
  useEffect(() => {
    const onEsc = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);
  const kw = q.trim().toLowerCase();
  const filtered = list.filter((e) => !kw || String(e).toLowerCase().includes(kw));
  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet sheet-det sk-users-sheet" ref={sheetRef}>
        <div className="sheet-head">
          <div className="ev-title">
            <b>使用站长 Key 兜底的用户</b>
            <code>{list.length} 人</code>
          </div>
          <button type="button" className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <p className="sk-users-desc">以下已授权用户未配置自己的 Key，且授权允许使用站长 Key 兜底。系统主 Key 轮换或停用时，这些用户正在运行的实例会受影响。</p>
        <div className="sk-users-search">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索邮箱…" aria-label="搜索用户邮箱" />
        </div>
        <div className="sk-users-list">
          {filtered.length === 0 ? <div className="empty-s">没有匹配的用户</div> : filtered.map((e, i) => (
            <div className="sk-user-row" key={e}>
              <span className="sk-user-idx">{String(i + 1).padStart(2, '0')}</span>
              <b className="sk-user-email">{e}</b>
            </div>
          ))}
        </div>
      </aside>
    </>
  );
}

export default function SystemKey({ embedded = false } = {}) {
  const [tab, setTab] = useState('current');
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState(null);
  const [usersOpen, setUsersOpen] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [tick, setTick] = useState(0);
  const { data: sk } = useApi('/auth-api/admin/system-key?_=' + tick, 15000);
  const { data: hist } = useApi('/auth-api/admin/system-key/logs?limit=' + PAGE_SIZE + '&offset=' + ((page - 1) * PAGE_SIZE) + '&_=' + tick, 8000);
  const logs = hist && Array.isArray(hist.logs) ? hist.logs : null;
  const histTotal = hist && hist.total != null ? hist.total : null;
  const histPages = Math.max(1, Math.ceil((histTotal || 0) / PAGE_SIZE));

  useEffect(() => {
    if (hist && page > histPages) { setPage(histPages); setSel(null); }
  }, [hist, histPages, page]);

  const rotate = async () => {
    const val = key.trim();
    if (!val) { setMsg('请先输入新的系统主 Key'); return; }
    if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(val)) { setMsg('Key 格式不对，应以 sk- 开头且至少 19 位'); return; }
    if (!window.confirm('轮换系统主 Key 会立即替换 /etc/dsh/master.key，并重启受影响的实例：\n• 管理员 DSH 若处于「系统主 Key」模式会重启（约 10–20 秒）\n• 使用站长 Key 兜底的运行中用户实例会被重启（约十几秒）\n\n旧主 Key 将从本机全部替换/清除，请同时到 DeepSeek 平台吊销旧 Key。\n\n确认轮换？')) return;
    setBusy('rotate');
    setMsg('正在校验新 Key 并轮换；受影响实例会自动更新并重启，请稍候…');
    try {
      const r = await fetch('/auth-api/admin/system-key', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: val }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setMsg(j.error || '轮换失败');
      else {
        const p = j.propagation || {};
        const users = p.users || [];
        const restartedUsers = users.filter((u) => u.restarted || u.stopped).length;
        const parts = ['已轮换系统主 Key：' + j.masked + ' · ' + j.fingerprint];
        parts.push(p.admin_restarted ? ('管理员 DSH 已重启' + (p.admin_applied ? '并生效' : '，可能仍在启动')) : '管理员 DSH 使用自己的 Key，未受影响');
        parts.push(restartedUsers ? ('已处理 ' + restartedUsers + ' 个运行中的用户实例') : '没有运行中的兜底用户实例需要重启');
        if ((p.scrubbed_credentials || []).length) parts.push('已清理 ' + p.scrubbed_credentials.length + ' 处旧 DSH 凭据残留');
        parts.push('请到 DeepSeek 平台吊销旧 Key');
        setMsg(parts.join('；') + '。');
        setKey('');
      }
    } catch (e) { setMsg('轮换失败：网络异常'); }
    setBusy('');
    setPage(1);
    setTick((n) => n + 1);
  };

  const clear = async () => {
    if (!window.confirm('停用并清空系统主 Key 后：\n• 所有使用站长 Key 兜底的用户实例将失去可用 Key，运行中的实例会被停止\n• 若管理员 DSH 正在使用系统主 Key，也会被清空并重启\n• 管理员自己保存的 Key、用户自己的 Key 不受影响\n\n此操作不可撤销（之后只能重新录入新的 Key）。\n\n确认停用并清空系统主 Key？')) return;
    setBusy('clear');
    setMsg('正在停用并清空系统主 Key，受影响实例会自动处理，请稍候…');
    try {
      const r = await fetch('/auth-api/admin/system-key/clear', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setMsg(j.error || '停用失败');
      else {
        const p = j.propagation || {};
        const users = p.users || [];
        const parts = ['已停用并清空系统主 Key'];
        parts.push(p.admin_restarted ? '管理员 DSH 已重启' : '管理员 DSH 使用自己的 Key，未受影响');
        if (users.length) parts.push('已处理 ' + users.length + ' 个兜底用户的 Key 环境');
        if ((p.scrubbed_credentials || []).length) parts.push('已清理 ' + p.scrubbed_credentials.length + ' 处旧 DSH 凭据残留');
        parts.push('以后可重新录入新 Key 恢复');
        setMsg(parts.join('；') + '。');
      }
    } catch (e) { setMsg('停用失败：网络异常'); }
    setBusy('');
    setPage(1);
    setTick((n) => n + 1);
  };

  if (!sk || !sk.ok) return <div className="empty">加载中…</div>;
  const fallback = sk.owner_fallback_users || [];
  const balText = fmtBalance(sk.balance);
  let balStatus;
  if (!sk.configured) balStatus = <span className="sk-badge off">未配置主 Key</span>;
  else if (!sk.balance) balStatus = <span className="sk-muted">余额暂不可用</span>;
  else if (sk.balance.ok === false) balStatus = <><span className="sk-badge off">查询失败</span><span className="sk-muted">{sk.balance.error || '余额查询失败'}</span></>;
  else if (balText === '—') balStatus = <span className="sk-muted">暂无余额数据</span>;
  else balStatus = <span className={'sk-badge ' + (sk.balance.available === false ? 'off' : 'ok')}>{sk.balance.available === false ? '余额不足 / 不可用' : '可用'}</span>;
  const pageNums = [];
  for (let i = 1; i <= histPages; i++) {
    if (i === 1 || i === histPages || Math.abs(i - page) <= 1) pageNums.push(i);
    else if (pageNums[pageNums.length - 1] !== '…') pageNums.push('…');
  }

  return (
    <>
      {!embedded ? (
        <div className="page-head">
          <h1>系统主 Key</h1>
          <p>系统级配置 · 全站兜底 Key 与管理员「系统主 Key」模式的来源 · 每 15 秒自动刷新</p>
        </div>
      ) : null}

      <div className={'gtabs' + (embedded ? ' sk-subtabs' : '')} role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'current'} className={'gtab' + (tab === 'current' ? ' on' : '')} onClick={() => setTab('current')}>
          当前主 Key <span>{sk.configured ? '已配置' : '未配置'}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'history'} className={'gtab' + (tab === 'history' ? ' on' : '')} onClick={() => setTab('history')}>
          变更记录 <span>{histTotal != null ? histTotal : '…'}</span>
        </button>
      </div>

      {tab === 'current' && (
        <div className="sk-current">
          <div className="sk-summary">
            <div className="sk-sum-card">
              <div className="sk-sum-label">当前系统主 Key</div>
              <div className="sk-sum-value sk-mono">{sk.configured ? sk.masked : '未配置'}</div>
              <div className="sk-sum-foot">
                {sk.configured ? (
                  <>
                    <span className="sk-badge ok">已配置</span>
                    <span className="sk-fp">指纹 {sk.fingerprint || '—'}</span>
                  </>
                ) : <span className="sk-badge off">未配置 / 已停用</span>}
              </div>
            </div>
            <div className="sk-sum-card">
              <div className="sk-sum-label">系统主 Key 余额</div>
              <div className="sk-sum-value">{sk.configured ? balText : '—'}</div>
              <div className="sk-sum-foot">{balStatus}</div>
            </div>
            <div className="sk-sum-card">
              <div className="sk-sum-label">上次变更</div>
              <div className="sk-sum-value sk-sum-datetime">{sk.updated_at ? new Date(sk.updated_at).toLocaleString('zh-CN', { hour12: false }) : '—'}</div>
              <div className="sk-sum-foot">
                <span className="sk-muted">管理员 DSH 当前：</span>
                <span className="sk-badge neutral">{sk.admin_mode === 'own' ? '管理员自己的 Key' : '系统主 Key'}</span>
              </div>
            </div>
          </div>

          {msg ? <div className="sk-msg">{msg}</div> : null}

          <section className="sk-panel sk-scope-panel">
            <div className="sk-panel-head">
              <h2>配置与影响范围</h2>
              <span>仅管理系统主 Key</span>
            </div>
            <div className="sk-scope-grid">
              <div className="sk-scope-item">
                <div className="sk-scope-label">存储位置</div>
                <div className="sk-scope-value"><code>/etc/dsh/master.key</code><span className="sk-muted">root:root · 0600</span></div>
              </div>
              <div className="sk-scope-item">
                <div className="sk-scope-label">管理员 DSH 模式</div>
                <div className="sk-scope-value">
                  {sk.admin_mode === 'own'
                    ? <><span className="sk-badge neutral">管理员自己的 Key</span><span className="sk-muted">不受系统主 Key 变更影响</span></>
                    : <><span className="sk-badge ok">系统主 Key</span><span className="sk-muted">轮换/停用时会重启管理员 DSH</span></>}
                </div>
              </div>
              <div className="sk-scope-item">
                <div className="sk-scope-label">使用站长 Key 兜底的已授权用户</div>
                <div className="sk-scope-value">
                  {fallback.length ? (
                    <>
                      <span className="sk-fb-count">共 {fallback.length} 位</span>
                      <span className="sk-email-tag sk-fb-preview" title={fallback[0]}>{fallback[0]}</span>
                      {fallback.length > 1 ? <span className="sk-fb-more">+{fallback.length - 1}</span> : null}
                      <button type="button" className="sk-link-btn" onClick={() => setUsersOpen(true)}>查看全部 ›</button>
                    </>
                  ) : <span className="sk-badge neutral">暂无用户</span>}
                </div>
              </div>
            </div>
            <p className="sk-note">系统主 Key 是所有未配置自己的 Key、且授权允许使用站长 Key 的用户的兜底 Key，也是管理员「系统主 Key」模式的来源。此处不会修改管理员或用户自己保存的 Key。</p>
          </section>

          <div className="sk-actions-grid">
            <section className="sk-panel sk-rotate-panel">
              <div className="sk-panel-head">
                <h2>轮换系统主 Key</h2>
                <span>先校验，后生效</span>
              </div>
              <p className="sk-desc">输入新的 DeepSeek API Key，校验通过后替换系统主 Key，并同步受影响的实例。</p>
              <div className="sk-rotate-row">
                <input className="sk-input" type="password" autoComplete="new-password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="输入新的 DeepSeek API Key（sk-...）" disabled={!!busy} aria-label="新的系统主 Key" />
                <button type="button" className="sk-btn primary" disabled={!!busy || !key.trim()} onClick={rotate}>{busy === 'rotate' ? '校验并轮换中…' : '验证并轮换'}</button>
              </div>
              <ul className="sk-hint-list">
                <li>管理员 DSH 若处于「系统主 Key」模式，会自动重启（约 10–20 秒）。</li>
                <li>使用站长 Key 兜底且正在运行的用户实例会自动更新并重启。</li>
                <li>旧 Key 只是不再在本机使用，请同时到 DeepSeek 平台吊销。</li>
              </ul>
            </section>

            <section className="sk-panel sk-danger-panel">
              <div className="sk-panel-head">
                <h2>停用并清空主 Key</h2>
                <span className="sk-danger-tag">紧急切断</span>
              </div>
              <p className="sk-desc">疑似泄露时可立即停用：移除主 Key 并停止仍持有它的兜底实例；管理员或用户自己保存的 Key 不受影响。此操作不可撤销，之后需重新录入新 Key。</p>
              <button type="button" className="sk-btn danger" disabled={!!busy || !sk.configured} onClick={clear}>{busy === 'clear' ? '停用中…' : '停用并清空主 Key'}</button>
            </section>
          </div>
        </div>
      )}

      {tab === 'history' && (
        <>
          <div className="sk-hist-meta">
            共 {histTotal != null ? histTotal : '…'} 条 · 每 8 秒自动刷新 · 点击卡片查看详情
          </div>
          {!logs ? <div className="empty-s">正在加载变更记录…</div> : logs.length === 0 ? <div className="empty-s">暂无变更记录</div> : (
            <div className="sk-change-list">
              {logs.map((a, i) => {
                const cleared = a.action === 'system.key_cleared';
                return (
                  <div key={i} className={'sk-change-card' + (cleared ? ' danger' : '')} role="button" tabIndex={0}
                    onClick={() => setSel(a)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(a); } }}>
                    <div className="sk-change-head">
                      <span className="sk-change-pill">{cleared ? '停用并清空' : '轮换'}</span>
                      <b>{keyChangeLabel(a)}</b>
                      <span className="sk-change-time">{fmtLogTime(a.created_at)}</span>
                    </div>
                    <div className="sk-change-mid">
                      <span className="sk-change-key">{keyChangeDetail(a)}</span>
                    </div>
                    <div className="sk-change-foot">
                      <span>操作人 · {a.actor || '—'}</span>
                      <span>{a.ip || '—'}{a.geo ? ' · ' + a.geo : ''}</span>
                      <span>{a.device || '—'}</span>
                      <span className="sk-change-more">查看详情 ›</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {logs && histPages > 1 ? (
            <div className="pager">
              <span className="pg-info">第 {page} / {histPages} 页 · 共 {histTotal} 条</span>
              <div className="pg-btns">
                <button type="button" disabled={page <= 1} onClick={() => { setSel(null); setPage((p) => Math.max(1, p - 1)); }}>上一页</button>
                {pageNums.map((n, i) => n === '…'
                  ? <span key={'gap' + i} className="pg-gap">…</span>
                  : <button type="button" key={n} className={n === page ? 'on' : ''} onClick={() => { if (n !== page) { setSel(null); setPage(n); } }}>{n}</button>)}
                <button type="button" disabled={page >= histPages} onClick={() => { setSel(null); setPage((p) => Math.min(histPages, p + 1)); }}>下一页</button>
              </div>
            </div>
          ) : null}
        </>
      )}

      {sel ? <ChangeDetail a={sel} onClose={() => setSel(null)} /> : null}
      {usersOpen ? <FallbackUsersSheet users={fallback} onClose={() => setUsersOpen(false)} /> : null}
    </>
  );
}
