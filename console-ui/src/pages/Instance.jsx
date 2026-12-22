// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { fmtStamp } from '../ui.jsx';

const DSH_URL = 'https://dsh.your-domain.example/';

export default function Instance() {
  const [g, setG] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = () => fetch('/auth-api/my/grant', { credentials: 'same-origin', cache: 'no-store' })
    .then((r) => r.json()).then(setG).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);

  const isAdmin = !!(g && g.role === 'admin');
  const inst = (g && g.instance) || null;
  const running = !!(inst && inst.running);
  const memMB = inst && inst.memory ? Math.round(inst.memory / 1048576) : null;
  const mins = inst && inst.idle_left != null ? Math.ceil(inst.idle_left / 60) : null;

  const restart = async () => {
    if (!confirm('确定重启你的 DSH 实例？正在进行的会话会中断。')) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch('/auth-api/my/instance/restart', { method: 'POST', credentials: 'same-origin' });
      const j = await r.json().catch(() => ({}));
      if (r.ok) setMsg({ text: '已发送重启指令，约 20 秒后可用', ok: true });
      else setMsg({ text: j.error || '重启失败', bad: true });
    } catch (e) {
      setMsg({ text: '网络异常，重启失败，请稍后再试', bad: true });
    }
    setBusy(false);
    setTimeout(load, 2000);
  };

  return (
    <div className="cx">
      <div className="page-head">
        <h1>我的实例</h1>
        <p>你的 DSH 运行环境 · 每 5 秒自动刷新</p>
      </div>

      {!g ? <div className="empty">加载中…</div> : (
        <>
          <div className="cards c4">
            <div className="card">
              <div className="k">状态</div>
              <div className="v">
                <span className="cx-state">
                  <i className={'cx-dot' + (inst ? (running ? ' on' : ' off') : ' idle')} />
                  {inst ? (running ? '运行中' : '已停止') : '尚未创建'}
                </span>
              </div>
            </div>
            <div className="card">
              <div className="k">内存占用</div>
              <div className="v">{memMB != null ? memMB : '—'}<small>MB</small></div>
            </div>
            <div className="card">
              <div className="k">本次启动</div>
              <div className="v sm cx-v-time">{inst && inst.started ? fmtStamp(inst.started) : '—'}</div>
            </div>
            <div className="card">
              <div className="k">空闲回收</div>
              {isAdmin ? (
                <div className="v">常驻<small>不自动回收</small></div>
              ) : (
                <div className="v">{running && mins != null ? (mins > 0 ? mins : '即将') : '—'}<small>{running && mins != null ? (mins > 0 ? '分钟后' : '回收') : '暂无'}</small></div>
              )}
            </div>
          </div>

          <div className="sec-t">实例操作 <span>{inst ? (running ? '实例正在运行' : '已停止，访问 DSH 时自动启动') : '尚未创建实例'}</span></div>
          <div className="cx-panel" data-tour="instance-panel">
            <div className="cx-actions">
              <a className="cx-btn primary" href={DSH_URL}>进入 DSH</a>
              <button type="button" className="cx-btn" disabled={busy || !inst} onClick={restart}>
                {busy ? <><i className="cx-spinner" />重启中…</> : '重启实例'}
              </button>
            </div>
            {msg ? <div className={'cx-msg ' + (msg.bad ? 'bad' : 'ok')}>{msg.text}</div> : null}
            {!inst ? <div className="cx-msg bad">你还没有实例，请先在「我的权限」申请开通。</div> : null}
          </div>

          <div className="sec-t">使用说明</div>
          <div className="cx-panel cx-tips">
            <div className="cx-tip">
              <span className="cx-tip-k">空闲回收</span>
              {isAdmin ? (
                <p>管理员实例长期常驻运行，不参与空闲自动回收。</p>
              ) : (
                <p>实例空闲 60 分钟会自动停止以释放内存，下次访问 DSH 时自动启动（约 20–30 秒）。</p>
              )}
            </div>
            <div className="cx-tip">
              <span className="cx-tip-k">重启影响</span>
              <p>重启会中断正在进行的对话与任务；重启完成后页面上的状态、内存占用与启动时间会自动刷新。</p>
            </div>
            <div className="cx-tip">
              <span className="cx-tip-k">API Key</span>
              <p>保存或删除自己的 API Key 后，你的实例会自动重启以加载新的 Key。</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
