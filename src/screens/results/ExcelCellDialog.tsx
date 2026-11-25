import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, BookOpen, ClipboardCopy, Columns3, Database, Lightbulb, ListChecks, ListTree, Lock, Maximize2, MessageSquareText, Minimize2, RefreshCw, Rows3, Sparkles, TableProperties } from 'lucide-react';
import type { QaIssue, TradosProject } from '../../models';
import { cx } from '../../lib/cx';
import { CONFIRMATION_LABELS, formatNumber } from '../../lib/format';
import { stripTags } from '../../lib/segmentText';
import { cellParts, cellTranslation } from '../../qa/excelCell';
import { getCheck, categoryLabel } from '../../qa/checkCatalog';
import { checkLabel } from '../../qa/configuration';
import { compareTmTarget } from '../../qa/engine/translationMemory';
import { termPresent } from '../../qa/engine/terminology';
import { services, type DocumentSegment, type ExcelCell, type ExcelCellResult, type ExcelCellText } from '../../services';
import { columnLabel, describeColumns } from '../../qa/excelColumns';
import { aiRunRequest, useAppStore } from '../../state/appStore';
import { Modal } from '../../components/Modal';
import { Button, IconButton } from '../../components/Button';
import { Badge, SeverityBadge } from '../../components/Badges';
import { FileName } from '../../components/FileName';
import { SegmentedControl } from '../../components/FormControls';
import { Spinner } from '../../components/Layout';
import { SegmentText } from '../../components/SegmentText';
import { useSegmentLookups, type LookupSegment } from './ResourcePanels';
import { TmSearchPanel } from '../tms/TmSearch';
import { samePair, searchable, useProjectTms } from '../tms/projectTms';
import { ContextIntro, ContextItem, ContextList, ContextPanel, ContextSection, ContextState, Facts, TextBlock, TextPair } from './ContextLayout';

const SIZE_KEY = 'martell.excelCellDialogSize';
const TAB_KEY = 'martell.contextTab';
const NEIGHBORS = 3;

type Tab = 'cell' | 'segments' | 'resources' | 'details' | 'qa' | 'ai';
type Loaded = { key: string; cell: ExcelCellResult | null; documents: DocumentSegment[]; origin?: string } | { key: string; error: string };

