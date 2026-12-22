// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useRef } from 'react';

/**
 * 底部弹层「下滑关闭」手势。
 * - 只在 ≤760px 生效
 * - 仅当内容已滚到顶部时才响应（避免和内部滚动打架）
 * - 拖动超过 25% 高度（最大 160px）或快速下滑 → 关闭，否则回弹
 */
export function useDragClose(onClose) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let startY = 0, dy = 0, dragging = false, t0 = 0;

    const isMobile = () => window.matchMedia('(max-width: 760px)').matches;

    const onStart = (e) => {
      if (!isMobile()) return;
      if (el.scrollTop > 0) return;         // 已经滚下去了，不接管
      const t = e.touches ? e.touches[0] : e;
      startY = t.clientY;
      dy = 0;
      dragging = true;
      t0 = Date.now();
      el.style.transition = 'none';
    };

    const onMove = (e) => {
      if (!dragging) return;
      const t = e.touches ? e.touches[0] : e;
      dy = t.clientY - startY;
      if (dy <= 0) {                        // 向上拖 → 不响应
        el.style.transform = '';
        return;
      }
      if (e.cancelable) e.preventDefault();
      const damp = dy > 0 ? dy : 0;
      el.style.transform = `translateY(${damp}px)`;
      el.style.opacity = String(Math.max(0.55, 1 - damp / 600));
    };

    const finish = () => {
      if (!dragging) return;
      dragging = false;
      el.style.transition = '';
      el.style.opacity = '';
      const limit = Math.min(160, el.offsetHeight * 0.25);
      const fast = Date.now() - t0 < 260 && dy > 60;
      if (dy > limit || fast) {
        el.style.transform = 'translateY(100%)';
        setTimeout(onClose, 120);
      } else {
        el.style.transform = '';
      }
    };

    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', finish);
    el.addEventListener('touchcancel', finish);

    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', finish);
      el.removeEventListener('touchcancel', finish);
    };
  }, [onClose]);

  return ref;
}
