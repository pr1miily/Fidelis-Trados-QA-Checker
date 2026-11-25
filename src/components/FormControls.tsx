import { useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X, type LucideIcon } from 'lucide-react';
import { cx } from '../lib/cx';
import { Kbd } from './Kbd';
import { useFloatingLayer } from './floatingLayer';

export function Checkbox({
  checked,
  indeterminate,
  onChange,
  label,
  description,
  disabled,
  className,
  id,
  ariaLabel,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean, event: React.ChangeEvent<HTMLInputElement>) => void;
  label?: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
  id?: string;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = Boolean(indeterminate) && !checked;
  }, [indeterminate, checked]);
  const input = (
    <input
      ref={ref}
      id={id}
      type="checkbox"
      className="checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={label ? undefined : ariaLabel}
      onChange={(e) => onChange(e.target.checked, e)}
      onClick={(e) => e.stopPropagation()}
    />
  );
  if (!label) return input;
  return (
    <label className={cx('check-row', disabled && 'is-disabled', className)}>
      {input}
      <span className="check-text">
        <span className="check-label">{label}</span>
        {description && <span className="check-desc">{description}</span>}
      </span>
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
  size = 'md',
  ariaLabel,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}) {
  const button = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ? undefined : ariaLabel}
      disabled={disabled}
      className={cx('toggle', `toggle-${size}`, checked && 'is-on')}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span className="toggle-thumb" />
    </button>
  );
  if (!label) return button;
  return (
    <label className={cx('toggle-row', disabled && 'is-disabled')}>
      {button}
      <span>{label}</span>
    </label>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** Shown on the right of the option in the list (e.g. counts), not in the closed select. */
  meta?: ReactNode;
}