const readTab = (): Tab => {
  try {
    const t = localStorage.getItem(TAB_KEY);
    return t && ['cell', 'segments', 'resources', 'details', 'qa', 'ai'].includes(t) ? (t as Tab) : 'cell';
  } catch {
    return 'cell';
  }
};
const plain = (text: string) => stripTags(text).replace(/&#x[0-9a-f]+;|&#\d+;/gi, '');

/** "D3 → E3": a cell's source and translation addresses. */
function CellRefs({ cell }: { cell: Pick<ExcelCell, 'sourceCell' | 'targetCell'> }) {
  return (
    <span className="ctx-refs">
      <span className="cell-ref">{cell.sourceCell}</span>
      {cell.targetCell && (
        <>
          <span className="cell-arrow" aria-label="to">
            →
          </span>
          <span className="cell-ref">{cell.targetCell}</span>
        </>
      )}
    </span>
  );
}

/**
 * Translation context: everything about the selected segment in one read-only place. Its whole Excel cell (the segment
 * highlighted), the segments around it, the TM matches and termbase entries of its source, the workbook row's columns,
 * comments and length limit, the QA findings of the segment and its cell with why they matter, and on request an AI
 * explanation. Follows the selection and the saves; the workbook and the translation are never changed here.
 *
 * One layout for every tab (ContextLayout): the header band (where the segment is, its navigation, the tabs) stays; only
 * the content below it changes, in the same panel with the same spacing, sections, lists and states.
 */
export function ExcelCellDialog({
  project,
  segment,
  cellUnsupported,
  onClose,
  onPrev,
  onNext,
  onSelectSegment,
}: {
  project: TradosProject;
  segment: LookupSegment;
  /** Why the file has no Excel cell (not translated from Excel, demo data); the other tabs still apply. */
  cellUnsupported?: string | null;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  /** Selects another segment of the file in the table; false when it has no row there. */
  onSelectSegment?: (paragraphUnitId: string, segmentId: string) => boolean;
}) {
  const documentRevision = useAppStore((s) => s.documentRevision);
  const showWhitespace = useAppStore((s) => s.settings.showWhitespace);
  const settings = useAppStore((s) => s.settings);
  const issues = useAppStore((s) => s.issues);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [tab, setTabState] = useState<Tab>(() => (cellUnsupported && readTab() === 'cell' ? 'segments' : readTab()));
  // Tabs are kept once opened (hidden otherwise), so each keeps its scroll position.
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set([tab]));
  // A segment clicked that has no row in the table: shown here only.
  const [focused, setFocused] = useState<{ paragraphUnitId: string; segmentId: string } | null>(null);
  // Lookups asked for although they are off in Settings (one search, for this segment).
  const [forced, setForced] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const key = `${segment.file.id}\u0001${segment.paragraphUnitId}`;
  const setTab = (next: Tab) => {
    setTabState(next);
    setVisited((v) => (v.has(next) ? v : new Set([...v, next])));
    try {
      localStorage.setItem(TAB_KEY, next);
    } catch {
      // Not remembered.
    }
  };

  // The cell (Excel files), and every segment of the file as it is now (the open Trados document's, unsaved edits
  // included). Read again after a save (documentRevision) or a re-check (the translation changed): what is shown stays
  // meanwhile, so the scroll positions do too.
  useEffect(() => {
    let alive = true;
    const readCell = cellUnsupported || !services.documents.getExcelCell ? Promise.resolve(null) : services.documents.getExcelCell(project, segment.file, segment.paragraphUnitId);
    void Promise.all([readCell, services.documents.getSegments(project, segment.file).catch(() => null)]).then(
      ([cell, documents]) => alive && setLoaded({ key, cell, documents: documents?.segments ?? [], origin: documents?.origin }),
      (error: unknown) => alive && setLoaded({ key, error: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      alive = false;
    };
  }, [project, segment.file, segment.paragraphUnitId, segment.target, documentRevision, key, cellUnsupported]);

  useEffect(() => setFocused(null), [segment.segmentId, key]);
  useEffect(() => setForced(false), [segment.segmentId, key]);

  // The cells of the segments the Segments tab lists (three before and after, in document order): the Cell tab shows
  // them too, the selected one marked. Read like the selected cell (the parsed files are kept), again after a save.
  const docs = loaded && !('error' in loaded) ? loaded.documents : null;
  const windowUnits = useMemo(() => {
    if (!docs) return [segment.paragraphUnitId];
    const at = docs.findIndex((s) => s.paragraphUnitId === segment.paragraphUnitId && s.id === segment.segmentId);
    if (at < 0) return [segment.paragraphUnitId];
    return [...new Set(docs.slice(Math.max(0, at - NEIGHBORS), at + NEIGHBORS + 1).map((s) => s.paragraphUnitId))];
  }, [docs, segment.paragraphUnitId, segment.segmentId]);
  const [otherCells, setOtherCells] = useState<Map<string, ExcelCellResult>>(new Map());
  useEffect(() => {
    const documents = services.documents;
    if (cellUnsupported || !documents.getExcelCell) return;
    let alive = true;
    const others = windowUnits.filter((pu) => pu !== segment.paragraphUnitId);
    // Called on the service (its methods use `this`); a throw is that cell's error, not the dialog's.
    const read = (pu: string) => Promise.resolve().then(() => documents.getExcelCell!(project, segment.file, pu));
    void Promise.all(others.map((pu) => read(pu).then((r) => [pu, r] as const, (e: unknown) => [pu, { available: false, reason: e instanceof Error ? e.message : String(e) } as ExcelCellResult] as const))).then(
      (list) => alive && setOtherCells(new Map(list)),
    );
    return () => {
      alive = false;
    };
  }, [project, segment.file, segment.paragraphUnitId, windowUnits, documentRevision, cellUnsupported]);

  // Another segment: bring it into view (a re-read of the same segment keeps the scroll position).
  const highlighted = focused && focused.paragraphUnitId === segment.paragraphUnitId ? focused.segmentId : segment.segmentId;
  const shownKey = loaded?.key;
  useEffect(() => {
    bodyRef.current?.querySelectorAll<HTMLElement>('.ctx-section.is-current, .cell-seg.is-current, .ctx-item.is-current').forEach((el) => el.scrollIntoView({ block: 'nearest' }));
  }, [highlighted, shownKey, focused]);

  // The size the user dragged the dialog to is kept.
  useEffect(() => {
    const panel = bodyRef.current?.closest<HTMLElement>('.modal');
    if (!panel) return;
    try {
      const saved = JSON.parse(localStorage.getItem(SIZE_KEY) ?? 'null') as { width: number; height: number } | null;
      if (saved && saved.width > 0 && saved.height > 0) {
        panel.style.width = `${saved.width}px`;
        panel.style.height = `${saved.height}px`;
      }
    } catch {
      // Default size.
    }
    const observer = new ResizeObserver(() => {
      if (panel.classList.contains('is-maximized')) return;
      try {
        localStorage.setItem(SIZE_KEY, JSON.stringify({ width: Math.round(panel.offsetWidth), height: Math.round(panel.offsetHeight) }));
      } catch {
        // Not remembered.
      }
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    (event.key === 'ArrowUp' ? onPrev : onNext)?.();
  };

  const select = (paragraphUnitId: string, segmentId: string) => {
    if (paragraphUnitId === segment.paragraphUnitId && segmentId === segment.segmentId) return setFocused(null);
    if (!onSelectSegment?.(paragraphUnitId, segmentId)) setFocused({ paragraphUnitId, segmentId });
  };

  const ok = loaded && !('error' in loaded) ? loaded : null;
  const cell = ok?.cell?.available ? ok.cell.cell : null;
  const documents = useMemo(() => ok?.documents ?? [], [ok]);
  const current = useMemo(() => new Map(documents.filter((s) => s.paragraphUnitId === segment.paragraphUnitId).map((s) => [s.id, s.target])), [documents, segment.paragraphUnitId]);
  const parts = cell?.source.segments ?? [];
  const position = parts.length > 1 ? parts.findIndex((s) => s.id === highlighted) + 1 : 0;
  // Each paragraph's Excel cell, for the Segments tab ("D3 → E3").
  const cellAddresses = useMemo(() => {
    const map = new Map<string, ExcelCell>();
    if (cell) map.set(segment.paragraphUnitId, cell);
    for (const [pu, r] of otherCells) if (r.available) map.set(pu, r.cell);
    return map;
  }, [cell, otherCells, segment.paragraphUnitId]);
  // The QA findings of the run open: the segment's, and those of the other segments of its cell (or paragraph).
  const cellFindings = useMemo(() => issues.filter((i) => i.fileId === segment.file.id && i.paragraphUnitId === segment.paragraphUnitId && !i.fixedAt), [issues, segment.file.id, segment.paragraphUnitId]);
  const own = cellFindings.filter((i) => i.segmentId === segment.segmentId);
  const wanted = visited.has('resources') || visited.has('ai');
  const lookups = useSegmentLookups(project, segment, { tm: (settings.tmLookup || forced) && wanted, termbase: (settings.termLookup || forced) && wanted });

  const panel = (id: Tab, label: string, content: ReactNode) =>
    visited.has(id) ? (
      <ContextPanel label={label} hidden={tab !== id}>
        {content}
      </ContextPanel>
    ) : null;
  // The file read: what the Cell and Segments tabs need first.
  const fileState =
    loaded && 'error' in loaded ? (
      <ContextState kind="error" title="The segment's file could not be read" description={loaded.error} />
    ) : !loaded ? (
      <ContextState kind="loading" title="Reading the segment's file" />
    ) : null;

  return (
    <Modal
      open
      title={
        <span className="cell-title">
          <TableProperties size={16} aria-hidden /> Translation context
        </span>
      }
      description={<FileName name={cell?.workbook ?? segment.file.name} />}
      onClose={onClose}
      width={980}
      initialFocus=".ctx-panel:not([hidden])"
      className={cx('cell-modal', maximized && 'is-maximized')}
      actions={<IconButton icon={maximized ? Minimize2 : Maximize2} label={maximized ? 'Restore size' : 'Maximize'} onClick={() => setMaximized(!maximized)} />}
      footer={
        // Closed with the header's ✕ or Esc.
        <span className="footer-left ctx-footnote">
          <Lock size={13} aria-hidden /> Read-only: nothing here changes the translation, the workbook or the termbases. A TM entry changes only when you edit or delete it in Search Translation Memories.
        </span>
      }
    >
      <div ref={bodyRef} className="ctx-dialog" onKeyDown={onKeyDown}>
        <div className="ctx-head">
          <div className="ctx-bar">
            <dl className="ctx-location">
              {cell?.sheet && (
                <div>
                  <dt>Sheet</dt>
                  <dd title={cell.sheet}>{cell.sheet}</dd>
                </div>
              )}
              {cell && (
                <div>
                  <dt>Row</dt>
                  <dd className="num">{cell.row}</dd>
                </div>
              )}
              {cell && (
                <div>
                  <dt>Cells</dt>
                  <dd>
                    <CellRefs cell={cell} />
                  </dd>
                </div>
              )}
              <div>
                <dt>Languages</dt>
                <dd>
                  {segment.sourceLanguage} → {segment.targetLanguage}
                </dd>
              </div>
            </dl>
            <div className="ctx-nav">
              {loaded?.key !== key && <Spinner label="Reading the segment's context" />}
              <span className="ctx-nav-label" aria-live="polite">
                {focused ? (
                  `Segment ${focused.segmentId}: no row in the list, shown here only`
                ) : (
                  <>
                    Segment <strong className="num">{segment.segmentId}</strong>
                    {position > 0 && <span className="muted"> · {position} of {parts.length} in this cell</span>}
                  </>
                )}
              </span>
              <IconButton icon={ArrowUp} label="Previous segment (Alt+↑)" size="sm" variant="secondary" onClick={onPrev} disabled={!onPrev} />
              <IconButton icon={ArrowDown} label="Next segment (Alt+↓)" size="sm" variant="secondary" onClick={onNext} disabled={!onNext} />
            </div>
          </div>
          <div className="ctx-tabs">
            <SegmentedControl<Tab>
              size="sm"
              ariaLabel="Translation context"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'cell', label: 'Cell' },
                { value: 'segments', label: 'Segments' },
                { value: 'resources', label: 'TM & terms' },
                { value: 'details', label: 'Details' },
                { value: 'qa', label: 'QA findings', count: cellFindings.length },
                { value: 'ai', label: 'AI' },
              ]}
            />
          </div>
        </div>
        {panel(
          'cell',
          'Cell contents',
          fileState ??
            (cellUnsupported ? (
              <ContextState kind="unavailable" title="No Excel cell for this file" description={`${cellUnsupported} The other tabs show the segment's context.`} />
            ) : !ok?.cell ? (
              <ContextState kind="loading" title="Reading the cell" />
            ) : !ok.cell.available ? (
              <ContextState kind="unavailable" title="Full cell not available" description={ok.cell.reason} />
            ) : (
              <CellList units={windowUnits} segment={segment} selectedCell={ok.cell.cell} others={otherCells} documents={documents} live={ok.origin === 'live'} focused={focused} onSelect={select} showWhitespace={showWhitespace} />
            )),
        )}
        {panel('segments', 'Segments around it', fileState ?? <SegmentsView documents={documents} segment={segment} focused={focused} issues={issues} cells={cellAddresses} onSelect={select} showWhitespace={showWhitespace} />)}
        {panel(
          'resources',
          'Translation memory and terminology',
          <ResourcesView project={project} segment={segment} lookups={lookups} tmOn={settings.tmLookup || forced} termOn={settings.termLookup || forced} onForce={() => setForced(true)} showWhitespace={showWhitespace} />,
        )}
        {panel('details', 'Details', <DetailsView cell={cell} cellReason={cellUnsupported ?? (ok?.cell && !ok.cell.available ? ok.cell.reason : null)} current={current} segment={segment} own={own} />)}
        {panel('qa', 'QA findings', <FindingsView findings={cellFindings} segment={segment} onSelect={select} showWhitespace={showWhitespace} />)}
        {panel('ai', 'AI explanation', <AiView segment={segment} documents={documents} cell={cell} current={current} own={own} lookups={lookups} showWhitespace={showWhitespace} />)}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Cell

/**
 * The cells of the segments the Segments tab lists, in document order: the selected segment's cell (marked) with its
 * notes, the others; a click on a segment of a cell selects it.
 */
function CellList({
  units,
  segment,
  selectedCell,
  others,
  documents,
  live,
  focused,
  onSelect,
  showWhitespace,
}: {
  units: string[];
  segment: LookupSegment;
  selectedCell: ExcelCell;
  others: Map<string, ExcelCellResult>;
  documents: DocumentSegment[];
  live: boolean;
  focused: { paragraphUnitId: string; segmentId: string } | null;
  onSelect: (paragraphUnitId: string, segmentId: string) => void;
  showWhitespace: boolean;
}) {
  const currentOf = (pu: string) => new Map(documents.filter((s) => s.paragraphUnitId === pu).map((s) => [s.id, s.target]));
  // The workbook's own text: shown only when the workbook was changed after Trados read it (it then differs).
  const stored = selectedCell.workbookSource?.replace(/\r\n?/g, '\n');
  return (
    <>
      <ContextIntro>
        {units.length > 1 ? 'The Excel cells of the segments around it (the same segments as the Segments tab), in document order.' : 'The whole Excel cell of the segment.'} The selected segment is highlighted; click
        another segment to select it.
      </ContextIntro>
      {!selectedCell.workbook && (
        <p className="inline-note">The source workbook is not in the project folder: the cells are shown as Trados recorded them in the bilingual file, without the workbook’s sheet and columns.</p>
      )}
      {units.map((pu) => {
        const isSelected = pu === segment.paragraphUnitId;
        const result: ExcelCellResult | undefined = isSelected ? { available: true, cell: selectedCell } : others.get(pu);
        const c = result?.available ? result.cell : null;
        const highlighted = focused?.paragraphUnitId === pu ? focused.segmentId : isSelected ? segment.segmentId : '';
        const first = c?.source.segments[0]?.id;
        return (
          <ContextSection
            key={pu}
            current={isSelected}
            label={c ? `Row ${c.row}, cells ${c.sourceCell}${c.targetCell ? ` to ${c.targetCell}` : ''}` : 'Cell'}
            title={c ? `Row ${c.row}` : 'Cell'}
            icon={Rows3}
            meta={
              c ? (
                <>
                  <CellRefs cell={c} />
                  {c.sheet && c.sheet !== selectedCell.sheet && <span>sheet {c.sheet}</span>}
                </>
              ) : undefined
            }
            actions={
              isSelected ? (
                <span className="history-chip is-persisting">Selected segment’s cell</span>
              ) : (
                c &&
                first && (
                  <Button size="sm" variant="ghost" onClick={() => onSelect(pu, first)}>
                    Select segment {first}
                  </Button>
                )
              )
            }
          >
            {!result ? (
              <ContextState kind="loading" title="Reading the cell" />
            ) : !result.available ? (
              <ContextState kind="unavailable" title="No Excel cell" description={result.reason} />
            ) : (
              <>
                {isSelected && c!.workbookChanged && (
                  <p className="inline-note is-warning">
                    The workbook’s cell {c!.sourceCell} now has other text than the bilingual file: the workbook was changed after Trados read it. Shown: the cell as Trados has it, and the workbook’s text below.
                  </p>
                )}
                <div className="ctx-blocks">
                  <CellPane label="Source" address={c!.sourceCell} text={c!.source} lang={segment.sourceLanguage} highlighted={highlighted} onSelect={(id) => onSelect(pu, id)} showWhitespace={showWhitespace} />
                  <CellPane label="Translation" target address={c!.targetCell} text={cellTranslation(c!, currentOf(pu))} lang={segment.targetLanguage} highlighted={highlighted} onSelect={(id) => onSelect(pu, id)} showWhitespace={showWhitespace} live={isSelected && live} />
                </div>
                {isSelected && c!.workbookChanged && stored !== undefined && (
                  <TextBlock
                    label={`Cell ${c!.sourceCell} in the workbook now`}
                    lang={segment.sourceLanguage}
                    head={
                      <>
                        <span className="ctx-block-title">In the workbook now</span>
                        <span className="cell-ref">{c!.sourceCell}</span>
                      </>
                    }
                  >
                    <SegmentText text={stored} emptyLabel="Empty cell" showWhitespace={showWhitespace} />
                  </TextBlock>
                )}
              </>
            )}
          </ContextSection>
        );
      })}
    </>
  );
}

function CellPane({
  label,
  target,
  address,
  text,
  lang,
  highlighted,
  onSelect,
  showWhitespace,
  live,
}: {
  label: string;
  target?: boolean;
  address?: string;
  text: ExcelCellText;
  lang: string;
  highlighted: string;
  onSelect: (segmentId: string) => void;
  showWhitespace: boolean;
  live?: boolean;
}) {
  const several = text.segments.length > 1;
  return (
    <TextBlock
      label={`${label} (${lang})${address ? `, cell ${address}` : ''}`}
      lang={lang}
      head={
        <>
          <span className="ctx-block-title">{label}</span>
          <span className={cx('lang-chip', target && 'is-target')}>{lang}</span>
          {address && <span className="cell-ref">{address}</span>}
          <span className="ctx-meta ctx-end">
            {several && <span>{text.segments.length} segments</span>}
            {live && (
              <Badge tone="success" title="From the document open in the Trados Editor, unsaved edits included.">
                Live
              </Badge>
            )}
          </span>
        </>
      }
    >
      {text.text === '' ? (
        <SegmentText text="" emptyLabel="Empty cell" />
      ) : (
        cellParts(text).map((part, index) =>
          part.segmentId === undefined || !several ? (
            <SegmentText key={index} text={part.text} emptyLabel={part.segmentId === undefined ? undefined : 'Not translated'} showWhitespace={showWhitespace} />
          ) : (
            <span
              key={index}
              className={cx('cell-seg', part.segmentId === highlighted && 'is-current')}
              role="button"
              tabIndex={0}
              aria-current={part.segmentId === highlighted ? 'true' : undefined}
              title={`Segment ${part.segmentId}`}
              onClick={() => onSelect(part.segmentId!)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                onSelect(part.segmentId!);
              }}
            >
              <span className="sr-only">Segment {part.segmentId}: </span>
              <span className="cell-seg-num" aria-hidden>
                {part.segmentId}
              </span>
              <SegmentText text={part.text} emptyLabel="Not translated" showWhitespace={showWhitespace} />
            </span>
          ),
        )
      )}
    </TextBlock>
  );
}

// ------------------------------------------------------------------ Segments around it

function SegmentsView({
  documents,
  segment,
  focused,
  issues,
  cells,
  onSelect,
  showWhitespace,
}: {
  documents: DocumentSegment[];
  segment: LookupSegment;
  focused: { paragraphUnitId: string; segmentId: string } | null;
  issues: QaIssue[];
  /** Each paragraph's Excel cell, when known. */
  cells: Map<string, ExcelCell>;
  onSelect: (paragraphUnitId: string, segmentId: string) => void;
  showWhitespace: boolean;
}) {
  const at = documents.findIndex((s) => s.paragraphUnitId === segment.paragraphUnitId && s.id === segment.segmentId);
  if (documents.length === 0 || at < 0) return <ContextState kind="unavailable" title="The segments around it are not available" description="The file's segments could not be read as they are now." />;
  const shown = documents.slice(Math.max(0, at - NEIGHBORS), at + NEIGHBORS + 1);
  const findingsOf = (s: DocumentSegment) => issues.filter((i) => i.fileId === segment.file.id && i.paragraphUnitId === s.paragraphUnitId && i.segmentId === s.id && !i.fixedAt);
  return (
    <>
      <ContextIntro>
        Segment {formatNumber(at + 1)} of {formatNumber(documents.length)} in <FileName name={segment.file.name} />: {NEIGHBORS} before and after, as they are now. Click one to select it (the table follows when it has its row).
      </ContextIntro>
      <ContextSection title="Segments" icon={ListTree} count={shown.length} meta={`${segment.sourceLanguage} → ${segment.targetLanguage}`}>
        <ContextList label="Segments around it">
          {shown.map((s) => {
            const isCurrent = s.paragraphUnitId === segment.paragraphUnitId && s.id === segment.segmentId;
            const isFocused = focused?.paragraphUnitId === s.paragraphUnitId && focused.segmentId === s.id;
            const findings = findingsOf(s);
            const c = cells.get(s.paragraphUnitId);
            return (
              <ContextItem
                key={`${s.paragraphUnitId}:${s.id}`}
                current={isFocused || (isCurrent && !focused)}
                ariaCurrent={isCurrent}
                onClick={() => onSelect(s.paragraphUnitId, s.id)}
                head={
                  <>
                    <strong className="num">Segment {s.id}</strong>
                    {c && (
                      <span title="Its Excel cell (source → translation)">
                        <CellRefs cell={c} />
                      </span>
                    )}
                    <span>{CONFIRMATION_LABELS[s.confirmation]}</span>
                    {s.locked && <Lock size={12} aria-label="Locked" />}
                    {s.paragraphUnitId === segment.paragraphUnitId && !isCurrent && <span className="history-chip is-muted">Same cell</span>}
                    {isCurrent && <span className="history-chip is-persisting">Selected</span>}
                    {findings.length > 0 && (
                      <span className="ctx-end ctx-inline">
                        <SeverityBadge severity={findings.some((f) => f.severity === 'error') ? 'error' : findings.some((f) => f.severity === 'warning') ? 'warning' : 'info'} compact />
                        {findings.length} finding{findings.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </>
                }
              >
                <TextPair
                  sourceLang={segment.sourceLanguage}
                  targetLang={segment.targetLanguage}
                  source={<SegmentText text={s.source} showWhitespace={showWhitespace} />}
                  target={<SegmentText text={s.target} emptyLabel="Not translated" showWhitespace={showWhitespace} />}
                />
              </ContextItem>
            );
          })}
        </ContextList>
      </ContextSection>
    </>
  );
}

// ------------------------------------------------------------------ TM & terms

/**
 * Search Translation Memories from the segment: its source searched in the project's TMs of its language pair, with
 * the entries found reviewed, copied and edited as on the Translation Memories screen (the same panel). Opened on
 * request; the segment and this dialog stay as they are.
 */
function TmContextSearch({ project, segment }: { project: TradosProject; segment: LookupSegment }) {
  const [open, setOpen] = useState(false);
  const { pairs, error } = useProjectTms(open ? project : null);
  const found = pairs?.find((p) => samePair(p, segment.sourceLanguage, segment.targetLanguage));
  const pair = useMemo(() => (found ? { source: found.source, target: found.target } : null), [found?.source, found?.target]);
  const tms = (found?.tms ?? []).filter(searchable);
  if (!services.translationMemories) return null;
  const pairName = `${segment.sourceLanguage} → ${segment.targetLanguage}`;
  return (
    <ContextSection title="Search Translation Memories" icon={Database} label="Search Translation Memories">
      {!open ? (
        <ContextState
          kind="empty"
          title="Search the project's translation memories for this source"
          description={`${pairName}: review the entries found, copy a translation, or edit an entry where the TM allows it.`}
          action={
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              Search Translation Memories
            </Button>
          }
        />
      ) : !pairs ? (
        error ? <ContextState kind="error" title="The translation memories could not be read" description={error} /> : <ContextState kind="loading" title="Opening the project's translation memories" />
      ) : !pair || tms.length === 0 ? (
        <ContextState kind="empty" title="No translation memory to search" description={`The project has no translation memory of ${pairName} that you can search.`} />
      ) : (
        <TmSearchPanel project={project} pair={pair} tms={tms} request={{ text: segment.lookupSource ?? stripTags(segment.source), key: `${segment.file.id}\u0000${segment.paragraphUnitId}\u0000${segment.segmentId}` }} compact />
      )}
    </ContextSection>
  );
}

function ResourcesView({
  project,
  segment,
  lookups,
  tmOn,
  termOn,
  onForce,
  showWhitespace,
}: {
  project: TradosProject;
  segment: LookupSegment;
  lookups: ReturnType<typeof useSegmentLookups>;
  tmOn: boolean;
  termOn: boolean;
  onForce: () => void;
  showWhitespace: boolean;
}) {
  if (!lookups.available) return <ContextState kind="unavailable" title="TM and termbase lookups need Trados" description="They search the project's own TMs and termbases through the Fidelis plug-in in Trados Studio, with the project open." />;
  const { tm, terms, source, translation, minScore, ignoreCase } = lookups;
  const tms = tm?.state === 'done' ? tm.value : null;
  const matches = [...(tms?.matches.get(source) ?? [])].sort((a, b) => b.score - a.score);
  const hits = terms?.state === 'done' ? terms.value.hits : [];
  return (
    <>
      <ContextIntro
        actions={
          <Button size="sm" variant="ghost" icon={RefreshCw} onClick={lookups.reload} disabled={!lookups.tmKey && !lookups.termKey}>
            Search again
          </Button>
        }
      >
        The project's own TMs and termbases, searched through Trados (read-only) with the segment's source text. Matches from {minScore}%.
      </ContextIntro>
      {(!tmOn || !termOn) && (
        <ContextState
          kind="unavailable"
          title={`${!tmOn && !termOn ? 'TM and termbase lookups are' : !tmOn ? 'TM lookup is' : 'Termbase lookup is'} off`}
          description="Switched off in Settings → Results & review."
          action={
            <Button size="sm" variant="secondary" onClick={onForce}>
              Search this segment
            </Button>
          }
        />
      )}
      {tmOn && (
        <ContextSection title="Translation memory" icon={Database} count={tms ? matches.length : undefined} label="Translation memory">
          {!tm || tm.state === 'loading' ? (
            <ContextState kind="loading" title="Searching the translation memories" />
          ) : tm.state === 'error' ? (
            <ContextState kind="error" title="TM lookup failed" description={tm.message} />
          ) : (
            <>
              {tms!.problems.map((p) => (
                <p key={p.tm} className="inline-note is-warning">
                  {p.tm}: not searched · {p.reason}
                </p>
              ))}
              {tms!.tms.length === 0 ? (
                <ContextState kind="empty" title="No translation memory to search" description={`The project has no translation memory that can be searched for ${segment.sourceLanguage} → ${segment.targetLanguage}.`} />
              ) : matches.length === 0 ? (
                <ContextState kind="empty" title={`No match of ${minScore}% or more`} description={`Searched: ${tms!.tms.join(', ')}.`} />
              ) : (
                <ContextList label="TM matches">
                  {matches.map((m, i) => {
                    const same = translation ? compareTmTarget(translation, m.target, ignoreCase) === 'same' : null;
                    return (
                      <ContextItem
                        key={`${m.tm}-${i}`}
                        head={
                          <>
                            <Badge tone={m.score >= 100 ? 'success' : m.score >= 85 ? 'info' : 'neutral'}>{m.score >= 100 ? 'Exact 100%' : `${m.score}%`}</Badge>
                            {same !== null && <Badge tone={same ? 'success' : 'warning'}>{same ? 'Target matches the translation' : 'Target differs from the translation'}</Badge>}
                            <span className="ctx-end">{m.tm}</span>
                          </>
                        }
                      >
                        <TextPair labels={['TM source', 'TM translation']} sourceLang={segment.sourceLanguage} targetLang={segment.targetLanguage} source={<SegmentText text={m.source} showWhitespace={showWhitespace} />} target={<SegmentText text={m.target} showWhitespace={showWhitespace} />} />
                      </ContextItem>
                    );
                  })}
                </ContextList>
              )}
            </>
          )}
        </ContextSection>
      )}
      <TmContextSearch project={project} segment={segment} />
      {termOn && (
        <ContextSection title="Terminology" icon={BookOpen} count={terms?.state === 'done' ? hits.length : undefined} label="Terminology">
          {!terms || terms.state === 'loading' ? (
            <ContextState kind="loading" title="Searching the termbases" />
          ) : terms.state === 'error' ? (
            <ContextState kind="error" title="Termbase lookup failed" description={terms.message} />
          ) : hits.length === 0 ? (
            <ContextState kind="empty" title="No termbase entry recognised in the source" />
          ) : (
            <ContextList label="Termbase entries">
              {hits.map((h, i) => {
                const target = plain(segment.target);
                const used = h.targetTerms.filter((t) => termPresent(t, target));
                const forbidden = (h.forbiddenTerms ?? []).filter((t) => termPresent(t, target));
                return (
                  <ContextItem
                    key={`${h.termbase}-${h.sourceTerm}-${i}`}
                    head={
                      <>
                        <strong className="ctx-strong" lang={segment.sourceLanguage}>
                          {h.sourceTerm}
                        </strong>
                        {forbidden.length > 0 ? <Badge tone="error">Forbidden term used</Badge> : used.length > 0 ? <Badge tone="success">Approved term used</Badge> : h.targetTerms.length ? <Badge tone="warning">Approved term not used</Badge> : null}
                        <span className="ctx-end">{h.termbase}</span>
                      </>
                    }
                  >
                    <Facts
                      items={[
                        { label: 'Approved', value: h.targetTerms.length ? h.targetTerms.join(' · ') : '—', lang: segment.targetLanguage },
                        ...(h.forbiddenTerms?.length ? [{ label: 'Forbidden', value: h.forbiddenTerms.join(' · '), lang: segment.targetLanguage, tone: 'error' as const }] : []),
                        ...(h.definition ? [{ label: 'Definition', value: h.definition }] : []),
                      ]}
                    />
                  </ContextItem>
                );
              })}
            </ContextList>
          )}
        </ContextSection>
      )}
    </>
  );
}

// ------------------------------------------------------------------ Details

function DetailsView({ cell, cellReason, current, segment, own }: { cell: ExcelCell | null; cellReason: string | null; current: Map<string, string>; segment: LookupSegment; own: QaIssue[] }) {
  const ref = own.find((i) => i.sourceRef)?.sourceRef;
  const limitColumn = cell?.columns.find((c) => c.role === 'lengthLimit');
  const limit = Number(limitColumn?.value ?? ref?.lengthLimit);
  // An Excel length limit is the cell's: the whole translation of the cell, tags left out.
  const text = cell ? plain(cellTranslation(cell, current).text) : plain(segment.target);
  const length = [...text].length;
  const comments = [...new Set(own.flatMap((i) => i.comments ?? []))];
  const cellComments = (cell?.columns ?? []).filter((c) => (c.role === 'comment' || c.role === 'note' || c.role === 'newComment') && c.value?.trim());
  const hasLimit = Number.isFinite(limit) && limit > 0;
  return (
    <>
      <ContextIntro>Where the segment is, its row’s length limit and comments, and every column of its workbook row.</ContextIntro>
      <ContextSection title="Segment" icon={ListTree}>
        <Facts
          items={[
            { label: 'File', value: <FileName name={segment.file.name} /> },
            { label: 'Languages', value: `${segment.sourceLanguage} → ${segment.targetLanguage}` },
            { label: 'Segment', value: `${segment.segmentId} · paragraph unit ${segment.paragraphUnitId}` },
            { label: 'Workbook', value: cell ? `${cell.workbook ?? 'not in the project folder'}${cell.sheet ? ` · sheet ${cell.sheet}` : ''} · row ${cell.row} · ${cell.sourceCell}${cell.targetCell ? ` → ${cell.targetCell}` : ''}` : (cellReason ?? '—') },
            {
              label: 'Length limit',
              tone: hasLimit && length > limit ? 'error' : undefined,
              value: hasLimit ? (
                <>
                  {length} / {limit} characters ({cell ? 'the whole cell' : 'the segment'}, tags left out){length > limit ? ` · ${length - limit} over` : ''}
                  {limitColumn && <span className="muted"> · column {limitColumn.letter}</span>}
                </>
              ) : (
                'None for this row'
              ),
            },
          ]}
        />
      </ContextSection>
      <ContextSection title="Comments" icon={MessageSquareText} count={comments.length + cellComments.length}>
        {comments.length === 0 && cellComments.length === 0 ? (
          <ContextState kind="empty" title={`No Trados comment on the segment${cell ? ' and no comment in the row' : ''}`} />
        ) : (
          <ContextList label="Comments">
            {cellComments.map((c) => (
              <ContextItem
                key={c.letter}
                head={
                  <>
                    <span className="cell-ref">{c.letter}</span>
                    <span>{c.header ?? columnLabel(c)}</span>
                  </>
                }
              >
                <span className="ctx-text">{c.value}</span>
              </ContextItem>
            ))}
            {comments.map((c) => (
              <ContextItem key={c} head={<span>Trados comment</span>}>
                <span className="ctx-text">{c}</span>
              </ContextItem>
            ))}
          </ContextList>
        )}
      </ContextSection>
      {cell?.workbook && (
        <ContextSection
          title="Workbook columns"
          icon={Columns3}
          count={cell.columns.length}
          description={
            <>
              {cell.settings && (cell.settings.sourceColumn || cell.settings.targetColumn)
                ? `Bilingual Excel settings${cell.settings.fileType ? ` (${cell.settings.fileType})` : ''}: ${cell.settings.columns?.length ? describeColumns(cell.settings.columns) : `source column ${cell.settings.sourceColumn ?? '—'}, translation column ${cell.settings.targetColumn ?? '—'}`}. `
                : 'No column letters in the project’s Bilingual Excel settings: the columns are those of the cell Trados recorded and the header row. '}
              The cell is the one Trados recorded for this segment.
            </>
          }
        >
          <div className="ctx-table-wrap">
            <table className="ctx-table">
              <thead>
                <tr>
                  <th scope="col">Column</th>
                  <th scope="col">Role</th>
                  <th scope="col">Header</th>
                  <th scope="col">Value in this row</th>
                </tr>
              </thead>
              <tbody>
                {cell.columns.map((c) => (
                  <tr key={c.letter}>
                    <td>
                      <span className="cell-ref">{c.letter}</span>
                    </td>
                    <td title={c.setting ? `Trados setting ${c.setting}` : 'Found by its header'}>{columnLabel(c)}</td>
                    <td>{c.header ?? <span className="muted">—</span>}</td>
                    <td className="ctx-text">{c.value ?? <span className="muted">{c.role === 'source' || c.role === 'target' ? 'In the Cell tab' : '—'}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ContextSection>
      )}
    </>
  );
}

// ------------------------------------------------------------------ QA findings

function FindingsView({ findings, segment, onSelect, showWhitespace }: { findings: QaIssue[]; segment: LookupSegment; onSelect: (paragraphUnitId: string, segmentId: string) => void; showWhitespace: boolean }) {
  const customRules = useAppStore((s) => s.config.customRules);
  const intro = <ContextIntro>The findings of the run open in this segment and in the other segments of its cell, with why they matter. Suggestions are never applied here: correct the segment in the details panel or the Trados Editor.</ContextIntro>;
  if (findings.length === 0)
    return (
      <>
        {intro}
        <ContextState kind="empty" title="No QA finding in this cell" description="The run open found nothing in this segment or the other segments of its cell." />
      </>
    );
  const own = findings.filter((f) => f.segmentId === segment.segmentId);
  const others = findings.filter((f) => f.segmentId !== segment.segmentId);
  const item = (f: QaIssue) => {
    const why = getCheck(f.checkId)?.description;
    return (
      <ContextItem
        key={f.id}
        head={
          <>
            <SeverityBadge severity={f.severity} />
            <strong className="ctx-strong">{f.message}</strong>
            <span>
              {categoryLabel(f.categoryId)} · {checkLabel(f.checkId, customRules)} · {f.status}
            </span>
            {f.segmentId !== segment.segmentId && (
              <span className="ctx-end">
                <Button size="sm" variant="ghost" onClick={() => onSelect(f.paragraphUnitId, f.segmentId)}>
                  Segment {f.segmentId}
                </Button>
              </span>
            )}
          </>
        }
      >
        <Facts
          items={[
            ...(f.detail ? [{ label: 'Detected', value: f.detail }] : []),
            ...(f.expected ? [{ label: 'Expected', value: f.expected }] : []),
            ...(why
              ? [
                  {
                    label: 'Why it matters',
                    value: (
                      <>
                        <Lightbulb size={12} className="inline-icon" aria-hidden /> {why}
                      </>
                    ),
                  },
                ]
              : []),
            ...(f.suggestion !== undefined
              ? [
                  {
                    label: 'Suggestion',
                    lang: f.targetLanguage,
                    value: (
                      <span className="segment-box is-suggestion">
                        <SegmentText text={f.suggestion} tone="suggestion" showWhitespace={showWhitespace} />
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </ContextItem>
    );
  };
  return (
    <>
      {intro}
      <ContextSection title="This segment" icon={ListChecks} count={own.length}>
        {own.length ? <ContextList label="Findings of this segment">{own.map(item)}</ContextList> : <ContextState kind="empty" title="No finding in this segment" />}
      </ContextSection>
      {others.length > 0 && (
        <ContextSection title="Other segments of the cell" icon={ListChecks} count={others.length}>
          <ContextList label="Findings of the other segments of the cell">{others.map(item)}</ContextList>
        </ContextSection>
      )}
    </>
  );
}

// ------------------------------------------------------------------ AI

function AiView({
  segment,
  documents,
  cell,
  current,
  own,
  lookups,
  showWhitespace,
}: {
  segment: LookupSegment;
  documents: DocumentSegment[];
  cell: ExcelCell | null;
  current: Map<string, string>;
  own: QaIssue[];
  lookups: ReturnType<typeof useSegmentLookups>;
  showWhitespace: boolean;
}) {
  const aiEnabled = useAppStore((s) => s.aiSettings.enabled);
  const toast = useAppStore((s) => s.toast);
  const [answers, setAnswers] = useState<Map<string, { explanation: string; suggestion?: string } | { error: string }>>(new Map());
  const [asking, setAsking] = useState(false);
  // An answer is for one segment and one translation: after a saved edit it is asked again.
  const answerKey = `${segment.file.id}\u0001${segment.paragraphUnitId}\u0001${segment.segmentId}\u0001${segment.target}`;
  const answer = answers.get(answerKey);
  if (!services.ai.explainSegment) return <ContextState kind="unavailable" icon={Sparkles} title="AI explanations need an AI connection" description="Demo data has no AI provider. Inside Trados, connect a provider in AI Settings." />;
  if (!aiEnabled) return <ContextState kind="unavailable" icon={Sparkles} title="AI is off" description="Switch on AI assistance and connect a provider in AI Settings to ask for an explanation of a segment in its context." />;

  const ask = async () => {
    setAsking(true);
    try {
      const ai = await aiRunRequest('an explanation of this segment');
      if (!ai.enabled) return;
      const at = documents.findIndex((s) => s.paragraphUnitId === segment.paragraphUnitId && s.id === segment.segmentId);
      const near = (from: number, to: number) => documents.slice(Math.max(0, from), Math.max(0, to)).map((s) => ({ source: s.source, translation: s.target }));
      const tm = lookups.tm?.state === 'done' ? (lookups.tm.value.matches.get(lookups.source) ?? []).slice(0, 3).map((m) => `${m.score}% ${m.tm}: ${m.source} → ${m.target}`) : [];
      const terms = lookups.terms?.state === 'done' ? lookups.terms.value.hits.map((h) => `${h.sourceTerm} → ${h.targetTerms.join(' / ') || '(no translation)'}${h.forbiddenTerms?.length ? ` (forbidden: ${h.forbiddenTerms.join(', ')})` : ''}`) : [];
      const result = await services.ai.explainSegment!({
        sourceLanguage: segment.sourceLanguage,
        targetLanguage: segment.targetLanguage,
        source: segment.source,
        translation: segment.target,
        before: at >= 0 ? near(at - 2, at) : [],
        after: at >= 0 ? near(at + 1, at + 3) : [],
        cell: cell ? { source: cell.source.text, translation: cellTranslation(cell, current).text } : undefined,
        findings: own.map((f) => `${f.message}: ${f.detail}${f.expected ? ` Expected: ${f.expected}` : ''}`),
        terms,
        tm,
        notes: (cell?.columns ?? []).filter((c) => c.role !== 'source' && c.role !== 'target' && c.value?.trim()).map((c) => `${c.header ?? columnLabel(c)}: ${c.value}`),
        method: ai.method,
      });
      setAnswers((m) => new Map(m).set(answerKey, result));
    } catch (error) {
      setAnswers((m) => new Map(m).set(answerKey, { error: error instanceof Error ? error.message : String(error) }));
    } finally {
      setAsking(false);
    }
  };
  const copy = async (text: string) => {
    await services.platform.copyText(text);
    toast({ tone: 'success', title: 'Suggestion copied' });
  };
  return (
    <>
      <ContextIntro
        actions={
          <Button size="sm" variant="secondary" icon={Sparkles} loading={asking} onClick={() => void ask()}>
            {answer ? 'Ask again' : 'Explain this segment'}
          </Button>
        }
      >
        Sends this segment with its context (the segments around it{cell ? ', its Excel cell and row' : ''}, its QA findings, and the TM matches and terms of the TM &amp; terms tab) to the AI connection of AI Settings, once you allow it. The answer is shown here only: nothing is applied.
      </ContextIntro>
      {asking && !answer && <ContextState kind="loading" title="Asking the AI model" />}
      {!asking && !answer && <ContextState kind="empty" icon={Sparkles} title="No explanation yet" description="Explain this segment asks for one." />}
      {answer && 'error' in answer && <ContextState kind="error" title="The AI request failed" description={answer.error} />}
      {answer && !('error' in answer) && (
        <>
          <ContextSection title="Explanation" icon={Sparkles}>
            <p className="ctx-text">{answer.explanation}</p>
          </ContextSection>
          <ContextSection
            title="Suggestion"
            icon={Lightbulb}
            meta="Suggestion only · not applied"
            actions={
              answer.suggestion ? (
                <Button size="sm" variant="ghost" icon={ClipboardCopy} onClick={() => void copy(answer.suggestion!)}>
                  Copy suggestion
                </Button>
              ) : undefined
            }
          >
            {answer.suggestion ? (
              <div className="segment-box is-suggestion" lang={segment.targetLanguage}>
                <SegmentText text={answer.suggestion} tone="suggestion" showWhitespace={showWhitespace} />
              </div>
            ) : (
              <ContextState kind="empty" title="The AI found no change to suggest" />
            )}
          </ContextSection>
        </>
      )}
    </>
  );
}
