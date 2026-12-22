// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

/**
 * Reusable admin Select (self-drawn, theme-aware).
 * - options: [{ value, label, disabled? }]
 * - Props: value, onChange(value), ariaLabel, disabled, className
 * - Trigger is a combobox; menu is rendered in a body portal with fixed positioning
 *   so cards/overflow containers never clip it. Supports mouse, Up/Down/Home/End,
 *   Enter/Space, Escape, outside-click close and viewport repositioning.
 */
export default function Select({ value, options = [], onChange, ariaLabel, disabled = false, className = '' }) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [pos, setPos] = useState(null);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const uid = useId().replace(/:/g, '');
  const listId = 'ui-select-list-' + uid;
  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;
  const enabledIndices = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);

  const updatePosition = () => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(r.width, 210);
    const left = clamp(r.left, 8, Math.max(8, window.innerWidth - width - 8));
    const estimate = Math.min(options.length, 8) * 36 + 10;
    let top = r.bottom + 6;
    if (top + estimate > window.innerHeight - 8 && r.top - estimate - 6 > 8) top = r.top - estimate - 6;
    top = clamp(top, 8, Math.max(8, window.innerHeight - 120));
    setPos({ left, top, width, maxHeight: Math.max(120, Math.min(310, window.innerHeight - top - 8)) });
  };

  const openMenu = () => {
    if (disabled) return;
    updatePosition();
    setActiveIndex(-1);
    setOpen(true);
  };
  const closeMenu = (focus = false) => {
    setOpen(false);
    if (focus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return undefined;
    const onDocPointerDown = (e) => {
      if (rootRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onViewportChange = () => updatePosition();
    document.addEventListener('pointerdown', onDocPointerDown, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, options.length]);

  const choose = (opt) => {
    if (!opt || opt.disabled) return;
    setOpen(false);
    if (opt.value !== value) onChange?.(opt.value);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };
  const move = (dir) => {
    if (!open) { openMenu(); return; }
    if (!enabledIndices.length) return;
    let p = enabledIndices.indexOf(activeIndex);
    if (p < 0) p = dir > 0 ? -1 : 0;
    setActiveIndex(enabledIndices[(p + dir + enabledIndices.length) % enabledIndices.length]);
  };
  const onKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openMenu(); else move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (!open) openMenu(); else move(-1); }
    else if (e.key === 'Home' && open) { e.preventDefault(); setActiveIndex(enabledIndices[0] ?? -1); }
    else if (e.key === 'End' && open) { e.preventDefault(); setActiveIndex(enabledIndices[enabledIndices.length - 1] ?? -1); }
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) openMenu();
      else if (options[activeIndex] && !options[activeIndex].disabled) choose(options[activeIndex]);
    } else if (e.key === 'Escape') { if (open) { e.preventDefault(); closeMenu(); } }
    else if (e.key === 'Tab') { if (open) setOpen(false); }
  };

  return (
    <div ref={rootRef} className={'ui-select' + (open ? ' open' : '') + (disabled ? ' disabled' : '') + (className ? ' ' + className : '')}>
      <button
        ref={triggerRef}
        type="button"
        className="ui-select-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span className="ui-select-value">{selected ? selected.label : ''}</span>
        <svg className="ui-select-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
      </button>
      {open && pos ? createPortal(
        <div ref={menuRef} id={listId} role="listbox" aria-label={ariaLabel} className="ui-select-menu" style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }} onMouseDown={(e) => e.preventDefault()}>
          {options.map((opt, i) => {
            const isSelected = opt.value === value;
            const isActive = i === activeIndex;
            return (
              <button
                key={String(opt.value)}
                id={`${listId}-opt-${i}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                disabled={!!opt.disabled}
                tabIndex={-1}
                className={'ui-select-option' + (isSelected ? ' selected' : '') + (isActive ? ' active' : '')}
                onMouseEnter={() => { if (!opt.disabled) setActiveIndex(i); }}
                onClick={() => choose(opt)}
              >
                <span className="ui-select-option-label">{opt.label}</span>
                {isSelected ? <svg className="ui-select-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5" /></svg> : null}
              </button>
            );
          })}
        </div>,
        document.body
      ) : null}
    </div>
  );
}