/**
 * Dropdown with a floating list drawn by Fidelis (the native <select> list is drawn by
 * Windows and ignores the theme). The list is portaled to <body> and fixed-positioned,
 * so cards and dialogs never clip it; it opens upwards when there is more room above.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  disabled,
  className,
  id,
  'aria-label': ariaLabel,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const selectedIndex = options.findIndex((o) => o.value === value);
  const hasMeta = options.some((o) => o.meta !== undefined);

  const show = () => {
    if (disabled || options.length === 0) return;
    setActive(Math.max(0, selectedIndex));
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };
  const choose = (index: number) => {
    const option = options[index];
    close(true);
    if (option && option.value !== value) onChange(option.value);
  };
  useFloatingLayer(open, () => close(false));

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const trigger = triggerRef.current;
      const list = listRef.current;
      if (!trigger || !list) return;
      const r = trigger.getBoundingClientRect();
      const gap = 4;
      const margin = 8;
      const below = window.innerHeight - r.bottom - gap - margin;
      const above = r.top - gap - margin;
      const up = list.scrollHeight > below && above > below;
      list.style.minWidth = `${r.width}px`;
      list.style.maxHeight = `${Math.min(320, up ? above : below)}px`;
      list.style.top = up ? '' : `${r.bottom + gap}px`;
      list.style.bottom = up ? `${window.innerHeight - r.top + gap}px` : '';
      list.style.left = `${Math.max(margin, Math.min(r.left, window.innerWidth - list.offsetWidth - margin))}px`;
    };
    place();
    listRef.current?.focus();
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!listRef.current?.contains(target) && !triggerRef.current?.contains(target)) close(false);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onListKey = (event: React.KeyboardEvent) => {
    const last = options.length - 1;
    const moves: Record<string, number> = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last, PageDown: Math.min(last, active + 8), PageUp: Math.max(0, active - 8) };
    if (event.key in moves) setActive(moves[event.key]);
    else if (event.key === 'Enter' || event.key === ' ') choose(active);
    else if (event.key === 'Escape' || event.key === 'Tab') close(true);
    else if (event.key.length === 1) {
      // Type-ahead: jump to the next option starting with the typed character.
      const key = event.key.toLowerCase();
      const order = [...options.keys()].map((i) => (active + 1 + i) % options.length);
      const hit = order.find((i) => options[i].label.toLowerCase().startsWith(key));
      if (hit === undefined) return;
      setActive(hit);
    } else return;
    // Keep keys away from dialogs and app shortcuts while the list is open.
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <span className={cx('select-wrap', className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className={cx('select', open && 'is-open')}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={(event) => {
          if (!open && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
            event.preventDefault();
            show();
          }
        }}
      >
        {/* Every label sits in one grid cell, so the button is as wide as the longest option, like a native select. */}
        <span className="select-value">
          {options.map((option, index) => (
            <span key={option.value} className={cx(index !== selectedIndex && 'is-sizer')} aria-hidden={index !== selectedIndex || undefined}>
              {option.label}
            </span>
          ))}
        </span>
      </button>
      <ChevronDown size={14} className="select-chevron" aria-hidden />
      {open &&
        createPortal(
          <div ref={listRef} id={listId} className={cx('select-menu', hasMeta && 'has-meta')} role="listbox" tabIndex={-1} aria-activedescendant={`${listId}-${active}`} onKeyDown={onListKey}>
            {options.map((option, index) => (
              <div
                key={option.value}
                id={`${listId}-${index}`}
                data-index={index}
                role="option"
                aria-selected={index === selectedIndex}
                className={cx('select-option', index === active && 'is-active')}
                onMouseMove={() => index !== active && setActive(index)}
                onClick={() => choose(index)}
              >
                <span className="select-option-label" title={hasMeta ? option.label : undefined}>
                  {option.label}
                </span>
                {option.meta && <span className="select-option-meta">{option.meta}</span>}
                {/* With meta columns every row keeps the check's place, so the columns line up. */}
                {index === selectedIndex ? <Check size={14} className="select-option-check" aria-hidden /> : hasMeta && <span className="select-option-check" aria-hidden />}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </span>
  );
}

export function TextInput({
  icon: Icon,
  suffix,
  className,
  ref,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { icon?: LucideIcon; suffix?: ReactNode; ref?: Ref<HTMLInputElement> }) {
  return (
    <span className={cx('input-wrap', Icon && 'has-icon', className)}>
      {Icon && <Icon size={14} className="input-icon" aria-hidden />}
      <input ref={ref} className="input" {...rest} />
      {suffix && <span className="input-suffix">{suffix}</span>}
    </span>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search',
  kbd,
  className,
  ref,
  onKeyDown,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  kbd?: string;
  className?: string;
  ref?: Ref<HTMLInputElement>;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  ariaLabel?: string;
}) {
  return (
    <span className={cx('input-wrap has-icon search-input', className)}>
      <Search size={14} className="input-icon" aria-hidden />
      <input
        ref={ref}
        className="input"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.stopPropagation();
            onChange('');
          }
          onKeyDown?.(e);
        }}
        spellCheck={false}
      />
      {value ? (
        <button type="button" className="input-clear" aria-label="Clear search" onClick={() => onChange('')}>
          <X size={13} />
        </button>
      ) : (
        kbd && <Kbd className="input-kbd">{kbd}</Kbd>
      )}
    </span>
  );
}

export function NumberInput({
  value,
  onChange,
  min,
  max,
  unit,
  step = 1,
  width = 88,
  ariaLabel,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  unit?: string;
  step?: number;
  width?: number;
  ariaLabel?: string;
}) {
  return (
    // The unit's length sizes the room kept for it, so a short unit (%) leaves space for the digits.
    <span className="number-input" style={{ width, '--unit-chars': unit?.length ?? 0 } as React.CSSProperties}>
      <input
        type="number"
        className="input"
        value={Number.isFinite(value) ? value : ''}
        min={min}
        max={max}
        step={step}
        aria-label={ariaLabel}
        onChange={(e) => {
          const next = Number(e.target.value);
          if (!Number.isNaN(next)) onChange(next);
        }}
        onBlur={(e) => {
          let next = Number(e.target.value);
          if (min !== undefined && next < min) next = min;
          if (max !== undefined && next > max) next = max;
          if (next !== value) onChange(next);
        }}
      />
      {unit && <span className="number-unit">{unit}</span>}
    </span>
  );
}

export function Field({ label, help, children, htmlFor, className }: { label: ReactNode; help?: ReactNode; children: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cx('field', className)}>
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {help && <div className="field-help">{help}</div>}
    </div>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
  icon?: LucideIcon;
  title?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  ariaLabel,
}: {
  value: T;
  options: SegmentOption<T>[];
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  ariaLabel?: string;
}) {
  return (
    <div className={cx('segmented', `segmented-${size}`)} role="radiogroup" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          className={cx('segmented-item', option.value === value && 'is-active')}
          onClick={() => onChange(option.value)}
          title={option.title}
        >
          {option.icon && <option.icon size={14} aria-hidden />}
          <span>{option.label}</span>
          {option.count !== undefined && <span className="segmented-count num">{option.count.toLocaleString('en-US')}</span>}
        </button>
      ))}
    </div>
  );
}
