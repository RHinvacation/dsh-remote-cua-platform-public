// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useRef, useState } from 'react';
import Select from '../components/Select.jsx';

const DEFAULTS = { memory_high_mb: 512, memory_max_mb: 512, cpu_pct: 100, tasks_max: 256 };
const PRESETS = [
  { id: 'eco', name: '紧凑', v: { memory_high_mb: 384, memory_max_mb: 512, cpu_pct: 60, tasks_max: 256 } },
  { id: 'std', name: '标准', v: { memory_high_mb: 512, memory_max_mb: 768, cpu_pct: 100, tasks_max: 384 } },
  { id: 'high', name: '高负载', v: { memory_high_mb: 1536, memory_max_mb: 2048, cpu_pct: 200, tasks_max: 640 } },
];
const DURATIONS = [15, 30, 60, 120, 480];
const PAGE_SIZE = 8;
const GROUPS = [['all', '全部'], ['running', '运行中'], ['boost', '加速中'], ['admin', '管理员']];

function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
function pctOf(v, max) { return max ? clamp((Number(v) || 0) / Number(max) * 100, 0, 100) : 0; }
function fmtTime(v) {
  if (!v) return '';
  try { return new Date(v).toLocaleString('zh-CN', { hour12: false }); } catch (e) { return ''; }
}
function countdown(until, now) {
  const s = Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return (h ? String(h).padStart(2, '0') + ':' : '') + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
}

function Slider({ label, value, min, max, step, unit, onChange, disabled }) {
  const v = clamp(Number(value) || 0, min, max);
  const p = max > min ? (v - min) / (max - min) * 100 : 0;
  return (
    <div className="re-field">
      <div className="re-field-top">
        <label>{label}</label>
        <span className="re-num">
          <input type="number" min={min} max={max} step={step} value={value} disabled={disabled}
            onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} />
          <i>{unit}</i>
        </span>
      </div>
      <input type="range" className="re-range" min={min} max={max} step={step} value={v} disabled={disabled}
        style={{ '--p': p + '%' }} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </div>
  );
}

function Metric({ label, value, sub, pct }) {
  return (
    <div className="re-metric">
      <div className="re-metric-label">{label}</div>
      <div className="re-metric-value">{value}</div>
      <div className="re-metric-track"><i className={pct >= 85 ? 'warn' : ''} style={{ width: clamp(pct, 0, 100) + '%' }} /></div>
      <div className="re-metric-sub">{sub}</div>
    </div>
  );
}

