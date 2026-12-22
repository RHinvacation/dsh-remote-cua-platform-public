// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { TOURS, ONBOARD_KEY, RELEASE_KEY, RELEASE_VERSION } from './tour.js';

function storageKey(prefix, email) {
  return prefix + ':' + String(email || 'anonymous').toLowerCase();
}

/**
 * 新手教程 / 新功能速览：
 * - 新用户第一次进入控制台：自动展示「新手教程」；
 * - 已完成过新手教程的老用户，在 RELEASE_VERSION 升级后自动展示「新功能速览」；
 * - 完成或跳过后记录在当前账号的 localStorage，不跨账号共享。
 */
export default function Onboarding({ me }) {
  const navigate = useNavigate();
  const loc = useLocation();
  const [tourId, setTourId] = useState(null);
  const [index, setIndex] = useState(0);
  const [targetRect, setTargetRect] = useState(null);
  const [cardPos, setCardPos] = useState(null);
  const [tick, setTick] = useState(0);
  const originRef = useRef('/');
  const startedRef = useRef(false);
  const cardRef = useRef(null);
  const email = me && me.email;

  const tour = tourId ? TOURS[tourId] : null;
  const steps = tour ? tour.steps : [];
  const step = tour ? steps[index] : null;

  const openTour = useCallback((id) => {
    if (!TOURS[id]) return;
    originRef.current = loc.pathname || '/';
    setTourId(id);
    setIndex(0);
    setTargetRect(null);
    setCardPos(null);
  }, [loc.pathname]);

  /* 首次进入：新用户 → 新手教程；已看过新手教程且版本更新 → 新功能速览 */
  useEffect(() => {
    if (!email || startedRef.current) return undefined;
    startedRef.current = true;
    let timer = 0;
    try {
      const onboarded = localStorage.getItem(storageKey(ONBOARD_KEY, email));
      const seenVersion = localStorage.getItem(storageKey(RELEASE_KEY, email));
      if (!onboarded) timer = window.setTimeout(() => openTour('welcome'), 900);
      else if (seenVersion !== RELEASE_VERSION) timer = window.setTimeout(() => openTour('whatsnew'), 900);
    } catch (_) {
      /* localStorage 不可用时仍允许手动打开教程 */
    }
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email]);

  /* 允许任意页面（使用指引）重新打开教程 */
  useEffect(() => {
    const onStart = (e) => {
      const id = e && e.detail && e.detail.tour;
      if (id) openTour(id);
    };
    window.addEventListener('dsh:start-tour', onStart);
    return () => window.removeEventListener('dsh:start-tour', onStart);
  }, [openTour]);

  const finish = useCallback((kind) => {
    try {
      if (email) {
        localStorage.setItem(storageKey(ONBOARD_KEY, email), '1');
        localStorage.setItem(storageKey(RELEASE_KEY, email), RELEASE_VERSION);
      }
    } catch (_) { /* ignore */ }
    setTourId(null);
    setTargetRect(null);
    setCardPos(null);
    if (kind === 'skip' && originRef.current) navigate(originRef.current);
  }, [email, navigate]);

  /* 步骤要求打开对应页面 */
  useEffect(() => {
    if (!step) return;
    if (step.route && loc.pathname !== step.route) navigate(step.route);
  }, [step, loc.pathname, navigate]);

  /* 定位当前步骤的高亮目标；目标异步加载或移动端不可见时退化为居中卡片 */
  useEffect(() => {
    if (!tourId || !step) return undefined;
    let cancelled = false;
    let attempts = 0;
    let timer = 0;
    let raf = 0;
    const locate = () => {
      if (cancelled) return;
      if (step.route && loc.pathname !== step.route) {
        timer = window.setTimeout(locate, 80);
        return;
      }
      if (!step.target) {
        setTargetRect(null);
        return;
      }
      const el = document.querySelector(step.target);
      if (el) {
        try { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' }); } catch (_) {}
        raf = window.requestAnimationFrame(() => {
          if (cancelled) return;
          const r = el.getBoundingClientRect();
          const visible = r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
          if (visible) setTargetRect({ top: r.top, left: r.left, width: r.width, height: r.height });
          else if (attempts++ < 12) { timer = window.setTimeout(locate, 120); }
          else setTargetRect(null);
        });
      } else if (attempts++ < 16) {
        timer = window.setTimeout(locate, 120);
      } else {
        setTargetRect(null);
      }
    };
    timer = window.setTimeout(locate, 90);
    return () => { cancelled = true; window.clearTimeout(timer); window.cancelAnimationFrame(raf); };
  }, [tourId, index, loc.pathname, step, tick]);

  /* 页面滚动 / 窗口尺寸变化时保持高亮框贴合目标 */
  useEffect(() => {
    if (!tourId || !step || !step.target) return undefined;
    const update = () => {
      const el = document.querySelector(step.target);
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) setTargetRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [tourId, step]);

  /* 计算教程卡片位置：桌面优先贴近高亮目标，放不下或移动端则居中 */
  useLayoutEffect(() => {
    if (!tourId || !step) return undefined;
    const compute = () => {
      const card = cardRef.current;
      if (!card) return;
      if (!targetRect || window.innerWidth < 760) {
        setCardPos({ mode: 'center' });
        return;
      }
      const cw = card.offsetWidth || 360;
      const ch = card.offsetHeight || 260;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const margin = 14;
      const gap = 14;
      const pl = step.placement || 'bottom';
      let left;
      let top;
      if (pl === 'right') {
        left = targetRect.left + targetRect.width + gap;
        top = targetRect.top;
        if (left + cw > vw - margin) left = targetRect.left - gap - cw;
        if (left < margin) { setCardPos({ mode: 'center' }); return; }
      } else if (pl === 'left') {
        left = targetRect.left - gap - cw;
        top = targetRect.top;
        if (left < margin) left = targetRect.left + targetRect.width + gap;
        if (left + cw > vw - margin) { setCardPos({ mode: 'center' }); return; }
      } else if (pl === 'top') {
        left = targetRect.left + targetRect.width / 2 - cw / 2;
        top = targetRect.top - gap - ch;
        if (top < margin) top = targetRect.top + targetRect.height + gap;
      } else {
        left = targetRect.left + targetRect.width / 2 - cw / 2;
        top = targetRect.top + targetRect.height + gap;
        if (top + ch > vh - margin) top = targetRect.top - gap - ch;
      }
      left = Math.max(margin, Math.min(left, vw - cw - margin));
      top = Math.max(margin, Math.min(top, vh - ch - margin));
      setCardPos({ mode: 'anchored', left: Math.round(left), top: Math.round(top) });
    };
    compute();
    window.addEventListener('resize', compute);
    let ro = null;
    if (typeof ResizeObserver === 'function' && cardRef.current) {
      ro = new ResizeObserver(compute);
      ro.observe(cardRef.current);
    }
    return () => {
      window.removeEventListener('resize', compute);
      if (ro) ro.disconnect();
    };
  }, [tourId, index, step, targetRect]);

  /* Esc 关闭；切换步骤后把焦点放到教程卡片 */
  useEffect(() => {
    if (!tourId) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); finish('skip'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tourId, finish]);

  useEffect(() => {
    if (!tourId || !cardRef.current) return;
    const t = window.setTimeout(() => {
      if (cardRef.current) {
        try { cardRef.current.focus({ preventScroll: true }); } catch (_) {}
      }
      setTick((v) => v + 1);
    }, 60);
    return () => window.clearTimeout(t);
  }, [tourId, index]);

  if (!tour || !step) return null;
  const anchored = targetRect && cardPos && cardPos.mode === 'anchored';
  const isLast = index === steps.length - 1;

  return (
    <div className="tour-root">
      {targetRect ? (
        <div
          className="tour-spotlight"
          style={{
            top: Math.max(0, targetRect.top - 4),
            left: Math.max(0, targetRect.left - 4),
            width: targetRect.width + 8,
            height: targetRect.height + 8,
          }}
        />
      ) : <div className="tour-dim" />}
      <div
        ref={cardRef}
        tabIndex={-1}
        className={'tour-card' + (anchored ? ' anchored' : ' tour-center')}
        style={anchored ? { left: cardPos.left, top: cardPos.top } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-desc"
      >
        <div className="tour-top">
          <span className={'tour-badge' + (tourId === 'whatsnew' ? ' new' : '')}>{tour.badge} · {index + 1} / {steps.length}</span>
          <button type="button" className="tour-x" aria-label="关闭教程" onClick={() => finish('skip')}>✕</button>
        </div>
        <h2 id="tour-title">{step.title}</h2>
        <p id="tour-desc" className="tour-desc">{step.desc}</p>
        {step.bullets && step.bullets.length ? (
          <ul className="tour-bullets">
            {step.bullets.map((b) => <li key={b}>{b}</li>)}
          </ul>
        ) : null}
        <div className="tour-progress" aria-hidden="true">
          {steps.map((_, i) => <i key={i} className={i <= index ? 'on' : ''} />)}
        </div>
        <div className="tour-foot">
          <button type="button" className="tour-skip" onClick={() => finish('skip')}>{isLast ? '关闭' : '跳过教程'}</button>
          <div className="tour-nav">
            {index > 0 ? <button type="button" className="tour-btn" onClick={() => setIndex(index - 1)}>上一步</button> : null}
            <button
              type="button"
              className="tour-btn primary"
              onClick={() => { if (isLast) finish('done'); else setIndex(index + 1); }}
            >
              {isLast ? (step.finishLabel || tour.finishLabel) : (index === 0 ? '开始导览' : '下一步')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
