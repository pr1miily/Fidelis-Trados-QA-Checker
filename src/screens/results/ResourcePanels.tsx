import { Fragment, useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, ClipboardCopy, Database, RefreshCw, Replace, TextCursorInput } from 'lucide-react';
import type { ProjectFile, TextRange, TradosProject } from '../../models';
import { services } from '../../services';
import { useAppStore } from '../../state/appStore';
import { diffMiddle, diffWords, stripTags } from '../../lib/segmentText';
import { segmentEditKey } from '../../qa/recheck';
import { toEditable } from '../../qa/segmentEditing';
import { termPresent, type TermHit } from '../../qa/engine/terminology';
import { compareTmTarget, type TmMatch, type TmSearch, type TmTargetMatch } from '../../qa/engine/translationMemory';
import { Badge } from '../../components/Badges';
import { Button } from '../../components/Button';
import { CatLoader } from '../../components/Layout';
import { SegmentText } from '../../components/SegmentText';

/** The segment the panels look up: the selected finding's segment, or a selected segment row. */
export interface LookupSegment {
  file: ProjectFile;
  paragraphUnitId: string;
  segmentId: string;
  source: string;
  target: string;
  /** The text the QA run searched the TM and termbases with (the source without any of its tags). */
  lookupSource?: string;
  /** The translation without its tags, as the TM check compared it. */
  lookupTarget?: string;
  sourceLanguage: string;
  targetLanguage: string;
}

// Without the run's texts: the display text without its tags, emoji tags (&#x274c;) included.
const withoutTags = (text: string) => stripTags(text).replace(/&#x[0-9a-f]+;|&#\d+;/gi, '');
const searchText = (segment: LookupSegment) => segment.lookupSource ?? withoutTags(segment.source).trim();

type Lookup<T> = { state: 'loading' } | { state: 'done'; value: T } | { state: 'error'; message: string };

// Results per project, language pair and source text. Cleared by Refresh, and dropped when the project's
// resources change in Trados (they are in the key); saving a segment keeps them (no re-search, same scroll).
const cache = new Map<string, unknown>();
const CACHE_LIMIT = 400;

function useLookup<T>(key: string | null, run: () => Promise<T>, refresh: number): Lookup<T> | null {
  const [result, setResult] = useState<{ key: string; lookup: Lookup<T> } | null>(null);
  const latest = useRef<string | null>(null);
  useEffect(() => {
    latest.current = key;
    if (!key) return;
    if (cache.has(key)) {
      setResult({ key, lookup: { state: 'done', value: cache.get(key) as T } });
      return;
    }
    setResult({ key, lookup: { state: 'loading' } });
    run().then(
      (value) => {
        cache.set(key, value);
        // Bounded: the oldest results go first (a long review session would otherwise keep every segment's).
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        // A late answer for a segment that is no longer selected is dropped.
        if (latest.current === key) setResult({ key, lookup: { state: 'done', value } });
      },
      (error) => {
        if (latest.current === key) setResult({ key, lookup: { state: 'error', message: error instanceof Error ? error.message : String(error) } });
      },
    );
    // run changes with every render; key and refresh decide when to search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refresh]);
  return result && result.key === key ? result.lookup : null;
}

/** The target indicator of a TM match: kept apart from the score, which compares the sources. */
const TARGET_MATCH: Record<TmTargetMatch, { label: string; tone: 'success' | 'warning'; title: string }> = {
  same: { label: 'Target matches', tone: 'success', title: 'The segment has the translation of this TM match.' },
  different: { label: 'Target differs', tone: 'warning', title: 'The segment is translated differently from this TM match. The source score is not affected.' },
};

const NOT_EDITABLE ='Edit translation is available for segments with findings. Open this segment in the Trados Editor to change it.';

const MIN_HEIGHT = 80;
const MAX_HEIGHT = 640;
const DEFAULT_HEIGHT = 260;
const clampHeight = (value: number) => Math.round(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, value)));

/** Height of the panels' lists, set with the drag handle under them; remembered per viewer. */
function usePanelHeight(storageKey: string): [number, (height: number) => void] {
  const [height, setHeight] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      return saved > 0 ? clampHeight(saved) : DEFAULT_HEIGHT;
    } catch {
      return DEFAULT_HEIGHT;
    }
  });
  const save = (next: number) => {
    setHeight(clampHeight(next));
    try {
      localStorage.setItem(storageKey, String(clampHeight(next)));
    } catch {
      // Not remembered.
    }
  };
  return [height, save];
}

