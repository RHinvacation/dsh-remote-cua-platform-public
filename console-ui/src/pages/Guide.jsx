// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { startTour, RELEASE_LABEL, RELEASE_HIGHLIGHTS } from '../tour.js';

const DSH_URL = 'https://dsh.your-domain.example/';

const TABS = [
  ['start', '快速开始'],
  ['account', '账号与权限'],
  ['key', 'API Key'],
  ['instance', '我的实例'],
  ['devices', '受控设备教程'],
  ['activity', '活动与安全'],
  ['services', '全站服务'],
  ['faq', '常见问题'],
];

const TOPICS = [
  ['account', '账号与权限', '登录、注册审批、DSH 授权申请与等级'],
  ['key', 'API Key 与模型服务', '保存、切换、删除 Key 与共享 Key 安全'],
  ['instance', '我的实例', '运行状态、空闲回收与实例重启'],
  ['devices', '受控设备教程', '配对 Bridge、远程操作、遥测记录与管理动作'],
  ['activity', '活动与安全', '操作记录、登录会话管理'],
  ['services', '全站服务地图', '导航页、DSH 工作台、控制台'],
  ['faq', '常见问题', '授权、Key、离线与 X11 等排查'],
];

const QUICK_STEPS = [
  {
    title: '登录并开通权限',
    desc: '邮箱验证码登录；新账号需管理员审批。进入「我的权限」申请 DSH 访问授权，审批通过后自动准备实例。',
    to: '/permission', link: '去我的权限',
  },
  {
    title: '配置模型 Key',
    desc: '在「我的 API Key」粘贴并保存自己的 DeepSeek API Key；获得共享授权的用户也可按页面提示切换站长共享 Key。',
    to: '/key', link: '配置 API Key',
  },
  {
    title: '进入 DSH',
    desc: '从概览或「我的实例」进入 DSH 工作台。普通用户实例空闲 60 分钟会自动停止，下次访问自动启动。',
    href: DSH_URL, link: '打开 DSH',
  },
  {
    title: '配对受控设备',
    desc: '在「受控设备」添加电脑，选择 Windows 10/11 或 Linux X11，把一次性配对凭证写入该电脑的 Bridge 并启动。',
    to: '/devices', link: '添加受控设备',
  },
  {
    title: '验证并开始使用',
    desc: '回到「受控设备」确认设备在线且为「当前使用」；在设备详情查看遥测和使用记录，随后在 DSH 中让智能体操作这台电脑。',
    to: '/devices', link: '查看我的电脑',
  },
];

function Callout({ kind = 'info', title = '提示', children }) {
  return (
    <div className={'gd-callout ' + kind}>
      <b>{title}</b>
      <span>{children}</span>
    </div>
  );
}

function Section({ num, title, desc, children }) {
  return (
    <section className="gd-sec">
      <div className="gd-sec-head">
        <span className="gd-num">{num}</span>
        <h2>{title}</h2>
      </div>
      {desc ? <p className="gd-sec-desc">{desc}</p> : null}
      {children}
    </section>
  );
}

const DEVICE_CONFIG = `{
  "gateway": "wss://dsh.your-domain.example/device-gw",
  "device": "my-ubuntu",
  "token": "粘贴弹窗中生成的 token（只显示一次）"
}`;

const LINUX_DEPS = `sudo apt update
sudo apt install -y nodejs xdotool x11-utils xvfb openbox xterm ffmpeg wmctrl
# 查看当前桌面会话类型：x11 可以直接使用；wayland 需要额外提供 X11 会话
echo $XDG_SESSION_TYPE`;

