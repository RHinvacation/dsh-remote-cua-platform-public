// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
import Overview from './pages/Overview.jsx';
import Users from './pages/Users.jsx';
import Logs from './pages/Logs.jsx';
import Services from './pages/Services.jsx';
import ServerLog from './pages/ServerLog.jsx';
import Grants from './pages/Grants.jsx';
import SystemKey from './pages/SystemKey.jsx';
import ConsoleConfig from './pages/ConsoleConfig.jsx';
import Resources from './pages/Resources.jsx';

const NAV = [
  { to: '/', label: '概览', icon: 'overview', end: true },
  { to: '/users', label: '系统用户管理', icon: 'users' },
  { to: '/grants', label: '访问与治理', icon: 'key' },
  { to: '/system-key', label: '系统主 Key', icon: 'syskey' },
  { to: '/console-config', label: '控制台配置', icon: 'console' },
  { to: '/logs', label: '操作日志', icon: 'logs' },
  { to: '/resources', label: '资源调度', icon: 'pulse' },
  { to: '/services', label: '服务监控', icon: 'pulse' },
  { to: '/serverlog', label: '服务器日志', icon: 'term' },
];

const PATHS = {
  overview: 'M3 10.5 10 4l7 6.5M5 9.5V16h10V9.5',
  users: 'M7.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm6 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM2.5 16c0-2.5 2.2-4 5-4s5 1.5 5 4M12 12.3c2.3.2 4 1.5 4 3.7',
  logs: 'M4 4.5h12M4 9h12M4 13.5h8',
  pulse: 'M2 10h3l2-5 3 10 2.5-6 1.5 3h4',
  term: 'M3.5 5l4 5-4 5M10.5 15h6',
  key: 'M12.5 3a3.5 3.5 0 1 0-3.2 4.9L4 13.2V16h2.8l1.2-1.2v-1.4h1.4l1.2-1.2A3.5 3.5 0 0 0 12.5 3Z',
  syskey: 'M10 2.5 4 4.6v4.8c0 3.4 2.4 6 6 8 3.6-2 6-4.6 6-8V4.6L10 2.5Z',
  shield: 'M10 2.5 4 4.6v4.8c0 3.4 2.4 6 6 8 3.6-2 6-4.6 6-8V4.6L10 2.5Zm-2.2 7.2 1.6 1.6 3-3.2',
  device: 'M3.5 4.5h13v9.2h-13zM7.2 16.4h5.6M10 13.7v2.7',
  console: 'M3 4.5h14v9H3zM7 16.5h6M10 13.5v3',
};