/** Horizontal drag handle under the panels, resizing both: drag it, or focus it and use the arrow keys (Home / End: smallest / largest). */
function HeightHandle({ height, onChange, label }: { height: number; onChange: (height: number) => void; label: string }) {
  const start = useRef<{ y: number; height: number } | null>(null);
  return (
    <div
      className="resource-resize"
      role="separator"
      aria-orientation="horizontal"
      aria-label={label}
      aria-valuenow={height}
      aria-valuemin={MIN_HEIGHT}
      aria-valuemax={MAX_HEIGHT}
      tabIndex={0}
      onPointerDown={(e) => {
        start.current = { y: e.clientY, height };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
      }}
      onPointerMove={(e) => {
        if (start.current && e.currentTarget.hasPointerCapture(e.pointerId)) onChange(start.current.height + e.clientY - start.current.y);
      }}
      onPointerUp={() => {
        start.current = null;
      }}
      onKeyDown={(e) => {
        const next = { ArrowUp: height - 20, ArrowDown: height + 20, Home: MIN_HEIGHT, End: MAX_HEIGHT }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        onChange(next);
      }}
    />
  );
}

function usePanelOpen(storageKey: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(storageKey) !== '0';
    } catch {
      return true;
    }
  });
  const toggle = () =>
    setOpen((value) => {
      try {
        localStorage.setItem(storageKey, value ? '0' : '1');
      } catch {
        // Not remembered.
      }
      return !value;
    });
  return [open, toggle];
}

const rangesOf = (text: string, term: string): TextRange[] => {
  const ranges: TextRange[] = [];
  const lower = text.toLocaleLowerCase();
  const needle = term.toLocaleLowerCase();
  for (let i = needle ? lower.indexOf(needle) : -1; i >= 0; i = lower.indexOf(needle, i + needle.length)) ranges.push({ start: i, end: i + needle.length });
  return ranges;
};

/** onOpenEditor opens Edit translation for the segment; without it the segment cannot be edited here (no finding). */
/**
 * The TM matches and termbase entries of a segment, searched in the project's own TMs and termbases through Trados
 * (read-only), with the text the QA run searched. Shared by the Translation panels and the Translation context: one
 * search per segment, kept in one cache. `enabled`: which lookups to run (the settings, or the user asking).
 */
