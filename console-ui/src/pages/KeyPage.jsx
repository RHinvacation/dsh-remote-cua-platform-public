// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useRef, useState } from 'react';
import { useDragClose } from '../sheet.js';


/* ---------- 通用：空态 ---------- */
function EmptyState({ icon, title, sub }) {
  return (
    <div className="ktable-empty">
      {icon}
      <div className="ktable-empty-t">{title}</div>
      {sub ? <div className="ktable-empty-s">{sub}</div> : null}
    </div>
  );
}

/* ---------- 通用：数据表（表头 + 行 / 空态） ---------- */
function DataTable({ kind, columns, rows, empty, onRowClick }) {
  return (
    <div className={'ktable cols-' + kind}>
      <div className="ktable-head">
        {columns.map((c, i) => <span key={i}>{c}</span>)}
      </div>
      {rows.length === 0
        ? empty
        : rows.map((cells, r) => (
            <div className={'ktable-row' + (onRowClick ? ' clickable' : '')} key={r}
              onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {cells.map((c, i) => <span key={i}>{c}</span>)}
            </div>
          ))}
    </div>
  );
}

const ACT_ICON = (
  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: .45 }}><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M4 9h16M8 14h8" /></svg>
);


/* ---------- 通用：下拉（与后台同款 .dd 组件） ---------- */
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


/* ---------- 记录详情抽屉（与后台操作日志同款 .sheet / .kv） ---------- */
function ActDetail({ a, onClose }) {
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
  const name = a.action === 'key.saved' ? '保存 API Key' : a.action === 'key.deleted' ? '删除 API Key' : a.action;
  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet sheet-det" ref={sheetRef}>
        <div className="sheet-head">
          <div className="ev-title">
            <b>{name}</b>
            <code>{a.action}</code>
          </div>
          <button className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="kv">
          <div><span>发生时间</span><b className="mono">{new Date(a.created_at).toLocaleString('zh-CN', { hour12: false })}</b></div>
          <div><span>动作</span><b>{name}</b></div>
          <div><span>详情</span><b>{a.detail || '—'}</b></div>
          <div><span>IP</span><b className="mono">{a.ip || '—'}</b></div>
          <div><span>IP 归属地</span><b>{a.geo || '—'}</b></div>
          <div><span>设备</span><b>{a.device || '—'}</b></div>
        </div>
        {a.ua ? (
          <>
            <div className="sec-t">User-Agent <span>原始</span><button className={'ua-copy' + (copyMsg ? ' ok' : '')} onClick={copyUa} title="复制 User-Agent">{copyMsg || '复制'}</button></div>
            <div className="ua-box">{a.ua}</div>
          </>
        ) : (
          <div className="empty-s">该事件没有记录 User-Agent</div>
        )}
      </aside>
    </>
  );
}

function fmtBalance(b) {
  if (!b) return '暂不可用';
  if (b.ok === false) return b.error || '暂不可用';
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) return '暂无余额数据';
  return items.map((x) => {
    const sym = x.currency === 'CNY' ? '¥' : x.currency === 'USD' ? '$' : (x.currency ? x.currency + ' ' : '');
    const n = Number(x.total);
    return sym + (isFinite(n) ? n.toFixed(2) : String(x.total || '0'));
  }).join(' / ');
}

const FALLBACK_KEY_HELP = {
  title: '关于 API Key',
  intro: 'API Key 用于让你的 DSH 实例调用 DeepSeek 模型。Key 会加密保存在本站，只注入到你自己的实例。',
  how: {
    title: '如何获取',
    items: ['登录 platform.deepseek.com', '左侧进入 API keys → 点击 创建 API key', '复制 sk- 开头的那串字符', '回到本页，粘贴并保存'],
  },
  security: {
    title: '安全提示',
    items: [
      '不要与他人共享，也不要提交到 Git 仓库或公开的代码里。',
      '本站以 AES-256-GCM 加密保存，仅你本人与运维可读，页面不会回显完整明文。',
      '只注入你自己的实例，不会写入别人的实例。',
    ],
  },
  faq: {
    title: '常见问题',
    items: [
      { q: '保存后多久生效？', a: '实例会自动重启，几秒后生效，无需手动操作。', admin_a: '若当前处于「使用我自己的 Key」模式，保存后会重启你的管理员 DSH 生效；若使用默认的系统主 Key，则只保存备用，可随时在上方「模型服务」区域切换。' },
      { q: '删除后就失效了吗？', a: '不是。这里删除只是移除本站保存的副本；要让 Key 彻底失效，请到 DeepSeek 开放平台吊销。', admin_a: '' },
      { q: '什么是站长共享 Key？', a: '若管理员授权，你可以直接使用站长配置的 Key，无需自己填写；填入自己的 Key 后会覆盖它。', admin_a: '' },
    ],
  },
  links: [{ label: '前往 DeepSeek 开放平台 ↗', url: 'https://platform.deepseek.com/api_keys' }],
};

