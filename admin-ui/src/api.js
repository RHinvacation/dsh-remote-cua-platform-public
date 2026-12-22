// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';

export function useApi(path, interval) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [loading, setLoading] = useState(true);
  const [at, setAt] = useState(null);

  useEffect(() => {
    let alive = true;
    let timer;
    setLoading(true);

    const load = async () => {
      try {
        const r = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
        if (!r.ok) throw new Error(r.status === 403 ? '需要管理员权限' : '加载失败 ' + r.status);
        const j = await r.json();
        if (alive) { setData(j); setErr(null); setAt(Date.now()); setLoading(false); }
      } catch (e) {
        if (alive) { setErr(e.message); setLoading(false); }
      }
    };

    load();
    if (interval) timer = setInterval(load, interval);
    return () => { alive = false; if (timer) clearInterval(timer); };
  }, [path, interval]);

  return { data, err, loading, at };
}

export async function postAction(email, action) {
  const r = await fetch('/auth-api/admin/action', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, action }),
  });
  if (!r.ok) throw new Error('操作失败 ' + r.status);
  return r.json();
}

export function fmtDay(d) {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(x.getMonth() + 1)}-${p(x.getDate())}`;
}

export function fmtTime(d) {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}`;
}

export async function postJson(path, body) {
  const r = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '操作失败 ' + r.status);
  return j;
}
