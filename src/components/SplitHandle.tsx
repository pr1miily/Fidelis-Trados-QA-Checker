import { useCallback, useState, type CSSProperties, type RefObject } from 'react';

const MIN_PANEL = 340;
/** Space kept for the table on the left. */
const MIN_MAIN = 360;

function readWidth(key: string, fallback: number): number {
  try {
    const value = Number(window.localStorage.getItem(key));
    return Number.isFinite(value) && value >= MIN_PANEL ? value : fallback;
  } catch {
    return fallback;
  }
}

/** Width of a right-hand side panel that the user can drag; remembered per viewer. */
export function usePanelWidth(storageKey: string, fallback = 440) {
  const [width, setWidth] = useState(() => readWidth(storageKey, fallback));
  const save = useCallback(
    (next: number) => {
      setWidth(next);
      try {
        window.localStorage.setItem(storageKey, String(Math.round(next)));
      } catch {
        // Storage unavailable: the width is kept for this session only.
      }
    },
    [storageKey],
  );
  return { width, setWidth: save, style: { '--panel-width': `${width}px` } as CSSProperties };
}

/**
 * Vertical drag handle between a main area and a right-hand panel (grid column). Drag it, or
 * focus it and use the arrow keys.
 */
export function SplitHandle({ containerRef, width, onChange }: { containerRef: RefObject<HTMLElement | null>; width: number; onChange: (width: number) => void }) {
  const clamp = (value: number) => {
    const total = containerRef.current?.getBoundingClientRect().width ?? 1200;
    return Math.round(Math.max(MIN_PANEL, Math.min(total - MIN_MAIN, value)));
  };
  return (
    <div
      className="split-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the details panel"
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const right = containerRef.current?.getBoundingClientRect().right ?? window.innerWidth;
        onChange(clamp(right - e.clientX));
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onChange(clamp(width + 40));
        else if (e.key === 'ArrowRight') onChange(clamp(width - 40));
        else return;
        e.preventDefault();
      }}
    />
  );
}