export function useSegmentLookups(project: TradosProject, segment: LookupSegment | null, enabled: { tm: boolean; termbase: boolean }) {
  const tmIgnoreCase = useAppStore((s) => s.config.checks['terminology.tmConsistency']?.options.ignoreCase);
  const tmMinMatch = useAppStore((s) => s.config.checks['terminology.tmConsistency']?.options.minMatch);
  // An entry changed in Termbase Management: the termbase is searched again.
  const terminologyRevision = useAppStore((s) => s.terminologyRevision);
  const [refresh, setRefresh] = useState(0);
  const lookups = services.lookups;
  // The same text as the QA run searched, so a TM finding shows the match it was found with.
  const source = segment ? searchText(segment) : '';
  // Matches from 70%, or from the TM check's lower threshold.
  const minScore = typeof tmMinMatch === 'number' ? Math.min(70, tmMinMatch) : 70;
  const resources = (project.resources ?? []).map((r) => `${r.kind}:${r.name}:${r.enabled}:${r.uri ?? r.path ?? ''}`).join('|');
  const base = segment && source.trim() ? `${project.id}\u0001${resources}\u0001${segment.sourceLanguage}\u0001${segment.targetLanguage}\u0001${minScore}\u0001${source}` : null;
  const tmKey = enabled.tm && lookups && base ? `tm\u0001${base}` : null;
  const termKey = enabled.termbase && lookups && base ? `tb\u0001${terminologyRevision}\u0001${base}` : null;
  const tm = useLookup<TmSearch>(tmKey, () => lookups!.tm.lookup(project, segment!.sourceLanguage, segment!.targetLanguage, [source], minScore, () => undefined), refresh);
  const terms = useLookup<{ hits: TermHit[] }>(termKey, async () => ({ hits: (await lookups!.terminology.lookup(project, segment!.sourceLanguage, segment!.targetLanguage, [source], () => undefined)).get(source) ?? [] }), refresh);
  const reload = () => {
    for (const key of [tmKey, termKey]) if (key) cache.delete(key);
    setRefresh((n) => n + 1);
  };
  // The segment's translation as the TM consistency check compares it with the TM targets.
  const translation = segment ? (segment.lookupTarget ?? withoutTags(segment.target)).trim() : '';
  return { tm, terms, tmKey, termKey, source, translation, minScore, ignoreCase: tmIgnoreCase !== false, reload, available: Boolean(lookups) };
}