function Icon({ name }) {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export default function App() {
  const [me, setMe] = useState(null);
  const [state, setState] = useState('loading');
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState(() => {
    try {
      const v = localStorage.getItem('nav-theme');
      return v === 'light' || v === 'dark' ? v : 'auto';
    } catch (e) { return 'auto'; }
  });
  const loc = useLocation();

  useEffect(() => {
    fetch('/_me', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((u) => {
        if (u.role !== 'admin') { setState('denied'); return; }
        setMe(u); setState('ok');
      })
      .catch(() => setState('denied'));
  }, []);

  useEffect(() => { setOpen(false); }, [loc.pathname]);


  // 系统明暗（用于「跟随系统」时的图标）
  const [sysDark, setSysDark] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches : false);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = (e) => setSysDark(e.matches);
    mq.addEventListener ? mq.addEventListener('change', on) : mq.addListener(on);
    return () => {
      mq.removeEventListener ? mq.removeEventListener('change', on) : mq.removeListener(on);
    };
  }, []);

  // 实际生效的明暗：跟随系统时取系统值
  const eff = theme === 'auto' ? (sysDark ? 'dark' : 'light') : theme;

  const cycleTheme = () => setTheme(
    theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto');
  const themeLabel = theme === 'auto' ? '跟随系统' : theme === 'light' ? '浅色' : '深色';

  // 主题：与导航页共用 nav-theme
  useEffect(() => {
    const d = document.documentElement;
    if (theme === 'light' || theme === 'dark') d.setAttribute('data-theme', theme);
    else d.removeAttribute('data-theme');
    d.setAttribute('data-theme-mode', theme);
    d.setAttribute('data-eff', theme === 'auto'
      ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : theme);
    try { localStorage.setItem('nav-theme', theme); } catch (e) {}
  }, [theme]);

  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== 'nav-theme') return;
      const v = e.newValue;
      setTheme(v === 'light' || v === 'dark' ? v : 'auto');
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // 菜单打开时锁滚动
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  if (state === 'loading') return <div className="center"><span className="spin" /></div>;
  if (state === 'denied') {
    return (
      <div className="center">
        <div className="gate">
          <h1>需要管理员权限</h1>
          <p>请使用站长邮箱登录后访问。</p>
          <a className="btn" href="/login">去登录</a>
        </div>
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="mobilebar">
        <button className="burger" onClick={() => setOpen(true)} aria-label="打开菜单">
          <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.7" strokeLinecap="round"><path d="M3 5.5h14M3 10h14M3 14.5h14" /></svg>
        </button>
        <span>系统后台</span>
      </header>

      <aside className={'side' + (open ? ' open' : '')}>
        <div className="drawer-head">
          <button className="back" onClick={() => setOpen(false)} aria-label="返回">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"
              strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12.5 4.5 7 10l5.5 5.5" />
            </svg>
          </button>
          <span>系统后台</span>
        </div>

        <div className="brand">系统后台</div>

        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}
              className={({ isActive }) => 'nav ' + (isActive ? 'on' : '')}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidefoot">
          <button className="sf-row" onClick={cycleTheme}>
            {eff === 'dark' ? (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.9 5.9 0 1 0 6.8 6.8z" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.5" strokeLinecap="round">
                <circle cx="8" cy="8" r="3.1" />
                <path d="M8 1.1v1.7M8 13.2v1.7M1.1 8h1.7M13.2 8h1.7M3.2 3.2l1.2 1.2M11.6 11.6l1.2 1.2M12.8 3.2l-1.2 1.2M4.4 11.6l-1.2 1.2" />
              </svg>
            )}
            <span>主题</span>
            <em>{themeLabel}</em>
          </button>

          <a className="sf-row" href="/home/dashboard/">
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5 4 4.6v4.8c0 3.4 2.4 6 6 8 3.6-2 6-4.6 6-8V4.6L10 2.5Z"/><path d="M7.5 10l1.8 1.8 3.2-3.4"/></svg>
            <span>我的控制台</span>
          </a>
          <a className="sf-row" href="/">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2.8 7.2 8 3l5.2 4.2" />
              <path d="M4.4 6.4v6.2h7.2V6.4" />
            </svg>
            <span>返回导航</span>
          </a>

          <a className="sf-row" href="/logout">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor"
              strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2.8H3.2v10.4H6" />
              <path d="M9.6 5.4 12.2 8l-2.6 2.6" />
              <path d="M12 8H6.4" />
            </svg>
            <span>退出登录</span>
          </a>

          <div className="sf-user tip" data-tip={me.email}>
            <span className="ava">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor"
                strokeWidth="1.5" strokeLinecap="round">
                <circle cx="8" cy="5.6" r="2.6" />
                <path d="M3.2 13.2c.6-2.3 2.5-3.6 4.8-3.6s4.2 1.3 4.8 3.6" />
              </svg>
            </span>
            <div className="uinfo">
              <span className="u1">{me.email}</span>
              <span className="u2">{me.role === 'admin' ? '管理员' : '用户'}</span>
            </div>
          </div>
        </div>
      </aside>

      {open && <div className="scrim" onClick={() => setOpen(false)} />}

      <main className={"main" + ((loc.pathname === '/resources' || loc.pathname === '/services') ? ' main-res-wide' : '')}>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/users" element={<Users />} />
          <Route path="/logs" element={<Logs />} />
          <Route path="/resources" element={<Resources />} />
          <Route path="/services" element={<Services />} />
          <Route path="/serverlog" element={<ServerLog />} />
          <Route path="/grants" element={<Grants />} />
          <Route path="/devices" element={<Navigate to="/grants" replace />} />
          <Route path="/governance" element={<Navigate to="/grants?tab=governance" replace />} />
          <Route path="/system-key" element={<SystemKey />} />
          <Route path="/console-config" element={<ConsoleConfig />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
