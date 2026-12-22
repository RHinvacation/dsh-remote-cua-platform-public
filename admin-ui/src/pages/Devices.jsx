// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { useApi, postJson, fmtTime } from '../api.js';
import Select from '../components/Select.jsx';

const PLATFORMS = [
  { id: 'windows', label: 'Windows 10/11', short: 'Windows' },
  { id: 'linux', label: 'Linux X11', short: 'Linux X11' },
];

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

export default function Devices({ embedded = false } = {}) {
  const [tick, setTick] = useState(0);
  const { data: fetched, err } = useApi('/auth-api/admin/cua/devices?_=' + tick, 5000);
  const [data, setData] = useState(null);
  const current = data || fetched;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ id: '', email: '', platform: 'windows' });
  const [formErr, setFormErr] = useState('');
  const [pairing, setPairing] = useState(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { setShowAdd(false); setPairing(null); } };
    if (showAdd || pairing) document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [showAdd, pairing]);

  if (err && !current) return <div className="empty">{err}</div>;
  if (!current) return <div className="empty">加载中…</div>;

  const devices = current.devices || [];
  const accounts = current.accounts || [];
  const onlineCount = devices.filter((d) => d.online).length;
  const enabledCount = devices.filter((d) => d.enabled).length;
  const refresh = (res) => { setData(res); setTick((n) => n + 1); };

  const openAdd = () => {
    const firstUnbound = accounts.find((a) => !(a.boundDevices || []).length);
    setForm({ id: '', email: firstUnbound?.email || accounts[0]?.email || '', platform: 'windows' });
    setFormErr('');
    setMsg(null);
    setShowAdd(true);
  };
  const submitAdd = async (e) => {
    e.preventDefault();
    if (busy) return;
    const id = form.id.trim();
    if (!id) { setFormErr('请输入设备 ID'); return; }
    if (!form.email) { setFormErr('请选择要绑定的账号'); return; }
    setBusy('add'); setFormErr('');
    try {
      const res = await postJson('/auth-api/admin/cua/devices/add', { id, email: form.email, platform: form.platform });
      refresh(res);
      setShowAdd(false);
      setCopied('');
      setPairing(res.pairing);
      setMsg({ text: `已添加受控设备「${id}」并绑定账号 ${form.email}，已设为该账号的当前电脑；请用配对凭证配置这台电脑的 Bridge。`, bad: false });
    } catch (e2) {
      setFormErr(e2.message || '添加失败');
    } finally { setBusy(''); }
  };
  const act = async (d, action) => {
    if (busy) return;
    let confirmText = '';
    if (action === 'revoke') confirmText = `撤销「${d.id}」的远程访问？\n\n该电脑立即断开连接并拒绝重连；已绑定账号的配对配置会保留，可随时恢复。`;
    else if (action === 'rotate') confirmText = `重新配对「${d.id}」？\n\n将为该电脑生成新的配对凭证，原电脑上的 token 立即失效；需要把新凭证写入这台电脑的 Bridge 配置并重启 Bridge。`;
    else if (action === 'setActive') confirmText = `将「${d.id}」设为 ${d.owner || '该账号'} 的当前电脑？\n\n该账号的远程 CUA 将改为连接这台电脑，其他已配对电脑保留为备用；如有运行中的实例会被重启。`;
    else if (action === 'remove') confirmText = `删除受控设备「${d.id}」？\n\n将解除它与账号 ${d.owner || '—'} 的绑定、撤销旧凭证并清除账号端配置。该电脑需要重新配对才能再次使用。`;
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(d.id + ':' + action);
    setMsg(null);
    try {
      const res = await postJson('/auth-api/admin/cua/devices/action', { id: d.id, action });
      refresh(res);
      setCopied('');
      if (action === 'rotate') setPairing(res.pairing);
      const texts = {
        revoke: `已撤销「${d.id}」的远程访问，连接已断开。`,
        enable: `已恢复「${d.id}」的访问。`,
        rotate: `已为「${d.id}」生成新的配对凭证，请更新该电脑的 Bridge 配置。`,
        setActive: `已将「${d.id}」设为 ${d.owner || '该账号'} 的当前电脑。`,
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
    <div className={'devx' + (embedded ? ' devx-embedded' : '')}>
      {embedded ? (
        <div className="devx-embedded-head">
          <p>管理允许远程 CUA 访问的电脑，以及每台设备当前绑定的云端账号。</p>
          <button type="button" className="devx-btn primary" onClick={openAdd}>添加受控设备</button>
        </div>
      ) : (
        <div className="devx-head">
          <div>
            <h1>受控设备</h1>
            <p>管理允许远程 CUA 访问的电脑，以及每台设备当前绑定的云端账号。</p>
          </div>
          <button type="button" className="devx-btn primary" onClick={openAdd}>添加受控设备</button>
        </div>
      )}

      {msg ? <div className={'devx-msg' + (msg.bad ? ' bad' : '')} role="status">{msg.text}</div> : null}

      <div className="devx-summary">
        <span><em>设备</em><b>{devices.length}</b></span>
        <span><em>在线</em><b>{onlineCount}</b></span>
        <span><em>启用</em><b>{enabledCount}</b></span>
        <span className="devx-summary-note">每台设备绑定一个云端账号；一个账号可配对多台电脑，通过「设为当前」切换实际控制的电脑。</span>
      </div>

      {devices.length === 0 ? (
        <div className="devx-empty">
          <b>还没有受控设备</b>
          <span>添加一台电脑并绑定云端账号后，该账号中的普通用户/管理员即可在自己的电脑 Bridge 上等待配对。</span>
        </div>
      ) : (
        <div className="devx-list">
          {devices.map((d) => {
            const busyRow = !!busy && busy.startsWith(d.id + ':');
            return (
              <div className={'devx-row' + (d.enabled ? '' : ' off')} key={d.id}>
                <div className="devx-main">
                  <div className="devx-name-line">
                    <span className={'devx-dot' + (d.online ? ' on' : '')} aria-hidden="true" />
                    <b>{d.id}</b>
                    <span className="devx-platform">{d.platformLabel}</span>
                    {d.enabled ? <span className="devx-state">{d.active ? '当前使用' : '已配对'}</span> : <span className="devx-state off">已撤销</span>}
                  </div>
                  <div className="devx-meta">
                    <span>绑定账号</span>
                    <b>{d.owner || '未绑定'}</b>
                    {d.linuxUser ? <><i /> <span>{d.linuxUser}</span></> : null}
                    {d.createdAt ? <><i /> <span>配对 {fmtTime(d.createdAt)}</span></> : null}
                  </div>
                  <div className="devx-sub">
                    <span>{d.enabled ? (d.online ? '在线' : '离线') : '已撤销'}</span>
                    <span>凭证标识 {d.keyId || '—'}</span>
                    {!d.paired ? <span className="devx-warn-text">账号端凭证缺失</span> : null}
                  </div>
                </div>
                <div className="devx-actions">
                  {d.enabled && !d.active ? (
                    <button type="button" className="devx-btn" disabled={!!busy} onClick={() => act(d, 'setActive')}>{busyRow && busy.endsWith(':setActive') ? '处理中…' : '设为当前'}</button>
                  ) : null}
                  <button type="button" className="devx-btn" disabled={!!busy} onClick={() => act(d, 'rotate')}>{busyRow && busy.endsWith(':rotate') ? '处理中…' : '重新配对'}</button>
                  {d.enabled ? (
                    <button type="button" className="devx-btn" disabled={!!busy} onClick={() => act(d, 'revoke')}>{busyRow && busy.endsWith(':revoke') ? '处理中…' : '撤销访问'}</button>
                  ) : (
                    <button type="button" className="devx-btn" disabled={!!busy || !d.paired} onClick={() => act(d, 'enable')}>{busyRow && busy.endsWith(':enable') ? '处理中…' : '恢复访问'}</button>
                  )}
                  <button type="button" className="devx-btn quiet" disabled={!!busy} onClick={() => act(d, 'remove')}>{busyRow && busy.endsWith(':remove') ? '处理中…' : '删除'}</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showAdd ? (
        <div className="devx-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowAdd(false); }}>
          <form className="devx-modal" role="dialog" aria-modal="true" aria-label="添加受控设备" onSubmit={submitAdd}>
            <div className="devx-modal-head">
              <h2>添加受控设备</h2>
              <button type="button" className="devx-x" aria-label="关闭" onClick={() => setShowAdd(false)}>✕</button>
            </div>
            <p className="devx-modal-lead">为一台电脑生成配对凭证，并绑定到一个云端账号。同一账号可以绑定多台电脑；新设备会设为该账号的当前电脑。</p>
            <label className="devx-field">
              <span>设备 ID</span>
              <input className="devx-input" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} placeholder="例如 zhangsan-win 或 office-pc" spellCheck={false} autoFocus />
              <small>用于识别这台电脑，2–48 位字母、数字、点、下划线或短横线；创建后不可修改。</small>
            </label>
            <div className="devx-field">
              <span>绑定账号</span>
              {accounts.length ? (
                <Select
                  ariaLabel="绑定账号"
                  value={form.email}
                  onChange={(email) => setForm({ ...form, email })}
                  options={accounts.map((a) => ({
                    value: a.email,
                    label: a.email + (a.role === 'admin' ? '（管理员）' : '') + ((a.boundDevices || []).length ? ` · 已配对 ${a.boundDevices.length} 台` : ' · 尚未配对'),
                  }))}
                />
              ) : <div className="devx-form-empty">没有可绑定的系统账号。请先开通 DSH 实例。</div>}
            </div>
            <div className="devx-field">
              <span>电脑类型</span>
              <div className="devx-seg" role="radiogroup" aria-label="电脑类型">
                {PLATFORMS.map((p) => (
                  <button type="button" key={p.id} role="radio" aria-checked={form.platform === p.id} className={'devx-seg-btn' + (form.platform === p.id ? ' active' : '')} onClick={() => setForm({ ...form, platform: p.id })}>{p.label}</button>
                ))}
              </div>
              <small>Windows 使用绿色 Bridge + 官方 CUA helper；Linux 目前仅支持 X11 桌面。</small>
            </div>
            {formErr ? <div className="devx-form-err" role="alert">{formErr}</div> : null}
            <div className="devx-modal-foot">
              <button type="button" className="devx-btn" onClick={() => setShowAdd(false)} disabled={!!busy}>取消</button>
              <button type="submit" className="devx-btn primary" disabled={!!busy}>{busy === 'add' ? '生成中…' : '生成配对凭证'}</button>
            </div>
          </form>
        </div>
      ) : null}

      {pairing ? (
        <div className="devx-modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setPairing(null); }}>
          <div className="devx-modal" role="dialog" aria-modal="true" aria-label="设备配对信息">
            <div className="devx-modal-head">
              <h2>配对信息 · {pairing.device}</h2>
              <button type="button" className="devx-x" aria-label="关闭" onClick={() => setPairing(null)}>✕</button>
            </div>
            <p className="devx-modal-lead">请将下面的配置写入<strong>{pairing.platform === 'linux' ? '这台 Linux 电脑' : '这台 Windows 电脑'}</strong>的 Bridge 配置，然后重启 Bridge。配对 token 只显示这一次。</p>
            <div className="devx-code-head">
              <span>bridge.json</span>
              <button type="button" className="devx-btn tiny" onClick={copyPairing}>{copied === 'config' ? '已复制' : '复制配置'}</button>
            </div>
            {copied === 'fail' ? <div className="devx-form-err">复制失败，请手动选择下方文本复制。</div> : null}
            <pre className="devx-code">{JSON.stringify(pairing.config, null, 2)}</pre>
            <p className="devx-modal-note">
              {pairing.platform === 'linux'
                ? 'Linux 电脑请把 gateway / device / token 写入 ~/.config/dsh-cua-linux/bridge.json（或安装时的 bridge.json），并重启 dsh-cua-linux-bridge 服务；Linux provider 尚未切换时运行 dsh-remote-cua-switch linux <账号的Linux用户名>。'
                : 'Windows 电脑请把 gateway / device / token 写入 DSH-CUA 目录的 bridge.json，重新运行 start-bridge.cmd；该账号默认已启用 Windows provider。'}
            </p>
            <div className="devx-modal-foot">
              <button type="button" className="devx-btn primary" onClick={() => setPairing(null)}>完成</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
