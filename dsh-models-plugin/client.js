// SPDX-License-Identifier: LicenseRef-MITNC-1.0
window.__ModuleLoader__.load({
  id: '@dxw/dsh-models-settings',
  factory: function (require) {
    var React = require('react');
    var h = React.createElement;

    var CSS = [
      '.dxmp-panel{--dxmp-fg:var(--dsw-alias-label-primary,#f5f6f8);--dxmp-fg2:var(--dsw-alias-label-secondary,#c2c3c8);--dxmp-fg3:var(--dsw-alias-label-tertiary,#93949b);--dxmp-line:var(--dsw-alias-border-l3,rgba(127,127,127,.28));--dxmp-line2:var(--dsw-alias-border-l4,rgba(127,127,127,.20));--dxmp-card:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.10));--dxmp-accent:var(--dsw-alias-state-business-primary,#6b85ff);--dxmp-ok:#2da44e;--dxmp-warn:#d29922;--dxmp-bad:var(--dsw-alias-state-error-primary,#f85149);box-sizing:border-box;width:100%;padding:0 0 8px;text-align:left;color:var(--dxmp-fg);font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased;}',
      '.dxmp-panel *{box-sizing:border-box;}',
      '.dxmp-head h2{margin:0 0 6px;font-size:18px;font-weight:600;line-height:1.4;color:var(--dxmp-fg);letter-spacing:normal;}',
      '.dxmp-head p{margin:0 0 18px;font-size:13px;color:var(--dxmp-fg2);line-height:1.65;}',
      '.dxmp-card{border:1px solid var(--dxmp-line2);border-radius:12px;background:var(--dxmp-card);padding:16px;}',
      '.dxmp-empty{padding:14px 4px;font-size:13px;color:var(--dxmp-fg3);text-align:center;}',
      '.dxmp-top{display:flex;align-items:center;justify-content:space-between;gap:12px;}',
      '.dxmp-id{display:flex;align-items:center;gap:10px;min-width:0;}',
      '.dxmp-id b{display:block;font-size:14px;font-weight:600;line-height:1.45;color:var(--dxmp-fg);}',
      '.dxmp-sub{display:block;margin-top:1px;font-size:12px;color:var(--dxmp-fg3);line-height:1.45;}',
      '.dxmp-dot{flex:0 0 8px;width:8px;height:8px;border-radius:50%;background:var(--dxmp-fg3);}',
      '.dxmp-dot.on{background:var(--dxmp-ok);box-shadow:0 0 0 3px rgba(63,185,80,.16);}',
      '.dxmp-dot.off{background:var(--dxmp-fg3);}',
      '.dxmp-switch{display:inline-flex;align-items:center;gap:8px;flex:0 0 auto;cursor:pointer;font-size:12.5px;color:var(--dxmp-fg2);white-space:nowrap;user-select:none;}',
      '.dxmp-switch input{position:absolute;opacity:0;pointer-events:none;width:0;height:0;}',
      '.dxmp-switch i{position:relative;display:inline-block;flex:0 0 38px;width:38px;height:22px;border-radius:999px;background:rgba(127,127,127,.38);transition:background .15s;}',
      '.dxmp-switch i::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.22);transition:transform .15s;}',
      '.dxmp-switch input:checked + i{background:var(--dxmp-ok);}',
      '.dxmp-switch input:checked + i::after{transform:translateX(16px);}',
      '.dxmp-switch.busy{opacity:.65;cursor:default;}',
      '.dxmp-switch input:focus-visible + i{outline:2px solid var(--dxmp-accent);outline-offset:2px;}',
      '.dxmp-banner{margin-top:12px;padding:9px 11px;border-radius:8px;font-size:12px;line-height:1.65;background:rgba(154,103,0,.14);color:var(--dxmp-warn);}',
      '.dxmp-grid{margin-top:14px;padding-top:12px;border-top:1px solid var(--dxmp-line2);display:flex;flex-direction:column;gap:8px;}',
      '.dxmp-grid > div{display:flex;align-items:baseline;justify-content:space-between;gap:16px;font-size:12.5px;line-height:1.65;}',
      '.dxmp-grid > div > span{flex:0 0 auto;color:var(--dxmp-fg3);}',
      '.dxmp-grid > div > b{margin:0;min-width:0;font-weight:500;color:var(--dxmp-fg);text-align:right;overflow-wrap:anywhere;}',
      '.dxmp-grid > div > b.dxmp-warn{color:var(--dxmp-warn);}',
      '.dxmp-models{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px 8px;}',
      '.dxmp-model{display:inline-block;padding:1px 7px;border-radius:6px;background:var(--dxmp-line2);color:var(--dxmp-fg2);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.55;}',
      '.dxmp-err-text{color:var(--dxmp-warn);font-weight:400;}',
      '.dxmp-muted{color:var(--dxmp-fg3);font-weight:400;}',
      '.dxmp-error{margin-top:10px;font-size:12px;line-height:1.6;color:var(--dxmp-bad);}',
      '.dxmp-modes{display:flex;align-items:flex-start;gap:12px;margin-top:12px;padding-top:10px;border-top:1px solid var(--dxmp-line2);font-size:12px;line-height:1.55;}',
      '.dxmp-modes-title{flex:0 0 auto;color:var(--dxmp-fg3);padding-top:2px;}',
      '.dxmp-modes-list{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;flex:1 1 auto;min-width:0;}',
      '.dxmp-mode{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;border:1px solid var(--dxmp-line2);background:transparent;color:var(--dxmp-fg2);white-space:nowrap;font:inherit;font-size:11.5px;line-height:inherit;cursor:pointer;transition:border-color .12s,color .12s,background .12s;}',
      '.dxmp-mode:hover:not(:disabled){border-color:var(--dxmp-line);color:var(--dxmp-fg);}',
      '.dxmp-mode:focus-visible{outline:2px solid var(--dxmp-accent);outline-offset:2px;}',
      '.dxmp-mode:disabled{cursor:default;}',
      '.dxmp-mode.unavailable:disabled{opacity:.55;}',
      '.dxmp-mode.on:disabled{opacity:1;}',
      '.dxmp-mode-msg{margin-top:6px;font-size:11.5px;line-height:1.55;color:var(--dxmp-fg3);text-align:right;}',
      '.dxmp-mode-msg.bad{color:var(--dxmp-bad);}',
      '.dxmp-mode.on{border-color:var(--dxmp-line);background:rgba(127,127,127,.14);color:var(--dxmp-fg);font-weight:500;}',
      '.dxmp-mode-dot{width:6px;height:6px;border-radius:50%;background:var(--dxmp-fg3);flex:0 0 6px;}',
      '.dxmp-mode.on .dxmp-mode-dot{background:var(--dxmp-ok);}',
      '.dxmp-mode em{font-style:normal;color:var(--dxmp-fg3);font-weight:400;}',
      '.dxmp-mode.on em{color:var(--dxmp-fg2);}',
      '.dxmp-configured{margin-top:12px;padding-top:10px;border-top:1px solid var(--dxmp-line2);}',
      '.dxmp-configured-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:8px;}',
      '.dxmp-configured-title{font-size:12px;font-weight:600;color:var(--dxmp-fg);}',
      '.dxmp-default{font-size:11.5px;color:var(--dxmp-fg3);}',
      '.dxmp-cfg-group + .dxmp-cfg-group{margin-top:10px;}',
      '.dxmp-cfg-provider{font-size:11.5px;color:var(--dxmp-fg3);margin-bottom:5px;}',
      '.dxmp-cfg-models{display:flex;flex-direction:column;gap:6px;}',
      '.dxmp-cfg-model{padding:8px 10px;border-radius:8px;background:rgba(127,127,127,.10);}',
      '.dxmp-cfg-model-line{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;}',
      '.dxmp-cfg-model-name{font-size:12.5px;font-weight:600;color:var(--dxmp-fg);}',
      '.dxmp-cfg-model-id{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;color:var(--dxmp-fg3);}',
      '.dxmp-cfg-default-badge{font-size:10.5px;line-height:1.55;padding:0 6px;border-radius:999px;border:1px solid var(--dxmp-line);color:var(--dxmp-fg);font-weight:500;}',
      '.dxmp-cfg-badge{font-size:10.5px;line-height:1.55;padding:0 6px;border-radius:999px;border:1px solid var(--dxmp-line2);color:var(--dxmp-fg3);}',
      '.dxmp-cfg-desc{font-size:11.5px;color:var(--dxmp-fg3);line-height:1.55;margin-top:3px;overflow-wrap:anywhere;}',
      '.dxmp-cfg-reasoning{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-top:5px;font-size:11px;color:var(--dxmp-fg3);}',
      '.dxmp-cfg-effort{display:inline-block;padding:0 6px;border-radius:5px;border:1px solid var(--dxmp-line2);color:var(--dxmp-fg2);line-height:1.65;font-size:10.5px;}',
      '.dxmp-cfg-effort.on{border-color:var(--dxmp-line);color:var(--dxmp-fg);font-weight:500;}',
      '.dxmp-configured .dxmp-muted{font-size:11.5px;line-height:1.6;}',
      '.dxmp-note{margin-top:13px;padding-top:11px;border-top:1px solid var(--dxmp-line2);display:flex;flex-direction:column;gap:4px;font-size:12px;line-height:1.7;color:var(--dxmp-fg3);}',
      '.dxmp-note a{color:var(--dxmp-accent);text-decoration:none;}',
      '.dxmp-note a:hover{text-decoration:underline;}'
    ].join('\n');

    var CONSOLE_URL = (function () {
      try {
        var host = location.hostname;
        if (/^dsh\./.test(host)) host = host.replace(/^dsh\./, '');
        return 'https://' + host + '/home/dashboard/key';
      } catch (e) { return '/home/dashboard/key'; }
    })();

    function fmtBalance(b) {
      if (!b) return '暂不可用';
      if (b.ok === false) return b.error || '暂不可用';
      var items = Array.isArray(b.items) ? b.items : [];
      if (!items.length) return '暂无余额数据';
      return items.map(function (x) {
        var sym = x.currency === 'CNY' ? '¥' : x.currency === 'USD' ? '$' : (x.currency ? x.currency + ' ' : '');
        var n = Number(x.total);
        return sym + (isFinite(n) ? n.toFixed(2) : String(x.total || '0'));
      }).join(' / ');
    }

    function sourceText(st) {
      if (!st.admin) {
        if (st.key_source === 'own') return '我的密钥';
        if (st.key_source === 'owner') return '站长共享 Key';
        return '未配置密钥';
      }
      if (st.admin_key && st.admin_key.effective) {
        return st.admin_key.effective.short_label || st.admin_key.effective.origin_label || st.key_label || '已配置';
      }
      return st.key_label || '未检测到生效 Key';
    }

    function maskText(st) {
      if (st.key_masked) return st.key_masked;
      if (!st.admin && st.key_source === 'owner') return '由站长统一配置';
      return '—';
    }

    function localizedBadgeText(badge) {
      if (!badge) return '';
      var t = badge.text;
      if (typeof t === 'string') return t;
      if (t && typeof t === 'object') {
        return t.zh || t['zh-cn'] || t['zh-CN'] || t.en || t['en-US'] || '';
      }
      return '';
    }

    function ModelsSection(props) {
      var stState = React.useState(null);
      var st = stState[0], setSt = stState[1];
      var errState = React.useState('');
      var loadErr = errState[0], setLoadErr = errState[1];
      var busyState = React.useState(false);
      var busy = busyState[0], setBusy = busyState[1];
      var msgState = React.useState('');
      var msg = msgState[0], setMsg = msgState[1];
      var catalogState = React.useState(null);
      var catalog = catalogState[0], setCatalog = catalogState[1];
      var catalogErrState = React.useState('');
      var catalogErr = catalogErrState[0], setCatalogErr = catalogErrState[1];
      var modeBusyState = React.useState('');
      var modeBusy = modeBusyState[0], setModeBusy = modeBusyState[1];
      var modeMsgState = React.useState('');
      var modeMsg = modeMsgState[0], setModeMsg = modeMsgState[1];
      var modeErrState = React.useState(false);
      var modeErr = modeErrState[0], setModeErr = modeErrState[1];
      var alive = React.useRef(true);
      var loadCatalog = props && props.loadCatalog;

      var load = React.useCallback(function () {
        fetch('/auth-api/my/dsh-status', { credentials: 'same-origin', cache: 'no-store' })
          .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then(function (j) { if (alive.current) { setSt(j); setLoadErr(''); } })
          .catch(function (e) { if (alive.current) setLoadErr(String((e && e.message) || e)); });
      }, []);

      var refreshCatalog = React.useCallback(function () {
        if (typeof loadCatalog !== 'function') return;
        Promise.resolve().then(function () { return loadCatalog(); }).then(function (res) {
          if (!alive.current) return;
          if (res && res.ok && res.value) {
            setCatalog(res.value);
            setCatalogErr('');
          } else {
            setCatalog(null);
            setCatalogErr((res && res.error && res.error.message) || '读取模型配置失败');
          }
        }).catch(function (e) {
          if (!alive.current) return;
          setCatalog(null);
          setCatalogErr(String((e && e.message) || e || '读取模型配置失败'));
        });
      }, [loadCatalog]);

      React.useEffect(function () {
        alive.current = true;
        load();
        refreshCatalog();
        var timer = setInterval(function () { load(); refreshCatalog(); }, 15000);
        var onVis = function () { if (!document.hidden) { load(); refreshCatalog(); } };
        document.addEventListener('visibilitychange', onVis);
        return function () {
          alive.current = false;
          clearInterval(timer);
          document.removeEventListener('visibilitychange', onVis);
        };
      }, [load, refreshCatalog]);

      var onToggle = function (enabled) {
        if (busy) return;
        setBusy(true);
        setMsg('');
        fetch('/auth-api/my/model-prefs', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: !!enabled })
        })
          .then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (j) {
              if (!r.ok) throw new Error(j.error || ('切换失败（HTTP ' + r.status + '）'));
              return j;
            });
          })
          .then(function (j) {
            setSt(function (prev) { return prev ? Object.assign({}, prev, { deepseek_enabled: !!j.deepseek_enabled }) : prev; });
            setMsg('');
          })
          .catch(function (e) { setMsg(String((e && e.message) || e || '切换失败')); })
          .then(function () { setBusy(false); load(); });
      };

      var onSwitchMode = function (target) {
        if (modeBusy || !target) return;
        if (!st) return;
        var isAdmin = !!st.admin;
        var label = target === 'owner' ? '站长共享 Key' : (target === 'system' ? '系统主 Key' : '我的 Key');
        var tip = '切换为「' + label + '」会重启' + (isAdmin ? '你的管理员 DSH 实例' : '你的 DSH 实例') + '（约 10–20 秒），当前页面会短暂断开；确认切换？';
        if (typeof window.confirm === 'function' && !window.confirm(tip)) return;
        setModeBusy(target);
        setModeMsg('正在切换为「' + label + '」，实例正在重启，请稍候…');
        setModeErr(false);
        var url = isAdmin ? '/auth-api/admin/key-mode' : '/auth-api/my/key-mode';
        var payload = isAdmin ? { mode: target === 'own' ? 'own' : 'system' } : { mode: target };
        fetch(url, {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        })
          .then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (j) {
              if (!r.ok) throw new Error(j.error || ('切换失败（HTTP ' + r.status + '）'));
              return j;
            });
          })
          .then(function (j) {
            var doneText = '已切换为「' + label + '」';
            if (j && j.restarted === false) doneText = '当前已在使用「' + label + '」';
            else doneText += isAdmin ? '，管理员 DSH 已生效' : '，DSH 实例已重启';
            setModeMsg(doneText);
            setModeErr(false);
          })
          .catch(function (e) {
            setModeMsg('切换失败：' + String((e && e.message) || e || '未知错误'));
            setModeErr(true);
          })
          .then(function () { setModeBusy(''); load(); });
      };

      var head = h('div', { className: 'dxmp-head' },
        h('h2', null, '模型'),
        h('p', null, '模型服务由站点统一管理；这里只展示当前状态与启用开关。')
      );

      if (!st) {
        return h('div', { className: 'dxmp-panel' },
          h('style', null, CSS),
          head,
          h('div', { className: 'dxmp-card' }, h('div', { className: 'dxmp-empty' }, loadErr ? '模型状态读取失败，稍后自动重试' : '正在读取模型状态…'))
        );
      }

      var enabled = st.deepseek_enabled !== false;
      var models = Array.isArray(st.models) ? st.models : [];
      var modelsNode;
      if (models.length) {
        modelsNode = models.map(function (m) { return h('span', { className: 'dxmp-model', key: m }, m); });
      } else if (st.models_error) {
        modelsNode = h('span', { className: 'dxmp-err-text' }, st.models_error);
      } else {
        modelsNode = h('span', { className: 'dxmp-muted' }, '暂无可用模型');
      }

      var grid = [
        h('div', { key: 'source' }, h('span', null, '密钥来源'), h('b', null, sourceText(st))),
        h('div', { key: 'mask' }, h('span', null, '当前密钥'), h('b', null, maskText(st)))
      ];
      if (!st.admin && st.key_source === 'own' && st.balance) {
        var balWarn = st.balance.ok === false;
        grid.push(h('div', { key: 'balance' }, h('span', null, '余额'),
          h('b', { className: balWarn ? 'dxmp-warn' : '' }, fmtBalance(st.balance))));
      }
      grid.push(h('div', { key: 'models' }, h('span', null, '接口可用'), h('b', { className: 'dxmp-models' }, modelsNode)));

      var modeChips = [];
      if (st.admin) {
        var ak = st.admin_key || {};
        var adminMode = ak.mode === 'own' ? 'own' : 'system';
        var srcs = ak.sources || {};
        var sysConfigured = !!(srcs.system && srcs.system.configured);
        var ownConfigured = !!(srcs.console && srcs.console.configured);
        modeChips.push({ key: 'system', label: '系统主 Key', state: adminMode === 'system' ? '使用中' : (sysConfigured ? '已配置 · 备用' : '未配置'), active: adminMode === 'system', available: sysConfigured });
        modeChips.push({ key: 'own', label: '我的 Key', state: adminMode === 'own' ? '使用中' : (ownConfigured ? '已保存 · 备用' : '未保存'), active: adminMode === 'own', available: ownConfigured });
      } else {
        var g = st.grant || null;
        var ownActive = st.key_source === 'own';
        var ownerActive = st.key_source === 'owner';
        var ownerAllowed = !!(g && g.allow_owner_key);
        var ownerAvail = st.owner_key_available !== false;
        var ownSaved = !!st.own_key_saved;
        modeChips.push({ key: 'own', label: '我的 Key', state: ownActive ? '使用中' : (ownSaved ? '已保存 · 备用' : '未配置'), active: ownActive, available: ownSaved });
        modeChips.push({ key: 'owner', label: '站长共享 Key', state: ownerActive ? '使用中' : (ownerAllowed ? (ownerAvail ? '备用可用' : '站长未配置') : '未授权'), active: ownerActive, available: ownerAllowed && ownerAvail });
      }
      var modesNode = h('div', { className: 'dxmp-modes-wrap' },
        h('div', { className: 'dxmp-modes' },
          h('span', { className: 'dxmp-modes-title' }, '密钥模式'),
          h('span', { className: 'dxmp-modes-list' }, modeChips.map(function (m) {
            var canSwitch = m.available && !m.active && !modeBusy;
            return h('button', {
              type: 'button',
              key: m.key,
              className: 'dxmp-mode' + (m.active ? ' on' : '') + (!m.available ? ' unavailable' : ''),
              disabled: !canSwitch,
              'aria-pressed': m.active,
              title: m.active ? '当前正在使用' : (!m.available ? '当前不可用' : '点击切换（会重启 DSH 实例）'),
              onClick: function () { if (canSwitch) onSwitchMode(m.key); }
            },
              h('i', { className: 'dxmp-mode-dot' }),
              h('b', null, m.label),
              h('em', null, modeBusy === m.key ? '切换中…' : m.state)
            );
          }))
        ),
        modeMsg ? h('div', { className: 'dxmp-mode-msg' + (modeErr ? ' bad' : '') }, modeMsg) : null
      );

      var configuredNode;
      if (catalogErr) {
        configuredNode = h('div', { className: 'dxmp-muted' }, '读取已配置模型失败：' + catalogErr);
      } else if (!catalog) {
        configuredNode = h('div', { className: 'dxmp-muted' }, '正在读取已配置模型…');
      } else {
        var groups = Array.isArray(catalog.groups) ? catalog.groups : [];
        var defaultSel = catalog.default || {};
        var defaultModel = null;
        var defaultGroup = null;
        for (var gi = 0; gi < groups.length; gi++) {
          var gms = Array.isArray(groups[gi].models) ? groups[gi].models : [];
          for (var mi = 0; mi < gms.length; mi++) {
            if (defaultSel.provider === groups[gi].id && defaultSel.model === gms[mi].id) {
              defaultModel = gms[mi]; defaultGroup = groups[gi]; break;
            }
          }
          if (defaultModel) break;
        }
        var defEffortId = defaultSel.reasoningEffort || (defaultModel && defaultModel.reasoning && defaultModel.reasoning.defaultEffort) || '';
        var defEffortName = defEffortId;
        if (defaultModel && defaultModel.reasoning && Array.isArray(defaultModel.reasoning.efforts)) {
          for (var ei = 0; ei < defaultModel.reasoning.efforts.length; ei++) {
            if (defaultModel.reasoning.efforts[ei].id === defEffortId) { defEffortName = defaultModel.reasoning.efforts[ei].name || defEffortId; break; }
          }
        }
        var defaultText = defaultModel ? (defaultModel.name || defaultModel.id) : (defaultSel.model || '');
        if (defaultText && defEffortId) defaultText += ' · 推理等级 ' + defEffortName;
        var defaultGroupName = defaultGroup ? (defaultGroup.name || defaultGroup.id) : '';
        if (defaultText && defaultGroupName) defaultText = defaultGroupName + ' / ' + defaultText;
        var cfgNodes = groups.map(function (group) {
          var gm = Array.isArray(group.models) ? group.models : [];
          return h('div', { className: 'dxmp-cfg-group', key: group.id || group.name },
            h('div', { className: 'dxmp-cfg-provider' }, group.name || group.id || '模型提供商'),
            h('div', { className: 'dxmp-cfg-models' }, gm.map(function (m) {
              var isDefault = defaultSel.provider === group.id && defaultSel.model === m.id;
              var reasoning = m.reasoning || {};
              var efforts = Array.isArray(reasoning.efforts) ? reasoning.efforts : [];
              var defEff = (isDefault && defaultSel.reasoningEffort) || reasoning.defaultEffort || '';
              var badgeText = localizedBadgeText(m.badge);
              return h('div', { className: 'dxmp-cfg-model', key: m.id,
                title: m.description || undefined },
                h('div', { className: 'dxmp-cfg-model-line' },
                  h('b', { className: 'dxmp-cfg-model-name' }, m.name || m.id),
                  isDefault ? h('span', { className: 'dxmp-cfg-default-badge' }, '当前默认') : null,
                  badgeText ? h('span', { className: 'dxmp-cfg-badge' }, badgeText) : null,
                  h('span', { className: 'dxmp-cfg-model-id' }, m.id)
                ),
                m.description ? h('div', { className: 'dxmp-cfg-desc' }, m.description) : null,
                efforts.length ? h('div', { className: 'dxmp-cfg-reasoning' },
                  h('span', { className: 'dxmp-cfg-reasoning-label' }, '推理等级'),
                  efforts.map(function (e) {
                    return h('span', { className: 'dxmp-cfg-effort' + (e.id === defEff ? ' on' : ''), key: e.id, title: e.description || '' }, (e.name || e.id) + (e.id === defEff ? ' · 默认' : ''));
                  })
                ) : null
              );
            }))
          );
        });
        var failures = Array.isArray(catalog.failures) ? catalog.failures : [];
        configuredNode = h('div', null,
          h('div', { className: 'dxmp-configured-head' },
            h('span', { className: 'dxmp-configured-title' }, '已配置模型'),
            defaultText ? h('span', { className: 'dxmp-default' }, '当前默认：' + defaultText) : null
          ),
          groups.length ? cfgNodes : h('div', { className: 'dxmp-muted' }, 'DSH 暂未返回已配置模型'),
          failures.length ? h('div', { className: 'dxmp-muted', style: { marginTop: '6px' } }, '部分提供商读取失败：' + failures.map(function (f) { return (f.name || f.id) + '（' + (f.message || '不可用') + '）'; }).join('；')) : null
        );
      }

      var note = st.admin
        ? '系统主 Key 与管理员自己的 Key 的选择，请在个人控制台「我的 API Key」完成；这里只控制你当前账号的启用状态。'
        : '自己的 Key 或站长共享 Key 的管理，请在个人控制台「我的 API Key」完成；这里只控制当前账号的启用状态。';

      return h('div', { className: 'dxmp-panel' },
        h('style', null, CSS),
        head,
        h('div', { className: 'dxmp-card' },
          h('div', { className: 'dxmp-top' },
            h('div', { className: 'dxmp-id' },
              h('span', { className: 'dxmp-dot ' + (enabled ? 'on' : 'off') }),
              h('div', null,
                h('b', null, 'DeepSeek API'),
                h('span', { className: 'dxmp-sub' }, enabled ? '官方模型服务 · 已启用' : '官方模型服务 · 已停用')
              )
            ),
            h('label', { className: 'dxmp-switch' + (enabled ? '' : ' off') + (busy ? ' busy' : ''), title: enabled ? '点击停用' : '点击启用' },
              h('span', null, busy ? '切换中…' : (enabled ? '已启用' : '已停用')),
              h('input', { type: 'checkbox', role: 'switch', 'aria-label': '启用 DeepSeek API', checked: enabled, disabled: busy, onChange: function (e) { onToggle(e.target.checked); } }),
              h('i', null)
            )
          ),
          !enabled ? h('div', { className: 'dxmp-banner' }, '模型服务已停用：发送消息会被拦截，不会调用模型或扣减次数；重新启用后立即恢复。') : null,
          h('div', { className: 'dxmp-grid' }, grid),
          modesNode,
          h('div', { className: 'dxmp-configured' }, configuredNode),
          msg ? h('div', { className: 'dxmp-error' }, '切换失败：' + msg) : null,
          h('div', { className: 'dxmp-note' },
            h('div', null, '密钥与模型配置请前往 ', h('a', { href: CONSOLE_URL, target: '_blank', rel: 'noopener' }, '控制台 → 我的 API Key'), ' 管理。'),
            h('div', null, note)
          )
        )
      );
    }

    return {
      inject: ['slots', 'remote', 'remote.models'],
      apply: function (ctx) {
        var loadCatalog = function () { return ctx.remote.models.catalog(); };
        function ModelsSectionBound() {
          return h(ModelsSection, { loadCatalog: loadCatalog });
        }
        ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({
            name: 'settings.section',
            id: 'models',
            order: 10,
            label: function () { return '模型'; }
          }, ModelsSectionBound);
        });
      }
    };
  }
});