function Editor({ t, now, onChanged }) {
  const initial = t.base || DEFAULTS;
  const [base, setBase] = useState(initial);
  const [boostMem, setBoostMem] = useState(Math.round((initial.memory_max_mb || 512) * 1.5));
  const [boostCpu, setBoostCpu] = useState(Math.min(400, Math.round((initial.cpu_pct || 100) * 1.5)));
  const [boostTasks, setBoostTasks] = useState(Math.max(256, Math.round((initial.tasks_max || 256) * 1.25)));
  const [minutes, setMinutes] = useState(30);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [dirty, setDirty] = useState(false);
  const baseKey = JSON.stringify(t.base || null);
  const last = useRef('');

  useEffect(() => {
    if (last.current === t.key + baseKey) return;
    last.current = t.key + baseKey;
    const b = t.base || DEFAULTS;
    setBase(b);
    if (t.boost && new Date(t.boost.until).getTime() > Date.now()) {
      setBoostMem(t.boost.memory_max_mb); setBoostCpu(t.boost.cpu_pct); setBoostTasks(t.boost.tasks_max);
    } else {
      setBoostMem(Math.round((b.memory_max_mb || 512) * 1.5));
      setBoostCpu(Math.min(400, Math.round((b.cpu_pct || 100) * 1.5)));
      setBoostTasks(Math.max(256, Math.round((b.tasks_max || 256) * 1.25)));
    }
    setDirty(false);
  }, [t.key, baseKey]);

  const post = async (url, body, tag, okText) => {
    setBusy(tag); setMsg('');
    try {
      const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      setMsg(okText); setDirty(false); onChanged();
    } catch (e) { setMsg('失败：' + e.message); }
    setBusy('');
  };

  const setBaseField = (k, v) => {
    setDirty(true);
    setBase((b) => {
      const n = { ...b, [k]: v };
      if (k === 'memory_max_mb' && Number(n.memory_high_mb) > Number(v)) n.memory_high_mb = Number(v);
      if (k === 'memory_high_mb' && Number(v) > Number(n.memory_max_mb)) n.memory_max_mb = Number(v);
      return n;
    });
  };
  const saveBase = () => {
    const v = { memory_high_mb: Number(base.memory_high_mb), memory_max_mb: Number(base.memory_max_mb), cpu_pct: Number(base.cpu_pct), tasks_max: Number(base.tasks_max) };
    if (v.memory_high_mb > v.memory_max_mb) { setMsg('失败：MemoryHigh 不能大于 MemoryMax'); return; }
    post('/auth-api/admin/resources/base', { target: t.key, ...v }, 'base', '基线已保存并在线生效');
  };
  const resetDefault = () => {
    if (busy) return;
    if (!window.confirm(`将「${t.label}」恢复为默认资源配额？\n\n将取消当前临时加速，并清除已保存的自定义基线；运行中的实例会立即应用默认配额。`)) return;
    post('/auth-api/admin/resources/reset', { target: t.key }, 'reset', '已重置为默认配额，临时加速已取消');
  };
  const startBoost = () => {
    const mm = Number(boostMem);
    const bh = Math.min(mm, Math.max(64, Math.round(mm * ((base.memory_high_mb || 420) / Math.max(1, base.memory_max_mb || 512)))));
    post('/auth-api/admin/resources/boost', { target: t.key, minutes: Number(minutes), memory_high_mb: bh, memory_max_mb: mm, cpu_pct: Number(boostCpu), tasks_max: Number(boostTasks) }, 'boost', '临时加速已开始，到期自动恢复基线');
  };
  const cancelBoost = () => post('/auth-api/admin/resources/cancel-boost', { target: t.key }, 'cancel', '已恢复基础配额');

  const boosting = t.boost && new Date(t.boost.until).getTime() > now;
  const cur = boosting ? { memory_high_mb: t.boost.memory_high_mb, memory_max_mb: t.boost.memory_max_mb, cpu_pct: t.boost.cpu_pct, tasks_max: t.boost.tasks_max } : (t.current || t.base || base);
  const u = t.usage || {};
  const memPct = u.memory_mb != null ? pctOf(u.memory_mb, cur.memory_max_mb) : 0;
  const cpuPct = u.cpu_pct != null ? pctOf(u.cpu_pct, cur.cpu_pct) : 0;
  const taskPct = u.tasks != null ? pctOf(u.tasks, cur.tasks_max) : 0;
  const presetOn = PRESETS.find((p) => Object.keys(p.v).every((k) => Number(base[k]) === p.v[k]))?.id || '';

  return (
      <div className="panel re-detail">
        <div className="re-head">
          <div>
            <div className="re-title">
              <h2>{t.label}</h2>
              <code>{t.unit}</code>
              <span className={'re-state' + (u.state === 'active' ? ' on' : '')}><i />{u.state === 'active' ? '运行中' : (u.state || '未知')}</span>
            </div>
            <div className="re-sub">当前生效配额：内存 {cur.memory_high_mb}/{cur.memory_max_mb} MB · CPU {cur.cpu_pct}% · 任务 {cur.tasks_max} 个</div>
          </div>
          {boosting ? <div className="re-boost-note"><b>临时加速中</b><span>剩余 {countdown(t.boost.until, now)} · 至 {fmtTime(t.boost.until)}</span></div> : null}
        </div>

        <div className="re-metrics">
          <Metric label="内存使用" value={<>{u.memory_mb != null ? u.memory_mb : '—'} <small>/ {cur.memory_max_mb} MB</small></>} sub={`${Math.round(memPct * 10) / 10}% · 软上限 ${cur.memory_high_mb} MB`} pct={memPct} />
          <Metric label="CPU 使用" value={<>{u.cpu_pct != null ? u.cpu_pct : '—'} <small>% / {cur.cpu_pct}%</small></>} sub={`${Math.round(cpuPct * 10) / 10}% 的配额`} pct={cpuPct} />
          <Metric label="任务数" value={<>{u.tasks != null ? u.tasks : '—'} <small>个 / 上限 {cur.tasks_max} 个</small></>} sub={`${Math.round(taskPct * 10) / 10}% 的 TasksMax`} pct={taskPct} />
        </div>

        <div className="re-section">
          <div className="re-section-head">
            <div><h3>基础配额</h3><span>持久化到 systemd，重启后仍然生效</span></div>
            <div className="re-presets">
              <span>预设</span>
              {PRESETS.map((p) => <button type="button" key={p.id} className={presetOn === p.id ? 'on' : ''} disabled={!!busy} onClick={() => { setDirty(true); setBase({ ...p.v }); }}>{p.name}</button>)}
            </div>
          </div>
          <div className="re-grid">
            <Slider label="内存硬上限 MemoryMax" value={base.memory_max_mb} min={128} max={3072} step={64} unit="MB" disabled={!!busy} onChange={(v) => setBaseField('memory_max_mb', v)} />
            <Slider label="内存软上限 MemoryHigh" value={base.memory_high_mb} min={64} max={Math.max(64, Number(base.memory_max_mb) || 512)} step={32} unit="MB" disabled={!!busy} onChange={(v) => setBaseField('memory_high_mb', v)} />
            <Slider label="CPU 配额 CPUQuota" value={base.cpu_pct} min={20} max={400} step={10} unit="%" disabled={!!busy} onChange={(v) => setBaseField('cpu_pct', v)} />
            <Slider label="最大任务数 TasksMax" value={base.tasks_max} min={64} max={1024} step={32} unit="个" disabled={!!busy} onChange={(v) => setBaseField('tasks_max', v)} />
          </div>
          <div className="re-foot">
            <span className={dirty ? 'warn' : ''}>{dirty ? '有未保存的修改' : '配置已同步'}</span>
            <div className="re-actions">
              <button type="button" className="re-btn" disabled={!!busy} onClick={resetDefault} title="恢复默认配额并取消临时加速">{busy === 'reset' ? '重置中…' : '重置为默认'}</button>
              <button type="button" className="re-btn primary" disabled={!!busy} onClick={saveBase}>{busy === 'base' ? '应用中…' : '保存并应用基线'}</button>
            </div>
          </div>
        </div>

        <div className="re-divider" />

        <div className="re-section">
          <div className="re-section-head">
            <div><h3>临时加速</h3><span>立即提升实例配额，到期后由 dsh-auth 自动恢复基础配额</span></div>
            <div className="re-duration">
              <span>持续时长</span>
              <Select
                ariaLabel="临时加速持续时长"
                value={minutes}
                disabled={!!busy}
                onChange={(v) => setMinutes(Number(v))}
                options={DURATIONS.map((m) => ({ value: m, label: m < 60 ? m + ' 分钟' : (m / 60) + ' 小时' }))}
              />
            </div>
          </div>
          <div className="re-grid three">
            <Slider label="临时内存上限" value={boostMem} min={256} max={3072} step={64} unit="MB" disabled={!!busy} onChange={setBoostMem} />
            <Slider label="临时 CPU 配额" value={boostCpu} min={25} max={300} step={10} unit="%" disabled={!!busy} onChange={setBoostCpu} />
            <Slider label="临时最大任务数" value={boostTasks} min={64} max={1024} step={32} unit="个" disabled={!!busy} onChange={setBoostTasks} />
          </div>
          <div className="re-foot">
            <span>{Number(boostMem) > (cur.memory_max_mb || base.memory_max_mb) ? '临时内存上限高于当前生效值' : '到期自动回退，也可随时手动恢复'}</span>
            <div className="re-actions">
              {boosting ? <button type="button" className="re-btn" disabled={!!busy} onClick={cancelBoost}>{busy === 'cancel' ? '恢复中…' : '恢复基线'}</button> : null}
              <button type="button" className="re-btn primary" disabled={!!busy} onClick={startBoost}>{busy === 'boost' ? '加速中…' : boosting ? '更新加速配置' : '立即加速'}</button>
            </div>
          </div>
        </div>
        {msg ? <div className={'re-msg' + (msg.startsWith('失败') ? ' bad' : '')}>{msg}</div> : null}
      </div>
  );
}

