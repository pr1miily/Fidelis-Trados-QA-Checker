import { useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  CircleAlert,
  Database,
  Download,
  FileInput,
  FileUp,
  Files,
  Lightbulb,
  ListChecks,
  MapPin,
  Play,
  RefreshCw,
  Rows3,
  ShieldCheck,
  Sparkles,
  Square,
  Trash,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { QaCategoryId, QaIssue, Severity } from '../../models';
import { APP_NAME } from '../../config/app';
import { services } from '../../services';
import { cx } from '../../lib/cx';
import { formatBytes, formatDate, formatNumber } from '../../lib/format';
import { diffMiddle } from '../../lib/segmentText';
import { CHECK_CATALOG, categoryLabel } from '../../qa/checkCatalog';
import { activeChecks } from '../../qa/configuration';
import { externalReportHtml, externalReportTables, findingKind, FINDING_KIND_LABEL, type ExternalRun, type FindingKind } from '../../qa/externalFiles';
import { REPORT_STYLE, tablesToXlsx } from '../../qa/reportFormatters';
import { toCsv } from '../../qa/termExchange';
import { useAppStore } from '../../state/appStore';
import { useExternalStore, type ExternalEntry, type ExternalStatus } from '../../state/externalStore';
import { AiBadge, Badge, SEVERITY_META, SeverityBadge, type BadgeTone } from '../../components/Badges';
import { Button, IconButton } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { KpiTile } from '../../components/DataViz';
import { FileName } from '../../components/FileName';
import { FilterDropdown } from '../../components/FilterDropdown';
import { SearchInput, Select } from '../../components/FormControls';
import { Card, EmptyState, PageHeader } from '../../components/Layout';
import { MenuList, Popover } from '../../components/Popover';
import { SegmentText } from '../../components/SegmentText';
import { SplitHandle, usePanelWidth } from '../../components/SplitHandle';
import { RunActions, RunProgress } from './RunProgress';

const STATUS: Record<ExternalStatus, { label: string; tone: BadgeTone }> = {
  checking: { label: 'Checking', tone: 'neutral' },
  accepted: { label: 'Compatible', tone: 'success' },
  rejected: { label: 'Not compatible', tone: 'error' },
  needsLanguage: { label: 'Target language needed', tone: 'warning' },
};

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const READ_ONLY = 'External files are only read: never changed, never added to the project. Findings stay apart from the project’s runs.';

/**
 * QA Run → External files: SDLXLIFF files and bilingual Excel workbooks that are not in the selected project,
 * checked with a copy of its configuration and resources. Read only: no edit, apply, replace or insert, and nothing is
 * written to the files, TMs, termbases or the project. Findings and their references are reviewed here and exported
 * for correction in the files' own translation environment.
 */
export function ExternalFilesPanel({ tabs }: { tabs: ReactNode }) {
  const project = useAppStore((s) => s.project);
  const projectRunning = useAppStore((s) => s.activeRun?.progress.phase === 'running');
  const aiOn = useAppStore((s) => s.aiSettings.enabled);
  const confirm = useAppStore((s) => s.confirm);
  const { profile, entries, progress, history, selectedRunId, useProject, add, remove, setTarget, run, cancel, selectRun, deleteRun } = useExternalStore();
  const running = progress?.phase === 'running';
  const ready = entries.filter((e) => e.status === 'accepted');
  const selectedRun = history.find((r) => r.id === selectedRunId) ?? history[0] ?? null;

  const askCancel = async () => {
    if (await confirm({ title: 'Cancel the external QA run?', message: 'Findings collected so far are discarded. The files are not affected.', confirmLabel: 'Cancel run', tone: 'danger' })) cancel();
  };

  const header = (buttons?: ReactNode) => (
    <PageHeader
      eyebrow={profile ? `${profile.project.name} · ${profile.profileName}` : undefined}
      title={running ? 'Checking external files…' : 'External files'}
      subtitle="SDLXLIFF files and bilingual workbooks from outside the project, checked with the selected project’s QA configuration, TMs and termbases. Read only."
      actions={<RunActions tabs={tabs}>{buttons}</RunActions>}
    />
  );

  if (!services.external) {
    return (
      <div className="page">
        {header()}
        <Card>
          <EmptyState
            icon={FileInput}
            title="External files need real project files"
            description="Open Fidelis in Trados Studio (or on local project files) to check files outside a project with its configuration. Demo data has no configuration to lend."
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="page page-external">
      {header(
        running ? (
          <Button variant="danger" icon={Square} onClick={() => void askCancel()}>
            Cancel run
          </Button>
        ) : (
          <Button variant="primary" icon={Play} onClick={() => void run()} disabled={ready.length === 0 || projectRunning} title={projectRunning ? 'A project QA run is in progress' : undefined}>
            {ready.length ? `Run QA on ${formatNumber(ready.length)} file${ready.length === 1 ? '' : 's'}` : 'Run QA'}
          </Button>
        ),
      )}
      {running && progress ? (
        <RunProgress progress={progress} footnote={READ_ONLY} />
      ) : (
        <>
          {progress && progress.phase !== 'completed' && (
            <p className="inline-note is-warning">
              <TriangleAlert size={14} aria-hidden /> {progress.phase === 'cancelled' ? 'The last run was cancelled: no results were kept.' : 'The last run failed: no results were kept.'}
            </p>
          )}
          <div className="ext-setup">
            <FilesCard entries={entries} targets={profile?.project.targetLanguages ?? []} disabled={!project} onAdd={(files) => void add(files)} onRemove={remove} onTarget={(id, l) => void setTarget(id, l)} />
            <ProfileCard profile={profile} projectName={project?.name ?? null} stale={Boolean(profile && project && profile.project.id !== project.id)} aiOn={aiOn} onTake={() => void useProject()} />
          </div>
          {selectedRun && <ExternalResults run={selectedRun} history={history} onSelect={selectRun} onDelete={deleteRun} />}
        </>
      )}
    </div>
  );
}

function FilesCard({
  entries,
  targets,
  disabled,
  onAdd,
  onRemove,
  onTarget,
}: {
  entries: ExternalEntry[];
  targets: string[];
  disabled: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
  onTarget: (id: string, language: string) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ready = entries.filter((e) => e.status === 'accepted').length;
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) onAdd([...event.dataTransfer.files]);
  };
  return (
    <Card
      title="Files"
      icon={Files}
      subtitle={entries.length ? `${formatNumber(entries.length)} file${entries.length === 1 ? '' : 's'} · ${formatNumber(ready)} compatible` : 'SDLXLIFF files and bilingual Excel workbooks (.xlsx), from any project'}
      actions={
        <Button size="sm" icon={FileUp} onClick={() => input.current?.click()} disabled={disabled}>
          Browse files
        </Button>
      }
    >
      <input ref={input} type="file" multiple hidden accept=".sdlxliff,.xlsx,.xls" onChange={(e) => (onAdd([...(e.target.files ?? [])]), (e.target.value = ''))} />
      <div className={cx('tb-drop ext-drop', dragging && 'is-over')} onDragOver={(e) => (e.preventDefault(), setDragging(true))} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
        <FileUp size={18} aria-hidden />
        <span>{disabled ? 'Select a Trados project first: its configuration checks the files.' : 'Drop .sdlxliff or .xlsx files here'}</span>
      </div>
      {entries.length > 0 && (
        <div className="table-scroll">
          <table className="table ext-files">
            <thead>
              <tr>
                <th>File</th>
                <th>Languages</th>
                <th className="num">Segments</th>
                <th>SHA-256</th>
                <th>Compatibility</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <EntryRow key={entry.id} entry={entry} targets={targets} onTarget={(l) => onTarget(entry.id, l)} onRemove={() => onRemove(entry.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        <ShieldCheck size={13} className="inline-icon" aria-hidden /> {READ_ONLY}
      </p>
    </Card>
  );
}

function EntryRow({ entry, targets, onTarget, onRemove }: { entry: ExternalEntry; targets: string[]; onTarget: (language: string) => void; onRemove: () => void }) {
  const meta = STATUS[entry.status];
  const check = entry.check;
  return (
    <tr>
      <td className="file-cell">
        <span className="ext-name">{entry.name}</span>
        <span className="muted small">
          {entry.kind === 'workbook' ? 'Bilingual Excel workbook' : entry.kind === 'sdlxliff' ? 'SDLXLIFF' : 'Unsupported'} · {formatBytes(entry.size)}
          {check?.fileType ? ` · ${check.fileType}` : ''}
        </span>
      </td>
      <td>
        {entry.kind === 'workbook' && targets.length > 1 ? (
          <Select aria-label="Target language of the workbook" value={entry.targetLanguage ?? ''} onChange={(l) => l && onTarget(l)} options={[{ value: '', label: 'Target language…' }, ...targets.map((t) => ({ value: t, label: t }))]} />
        ) : check?.sourceLanguage ? (
          `${check.sourceLanguage} → ${check.targetLanguage}`
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className="num">{check ? formatNumber(check.segments) : '—'}</td>
      <td className="mono small" title={entry.sha256}>
        {entry.sha256 ? entry.sha256.slice(0, 12) : '—'}
      </td>
      <td>
        <Badge tone={meta.tone}>{meta.label}</Badge>
        {[...entry.reasons, ...(check?.warnings ?? [])].length > 0 && (
          <ul className="ext-reasons">
            {entry.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
            {(check?.warnings ?? []).map((w) => (
              <li key={w} className="muted">
                {w}
              </li>
            ))}
          </ul>
        )}
      </td>
      <td className="align-end">
        <IconButton icon={X} label={`Remove ${entry.name}`} size="sm" onClick={onRemove} />
      </td>
    </tr>
  );
}

function ProfileCard({
  profile,
  projectName,
  stale,
  aiOn,
  onTake,
}: {
  profile: ReturnType<typeof useExternalStore.getState>['profile'];
  projectName: string | null;
  stale: boolean;
  aiOn: boolean;
  onTake: () => void;
}) {
  const checks = profile ? activeChecks(profile.configuration, true) : [];
  const on = (id: string) => checks.some((c) => c.checkId === id);
  const resources = (profile?.project.resources ?? []).filter((r) => r.enabled && (r.kind === 'termbase' || r.kind === 'translationMemory'));
  const tms = resources.filter((r) => r.kind === 'translationMemory');
  const termbases = resources.filter((r) => r.kind === 'termbase');
  const aiChecks = checks.some((c) => c.categoryId === 'ai');
  return (
    <Card
      title="Configuration"
      icon={ShieldCheck}
      subtitle={profile ? `A copy taken ${formatDate(profile.capturedAt)}: later changes to the project do not change it` : 'The selected project’s QA configuration and resources are copied for the files'}
      actions={
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={onTake} disabled={!projectName}>
          {profile ? 'Take again' : 'Use project'}
        </Button>
      }
    >
      {profile ? (
        <dl className="ext-profile">
          <div>
            <dt>Project · QA profile</dt>
            <dd>
              {profile.project.name} · {profile.profileName}
            </dd>
          </div>
          <div>
            <dt>Languages</dt>
            <dd>
              {profile.project.sourceLanguage} → {profile.project.targetLanguages.join(', ')}
            </dd>
          </div>
          <div>
            <dt>
              <Database size={12} className="inline-icon" aria-hidden /> Translation memories
            </dt>
            <dd>{on('terminology.tmConsistency') ? (tms.length ? tms.map((r) => r.name).join(', ') : 'None in the project: reported as not checked') : 'TM consistency is off in the QA profile: TMs are not searched'}</dd>
          </div>
          <div>
            <dt>
              <BookOpen size={12} className="inline-icon" aria-hidden /> Termbases
            </dt>
            <dd>{on('terminology.termbase') ? (termbases.length ? termbases.map((r) => r.name).join(', ') : 'None in the project: reported as not checked') : 'The termbase check is off in the QA profile: termbases are not searched'}</dd>
          </div>
          <div>
            <dt>
              <Sparkles size={12} className="inline-icon" aria-hidden /> AI review
            </dt>
            <dd>{!aiChecks ? 'No AI check in the QA profile' : aiOn ? 'With the AI Settings connection, once you allow sending segment text' : 'Off in AI Settings'}</dd>
          </div>
          <div>
            <dt>Bilingual Excel</dt>
            <dd>{profile.bilingualExcel ? 'Workbooks are converted with the project’s settings' : 'No Bilingual Excel settings: workbooks are not accepted'}</dd>
          </div>
        </dl>
      ) : (
        <p className="muted small">{projectName ? `Add files, or choose Use project to copy ${projectName}’s configuration.` : 'Select a Trados project first.'}</p>
      )}
      {stale && (
        <p className="inline-note is-warning">
          <TriangleAlert size={14} aria-hidden />
          <span>
            The selected project is now {projectName}; the files are checked with {profile?.project.name}’s configuration. Take it again to use {projectName}.
          </span>
        </p>
      )}
      <p className="muted small">Only the project’s own TMs and termbases are searched, through Trados with its connection; one that cannot be opened or signed in to is reported as not checked, never replaced.</p>
    </Card>
  );
}

function ExternalResults({ run, history, onSelect, onDelete }: { run: ExternalRun; history: ExternalRun[]; onSelect: (id: string) => void; onDelete: (id: string) => void }) {
  const toast = useAppStore((s) => s.toast);
  const confirm = useAppStore((s) => s.confirm);
  const showWhitespace = useAppStore((s) => s.settings.showWhitespace);
  const [search, setSearch] = useState('');
  const [severities, setSeverities] = useState<Severity[]>([]);
  const [kinds, setKinds] = useState<FindingKind[]>([]);
  const [categories, setCategories] = useState<QaCategoryId[]>([]);
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const panel = usePanelWidth('martell.externalPanelWidth');
  const label = (id: string) => run.checkLabels?.[id] ?? id;

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return run.issues.filter(
      (i) =>
        (!severities.length || severities.includes(i.severity)) &&
        (!kinds.length || kinds.includes(findingKind(i))) &&
        (!categories.length || categories.includes(i.categoryId)) &&
        (!fileIds.length || fileIds.includes(i.fileId)) &&
        (!needle || [i.fileName, i.message, i.detail, i.source, i.target, i.suggestion ?? '', i.reference?.resource ?? ''].some((t) => t.toLowerCase().includes(needle))),
    );
  }, [run, search, severities, kinds, categories, fileIds]);
  const selectedIndex = rows.findIndex((r) => r.id === selectedId);
  const selected = selectedIndex >= 0 ? rows[selectedIndex] : null;
  const verified = run.issues.filter((i) => findingKind(i) === 'verified').length;
  const corrections = run.issues.filter((i) => i.suggestion !== undefined).length;
  const notChecked = [...run.skipped.map((s) => `Not run: ${s}`), ...(run.notes ?? []), ...run.files.filter((f) => f.error).map((f) => `${f.name} not checked: ${f.error}`)];
  const count = (pick: (i: QaIssue) => boolean) => run.issues.filter(pick).length;
  const kindOnly = (k: FindingKind) => kinds.length === 1 && kinds[0] === k;

  const save = async (format: 'xlsx' | 'csv' | 'html' | 'pdf') => {
    const tables = externalReportTables(run, categoryLabel);
    const name = `External QA run ${run.number} ${run.completedAt.slice(0, 10)}.${format}`;
    try {
      const html = () => externalReportHtml(run, REPORT_STYLE, APP_NAME, categoryLabel);
      // CSV: the findings, each with its file, fingerprint, correction and reference. Excel adds the files and what was not checked.
      const data =
        format === 'xlsx'
          ? tablesToXlsx(tables)
          : format === 'csv'
            ? new TextEncoder().encode(toCsv(tables[1].header, tables[1].rows))
            : format === 'html'
              ? new TextEncoder().encode(html())
              : await services.platform.printToPdf!(html());
      if (services.platform.saveReportFile) {
        const path = await services.platform.saveReportFile('%DOWNLOADS%', name, data);
        toast({ tone: 'success', title: 'External QA report saved', description: path });
        void services.platform.revealInFolder(path).catch(() => undefined);
      } else {
        const mime = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', html: 'text/html', pdf: 'application/pdf' }[format];
        services.platform.downloadFile(name, data, mime);
      }
    } catch (error) {
      toast({ tone: 'error', title: 'The report was not saved', description: errorText(error), error });
    }
  };
  const askDelete = async () => {
    if (await confirm({ title: `Delete external run #${run.number}?`, message: 'Its findings are removed from this computer. The files are not affected.', confirmLabel: 'Delete run', tone: 'danger' })) onDelete(run.id);
  };

  const columns: Column<QaIssue>[] = [
    // With the details open the table is narrower: the severity column takes its icon only.
    { id: 'severity', header: selected ? <span title="Severity">Sev.</span> : 'Severity', width: selected ? '54px' : '96px', cell: (i) => <SeverityBadge severity={i.severity} compact /> },
    { id: 'kind', header: 'Type', width: '96px', hideBelow: 640, headerTitle: 'Verified finding, or suggestion to review (AI, fuzzy TM match)', cell: (i) => <KindChip kind={findingKind(i)} /> },
    { id: 'file', header: 'File', width: 'minmax(120px, 0.9fr)', hideBelow: 900, cell: (i) => <FileName name={i.fileName} /> },
    { id: 'segment', header: 'Seg.', width: '56px', align: 'end', cell: (i) => <span className="num">{i.segmentNumber}</span> },
    { id: 'source', header: 'Source', width: 'minmax(140px, 1.3fr)', cell: (i) => <SegmentText text={i.source} highlights={i.sourceHighlights} severity={i.severity} showWhitespace={showWhitespace} /> },
    { id: 'target', header: 'Translation', width: 'minmax(140px, 1.3fr)', cell: (i) => <SegmentText text={i.target} highlights={i.targetHighlights} severity={i.severity} showWhitespace={showWhitespace} /> },
    {
      id: 'issue',
      header: 'Issue',
      width: 'minmax(140px, 1.1fr)',
      cell: (i) => (
        <span className="issue-cell">
          <span className="issue-msg" title={i.detail}>
            {i.message}
            {i.origin === 'ai' && <AiBadge confidence={i.aiConfidence} />}
          </span>
          <span className="issue-check">{i.reference ? `${i.reference.resource}${i.reference.score !== undefined ? ` · ${i.reference.score}%` : ''}` : label(i.checkId)}</span>
        </span>
      ),
    },
  ];

  return (
    <section className="ext-results" aria-label={`External run #${run.number}`}>
      <div className="ext-results-head">
        <div>
          <h2 className="ext-results-title">External run #{run.number}</h2>
          <p className="muted small">
            {formatDate(run.completedAt)} · {run.profile.projectName} · {run.profile.profileName} (taken {formatDate(run.profile.capturedAt)}){run.profile.ai ? ` · AI review: ${run.profile.ai}` : ''}
          </p>
        </div>
        <div className="ext-results-actions">
          {history.length > 1 && <Select aria-label="External run" value={run.id} onChange={onSelect} options={history.map((r) => ({ value: r.id, label: `Run #${r.number}`, meta: formatDate(r.completedAt) }))} />}
          <Popover
            align="end"
            width={260}
            trigger={({ open, toggle }) => (
              <Button variant="secondary" icon={Download} iconRight={ChevronDown} onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
                Export
              </Button>
            )}
          >
            {(close) => (
              <MenuList
                onClose={close}
                items={[
                  { label: 'Excel (.xlsx)', hint: 'Files, findings with corrections and references, what was not checked', onSelect: () => void save('xlsx') },
                  { label: 'CSV (.csv)', hint: 'Findings with corrections and references', onSelect: () => void save('csv') },
                  { label: 'HTML (.html)', hint: 'To read or share', onSelect: () => void save('html') },
                  { label: 'PDF (.pdf)', hint: services.platform.printToPdf ? 'To print or share' : 'Needs Trados Studio', disabled: !services.platform.printToPdf, onSelect: () => void save('pdf') },
                ]}
              />
            )}
          </Popover>
          <IconButton icon={Trash} label="Delete this run" onClick={() => void askDelete()} />
        </div>
      </div>

      <div className="kpi-row kpi-row-external">
        <KpiTile label="Files checked" value={run.files.filter((f) => !f.error).length} icon={Files} sublabel={`${formatNumber(run.files.filter((f) => f.error).length)} not checked`} />
        <KpiTile label="Segments" value={run.files.reduce((n, f) => n + f.segments, 0)} icon={Rows3} sublabel={`${formatNumber(run.files.length)} file${run.files.length === 1 ? '' : 's'}`} />
        <KpiTile label="Findings" value={run.issues.length} icon={ListChecks} sublabel={`${formatNumber(count((i) => i.severity === 'error'))} errors · ${formatNumber(count((i) => i.severity === 'warning'))} warnings`} />
        <KpiTile label="Verified findings" value={verified} icon={ShieldCheck} tone="error" onClick={() => setKinds(kindOnly('verified') ? [] : ['verified'])} active={kindOnly('verified')} sublabel="Rule-based" />
        <KpiTile label="Suggestions to review" value={run.issues.length - verified} icon={Lightbulb} tone="warning" onClick={() => setKinds(kindOnly('suggestion') ? [] : ['suggestion'])} active={kindOnly('suggestion')} sublabel="AI, fuzzy TM matches" />
        <KpiTile label="Suggested corrections" value={corrections} icon={Sparkles} tone={corrections > 0 ? 'success' : undefined} sublabel="Not applied" />
        <KpiTile label="Not checked" value={notChecked.length} icon={CircleAlert} tone={notChecked.length > 0 ? 'warning' : 'success'} sublabel={notChecked.length > 0 ? 'See below' : 'Every check ran'} />
      </div>

      {notChecked.length > 0 && (
        <ul className="inline-note is-warning ext-notes">
          {notChecked.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      <div className="results-toolbar is-bar">
        <SearchInput value={search} onChange={setSearch} placeholder="Search source, translation, issue, file or resource" className="results-search" />
        <FilterDropdown label="Type" options={(['verified', 'suggestion'] as const).map((k) => ({ value: k, label: FINDING_KIND_LABEL[k], count: count((i) => findingKind(i) === k) }))} selected={kinds} onChange={setKinds} width={240} />
        <FilterDropdown label="Severity" options={(['error', 'warning', 'info'] as Severity[]).map((s) => ({ value: s, label: SEVERITY_META[s].label, count: count((i) => i.severity === s) }))} selected={severities} onChange={setSeverities} width={220} />
        <FilterDropdown
          label="Category"
          options={CHECK_CATALOG.filter((c) => run.issues.some((i) => i.categoryId === c.id)).map((c) => ({ value: c.id, label: c.label, count: count((i) => i.categoryId === c.id) }))}
          selected={categories}
          onChange={(next) => setCategories(next as QaCategoryId[])}
          width={260}
        />
        {run.files.length > 1 && <FilterDropdown label="File" options={run.files.map((f) => ({ value: f.fileId, label: f.name, count: f.findings }))} selected={fileIds} onChange={setFileIds} searchable width={360} />}
        <span className="results-count muted">
          <strong className="num">{formatNumber(rows.length)}</strong> of <span className="num">{formatNumber(run.issues.length)}</span> findings
        </span>
      </div>

      <div className={cx('results-split ext-split', selected && 'has-inspector')} ref={splitRef} style={panel.style}>
        <div className="results-table card">
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(i) => i.id}
            rowHeight={56}
            ariaLabel="External findings"
            selectedKey={selected?.id ?? null}
            onSelect={(i) => setSelectedId(i.id)}
            onActivate={(i) => setSelectedId(i.id)}
            empty={<EmptyState compact icon={ListChecks} title={run.issues.length ? 'No findings match the filters' : 'No findings'} description={run.issues.length ? 'Adjust or clear the filters.' : 'Every check that ran passed for these files.'} />}
          />
        </div>
        {selected && <SplitHandle containerRef={splitRef} width={panel.width} onChange={panel.setWidth} />}
        {selected && (
          <FindingDetails
            issue={selected}
            checkName={label(selected.checkId)}
            sourceLanguage={run.profile.sourceLanguage}
            position={selectedIndex + 1}
            total={rows.length}
            onPrev={() => setSelectedId(rows[Math.max(0, selectedIndex - 1)].id)}
            onNext={() => setSelectedId(rows[Math.min(rows.length - 1, selectedIndex + 1)].id)}
            onClose={() => setSelectedId(null)}
            showWhitespace={showWhitespace}
          />
        )}
      </div>
    </section>
  );
}

function KindChip({ kind }: { kind: FindingKind }) {
  return (
    <span className={cx('kind-chip', `is-${kind}`)} title={kind === 'verified' ? 'Established by a rule: a 100% TM match, a termbase entry, a tag, number or spacing check' : 'To check: an AI finding, or a difference from a fuzzy TM match'}>
      {kind === 'verified' ? 'Verified' : 'Suggestion'}
    </span>
  );
}

/** A finding's details, read only: what was found, the TM match or termbase entry, and the suggested correction (never applied). */
function FindingDetails({
  issue,
  checkName,
  sourceLanguage,
  position,
  total,
  onPrev,
  onNext,
  onClose,
  showWhitespace,
}: {
  issue: QaIssue;
  checkName: string;
  sourceLanguage: string;
  position: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  showWhitespace: boolean;
}) {
  const r = issue.reference;
  const diff = issue.suggestion !== undefined ? diffMiddle(issue.target, issue.suggestion) : null;
  const cell = issue.sourceRef;
  return (
    <aside className="inspector" aria-label="Finding details">
      <div className="inspector-header">
        <div className="inspector-badges">
          <SeverityBadge severity={issue.severity} />
          <KindChip kind={findingKind(issue)} />
          {issue.origin === 'ai' && <AiBadge confidence={issue.aiConfidence} />}
        </div>
        <div className="inspector-nav">
          <span className="muted num small">
            {position} / {total}
          </span>
          <IconButton icon={ArrowUp} label="Previous finding" size="sm" onClick={onPrev} disabled={position <= 1} />
          <IconButton icon={ArrowDown} label="Next finding" size="sm" onClick={onNext} disabled={position >= total} />
          <IconButton icon={X} label="Close details" size="sm" onClick={onClose} />
        </div>
      </div>
      <div className="inspector-body">
        <h2 className="inspector-title">{issue.message}</h2>
        <p className="inspector-location">
          <MapPin size={13} aria-hidden />
          <FileName name={issue.fileName} />
          <span className="muted">
            · Segment {issue.segmentNumber}
            {issue.segmentId && issue.segmentId !== String(issue.segmentNumber) ? ` (ID ${issue.segmentId})` : ''}
            {cell ? ` · ${cell.sheet ? `${cell.sheet} ` : ''}${cell.sourceCell ?? `row ${cell.row}`}` : ''}
          </span>
        </p>
        <p className="muted small">
          {categoryLabel(issue.categoryId)} · {checkName}
          {issue.aiModel ? ` · ${issue.aiModel}` : ''}
        </p>

        <section className="inspector-section">
          <h3>
            Source <span className="muted">({sourceLanguage})</span>
          </h3>
          <div className="segment-box" lang={sourceLanguage}>
            <SegmentText text={issue.source} highlights={issue.sourceHighlights} severity={issue.severity} showWhitespace={showWhitespace} />
          </div>
        </section>
        <section className="inspector-section">
          <h3>
            Translation <span className="muted">({issue.targetLanguage})</span>
          </h3>
          <div className="segment-box" lang={issue.targetLanguage}>
            <SegmentText text={issue.target} highlights={issue.targetHighlights} severity={issue.severity} showWhitespace={showWhitespace} />
          </div>
        </section>

        <section className="inspector-section">
          <h3>Detected issue</h3>
          <p className="inspector-text">{issue.detail}</p>
        </section>
        {issue.expected && (
          <section className="inspector-section">
            <h3>Expected behavior</h3>
            <p className="inspector-text">{issue.expected}</p>
          </section>
        )}

        {r && (
          <section className="inspector-section">
            <h3>
              {r.kind === 'tm' ? <Database size={14} aria-hidden /> : <BookOpen size={14} aria-hidden />} {r.kind === 'tm' ? 'Translation memory' : 'Termbase'} · {r.resource}
              {r.score !== undefined && (
                <span className="muted">
                  {' '}
                  · {r.score}% match{r.exact ? ', same source' : ''}
                </span>
              )}
            </h3>
            {r.kind === 'tm' ? (
              <dl className="ext-ref">
                <dt>TM source</dt>
                <dd lang={sourceLanguage}>{r.source}</dd>
                <dt>TM translation</dt>
                <dd lang={issue.targetLanguage}>{r.target}</dd>
              </dl>
            ) : (
              <dl className="ext-ref">
                <dt>Term</dt>
                <dd lang={sourceLanguage}>{r.source}</dd>
                <dt>Approved</dt>
                <dd lang={issue.targetLanguage}>{r.terms?.length ? r.terms.join(' · ') : '—'}</dd>
                {r.forbidden?.length ? (
                  <>
                    <dt>Forbidden</dt>
                    <dd lang={issue.targetLanguage} className="tone-error-text">
                      {r.forbidden.join(' · ')}
                    </dd>
                  </>
                ) : null}
                {r.definition && (
                  <>
                    <dt>Definition</dt>
                    <dd>{r.definition}</dd>
                  </>
                )}
              </dl>
            )}
          </section>
        )}

        <section className="inspector-section suggestion">
          <div className="inspector-section-head">
            <h3>
              <Lightbulb size={14} aria-hidden /> Suggested correction
            </h3>
            <span className="suggestion-note">Suggestion only · not applied</span>
          </div>
          {issue.suggestion !== undefined && diff ? (
            <div className="segment-box is-suggestion" lang={issue.targetLanguage}>
              <SegmentText text={issue.suggestion} highlights={diff.after.end > diff.after.start ? [diff.after] : []} tone="suggestion" showWhitespace={showWhitespace} />
            </div>
          ) : (
            <p className="inspector-text muted">No automatic suggestion for this finding.</p>
          )}
          <p className="readonly-hint">External files are only read. Correct the file in its own translation environment: the exported report has this finding, its correction and its reference.</p>
        </section>
      </div>
    </aside>
  );
}
