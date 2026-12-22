// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { Sheet, deviceOf, fmtFull } from '../ui.jsx';

export default function Sessions({ me }) {
  const [items, setItems] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState('');
  const [sel, setSel] = useState(null);
  const [copyMsg, setCopyMsg] = useState('');

  const load = () => fetch('/auth-api/my/sessions', { credentials: 'same-origin', cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((j) => setItems(j.items || []))
    .catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);

  const revoke = async (id) => {
    const tip = id ? '确定退出这个设备？' : '确定退出除当前设备外的所有会话？';
    if (!confirm(tip)) return;
    const key = id ? String(id) : 'all';
    setBusy(key); setMsg(null);
    try {
      const r = await fetch('/auth-api/my/sessions/revoke', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(id ? { id } : {}),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) {
        setMsg({ text: '已退出 ' + (j.revoked || 0) + ' 个会话', ok: true });
        if (sel && (id ? sel.id === id : !sel.current)) setSel(null);
        load();
      } else setMsg({ text: j.error || '操作失败', bad: true });
    } catch (e) {
      setMsg({ text: '网络异常，操作失败，请稍后再试', bad: true });
    }
    setBusy('');
  };

  const all = items || [];
  const other = all.filter((s) => !s.current);
  const current = all.find((s) => s.current);
  const selLive = sel ? all.find((s) => s.id === sel.id) : null;
  const copyUa = async (ua) => {
    try { await navigator.clipboard.writeText(ua); setCopyMsg('已复制 ✓'); }
    catch (e) { setCopyMsg('复制失败'); }
    setTimeout(() => setCopyMsg(''), 1600);
  };

  return (
    <div className="cx">
      <div className="page-head">
        <h1>账号安全</h1>
        <p>{me.email} · 当前有效的登录会话 · 每 15 秒自动刷新</p>
      </div>

      {!items ? <div className="empty">加载中…</div> : (
        <>
          <div className="cards c4">
            <div className="card">
              <div className="k">有效会话</div>
              <div className="v">{all.length}<small>个</small></div>
            </div>
            <div className="card">
              <div className="k">其他设备</div>
              <div className="v">{other.length}<small>台</small></div>
            </div>
            <div className="card">
              <div className="k">当前设备</div>
              <div className="v sm cx-v-dev">{current ? deviceOf(current.ua) : '—'}</div>
            </div>
            <div className="card">
              <div className="k">会话有效期</div>
              <div className="v">7<small>天 · 到期自动失效</small></div>
            </div>
          </div>

          <div className="sec-t">登录会话 <span>{all.length} 个 · 点任意一条查看详情</span></div>
          <div className="cx-sess-list">
            {all.length === 0 && <div className="cx-empty-card">没有有效会话</div>}
            {all.map((s) => (
              <div key={s.id} className={'cx-sess' + (s.current ? ' cur' : '')} role="button" tabIndex={0}
                onClick={() => { setSel(s); setCopyMsg(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSel(s); setCopyMsg(''); } }}>
                <span className="cx-sess-dev">{deviceOf(s.ua)}{s.current ? <span className="pill active cx-cur-pill">当前</span> : null}</span>
                <span className="cx-sess-ip">{s.ip || '—'}{s.geo ? <em>{s.geo}</em> : null}</span>
                <span className="cx-sess-tm">登录 {fmtFull(s.created_at)}</span>
                {!s.current ? (
                  <button type="button" className="cx-btn danger sm" disabled={busy === String(s.id) || busy === 'all'}
                    onClick={(e) => { e.stopPropagation(); revoke(s.id); }}>{busy === String(s.id) ? '退出中…' : '退出'}</button>
                ) : <span className="cx-sess-hold">当前设备</span>}
              </div>
            ))}
          </div>

          <div className="sec-t">其他操作</div>
          <div className="cx-panel">
            <div className="cx-session-actions">
              <div>
                <b>退出其他所有设备</b>
                <p>保留当前设备，退出其余 {other.length} 个登录会话。</p>
              </div>
              <button type="button" className="cx-btn danger" disabled={busy === 'all' || other.length === 0} onClick={() => revoke()}>
                {busy === 'all' ? '退出中…' : '退出其他所有设备（' + other.length + '）'}
              </button>
            </div>
            {msg ? <div className={'cx-msg ' + (msg.bad ? 'bad' : 'ok')}>{msg.text}</div> : null}
            <p className="cx-note">会话有效期 7 天。退出后该设备的登录状态立即失效，需要重新用邮箱验证码登录。</p>
          </div>
        </>
      )}

      {selLive && (
        <Sheet
          title={<><b>{deviceOf(selLive.ua)}</b>{selLive.current ? <span className="pill active">当前设备</span> : null}</>}
          onClose={() => setSel(null)}>
          <div className="kv">
            <div><span>状态</span><b>{selLive.current ? '当前设备（此浏览器）' : '其他已登录设备'}</b></div>
            <div><span>设备</span><b>{deviceOf(selLive.ua)}</b></div>
            <div><span>IP</span><b className="mono">{selLive.ip || '—'}</b></div>
            <div><span>IP 归属地</span><b>{selLive.geo || '—'}</b></div>
            <div><span>登录时间</span><b className="mono">{fmtFull(selLive.created_at)}</b></div>
            <div><span>最近活跃</span><b className="mono">{selLive.last_seen ? fmtFull(selLive.last_seen) : '—'}</b></div>
            <div><span>会话到期</span><b className="mono">{fmtFull(selLive.exp)}</b></div>
          </div>
          {!selLive.current && (
            <div className="cx-sheet-act">
              <button type="button" className="cx-btn danger" disabled={busy === String(selLive.id)}
                onClick={() => revoke(selLive.id)}>{busy === String(selLive.id) ? '退出中…' : '退出这个设备'}</button>
            </div>
          )}
          <div className="sec-t">User-Agent <span>原始</span>
            <button type="button" className={'ua-copy' + (copyMsg ? ' ok' : '')} onClick={() => copyUa(selLive.ua || '')} title="复制 User-Agent">{copyMsg || '复制'}</button>
          </div>
          <div className="ua-box">{selLive.ua || '—'}</div>
        </Sheet>
      )}
    </div>
  );
}