export default function Guide() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const active = TABS.some(([id]) => id === rawTab) ? rawTab : 'start';

  useEffect(() => {
    const hash = decodeURIComponent((window.location.hash || '').replace(/^#/, ''));
    if (!rawTab && TABS.some(([id]) => id === hash)) {
      const next = new URLSearchParams(searchParams);
      next.set('tab', hash);
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectTab = (id) => {
    const next = new URLSearchParams(searchParams);
    if (id === 'start') next.delete('tab'); else next.set('tab', id);
    setSearchParams(next);
    if (typeof window !== 'undefined' && window.scrollTo) window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="cx gd">
      <div className="page-head">
        <div className="gd-eyebrow">帮助中心 · 使用指引</div>
        <h1>使用指引</h1>
        <p>从登录、权限开通到受控设备配对，按主题快速了解整个网站的全部服务。</p>
      </div>

      <div className="gd-tabs" role="tablist" aria-label="使用指引主题">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={'gd-tab-' + id}
            aria-selected={active === id}
            aria-controls={'gd-panel-' + id}
            tabIndex={active === id ? 0 : -1}
            className={'gd-tab' + (active === id ? ' on' : '')}
            onClick={() => selectTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {active === 'start' && (
        <div className="gd-panel" role="tabpanel" id="gd-panel-start" aria-labelledby="gd-tab-start">
      <div className="gd-hero">
        <div className="gd-hero-head">
          <div>
            <h2>第一次使用？按这 5 步开始</h2>
            <p>整个过程都在控制台里完成，不需要记忆复杂配置。</p>
          </div>
          <a className="cx-btn primary sm" href={DSH_URL} target="_blank" rel="noopener noreferrer">进入 DSH</a>
        </div>
        <div className="gd-steps">
          {QUICK_STEPS.map((s, i) => (
            <div className="gd-step" key={s.title}>
              <span className="gd-step-n">{i + 1}</span>
              <b>{s.title}</b>
              <p>{s.desc}</p>
              {s.to ? <Link className="gd-step-link" to={s.to}>{s.link} →</Link> : <a className="gd-step-link" href={s.href} target="_blank" rel="noopener noreferrer">{s.link} ↗</a>}
            </div>
          ))}
        </div>
      </div>

          <div className="gd-tour-grid">
            <div className="gd-tour-card" data-tour="guide-tour-card">
              <div className="gd-tour-copy">
                <span className="gd-tour-tag">新手教程</span>
                <b>第一次使用控制台？</b>
                <p>用几步快速认识权限、API Key、实例、受控设备和使用指引；完成后不会自动重复弹出，也可以在这里随时重看。</p>
              </div>
              <button type="button" className="cx-btn sm" onClick={() => startTour('welcome')}>重新观看新手教程</button>
            </div>
            <div className="gd-tour-card">
              <div className="gd-tour-copy">
                <span className="gd-tour-tag new">新功能 · {RELEASE_LABEL}</span>
                <b>本次更新了什么</b>
                <p>{RELEASE_HIGHLIGHTS.join('、')}。</p>
              </div>
              <button type="button" className="cx-btn sm" onClick={() => startTour('whatsnew')}>查看新功能速览</button>
            </div>
          </div>

          <div className="gd-topics-title">按主题查看</div>
          <div className="gd-topics">
            {TOPICS.map(([id, title, desc]) => (
              <button key={id} type="button" className="gd-topic" onClick={() => selectTab(id)}>
                <b>{title}</b>
                <span>{desc}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {active !== 'start' && (
        <div className="gd-panel" role="tabpanel" id={'gd-panel-' + active} aria-labelledby={'gd-tab-' + active}>


      {active === 'account' && (<Section num="01" title="账号与权限" desc="先有账号，再有访问权限；两者分开管理。">
        <div className="gd-card">
          <h3>登录与注册</h3>
          <ul className="gd-list">
            <li>本站使用<strong>邮箱验证码登录</strong>，不需要单独密码。打开登录页输入邮箱，获取并填写验证码即可。</li>
            <li>还没有账号时点击「申请注册」提交申请；管理员审核通过后，账号即可登录。</li>
            <li>登录后默认进入<strong>控制台</strong>；顶部/侧栏的「返回导航」可回到站点导航页。</li>
          </ul>
        </div>
        <div className="gd-grid2">
          <div className="gd-card">
            <h3>我的权限</h3>
            <p>这里显示你的 DSH 访问授权：访问等级、是否有效、到期时间、总次数、已用次数、剩余次数、授权人以及申请记录。</p>
            <ul className="gd-list">
              <li><strong>还没有权限 / 次数用完：</strong>在「我的权限」填写用途（至少 2 个字、最多 500 字）提交申请，等待管理员审批。</li>
              <li><strong>待审批：</strong>页面会显示申请进度；审批结果会出现在申请记录中，DSH 内的申请弹窗也会自动更新。</li>
              <li><strong>已授权：</strong>可直接进入 DSH；到期或次数耗尽后需要重新申请。</li>
            </ul>
            <div className="gd-actions"><Link className="cx-btn sm" to="/permission">打开我的权限</Link></div>
          </div>
          <div className="gd-card">
            <h3>等级与次数</h3>
            <ul className="gd-list">
              <li>不同访问等级（L1 / L2 / L3）对应不同的沙箱权限与资源配额，具体以「我的权限」里的等级说明为准。</li>
              <li>普通用户每次向 DSH 发送一条对话会按规则计入使用次数（以实际授权显示为准）；没有有效授权时无法发送消息。</li>
              <li>授权到期或次数用完后，重新提交申请即可；审批通过后会恢复可用权限。</li>
            </ul>
            <Callout kind="tip" title="建议">首次使用请先完成「我的权限」申请，再去配置 API Key 或配对设备。</Callout>
          </div>
        </div>
      </Section>)}

      {active === 'key' && (<Section num="02" title="我的 API Key 与模型服务" desc="DSH 调用 DeepSeek 模型需要有效的 API Key；Key 只注入到你自己的实例。">
        <div className="gd-grid2">
          <div className="gd-card">
            <h3>准备自己的 API Key</h3>
            <ol className="gd-flow gd-flow-compact">
              <li>登录 <a className="cx-link" href="https://platform.deepseek.com/" target="_blank" rel="noopener noreferrer">DeepSeek 开放平台</a>。</li>
              <li>在左侧进入 API keys，点击「创建 API key」。</li>
              <li>复制以 <code>sk-</code> 开头的完整字符串。</li>
              <li>回到控制台「我的 API Key」，粘贴后保存。</li>
            </ol>
            <Callout kind="tip" title="安全">Key 会以 AES-256-GCM 加密保存在本站，页面不会回显完整明文。不要发给他人，也不要写进公开代码或截图。</Callout>
          </div>
          <div className="gd-card">
            <h3>密钥来源、切换与删除</h3>
            <ul className="gd-list">
              <li><strong>我的 Key：</strong>普通用户默认使用自己保存的 Key，用于自己的 DSH 实例。</li>
              <li><strong>站长共享 Key：</strong>只有获得「允许使用站长 Key」授权且站长已配置共享 Key 时可用，可在本页或 DSH 的模型设置中切换。</li>
              <li><strong>切换会重启 DSH：</strong>保存、删除或切换 Key 后实例会自动重启（约 10–20 秒），当前 DSH 页面会短暂断开，刷新即可恢复；控制台不受影响。</li>
              <li><strong>删除：</strong>只移除本站保存的副本。要让一把 Key 彻底失效，请到 DeepSeek 开放平台吊销它。</li>
            </ul>
            <div className="gd-actions"><Link className="cx-btn sm" to="/key">管理 API Key</Link></div>
          </div>
        </div>
      </Section>)}

      {active === 'instance' && (<Section num="03" title="我的实例（DSH 运行环境）" desc="每个人拥有自己的 DSH 运行环境。">
        <div className="gd-card">
          <ul className="gd-list">
            <li><strong>查看状态：</strong>「我的实例」显示运行状态、内存占用、本次启动时间、空闲回收倒计时；页面每 5 秒自动刷新。</li>
            <li><strong>进入 DSH：</strong>从「概览」「我的实例」或「我的权限」点击进入 DSH，打开你的专属工作台。</li>
            <li><strong>空闲回收：</strong>普通用户实例空闲 60 分钟会自动停止以释放资源，下次访问 DSH 时自动启动（约 20–30 秒）。</li>
            <li><strong>重启实例：</strong>会中断正在进行的对话与任务，重启完成后状态会自动刷新。保存或删除 Key、切换当前受控设备也可能触发实例重启。</li>
            <li><strong>还没有实例：</strong>通常表示还没有有效的 DSH 授权，请先到「我的权限」申请。</li>
          </ul>
          <div className="gd-actions"><Link className="cx-btn sm" to="/instance">查看我的实例</Link><a className="cx-btn primary sm" href={DSH_URL} target="_blank" rel="noopener noreferrer">进入 DSH</a></div>
        </div>
      </Section>)}

      {active === 'devices' && (<Section num="04" title="受控设备教程：让 DSH 远程操作你的电脑" desc="受控设备是运行了 Bridge 的 Windows 或 Linux（X11）电脑；DSH 智能体可以通过它截图、移动鼠标、键盘输入和启动应用。">
        <div className="gd-card">
          <h3>先了解它怎么工作</h3>
          <ul className="gd-list">
            <li><strong>Bridge 运行在被控电脑上：</strong>使用配对凭证<strong>主动连接</strong>云端网关（加密 WebSocket），不需要公网 IP、路由器端口映射或修改防火墙入站规则；只需允许这台电脑访问外网 443 端口。</li>
            <li><strong>云端只负责转发：</strong>网关不保存明文 token，只保存哈希和 root-only 密钥库；Bridge 不包含模型 Key，也不需要安装完整 DSH。</li>
            <li><strong>同一时间只有一台「当前使用」设备接收远程 CUA 任务：</strong>一个账号可配对多台电脑，其他设备作为备用；切换当前设备会重启你的 DSH 实例。</li>
            <li><strong>支持的系统：</strong>Windows 10 / 11，以及 Linux 的 X11 桌面。Linux 默认的 Wayland 会话目前不受支持（见下方 Linux 说明）。</li>
          </ul>
          <div className="gd-tags"><span className="gd-tag">Windows 10/11</span><span className="gd-tag">Linux X11</span><span className="gd-tag">主动外连，无需公网 IP</span><span className="gd-tag">一次性配对凭证</span></div>
        </div>

        <div className="gd-card gd-dev-guide">
          <h3>配对一台电脑：5 步完成</h3>
          <ol className="gd-flow">
            <li>
              <b>添加受控设备。</b> 打开「受控设备」→ 点击「添加受控设备」。填写<strong>设备 ID</strong>（2–48 位字母、数字、点、下划线或短横线，例如 <code>my-win</code> 或 <code>office-ubuntu</code>；创建后不可修改），再选择<strong>电脑类型</strong>（Windows 10/11 或 Linux X11），点击「生成配对凭证」。新设备会自动设为当前使用电脑。
            </li>
            <li>
              <b>保存一次性配对凭证。</b> 弹窗会显示 <code>bridge.json</code> 内容，包含 <code>gateway</code>、<code>device</code>、<code>token</code> 三个字段。点击「复制配置」或手动复制。token <strong>只显示这一次</strong>，关闭弹窗后无法再次查看；如果不慎泄露，请到设备详情点击「重新配对」让旧凭证立即失效。
              <pre className="gd-code">{DEVICE_CONFIG}</pre>
            </li>
            <li>
              <b>把配置写入被控电脑的 Bridge，并启动 Bridge。</b>
              <ul className="gd-list gd-list-tight">
                <li><strong>Windows：</strong>把上面 JSON 保存到 Windows 电脑的 DSH-CUA 目录下的 <code>bridge.json</code>（覆盖原配置），重新运行 <code>start-bridge.cmd</code> 或重启你的 Bridge。</li>
                <li><strong>Linux：</strong>保存为 <code>~/.config/dsh-cua-linux/bridge.json</code> 并设置权限 <code>chmod 600</code>；重新启动 <code>dsh-cua-linux-bridge</code> 服务，或在安装目录运行 <code>node linux-bridge.mjs --config ~/.config/dsh-cua-linux/bridge.json</code>。Bridge 日志出现 connected 即表示连上云端。</li>
              </ul>
              <details className="gd-details">
                <summary>Linux 环境准备与 Wayland 说明</summary>
                <p>Linux Bridge 依赖 Node.js 与 X11 工具（xdotool、x11-utils、屏幕截图用 ffmpeg 等）。如果使用虚拟 X11 桌面，还需要 Xvfb、openbox、xterm、wmctrl。参考命令：</p>
                <pre className="gd-code">{LINUX_DEPS}</pre>
                <p>如果 <code>echo $XDG_SESSION_TYPE</code> 输出 <code>wayland</code>，当前会话无法直接供 Bridge 截图和输入：请登录时选择 Xorg/X11 会话，或在电脑上准备一个独立的 X11 桌面（例如 Xvfb :99），并在 <code>bridge.json</code> 中补充 <code>helper</code>、<code>display</code>、<code>xauthority</code> 后重启 Bridge。</p>
              </details>
            </li>
            <li>
              <b>回到控制台确认上线。</b> 设备列表每 5 秒自动刷新。配对成功后，这台电脑会从「离线」变成「在线」，并显示当前使用、平台、IP 与归属地、系统版本。打开「详情与记录」的<strong>设备信息</strong>，还能看到 MAC 地址、主机名、系统架构、Bridge 版本、配对时间、最近上下线、最近远程任务、累计远程任务与凭证标识。
            </li>
            <li>
              <b>开始远程使用。</b> 确保设备是绿色「在线」并且标记为「当前使用」，然后进入 DSH 发出任务。DSH 中的智能体会通过在线 Bridge 完成截图、鼠标移动、键盘输入、启动应用等远程 CUA 操作；每次远程任务都会计入设备的累计远程任务，并出现在「使用记录」中。
            </li>
          </ol>
        </div>

        <div className="gd-grid2">
          <div className="gd-card">
            <h3>设备管理动作（在「详情与记录」顶部）</h3>
            <div className="gd-table-wrap">
              <table className="gd-table">
                <thead><tr><th>操作</th><th>作用与影响</th></tr></thead>
                <tbody>
                  <tr><td>设为当前</td><td>让远程 CUA 改连这台电脑；其他设备保留为备用。会重启你的 DSH 实例。</td></tr>
                  <tr><td>重新配对</td><td>生成新 token，旧凭证立即失效；需要把新配置写入电脑并重启 Bridge。</td></tr>
                  <tr><td>撤销访问</td><td>立即断开并拒绝重连，账号端配对配置保留；之后可在同一位置「恢复访问」。</td></tr>
                  <tr><td>恢复访问</td><td>仅对已撤销设备可用；恢复后原凭证可重新连接（若未重新配对）。</td></tr>
                  <tr><td>删除</td><td>解除账号绑定、撤销旧凭证并清除账号端配置；再次使用需要重新配对。</td></tr>
                </tbody>
              </table>
            </div>
          </div>
          <div className="gd-card">
            <h3>安全与使用建议</h3>
            <ul className="gd-list">
              <li>配对 token 只应写入 Bridge 配置文件，<strong>不要发到聊天、工单、截图或公开仓库</strong>。</li>
              <li>电脑离线或已撤销访问时不会接收任何控制任务；如果设备丢失或凭证泄露，先在控制台撤销或重新配对。</li>
              <li>只把「当前使用」切换到你信任且正在运行的电脑；切换会让 DSH 实例重启并短暂断线。</li>
              <li>设备详情里的 IP 是 Bridge 连到云端时网关看到的出口 IP，归属地由 IP 库解析；MAC、系统版本、主机名由 Bridge 上线时主动上报，离线或未上报时显示「未上报」。</li>
              <li>如果设备一直离线：确认电脑联网、Bridge 进程/服务在运行、token 未被重新配对或撤销，并检查能否访问云端域名的 443 端口（WSS）。</li>
            </ul>
            <div className="gd-actions"><Link className="cx-btn primary sm" to="/devices">去受控设备</Link></div>
          </div>
        </div>
      </Section>)}

      {active === 'activity' && (<Section num="05" title="我的活动与账号安全" desc="随时查看自己的操作轨迹，并管理登录会话。">
        <div className="gd-grid2">
          <div className="gd-card">
            <h3>我的活动</h3>
            <ul className="gd-list">
              <li>记录登录、访问 DSH、权限/Key 变更、实例重启、受控设备添加/上线/远程任务等操作。</li>
              <li>支持按关键词搜索；每条记录可点击查看事件详情，包括时间、动作、说明、IP 归属地、设备与 User-Agent。</li>
              <li>列表分页显示。</li>
            </ul>
            <div className="gd-actions"><Link className="cx-btn sm" to="/activity">查看我的活动</Link></div>
          </div>
          <div className="gd-card">
            <h3>账号安全</h3>
            <ul className="gd-list">
              <li>查看所有有效登录会话：当前设备、其他设备、IP 归属地、登录时间、最近活跃、会话到期时间与 UA。</li>
              <li>发现陌生登录可一键「退出其他所有设备」，让其他会话立即失效；当前会话保留。</li>
              <li>在公共电脑使用后请退出登录，不要共享验证码或登录会话。</li>
            </ul>
            <div className="gd-actions"><Link className="cx-btn sm" to="/sessions">管理登录会话</Link></div>
          </div>
        </div>
      </Section>)}

      {active === 'services' && (<Section num="06" title="全站服务地图" desc="除了控制台，本站还有导航页与 DSH 工作台。">
        <div className="gd-grid2 gd-grid-services">
          <div className="gd-card">
            <h3>导航页（站点首页）</h3>
            <p>汇集常用网站、AI 平台、云与主机、开发工具、学习资源、通讯与影音娱乐等入口；「我的站点」包含个人主页、SkyTuneMusic、DS Chat Demo、NVIDIA F**k U 等。适合作为浏览器主页使用。</p>
            <div className="gd-actions"><a className="cx-btn sm" href="/">打开导航页</a></div>
          </div>
          <div className="gd-card">
            <h3>DSH 工作台</h3>
            <ul className="gd-list">
              <li>属于你的 AI 工作区：对话、工作区文件、插件、插件市场、自动化任务、代码评审等。</li>
              <li>侧栏底部「我的用量」显示授权剩余次数、已用次数、密钥来源；无授权/次数用完时会弹出申请窗口，提交后管理员审批通过会自动更新。</li>
              <li>访问入口：<a className="cx-link" href={DSH_URL} target="_blank" rel="noopener noreferrer">dsh.your-domain.example</a>。访问前请确保有有效授权并配置了 API Key。</li>
            </ul>
          </div>
          <div className="gd-card">
            <h3>控制台（当前页面）</h3>
            <p>你的个人服务中心：概览、我的权限、我的 API Key、我的实例、受控设备、我的活动、账号安全，以及本页使用指引。顶部栏/移动端左上角菜单可展开侧栏；左下角「主题」可切换跟随系统 / 浅色 / 深色。</p>
          </div>
        </div>
      </Section>)}


      {active === 'faq' && (<Section num="07" title="常见问题与排查" desc="遇到问题时，先对照下面几条。">
        <details className="gd-faq"><summary>登录后看不到 DSH 入口，或提示「暂无有效的 DSH 访问授权」？</summary><p>普通用户需要有效的 DSH 授权。打开「我的权限」提交申请并等待管理员审批；如果已有授权但次数用完或已过期，也需要重新申请。审批通过后刷新 DSH 页面或等待弹窗自动更新。</p></details>
        <details className="gd-faq"><summary>为什么保存或切换 API Key 后 DSH 短暂打不开？</summary><p>刷新 Key 配置需要重启你的 DSH 实例，通常需要 10–20 秒；重启期间页面会短暂断开，完成后刷新即可恢复。切换当前受控设备也会触发实例重启。</p></details>
        <details className="gd-faq"><summary>受控设备显示「已配对」但一直「离线」？</summary><p>检查这台电脑上的 Bridge 是否在运行、是否使用了最新配对配置、网络能否访问外网 443 端口（WSS 网关）。如果执行过「重新配对」或「删除」，旧配置会失效，需要把新配置写入并重启 Bridge。</p></details>
        <details className="gd-faq"><summary>设备明明在线，DSH 却不操作它？</summary><p>同一时间只有标记为「当前使用」并且已启用的在线设备会接收远程 CUA 任务。打开该设备的「详情与记录」，确认是「当前使用」；如果是备用设备，点击「设为当前」等待实例重启完成。</p></details>
        <details className="gd-faq"><summary>Linux 设备在线，但远程截图/输入失败？</summary><p>Linux Bridge 目前只支持 X11 桌面。运行 <code>echo $XDG_SESSION_TYPE</code> 检查：如果输出 wayland，请改用 Xorg 会话，或在被控电脑上运行独立 X11 虚拟桌面（如 Xvfb :99），并安装 xdotool、x11-utils、ffmpeg 等依赖；在 bridge.json 中配置正确的 display/xauthority 后重启 Bridge。</p></details>
        <details className="gd-faq"><summary>重新配对、撤销访问和删除有什么区别？</summary><p>「重新配对」换新 token 并立即让旧 token 失效；「撤销访问」立即断开设备但保留配对配置，可以恢复；「删除」解除绑定并清除账号端配置，需要重新走添加设备流程。</p></details>
        <details className="gd-faq"><summary>页面数据没有更新？</summary><p>「受控设备」和「我的实例」每 5 秒自动刷新；请稍等几秒，或按 Ctrl+F5 强制刷新页面。切换主题在左下角「主题」按钮，循环切换跟随系统 / 浅色 / 深色。</p></details>
      </Section>)}

        </div>
      )}

      <p className="gd-footnote">本指引随功能更新而调整。控制台内每个页面也保留了与当前操作相关的简短说明；遇到本页未覆盖的问题，请联系站点管理员。</p>
    </div>
  );
}
