import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/cx';
import { useFloatingLayer } from './floatingLayer';

/** The popovers open now, the last opened last. */
const openStack: symbol[] = [];

/** The horizontal span a panel in the page can be seen in: the window, narrowed by every ancestor that clips its overflow. */
function visibleSpan(el: Element): { left: number; right: number } {
  let left = 0;
  let right = window.innerWidth;
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (getComputedStyle(box).overflowX === 'visible') continue;
    const rect = box.getBoundingClientRect();
    left = Math.max(left, rect.left);
    right = Math.min(right, rect.right);
  }
  return { left, right };
}

/** Anchored dropdown panel. Closes on outside click and Escape. */
export function Popover({
  trigger,
  children,
  align = 'start',
  width,
  className,
  open: controlledOpen,
  onOpenChange,
  placement = 'down',
  fixed = false,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'start' | 'end';
  width?: number;
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** 'up': opens above the trigger, in a layer of its own, so a scrolling bar at the bottom of a panel does not clip it. */
  placement?: 'down' | 'up';
  /**
   * In a layer of its own above the page (a portal, fixed to the window), below the trigger or above it when there is
   * no room, kept beside the trigger while anything scrolls: a scrolling container (a dialog's body, another popover's
   * list) never clips it.
   */
  fixed?: boolean;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const portal = fixed || placement === 'up';
  useFloatingLayer(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const self = Symbol('popover');
    openStack.push(self);
    const onDown = (event: MouseEvent) => {
      const target = event.target as Element;
      // A Select's options and a popover in a layer of its own (opened from this panel) are outside it in the page: a click there stays in.
      if (target.closest?.('.select-menu, .popover.is-layer')) return;
      if (ref.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      // Escape closes the popover opened last (a File list inside the Filters menu, not the menu with it).
      if (event.key === 'Escape' && openStack[openStack.length - 1] === self) {
        event.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      openStack.splice(openStack.indexOf(self), 1);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  // A panel that would leave the window, or a scrolling area that clips it (the screen's content beside the sidebar),
  // opens towards the other edge of its trigger.
  const [flipped, setFlipped] = useState(false);
  useLayoutEffect(() => {
    if (!open) {
      setFlipped(false);
      return;
    }
    const panel = panelRef.current;
    if (portal && panel) {
      const place = () => {
        const anchor = ref.current?.getBoundingClientRect();
        if (!anchor) return;
        const gap = 6;
        const margin = 8;
        const below = window.innerHeight - anchor.bottom - gap - margin;
        const above = anchor.top - gap - margin;
        const up = placement === 'up' || (panel.scrollHeight > below && above > below);
        Object.assign(panel.style, {
          top: up ? 'auto' : `${anchor.bottom + gap}px`,
          bottom: up ? `${window.innerHeight - anchor.top + gap}px` : 'auto',
          maxHeight: `${Math.max(120, up ? above : below)}px`,
          left: `${Math.max(margin, Math.min(align === 'start' ? anchor.left : anchor.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - margin))}px`,
        });
      };
      place();
      window.addEventListener('resize', place);
      window.addEventListener('scroll', place, true);
      return () => {
        window.removeEventListener('resize', place);
        window.removeEventListener('scroll', place, true);
      };
    }
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const span = visibleSpan(panel);
    if (align === 'start' ? rect.right > span.right : rect.left < span.left) setFlipped(true);
  }, [open, align, placement, portal]);
  const side = flipped ? (align === 'start' ? 'end' : 'start') : align;

  const close = () => setOpen(false);
  const panel = open && (
    <div ref={panelRef} className={cx('popover', portal ? 'is-layer' : `popover-${side}`, className)} style={width ? { width } : undefined} role="dialog">
      {typeof children === 'function' ? children(close) : children}
    </div>
  );
  return (
    <div className="popover-anchor" ref={ref}>
      {trigger({ open, toggle: () => setOpen(!open) })}
      {portal ? panel && createPortal(panel, document.body) : panel}
    </div>
  );
}

export interface MenuItem {
  label: ReactNode;
  icon?: React.ComponentType<{ size?: number }>;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: ReactNode;
}

export function MenuList({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  return (
    <div className="menu" role="menu">
      {items.map((item, index) => (
        <button
          key={index}
          type="button"
          role="menuitem"
          className={cx('menu-item', item.danger && 'is-danger')}
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
        >
          {item.icon && <item.icon size={14} />}
          <span className="menu-label">{item.label}</span>
          {item.hint && <span className="menu-hint">{item.hint}</span>}
        </button>
      ))}
    </div>
  );
}
