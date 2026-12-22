// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useRef, useState } from 'react';
import { useApi, fmtTime } from '../api.js';

const NAME = {
  'login': '登录成功', 'login.blocked': '登录被拒', 'login.unknown': '未注册邮箱',
  'otp.request': '获取验证码', 'otp.fail': '验证码错误', 'otp.expired': '验证码过期',
  'otp.locked': '验证码锁定', 'register.request': '注册申请',
  'admin.approve': '通过申请', 'admin.reject': '拒绝申请', 'admin.block': '停用账号',
  'admin.activate': '恢复账号', 'admin.delete': '删除账号',
  'admin.kick': '强制下线用户', 'admin.kick_one': '强制下线指定设备',
  'admin.grant': '授权变更', 'admin.reject_grant': '驳回申请', 'admin.revoke': '撤销授权',
  'grant.request': '申请权限', 'admin.key_mode': '切换管理员 Key',
  'system.key_rotated': '轮换系统主 Key', 'system.key_cleared': '停用并清空主 Key',
  'model.toggle': '切换模型服务', 'security.cred_override_removed': '清理 DSH 内 Key 覆盖', 'console.key_help_updated': '更新 Key 帮助配置', 'key.mode': '切换个人 Key 模式',
  'access.dsh': '访问 DSH', 'access.denied': '访问被拒',
  'key.saved': '保存 API Key', 'key.deleted': '删除 API Key',
  'instance.restart': '重启实例', 'session.revoke': '退出其他设备', 'logout': '退出登录',
};
const BAD = /fail|blocked|unknown|expired|locked|reject|delete|cleared/;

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