export default function Resources() {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);
  const [tick, setTick] = useState(0);
  const [now, setNow] = useState(Date.now());
  const seq = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => { setQuery(q.trim()); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let cancelled = false;
    const load = async (silent) => {
      const id = ++seq.current;
      if (!silent) setLoading(true);
      try {
        const p = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), group });
        if (query) p.set('q', query);
        const r = await fetch('/auth-api/admin/resources?' + p.toString(), { credentials: 'same-origin', cache: 'no-store' });
        const j = await r.json();
        if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status));
        if (cancelled || id !== seq.current) return;
        setData(j); setErr('');
        const keys = (j.targets || []).map((t) => t.key);
        setSelected((prev) => (prev && keys.includes(prev) ? prev : (keys.includes('admin') ? 'admin' : (keys[0] || null))));
      } catch (e) { if (!cancelled && id === seq.current) setErr(e.message); }
      if (!cancelled && id === seq.current) setLoading(false);
    };
    load(false);
    const poll = setInterval(() => load(true), 5000);
    return () => { cancelled = true; clearInterval(poll); };
  }, [page, query, group, tick]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const host = (data && data.host) || {};
  const counts = (data && data.counts) || { all: 0, running: 0, boosting: 0 };
  const targets = (data && data.targets) || [];
  const total = data ? data.total : 0;
  const pages = data ? data.pages : 1;
  const usedMem = host.mem_total_mb && host.mem_available_mb != null ? host.mem_total_mb - host.mem_available_mb : null;
  const selectedTarget = targets.find((t) => t.key === selected) || null;
  const onChanged = () => setTick((x) => x + 1);
  const resetFilters = () => { setQ(''); setQuery(''); setGroup('all'); setPage(1); };

  return (
    <div className="re-page">
      <div className="page-head">
        <h1>资源调度</h1>
        <p>通过 systemd cgroup 在线调整实例的内存、CPU 与任务数配额 · 每 5 秒刷新{loading ? ' · 同步中…' : ''}</p>
        <button type="button" className="re-refresh export" onClick={onChanged} disabled={loading}>刷新</button>
      </div>

      <div className="cards c4 re-cards">
        <div className="card"><div className="k">宿主机 CPU</div><div className="v sm">{host.cpus || '—'} 核</div><div className="hint">1 分钟负载 {host.load1 != null ? host.load1.toFixed(2) : '—'}</div></div>
        <div className="card"><div className="k">宿主机内存</div><div className="v sm">{usedMem != null ? `${usedMem} / ${host.mem_total_mb} MB` : '—'}</div><div className="hint">已用 {usedMem != null && host.mem_total_mb ? Math.round(usedMem / host.mem_total_mb * 100) : '—'}% · 可用 {host.mem_available_mb ?? '—'} MB</div></div>
        <div className="card"><div className="k">受管实例</div><div className="v sm">{counts.all} 个</div><div className="hint">运行中 {counts.running} 个</div></div>
        <div className="card"><div className="k">临时加速</div><div className="v sm">{counts.boosting} 个</div><div className="hint">{counts.boosting > 0 ? '到期后自动恢复基础配额' : '当前没有临时加速任务'}</div></div>
      </div>

      {err ? <div className="re-error">读取失败：{err}</div> : null}

      <div className="re-layout">
        <aside className="panel re-side">
          <div className="re-search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></svg>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索邮箱 / 实例 / cgroup 单元" autoComplete="off" />
          </div>
          <div className="re-filters">
            {GROUPS.map(([id, label]) => (
              <button type="button" key={id} className={group === id ? 'on' : ''} onClick={() => { setGroup(id); setPage(1); }}>
                {label}{id === 'all' ? ' ' + counts.all : id === 'running' ? ' ' + counts.running : id === 'boost' ? ' ' + counts.boosting : ''}
              </button>
            ))}
          </div>
          <div className="re-list">
            {!data ? <div className="re-empty"><span>加载中…</span></div> : targets.length === 0 ? (
              <div className="re-empty">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6M8.5 11h5" /></svg>
                <b>没有匹配的实例</b>
                <span>{query ? '没有找到包含「' + query + '」的实例' : '当前筛选条件下没有实例'}</span>
                <button type="button" className="re-btn" onClick={resetFilters}>重置筛选</button>
              </div>
            ) : targets.map((t) => {
              const u = t.usage || {};
              const boosting = t.boost && new Date(t.boost.until).getTime() > now;
              const lim = boosting ? t.boost : (t.current || t.base || DEFAULTS);
              return (
                <button type="button" key={t.key} className={'re-row' + (selected === t.key ? ' on' : '')} onClick={() => setSelected(t.key)}>
                  <div className="re-row-top">
                    <b>{t.label}</b>
                    {t.isAdmin ? <span className="re-tag">管理员</span> : null}
                    {boosting ? <span className="re-tag">加速中</span> : null}
                  </div>
                  <div className="re-row-sub"><i className={'re-dot' + (u.state === 'active' ? ' on' : '')} /><code>{t.unit}</code></div>
                  <div className="re-row-metrics">
                    <span>内存 <b>{u.memory_mb != null ? u.memory_mb : '—'} / {lim.memory_max_mb} MB</b></span>
                    <span>CPU <b>{u.cpu_pct != null ? u.cpu_pct : '—'}%</b></span>
                  </div>
                </button>
              );
            })}
            {targets.length > 0 ? <div className="re-list-end">{data && data.total <= targets.length ? `已显示全部 ${data.total} 个实例` : `第 ${data ? data.page : 1} 页 · 共 ${data ? data.total : 0} 个`}</div> : null}
          </div>
          <div className="re-pager">
            <span>共 {total} 个{data && total < counts.all ? `（全部 ${counts.all} 个）` : ''}</span>
            <div>
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>上一页</button>
              <span>{data ? data.page : 1} / {pages}</span>
              <button type="button" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>下一页</button>
            </div>
          </div>
        </aside>

        <section className="re-detail-wrap">
          {selectedTarget ? <Editor key={selectedTarget.key} t={selectedTarget} now={now} onChanged={onChanged} /> : (
            <div className="panel re-empty-detail">
              {!data ? <><span>加载中…</span></> : data.total === 0 ? (
                <>
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M7 10h10M7 14h6" /></svg>
                  <b>当前筛选条件下没有可调整的实例</b>
                  <span>可以切换状态筛选，或清空搜索关键词后查看全部受管实例。</span>
                  <button type="button" className="re-btn" onClick={resetFilters}>查看全部实例</button>
                </>
              ) : (
                <>
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M7 10h10M7 14h6" /></svg>
                  <b>请选择左侧实例</b>
                  <span>选中一个实例后，可在此查看实时资源用量，并调整基础配额或临时加速。</span>
                </>
              )}
            </div>
          )}
        </section>
      </div>

      <p className="re-note">实例列表支持搜索、状态筛选与分页，仅对当前页实例采集实时 cgroup 数据；桌面端列表与详情左右分栏，窄屏自动上下排列。基础配额保存后写入 systemd 持久化 drop-in；临时加速到期后每 15 秒巡检并自动恢复基础配额；重置为默认会清除自定义基线并取消临时加速；所有调整写入操作日志。</p>
    </div>
  );
}
