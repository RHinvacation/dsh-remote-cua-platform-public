// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useState } from 'react';
import { useApi } from '../api.js';

function latClass(ms) {
  if (ms == null) return '';
  return ms <= 100 ? 'ok' : ms <= 300 ? 'warn' : 'bad';
}

const STATE = {
  active: '运行中', running: '运行中', connected: '已连接', unknown: '未知',
  inactive: '已停止', failed: '失败', missing: '未启动', unconfigured: '未配置', exited: '已退出',
};

function ago(iso) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d > 0 ? `${d} 天 ${h} 时` : h > 0 ? `${h} 时 ${m} 分` : `${m} 分`;
}

/* ---------- 环形仪表 ---------- */
function Gauge({ value = 0, label, sub, size = 108 }) {
  const stroke = 9;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  const color = v >= 90 ? 'var(--bad)' : v >= 75 ? 'var(--warn)' : 'var(--accent)';
  return (
    <div className="gauge">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--track)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(c * v) / 100} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dasharray .5s ease' }} />
        <text x="50%" y="54%" textAnchor="middle" fill="var(--fg)"
          fontSize="22" fontWeight="600">{v}%</text>
      </svg>
      {sub ? <div className="gauge-sub">{sub}</div> : null}
    </div>
  );
}

/* ---------- 迷你趋势 ---------- */
function Spark({ data = [], pick, height = 40 }) {
  const vals = data.map((d) => Number(pick(d)) || 0);
  const W = 100, H = height;
  if (vals.length < 2) {
    return (
      <div className="spark-wait" style={{ height: H }}>
        <span>采样中 · 每 30 秒一个点</span>
      </div>
    );
  }
  const max = Math.max(1, ...vals);
  const min = Math.min(...vals);
  const span = Math.max(1, max - min);
  const pts = vals.map((v, i) => {
    const x = vals.length === 1 ? W : (i / (vals.length - 1)) * W;
    const y = H - 3 - ((v - min) / span) * (H - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const area = `0,${H} ` + pts.join(' ') + ` ${W},${H}`;
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      <polygon points={area} fill="var(--accent)" opacity=".14" />
      <polyline points={pts.join(' ')} fill="none" stroke="var(--accent)"
        strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Card({ s, db }) {
  const ok = s.ok;
  const pg = s.id === 'postgres';
  const latinTitle = /^[A-Za-z][A-Za-z0-9 ._-]*$/.test(s.label || '');
  return (
    <div className={'svc-card' + (ok ? '' : ' bad') + (pg ? ' svc-card-pg' : '')}>
      <div className="svc-top">
        <span className={'dot' + (ok ? '' : ' off')} />
        <b className={latinTitle ? 'latin-title' : ''}>{s.label}</b>
        <span className={'state' + (ok ? '' : ' bad')}>{STATE[s.state] || s.state}</span>
      </div>
      {pg ? (
        <div className="svc-stats svc-stats-pg">
          {s.ports && s.ports.length > 0 && <div className="stt"><span>端口</span><b className="mono">{s.ports.join(' / ')}</b></div>}
          {s.since ? <div className="stt"><span>运行</span><b>{ago(s.since)}</b></div> : null}
          {s.mem ? <div className="stt wide"><span>内存</span><b>{s.mem}</b></div> : null}
          {s.detail ? <div className="stt"><span>版本</span><b className="mono">{s.detail}</b></div> : null}
          {db && db.conns != null ? <div className="stt"><span>活动连接</span><b>{db.conns} <small>/ {db.maxConns}</small></b></div> : null}
          {s.image ? <div className="stt wide"><span>镜像</span><b className="mono">{s.image}</b></div> : null}
          {db && db.size ? <div className="stt"><span>数据库大小</span><b>{db.size}</b></div> : null}
          {db && db.tables && db.tables.length ? <div className="stt"><span>数据表</span><b>{db.tables.length} 张</b></div> : null}
        </div>
      ) : (
        <div className="svc-stats">
          {s.ports && s.ports.length > 0 && (
            <div className="stt"><span>端口</span><b className="mono">{s.ports.join(' / ')}</b></div>
          )}
          {s.pid ? <div className="stt"><span>PID</span><b className="mono">{s.pid}</b></div> : null}
          {s.rss ? <div className="stt"><span>内存</span><b>{s.rss} MB</b></div> : null}
          {s.mem ? <div className="stt"><span>内存</span><b>{s.mem}</b></div> : null}
          {s.since ? <div className="stt"><span>运行</span><b>{ago(s.since)}</b></div> : null}
          {s.restarts !== null && s.restarts !== undefined
            ? <div className="stt"><span>重启</span><b>{s.restarts} 次</b></div> : null}
          {s.detail ? (
            <div className="stt wide">
              <span>{s.kind === 'external' ? '账号' : '版本'}</span>
              <b className="mono">{s.detail}</b>
            </div>
          ) : null}
          {s.image ? <div className="stt wide"><span>镜像</span><b className="mono">{s.image}</b></div> : null}
        </div>
      )}
    </div>
  );
}

export default function Services() {
  const { data, err } = useApi('/auth-api/admin/health', 5000);
  const [tab, setTab] = useState('overview');

  if (err) return <div className="empty">{err}</div>;
  if (!data) return <div className="empty">加载中…</div>;

  const bad = data.services.filter((s) => !s.ok).length;
  const hist = data.history || [];
  const maxMs = Math.max(1, ...data.probes.map((p) => p.ms || 1));
  const memPct = data.mem.total ? Math.round((data.mem.used / data.mem.total) * 100) : 0;
  const hw = data.hardware || {};
  const hc = hw.cpu || {};
  const hm = hw.memory || {};
  const hv = hw.virtualization || {};
  const mhzTxt = hc.mhz ? (hc.mhz / 1000).toFixed(2) + ' GHz' : '—';
  const ddrTxt = hm.ddr || (hm.type ? '未暴露（DMI: ' + hm.type + '）' : '未知');
  const speedTxt = hm.speed && !/unknown|未知/i.test(hm.speed) ? hm.speed : '平台未提供';
  const moduleTxt = hm.modules && hm.modules[0] ? [hm.modules[0].size, hm.modules[0].form_factor || 'DIMM'].filter(Boolean).join(' ') : (hm.total_mb ? hm.total_mb + ' MB' : '—');
  const hd = hw.disk || {};
  const dk = hd.primary || {};
  const dkParts = dk.partitions || [];
  const dkPartTxt = dkParts.length ? dkParts.map((p) => `${p.name} ${p.size}${p.mountpoint ? ' → ' + p.mountpoint : ''}`).join(' · ') : '—';
  const nt = data.network || {};
  const nmain = nt.main || {};
  const ngeo = nt.geo || {};
  const nv6 = nt.ipv6 || {};
  const nmd = nt.metadata || {};
  const mainMac = nmain.mac || '—';
  const pubV4 = nt.public_ipv4 || '未获取';
  const privV4 = nt.private_ipv4 || nmain.address4 || '—';
  const localTxt = [ngeo.country, ngeo.region, ngeo.city].filter((v, i, arr) => v && arr.indexOf(v) === i).join(' · ') || '未获取归属地';
  const otherMacs = (nt.interfaces || []).filter((i) => i.name !== (nmain.name || 'eth0') && i.mac).map((i) => `${i.name} ${i.mac}`).join(' · ');
  const v6GlobalTxt = (nv6.global || []).length ? nv6.global.join(' / ') : '未配置公网 IPv6';
  const v6LinkTxt = (nv6.link_local || []).slice(0, 2).join(' · ') || 'fe80::/10';
  const portEntries = Object.entries(data.ports || {}).flatMap(([proc, list]) => (Array.isArray(list) ? list : []).map((p) => ({ proc, port: p }))).sort((a, b) => Number(a.port) - Number(b.port));

  return (
    <>
      <div className="page-head">
        <h1>服务监控</h1>
        <p>每 5 秒刷新 · {bad === 0 ? '全部服务正常' : bad + ' 个服务异常'} · 采样 {hist.length} 个点</p>
        <a className="ghost export" href="/auth-api/admin/export?type=health&format=xlsx">导出 Excel</a>
      </div>

      <div className="gtabs svc-tabs" role="tablist" aria-label="服务监控分区">
        {[['overview', '总览'], ['hardware', '硬件与网络'], ['services', '服务状态', data.services.length], ['database', '数据库']].map(([id, label, count]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={'gtab' + (tab === id ? ' on' : '')} onClick={() => setTab(id)}>
            {label}{count != null ? <span>{count}</span> : null}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <div className="ov-wrap">
      {/* 仪表盘 */}
      <div className="panel dash">
        <div className="dash-gauges">
          <Gauge value={hist.length ? hist[hist.length - 1].cpu : 0} label="CPU" />
          <div className="gauge-line">
            <div className="gl-k">CPU 负载</div>
            <Spark data={hist} pick={(d) => d.cpu} />
            <div className="gl-v">{data.load.join(' / ')} <span>1·5·15</span></div>
          </div>

          <Gauge value={memPct} label="内存" />
          <div className="gauge-line">
            <div className="gl-k">内存占用</div>
            <Spark data={hist} pick={(d) => d.mem} />
            <div className="gl-v">{data.mem.used} / {data.mem.total} MB</div>
          </div>

          <Gauge value={data.disk.pct} label="磁盘" />
          <div className="gauge-line">
            <div className="gl-k">磁盘占用</div>
            <Spark data={hist} pick={(d) => d.disk} />
            <div className="gl-v">{data.disk.usedGb} / {data.disk.totalGb} GB</div>
          </div>
        </div>
      </div>

      {/* 主机信息 */}
      <div className="cards c4">
        <div className="card"><div className="k">主机</div><div className="v sm mono tip" data-tip={data.host}>{data.host}</div></div>
        <div className="card"><div className="k">系统</div><div className="v sm">{data.os || '—'}</div></div>
        <div className="card"><div className="k">内核</div><div className="v sm mono tip" data-tip={data.kernel}>{data.kernel || '—'}</div></div>
        <div className="card"><div className="k">运行时长</div><div className="v sm">{data.uptime || '—'}</div></div>
      </div>

      <div className="ov-lower">
      <div className="panel ov-summary">
        <div className="ov-head"><b>硬件与网络概览</b><span>详细参数见「硬件与网络」标签页</span></div>
        <div className="ov-grid">
          <div className="ov-item"><span>处理器</span><b>{hc.model || '—'}</b><em>{hc.logical || '—'} vCPU · {hc.physical_cores || '—'} 物理核心 · {mhzTxt}</em><em>{hc.arch || '—'} · {hc.vendor || '—'}{hc.hypervisor ? ' · ' + hc.hypervisor + ' 虚拟化' : ''}</em></div>
          <div className="ov-item"><span>内存</span><b>{hm.dmi_total_gb ? hm.dmi_total_gb + ' GB DIMM' : (hm.total_mb ? hm.total_mb + ' MB' : '—')} <small>可用 {hm.total_mb || '—'} MB</small></b><em>{hm.manufacturer || '—'} · {hm.ddr || 'DDR 代际未暴露'}</em></div>
          <div className="ov-item"><span>磁盘</span><b>{dk.model_exposed ? dk.model : 'VirtIO 虚拟磁盘'} · {dk.size || '—'}</b><em>/dev/vda · 已用 {data.disk.usedGb} / {data.disk.totalGb} GB · XFS</em><em>{dkPartTxt}</em></div>
          <div className="ov-item"><span>网络</span><b>{pubV4} <small>{ngeo.isp || '运营商未获取'}</small></b><em>{localTxt} · IPv6 {nv6.public ? '已启用' : '未配置'} · MAC {mainMac}</em></div>
        </div>
      </div>
      <div className="panel ov-services">
        <div className="ov-head"><b>服务状态速览</b><span>{bad === 0 ? '全部正常' : bad + ' 个异常'} · 详细见「服务状态」</span></div>
        <div className="ov-svc-list">
          {data.services.map((s) => (
            <div className="ov-svc-row" key={s.id}>
              <i className={'ov-dot' + (s.ok ? ' on' : '')} />
              <div className="ov-svc-info"><b>{s.label}</b><span>{s.ports && s.ports.length ? s.ports.join(' / ') : (s.detail || '—')}{s.rss ? ' · 内存 ' + s.rss + ' MB' : ''}{s.mem && !s.rss ? ' · ' + s.mem : ''}{s.since ? ' · 运行 ' + ago(s.since) : ''}</span></div>
              <em>{s.ok ? '运行中' : (STATE[s.state] || s.state)}</em>
            </div>
          ))}
        </div>
      </div>
      </div>
        </div>
      ) : null}

      {/* 硬件与网络 */}
      {tab === 'hardware' && data.hardware ? (
        <div className="hw-fit">
          <div className="sec-t">硬件与网络 <span>处理器 · 内存 · 磁盘 · 网络 · 实时探测</span></div>
          <div className="hw-grid">
            <div className="hw-card">
              <div className="hw-head">
                <div className="hw-ico cpu"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9" y="9" width="6" height="6" rx="1" /><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" /></svg></div>
                <div className="hw-title"><span>处理器 CPU</span><b>{hc.model || '未知处理器'}</b></div>
                <span className="hw-badge">{hc.logical || '—'} vCPU</span>
              </div>
              <div className="hw-chips">
                <span>{hc.arch || 'x86_64'}</span>
                {hc.vendor ? <span>{hc.vendor}</span> : null}
                {hc.hypervisor ? <span>{hc.hypervisor} 虚拟化</span> : null}
                {hv.product_name ? <span>{hv.product_name}</span> : null}
              </div>
              <div className="hw-facts">
                <div><span>核心数量</span><b>{hc.physical_cores || '—'} 物理核心 / {hc.logical || '—'} 逻辑线程</b><em>{hc.sockets || 1} 路 × {hc.cores_per_socket || '—'} 核 × {hc.threads_per_core || '—'} 线程/核</em></div>
                <div><span>主频</span><b>{mhzTxt}</b><em>当前探测频率</em></div>
                <div><span>架构</span><b className="mono">{hc.arch || '—'}</b><em>{hv.bios_vendor ? 'BIOS · ' + hv.bios_vendor : '虚拟化平台'}</em></div>
                <div><span>虚拟化平台</span><b>{hv.sys_vendor || '—'}</b><em>{hc.hypervisor || '—'}{hv.product_version ? ' · ' + hv.product_version : ''}</em></div>
              </div>
            </div>
            <div className="hw-card">
              <div className="hw-head">
                <div className="hw-ico mem"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="8" width="18" height="9" rx="1.6" /><path d="M6 17v3M10 17v3M14 17v3M18 17v3M7 11v3M11 11v3M15 11v3" /></svg></div>
                <div className="hw-title"><span>内存 Memory</span><b>{hm.manufacturer || '虚拟化内存'} · {hm.locator || 'DIMM'}</b></div>
                <span className="hw-badge mem">{hm.total_mb ? (hm.total_mb / 1024).toFixed(1) + ' GB 可用' : '—'}</span>
              </div>
              <div className="hw-chips">
                {hm.modules && hm.modules[0] ? <span>{moduleTxt}</span> : null}
                {hm.type ? <span>DMI 类型：{hm.type}</span> : null}
                {hm.ecc ? <span>{hm.ecc}</span> : null}
                {hm.count ? <span>{hm.count} 条内存模块</span> : null}
              </div>
              <div className="hw-facts">
                <div><span>DDR 代际</span><b>{ddrTxt}</b><em>{hm.ddr ? '来自 DMI 内存类型' : 'ECS 虚拟化未上报 DDR 代际'}</em></div>
                <div><span>内存频率</span><b>{speedTxt}</b><em>{hm.configured_speed && hm.configured_speed !== 'Unknown' ? '配置频率 ' + hm.configured_speed : 'DMI 未提供 SPD 频率'}</em></div>
                <div><span>容量</span><b>{hm.dmi_total_gb ? hm.dmi_total_gb + ' GB DIMM' : '—'} <small>/ 系统可用 {hm.total_mb || '—'} MB</small></b><em>{moduleTxt}{hm.rank && hm.rank !== 'Unknown' ? ' · Rank ' + hm.rank : ''}</em></div>
                <div><span>厂商 / 规格</span><b>{hm.manufacturer || '—'}</b><em>{hm.part_number && hm.part_number !== 'Not Specified' ? hm.part_number : 'Part Number 未提供'}{hm.type_detail ? ' · ' + hm.type_detail : ''}</em></div>
              </div>
            </div>
            <div className="hw-card wide">
              <div className="hw-head">
                <div className="hw-ico disk"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8" cy="12" r="1.6" /><path d="M13 9h4M13 13h4M13 16h2" /></svg></div>
                <div className="hw-title"><span>存储磁盘 Disk</span><b>{dk.model || '未检测到磁盘'}{dk.model_exposed ? '' : '（虚拟磁盘）'}</b></div>
                <span className="hw-badge disk">{dk.size || '—'}</span>
              </div>
              <div className="hw-chips">
                {dk.path ? <span className="mono">{dk.path}</span> : null}
                {dk.vendor ? <span>{dk.vendor}{dk.vendor === 'VirtIO' ? ' 0x1af4' : ''}</span> : null}
                {dk.tran ? <span>{dk.tran} 接口</span> : null}
                {dk.block_size ? <span>{dk.block_size}B 扇区</span> : null}
                {dk.serial ? <span className="mono">序列号 {dk.serial}</span> : null}
                {hd.count ? <span>{hd.count} 块磁盘</span> : null}
              </div>
              <div className="hw-facts">
                <div><span>磁盘型号</span><b>{dk.model_exposed ? dk.model : 'VirtIO Block Device'}</b><em>{dk.model_exposed ? '来自内核设备模型' : '内核 MODEL 未提供，识别为 VirtIO 虚拟磁盘；云盘具体型号未暴露'}</em></div>
                <div><span>容量</span><b>{dk.size || '—'}</b><em>根分区已用 {data.disk.usedGb} GB · 可用 {Math.max(0, +(data.disk.totalGb - data.disk.usedGb).toFixed(1))} GB</em></div>
                <div><span>分区</span><b>{dkPartTxt}</b><em>{dkParts.length} 个分区 · 根分区文件系统 XFS（已启用 prjquota）</em></div>
                <div><span>接口 / 设备标识</span><b>{dk.vendor || '—'}{dk.tran ? ' · ' + dk.tran : ''}</b><em>序列号 {dk.serial || '—'} · 块大小 {dk.block_size || '—'} B</em></div>
              </div>
            </div>
            <div className="hw-card wide">
              <div className="hw-head">
                <div className="hw-ico net"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.6 2.5 4 5.7 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.7-4-9s1.4-6.5 4-9Z" /></svg></div>
                <div className="hw-title"><span>网络 Network · {nmain.name || 'eth0'}</span><b>{ngeo.isp || '网络运营商未获取'}</b></div>
                <span className="hw-badge net">IPv4 {pubV4}</span>
              </div>
              <div className="hw-chips">
                <span className="mono">{nmain.name || 'eth0'} · {nmain.oper || 'unknown'}</span>
                {pubV4 !== '未获取' ? <span className="mono">公网 {pubV4}</span> : null}
                {privV4 !== '—' ? <span className="mono">内网 {privV4}</span> : null}
                <span className="mono">MAC {mainMac}</span>
                <span>{nv6.public ? 'IPv6 已启用' : 'IPv6 未配置公网'}</span>
              </div>
              <div className="hw-facts">
                <div><span>运营商 ISP</span><b>{ngeo.isp || '未获取'}</b><em>{ngeo.asname || 'AS 未知'}{ngeo.hosting ? ' · 数据中心/云网络' : ''}</em></div>
                <div><span>IP 归属地</span><b>{localTxt}</b><em>{ngeo.timezone || '—'} · 来源 {ngeo.source || 'ip-api.com'}</em></div>
                <div><span>公网 IPv4</span><b className="mono">{pubV4}</b><em>阿里云 EIP · 内网 {privV4}</em></div>
                <div><span>MAC 地址</span><b className="mono">{mainMac}</b><em>{nmain.name || 'eth0'} 网卡 · {nmain.oper || 'unknown'}</em></div>
                <div><span>IPv6 地址</span><b>{v6GlobalTxt}</b><em>链路本地 {v6LinkTxt}（fe80::/10，不可上网）</em></div>
                <div><span>云上网络</span><b>{nmd['region-id'] || '—'}{nmd['zone-id'] ? ' · ' + nmd['zone-id'] : ''}</b><em>{nmd['vpc-id'] || 'VPC 未获取'} · {nmd['vswitch-id'] || 'vSwitch 未获取'}</em></div>
              </div>
            </div>
          </div>
          <div className="hw-extra">
            <div className="panel hw-dmi">
              <div className="ov-head"><b>DMI / 探测原始信息</b><span>dmidecode · lscpu · 内核设备树</span></div>
              <div className="hw-dmi-grid">
                <div><span>处理器识别</span><b>{hc.model || '—'} · {hc.vendor || '—'} · {hc.arch || '—'}</b></div>
                <div><span>内存 DMI</span><b>Type {hm.type || '—'} · Type Detail {hm.type_detail || '—'} · {hm.speed || '—'} · {hm.ecc || '—'}</b></div>
                <div><span>磁盘内核信息</span><b>MODEL 未提供 · 厂商 {dk.vendor || 'VirtIO'}（0x1af4）· 序列号 {dk.serial || '—'}</b></div>
                <div><span>虚拟化平台</span><b>{hv.sys_vendor || '—'} · {hv.product_name || '—'} · {hv.product_version || '—'} · {hv.bios_vendor || '—'}</b></div>
              </div>
            </div>
            <div className="panel hw-ifaces">
              <div className="ov-head"><b>网络接口</b><span>{(nt.interfaces || []).length} 个接口</span></div>
              <div className="hw-iface-list">
                {(nt.interfaces || []).map((i) => (
                  <div className="hw-iface-row" key={i.name}>
                    <b>{i.name}</b>
                    <span>{i.ipv4 && i.ipv4.length ? i.ipv4.join(', ') : '—'}</span>
                    <code>{i.mac || '—'}</code>
                    <em>{i.oper || '—'}</em>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* 服务 */}
      {tab === 'services' ? (
        <>
      <div className="sec-t">服务 <span>{data.services.length}</span></div>
      <div className="svc-grid">
        {data.services.map((s) => <Card key={s.id} s={s} db={data.db} />)}
      </div>

      {/* 探测延迟 */}
      <div className="sec-t">探测延迟 <span>越低越好 · 绿 ≤100ms · 黄 100–300ms · 红 &gt;300ms</span></div>
      <div className="panel probe-panel">
        {data.probes.map((p) => (
          <div className="probe-row" key={p.name}>
            <span className="pn">{p.name}</span>
            <span className="pbar">
              <i style={{ width: Math.max(3, ((p.ms || 0) / maxMs) * 100) + '%' }}
                className={latClass(p.ms)} />
            </span>
            <span className={'pv ' + latClass(p.ms)}>{p.ms != null ? p.ms + ' ms' : '—'}</span>
            <span className={'pill ' + (p.code && p.code < 500 ? 'active' : 'blocked')}>{p.code || '—'}</span>
          </div>
        ))}
      </div>

      <div className="sec-t">监听端口 <span>{portEntries.length} 个</span></div>
      <div className="panel ports-panel">
        {portEntries.map((p, i) => (
          <div className="port-item" key={p.port + '-' + i}><b>:{p.port}</b><span>{p.proc}</span></div>
        ))}
        {portEntries.length === 0 ? <div className="port-empty">暂无监听端口</div> : null}
      </div>

        </>
      ) : null}

      {/* 数据库 */}
      {tab === 'database' ? (
        <>
          <div className="sec-t">数据库 <span>dsh_auth · PostgreSQL</span></div>
          <div className="cards c4 db-cards">
            <div className="card"><div className="k">数据库版本</div><div className="v sm">PostgreSQL {data.db.version || '—'}</div><div className="hint">pg_server_version</div></div>
            <div className="card"><div className="k">数据库大小</div><div className="v sm">{data.db.size || '—'}</div><div className="hint">dsh_auth 库总大小</div></div>
            <div className="card"><div className="k">活动连接</div><div className="v sm">{data.db.conns ?? '—'}<small> / 上限 {data.db.maxConns || '—'}</small></div><div className="hint">当前连到数据库的会话数（含空闲）</div></div>
            <div className="card"><div className="k">注册用户</div><div className="v sm">{data.db.users ?? '—'}</div><div className="hint">users 表账号总数</div></div>
          </div>
          <div className="db-layout">
            <div className="panel db-tables">
              <div className="ov-head"><b>数据表统计</b><span>public schema · 按占用空间排序</span></div>
              <div className="db-table">
                <div className="db-tr db-th"><span>表名</span><span>估计行数</span><span>占用空间</span></div>
                {(data.db.tables || []).map((t) => (
                  <div className="db-tr" key={t.name}><span className="mono">{t.name}</span><span>{t.rows}</span><span>{t.size}</span></div>
                ))}
                {(!data.db.tables || data.db.tables.length === 0) ? <div className="db-empty">暂无表统计</div> : null}
              </div>
            </div>
            <div className="panel db-side">
              <div className="ov-head"><b>会话与审计</b><span>账号业务数据</span></div>
              <div className="db-kv">
                <div><span>登录会话 sessions</span><b>{data.db.sessions ?? '—'}</b></div>
                <div><span>审计记录 audit</span><b>{data.db.audit ?? '—'}</b></div>
                <div><span>今日新增审计</span><b>+{data.db.auditToday ?? '—'}</b></div>
                <div><span>连接使用率</span><b>{data.db.conns != null && data.db.maxConns ? Math.round(data.db.conns / data.db.maxConns * 100) + '%' : '—'}</b></div>
              </div>
              <div className="db-divider" />
              <div className="ov-head"><b>运行与访问方式</b><span>本机 socket-only 部署</span></div>
              <div className="db-kv">
                <div><span>数据库 / 认证用户</span><b>dsh_auth / dsh</b></div>
                <div><span>连接方式</span><b>Unix Socket</b></div>
                <div><span>Socket 目录</span><b className="mono">/etc/dsh/pg-socket</b></div>
                <div><span>TCP 5432</span><b>未监听</b></div>
                <div><span>容器镜像</span><b>{(data.services.find((s) => s.id === 'postgres') || {}).image || 'postgres:16-alpine'}</b></div>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
