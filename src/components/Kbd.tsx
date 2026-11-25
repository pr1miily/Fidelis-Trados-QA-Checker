import type { ReactNode } from 'react';
import { cx } from '../lib/cx';

/** Keyboard shortcut hint, e.g. <Kbd>Ctrl+K</Kbd>. "+" separated keys render as separate caps. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  if (typeof children === 'string' && children.includes('+') && children.length > 1) {
    return (
      <span className={cx('kbd-group', className)}>
        {children.split('+').map((key, index) => (
          <kbd key={index} className="kbd">
            {key || '+'}
          </kbd>
        ))}
      </span>
    );
  }
  return <kbd className={cx('kbd', className)}>{children}</kbd>;
}
