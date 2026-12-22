// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useMemo, useState } from 'react';
import { useApi, postJson } from '../api.js';
import Select from '../components/Select.jsx';
import { useDragClose } from '../sheet.js';

const TIER_LABELS = {
  inherit: '跟随全局',
  self: '自主管理',
  whitelist: '白名单档',
  locked: '只读锁定档',
};
const TIERS = [
  { id: 'self', label: '自主管理', desc: '每用户自行管理插件、连接器与自动化。' },
  { id: 'whitelist', label: '白名单档', desc: '仅可使用管理员白名单内的插件与连接器，自动化仍归用户。' },
  { id: 'locked', label: '只读锁定档', desc: '冻结插件与连接器配置，并暂停自动化调度；已有任务保留。' },
];
const USER_PAGE_SIZE = 8;
const WL_PAGE_SIZE = 8;
const USER_TIER_FILTERS = [
  ['all', '全部'],
  ['self', '自主管理'],
  ['whitelist', '白名单档'],
  ['locked', '只读锁定档'],
];
const USER_TIER_OPTIONS = [
  { value: 'inherit', label: '跟随全局' },
  { value: 'self', label: '自主管理' },
  { value: 'whitelist', label: '白名单档' },
  { value: 'locked', label: '只读锁定档' },
];

