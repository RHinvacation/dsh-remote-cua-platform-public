// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useRef, useState } from 'react';
import { useDragClose } from './sheet.js';

/* ---------- 时间格式 ---------- */
const pad = (n) => String(n).padStart(2, '0');
export const fmtFull = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '—';
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}:${pad(x.getSeconds())}`;
};
export const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '—';
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
};
/* systemd ActiveEnterTimestamp 之类的字符串（"Tue 2026-12-15 13:44:19 CST"）→ 2026-12-15 13:44:19 */
export const fmtStamp = (s) => {
  if (!s) return '—';
  const m = String(s).match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
  if (m) return m[0];
  return String(s).trim() || '—';
};

/* ---------- 自定义下拉（与后台同一套 .dd） ---------- */
function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 5" /></svg>
  );
}
export function Dropdown({ value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const cur = options.find((o) => o.v === value) || options[0];
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onEsc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onEsc); };
  }, [open]);
  return (
    <div className="dd" ref={ref}>
      <button type="button" className={'dd-btn' + (open ? ' on' : '')} onClick={() => setOpen(!open)}>
        {cur.t}<i className="caret" />
      </button>
      {open && (
        <div className="dd-menu">
          {options.map((o) => (
            <button type="button" key={o.v} className={'dd-item' + (o.v === value ? ' on' : '')}
              onClick={() => { onChange(o.v); setOpen(false); }}>
              <span>{o.t}</span>{o.v === value ? <Check /> : null}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------- 右侧详情抽屉（与后台一致的 .sheet） ---------- */
export function Sheet({ title, onClose, children }) {
  const sheetRef = useDragClose(onClose);
  useEffect(() => {
    const onEsc = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [onClose]);
  return (
    <>
      <div className="sheet-bg" onClick={onClose} />
      <aside className="sheet sheet-det" ref={sheetRef}>
        <div className="sheet-head">
          <div className="ev-title">{title}</div>
          <button type="button" className="x" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        {children}
      </aside>
    </>
  );
}

/* ---------- 活动动作字典（与后台日志页保持同一套中文名） ---------- */
export const ACT_NAME = {
  'login': '登录成功', 'login.blocked': '登录被拒', 'login.unknown': '未注册邮箱',
  'otp.request': '获取验证码', 'otp.fail': '验证码错误', 'otp.expired': '验证码过期', 'otp.locked': '验证码锁定',
  'register.request': '注册申请',
  'admin.approve': '通过申请', 'admin.reject': '拒绝申请', 'admin.block': '停用账号', 'admin.activate': '恢复账号',
  'admin.delete': '删除账号', 'admin.kick': '强制下线', 'admin.kick_one': '下线设备',
  'logout': '退出登录', 'access.dsh': '访问 DSH', 'access.denied': '越权访问',
  'grant.request': '申请权限', 'admin.grant': '授权变更', 'admin.reject_grant': '驳回申请', 'admin.revoke': '撤销授权',
  'key.saved': '保存 API Key', 'key.deleted': '删除 API Key', 'instance.restart': '重启实例', 'session.revoke': '退出其他设备',
};
export const ACT_BAD = /fail|blocked|unknown|expired|locked|reject|delete|logout|denied/;
const ACT_FALLBACK = {
  'login': '邮箱验证码登录成功',
  'login.unknown': '未注册邮箱尝试登录',
  'login.blocked': '账号状态异常，登录被拒',
  'register.request': '提交注册申请',
  'logout': '主动退出登录',
  'otp.expired': '登录验证码已过期',
  'otp.locked': '验证码错误次数过多，已锁定',
  'grant.request': '提交权限申请',
  'access.denied': '无有效权限，访问被拒',
};
export const actDetail = (a) => (a && (a.detail || ACT_FALLBACK[a.action])) || '—';

export const ACT_GROUPS = [
  { k: 'all', t: '全部' },
  { k: 'login', t: '登录' },
  { k: 'otp', t: '验证码' },
  { k: 'access', t: '访问 DSH' },
  { k: 'grant', t: '权限' },
  { k: 'key', t: 'API Key' },
  { k: 'instance', t: '实例' },
  { k: 'session', t: '会话' },
  { k: 'admin', t: '管理' },
  { k: 'other', t: '其他' },
];
export function actGroup(action) {
  const a = String(action || '');
  if (/^(login|logout)/.test(a)) return 'login';
  if (/^otp/.test(a)) return 'otp';
  if (/^access/.test(a)) return 'access';
  if (/^(grant|admin\.grant|admin\.revoke|admin\.reject_grant)/.test(a)) return 'grant';
  if (/^key/.test(a)) return 'key';
  if (/^instance/.test(a)) return 'instance';
  if (/^session/.test(a)) return 'session';
  if (/^admin\./.test(a)) return 'admin';
  return 'other';
}

/* ---------- UA → 设备简写（与后台 deviceOf 一致的规则） ---------- */
export function deviceOf(ua) {
  if (!ua) return '未知设备';
  const u = String(ua).toLowerCase();
  let os = '其他';
  if (u.includes('iphone')) os = 'iPhone';
  else if (u.includes('ipad')) os = 'iPad';
  else if (u.includes('android')) os = 'Android';
  else if (u.includes('mac os x') || u.includes('macintosh')) os = 'macOS';
  else if (u.includes('windows')) os = 'Windows';
  else if (u.includes('linux')) os = 'Linux';
  let br = '其他';
  if (u.includes('edg/')) br = 'Edge';
  else if (u.includes('chrome/') && !u.includes('chromium')) br = 'Chrome';
  else if (u.includes('firefox/')) br = 'Firefox';
  else if (u.includes('safari/') && !u.includes('chrome')) br = 'Safari';
  else if (u.includes('curl/')) br = 'curl';
  else if (u.includes('node')) br = 'node';
  const m = String(ua).match(/(?:Chrome|Edg|Firefox|Version)\/(\d+)/);
  return `${os} · ${br}${m ? ' ' + m[1] : ''}`;
}
