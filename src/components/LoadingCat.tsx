import type { LucideIcon } from 'lucide-react';
import { cx } from '../lib/cx';

/** Below this the cat cannot be made out. */
const MIN_SIZE = 16;

function Cat({ size = MIN_SIZE, className, 'aria-label': label }: { size?: number | string; className?: string; 'aria-label'?: string }) {
  const px = Math.max(Number(size) || MIN_SIZE, MIN_SIZE);
  return (
    <picture className={cx('loading-cat', className)}>
      {/* An animated image cannot slow down: with reduced motion, the still icon. */}
      <source srcSet={`${import.meta.env.BASE_URL}icon.png`} media="(prefers-reduced-motion: reduce)" />
      <img src={`${import.meta.env.BASE_URL}cat-loading.gif`} alt={label ?? ''} width={px} height={px} />
    </picture>
  );
}

/** The one loading animation of the app: the Fidelis cat. Takes an icon's props, so it goes wherever an icon does. */
export const LoadingCat = Cat as unknown as LucideIcon;