function resolveKeyHelp(raw, isAdmin) {
  const c = raw || FALLBACK_KEY_HELP;
  const how = c.how || {};
  const sec = c.security || {};
  const faq = c.faq || {};
  const rawLinks = Array.isArray(c.links) ? c.links : (c.link && c.link.enabled !== false ? [c.link] : []);
  return {
    title: c.title || FALLBACK_KEY_HELP.title,
    intro: c.intro || '',
    how: { title: how.title || '', items: Array.isArray(how.items) ? how.items : [] },
    security: { title: sec.title || '', items: Array.isArray(sec.items) ? sec.items : [] },
    faq: {
      title: faq.title || '',
      items: (Array.isArray(faq.items) ? faq.items : []).map((x) => ({ q: x.q || '', a: (isAdmin && x.admin_a) ? x.admin_a : (x.a || '') })),
    },
    links: rawLinks.filter((x) => x && x.label && x.url).map((x) => ({ label: x.label, url: x.url })),
  };
}

export default function KeyPage() {
  const [k, setK] = useState(null);
  const [dsh, setDsh] = useState(null);
  const [val, setVal] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [acts, setActs] = useState([]);
  const [actLoading, setActLoading] = useState(false);
  const [actSel, setActSel] = useState(null);
  const [actTotal, setActTotal] = useState(0);
  const [actPage, setActPage] = useState(1);
  const [actPS, setActPS] = useState(8);
  const [akMsg, setAkMsg] = useState('');
  const [akBusy, setAkBusy] = useState('');
  const [keyModeBusy, setKeyModeBusy] = useState('');
  const [keyModeMsg, setKeyModeMsg] = useState('');
  const [linksOpen, setLinksOpen] = useState(false);
  const isAdmin = !!(k && k.is_admin);
  const akInfo = k && k.admin_key ? k.admin_key : null;
  const adminModeOwn = !!(akInfo && akInfo.mode === 'own');

  const load = () => {
    fetch('/auth-api/my/key', { credentials: 'same-origin', cache: 'no-store' }).then((r) => r.json()).then(setK).catch(() => {});
    fetch('/auth-api/my/dsh-status', { credentials: 'same-origin', cache: 'no-store' }).then((r) => r.json()).then(setDsh).catch(() => {});
  };
  const mobile = () => window.innerWidth <= 1024;
  const MOB_PS = 10;
  const loadAct = (pg = 1, ps = actPS, append = false) => {
    setActLoading(true);
    return fetch('/auth-api/my/activity?prefix=key.&limit=' + ps + '&offset=' + ((pg - 1) * ps), { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { setActs((prev) => (append && prev ? prev.concat(j.items || []) : (j.items || []))); setActTotal(j.total || 0); })
      .catch(() => {})
      .then(() => setActLoading(false));
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (mobile()) loadAct(1, MOB_PS, false); else loadAct(actPage, actPS, false); }, [actPage, actPS]);
  /* 移动端：滚动到底自动追加下一批（每次 10 条） */
  useEffect(() => {
    if (!mobile()) return undefined;
    const main = document.body || document.documentElement;
    const onScroll = () => {
      if (actLoading || !acts || acts.length >= actTotal) return;
      const nearBottom = main.scrollTop + main.clientHeight >= main.scrollHeight - 200;
      if (nearBottom) {
        const nextPg = Math.floor(acts.length / MOB_PS) + 1;
        loadAct(nextPg, MOB_PS, true);
      }
    };
    main.addEventListener('scroll', onScroll);
    return () => main.removeEventListener('scroll', onScroll);
  }, [acts, actTotal, actLoading]);
  const actPages = Math.max(1, Math.ceil(actTotal / actPS));
  const goAct = (p) => { if (p < 1 || p > actPages || p === actPage) return; setActPage(p); };
  const changeActPS = (v) => { setActPS(Number(v)); setActPage(1); };
  const actNums = [];
  for (let i = 1; i <= actPages; i++) {
    if (i === 1 || i === actPages || Math.abs(i - actPage) <= 2) actNums.push(i);
    else if (actNums[actNums.length - 1] !== '…') actNums.push('…');
  }

  const switchAdminKey = async (mode) => {
    if (akBusy || !akInfo || akInfo.mode === mode) return;
    const label = mode === 'own' ? '你自己的 Key' : '系统主 Key';
    const tip = '切换为「' + label + '」会重启你的管理员 DSH 实例（约 10–20 秒），当前 DSH 页面会短暂断开，刷新即可恢复；控制台不受影响。\n\n确认切换？';
    if (!window.confirm(tip)) return;
    setAkBusy(mode);
    setAkMsg('正在切换为「' + label + '」，管理员 DSH 正在重启，请稍候…');
    try {
      const r = await fetch('/auth-api/admin/key-mode', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setAkMsg(j.error || '切换失败');
      else if (j.applied) setAkMsg('已切换为「' + label + '」，你的管理员 DSH 已重启并生效');
      else setAkMsg('已提交切换，但管理员 DSH 可能尚未完成重启，请稍候查看');
    } catch (e) { setAkMsg('切换失败：网络异常'); }
    setAkBusy('');
    load();
    if (mobile()) loadAct(1, MOB_PS, false); else { loadAct(1, actPS, false); setActPage(1); }
  };

  const switchUserKeyMode = async (mode) => {
    if (keyModeBusy || isAdmin || !k) return;
    const label = mode === 'owner' ? '站长共享 Key' : '我的 Key';
    const tip = '切换为「' + label + '」会重启你的 DSH 实例（约 10–20 秒），当前 DSH 页面会短暂断开；控制台不受影响。\n\n确认切换？';
    if (!window.confirm(tip)) return;
    setKeyModeBusy(mode);
    setKeyModeMsg('正在切换为「' + label + '」，DSH 实例正在重启，请稍候…');
    try {
      const r = await fetch('/auth-api/my/key-mode', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setKeyModeMsg(j.error || '切换失败');
      else if (j.restarted === false) setKeyModeMsg('当前已在使用「' + label + '」');
      else setKeyModeMsg('已切换为「' + label + '」，DSH 实例已重启');
    } catch (e) { setKeyModeMsg('切换失败：网络异常'); }
    setKeyModeBusy('');
    load();
  };

  const save = async () => {
    if (!val.trim()) { setMsg('请先粘贴 Key'); return; }
    setBusy(true);
    const r = await fetch('/auth-api/my/key', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: val.trim() }) });
    const j = await r.json();
    let nextMsg;
    if (!r.ok) nextMsg = j.error || '保存失败';
    else if (j.is_admin) nextMsg = j.applied ? '已保存并应用：你的管理员 DSH 正在重启以使用新 Key' : '已保存自己的 Key；当前仍默认使用系统主 Key，可在上方「模型服务」区域切换启用';
    else if (j.key_mode === 'owner') nextMsg = '已保存自己的 Key（备用）；当前使用站长共享 Key，可在此页或 DSH「设置 → 模型」切换';
    else nextMsg = j.applied === false ? '已保存自己的 Key' : '已保存，实例将在几秒后重启';
    setMsg(nextMsg);
    setBusy(false);
    if (r.ok) { setVal(''); setTimeout(() => { load(); if (mobile()) loadAct(1, MOB_PS, false); else { loadAct(1, actPS, false); setActPage(1); } }, 1200); }
  };

  const del = async () => {
    const tip = isAdmin
      ? (adminModeOwn ? '当前正在使用管理员自己的 Key，删除后将自动回退到系统主 Key，并重启管理员 DSH，确定？' : '删除仅移除本站保存的备用副本，当前系统主 Key 不受影响，确定？')
      : '删除后将无法使用 DSH，确定？';
    if (!confirm(tip)) return;
    setBusy(true);
    const r = await fetch('/auth-api/my/key/delete', { method: 'POST', credentials: 'same-origin' });
    const j = await r.json().catch(() => ({}));
    let nextMsg;
    if (!r.ok) nextMsg = '删除失败';
    else if (j.is_admin) nextMsg = j.fallback === 'system' ? (j.applied ? '已删除，并回退到系统主 Key；管理员 DSH 已重启生效' : '已删除，已回退到系统主 Key（管理员 DSH 正在重启）') : '已删除；管理员 DSH 仍使用系统主 Key';
    else nextMsg = j.effective_source === 'owner' ? '已删除自己的 Key，已切换为站长共享 Key' : '已删除';
    setMsg(nextMsg);
    setBusy(false);
    if (r.ok) setTimeout(() => { load(); if (mobile()) loadAct(1, MOB_PS, false); else { loadAct(1, actPS, false); setActPage(1); } }, 1200);
  };

  const has = !!(k && k.has);
  const owner = !!(k && k.allow_owner_key && k.owner_key_available);
  const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('zh-CN') : '—');
  const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('zh-CN', { hour12: false }) : '—');

  const help = resolveKeyHelp(k && k.key_help, isAdmin);
  const activeKeySource = (dsh && dsh.key_source) || (k && k.effective_source) || 'none';

  const actRows = acts.map((it) => [
    <span className="kt">{new Date(it.created_at).toLocaleString('zh-CN', { hour12: false })}</span>,
    <span className="ka">{it.action === 'key.saved' ? '保存 Key' : it.action === 'key.deleted' ? '删除 Key' : it.action}</span>,
    <span className="kd">{it.detail || '—'}</span>,
    <span className="kip">{it.ip || '—'}{it.geo ? <em>{it.geo}</em> : null}</span>,
    <span className="kdev">{it.device || '未知设备'}</span>,
  ]);

  return (
    <div className="keylayout">
      <div>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 10px', letterSpacing: '-.3px' }}>API Key</h1>
        <p style={{ fontSize: 13, color: 'var(--fg2)', lineHeight: 1.8, margin: '0 0 20px' }}>
          {isAdmin
            ? '管理员默认使用系统主 Key。这里保存/更新的 Key 会加密存放，作为你自己的备用 Key；可在上方「模型服务」区域切换为使用自己的 Key（切换会重启你的管理员 DSH）。这里只管理你本人的 Key 配置，不影响其他用户或系统授权。不要与他人共享，也不要暴露在不可信的页面或代码里。'
            : '你的 API Key 会加密保存在本站，只注入到你自己的 DSH 实例。不要与他人共享，也不要暴露在不可信的页面或代码里。'}
        </p>

        {(dsh && dsh.ok) || isAdmin || (k && (has || owner)) ? (
          <div className="modelcard">
            {dsh && dsh.ok ? (
              <>
                <div className="modelcard-head">
                  <div>
                    <div className="modelcard-title">模型服务</div>
                    <div className="modelcard-sub">DeepSeek API · Key 配置在本页管理；启用 / 停用开关在 DSH「设置 → 模型」中控制。</div>
                  </div>
                  <span className={'modelcard-state' + (dsh.deepseek_enabled === false ? ' off' : '')}>{dsh.deepseek_enabled === false ? '已停用' : '已启用'}</span>
                </div>
                <div className="modelcard-grid">
                  <div><span>密钥来源</span><b>{dsh.key_label || '—'}{dsh.key_masked ? ' · ' + dsh.key_masked : ''}</b></div>
                  {!dsh.admin && dsh.key_source === 'own' && dsh.balance ? <div><span>余额</span><b className={dsh.balance.ok === false ? 'modelcard-warn' : ''}>{fmtBalance(dsh.balance)}</b></div> : null}
                  <div><span>可用模型</span><b className="modelcard-models">{Array.isArray(dsh.models) && dsh.models.length ? dsh.models.map((m) => <span className="modelcard-model" key={m}>{m}</span>) : <span className="modelcard-muted">{dsh.models_error || '暂无可用模型'}</span>}</b></div>
                </div>
                {dsh.deepseek_enabled === false ? <div className="modelcard-note modelcard-off-note">模型服务已停用：发送消息会被拦截，不会调用模型或扣减次数；可在 DSH「设置 → 模型」里重新启用。</div> : null}
              </>
            ) : (
              <div className="modelcard-head">
                <div>
                  <div className="modelcard-title">模型服务</div>
                  <div className="modelcard-sub">模型状态暂时无法读取，请稍后刷新重试。</div>
                </div>
              </div>
            )}
            {isAdmin ? (
              <div className="modelcard-mode">
                <div className="modelcard-mode-head">
                  <span>管理员生效 Key</span>
                  <b>{adminModeOwn ? '当前使用我自己的 Key' : '当前使用系统主 Key（默认）'}</b>
                </div>
                <div className="modelcard-mode-row">
                  <button type="button" className={'modelcard-mode-btn' + (!adminModeOwn ? ' on' : '')} disabled={!!akBusy || !adminModeOwn} onClick={() => switchAdminKey('system')}>{akBusy === 'system' ? '切换中…' : '使用系统主 Key'}</button>
                  <button type="button" className={'modelcard-mode-btn' + (adminModeOwn ? ' on' : '')} disabled={!!akBusy || adminModeOwn || !has} title={!has ? '请先在下方保存你自己的 Key' : ''} onClick={() => switchAdminKey('own')}>{akBusy === 'own' ? '切换中…' : '使用我自己的 Key'}</button>
                  <span className="modelcard-mode-cur">{akInfo && akInfo.effective ? '生效中：' + (akInfo.effective.origin_label || akInfo.effective.short_label) + ' · ' + akInfo.effective.masked : '未检测到生效 Key'}</span>
                </div>
                {!has ? <div className="modelcard-mode-hint">尚未保存自己的备用 Key；请先在下方保存后再切换。</div> : null}
                {akMsg ? <div className="modelcard-mode-msg">{akMsg}</div> : null}
                <div className="modelcard-mode-note">仅影响你的管理员 DSH 实例；切换会重启管理员 DSH（约 10–20 秒），不改变系统主 Key 或其他用户。</div>
              </div>
            ) : (k && (has || owner)) ? (
              <div className="modelcard-mode">
                <div className="modelcard-mode-head">
                  <span>密钥模式</span>
                  <b>{activeKeySource === 'owner' ? '当前使用站长共享 Key' : (activeKeySource === 'own' ? '当前使用我自己的 Key' : '未检测到生效 Key')}</b>
                </div>
                <div className="modelcard-mode-row">
                  <button type="button" className={'modelcard-mode-btn' + (activeKeySource === 'own' ? ' on' : '')} disabled={!!keyModeBusy || !has || activeKeySource === 'own'} title={!has ? '请先保存自己的 Key' : ''} onClick={() => switchUserKeyMode('own')}>{keyModeBusy === 'own' ? '切换中…' : '使用我的 Key'}</button>
                  <button type="button" className={'modelcard-mode-btn' + (activeKeySource === 'owner' ? ' on' : '')} disabled={!!keyModeBusy || !owner || activeKeySource === 'owner'} title={!owner ? '未授权使用站长共享 Key' : ''} onClick={() => switchUserKeyMode('owner')}>{keyModeBusy === 'owner' ? '切换中…' : '使用站长共享 Key'}</button>
                  <span className="modelcard-mode-cur">切换会重启 DSH 实例（约 10–20 秒）</span>
                </div>
                {keyModeMsg ? <div className="modelcard-mode-msg">{keyModeMsg}</div> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="mykeybox" data-tour="key-form">
          <div className="mykeybox-head">
            <div>
              <div className="mykeybox-title">我的 API Key</div>
              <div className="mykeybox-sub">
                {has
                  ? <>当前已保存 <span className="mono">{k.masked}</span> · 创建于 {fmtDateTime(k.created_at)} · 更新于 {fmtDateTime(k.updated_at)}</>
                  : (isAdmin ? '尚未保存自己的备用 Key；默认使用系统主 Key。' : (owner ? '尚未配置自己的 Key，当前使用站长共享 Key。' : '尚未配置 API Key，填入下方的 Key 后即可使用 DSH。'))}
              </div>
            </div>
            {has ? <button type="button" disabled={busy} onClick={del} className="mykeybox-del">删除</button> : null}
          </div>
          <div className="mykeybox-row">
            <input value={val} onChange={(e) => setVal(e.target.value)} type="password" placeholder={has ? '输入新的 DeepSeek API Key（sk-...）' : '粘贴你的 DeepSeek API Key（sk-...）'} className="keyinput" />
            <button disabled={busy} onClick={save} className="keysave">{busy ? '处理中…' : (has ? '更新 Key' : '保存 Key')}</button>
          </div>
          {msg ? <div className="mykeybox-msg">{msg}</div> : null}
          <div className="mykeybox-help">
            {isAdmin
              ? '保存后默认只作为备用，可在上方「模型服务」区域切换使用自己的 Key；删除正在使用的 Key 会自动回退到系统主 Key。'
              : (has ? '删除只移除本站保存的副本；要彻底失效请到 DeepSeek 平台吊销。' : (owner ? '填入自己的 Key 后会覆盖站长共享 Key；不填则继续使用站长共享 Key。' : '保存后实例会在几秒内自动重启并使用你的 Key。'))}
          </div>
        </div>

        <div className="keyacts">
          <div className="keyacts-t">Key 操作记录</div>
          <DataTable
            kind="act"
            columns={['时间', '动作', '详情', 'IP', '设备']}
            rows={actRows}
            empty={<EmptyState icon={ACT_ICON} title="暂无 Key 相关的操作记录" sub="保存或删除 API Key 后，操作记录会显示在这里" />}
            onRowClick={(idx) => setActSel(acts[idx])}
          />
          {mobile() ? <div className="m-more">{actLoading ? '加载中…' : (acts.length >= actTotal ? '已加载全部 ' + actTotal + ' 条' : '上滑加载更多（已显示 ' + acts.length + ' / ' + actTotal + '）')}</div> : null}
          <div className="pager keypager">
            <span className="pg-info">第 {actPage} / {actPages} 页 · 共 {actTotal} 条</span>
            <Dropdown value={actPS} options={[{ v: 8, t: '8 条 / 页' }, { v: 20, t: '20 条 / 页' }, { v: 50, t: '50 条 / 页' }, { v: 100, t: '100 条 / 页' }]} onChange={changeActPS} />
            <div className="pg-btns">
              <button disabled={actPage <= 1} onClick={() => goAct(actPage - 1)}>上一页</button>
              {actNums.map((n, idx) => n === '…'
                ? <span key={'e' + idx} className="pg-gap">…</span>
                : <button key={n} className={n === actPage ? 'on' : ''} onClick={() => goAct(n)}>{n}</button>)}
              <button disabled={actPage >= actPages} onClick={() => goAct(actPage + 1)}>下一页</button>
            </div>
          </div>
        </div>
      </div>

      <aside className="keyside">
        <div className="keyside-card">
          <div className="keyside-t">{help.title}</div>
          <div className="keyside-scroll">
            {help.intro ? <p className="keyside-p">{help.intro}</p> : null}

            {help.how.items.length ? (
              <>
                <div className="keyside-h">{help.how.title}</div>
                <ol className="keyside-ol">
                  {help.how.items.map((t, i) => <li key={i}>{t}</li>)}
                </ol>
              </>
            ) : null}

            {help.security.items.length ? (
              <>
                <div className="keyside-h">{help.security.title}</div>
                <ul className="keyside-ul">
                  {help.security.items.map((t, i) => <li key={i}>{t}</li>)}
                </ul>
              </>
            ) : null}

            {help.faq.items.length ? (
              <>
                <div className="keyside-h">{help.faq.title}</div>
                <dl className="keyside-faq">
                  {help.faq.items.map((it, i) => (
                    <div key={i}>
                      <dt>{it.q}</dt>
                      <dd>{it.a}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : null}
          </div>

          {help.links.length ? (
            <div className="keyside-links">
              <div className="keyside-links-list">
                {(linksOpen ? help.links : help.links.slice(0, 3)).map((ln, i) => (
                  <a className="keyside-link" key={i} href={ln.url} target="_blank" rel="noreferrer">{ln.label}</a>
                ))}
              </div>
              {help.links.length > 3 ? (
                <button type="button" className="keyside-links-toggle" aria-expanded={linksOpen} onClick={() => setLinksOpen((v) => !v)}>
                  {linksOpen ? '收起链接' : `更多链接（+${help.links.length - 3}）`}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </aside>
      {actSel && <ActDetail a={actSel} onClose={() => setActSel(null)} />}
    </div>
  );
}
