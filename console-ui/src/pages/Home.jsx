// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ACT_BAD, ACT_NAME, actDetail, fmtDate, fmtFull } from '../ui.jsx';

const LEVELS = ['', 'L1 只读', 'L2 沙箱', 'L3 重负载', 'L4 管理员'];
const DSH_URL = 'https://dsh.your-domain.example/';

export default function Home({ me }) {
  const [g, setG] = useState(null);
  const [k, setK] = useState(null);
  const [acts, setActs] = useState([]);

  useEffect(() => {
    let alive = true;
    const load = () => {
      fetch('/auth-api/my/grant', { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => r.json()).then((j) => { if (alive) setG(j); }).catch(() => {});
      fetch('/auth-api/my/key', { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => r.json()).then((j) => { if (alive) setK(j); }).catch(() => {});
    };
    const loadActs = () => {
      fetch('/auth-api/my/activity?limit=5', { credentials: 'same-origin', cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((j) => { if (alive) setActs(j.items || []); }).catch(() => {});
    };
    load(); loadActs();
    const t = setInterval(load, 5000);
    const t2 = setInterval(loadActs, 10000);
    return () => { alive = false; clearInterval(t); clearInterval(t2); };
  }, []);

  const isAdmin = me.role === 'admin';
  const grant = g && g.grant && g.grant.has ? g.grant : null;
  const inst = (g && g.instance) || null;
  const daysLeft = grant && grant.expires_at ? Math.max(0, Math.ceil((new Date(grant.expires_at) - Date.now()) / 86400000)) : null;
  const memMB = inst && inst.memory ? Math.round(inst.memory / 1048576) : null;
  const idleMin = inst && inst.running && inst.idle_left != null ? Math.ceil(inst.idle_left / 60) : null;
  const keyTxt = k ? (k.has ? '我的 Key' : (isAdmin ? '站长 Key' : (k.allow_owner_key ? (k.owner_key_available ? '站长共享' : '站长未配置') : '未配置'))) : '…';
  const remain = grant && grant.max_runs != null ? Math.max(0, grant.max_runs - grant.used_runs) : null;

  return (
    <div className="cx">
      <div className="page-head">
        <h1>概览</h1>
        <p>{me.email} · 每 5 秒自动刷新</p>
      </div>

      {grant && daysLeft != null && daysLeft <= 3 && (
        <div className="cx-alert">
          <span className="cx-alert-ico" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5 18 16.5H2L10 2.5Z" /><path d="M10 8v4.2" /><circle cx="10" cy="14.2" r=".7" fill="currentColor" stroke="none" /></svg>
          </span>
          <div>
            <b>访问权限即将到期</b>
            <p>你的访问权限将在 {daysLeft} 天后到期（{fmtDate(grant.expires_at)}），到期后需重新申请。</p>
          </div>
          <Link className="cx-link" to="/permission">查看权限 →</Link>
        </div>
      )}

      <div className="sec-t">我的权限</div>
      <div className="cards c2">
        <div className="card">
          <div className="k">访问权限</div>
          <div className="v">{isAdmin ? '管理员' : (grant ? '已授权' : '未授权')}
            {(isAdmin || grant) ? <small>{isAdmin ? '不受限' : (LEVELS[grant.level] || ('L' + grant.level))}</small> : null}</div>
        </div>
        <div className="card">
          <div className="k">到期时间</div>
          <div className="v">{isAdmin ? '长期' : (grant && grant.expires_at ? fmtDate(grant.expires_at) : '—')}
            {!isAdmin && grant && daysLeft != null ? <small>还剩 {daysLeft} 天</small> : null}
            {!isAdmin && grant && !grant.expires_at ? <small>长期有效</small> : null}</div>
        </div>
      </div>

      <div className="sec-t">我的实例</div>
      <div className="cards c4">
        <div className="card">
          <div className="k">状态</div>
          <div className="v">
            <span className="cx-state">
              <i className={'cx-dot' + (inst ? (inst.running ? ' on' : ' off') : ' idle')} />
              {inst ? (inst.running ? '运行中' : '已停止') : '尚未创建'}
            </span>
          </div>
        </div>
        <div className="card">
          <div className="k">内存占用</div>
          <div className="v">{memMB != null ? memMB : '—'}<small>MB</small></div>
        </div>
        <div className="card">
          <div className="k">使用次数</div>
          <div className="v">{remain != null ? remain : '不限'}<small>{remain != null ? '共 ' + grant.max_runs + ' 次' : '次数'}</small></div>
        </div>
        <div className="card">
          <div className="k">空闲回收</div>
          {isAdmin ? (
            <div className="v">常驻<small>不自动回收</small></div>
          ) : (
            <div className="v">{idleMin != null ? (idleMin > 0 ? idleMin : '即将') : '—'}<small>{idleMin != null ? (idleMin > 0 ? '分钟后' : '回收') : '暂无'}</small></div>
          )}
        </div>
      </div>

      <div className="sec-t">API Key</div>
      <div className="card cx-keycard">
        <div>
          <div className="k">当前使用的 Key</div>
          <div className="v cx-key-v">{keyTxt}</div>
          {k && k.has ? <div className="cx-sub mono">{k.masked}</div> : null}
        </div>
        <Link to="/key" className="cx-link">管理 →</Link>
      </div>

      <div className="sec-t">快捷操作</div>
      <div className="cx-actions">
        <a className="cx-btn primary" href={DSH_URL}>进入 DSH</a>
        <Link className="cx-btn" to="/instance">我的实例</Link>
        <Link className="cx-btn" to="/permission">我的权限</Link>
      </div>

      <div className="sec-t">最近动态 <span>点任意一条去活动页</span>
        <Link className="cx-sec-link" to="/activity">查看全部 →</Link>
      </div>
      <div className="cx-mini-list">
        {acts.length === 0 ? <div className="empty-s">暂无动态</div> : acts.slice(0, 5).map((a, i) => (
          <Link className={'cx-mini-row' + (ACT_BAD.test(a.action) ? ' bad' : '')} key={i} to="/activity">
            <span className="cx-mini-act">{ACT_NAME[a.action] || a.action}</span>
            <span className="cx-mini-detail">{actDetail(a)}</span>
            <span className="cx-mini-tm">{fmtFull(a.created_at)}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
