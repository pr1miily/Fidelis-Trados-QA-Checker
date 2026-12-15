import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Severity, TextRange } from '../models';
import { cx } from '../lib/cx';
import { highlightSpans, tokenizeSegment } from '../lib/segmentText';
import { codePointsOf } from '../qa/engine/text';
import { entityCharacter } from '../qa/segmentEditing';
import { SEVERITY_META, SeverityBadge } from './Badges';

// A character kept as a tag (&#x1f381;) is named with the character it stands for and its code point.
const tagTitle = (tag: string) => {
  const char = entityCharacter(tag);
  return char ? `Tag ${tag}: ${char} (${codePointsOf(char)})` : 'Tag';
};

const WHITESPACE: Record<string, { mark: string; title: string }> = {
  ' ': { mark: '·', title: 'Space' },
  ' ': { mark: '°', title: 'No-break space (U+00A0)' },
  ' ': { mark: '°', title: 'Narrow no-break space (U+202F)' },
  '\t': { mark: '→', title: 'Tab' },
  // Invisible characters: shown only inside a highlight (a finding or a correction about them).
  '\u00AD': { mark: '¬', title: 'Soft hyphen (U+00AD)' },
  '\u200B': { mark: '◦', title: 'Zero-width space (U+200B)' },
  '\u200C': { mark: '◦', title: 'Zero-width non-joiner (U+200C)' },
  '\u200D': { mark: '◦', title: 'Zero-width joiner (U+200D)' },
  '\u200E': { mark: '◦', title: 'Left-to-right mark (U+200E)' },
  '\u200F': { mark: '◦', title: 'Right-to-left mark (U+200F)' },
  '\u2060': { mark: '◦', title: 'Word joiner (U+2060)' },
  '\uFEFF': { mark: '◦', title: 'Zero-width no-break space (U+FEFF)' },
};

/** Whitespace is worth marking when it is the issue itself: leading/trailing, doubled or special spaces, invisible characters. */
function hasNotableWhitespace(text: string): boolean {
  return /^\s+$|^\s|\s$|\s\s|[  \t\u00AD\u200B-\u200F\u2060\uFEFF]/.test(text);
}

function renderText(text: string, showWhitespace: boolean, keyPrefix: string): ReactNode {
  if (!showWhitespace) return text;
  const out: ReactNode[] = [];
  let buffer = '';
  [...text].forEach((char, index) => {
    const ws = WHITESPACE[char];
    if (ws) {
      if (buffer) out.push(buffer);
      buffer = '';
      out.push(
        <span key={`${keyPrefix}-${index}`} className={cx('ws', char !== ' ' && 'ws-special')} title={ws.title}>
          {ws.mark}
        </span>,
      );
    } else {
      buffer += char;
    }
  });
  if (buffer) out.push(buffer);
  return out;
}

/** One finding's highlights in a segment shown with others (Translation details). */
export interface HighlightFinding {
  id: string;
  severity: Severity;
  /** Shown in the tooltip and the list of a highlight, e.g. "Double space". */
  label: string;
  ranges: TextRange[];
}

const SEVERITY_RANK: Record<Severity, number> = { error: 3, warning: 2, info: 1 };

/**
 * Renders a segment with tags/placeholders as chips and issue ranges highlighted.
 * Spacing problems inside highlights are made visible (· space, ° no-break space).
 *
 * With `findings`, the ranges of several findings are combined: overlapping text gets one highlight in the
 * highest severity with the number of findings, a tooltip naming them, and (with `onSelectFinding`) a click
 * or Enter that selects the finding, or lists them to choose one. The selected finding's ranges are emphasized.
 */
