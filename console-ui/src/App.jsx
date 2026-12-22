// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useLocation } from 'react-router-dom';
import Home from './pages/Home.jsx';
import KeyPage from './pages/KeyPage.jsx';
import Permission from './pages/Permission.jsx';
import Instance from './pages/Instance.jsx';
import Activity from './pages/Activity.jsx';
import Sessions from './pages/Sessions.jsx';
import Devices from './pages/Devices.jsx';
import Guide from './pages/Guide.jsx';
import Onboarding from './Onboarding.jsx';

const NAV = [
  { to: '/', label: '概览', icon: 'M3 10.5 10 4l7 6.5M5 9.5V16h10V9.5', end: true },
  { to: '/permission', label: '我的权限', icon: 'M10 2.5 4 4.6v4.8c0 3.4 2.4 6 6 8 3.6-2 6-4.6 6-8V4.6L10 2.5Z' },
  { to: '/key', label: '我的 API Key', icon: 'M12.5 3a3.5 3.5 0 1 0-3.2 4.9L4 13.2V16h2.8l1.2-1.2v-1.4h1.4l1.2-1.2A3.5 3.5 0 0 0 12.5 3Z' },
  { to: '/instance', label: '我的实例', icon: 'M10 2.5 3.5 5.8v8.4L10 17.5l6.5-3.3V5.8L10 2.5Z M3.5 5.8 10 9l6.5-3.2 M10 9v8.5' },
  { to: '/devices', label: '受控设备', icon: 'M3.5 4.5h13v9.2h-13zM7.2 16.4h5.6M10 13.7v2.7' },
  { to: '/activity', label: '我的活动', icon: 'M2 10h3l2-5 3 10 2.5-6 1.5 3h4' },
  { to: '/sessions', label: '账号安全', icon: 'M6.5 9V6.5a3.5 3.5 0 1 1 7 0V9 M4.5 9h11v8h-11z' },
  { to: '/guide', label: '使用指引', icon: 'M3.2 4.2c2.2-.7 4.5-.5 6.8.7 2.3-1.2 4.6-1.4 6.8-.7v11.2c-2.2-.7-4.5-.5-6.8.7-2.3-1.2-4.6-1.4-6.8-.7V4.2Z M10 4.9v11.2' },
];

export default function App() {
  const [me, setMe] = useState(null);
  const [state, setState] = useState('loading');
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState(() => {
    try { const v = localStorage.getItem('nav-theme'); return v === 'light' || v === 'dark' ? v : 'auto'; } catch (e) { return 'auto'; }
  });
  const loc = useLocation();

  useEffect(() => {
    fetch('/_me', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((u) => { setMe(u); setState('ok'); })
      .catch(() => { location.replace('/login?next=' + encodeURIComponent('/home/dashboard/')); });
  }, []);
  useEffect(() => { setOpen(false); }, [loc.pathname]);

  useEffect(() => {
    const d = document.documentElement;
    if (theme === 'light' || theme === 'dark') d.setAttribute('data-theme', theme);
    else d.removeAttribute('data-theme');
    d.setAttribute('data-theme-mode', theme);
    d.setAttribute('data-eff', theme === 'auto' ? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme);
    try { localStorage.setItem('nav-theme', theme); } catch (e) {}
  }, [theme]);

  const eff = theme === 'auto' ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : theme;
  const cycleTheme = () => setTheme(theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto');
  const themeLabel = theme === 'auto' ? '跟随系统' : theme === 'light' ? '浅色' : '深色';

  if (state === 'loading') return <div className="center"><span className="spin" /></div>;

  return (
    <>
    <div className="shell">
      <header className="mobilebar">
        <button className="burger" onClick={() => setOpen(true)} aria-label="打开菜单">
          <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3 5.5h14M3 10h14M3 14.5h14" /></svg>
        </button>
        <span>控制台</span>
      </header>

      <aside className={'side' + (open ? ' open' : '')}>
        <div className="drawer-head">
          <button className="back" onClick={() => setOpen(false)} aria-label="返回">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12.5 4.5 7 10l5.5 5.5" /></svg>
          </button>
          <span>控制台</span>
        </div>
        <div className="brand">控制台</div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} data-tour={'nav-' + (n.to === '/' ? 'home' : n.to.replace(/^\//, ''))} className={({ isActive }) => 'nav ' + (isActive ? 'on' : '')}>
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={n.icon} /></svg>
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidefoot">
          <button className="sf-row" onClick={cycleTheme}>
            {eff === 'dark' ? (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.9 5.9 0 1 0 6.8 6.8z" /></svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="8" cy="8" r="3.1" /><path d="M8 1.1v1.7M8 13.2v1.7M1.1 8h1.7M13.2 8h1.7M3.2 3.2l1.2 1.2M11.6 11.6l1.2 1.2M12.8 3.2l-1.2 1.2M4.4 11.6l-1.2 1.2" /></svg>
            )}
            <span>主题</span><em>{themeLabel}</em>
          </button>
          {me.role === 'admin' && (
            <a className="sf-row" href="/admin/">
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 2.5 4 4.6v4.8c0 3.4 2.4 6 6 8 3.6-2 6-4.6 6-8V4.6L10 2.5Z"/><path d="M7.5 10l1.8 1.8 3.2-3.4"/></svg>
              <span>系统后台</span>
            </a>
          )}
          <a className="sf-row" href="/">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M2.8 7.2 8 3l5.2 4.2" /><path d="M4.4 6.4v6.2h7.2V6.4" /></svg>
            <span>返回导航</span>
          </a>
          <a className="sf-row" href="/logout">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2.8H3.2v10.4H6" /><path d="M9.6 5.4 12.2 8l-2.6 2.6" /><path d="M12 8H6.4" /></svg>
            <span>退出登录</span>
          </a>
          <div className="sf-user" title={me.email}>
            <span className="ava"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="8" cy="5.6" r="2.6" /><path d="M3.2 13.2c.6-2.3 2.5-3.6 4.8-3.6s4.2 1.3 4.8 3.6" /></svg></span>
            <div className="uinfo"><span className="u1">{me.email}</span><span className="u2">{me.role === 'admin' ? '管理员' : '用户'}</span></div>
          </div>
        </div>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <main className="main">
        <Routes>
          <Route path="/" element={<Home me={me} />} />
          <Route path="/permission" element={<Permission me={me} />} />
          <Route path="/key" element={<KeyPage me={me} />} />
          <Route path="/instance" element={<Instance me={me} />} />
          <Route path="/devices" element={<Devices me={me} />} />
          <Route path="/activity" element={<Activity me={me} />} />
          <Route path="/sessions" element={<Sessions me={me} />} />
          <Route path="/guide" element={<Guide me={me} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
    <Onboarding me={me} />
    </>
  );
}