export function ResourcePanels({ project, segment, onOpenEditor }: { project: TradosProject; segment: LookupSegment | null; onOpenEditor?: () => boolean }) {
  const settings = useAppStore((s) => s.settings);
  const confirm = useAppStore((s) => s.confirm);
  const toast = useAppStore((s) => s.toast);
  const setDraft = useAppStore((s) => s.setSegmentDraft);
  const [hiddenTms, setHiddenTms] = useState<Set<string>>(new Set());
  const [hiddenTermbases, setHiddenTermbases] = useState<Set<string>>(new Set());
  const [tmOpen, toggleTm] = usePanelOpen('martell.tmPanelOpen');
  const [termOpen, toggleTerm] = usePanelOpen('martell.termPanelOpen');
  const [height, setHeight] = usePanelHeight('martell.resourcePanelHeight');
  const lookups = services.lookups;
  const { tm, terms, tmKey, termKey, source, translation, minScore, ignoreCase, reload } = useSegmentLookups(project, segment, { tm: settings.tmLookup, termbase: settings.termLookup });

  if (!settings.tmLookup && !settings.termLookup) return null;

  const copy = async (text: string) => {
    await services.platform.copyText(text);
    toast({ tone: 'success', title: 'Copied' });
  };

  /** Puts text into the segment editor: the open editor at its cursor, otherwise a draft that Edit translation resumes. */
  const toEditor = async (text: string, replace: boolean) => {
    if (!segment) return;
    const open = document.querySelector<HTMLTextAreaElement>(`.segment-editor[data-segment-key="${CSS.escape(segmentEditKey(segment.file.id, segment.paragraphUnitId, segment.segmentId))}"] textarea`);
    // The editor is a React-controlled field: set the value the way typing does.
    const type = (field: HTMLTextAreaElement, value: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.focus();
    };
    if (open && !replace) {
      type(open, open.value.slice(0, open.selectionStart) + text + open.value.slice(open.selectionEnd));
      return;
    }
    try {
      const current = (await services.documents.getSegments(project, segment.file)).segments.find((s) => s.paragraphUnitId === segment.paragraphUnitId && s.id === segment.segmentId);
      if (current?.trados?.changes?.length) throw new Error('This segment has tracked changes: accept or reject them first (Edit translation in the details panel), then insert the text.');
      if (!current?.trados?.editable) throw new Error(current?.trados?.reason ? `Fidelis cannot edit this segment because ${current.trados.reason}.` : 'This segment cannot be edited in Fidelis.');
      const editable = toEditable(current.trados.tokens);
      // TM text has no real tags: tags it already shows as text (such as {0}) stay where they are; the segment's other
      // tags go at the end, to be moved into place before saving.
      let rest = text;
      const missing = editable.markers.filter((m) => {
        const at = rest.indexOf(m);
        if (at < 0) return true;
        rest = rest.slice(0, at) + rest.slice(at + m.length);
        return false;
      });
      const draft = replace ? `${text}${missing.length ? ` ${missing.join('')}` : ''}` : `${editable.text}${editable.text && !/\s$/.test(editable.text) ? ' ' : ''}${text}`;
      const move = replace && missing.length ? ' Move the tags at the end into place first.' : '';
      // Edit translation is open: the match replaces its text there (a draft would only show on Resume editing).
      if (open) {
        type(open, draft);
        toast({ tone: 'info', title: 'Match placed in the editor', description: `Check it, then save the edit.${move}` });
        return;
      }
      setDraft(segmentEditKey(segment.file.id, segment.paragraphUnitId, segment.segmentId), { text: draft, signature: current.trados.signature, confirmation: current.confirmation === 'notTranslated' || current.confirmation === 'draft' ? 'translated' : current.confirmation });
      const opened = onOpenEditor?.() ?? false;
      toast({ tone: 'info', title: replace ? 'Match placed in the editor' : 'Term added to the editor', description: `${opened ? 'Check it, then save the edit.' : 'Open Edit translation (Resume editing) to check and save it.'}${move}` });
    } catch (error) {
      toast({ tone: 'error', title: 'Could not open the segment for editing', description: error instanceof Error ? error.message : String(error), error, component: 'editor' });
    }
  };
  const apply = async (match: TmMatch) => {
    const ok = await confirm({ title: 'Use this TM translation?', message: `The translation of the segment is replaced in the editor by the ${match.score}% match of ${match.tm}. Nothing is saved until you save the edit.`, confirmLabel: 'Use match' });
    if (ok) await toEditor(match.target, true);
  };

  const unavailable = !lookups ? 'TM and termbase lookups need the Fidelis plug-in in Trados Studio, with a Trados project open.' : null;
  const tms = tm?.state === 'done' ? tm.value : null;
  const tmMatches = (tms?.matches.get(source) ?? []).filter((m) => !hiddenTms.has(m.tm)).sort((a, b) => b.score - a.score);
  const hits = terms?.state === 'done' ? terms.value.hits.filter((h) => !hiddenTermbases.has(h.termbase)) : [];
  const termbaseNames = terms?.state === 'done' ? [...new Set(terms.value.hits.map((h) => h.termbase))] : [];
  const toggleIn = (set: Set<string>, name: string) => {
    const next = new Set(set);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    return next;
  };

  return (
    <div className="resource-panels">
      {settings.tmLookup && (
        <section className="resource-panel" aria-label="Translation memory">
          <header className="resource-head">
            <button type="button" className="resource-toggle" onClick={toggleTm} aria-expanded={tmOpen}>
              {tmOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
              <Database size={14} aria-hidden /> Translation memory
              {tms && <span className="muted small">· {tmMatches.length} match{tmMatches.length === 1 ? '' : 'es'}</span>}
            </button>
            {tms && tms.tms.length > 1 &&
              tms.tms.map((name) => (
                <label key={name} className="resource-pick">
                  <input type="checkbox" checked={!hiddenTms.has(name)} onChange={() => setHiddenTms((s) => toggleIn(s, name))} /> {name}
                </label>
              ))}
            <Button variant="ghost" size="sm" icon={RefreshCw} onClick={reload} disabled={!tmKey} title="Search again (after TM changes)">
              Refresh
            </Button>
          </header>
          {tmOpen && (
            <div className="resource-body" style={{ height }}>
              {!segment && lookups ? (
                <p className="muted small">Select a finding or a segment to search the translation memories.</p>
              ) : unavailable ? (
                <p className="muted small">{unavailable}</p>
              ) : !tm || tm.state === 'loading' ? (
                <CatLoader label="Searching the translation memories" />
              ) : tm.state === 'error' ? (
                <p className="resource-error">TM lookup failed: {tm.message}</p>
              ) : (
                <>
                  {tms!.problems.map((p) => (
                    <p key={p.tm} className="muted small">
                      {p.tm}: not searched · {p.reason}
                    </p>
                  ))}
                  {tms!.tms.length === 0 ? (
                    <p className="muted small">The project has no translation memory that can be searched for {segment!.sourceLanguage} → {segment!.targetLanguage}.</p>
                  ) : tmMatches.length === 0 ? (
                    <p className="muted small">No match of {minScore}% or more in {tms!.tms.join(', ')}.</p>
                  ) : (
                    <ul className="resource-list">
                      {tmMatches.map((m, i) => {
                        const diff = diffMiddle(source, m.source);
                        const targetMatch = translation ? compareTmTarget(translation, m.target, ignoreCase) : null;
                        const targetDiff = targetMatch === 'different' ? diffWords(m.target, translation) : null;
                        return (
                          <li key={`${m.tm}-${i}`} className="resource-item">
                            <div className="resource-meta">
                              <Badge tone={m.score >= 100 ? 'success' : m.score >= 85 ? 'info' : 'neutral'}>{/* No document context is searched, so Trados' context flag is not shown: the score is. */}
                                {m.score >= 100 ? 'Exact 100%' : `${m.score}%`}</Badge>
                              {targetMatch && (
                                <Badge tone={TARGET_MATCH[targetMatch].tone} title={TARGET_MATCH[targetMatch].title}>
                                  {TARGET_MATCH[targetMatch].label}
                                </Badge>
                              )}
                              <span>{m.tm}</span>
                              <span className="muted">
                                {segment!.sourceLanguage} → {segment!.targetLanguage}
                                {m.changedBy || m.createdBy ? ` · ${m.changedBy || m.createdBy}` : ''}
                                {m.changed || m.created ? ` · ${new Date((m.changed || m.created)!).toLocaleDateString()}` : ''}
                                {m.useCount ? ` · used ${m.useCount}×` : ''}
                              </span>
                            </div>
                            <div className="resource-text">
                              <SegmentText text={m.source} highlights={m.score < 100 && diff.after.end > diff.after.start ? [diff.after] : []} />
                            </div>
                            {targetDiff ? (
                              <div className="tm-compare" lang={segment!.targetLanguage}>
                                <div>
                                  <span className="tm-compare-label">TM translation</span>
                                  <div className="resource-text is-target">
                                    <SegmentText text={m.target} highlights={targetDiff.a} />
                                  </div>
                                </div>
                                <div>
                                  <span className="tm-compare-label">Current translation</span>
                                  <div className="resource-text is-target">
                                    <SegmentText text={translation} highlights={targetDiff.b} />
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="resource-text is-target" lang={segment!.targetLanguage}>
                                <SegmentText text={m.target} />
                              </div>
                            )}
                            <div className="resource-actions">
                              <Button variant="ghost" size="sm" icon={ClipboardCopy} onClick={() => void copy(m.target)}>
                                Copy
                              </Button>
                              <Button variant="ghost" size="sm" icon={Replace} onClick={() => void apply(m)} disabled={!onOpenEditor} title={onOpenEditor ? undefined : NOT_EDITABLE}>
                                Apply to editor
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}
      {settings.termLookup && (
        <section className="resource-panel" aria-label="Termbase">
          <header className="resource-head">
            <button type="button" className="resource-toggle" onClick={toggleTerm} aria-expanded={termOpen}>
              {termOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
              <BookOpen size={14} aria-hidden /> Termbase
              {terms?.state === 'done' && <span className="muted small">· {hits.length} term{hits.length === 1 ? '' : 's'}</span>}
            </button>
            {termbaseNames.length > 1 &&
              termbaseNames.map((name) => (
                <label key={name} className="resource-pick">
                  <input type="checkbox" checked={!hiddenTermbases.has(name)} onChange={() => setHiddenTermbases((s) => toggleIn(s, name))} /> {name}
                </label>
              ))}
            <Button variant="ghost" size="sm" icon={RefreshCw} onClick={reload} disabled={!termKey} title="Search again (after termbase changes)">
              Refresh
            </Button>
          </header>
          {termOpen && (
            <div className="resource-body" style={{ height }}>
              {!segment && lookups ? (
                <p className="muted small">Select a finding or a segment to search the termbases.</p>
              ) : unavailable ? (
                <p className="muted small">{unavailable}</p>
              ) : !terms || terms.state === 'loading' ? (
                <CatLoader label="Searching the termbases" />
              ) : terms.state === 'error' ? (
                <p className="resource-error">Termbase lookup failed: {terms.message}</p>
              ) : hits.length === 0 ? (
                <p className="muted small">No termbase term recognised in this segment.</p>
              ) : (
                // One card per term, laid out like a TM match: status and termbase, the source, the term's
                // translations, actions on the right.
                <ul className="resource-list">
                  {hits.map((h, i) => {
                    const used = h.targetTerms.some((t) => termPresent(t, segment!.target));
                    const forbidden = (h.forbiddenTerms ?? []).filter((t) => termPresent(t, segment!.target));
                    const details = h.details ?? h.targetTerms.map((term) => ({ term, status: '', forbidden: false }));
                    const approved = details.filter((d) => !d.forbidden).map((d) => d.term);
                    return (
                      <li key={`${h.termbase}-${h.sourceTerm}-${i}`} className="resource-item">
                        <div className="resource-meta">
                          {forbidden.length > 0 ? <Badge tone="error">Forbidden term used</Badge> : h.targetTerms.length === 0 ? null : used ? <Badge tone="success">Used</Badge> : <Badge tone="warning">Not in the translation</Badge>}
                          <span>{h.termbase}</span>
                          <span className="muted">
                            {segment!.sourceLanguage} → {segment!.targetLanguage}
                          </span>
                        </div>
                        {h.definition && <p className="small muted">{h.definition}</p>}
                        <div className="resource-text">
                          <SegmentText text={source} highlights={rangesOf(source, h.sourceTerm)} />
                        </div>
                        <ul className="term-targets resource-text is-target" lang={segment!.targetLanguage}>
                          {details.length === 0 && <li className="muted small">No translation in the termbase</li>}
                          {details.map((d) => (
                            <li key={d.term}>
                              <span className={d.forbidden ? 'term-forbidden' : undefined}>{d.term}</span>
                              {d.forbidden && <Badge tone="error">Forbidden</Badge>}
                              {d.status && <span className="muted small">{d.status}</span>}
                            </li>
                          ))}
                        </ul>
                        {approved.length > 0 && (
                          <div className="resource-actions">
                            {approved.map((term) => (
                              <Fragment key={term}>
                                <Button variant="ghost" size="sm" icon={ClipboardCopy} onClick={() => void copy(term)}>
                                  {approved.length > 1 ? `Copy “${term}”` : 'Copy'}
                                </Button>
                                <Button variant="ghost" size="sm" icon={TextCursorInput} onClick={() => void toEditor(term, false)} disabled={!onOpenEditor} title={onOpenEditor ? undefined : NOT_EDITABLE}>
                                  {approved.length > 1 ? `Insert “${term}”` : 'Insert'}
                                </Button>
                              </Fragment>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      )}
      {((settings.tmLookup && tmOpen) || (settings.termLookup && termOpen)) && <HeightHandle height={height} onChange={setHeight} label="Resize the translation memory and termbase panels" />}
    </div>
  );
}