export default function Governance({ embedded = false } = {}) {
  const [tick, setTick] = useState(0);
  const [data, setData] = useState(null);
  const { data: fetched, err } = useApi('/auth-api/admin/governance?_=' + tick, 0);
  const current = data || fetched;
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const [newName, setNewName] = useState('');
  const [filter, setFilter] = useState('');
  const [wlStatus, setWlStatus] = useState('all');
  const [view, setView] = useState('users');
  const [showCore, setShowCore] = useState(false);
  const [wlPage, setWlPage] = useState(0);
  const [pkgName, setPkgName] = useState(null);
  const [pkgNotice, setPkgNotice] = useState(null);
  const closePkg = () => { if (!busy) setPkgName(null); };
  const pkgSheetRef = useDragClose(closePkg);
  // 用户列表管理：搜索、按生效档位筛选、分页、批量设置
  const [userQ, setUserQ] = useState('');
  const [userTierFilter, setUserTierFilter] = useState('all');
  const [userPage, setUserPage] = useState(0);
  const [userSel, setUserSel] = useState(() => new Set());
  const [batchTier, setBatchTier] = useState('self');

  useEffect(() => { setUserPage(0); }, [userQ, userTierFilter, current?.users?.length]);
  useEffect(() => { setWlPage(0); }, [filter, wlStatus]);
  useEffect(() => {
    if (!pkgName) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !busy) setPkgName(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pkgName, busy]);

  const baseItems = useMemo(() => {
    if (!current) return [];
    const all = new Set([...(current.inventory || []), ...(current.whitelist || [])]);
    const wlSet = new Set(current.whitelist || []);
    const essential = new Set(current.essential || []);
    const q = filter.trim().toLowerCase();
    return [...all].sort((a, b) => {
      const ae = essential.has(a) ? 0 : 1;
      const be = essential.has(b) ? 0 : 1;
      return ae - be || a.localeCompare(b);
    }).map((name) => ({ name, allowed: essential.has(name) || wlSet.has(name), essential: essential.has(name) }))
      .filter((x) => !q || x.name.toLowerCase().includes(q) || String(current.packageInfo?.[x.name]?.title || '').toLowerCase().includes(q) || String(current.packageInfo?.[x.name]?.description || '').toLowerCase().includes(q));
  }, [current, filter]);

  const showMsg = (text, bad) => setMsg({ text, bad: !!bad });
  const afterPost = (res, prefix) => {
    setData(res);
    const restarted = Number(res && res.restarted) || 0;
    showMsg(prefix + (restarted ? `；已重启 ${restarted} 个运行中的普通用户实例` : '') + '。', false);
  };
  const post = async (path, body, key, prefix) => {
    if (busy) return;
    setBusy(key);
    setMsg(null);
    try {
      const res = await postJson(path, body);
      afterPost(res, prefix);
    } catch (e) {
      showMsg(e.message || '操作失败', true);
    } finally { setBusy(''); }
  };

  if (err && !current) return <div className="empty">{err}</div>;
  if (!current) return <div className="empty">加载中…</div>;

  const globalTier = current.globalTier === 'whitelist' || current.globalTier === 'locked' ? current.globalTier : 'self';
  const globalMeta = TIERS.find((t) => t.id === globalTier) || TIERS[0];
  const globalLabel = globalTier === 'self' ? '每用户自主管理' : TIER_LABELS[globalTier];
  const essentialSet = new Set(current.essential || []);
  const wl = current.whitelist || [];
  const editableWl = wl.filter((name) => !essentialSet.has(name));
  const packageInfo = current.packageInfo || {};
  const optionalAll = baseItems.filter((x) => !x.essential);
  const coreItems = baseItems.filter((x) => x.essential);
  const optionalAllowed = optionalAll.filter((x) => x.allowed).length;
  const optionalDisallowed = optionalAll.length - optionalAllowed;
  const optionalItems = optionalAll.filter((x) => wlStatus === 'all' || (wlStatus === 'allowed' ? x.allowed : !x.allowed));
  const wlPageCount = Math.max(1, Math.ceil(optionalItems.length / WL_PAGE_SIZE));
  const safeWlPage = Math.min(wlPage, wlPageCount - 1);
  const pagedWl = optionalItems.slice(safeWlPage * WL_PAGE_SIZE, (safeWlPage + 1) * WL_PAGE_SIZE);
  const globalUsers = current.users.filter((u) => u.effectiveTier === 'whitelist').length;
  const lockedUsers = current.users.filter((u) => u.effectiveTier === 'locked').length;

  const q = userQ.trim().toLowerCase();
  const filteredUsers = current.users.filter((u) => {
    const matchQ = !q || u.email.toLowerCase().includes(q) || String(u.linuxUser || '').toLowerCase().includes(q);
    const matchTier = userTierFilter === 'all' || u.effectiveTier === userTierFilter;
    return matchQ && matchTier;
  });
  const pageCount = Math.max(1, Math.ceil(filteredUsers.length / USER_PAGE_SIZE));
  const safePage = Math.min(userPage, pageCount - 1);
  const pagedUsers = filteredUsers.slice(safePage * USER_PAGE_SIZE, (safePage + 1) * USER_PAGE_SIZE);
  const pageAllSelected = pagedUsers.length > 0 && pagedUsers.every((u) => userSel.has(u.email));
  const toggleUser = (email) => setUserSel((prev) => { const next = new Set(prev); if (next.has(email)) next.delete(email); else next.add(email); return next; });
  const togglePageAll = () => setUserSel((prev) => {
    const next = new Set(prev);
    if (pageAllSelected) for (const u of pagedUsers) next.delete(u.email);
    else for (const u of pagedUsers) next.add(u.email);
    return next;
  });
  const applyBatch = async () => {
    if (busy || !userSel.size) return;
    const emails = [...userSel];
    const tier = batchTier;
    if (tier === 'locked' && !window.confirm(`将选中的 ${emails.length} 个用户设为「只读锁定档」？\n\n这些用户的插件/连接器配置将被冻结，自动化调度暂停；已有任务保留。确定继续？`)) return;
    setBusy('batch');
    setMsg(null);
    try {
      const res = await postJson('/auth-api/admin/governance/users/batch', { emails, tier });
      afterPost(res, `已批量设置 ${emails.length} 个用户为「${TIER_LABELS[tier]}」`);
      setUserSel(new Set());
    } catch (e) { showMsg(e.message || '批量设置失败', true); }
    finally { setBusy(''); }
  };

  const changeGlobal = async (next) => {
    if (busy || next === globalTier) return;
    const nextLabel = next === 'self' ? '每用户自主管理' : TIER_LABELS[next];
    let warning = '';
    if (next === 'locked') warning = '切换为全局「只读锁定档」后，所有跟随全局的普通用户将不能变更插件/连接器开关与配置，自动化任务会暂停调度（已有任务保留，切回其他档位并重启后恢复）。\n\n确定切换？';
    else if (next === 'whitelist' && editableWl.length === 0) warning = '当前可选白名单为空（仅核心组件始终允许）。\n\n切换为全局「白名单档」后，跟随全局的普通用户将无法启用任何可选插件（插件市场、子代理等会被暂停）。\n\n仍要切换？';
    if (warning && !window.confirm(warning)) return;
    const prevTier = globalTier;
    const prevData = data;
    // 乐观更新：点击即选中，不等后端策略同步与实例重启调度完成。
    setData((prev) => ({ ...(prev || current), globalTier: next }));
    setBusy('global');
    setMsg(null);
    try {
      const res = await postJson('/auth-api/admin/governance/global', { tier: next });
      afterPost(res, `全局默认档位已设为「${nextLabel}」`);
    } catch (e) {
      setData((prev) => (prev ? { ...prev, globalTier: prevTier } : prevData));
      showMsg(e.message || '操作失败', true);
    } finally { setBusy(''); }
  };
  const setUserTier = async (u, tier) => {
    if (busy || tier === u.override) return;
    const nextEff = tier === 'inherit' ? globalTier : tier;
    setBusy('u:' + u.email);
    setMsg(null);
    // 乐观更新，选择后标签立即变化；失败时回滚。
    setData((prev) => { const base = prev || current; return base ? { ...base, users: base.users.map((x) => (x.email === u.email ? { ...x, override: tier, effectiveTier: nextEff } : x)) } : base; });
    try {
      const res = await postJson('/auth-api/admin/governance/user', { email: u.email, tier });
      afterPost(res, `已将 ${u.email} 设为「${tier === 'inherit' ? '跟随全局' : TIER_LABELS[tier]}」`);
    } catch (e) {
      setData((prev) => (prev ? { ...prev, users: prev.users.map((x) => (x.email === u.email ? u : x)) } : prev));
      showMsg(e.message || '操作失败', true);
    } finally { setBusy(''); }
  };
  const toggleWhitelist = (item) => {
    if (item.essential) return;
    post('/auth-api/admin/governance/whitelist', { action: item.allowed ? 'remove' : 'add', name: item.name }, 'w:' + item.name, item.allowed ? `已从白名单移除 ${item.name}` : `已加入白名单 ${item.name}`);
  };
  const addName = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || busy) return;
    setBusy('w:add');
    setMsg(null);
    try {
      const res = await postJson('/auth-api/admin/governance/whitelist', { action: 'add', name });
      setNewName('');
      afterPost(res, `已加入白名单 ${name}`);
    } catch (e2) {
      showMsg(e2.message || '添加失败', true);
    } finally { setBusy(''); }
  };

  const actPkg = async (action) => {
    if (!pkgName || busy) return;
    setBusy('pkg:' + action);
    setPkgNotice(null);
    setMsg(null);
    try {
      let res;
      let prefix;
      if (action === 'whitelist-add' || action === 'whitelist-remove') {
        res = await postJson('/auth-api/admin/governance/whitelist', { action: action === 'whitelist-add' ? 'add' : 'remove', name: pkgName });
        prefix = action === 'whitelist-add' ? `已加入白名单 ${pkgName}` : `已从白名单移除 ${pkgName}`;
      } else {
        res = await postJson('/auth-api/admin/governance/packages/action', { name: pkgName, action });
        const title = res.packageInfo?.[pkgName]?.title || pkgName;
        const labels = { install: `已全局安装「${title}」`, enable: `已全局启用「${title}」`, disable: `已全局停用「${title}」` };
        prefix = labels[action] || '操作完成';
        if (Array.isArray(res.warnings) && res.warnings.length) prefix += `（${res.warnings.length} 个已有用户安装失败，请查看日志）`;
      }
      afterPost(res, prefix);
      const restarted = Number(res && res.restarted) || 0;
      setPkgNotice({ text: prefix + (restarted ? `；已重启 ${restarted} 个运行中的普通用户实例` : '') + '。', bad: false });
    } catch (e) {
      setPkgNotice({ text: e.message || '操作失败', bad: true });
      showMsg(e.message || '操作失败', true);
    } finally { setBusy(''); }
  };

  const renderPackage = (item, core = false) => {
    const info = packageInfo[item.name] || { title: item.name, category: '', description: '暂无说明。' };
    return (
      <div className={'govx-pkg' + (item.allowed ? ' allowed' : '') + (core ? ' core' : '')} key={item.name}>
        <div className="govx-pkg-head">
          <button type="button" className="govx-pkg-open" onClick={() => { setPkgNotice(null); setPkgName(item.name); }} aria-label={'查看 ' + (info.title || item.name) + ' 详情'}>
            <span className="govx-pkg-title">
              <b>{info.title || item.name}</b>
              {core ? <span className="govx-item-tag">核心</span> : info.category ? <span className="govx-pkg-cat">{info.category}</span> : null}
            </span>
            <code className="govx-pkg-name">{item.name}</code>
            <span className="govx-pkg-desc">{info.description}</span>
          </button>
          {core ? null : (
            <button type="button" role="switch" aria-checked={item.allowed} aria-label={'白名单：' + item.name} className={'govx-toggle' + (item.allowed ? ' on' : '')} disabled={!!busy} onClick={() => toggleWhitelist(item)}>
              <i />{item.allowed ? '已允许' : '未允许'}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="govx">
      {!embedded ? (
        <div className="page-head">
          <h1>插件治理</h1>
          <p>按账号管理插件、连接器与自动化权限；管理员账号不受限制。</p>
        </div>
      ) : null}

      {msg ? <div className={'govx-msg' + (msg.bad ? ' bad' : '')} role="status">{msg.text}</div> : null}

      <section className="govx-hero" aria-label="全局默认档位与治理概况">
        <div className="govx-hero-head">
          <div className="govx-hero-copy">
            <h2>全局默认档位</h2>
            <p>{globalMeta.desc} 仅影响「跟随全局」的用户，点击右侧切换。</p>
          </div>
          <div className="govx-seg" role="radiogroup" aria-label="全局默认档位">
            {TIERS.map((t) => {
              const active = t.id === globalTier;
              return (
                <button
                  type="button"
                  key={t.id}
                  role="radio"
                  aria-checked={active}
                  aria-label={'全局默认档位：' + t.label}
                  className={'govx-seg-btn' + (active ? ' active' : '')}
                  onClick={() => changeGlobal(t.id)}
                  disabled={!!busy}
                >{t.label}</button>
              );
            })}
          </div>
        </div>
        <div className="govx-hero-stats" aria-label="治理概况">
          <div className="govx-hero-stat"><span>普通用户</span><b>{current.users.length}</b><small>人</small></div>
          <div className="govx-hero-stat"><span>受管用户</span><b>{globalUsers + lockedUsers}</b><small>白名单 / 只读锁定</small></div>
          <div className="govx-hero-stat"><span>可选白名单</span><b>{editableWl.length}</b><small>项</small></div>
          <div className="govx-hero-stat"><span>核心组件</span><b>{essentialSet.size}</b><small>项始终允许</small></div>
        </div>
        {globalTier === 'whitelist' && editableWl.length === 0 ? (
          <div className="govx-note" role="alert">可选白名单为空。跟随全局的用户将只能使用核心组件；请在管理员白名单中允许需要的插件，或切回自主管理。</div>
        ) : null}
        {globalTier === 'locked' ? (
          <div className="govx-note" role="alert">只读锁定已启用。跟随全局的用户不能修改插件与连接器配置，自动化调度已暂停；单独设置其他档位的用户不受影响。</div>
        ) : null}
      </section>

      <div className="govx-viewtabs" role="tablist" aria-label="治理视图">
        <button type="button" role="tab" aria-selected={view === 'users'} className={'govx-viewtab' + (view === 'users' ? ' on' : '')} onClick={() => setView('users')}>用户档位 <span>{current.users.length}</span></button>
        <button type="button" role="tab" aria-selected={view === 'whitelist'} className={'govx-viewtab' + (view === 'whitelist' ? ' on' : '')} onClick={() => setView('whitelist')}>管理员白名单 <span>{editableWl.length}</span></button>
      </div>

      {view === 'users' ? (
        <section className="govx-card govx-panel" role="tabpanel" aria-label="用户档位">
          <div className="govx-card-head">
            <h2>用户档位</h2>
            <span className="govx-hint">单独设置优先于全局默认；每页显示 {USER_PAGE_SIZE} 人，变更会重启受影响且运行中的实例</span>
          </div>
          <div className="govx-user-tools">
            <input className="govx-input govx-user-search" aria-label="搜索用户" placeholder="搜索邮箱或 Linux 用户名" value={userQ} onChange={(e) => setUserQ(e.target.value)} spellCheck={false} />
            <div className="govx-filter-chips" role="group" aria-label="按生效档位筛选用户">
              {USER_TIER_FILTERS.map(([v, l]) => (
                <button type="button" key={v} className={'govx-chip' + (userTierFilter === v ? ' on' : '')} aria-pressed={userTierFilter === v} onClick={() => setUserTierFilter(v)}>{l}</button>
              ))}
            </div>
            <span className="govx-user-count">显示 {filteredUsers.length} / {current.users.length}</span>
          </div>
          {filteredUsers.length > 0 ? (
            <div className="govx-batch">
              <label className="govx-checkall">
                <input type="checkbox" className="govx-check" checked={pageAllSelected} onChange={togglePageAll} />全选本页
              </label>
              {userSel.size > 0 ? (
                <div className="govx-batch-actions">
                  <span>已选 {userSel.size} 人，设为</span>
                  <Select ariaLabel="批量设置档位" value={batchTier} disabled={!!busy} onChange={setBatchTier} options={USER_TIER_OPTIONS} />
                  <button type="button" className="govx-btn primary" disabled={!!busy} onClick={applyBatch}>{busy === 'batch' ? '应用中…' : '应用到已选'}</button>
                  <button type="button" className="govx-btn quiet" disabled={!!busy} onClick={() => setUserSel(new Set())}>取消</button>
                </div>
              ) : <span className="govx-batch-hint">勾选用户可批量设置档位</span>}
            </div>
          ) : null}
          <div className="govx-users">
            {pagedUsers.length === 0 ? <div className="govx-empty">没有匹配的用户</div> : pagedUsers.map((u) => (
              <div className="govx-user" key={u.email}>
                <label className="govx-user-check">
                  <input type="checkbox" className="govx-check" aria-label={'选择 ' + u.email} checked={userSel.has(u.email)} onChange={() => toggleUser(u.email)} />
                </label>
                <div className="govx-user-main">
                  <div className="govx-user-line">
                    <b>{u.email}</b>
                    <span className="govx-user-linux">{u.provisioned ? u.linuxUser : '尚未开通实例'}</span>
                    {u.running ? <span className="govx-running">运行中</span> : null}
                  </div>
                  <div className="govx-user-meta">
                    <span>生效档位：<span className="govx-tier-text">{TIER_LABELS[u.effectiveTier] || u.effectiveTier}</span></span>
                    <i />
                    <span>单独设置：{TIER_LABELS[u.override] || u.override}</span>
                  </div>
                </div>
                <div className="govx-user-select">
                  <Select
                    ariaLabel={u.email + ' 的档位'}
                    value={u.override}
                    disabled={!!busy}
                    onChange={(tier) => setUserTier(u, tier)}
                    options={[
                      { value: 'inherit', label: '跟随全局（' + TIER_LABELS[globalTier] + '）' },
                      { value: 'self', label: '自主管理' },
                      { value: 'whitelist', label: '白名单档' },
                      { value: 'locked', label: '只读锁定档' },
                    ]}
                  />
                </div>
              </div>
            ))}
          </div>
          {pageCount > 1 ? (
            <div className="govx-pager">
              <button type="button" className="govx-btn" disabled={safePage <= 0 || !!busy} onClick={() => setUserPage(Math.max(0, safePage - 1))}>上一页</button>
              <span>第 {safePage + 1} / {pageCount} 页</span>
              <button type="button" className="govx-btn" disabled={safePage >= pageCount - 1 || !!busy} onClick={() => setUserPage(Math.min(pageCount - 1, safePage + 1))}>下一页</button>
            </div>
          ) : null}
        </section>
      ) : (
        <section className="govx-card govx-panel" role="tabpanel" aria-label="管理员白名单">
          <div className="govx-card-head">
            <h2>管理员白名单</h2>
            <span className="govx-hint">仅约束白名单档 / 只读锁定档的普通用户；核心组件始终允许；每页显示 {WL_PAGE_SIZE} 项</span>
          </div>
          <div className="govx-wl-bar">
            <div className="govx-wl-left">
              <span className="govx-wl-count">{editableWl.length} 项可选 · {essentialSet.size} 项核心</span>
              <div className="govx-filter-chips" role="group" aria-label="按白名单状态筛选">
                {[['all', `全部 ${optionalAll.length}`], ['allowed', `已允许 ${optionalAllowed}`], ['disallowed', `未允许 ${optionalDisallowed}`]].map(([v, l]) => (
                  <button type="button" key={v} className={'govx-chip' + (wlStatus === v ? ' on' : '')} aria-pressed={wlStatus === v} onClick={() => setWlStatus(v)}>{l}</button>
                ))}
              </div>
            </div>
            <div className="govx-wl-tools">
              <input aria-label="筛选白名单包" className="govx-input govx-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="搜索包名或说明" spellCheck={false} />
              <form className="govx-add" onSubmit={addName}>
                <input aria-label="添加白名单包名" className="govx-input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="添加 npm 包名" spellCheck={false} />
                <button type="submit" className="govx-btn primary" disabled={!!busy || !newName.trim()}>{busy === 'w:add' ? '添加中' : '添加'}</button>
              </form>
            </div>
          </div>
          <div className="govx-wl-list">
            {pagedWl.length ? pagedWl.map((item) => renderPackage(item)) : <div className="govx-empty">没有匹配的包</div>}
          </div>
          {wlPageCount > 1 ? (
            <div className="govx-pager">
              <button type="button" className="govx-btn" disabled={safeWlPage <= 0 || !!busy} onClick={() => setWlPage(Math.max(0, safeWlPage - 1))}>上一页</button>
              <span>第 {safeWlPage + 1} / {wlPageCount} 页</span>
              <button type="button" className="govx-btn" disabled={safeWlPage >= wlPageCount - 1 || !!busy} onClick={() => setWlPage(Math.min(wlPageCount - 1, safeWlPage + 1))}>下一页</button>
            </div>
          ) : null}
          {coreItems.length > 0 && wlStatus !== 'disallowed' ? (
            <div className="govx-core-block">
              <button type="button" className="govx-core-toggle" aria-expanded={showCore} onClick={() => setShowCore((v) => !v)}>
                <span>核心组件（{coreItems.length}）</span>
                <em>始终允许，不可关闭 · {showCore ? '收起' : '查看说明'}</em>
              </button>
              {showCore ? <div className="govx-core-list">{coreItems.map((item) => renderPackage(item, true))}</div> : null}
            </div>
          ) : null}
        </section>
      )}

      {pkgName ? (() => {
        const info = packageInfo[pkgName] || { name: pkgName, title: pkgName, category: '自定义包', description: '暂无说明。' };
        const essential = essentialSet.has(pkgName);
        const allowed = essential || wl.includes(pkgName);
        const src = info.source || { type: 'missing', label: '尚未全局安装', spec: null, path: null };
        return (
          <>
            <div className="sheet-bg" onClick={closePkg} />
            <aside className="sheet govx-pkg-sheet" ref={pkgSheetRef} role="dialog" aria-modal="true" aria-label={'插件包详情：' + (info.title || pkgName)}>
              <div className="sheet-head govx-pkg-sheet-head">
                <div>
                  <h2>{info.title || pkgName}</h2>
                  <div className="govx-pkg-detail-tags">
                    {info.category ? <span className="govx-pkg-cat">{info.category}</span> : null}
                    {essential ? <span className="govx-item-tag">核心 · 始终允许</span> : <span className="govx-item-tag">{allowed ? '白名单已允许' : '未加入白名单'}</span>}
                  </div>
                </div>
                <button type="button" className="x" aria-label="关闭详情" disabled={!!busy} onClick={closePkg}>✕</button>
              </div>
              <p className="govx-pkg-detail-desc">{info.description}</p>
              <dl className="govx-meta-grid">
                <div><dt>npm 包名</dt><dd><code>{pkgName}</code></dd></div>
                <div><dt>包来源</dt><dd>{src.label}{src.spec ? <code className="govx-spec">{src.spec}</code> : null}</dd></div>
                <div><dt>版本 / 许可</dt><dd>{info.version || '—'}{info.license ? ' · ' + info.license : ''}</dd></div>
                <div><dt>全局安装状态</dt><dd>{info.globalInstalled ? '已安装' : '未安装'}{info.globalInstalled ? (info.isBundle ? ' · 插件 bundle' : ' · 非 bundle 依赖') : ''}</dd></div>
                <div><dt>全局默认启用</dt><dd>{info.globalCore ? '核心固定启用' : info.globalEnabled ? '已启用' : '未启用'}</dd></div>
                <div><dt>用户启用情况</dt><dd>{info.userEnabled ?? '—'} / {info.userTotal ?? '—'} 个普通用户配置中已启用</dd></div>
                {src.path ? <div className="wide"><dt>安装位置</dt><dd><code>{src.path}</code></dd></div> : null}
                {(info.homepage || info.repository) ? (
                  <div className="wide"><dt>项目来源</dt><dd>{info.homepage ? <a href={info.homepage} target="_blank" rel="noreferrer">{info.homepage}</a> : null}{info.repository ? <code className="govx-repo">{info.repository}</code> : null}</dd></div>
                ) : null}
                {info.manifestDescription ? <div className="wide"><dt>清单原始说明</dt><dd>{info.manifestDescription}</dd></div> : null}
              </dl>
              {pkgNotice ? <div className={'govx-pkg-notice' + (pkgNotice.bad ? ' bad' : '')} role="status">{pkgNotice.text}</div> : null}
              <div className="govx-pkg-actions">
                {!info.globalInstalled ? (
                  <button type="button" className="govx-btn primary" disabled={!!busy} onClick={() => actPkg('install')}>{busy === 'pkg:install' ? '安装中…' : '全局安装'}</button>
                ) : null}
                {info.globalInstalled && !info.globalCore && info.isBundle ? (
                  info.globalEnabled ? (
                    <button type="button" className="govx-btn" disabled={!!busy} onClick={() => actPkg('disable')}>{busy === 'pkg:disable' ? '停用中…' : '全局停用'}</button>
                  ) : (
                    <button type="button" className="govx-btn primary" disabled={!!busy} onClick={() => actPkg('enable')}>{busy === 'pkg:enable' ? '启用中…' : '全局启用'}</button>
                  )
                ) : null}
                {!essential ? (
                  allowed ? (
                    <button type="button" className="govx-btn" disabled={!!busy} onClick={() => actPkg('whitelist-remove')}>{busy === 'pkg:whitelist-remove' ? '处理中…' : '移出白名单'}</button>
                  ) : (
                    <button type="button" className="govx-btn" disabled={!!busy} onClick={() => actPkg('whitelist-add')}>{busy === 'pkg:whitelist-add' ? '处理中…' : '加入白名单'}</button>
                  )
                ) : null}
                {info.globalCore ? <span className="govx-core-fixed">核心组件由系统固定启用，不能在这里停用</span> : null}
              </div>
              <p className="devx-modal-note">全局安装会写入公共 skeleton 与所有已有普通用户 profile；全局启用/停用会更新所有普通用户的 bundle 列表并重启运行中的实例。管理员账号不受此操作影响。</p>
            </aside>
          </>
        );
      })() : null}
    </div>
  );
}
