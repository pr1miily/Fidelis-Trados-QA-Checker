import { useContext, useEffect, useRef } from 'react';
import { ScreenHiddenContext } from '../components/Modal';

export interface HotkeyOptions {
  enabled?: boolean;
  /** Also fire while focus is in a text field (default false). */
  allowInInputs?: boolean;
  preventDefault?: boolean;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (target as HTMLInputElement).type;
    return !['checkbox', 'radio', 'button', 'submit', 'range'].includes(type);
  }
  return false;
}

/** Matches combos like "mod+k", "shift+?", "f5", "ctrl+1", "escape", "r". "mod" = Ctrl (Cmd on macOS). */
export function matchesCombo(event: KeyboardEvent, combo: string): boolean {
  const parts = combo.toLowerCase().split('+');
  const key = parts[parts.length - 1];
  const wantMod = parts.includes('mod');
  const wantCtrl = parts.includes('ctrl') || (wantMod && !navigator.platform.toLowerCase().includes('mac'));
  const wantMeta = parts.includes('meta') || (wantMod && navigator.platform.toLowerCase().includes('mac'));
  const wantShift = parts.includes('shift');
  const wantAlt = parts.includes('alt');
  if (event.ctrlKey !== wantCtrl || event.metaKey !== wantMeta || event.altKey !== wantAlt) return false;
  const eventKey = event.key.toLowerCase();
  // Shifted symbols ("?") already encode Shift in event.key.
  if (key.length === 1 && !/[a-z0-9]/.test(key)) return eventKey === key;
  if (event.shiftKey !== wantShift) return false;
  if (key === 'esc' || key === 'escape') return eventKey === 'escape';
  return eventKey === key || event.code.toLowerCase() === `digit${key}` || event.code.toLowerCase() === `key${key}`;
}

/** Registers global keyboard shortcuts. Handlers always see the latest closure. */
export function useHotkeys(bindings: Record<string, (event: KeyboardEvent) => void>, options: HotkeyOptions = {}): void {
  const { allowInInputs = false, preventDefault = true } = options;
  // A screen kept open while another shows (AppShell) has no shortcuts meanwhile: they belong to the screen shown.
  const enabled = (options.enabled ?? true) && !useContext(ScreenHiddenContext);
  const ref = useRef(bindings);
  ref.current = bindings;

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const typing = isTypingTarget(event.target);
      for (const [combo, handler] of Object.entries(ref.current)) {
        if (!matchesCombo(event, combo)) continue;
        const hasModifier = /(mod|ctrl|meta|alt)\+/.test(combo) || /^f\d+$/.test(combo) || combo === 'escape';
        if (typing && !allowInInputs && !hasModifier) continue;
        if (preventDefault) event.preventDefault();
        handler(event);
        return;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, allowInInputs, preventDefault]);
}
