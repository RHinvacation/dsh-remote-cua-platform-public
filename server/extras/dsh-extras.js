// SPDX-License-Identifier: LicenseRef-MITNC-1.0
/* DSH extras —— 侧栏用量/密钥来源卡片 + 次数用完申请对话框
 * 由 dsh-auth 提供，nginx 在 DSH 页面 </body> 前注入 <script src="/dsh-extras.js" defer>。
 * 数据来自同源 /auth-api/my/dsh-status；申请提交到 /auth-api/grant/request。
 */
(function () {
  'use strict';
  if (window.__dxwDshExtrasReady) return;
  window.__dxwDshExtrasReady = true;

  var STATUS_URL = '/auth-api/my/dsh-status';
  var REQUEST_URL = '/auth-api/grant/request';

  var state = {
    status: null,
    error: '',
    loading: false,
    collapsed: false,
    renderKey: '',
    dialogOpen: false,
    dialogStage: '',
    pending: null,
    successGrant: null,
    rejected: null,
    draft: '',
    pollTimer: null,
    lastFocus: null
  };

  var modalRoot = null;

  var ICON_WARN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5"/><circle cx="12" cy="16.2" r=".7" fill="currentColor" stroke="none"/></svg>';
  var ICON_OK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12.2 2.7 2.8L16 9.5"/></svg>';
  var ICON_BAD = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/></svg>';
  var ICON_WAIT = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>';

  function injectCss() {
    if (document.getElementById('dxw-extras-css') || document.querySelector('link[href="/dsh-extras.css"]')) return;
    var l = document.createElement('link');
    l.id = 'dxw-extras-css';
    l.rel = 'stylesheet';
    l.href = '/dsh-extras.css';
    (document.head || document.documentElement).appendChild(l);
  }
  injectCss();

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function isDark() {
    try {
      var bg = getComputedStyle(document.body).backgroundColor || '';
      var m = bg.match(/\d+(\.\d+)?/g);
      if (m && m.length >= 3) {
        var r = Number(m[0]), g = Number(m[1]), b = Number(m[2]);
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 128;
      }
    } catch (e) {}
    try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return true; }
  }

  function fmtBalance(b) {
    if (!b) return '暂不可用';
    if (b.ok === false) return b.error || '暂不可用';
    var items = Array.isArray(b.items) ? b.items : [];
    if (!items.length) return '暂无余额数据';
    return items.map(function (x) {
      var sym = x.currency === 'CNY' ? '¥' : x.currency === 'USD' ? '$' : (x.currency ? x.currency + ' ' : '');
      var n = Number(x.total);
      var txt = isFinite(n) ? n.toFixed(2) : String(x.total || '0');
      return sym + txt;
    }).join(' / ');
  }

  function fmtTime(s) {
    try {
      var d = new Date(s);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    } catch (e) { return ''; }
  }

  /* ================= 侧栏用量卡片 ================= */

  var ICON_CHEV_UP = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10 8 5.5l4.5 4.5"/></svg>';
  var ICON_CHEV_DOWN = '<svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6 8 10.5 12.5 6"/></svg>';

  function compactHtml(text) {
    return '<button type="button" class="dxw-compact" data-dxw-action="open" title="我的用量 / 申请授权" aria-label="我的用量">' + esc(text) + '</button>';
  }

  /* 用户手动收起状态按账号保存在 localStorage，默认展开 */
  function prefKey() {
    var st = state.status;
    return 'dxw-usage-collapsed:' + ((st && st.email) || 'default');
  }
  function prefCollapsed() {
    try { return localStorage.getItem(prefKey()) === '1'; } catch (e) { return false; }
  }
  function setPrefCollapsed(v) {
    try { localStorage.setItem(prefKey(), v ? '1' : '0'); } catch (e) {}
    state.renderKey = '';
    mountWidget();
  }
  function toggleBtn() {
    return '<button type="button" class="dxw-toggle" data-dxw-action="toggle" aria-label="收起用量卡片" aria-expanded="true" title="收起">' + ICON_CHEV_UP + '</button>';
  }
  function collapsedSummary(st) {
    if (st.admin) return '管理员 · 不限次数';
    var g = st.grant;
    var parts = [];
    if (!g) parts.push('暂无授权');
    else if (g.exhausted) parts.push('次数已用完');
    else if (g.max_runs == null) parts.push('不限次数 · 已用 ' + g.used_runs + ' 次');
    else parts.push('剩余 ' + g.remaining + '/' + g.max_runs + ' 次');
    parts.push(st.key_source === 'own' ? '我的密钥' : st.key_source === 'owner' ? '站长密钥' : '未配置密钥');
    if (st.pending_request) parts.push('审批中');
    return parts.join(' · ');
  }

  function widgetHtml(collapsed, userCollapsed) {
    var st = state.status;
    if (!st) {
      if (state.error) {
        if (collapsed) return compactHtml('?');
        return '<div class="dxw-row1"><span class="dxw-title">我的用量</span></div><div class="dxw-loading">用量读取失败，稍后自动重试</div>';
      }
      if (collapsed) return compactHtml('…');
      return '<div class="dxw-row1"><span class="dxw-title">我的用量</span></div><div class="dxw-loading">正在读取用量…</div>';
    }
    if (!collapsed && userCollapsed) {
      return '<button type="button" class="dxw-collapsed-bar" data-dxw-action="toggle" aria-label="展开用量卡片" aria-expanded="false" title="展开我的用量">'
        + '<span class="dxw-cb-title">我的用量</span><span class="dxw-cb-summary">' + esc(collapsedSummary(st)) + '</span><span class="dxw-cb-chev">' + ICON_CHEV_DOWN + '</span></button>';
    }
    if (st.admin) {
      if (collapsed) return compactHtml('∞');
      var ak = st.admin_key || null;
      var adminHtml = '<div class="dxw-row1"><span class="dxw-title">我的用量</span><span class="dxw-pill dxw-neutral">管理员</span>' + toggleBtn() + '</div>'
        + '<div class="dxw-main">不限次数</div><div class="dxw-sub">管理员账号 · 无需扣减次数</div>'
        + '<div class="dxw-divider"></div>';
      var srcs = ak && ak.sources ? ak.sources : {};
      if (ak) {
        adminHtml += '<div class="dxw-kv"><span>使用模式</span><b>' + (ak.mode === 'own' ? '管理员自己的 Key' : '系统主 Key（默认）') + '</b></div>';
      }
      if (ak && ak.effective) {
        adminHtml += '<div class="dxw-kv"><span>密钥来源</span><b>' + esc(ak.effective.short_label || ak.effective.origin_label || '') + '</b></div>';
        adminHtml += '<div class="dxw-kv"><span>当前密钥</span><b>' + esc(ak.effective.masked || '—') + '</b></div>';
      } else {
        adminHtml += '<div class="dxw-kv"><span>密钥来源</span><b>未检测到生效 Key</b></div>';
      }
      if (srcs.console && srcs.console.configured) {
        if (ak.console_status === 'saved_not_active') {
          adminHtml += '<div class="dxw-kv"><span>我的 Key</span><b>' + esc(srcs.console.masked || '—') + ' · 已保存未启用</b></div>';
        } else if (ak.console_status === 'in_sync') {
          adminHtml += '<div class="dxw-kv"><span>我的 Key</span><b>' + esc(srcs.console.masked || '—') + ' · 使用中</b></div>';
        }
      }
      if (ak.warnings && ak.warnings.length) {
        adminHtml += '<div class="dxw-sub dxw-warn">' + esc(ak.warnings[0]) + '</div>';
      }
      return adminHtml;
    }
    var g = st.grant;
    var pending = st.pending_request;
    var main, sub, warn = false, action = '';
    if (!g) {
      main = '暂无有效授权'; sub = '当前账号没有 DSH 访问权限'; warn = true; action = '申请权限';
    } else if (g.max_runs == null) {
      main = '不限次数'; sub = '已用 ' + g.used_runs + ' 次';
    } else if (g.exhausted) {
      main = '次数已用完'; sub = '已用 ' + g.used_runs + ' / ' + g.max_runs + ' 次'; warn = true;
      action = pending ? '查看申请' : '申请更多次数';
    } else {
      main = '剩余 ' + g.remaining + ' / ' + g.max_runs + ' 次'; sub = '已用 ' + g.used_runs + ' 次';
      if (pending) action = '查看申请';
    }
    if (pending && !action) action = '查看申请';
    if (collapsed) {
      var ct = warn ? '!' : (g && g.max_runs != null ? String(g.remaining) : '∞');
      return compactHtml(ct);
    }
    var keyHtml;
    if (st.key_source === 'own') {
      var balWarn = st.balance && st.balance.ok === false;
      keyHtml = '<div class="dxw-kv"><span>密钥来源</span><b>我的密钥</b></div>'
        + '<div class="dxw-kv"><span>余额</span><b' + (balWarn ? ' class="dxw-warn"' : '') + '>' + esc(fmtBalance(st.balance)) + '</b></div>';
    } else if (st.key_source === 'owner') {
      // 站长密钥：不显示余额
      keyHtml = '<div class="dxw-kv"><span>密钥来源</span><b>站长密钥</b></div>';
    } else {
      keyHtml = '<div class="dxw-kv"><span>密钥来源</span><b>未配置密钥</b></div>';
    }
    var html = '<div class="dxw-row1"><span class="dxw-title">我的用量</span>' + (pending ? '<span class="dxw-pill">申请审批中</span>' : '') + toggleBtn() + '</div>'
      + '<div class="dxw-main' + (warn ? ' dxw-warn' : '') + '">' + esc(main) + '</div>'
      + '<div class="dxw-sub">' + esc(sub) + '</div>'
      + '<div class="dxw-divider"></div>' + keyHtml;
    if (action) html += '<button type="button" class="dxw-btn dxw-sm" data-dxw-action="open">' + esc(action) + '</button>';
    return html;
  }

  function findAnchor() {
    var b = document.querySelector('button[aria-label="账号菜单"]');
    if (!b) return null;
    var settings = b.closest('[class*="settingsArea"]');
    if (!settings || !settings.parentElement) return null;
    return { settings: settings, parent: settings.parentElement, button: b };
  }

  /* ================= 侧栏底部 · 用户信息行（替换原生「更多」入口，点击仍打开账号菜单） ================= */
  var ICON_ACCOUNT_USER = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8" cy="5.6" r="2.6"/><path d="M3.2 13.2c.6-2.3 2.5-3.6 4.8-3.6s4.2 1.3 4.8 3.6"/></svg>';
  var ICON_ACCOUNT_DOTS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';

  function accountRole(st) {
    if (!st) return '正在读取账号…';
    if (st.admin) return '管理员';
    if (st.grant) return '授权用户';
    return '未授权用户';
  }

  function accountAvatarHtml() {
    return '<span class="dxw-avatar" aria-hidden="true">' + ICON_ACCOUNT_USER + '</span>';
  }

  function mountAccount(btn, dark) {
    if (!btn) return;
    var st = state.status;
    var email = (st && st.email) || '';
    var role = accountRole(st);
    var darkNow = (dark !== undefined) ? dark : isDark();
    var key = [email, role, darkNow ? '1' : '0', state.collapsed ? '1' : '0'].join('|');
    if (!btn.classList.contains('dxw-account-btn')) btn.classList.add('dxw-account-btn');
    btn.classList.toggle('dxw-dark', !!darkNow);
    btn.classList.toggle('dxw-account-compact', !!state.collapsed);
    if (email) btn.setAttribute('title', email + ' · 账号与设置');
    else if (!btn.getAttribute('title')) btn.setAttribute('title', '账号与设置');
    var overlay = btn.querySelector('.dxw-account-overlay');
    if (!overlay) {
      overlay = document.createElement('span');
      overlay.className = 'dxw-account-overlay';
      btn.appendChild(overlay);
      btn.setAttribute('data-dxw-account-key', '');
    } else if (btn.lastElementChild !== overlay) {
      btn.appendChild(overlay);
    }
    if (btn.getAttribute('data-dxw-account-key') !== key || !overlay.firstChild) {
      btn.setAttribute('data-dxw-account-key', key);
      overlay.innerHTML = accountAvatarHtml()
        + '<span class="dxw-account-meta"><span class="dxw-account-name">' + esc(email || '当前账号') + '</span><span class="dxw-account-role">' + esc(role) + '</span></span>'
        + '<span class="dxw-account-tail" aria-hidden="true">' + ICON_ACCOUNT_DOTS + '</span>';
    }
  }

  function mountWidget() {
    var a = findAnchor();
    if (!a) return;
    var card = document.getElementById('dxw-card');
    if (!card) {
      card = document.createElement('div');
      card.id = 'dxw-card';
      card.className = 'dxw-card';
      card.addEventListener('click', function (e) {
        var tog = e.target.closest('[data-dxw-action="toggle"]');
        if (tog) { e.preventDefault(); e.stopPropagation(); setPrefCollapsed(!prefCollapsed()); return; }
        var btn = e.target.closest('[data-dxw-action="open"]');
        if (btn) { e.preventDefault(); e.stopPropagation(); openDialog(); }
      });
    }
    var width = a.parent.getBoundingClientRect().width;
    var collapsed = width > 0 && width < 110;
    state.collapsed = collapsed;
    if (card.parentElement !== a.parent || card.nextElementSibling !== a.settings) a.parent.insertBefore(card, a.settings);
    var dark = isDark();
    mountAccount(a.button, dark);
    var userCollapsed = !collapsed && prefCollapsed();
    var key = JSON.stringify([state.status, state.error, collapsed, userCollapsed, dark, state.status && state.status.email]);
    if (key !== state.renderKey) {
      state.renderKey = key;
      card.className = 'dxw-card' + (collapsed ? ' dxw-collapsed' : (userCollapsed ? ' dxw-user-collapsed' : '')) + (dark ? ' dxw-dark' : '');
      card.innerHTML = widgetHtml(collapsed, userCollapsed);
    }
  }

  /* ================= 账号菜单 · 站内导航入口（替换意见反馈） ================= */
  var PORTAL_BASE = (function () {
    try {
      var h = location.hostname;
      if (/^dsh\./.test(h)) h = h.replace(/^dsh\./, '');
      return 'https://' + h;
    } catch (e) { return 'https://your-domain.example'; }
  })();
  var ICON_NAV_HOME = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></svg>';
  var ICON_NAV_DASH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="2.2"/><path d="M3.5 9h17M9 9v11"/></svg>';
  var ICON_NAV_ADMIN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2 19 6v5.2c0 4.4-2.7 7.9-7 9.6-4.3-1.7-7-5.2-7-9.6V6l7-2.8Z"/><path d="m9 12 2.1 2.1L15.2 10"/></svg>';
  var menuEnhanceTimer = null;

  // 只增强左下角账号菜单：DSH 里其他弹出菜单（访问模式、Agent 模式等）也用 role="menu"，
  // 不能再用 document.querySelector('[role="menu"]') 盲取第一个，否则会把导航入口误插进这些菜单。
  function findAccountMenu() {
    var menus = document.querySelectorAll('[role="menu"]');
    for (var i = 0; i < menus.length; i++) {
      var m = menus[i];
      if (m.querySelector('.dxw-menu-links')) return m;
      if (/signedOutMenu/i.test(String(m.className || ''))) return m;
      var ms = m.querySelectorAll('[role="menuitem"]');
      for (var j = 0; j < ms.length; j++) {
        var t = String(ms[j].innerText || '').replace(/\s+/g, ' ').trim();
        if (/^设置(\s|$)/.test(t) || /^意见反馈(\s|$)/.test(t)) return m;
      }
    }
    return null;
  }

  function mountMenuEnhancements() {
    var menu = findAccountMenu();
    if (!menu) return;
    var viewport = menu.querySelector('[role="presentation"]');
    if (!viewport) return;
    var items = menu.querySelectorAll('[role="menuitem"]');
    var firstBtn = null;
    for (var i = 0; i < items.length; i++) {
      var b = items[i];
      if (b.closest('.dxw-menu-links')) continue;
      if (!firstBtn) firstBtn = b;
      if ((b.innerText || '').trim() === '意见反馈') {
        var wrap = b.parentElement;
        if (wrap && !wrap.classList.contains('dxw-menu-hidden')) {
          wrap.classList.add('dxw-menu-hidden');
          b.setAttribute('aria-hidden', 'true');
          b.setAttribute('tabindex', '-1');
        }
      }
    }
    if (!firstBtn) return;
    var links = viewport.querySelector('.dxw-menu-links');
    if (!links) {
      links = document.createElement('div');
      links.className = 'dxw-menu-links';
      viewport.appendChild(links);
    }
    var wrapEl = firstBtn.parentElement;
    var wrapClass = wrapEl ? wrapEl.className.replace(/\s*dxw-[^\s]+/g, '') : '';
    var iconEl = firstBtn.querySelector('[class*="itemIcon"]');
    var labelEl = firstBtn.querySelector('[class*="itemLabel"]');
    var iconClass = iconEl ? iconEl.className : '';
    var labelClass = labelEl ? labelEl.className : '';
    var isAdmin = !!(state.status && state.status.admin);
    var key = [firstBtn.className || '', wrapClass, iconClass, labelClass, isAdmin ? '1' : '0'].join('||');
    if (links.getAttribute('data-dxw-key') === key) return;
    links.setAttribute('data-dxw-key', key);
    var navItems = [
      { label: '导航页', href: PORTAL_BASE + '/', icon: ICON_NAV_HOME },
      { label: '控制台', href: PORTAL_BASE + '/home/dashboard/', icon: ICON_NAV_DASH },
      { label: '系统后台', href: PORTAL_BASE + '/admin/', icon: ICON_NAV_ADMIN, adminOnly: true }
    ];
    links.innerHTML = navItems.map(function (it) {
      if (it.adminOnly && !isAdmin) return '';
      return '<div class="' + esc(wrapClass) + ' dxw-menu-link-wrap">'
        + '<button type="button" role="menuitem" class="' + esc(firstBtn.className || '') + ' dxw-menu-link" data-dxw-href="' + esc(it.href) + '">'
        + '<span class="' + esc(iconClass) + ' dxw-menu-link-icon" aria-hidden="true">' + it.icon + '</span>'
        + '<span class="' + esc(labelClass) + ' dxw-menu-link-label">' + esc(it.label) + '</span>'
        + '</button></div>';
    }).join('');
  }

  function scheduleMenuEnhance() {
    if (menuEnhanceTimer) return;
    menuEnhanceTimer = setTimeout(function () { menuEnhanceTimer = null; mountMenuEnhancements(); }, 30);
  }

  function handleMenuClick(e) {
    var mi = e.target && e.target.closest ? e.target.closest('[role="menu"] [role="menuitem"]') : null;
    if (!mi) return;
    if (mi.classList.contains('dxw-menu-link')) {
      var href = mi.getAttribute('data-dxw-href');
      if (!href) return;
      e.preventDefault(); e.stopPropagation();
      try { e.stopImmediatePropagation(); } catch (err) {}
      window.open(href, '_blank', 'noopener,noreferrer');
      var trig = document.querySelector('button[aria-label="账号菜单"]');
      if (trig) trig.click();
      return;
    }
    if ((mi.innerText || '').trim() === '意见反馈') {
      e.preventDefault(); e.stopPropagation();
      try { e.stopImmediatePropagation(); } catch (err) {}
    }
  }

  /* ================= 状态刷新 ================= */

  function refreshStatus() {
    if (state.loading) return Promise.resolve();
    state.loading = true;
    return fetch(STATUS_URL, { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { state.status = j; state.error = ''; })
      .catch(function (e) { state.error = String((e && e.message) || e); })
      .then(function () {
        state.loading = false;
        mountWidget();
        onStatusForDialog();
      });
  }

  /* ================= 对话框 ================= */

  function ensureModal() {
    if (modalRoot && document.body.contains(modalRoot)) return;
    modalRoot = document.createElement('div');
    modalRoot.id = 'dxw-modal-root';
    modalRoot.className = 'dxw-modal-root';
    modalRoot.hidden = true;
    modalRoot.innerHTML = '<div class="dxw-mask" data-dxw-close="1"></div>'
      + '<div class="dxw-dialog" role="dialog" aria-modal="true" aria-labelledby="dxw-dialog-title">'
      + '<button type="button" class="dxw-x" data-dxw-close="1" aria-label="关闭">×</button>'
      + '<div id="dxw-dialog-inner"></div></div>';
    modalRoot.addEventListener('click', function (e) {
      var close = e.target.closest('[data-dxw-close]');
      if (close) { e.preventDefault(); closeDialog(); return; }
      var act = e.target.closest('[data-dxw-act]');
      if (act) handleDialogAction(act.getAttribute('data-dxw-act'));
    });
    modalRoot.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'dxw-reason') state.draft = e.target.value;
    });
    document.body.appendChild(modalRoot);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.dialogOpen) { e.preventDefault(); closeDialog(); }
    });
  }

  function setDialogHtml(html) {
    if (!modalRoot) return;
    var inner = modalRoot.querySelector('#dxw-dialog-inner');
    if (inner) inner.innerHTML = html;
    applyDialogTheme();
  }

  function applyDialogTheme() {
    if (!modalRoot) return;
    modalRoot.classList.toggle('dxw-dark', isDark());
  }

  function startPolling() {
    stopPolling();
    state.pollTimer = setInterval(function () { refreshStatus(); }, 4000);
  }

  function stopPolling() {
    if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
  }

  function renderForm(note) {
    state.dialogStage = 'form';
    var st = state.status || {};
    var g = st.grant;
    var exhausted = !!(g && g.max_runs != null && g.used_runs >= g.max_runs);
    var title = exhausted ? '申请更多使用次数' : '申请 DSH 访问权限';
    var desc;
    if (exhausted) {
      desc = '本次授权共 <b>' + esc(g.max_runs) + ' 次</b>，已使用 <b>' + esc(g.used_runs) + ' 次</b>，当前次数已用完。<br>填写用途提交给管理员，审批通过后新的使用次数会自动下发，无需刷新页面。';
    } else {
      desc = '当前账号暂无有效的 DSH 访问授权。填写用途提交申请，管理员审批通过后即可开始使用 DSH。';
    }
    var summary = '';
    if (g) {
      summary = '<div class="dxw-summary"><span>当前授权</span><b>'
        + (g.max_runs == null ? '不限次数' : '剩余 0 / ' + esc(g.max_runs) + ' 次 · 已用 ' + esc(g.used_runs) + ' 次')
        + '</b></div>';
    }
    var html = '<div class="dxw-dlg-icon">' + ICON_WARN + '</div>'
      + '<h2 id="dxw-dialog-title">' + esc(title) + '</h2>'
      + '<p class="dxw-desc">' + desc + '</p>' + summary
      + '<div class="dxw-field"><label for="dxw-reason">申请说明</label>'
      + '<textarea id="dxw-reason" maxlength="500" placeholder="说明用途，例如：需要继续完成 XX 任务，预计还需要 10 次对话"></textarea></div>'
      + '<div class="dxw-msg" id="dxw-msg">' + esc(note || '') + '</div>'
      + '<div class="dxw-actions"><button type="button" class="dxw-btn dxw-ghost" data-dxw-close="1">取消</button>'
      + '<button type="button" class="dxw-btn" id="dxw-submit" data-dxw-act="submit">提交申请</button></div>';
    setDialogHtml(html);
    var ta = document.getElementById('dxw-reason');
    if (ta) {
      ta.value = state.draft || '';
      setTimeout(function () { try { ta.focus(); } catch (e) {} }, 30);
    }
  }

  function renderPending() {
    state.dialogStage = 'pending';
    var p = state.pending || {};
    var when = p.created_at ? fmtTime(p.created_at) : '';
    var html = '<div class="dxw-dlg-icon">' + ICON_WAIT + '</div>'
      + '<h2 id="dxw-dialog-title">申请已提交，等待管理员审批</h2>'
      + '<p class="dxw-desc">管理员审批通过后，新的使用次数会自动下发，你无需刷新页面，稍等片刻即可继续发送消息。</p>'
      + '<div class="dxw-state"><i></i><span>审批中</span></div>'
      + '<div class="dxw-quote"><b>申请说明' + (when ? ' · ' + esc(when) : '') + '</b>' + esc(p.reason || '') + '</div>'
      + '<p class="dxw-note">审批期间仍可查看历史会话。审批通过后本窗口会提示成功并自动更新侧栏用量。</p>'
      + '<div class="dxw-actions"><button type="button" class="dxw-btn dxw-ghost" data-dxw-close="1">关闭</button></div>';
    setDialogHtml(html);
  }

  function renderSuccess(g) {
    state.dialogStage = 'success';
    var usage = g.max_runs == null ? '不限次数 · 已用 ' + g.used_runs + ' 次' : '剩余 ' + g.remaining + ' / ' + g.max_runs + ' 次 · 已用 ' + g.used_runs + ' 次';
    var html = '<div class="dxw-dlg-icon dxw-ok">' + ICON_OK + '</div>'
      + '<h2 id="dxw-dialog-title">申请已通过</h2>'
      + '<p class="dxw-desc">管理员已通过你的申请，新的使用额度已生效。现在可以关闭本窗口继续发送消息。</p>'
      + '<div class="dxw-state dxw-ok"><i></i><span>已获得新授权</span></div>'
      + '<div class="dxw-summary"><span>当前用量</span><b>' + esc(usage) + '</b></div>'
      + '<div class="dxw-actions"><button type="button" class="dxw-btn" data-dxw-close="1">继续使用</button></div>';
    setDialogHtml(html);
  }

  function renderRejected(req) {
    state.dialogStage = 'rejected';
    var html = '<div class="dxw-dlg-icon dxw-bad">' + ICON_BAD + '</div>'
      + '<h2 id="dxw-dialog-title">申请未通过</h2>'
      + '<p class="dxw-desc">管理员已处理本次申请，未通过审批。你可以修改说明后重新提交。</p>'
      + (req && req.reason ? '<div class="dxw-quote"><b>上次申请说明</b>' + esc(req.reason) + '</div>' : '')
      + '<div class="dxw-actions"><button type="button" class="dxw-btn dxw-ghost" data-dxw-close="1">关闭</button>'
      + '<button type="button" class="dxw-btn" data-dxw-act="retry">重新申请</button></div>';
    setDialogHtml(html);
  }

  function decideInitialStage() {
    var st = state.status;
    if (!st) return;
    if (st.admin) {
      stopPolling();
      closeDialog();
      return;
    }
    if (st.pending_request) {
      state.pending = st.pending_request;
      renderPending();
      startPolling();
      return;
    }
    if (st.grant && !st.grant.exhausted) {
      state.successGrant = st.grant;
      stopPolling();
      renderSuccess(st.grant);
      return;
    }
    startPolling();
    renderForm();
  }

  function openDialog() {
    if (state.status && state.status.admin) return;
    ensureModal();
    state.lastFocus = document.activeElement;
    state.dialogOpen = true;
    modalRoot.hidden = false;
    applyDialogTheme();
    if (state.status) {
      decideInitialStage();
    } else {
      state.dialogStage = 'loading';
      setDialogHtml('<div class="dxw-dlg-icon">' + ICON_WAIT + '</div><h2 id="dxw-dialog-title">正在读取授权状态…</h2>');
    }
    if (!(state.status && state.status.grant && !state.status.grant.exhausted)) startPolling();
    refreshStatus();
  }

  function closeDialog() {
    if (!modalRoot) return;
    modalRoot.hidden = true;
    state.dialogOpen = false;
    stopPolling();
    state.dialogStage = '';
    if (state.lastFocus && typeof state.lastFocus.focus === 'function') {
      try { state.lastFocus.focus(); } catch (e) {}
    }
  }

  function submitApplication() {
    var ta = document.getElementById('dxw-reason');
    var msg = document.getElementById('dxw-msg');
    var btn = document.getElementById('dxw-submit');
    var reason = String(ta ? ta.value : state.draft || '').trim();
    if (ta) state.draft = ta.value;
    if (reason.length < 2) {
      if (msg) msg.textContent = '请先说明用途（至少 2 个字）';
      if (ta) { try { ta.focus(); } catch (e) {} }
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '提交中…'; }
    if (msg) msg.textContent = '';
    fetch(REQUEST_URL, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: reason })
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, j: j }; });
    }).then(function (x) {
      if (x.ok) {
        state.draft = '';
        state.pending = { id: x.j.id, reason: reason, created_at: new Date().toISOString() };
        renderPending();
        startPolling();
        refreshStatus();
      } else {
        var err = (x.j && x.j.error) || '提交失败，请稍后重试';
        if (/已有待审批/.test(err)) { refreshStatus(); return; }
        if (msg) msg.textContent = err;
        if (btn) { btn.disabled = false; btn.textContent = '提交申请'; }
      }
    }).catch(function () {
      if (msg) msg.textContent = '提交失败，请检查网络后重试';
      if (btn) { btn.disabled = false; btn.textContent = '提交申请'; }
    });
  }

  function handleDialogAction(act) {
    if (act === 'submit') { submitApplication(); return; }
    if (act === 'retry') {
      if (!state.draft && state.rejected && state.rejected.reason) state.draft = state.rejected.reason;
      renderForm();
      return;
    }
  }

  function onStatusForDialog() {
    if (!state.dialogOpen) return;
    var st = state.status;
    if (!st) return;
    applyDialogTheme();
    if (st.admin) { stopPolling(); closeDialog(); return; }
    if (state.dialogStage === 'success') { stopPolling(); return; }
    if (state.dialogStage === 'loading') { decideInitialStage(); return; }
    if (state.dialogStage === 'pending') {
      if (st.pending_request) {
        if (!state.pending || state.pending.id !== st.pending_request.id) {
          state.pending = st.pending_request;
          renderPending();
        }
        return;
      }
      stopPolling();
      if (st.grant && !st.grant.exhausted) {
        state.successGrant = st.grant;
        renderSuccess(st.grant);
      } else {
        state.rejected = st.latest_request || null;
        renderRejected(state.rejected);
      }
      return;
    }
    if (state.dialogStage === 'form' || state.dialogStage === 'rejected') {
      if (st.pending_request) {
        state.pending = st.pending_request;
        renderPending();
        startPolling();
        return;
      }
      if (st.grant && !st.grant.exhausted) {
        state.successGrant = st.grant;
        stopPolling();
        renderSuccess(st.grant);
      }
    }
  }

  /* ================= 拦截发消息结果 ================= */

  function triggerQuotaDialog() {
    if (state.dialogOpen) return;
    var st = state.status;
    if (st && (st.admin || (st.grant && !st.grant.exhausted))) return;
    state.draft = '';
    setTimeout(function () { if (!state.dialogOpen) openDialog(); }, 20);
  }

  function patchFetch() {
    if (typeof window.fetch !== 'function') return;
    var orig = window.fetch;
    window.fetch = function (input, init) {
      var p = orig.apply(this, arguments);
      try {
        var url = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        if (url.indexOf('/api/session/prompt') !== -1) {
          p.then(function (res) {
            try {
              res.clone().json().then(function (j) {
                if (j && j.type === 'server-response' && j.result && j.result.ok === false && j.result.error) {
                  var qcode = j.result.error.code;
                  if (qcode === 'quota/exhausted' || qcode === 'quota/no-grant') triggerQuotaDialog();
                }
                setTimeout(refreshStatus, 300);
              }).catch(function () { setTimeout(refreshStatus, 300); });
            } catch (e) { setTimeout(refreshStatus, 300); }
          }).catch(function () {});
        }
      } catch (e) {}
      return p;
    };
  }

  /* DSH 客户端可能捕获了原始 fetch 引用，因此再监听页面 toast（role=alert）里的额度错误文案；两种触发方式互为兜底 */
  function observeToasts() {
    if (typeof window.MutationObserver !== 'function' || !document.body) return;
    var hasQuotaText = function (t) {
      return t && (t.indexOf('quota/exhausted') !== -1 || t.indexOf('授权次数已用完') !== -1 || t.indexOf('quota/no-grant') !== -1 || t.indexOf('暂无有效的 DSH 授权') !== -1);
    };
    var mo = new MutationObserver(function (muts) {
      scheduleMenuEnhance();
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) {
            var n = m.addedNodes[j];
            var t = (n.innerText || n.textContent || '');
            if (hasQuotaText(t)) { triggerQuotaDialog(); return; }
          }
        } else if (m.type === 'characterData') {
          var p = m.target.parentElement;
          if (hasQuotaText(p ? (p.innerText || p.textContent || '') : (m.target.textContent || ''))) { triggerQuotaDialog(); return; }
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  /* ================= 真实用户活动（空闲回收计时） =================
   * 只有真实交互/切回页面才上报，后台轮询不会触发；节流 30 秒。 */
  var lastTouchSentAt = 0;
  function touchActivity() {
    if (document.hidden) return;
    var now = Date.now();
    if (now - lastTouchSentAt < 30000) return;
    lastTouchSentAt = now;
    try {
      fetch('/auth-api/my/touch', { method: 'POST', credentials: 'same-origin', cache: 'no-store' }).catch(function () {});
    } catch (e) {}
  }
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'input'].forEach(function (ev) {
    document.addEventListener(ev, touchActivity, { capture: true, passive: true });
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) touchActivity(); });
  window.addEventListener('focus', touchActivity);

  /* ================= 启动 ================= */

  function start() {
    patchFetch();
    observeToasts();
    document.addEventListener('click', handleMenuClick, true);
    mountWidget();
    refreshStatus();
    mountMenuEnhancements();
    setInterval(function () { mountWidget(); }, 1000);
    setInterval(function () { mountMenuEnhancements(); }, 500);
    setInterval(function () { refreshStatus(); }, 15000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshStatus(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
