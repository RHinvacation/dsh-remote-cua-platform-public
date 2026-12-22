// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fmtFull } from '../ui.jsx';
import { useDragClose } from '../sheet.js';

const API = '/auth-api/my/cua/devices';
const PLATFORMS = [
  { id: 'windows', label: 'Windows 10/11' },
  { id: 'linux', label: 'Linux X11' },
];
const USAGE_LABEL = {
  connect: 'Bridge 上线', disconnect: 'Bridge 离线', info: '设备信息上报', job: '远程任务',
  add: '添加设备', revoke: '撤销访问', enable: '恢复访问', rotate: '重新配对', setActive: '设为当前', remove: '删除设备',
};
const fmtTime = (iso) => {
  if (!iso) return '—';
  const x = new Date(iso);
  if (Number.isNaN(x.getTime())) return '—';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}`;
};
async function postJson(url, body) {
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '请求失败（' + r.status + '）');
  return j;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch (_) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (_) { return false; }
  }
}

export default function Devices({ me } = {}) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ id: '', platform: 'windows' });
  const [formErr, setFormErr] = useState('');
  const [pairing, setPairing] = useState(null);
  const [copied, setCopied] = useState('');
  const [detailId, setDetailId] = useState(null);
  const [detailTab, setDetailTab] = useState('info');
  const drawerRef = useDragClose(() => setDetailId(null));

  useEffect(() => {
    let alive = true;
    const load = () => fetch(API, { credentials: 'same-origin', cache: 'no-store' })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '加载失败'); return j; })
      .then((j) => { if (alive) { setData(j); setErr(''); } })
      .catch((e) => { if (alive) setErr(e.message || '加载失败'); });
    load();
    const t = setInterval(load, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { setShowAdd(false); setPairing(null); setDetailId(null); } };
    if (showAdd || pairing || detailId) document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showAdd, pairing, detailId]);

  if (err && !data) {
    return (
      <div className="cx">
        <div className="page-head"><h1>受控设备</h1><p>管理你自己配对和使用的电脑</p></div>
        <div className="cx-msg bad">{err}</div>
      </div>
    );
  }
  if (!data) return <div className="cx"><div className="empty">加载中…</div></div>;

  const devices = data.devices || [];
  const onlineCount = devices.filter((d) => d.online).length;
  const enabledCount = devices.filter((d) => d.enabled).length;
  const activeDevice = devices.find((d) => d.active);
  const detailDevice = detailId ? devices.find((d) => d.id === detailId) : null;
  const refresh = (res) => setData(res);

  const openAdd = () => {
    setForm({ id: '', platform: 'windows' });
    setFormErr('');
    setMsg(null);
    setShowAdd(true);
  };
  const submitAdd = async (e) => {
    e.preventDefault();
    if (busy) return;
    const id = form.id.trim();
    if (!id) { setFormErr('请输入设备 ID'); return; }
    setBusy('add'); setFormErr('');
    try {
      const res = await postJson(API + '/add', { id, platform: form.platform });
      refresh(res);
      setShowAdd(false);
      setCopied('');
      setPairing(res.pairing);
      setMsg({ text: `已添加受控设备「${id}」并设为当前电脑；请用配对凭证配置这台电脑的 Bridge。`, bad: false });
    } catch (e2) {
      setFormErr(e2.message || '添加失败');
    } finally { setBusy(''); }
  };
  const act = async (d, action) => {
    if (busy) return;
    let confirmText = '';
    if (action === 'revoke') confirmText = `撤销「${d.id}」的远程访问？\n\n该电脑立即断开连接并拒绝重连；已绑定账号的配对配置会保留，可随时恢复。`;
    else if (action === 'rotate') confirmText = `重新配对「${d.id}」？\n\n将为该电脑生成新的配对凭证，原电脑上的令牌立即失效；需要把新凭证写入这台电脑的 Bridge 配置并重启 Bridge。`;
    else if (action === 'setActive') confirmText = `将「${d.id}」设为当前使用的电脑？\n\n你的远程 CUA 将改为连接这台电脑，其他已配对电脑保留为备用；正在运行的 DSH 实例会被重启。`;
    else if (action === 'remove') confirmText = `删除受控设备「${d.id}」？\n\n将解除它与账号 ${d.owner || '—'} 的绑定、撤销旧凭证并清除账号端配置。该电脑需要重新配对才能再次使用。`;
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(d.id + ':' + action);
    setMsg(null);
    try {
      const res = await postJson(API + '/action', { id: d.id, action });
      refresh(res);
      setCopied('');
      if (action === 'rotate') { setDetailId(null); setPairing(res.pairing); }
      if (action === 'remove') setDetailId(null);
      const texts = {
        revoke: `已撤销「${d.id}」的远程访问，连接已断开。`,
        enable: `已恢复「${d.id}」的访问。`,
        rotate: `已为「${d.id}」生成新的配对凭证，请更新该电脑的 Bridge 配置。`,
        setActive: `已将「${d.id}」设为当前使用的电脑。`,
        remove: `已删除受控设备「${d.id}」并解除账号绑定。`,
      };
      setMsg({ text: texts[action] || '操作完成', bad: false });
    } catch (e) {
      setMsg({ text: e.message || '操作失败', bad: true });
    } finally { setBusy(''); }
  };
  const copyPairing = async () => {
    if (!pairing) return;
    const ok = await copyText(JSON.stringify(pairing.config, null, 2));
    setCopied(ok ? 'config' : 'fail');
    setTimeout(() => setCopied(''), 1800);
  };

  return (
    <div className="cx">
      <div className="page-head devpage-head">
        <div>
          <h1>受控设备</h1>
          <p>管理你自己配对和使用的电脑 · 每 5 秒自动刷新</p>
        </div>
        <Link className="cx-btn sm" to="/guide?tab=devices">使用教程 →</Link>
      </div>

      {msg ? <div className={'cx-msg ' + (msg.bad ? 'bad' : 'ok')} style={{ marginBottom: 14 }} role="status">{msg.text}</div> : null}

      <div className="cards c4">
        <div className="card">
          <div className="k">已配对设备</div>
          <div className="v">{devices.length}<small>台</small></div>
        </div>
        <div className="card">
          <div className="k">在线</div>
          <div className="v">
            <span className="cx-state"><i className={'cx-dot ' + (onlineCount ? 'on' : 'off')} />{onlineCount}</span>
          </div>
        </div>
        <div className="card">
          <div className="k">已启用</div>
          <div className="v">{enabledCount}<small>台</small></div>
        </div>
        <div className="card">
          <div className="k">当前使用</div>
          <div className="v sm devp-current">{activeDevice ? activeDevice.id : '未设置'}</div>
        </div>
      </div>

      <div className="sec-t">受控设备 <span>{devices.length ? `共 ${devices.length} 台 · 仅当前使用的电脑会接收远程 CUA 任务` : '尚未配对电脑'}</span></div>
      <div className="cx-panel">
        <div className="cx-panel-head">
          <div className="cx-panel-title"><b>我的电脑</b><span>可配对多台电脑，随时切换当前使用</span></div>
          <button type="button" className="cx-btn primary sm" onClick={openAdd} data-tour="devices-add">添加受控设备</button>
        </div>

        {devices.length === 0 ? (
          <div className="devp-empty">
            <b>还没有受控设备</b>
            <span>点击「添加受控设备」生成配对凭证，把它写入这台电脑的 Bridge 配置并重启 Bridge，即可绑定到当前账号 {me && me.email ? me.email : ''}。</span>
          </div>
        ) : (
          <div className="devp-list">
            {devices.map((d) => {
              const busyRow = !!busy && busy.startsWith(d.id + ':');
              return (
                <div className={'devp-row' + (d.enabled ? '' : ' off')} key={d.id}>
                  <div className="devp-main">
                    <div className="devp-name">
                      <i className={'cx-dot ' + (d.enabled && d.online ? 'on' : 'off')} aria-hidden="true" />
                      <b>{d.id}</b>
                      <span className="devp-platform">{d.platformLabel}</span>
                      {d.enabled ? (d.active ? <span className="pill active">当前使用</span> : <span className="pill">已配对</span>) : <span className="pill rejected">已撤销</span>}
                    </div>
                    <div className="devp-meta">
                      <span>{d.enabled ? (d.online ? '在线' : '离线') : '已撤销'}</span>
                      <i /> <span>IP <b>{d.ip || '未上报'}</b>{d.geo ? ' · ' + d.geo : ''}</span>
                    </div>
                    <div className="devp-meta devp-meta-info">
                      <span>系统 <b>{d.osVersion || d.os || '未上报'}</b></span>
                      {!d.paired ? <span className="devp-warn">· 账号端凭证缺失</span> : null}
                    </div>
                  </div>
                  <div className="devp-actions">
                    <button type="button" className="cx-btn sm" onClick={() => { setDetailId(d.id); setDetailTab('info'); }}>详情与记录</button>
                    {d.enabled && !d.active ? (
                      <button type="button" className="cx-btn sm" disabled={!!busy} onClick={() => act(d, 'setActive')}>{busyRow && busy.endsWith(':setActive') ? '处理中…' : '设为当前'}</button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="sec-t">使用说明</div>
      <div className="cx-panel cx-tips">
        <div className="cx-tip">
          <span className="cx-tip-k">它怎么工作</span>
          <p>这台电脑上运行 Bridge，使用配对凭证主动连接云端网关，不需要公网 IP 或端口映射。DSH 中的智能体通过在线 Bridge 截图、移动鼠标、键盘输入和启动应用。</p>
        </div>
        <div className="cx-tip">
          <span className="cx-tip-k">多台电脑</span>
          <p>同一个账号可以配对多台 Windows 或 Linux X11 电脑。同一时间只有一台「当前使用」的电脑会收到任务；切换当前设备会重启你的 DSH 实例。</p>
        </div>
        <div className="cx-tip">
          <span className="cx-tip-k">凭证与安全</span>
          <p>配对凭证只显示一次，云端只保存哈希和 root-only 密钥库；重新配对会让旧凭证立即失效。电脑离线或撤销访问后不会接收任何控制任务。</p>
        </div>
      </div>

      {detailDevice ? (
        <div className="devp-drawer-bg" onClick={() => setDetailId(null)}>
          <aside className="devp-drawer" ref={drawerRef} role="dialog" aria-modal="true" aria-label={'设备详情：' + detailDevice.id} onClick={(e) => e.stopPropagation()}>
            <div className="devp-drawer-head">
              <div>
                <h2>{detailDevice.id}</h2>
                <p>{detailDevice.platformLabel} · {detailDevice.enabled ? (detailDevice.active ? '当前使用' : '已配对') : '已撤销'} · {detailDevice.enabled ? (detailDevice.online ? '在线' : '离线') : '离线'}</p>
              </div>
              <button type="button" className="devp-x" aria-label="关闭详情" onClick={() => setDetailId(null)}>✕</button>
            </div>
            <div className="devp-drawer-actions">
              {detailDevice.enabled && !detailDevice.active ? (
                <button type="button" className="cx-btn sm" disabled={!!busy} onClick={() => act(detailDevice, 'setActive')}>{busy && busy.endsWith(':setActive') ? '处理中…' : '设为当前'}</button>
              ) : null}
              <button type="button" className="cx-btn sm" disabled={!!busy} onClick={() => act(detailDevice, 'rotate')}>{busy && busy.endsWith(':rotate') ? '处理中…' : '重新配对'}</button>
              {detailDevice.enabled ? (
                <button type="button" className="cx-btn sm" disabled={!!busy} onClick={() => act(detailDevice, 'revoke')}>{busy && busy.endsWith(':revoke') ? '处理中…' : '撤销访问'}</button>
              ) : (
                <button type="button" className="cx-btn sm" disabled={!!busy || !detailDevice.paired} onClick={() => act(detailDevice, 'enable')}>{busy && busy.endsWith(':enable') ? '处理中…' : '恢复访问'}</button>
              )}
              <button type="button" className="cx-btn sm danger" disabled={!!busy} onClick={() => act(detailDevice, 'remove')}>{busy && busy.endsWith(':remove') ? '处理中…' : '删除'}</button>
            </div>
            <div className="devp-tabs" role="tablist" aria-label="设备详情视图">
              <button type="button" role="tab" aria-selected={detailTab === 'info'} className={'devp-tab' + (detailTab === 'info' ? ' on' : '')} onClick={() => setDetailTab('info')}>设备信息</button>
              <button type="button" role="tab" aria-selected={detailTab === 'usage'} className={'devp-tab' + (detailTab === 'usage' ? ' on' : '')} onClick={() => setDetailTab('usage')}>使用记录 <span>{(detailDevice.usage || []).length}</span></button>
            </div>
            {detailTab === 'info' ? (
              <div className="devp-kv">
                {[
                  ['设备 ID', detailDevice.id],
                  ['电脑类型', detailDevice.platformLabel],
                  ['绑定账号', detailDevice.owner || '—'],
                  ['系统用户', detailDevice.linuxUser || '—'],
                  ['IP 地址', detailDevice.ip || '未上报'],
                  ['IP 归属地', detailDevice.geo || '未上报'],
                  ['MAC 地址', detailDevice.mac || '未上报'],
                  ['操作系统版本', detailDevice.osVersion || detailDevice.os || '未上报'],
                  ['主机名', detailDevice.hostname || '未上报'],
                  ['系统架构', detailDevice.arch || '未上报'],
                  ['Bridge 版本', detailDevice.bridgeVersion || '未上报'],
                  ['配对时间', detailDevice.createdAt ? fmtFull(detailDevice.createdAt) : '—'],
                  ['最近上线', detailDevice.lastSeenAt ? fmtFull(detailDevice.lastSeenAt) : '—'],
                  ['最近离线', detailDevice.lastDisconnectAt ? fmtFull(detailDevice.lastDisconnectAt) : '—'],
                  ['最近远程任务', detailDevice.lastJobAt ? fmtFull(detailDevice.lastJobAt) : '暂无'],
                  ['累计远程任务', String(detailDevice.jobCount || 0) + ' 次'],
                  ['凭证标识', detailDevice.keyId || '—'],
                ].map(([k, v]) => (
                  <div key={k}><span>{k}</span><b>{v}</b></div>
                ))}
              </div>
            ) : ((detailDevice.usage || []).length ? (
              <div className="devp-usage">
                {detailDevice.usage.map((u, i) => (
                  <div className="devp-usage-row" key={i}>
                    <span className="devp-usage-time">{fmtFull(u.ts)}</span>
                    <span className={'devp-usage-type t-' + u.type}>{USAGE_LABEL[u.type] || u.type}</span>
                    <span className="devp-usage-detail">{u.detail || '—'}</span>
                  </div>
                ))}
              </div>
            ) : <div className="devp-empty small">暂无使用记录；Bridge 上线或执行远程任务后会出现在这里。</div>)}
          </aside>
        </div>
      ) : null}

      {showAdd ? (
        <div className="devp-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowAdd(false); }}>
          <form className="devp-modal" role="dialog" aria-modal="true" aria-label="添加受控设备" onSubmit={submitAdd}>
            <div className="devp-modal-head">
              <h2>添加受控设备</h2>
              <button type="button" className="devp-x" aria-label="关闭" onClick={() => setShowAdd(false)}>✕</button>
            </div>
            <p className="devp-lead">为一台电脑生成配对凭证，绑定到当前账号 <strong>{me && me.email ? me.email : '当前账号'}</strong>。你可以配对多台电脑；新设备会自动设为当前使用电脑。</p>
            <label className="devp-field">
              <span>设备 ID</span>
              <input className="devp-input" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} placeholder="例如 zhangsan-win 或 office-pc" spellCheck={false} autoFocus />
              <small>用于识别这台电脑，2–48 位字母、数字、点、下划线或短横线；创建后不可修改。</small>
            </label>
            <div className="devp-field">
              <span>电脑类型</span>
              <div className="devp-seg" role="radiogroup" aria-label="电脑类型">
                {PLATFORMS.map((p) => (
                  <button type="button" key={p.id} role="radio" aria-checked={form.platform === p.id} className={'devp-seg-btn' + (form.platform === p.id ? ' active' : '')} onClick={() => setForm({ ...form, platform: p.id })}>{p.label}</button>
                ))}
              </div>
              <small>Windows 使用绿色 Bridge + 官方 CUA helper；Linux 目前仅支持 X11 桌面。</small>
            </div>
            {formErr ? <div className="devp-err" role="alert">{formErr}</div> : null}
            <div className="devp-modal-foot">
              <button type="button" className="cx-btn" onClick={() => setShowAdd(false)} disabled={!!busy}>取消</button>
              <button type="submit" className="cx-btn primary" disabled={!!busy}>{busy === 'add' ? '生成中…' : '生成配对凭证'}</button>
            </div>
          </form>
        </div>
      ) : null}

      {pairing ? (
        <div className="devp-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setPairing(null); }}>
          <div className="devp-modal" role="dialog" aria-modal="true" aria-label="设备配对信息">
            <div className="devp-modal-head">
              <h2>配对信息 · {pairing.device}</h2>
              <button type="button" className="devp-x" aria-label="关闭" onClick={() => setPairing(null)}>✕</button>
            </div>
            <p className="devp-lead">请将下面的配置写入<strong>{pairing.platform === 'linux' ? '这台 Linux 电脑' : '这台 Windows 电脑'}</strong>的 Bridge 配置，然后重启 Bridge。配对 token 只显示这一次。</p>
            <div className="devp-code-head">
              <span>bridge.json</span>
              <button type="button" className="cx-btn sm" onClick={copyPairing}>{copied === 'config' ? '已复制' : '复制配置'}</button>
            </div>
            {copied === 'fail' ? <div className="devp-err">复制失败，请手动选择下方文本复制。</div> : null}
            <pre className="devp-code">{JSON.stringify(pairing.config, null, 2)}</pre>
            <p className="devp-note">
              {pairing.platform === 'linux'
                ? 'Linux 电脑请把 gateway / device / token 写入 ~/.config/dsh-cua-linux/bridge.json（或安装时的 bridge.json），并重启 dsh-cua-linux-bridge 服务；系统会自动为你的账号切换到 Linux provider。'
                : 'Windows 电脑请把 gateway / device / token 写入 DSH-CUA 目录的 bridge.json，重新运行 start-bridge.cmd；系统会自动为你的账号启用 Windows provider。'}
            </p>
            <div className="devp-modal-foot">
              <button type="button" className="cx-btn primary" onClick={() => setPairing(null)}>完成</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