function Chart({ series, bucket, scope }) {
  const [hover, setHover] = useState(-1);
  const wrapRef = useRef(null);
  const tipRef = useRef(null);
  const [wrapW, setWrapW] = useState(0);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWrapW(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = 720, H = 176, padT = 10, padB = 24, padL = 32;
  const innerH = H - padT - padB;
  const max = Math.max(1, ...series.map((s) => s.v));
  const step = (W - padL) / (series.length || 1);
  const yOf = (v) => padT + innerH - (v / max) * innerH;
  const ticks = [max, Math.round(max / 2), 0];
  const every = bucket === 'hour' ? 4 : series.length <= 7 ? 1 : series.length <= 14 ? 3 : 5;
  const sum = series.reduce((a, s) => a + s.v, 0);
  const hp = hover >= 0 ? series[hover] : null;

  /* 触屏 / 鼠标统一点按：按指针横坐标找到最近的柱子（点击后保持选中，点图表外清除） */
  const pickIndex = (e) => {
    const el = wrapRef.current;
    if (!el) return -1;
    const svg = el.querySelector('svg');
    if (!svg) return -1;
    const r = svg.getBoundingClientRect();
    if (!r.width) return -1;
    const x = ((e.clientX - r.left) / r.width) * W;
    if (x < padL - 2) return -1;
    let i = Math.floor((x - padL) / step);
    if (i < 0) i = 0;
    if (i >= series.length) i = series.length - 1;
    return i;
  };
  const setHoverFresh = (i) => { const el = wrapRef.current; if (el) setWrapW(el.clientWidth); setHover(i); };
  const onMove = (e) => { if (e.pointerType === 'mouse') { const i = pickIndex(e); if (i >= 0) setHoverFresh(i); } };
  const onLeave = (e) => { if (e.pointerType === 'mouse') setHover(-1); };
  const onDown = (e) => { const i = pickIndex(e); if (i >= 0) setHoverFresh(i); };
  useEffect(() => {
    const onDocDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setHover(-1); };
    document.addEventListener('pointerdown', onDocDown);
    return () => document.removeEventListener('pointerdown', onDocDown);
  }, []);

  // tooltip 宽度固定 132px，位置夹在容器内（左右都不越界；取实时宽度，防止窗口缩放后状态过期）
  const TIP_W = 132;
  const liveW = wrapRef.current ? wrapRef.current.clientWidth : 0;
  const WW = liveW || wrapW;
  const tipW = tipRef.current ? tipRef.current.offsetWidth : TIP_W;
  const half = tipW / 2;
  const rawX = WW ? ((padL + hover * step + step / 2) / W) * WW : 0;
  // 绘图区左边界（y 轴刻度文字在其左侧）：tooltip 左边缘必须落在绘图区内，避免盖住 36/72 等刻度数字
  const plotLeft = WW ? (padL / W) * WW : 0;
  const minCenter = Math.max(half + 8, plotLeft + half + 8);
  const maxCenter = Math.max(minCenter, WW - half - 8);
  const tipX = WW ? Math.min(maxCenter, Math.max(minCenter, rawX)) : half + 8;

  return (
    <div className="chart-wrap" ref={wrapRef} onPointerMove={onMove} onPointerLeave={onLeave} onPointerDown={onDown}>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        {ticks.map((t, i) => (
          <g key={'g' + i}>
            <line x1={padL} x2={W} y1={yOf(t)} y2={yOf(t)} stroke="var(--line)" strokeWidth="1"
              strokeDasharray={i === ticks.length - 1 ? '0' : '3 5'} />
            <text x={padL - 7} y={yOf(t) + 3.5} fontSize="10" fill="var(--fg3)" textAnchor="end">{t}</text>
          </g>
        ))}
        {series.map((s, i) => {
          const h = s.v ? Math.max(2, (s.v / max) * innerH) : 1.5;
          const x = padL + i * step + step * 0.26;
          const bw = step * 0.48;
          return (
            <g key={s.key}>
              {i === hover && (
                <rect className="chart-band" x={(padL + i * step + step * 0.1).toFixed(1)} y={padT}
                  width={(step * 0.8).toFixed(1)} height={innerH} rx="6"
                  fill="var(--fg)" fillOpacity="0.07" />
              )}
              <rect className="bar" x={x.toFixed(1)} y={(padT + innerH - h).toFixed(1)} width={bw.toFixed(1)}
                height={h.toFixed(1)} rx="2"
                fill={s.v ? 'var(--accent)' : 'var(--fg3)'} opacity={s.v ? (i === hover ? 1 : 0.9) : 0.18}
                onMouseEnter={() => setHoverFresh(i)} />
            </g>
          );
        })}
        {hover >= 0 && series[hover] && (
          <line className="chart-guide" x1={(padL + hover * step + step / 2).toFixed(1)} x2={(padL + hover * step + step / 2).toFixed(1)}
            y1={padT} y2={padT + innerH} stroke="var(--fg3)" strokeWidth="1" strokeDasharray="3 4" opacity="0.7" pointerEvents="none" />
        )}
        {series.map((s, i) =>
          i % every === 0 || i === series.length - 1 ? (
            <text key={'t' + s.key} x={(padL + i * step + step / 2).toFixed(1)} y={H - 7}
              fontSize="10" fill="var(--fg3)" textAnchor="middle">{s.key}</text>
          ) : null
        )}
      </svg>

      {hp && (
        <div className="chart-tip" ref={tipRef} style={{ left: tipX + 'px', width: TIP_W + 'px' }}>
          <div className="tt">{hp.key}</div>
          {scope === 'all' ? (
            <>
              <div className="tr"><span className="dot blue" />登录<b>{hp.lg || 0}</b></div>
              <div className="tr"><span className="dot grey" />注册<b>{hp.rg || 0}</b></div>
              <div className="tf">合计 {hp.v} 次 · 占 {sum ? Math.round((hp.v / sum) * 100) : 0}%</div>
            </>
          ) : (
            <>
              <div className="tr"><span className="dot blue" />次数<b>{hp.v}</b></div>
              <div className="tf">占 {sum ? Math.round((hp.v / sum) * 100) : 0}%</div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const RANGES = [
  { v: 'today', t: '今天' }, { v: 'yesterday', t: '昨天' },
  { v: '7d', t: '近 7 天' }, { v: '14d', t: '近 14 天' },
  { v: '30d', t: '近 30 天' }, { v: 'month', t: '本月' }, { v: 'lastMonth', t: '上月' },
];
const SCOPES = [
  { v: 'all', t: '全部活动' }, { v: 'login', t: '仅登录' },
  { v: 'register', t: '仅注册申请' }, { v: 'otp', t: '仅获取验证码' }, { v: 'fail', t: '仅失败尝试' },
];

function fmtBalance(b) {
  if (!b || b.ok === false) return '—';
  const items = Array.isArray(b.items) ? b.items : [];
  if (!items.length) return '—';
  return items.map((x) => {
    const sym = x.currency === 'CNY' ? '¥' : x.currency === 'USD' ? '$' : (x.currency ? x.currency + ' ' : '');
    const n = Number(x.total);
    return sym + (isFinite(n) ? n.toFixed(2) : String(x.total || '0'));
  }).join(' / ');
}

export default function Overview() {
  const [range, setRange] = useState('14d');
  const [scope, setScope] = useState('all');
  const { data } = useApi(`/auth-api/admin/stats?range=${range}&scope=${scope}`, 5000);
  const { data: logs } = useApi('/auth-api/admin/logs?limit=6', 8000);
  const { data: sk } = useApi('/auth-api/admin/system-key', 15000);

  if (!data) return <div className="empty">加载中…</div>;
  const keyText = !sk ? '…' : (sk.configured ? sk.masked : '未配置');
  const keySub = !sk ? '加载中…' : (sk.configured ? ('指纹 ' + (sk.fingerprint || '—')) : '系统主 Key 未配置或已停用');
  let balText = '…', balSub = '加载中…';
  if (sk) {
    if (!sk.configured) { balText = '—'; balSub = '未配置系统主 Key'; }
    else if (!sk.balance) { balText = '—'; balSub = '余额暂不可用'; }
    else if (sk.balance.ok === false) { balText = '—'; balSub = sk.balance.error || '余额查询失败'; }
    else {
      balText = fmtBalance(sk.balance);
      balSub = sk.balance.available === false ? '余额不足 / 不可用' : '可用';
      if (balText === '—') { balText = '—'; balSub = '暂无余额数据'; }
    }
  }

  const { counts, sys, series, today, bucket } = data;
  const sum = series.reduce((a, s) => a + s.v, 0);
  const rangeLabel = (RANGES.find((x) => x.v === range) || RANGES[3]).t;
  const scopeLabel = (SCOPES.find((x) => x.v === scope) || SCOPES[0]).t;
  const Dot = ({ ok }) => <span className={'dot' + (ok ? '' : ' off')} />;

  return (
    <>
      <div className="page-head">
        <h1>概览</h1>
        <p>{data.email} · 每 5 秒自动刷新</p>
      </div>

      <div className="cards ov-top">
        <div className="card">
          <div className="k">待审核申请</div>
          <div className="v">{counts.pending}<small>人</small></div>
        </div>
        <div className="card">
          <div className="k">正常用户</div>
          <div className="v">{counts.active}<small>人</small></div>
        </div>
        <div className="card">
          <div className="k">当前系统主 Key</div>
          <div className="v skv-mask">{keyText}</div>
          <div className="ksub">{keySub}</div>
        </div>
        <div className="card">
          <div className="k">系统主 Key 余额</div>
          <div className="v">{balText}</div>
          <div className="ksub">{balSub}</div>
        </div>
      </div>

      <div className="hr" />

      <div className="toolbar">
        <Dropdown value={range} options={RANGES} onChange={setRange} />
        <Dropdown value={scope} options={SCOPES} onChange={setScope} />
        <span className="chip right">{scopeLabel} · {sum} 次</span>
      </div>

      <div className="cards c3">
        <div className="card">
          <div className="k">CPU 负载</div>
          <div className="v">{sys.cpu}%<small>{sys.load} / {sys.cores} 核</small></div>
        </div>
        <div className="card">
          <div className="k">内存</div>
          <div className="v">{sys.memPct}%<small>{sys.memTxt}</small></div>
        </div>
        <div className="card">
          <div className="k">磁盘</div>
          <div className="v">{sys.diskPct}%<small>{sys.diskTxt}</small></div>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <b>{scopeLabel}</b>
          <span>{rangeLabel}</span>
          <span className="legend"><i />次数</span>
          <span className="right">{sum} 次</span>
        </div>
        <Chart series={series} bucket={bucket} scope={scope} />
      </div>

      <div className="svc">
        <span><Dot ok={sys.svc.nginx} />nginx</span>
        <span><Dot ok={sys.svc.auth} />dsh-auth</span>
        <span><Dot ok={sys.svc.docker} />docker</span>
        <span><Dot ok={sys.svc.pg} />postgres</span>
        <span><Dot ok={sys.svc.smtp} />SMTP</span>
        <span className="grow" />
        <span>今日登录 <b>{today.logins}</b></span>
        <span>今日验证码 <b>{today.otps}</b></span>
        <span>运行 {sys.uptime}</span>
      </div>

      <div className="sec-t">最近动态 <span>点任意一条去日志页</span></div>
      <div className="list">
        {(logs ? logs.logs : []).map((a, i) => (
          <a className={'row log link' + (BAD.test(a.action) ? ' bad' : '')} key={i} href="/admin/logs">
            <span className="tm">{fmtTime(a.created_at)}</span>
            <span className="ac">{NAME[a.action] || a.action}</span>
            <span className="em2">{a.actor}{a.ip ? <span className="ip">{a.ip}</span> : null}</span>
          </a>
        ))}
      </div>
    </>
  );
}
