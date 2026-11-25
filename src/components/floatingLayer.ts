import { useContext, useEffect, useRef } from 'react';
import { ScreenHiddenContext } from './Modal';

/*
 * Floating layers (Select lists, popovers and the menus in them) close when what they belong to goes away, not only on
 * a click elsewhere in the page: when the screen changes (also from the Trados sidebar pane, which is another page),
 * when their screen is hidden (screens kept while hidden: QA History, Analytics, Termbases), and when the window loses
 * focus (a click in Trados outside the Fidelis view). Otherwise a list opened on one screen stays over the next.
 */

const open = new Set<() => void>();

/** Closes every floating layer open (a screen change). */
export function closeFloatingLayers(): void {
  for (const close of [...open]) close();
}

/** Registers an open floating layer: `close` is called when it should go away. */
export function useFloatingLayer(isOpen: boolean, close: () => void): void {
  const hidden = useContext(ScreenHiddenContext);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (isOpen && hidden) closeRef.current();
  }, [isOpen, hidden]);
  useEffect(() => {
    if (!isOpen) return;
    const onClose = () => closeRef.current();
    open.add(onClose);
    window.addEventListener('blur', onClose);
    return () => {
      open.delete(onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [isOpen]);
}
