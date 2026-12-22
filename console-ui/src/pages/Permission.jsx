// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Sheet, fmtFull } from '../ui.jsx';

const LEVELS = ['', 'L1 只读', 'L2 沙箱', 'L3 重负载'];
const DSH_URL = 'https://dsh.your-domain.example/';
const CAPS = [
  { lv: 1, name: '只读', desc: '能对话、能读文件，不能修改任何文件', mem: '512M', cpu: '50%' },
  { lv: 2, name: '沙箱', desc: '可在自己的工作目录内读写、执行命令', mem: '512M', cpu: '60%' },
  { lv: 3, name: '重负载', desc: '同上，更高的内存与 CPU 配额', mem: '1G', cpu: '100%' },
];
const STATUS = {
  pending: { t: '待审批', cls: 'pending' },
  approved: { t: '已通过', cls: 'active' },
  rejected: { t: '已拒绝', cls: 'rejected' },
};
const REQ_PAGE = 5;

export default function Permission({ me }) {
  const [g, setG] = useState(null);
  const [reqs, setReqs] = useState([]);
  const [reqTotal, setReqTotal] = useState(0);
  const [reqBusy, setReqBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(null);

  const loadGrant = () => fetch('/auth-api/my/grant', { credentials: 'same-origin', cache: 'no-store' })
    .then((r) => r.json()).then(setG).catch(() => {});

  /* 申请记录按页取（默认只显示最近 5 条），数据多了页面也不会被撑长 */
  const loadReqsFirst = () => {
    setReqBusy(true);
    fetch('/auth-api/my/requests?limit=' + REQ_PAGE + '&offset=0', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { setReqs(j.items || []); setReqTotal(Number(j.total || 0)); })
      .catch(() => {})
      .then(() => setReqBusy(false));
  };
  const loadMoreReqs = () => {
    if (reqBusy) return;
    setReqBusy(true);
    fetch('/auth-api/my/requests?limit=' + REQ_PAGE + '&offset=' + reqs.length, { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => {
        const more = j.items || [];
        setReqTotal(Number(j.total || 0));
        setReqs((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return prev.concat(more.filter((x) => !seen.has(x.id)));
        });
      })
      .catch(() => {})
      .then(() => setReqBusy(false));
  };

  useEffect(() => { loadGrant(); const t = setInterval(loadGrant, 8000); return () => clearInterval(t); }, []);
  /* 授权/审批状态变化时，重新取最近一页申请记录 */
  const gKey = g ? (g.grant && g.grant.has ? 'grant:' + g.grant.id : (g.request ? (g.request.status || 'request') : 'none')) : '';
  useEffect(() => { if (g) loadReqsFirst(); }, [gKey]);

  const isAdmin = me.role === 'admin';
  const grant = g && g.grant && g.grant.has ? g.grant : null;
  const pending = (g && g.request && g.request.status === 'pending') ? g.request : reqs.find((r) => r.status === 'pending');
  const daysLeft = grant && grant.expires_at ? Math.max(0, Math.ceil((new Date(grant.expires_at) - Date.now()) / 86400000)) : null;
  const remain = grant && grant.max_runs != null ? Math.max(0, grant.max_runs - grant.used_runs) : null;
  const fullAccessOn = !!(grant && grant.allow_full_access
    && (!grant.full_access_expires_at || new Date(grant.full_access_expires_at) > new Date())
    && (!grant.expires_at || new Date(grant.expires_at) > new Date()));

  /* 申请流程：1 提交申请 → 2 管理员审批 → 3 开通使用 */
  const flow = grant
    ? [{ label: '提交申请', cls: 'done' }, { label: '管理员审批', cls: 'done' }, { label: '开通使用', cls: 'done' }]
    : pending
      ? [{ label: '提交申请', cls: 'done' }, { label: '管理员审批', cls: 'active wait' }, { label: '开通使用', cls: '' }]
      : [{ label: '提交申请', cls: 'active' }, { label: '管理员审批', cls: '' }, { label: '开通使用', cls: '' }];

  const submit = async () => {
    if (reason.trim().length < 2) { setMsg({ text: '请说明用途（至少 2 个字）', bad: true }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/auth-api/grant/request', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok) { setMsg({ text: '申请已提交，等待管理员审批', ok: true }); setReason(''); loadGrant(); }
      else setMsg({ text: j.error || '提交失败，请稍后再试', bad: true });
    } catch (e) {
      setMsg({ text: '网络异常，提交失败，请稍后再试', bad: true });
    }
    setBusy(false);
  };

  return (
    <div className="cx">
      <div className="page-head">
        <h1>我的权限</h1>
        <p>DSH 访问授权与申请</p>
      </div>

      {!g ? <div className="empty">加载中…</div> : (
        <>
          <div className="cx-panel cx-perm" data-tour="permission-status">
            <div className="cx-panel-head">
              <div className="cx-panel-title">
                <b>当前权限</b>
                <span>DSH 访问授权</span>
              </div>
              <span className={'pill ' + (isAdmin || grant ? 'active' : (pending ? 'pending' : ''))}>{isAdmin ? '管理员' : (grant ? '已授权' : (pending ? '待审批' : '未授权'))}</span>
            </div>

            {isAdmin ? (
              <p className="cx-perm-line">管理员账号，天然拥有全部 DSH 权限，无需申请。有效期长期，使用次数不限。</p>
            ) : grant ? (
              <>
                <div className="cx-perm-grid">
                  <div><span>访问等级</span><b>{LEVELS[grant.level] || ('L' + grant.level)}</b></div>
                  <div><span>完全权限</span><b>{fullAccessOn ? '已授权' : (grant.allow_full_access ? '已到期' : '未授权')}{fullAccessOn ? <em>{grant.full_access_expires_at ? fmtFull(grant.full_access_expires_at) + ' 截止' : '跟随授权有效期'}</em> : null}</b></div>
                  <div><span>到期时间</span><b>{grant.expires_at ? fmtFull(grant.expires_at) : '长期'}{grant.expires_at && daysLeft != null ? <em>还剩 {daysLeft} 天</em> : null}</b></div>
                  <div><span>使用次数</span><b>{grant.max_runs != null ? '已用 ' + grant.used_runs + ' / ' + grant.max_runs + ' 次' : '不限次数'}{remain != null ? <em>剩 {remain} 次</em> : null}</b></div>
                  {grant.granted_by ? <div><span>授权人</span><b className="mono">{grant.granted_by}</b></div> : null}
                </div>
                <ol className="cx-flow" aria-label="授权流程">
                  {flow.map((s, i) => (
                    <li key={i} className={'cx-flow-step ' + s.cls}>
                      <span className="cx-flow-dot">{s.cls === 'done' ? '✓' : i + 1}</span>
                      <span className="cx-flow-label">{s.label}</span>
                    </li>
                  ))}
                </ol>
                <div className="cx-perm-actions">
                  <a className="cx-btn primary" href={DSH_URL}>进入 DSH</a>
                  <Link className="cx-btn" to="/key">管理 API Key</Link>
                </div>
              </>
            ) : (
              <>
                {pending ? (
                  <p className="cx-perm-line">你的申请已提交，等待管理员审批。<span className="cx-perm-sub">提交于 {fmtFull(pending.created_at)} · 每 8 秒自动刷新审批状态</span></p>
                ) : (
                  <p className="cx-perm-line">你还没有 DSH 访问权限。提交申请并通过管理员审批后，即可访问。</p>
                )}
                <ol className="cx-flow" aria-label="申请流程">
                  {flow.map((s, i) => (
                    <li key={i} className={'cx-flow-step ' + s.cls}>
                      <span className="cx-flow-dot">{s.cls === 'done' ? '✓' : i + 1}</span>
                      <span className="cx-flow-label">{s.label}</span>
                    </li>
                  ))}
                </ol>
                {!pending && (
                  <div className="cx-apply">
                    <div className="cx-form-head"><b>提交申请</b><span>说明用途，至少 2 个字，最多 500 字</span></div>
                    <textarea className="cx-textarea" rows={3} maxLength={500}
                      placeholder="说明用途，例如：需要跑数据分析脚本"
                      value={reason} onChange={(e) => { setReason(e.target.value); if (msg && msg.bad) setMsg(null); }} />
                    <div className="cx-form-foot">
                      <span className="cx-count">{reason.length} / 500</span>
                      <button type="button" className="cx-btn primary" disabled={busy} onClick={submit}>{busy ? '提交中…' : '提交申请'}</button>
                    </div>
                    {msg ? <div className={'cx-msg ' + (msg.bad ? 'bad' : 'ok')}>{msg.text}</div> : null}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="sec-t">等级说明 <span>不同等级的沙箱权限与资源配额</span></div>
          <div className="cx-tiers">
            {CAPS.map((c) => (
              <div key={c.lv} className={'cx-tier' + (grant && Number(grant.level) === c.lv ? ' on' : '')}>
                <div className="cx-tier-top">
                  <span className="cx-tier-lv">L{c.lv}</span>
                  <b>{c.name}</b>
                  {grant && Number(grant.level) === c.lv ? <span className="pill active cx-tier-cur">当前等级</span> : null}
                </div>
                <p className="cx-tier-desc">{c.desc}</p>
                <div className="cx-tier-meta">
                  <span className="cx-quota">内存 {c.mem}</span>
                  <span className="cx-quota">CPU {c.cpu}</span>
                </div>
              </div>
            ))}
          </div>

          {reqTotal > 0 && (
            <>
              <div className="sec-t">申请记录 <span>{reqTotal}{reqs.length < reqTotal ? ' · 已显示最近 ' + reqs.length + ' 条' : ''}</span></div>
              <div className="cx-req-list">
                {reqs.map((r) => {
                  const st = STATUS[r.status] || { t: r.status, cls: '' };
                  const stamp = (r.status === 'pending' || !r.reviewed_at)
                    ? '提交于 ' + fmtFull(r.created_at)
                    : ((r.status === 'approved' ? '通过于 ' : (r.status === 'rejected' ? '拒绝于 ' : '审核于 ')) + fmtFull(r.reviewed_at));
                  return (
                    <button type="button" className="cx-req" data-status={r.status || ''} key={r.id} onClick={() => setSel(r)}
                      title={'提交 ' + fmtFull(r.created_at) + (r.reviewed_at ? ' · 审核 ' + fmtFull(r.reviewed_at) : '')}>
                      <span className="cx-req-body">
                        <span className="cx-req-head">
                          <span className={'pill ' + st.cls}>{st.t}</span>
                          <span className="cx-req-meta">{stamp}</span>
                          <span className="cx-req-chev" aria-hidden="true">›</span>
                        </span>
                        <span className="cx-req-reason">{r.reason || '（无说明）'}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {(reqs.length < reqTotal || reqs.length > REQ_PAGE) && (
                <div className="cx-req-more">
                  {reqs.length < reqTotal ? (
                    <button type="button" className="cx-btn" disabled={reqBusy} onClick={loadMoreReqs}>
                      {reqBusy ? '加载中…' : '加载更多（还有 ' + (reqTotal - reqs.length) + ' 条）'}
                    </button>
                  ) : null}
                  {reqs.length > REQ_PAGE ? (
                    <button type="button" className="cx-btn" onClick={() => setReqs((prev) => prev.slice(0, REQ_PAGE))}>
                      收起，只看最近 {REQ_PAGE} 条
                    </button>
                  ) : null}
                </div>
              )}
            </>
          )}
        </>
      )}

      {sel && (
        <Sheet title={<><b>申请记录</b><code>#{sel.id}</code></>} onClose={() => setSel(null)}>
          <div className="kv">
            <div><span>状态</span><b><span className={'pill ' + ((STATUS[sel.status] || {}).cls || '')}>{((STATUS[sel.status] || {}).t) || sel.status}</span></b></div>
            <div><span>提交时间</span><b className="mono">{fmtFull(sel.created_at)}</b></div>
            <div><span>审核时间</span><b className="mono">{sel.reviewed_at ? fmtFull(sel.reviewed_at) : '—'}</b></div>
            {grant && remain != null ? <div><span>当前剩余次数</span><b>{remain} 次</b></div> : null}
          </div>
          <div className="sec-t">申请理由</div>
          <div className="ua-box cx-reason-box">{sel.reason || '（无说明）'}</div>
        </Sheet>
      )}
    </div>
  );
}