export function SegmentText({
  text,
  highlights = [],
  showWhitespace = false,
  className,
  tone = 'issue',
  severity,
  findings,
  selectedId,
  onSelectFinding,
  emptyLabel = 'Empty translation',
}: {
  text: string;
  highlights?: TextRange[];
  showWhitespace?: boolean;
  className?: string;
  tone?: 'issue' | 'suggestion';
  /** Colours `highlights` by the finding's severity (default: the issue colour). */
  severity?: Severity;
  findings?: HighlightFinding[];
  selectedId?: string;
  onSelectFinding?: (id: string) => void;
  emptyLabel?: string;
}) {
  // The highlight whose findings are listed to choose from (its start offset).
  const [open, setOpen] = useState<{ at: number; ids: string[]; keyboard: boolean } | null>(null);
  useEffect(() => setOpen(null), [text]);
  // Opened with the keyboard: focus goes to the first finding of the list.
  const listRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (open?.keyboard) listRef.current?.querySelector('button')?.focus();
  }, [open]);
  if (!text) return <span className={cx('seg-text', 'is-empty', className)}>{emptyLabel}</span>;

  const list: HighlightFinding[] = findings ?? [{ id: '', severity: severity ?? 'error', label: '', ranges: highlights }];
  const byId = new Map(list.map((f) => [f.id, f]));
  const ranges = list
    .flatMap((f) => f.ranges)
    .map((h) => ({ start: Math.max(0, Math.min(text.length, h.start)), end: Math.max(0, Math.min(text.length, h.end)) }))
    .filter((h) => h.end >= h.start);
  const carets = ranges.filter((r) => r.start === r.end).map((r) => r.start);
  const spans = highlightSpans(text, list);
  // Judged on each whole range: a piece cut at a tag ("Đã áp dụng ") must not look like a trailing-space issue.
  const notable = ranges.filter((r) => r.end > r.start && hasNotableWhitespace(text.slice(r.start, r.end)));
  const showsWhitespace = (start: number, end: number) => notable.some((r) => start < r.end && end > r.start);
  const interactive = Boolean(findings && onSelectFinding);

  const toneClass = (ids: string[]) => {
    if (tone === 'suggestion') return 'seg-hl-suggestion';
    if (!findings && !severity) return 'seg-hl-issue';
    const top = ids.map((id) => byId.get(id)!.severity).sort((a, b) => SEVERITY_RANK[b] - SEVERITY_RANK[a])[0];
    return `seg-hl-${top}`;
  };
  const describe = (ids: string[]) => {
    const lines = ids.map((id) => byId.get(id)!).map((f) => `${SEVERITY_META[f.severity].label} · ${f.label}`);
    return ids.length > 1 ? `${ids.length} issues:\n${lines.join('\n')}` : lines[0];
  };
  const activate = (at: number, ids: string[], keyboard: boolean) => {
    if (ids.length === 1) {
      setOpen(null);
      onSelectFinding?.(ids[0]);
    } else {
      setOpen(open?.at === at ? null : { at, ids, keyboard });
    }
  };
  // Escape closes the list only, not the details panel around it.
  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return false;
    event.stopPropagation();
    setOpen(null);
    return true;
  };
  /** Props of a highlighted piece: [start, end) of the text inside a highlight covered by `ids`. */
  const markProps = (ids: string[], at: number, start: number, end: number, spanEnd: number) => ({
    className: cx(
      'seg-hl',
      toneClass(ids),
      selectedId !== undefined && ids.includes(selectedId) && 'is-selected',
      // Two highlights of different findings meet: keep the boundary visible.
      start === at && spans.some((s) => s.end === at) && 'is-joined',
      open?.at === at && 'is-open',
    ),
    'data-count': findings && ids.length > 1 && end === spanEnd ? ids.length : undefined,
    title: findings ? describe(ids) : undefined,
    ...(interactive
      ? {
          role: 'button',
          tabIndex: 0,
          'aria-label': describe(ids).replace(/\n/g, '; '),
          'aria-expanded': ids.length > 1 ? open?.at === at : undefined,
          onClick: () => activate(at, ids, false),
          onKeyDown: (event: KeyboardEvent) => {
            if (closeOnEscape(event) || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            activate(at, ids, true);
          },
        }
      : {}),
  });

  const nodes: ReactNode[] = [];
  const pushCaret = (position: number) => {
    if (carets.includes(position)) nodes.push(<span key={`caret-${position}-${nodes.length}`} className="seg-caret" aria-label="Missing content here" />);
  };

  tokenizeSegment(text).forEach((token, tokenIndex) => {
    pushCaret(token.start);
    if (token.kind !== 'text') {
      // A tag is one unit: highlighted by every finding that covers part of it.
      const over = spans.filter((s) => token.start < s.end && token.end > s.start);
      const ids = [...new Set(over.flatMap((s) => s.ids))];
      const props = ids.length > 0 ? markProps(ids, over[0].start, token.start, token.end, token.end) : null;
      nodes.push(
        <span
          key={`t${tokenIndex}`}
          {...props}
          className={cx(token.kind === 'tag' ? 'seg-tag' : 'seg-ph', props?.className)}
          title={props?.title ?? (token.kind === 'tag' ? tagTitle(token.text) : 'Placeholder')}
        >
          {token.text}
        </span>,
      );
      return;
    }
    // Split text tokens on highlight boundaries.
    const cuts = new Set<number>([token.start, token.end]);
    for (const s of spans) {
      if (s.start > token.start && s.start < token.end) cuts.add(s.start);
      if (s.end > token.start && s.end < token.end) cuts.add(s.end);
    }
    for (const c of carets) if (c > token.start && c < token.end) cuts.add(c);
    const points = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i < points.length - 1; i++) {
      const start = points[i];
      const end = points[i + 1];
      if (i > 0) pushCaret(start);
      const piece = text.slice(start, end);
      const span = spans.find((s) => s.start <= start && s.end >= end);
      if (span) {
        nodes.push(
          <mark key={`h${tokenIndex}-${i}`} {...markProps(span.ids, span.start, start, end, span.end)}>
            {renderText(piece, showWhitespace || showsWhitespace(start, end), `h${tokenIndex}-${i}`)}
          </mark>,
        );
      } else {
        nodes.push(<span key={`s${tokenIndex}-${i}`}>{renderText(piece, showWhitespace, `s${tokenIndex}-${i}`)}</span>);
      }
    }
  });
  pushCaret(text.length);

  const shown = open?.ids.filter((id) => byId.has(id)) ?? [];
  return (
    <>
      <span className={cx('seg-text', className)}>{nodes}</span>
      {interactive && shown.length > 1 && (
        <span ref={listRef} className="seg-hl-list" role="group" aria-label={`${shown.length} issues on this text`} onKeyDown={closeOnEscape}>
          {shown.map((id) => {
            const f = byId.get(id)!;
            return (
              <button
                key={id}
                type="button"
                className={cx('seg-hl-option', id === selectedId && 'is-selected')}
                aria-pressed={id === selectedId}
                onClick={() => {
                  setOpen(null);
                  onSelectFinding?.(id);
                }}
              >
                <SeverityBadge severity={f.severity} compact />
                <span>{f.label}</span>
              </button>
            );
          })}
        </span>
      )}
    </>
  );
}
