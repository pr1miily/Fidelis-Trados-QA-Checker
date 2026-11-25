import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Database, Download, FolderOpen, RefreshCw, TriangleAlert, XCircle } from 'lucide-react';
import { cx } from '../../lib/cx';
import { formatNumber } from '../../lib/format';
import { makeId } from '../../lib/ids';
import type { TradosProject } from '../../models';
import { services } from '../../services';
import type { ProjectTm, TmExportFilter, TmLanguagePair } from '../../services/trados/types';
import { exportFileName } from '../../qa/tmEditing';
import { useAppStore } from '../../state/appStore';
import { Badge } from '../../components/Badges';
import { Button, IconButton } from '../../components/Button';
import { Checkbox, Field, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { Card, CatLoader, EmptyState, PageHeader } from '../../components/Layout';
import { Modal } from '../../components/Modal';
import { NoProjectState } from '../../components/NoProjectState';
import { TmSearchPanel } from './TmSearch';
import { TmBrowsePanel } from './TmBrowse';
import { TmCleanupPanel } from './TmCleanup';
import { samePair, searchable, useProjectTms } from './projectTms';

const SUBTITLE = 'Search, edit and export the translation memories of the Trados project.';
const pairKey = (pair: { source: string; target: string }) => `${pair.source}\u0000${pair.target}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
/** The folder of the last export, offered again for the next one (this session). */
let lastFolder = '%DOWNLOADS%';

/**
 * Translation Memories: the TMs assigned to the project in Trados, by language pair; searched, their entries edited
 * and saved to the TM, and exported to TMX. Select TM → Search → Review Results → Edit → Save or Export. Kept open
 * (AppShell) while other screens show, so the search and selection stay.
 */
export function TranslationMemoriesScreen() {
  const project = useAppStore((s) => s.project);
  if (!services.translationMemories) {
    return (
      <div className="page">
        <PageHeader title="Translation Memories" subtitle={SUBTITLE} />
        <Card>
          <EmptyState icon={Database} title="Translation Memories work inside Trados Studio" description="Fidelis searches, edits and exports the project's translation memories through Trados Studio 2024. Open Fidelis in Trados to use them." />
        </Card>
      </div>
    );
  }
  if (!project) {
    return (
      <div className="page">
        <PageHeader title="Translation Memories" subtitle={SUBTITLE} />
        <NoProjectState description="Select a Trados project to work with its translation memories." />
      </div>
    );
  }
  return <TmWorkspace key={project.id} project={project} />;
}

/** A TM's state in one word or two, with why on hover. */
function TmBadges({ tm }: { tm: ProjectTm }) {
  if (tm.error) return <Badge tone="error" title={tm.error}>Unavailable</Badge>;
  if (tm.notSearchable) return <Badge tone="warning" title={tm.notSearchable}>No access</Badge>;
  return (
    <>
      <Badge tone={tm.server ? 'info' : 'neutral'}>{tm.server ? 'Server' : 'File'}</Badge>
      {tm.notEditable && tm.notAddable && (
        <Badge tone="warning" title={tm.notEditable}>
          Read-only
        </Badge>
      )}
      {!tm.enabled && <Badge title="Switched off in the project's translation memory settings">Off in project</Badge>}
    </>
  );
}

function TmWorkspace({ project }: { project: TradosProject }) {
  const { pairs, error, loading, reload } = useProjectTms(project);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  // The TMs selected, per language pair (none chosen yet: every TM that can be searched).
  const [chosen, setChosen] = useState<Record<string, string[]>>({});
  const [exporting, setExporting] = useState(false);
  const [section, setSection] = useState<'search' | 'browse' | 'cleanup'>('search');

  const sources = [...new Set((pairs ?? []).map((p) => p.source))];
  const pair = (pairs ?? []).find((p) => samePair(p, source, target)) ?? (pairs ?? []).find((p) => p.source === source) ?? pairs?.[0];
  useEffect(() => {
    if (!pair) return;
    if (pair.source !== source) setSource(pair.source);
    if (pair.target !== target) setTarget(pair.target);
    // Only a pair the project no longer has is replaced.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pair]);

  const key = pair ? pairKey(pair) : '';
  const available = (pair?.tms ?? []).filter(searchable);
  const selectedIds = chosen[key] ?? available.map((t) => t.id);
  const selected = available.filter((t) => selectedIds.includes(t.id));
  const unavailable = (pair?.tms ?? []).filter((t) => !searchable(t));
  const toggle = (tm: ProjectTm, on: boolean) => setChosen((c) => ({ ...c, [key]: on ? [...selectedIds, tm.id] : selectedIds.filter((id) => id !== tm.id) }));
  // A stable request object per TM selection, so the panel searches again only when the TMs change.
  const searchPair = useMemo(() => (pair ? { source: pair.source, target: pair.target } : null), [pair?.source, pair?.target]);

  if (!pairs) {
    return (
      <div className="page">
        <PageHeader title="Translation Memories" subtitle={project.name} />
        <Card>
          {error ? (
            <EmptyState icon={TriangleAlert} title="The translation memories could not be read" description={error} actions={<Button icon={RefreshCw} onClick={() => void reload()} disabled={loading}>Read again</Button>} />
          ) : (
            <CatLoader label="Opening the project's translation memories" />
          )}
        </Card>
      </div>
    );
  }

  const none = pairs.every((p) => p.tms.length === 0);
  return (
    <div className="page page-termbases page-tms">
      <div className="tb-head">
        <div className="tb-head-title">
          <h1 className="page-title">Translation Memories</h1>
          <span className="tb-head-project muted small" title={project.name}>
            {project.name}
          </span>
        </div>
        <div className="tb-head-bar">
          <Field label="Source Language" className="tm-lang">
            <Select aria-label="Source Language" className="tb-select" value={source} onChange={setSource} disabled={sources.length < 2} options={sources.map((s) => ({ value: s, label: s }))} />
          </Field>
          <Field label="Target Language" className="tm-lang">
            <Select
              aria-label="Target Language"
              className="tb-select"
              value={target}
              onChange={setTarget}
              options={pairs.filter((p) => p.source === source).map((p) => ({ value: p.target, label: p.target, meta: `${p.tms.filter(searchable).length} TM${p.tms.filter(searchable).length === 1 ? '' : 's'}` }))}
            />
          </Field>
          <SegmentedControl
            size="sm"
            ariaLabel="Translation memory section"
            value={section}
            onChange={setSection}
            options={[
              { value: 'search', label: 'Search' },
              { value: 'browse', label: 'Browse entries' },
              { value: 'cleanup', label: 'Cleanup' },
            ]}
          />
          <div className="tb-head-actions">
            <IconButton icon={RefreshCw} label="Read the project's translation memories again" onClick={() => void reload()} disabled={loading} />
            <Button size="sm" icon={Download} onClick={() => setExporting(true)} disabled={none}>
              Export Translation Memory
            </Button>
          </div>
        </div>
      </div>
      {error && (
        <p className="inline-note is-warning tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>The translation memories could not be read again: {error} The list read before is shown.</span>
        </p>
      )}
      {none ? (
        <Card>
          <EmptyState icon={Database} title="This project has no translation memories" description="Add them in Trados: Project Settings > Language Pairs > All Language Pairs > Translation Memory and Automated Translation." />
        </Card>
      ) : (
        pair &&
        searchPair && (
          <>
            <div className="tm-pick" role="group" aria-label="Select Translation Memories">
              <span className="tm-pick-label">Select Translation Memories</span>
              {pair.tms.length === 0 && <span className="muted small">No translation memory for {pair.source} → {pair.target}.</span>}
              {pair.tms.map((tm) => (
                <span key={tm.id} className={cx('tm-chip', !searchable(tm) && 'is-off')} title={tm.error ?? tm.notSearchable ?? undefined}>
                  <Checkbox label={tm.name} checked={searchable(tm) && selectedIds.includes(tm.id)} disabled={!searchable(tm)} onChange={(on) => toggle(tm, on)} />
                  <TmBadges tm={tm} />
                </span>
              ))}
              {available.length > 1 && (
                <Button size="sm" variant="ghost" onClick={() => setChosen((c) => ({ ...c, [key]: available.map((t) => t.id) }))} disabled={selected.length === available.length}>
                  Search All
                </Button>
              )}
            </div>
            {unavailable.map((tm) => (
              <p key={tm.id} className="inline-note is-warning tb-note">
                <TriangleAlert size={14} aria-hidden />
                <span>
                  {tm.name} cannot be searched: {tm.error ?? tm.notSearchable}
                </span>
              </p>
            ))}
            {/* Each section keeps its search, pages and selection while another is shown. */}
            <div className="tm-method" hidden={section !== 'search'}>
              <TmSearchPanel project={project} pair={searchPair} tms={selected} />
            </div>
            <div className="tm-method" hidden={section !== 'browse'}>
              <TmBrowsePanel project={project} pair={searchPair} tms={selected} />
            </div>
            <div className="tm-method" hidden={section !== 'cleanup'}>
              <TmCleanupPanel project={project} pair={searchPair} tms={selected} />
            </div>
          </>
        )
      )}
      {exporting && <TmExportDialog project={project} pairs={pairs} current={pair} preselected={selected.map((t) => t.id)} onClose={() => setExporting(false)} />}
    </div>
  );
}

interface ExportJob {
  pair: TmLanguagePair;
  tm: ProjectTm;
  fileName: string;
  exportId: string;
  status: 'waiting' | 'running' | 'done' | 'cancelled' | 'failed' | 'skipped';
  processed: number;
  exported: number;
  total: number;
  path?: string | null;
  units?: number;
  error?: string;
}

/**
 * Export Translation Memory: TMs of any language pair, each to a TMX file of its own, whole or filtered, with Trados'
 * own TMX export. Asks before replacing an existing file; shows each export's progress; can be cancelled.
 */
function TmExportDialog({ project, pairs, current, preselected, onClose }: { project: TradosProject; pairs: TmLanguagePair[]; current?: TmLanguagePair; preselected: string[]; onClose: () => void }) {
  const confirm = useAppStore((s) => s.confirm);
  const toast = useAppStore((s) => s.toast);
  const exportable = (tm: ProjectTm) => !tm.error && !tm.notExportable;
  const choices = pairs.flatMap((p) => p.tms.map((tm) => ({ pair: p, tm, key: `${pairKey(p)}\u0000${tm.id}` })));
  const [picked, setPicked] = useState<string[]>(() => choices.filter((c) => current && samePair(c.pair, current.source, current.target) && preselected.includes(c.tm.id) && exportable(c.tm)).map((c) => c.key));
  const [scope, setScope] = useState<'full' | 'filtered'>('full');
  const [filter, setFilter] = useState<TmExportFilter>({});
  const [folder, setFolder] = useState(lastFolder);
  const [names, setNames] = useState<Record<string, string>>({});
  const [jobs, setJobs] = useState<ExportJob[] | null>(null);
  const [checking, setChecking] = useState(false);
  const cancelled = useRef(false);
  const running = jobs?.some((j) => j.status === 'running' || j.status === 'waiting') ?? false;
  const today = new Date();
  const nameOf = (c: (typeof choices)[number]) => names[c.key] ?? exportFileName(c.tm.name, c.pair.source, c.pair.target, today);
  const chosen = choices.filter((c) => picked.includes(c.key));
  const filtered = scope === 'filtered' && Boolean(filter.sourceContains?.trim() || filter.targetContains?.trim() || filter.changedFrom);
  const update = (exportId: string, patch: Partial<ExportJob>) => setJobs((js) => js?.map((j) => (j.exportId === exportId ? { ...j, ...patch } : j)) ?? js);

  const pick = async () => {
    const folderChosen = await services.platform.pickFolder?.(folder);
    if (folderChosen) setFolder((lastFolder = folderChosen));
  };

  const start = async () => {
    setChecking(true);
    let targets: { path: string; exists: boolean }[];
    try {
      targets = await Promise.all(chosen.map((c) => services.translationMemories!.checkExport(folder, nameOf(c))));
    } catch (error) {
      toast({ tone: 'error', title: 'The export cannot start', description: messageOf(error), error, component: 'tm' });
      return;
    } finally {
      setChecking(false);
    }
    const twice = targets.find((t, i) => targets.findIndex((u) => u.path.toLowerCase() === t.path.toLowerCase()) !== i);
    if (twice) {
      toast({ tone: 'error', title: 'Two exports have the same file name', description: twice.path });
      return;
    }
    const existing = targets.filter((t) => t.exists);
    if (existing.length > 0) {
      const ok = await confirm({
        title: existing.length === 1 ? 'Replace the existing file?' : `Replace ${existing.length} existing files?`,
        message: `${existing.map((t) => t.path).join(' · ')}. ${existing.length === 1 ? 'It is' : 'Each is'} replaced only once ${existing.length === 1 ? 'its' : 'its own'} new export is complete; until then it stays as it is.`,
        confirmLabel: 'Replace',
        tone: 'danger',
      });
      if (!ok) return;
    }
    cancelled.current = false;
    const list: ExportJob[] = chosen.map((c) => ({ pair: c.pair, tm: c.tm, fileName: nameOf(c), exportId: makeId('tmx'), status: 'waiting', processed: 0, exported: 0, total: 0 }));
    setJobs(list);
    // One TM at a time: each gets its own file; the TMs and the server are not asked for several exports at once.
    for (const job of list) {
      if (cancelled.current) {
        update(job.exportId, { status: 'skipped' });
        continue;
      }
      update(job.exportId, { status: 'running' });
      try {
        const result = await services.translationMemories!.export(
          project,
          { source: job.pair.source, target: job.pair.target },
          job.tm.id,
          { exportId: job.exportId, folder, fileName: job.fileName, overwrite: true, ...(scope === 'filtered' ? filter : {}) },
          (p) => update(job.exportId, p),
        );
        update(job.exportId, result.cancelled ? { status: 'cancelled' } : { status: 'done', path: result.path, units: result.units });
      } catch (error) {
        update(job.exportId, { status: 'failed', error: messageOf(error) });
      }
    }
  };

  const cancel = () => {
    cancelled.current = true;
    const active = jobs?.find((j) => j.status === 'running');
    if (active) void services.translationMemories!.cancelExport(active.exportId);
  };

  const finished = jobs !== null && !running;
  return (
    <Modal
      open
      title="Export Translation Memory"
      description="TMX files written by Trados' own export: one file per translation memory and language pair."
      onClose={() => !running && onClose()}
      width={720}
      footer={
        jobs ? (
          running ? (
            <Button icon={XCircle} onClick={cancel}>
              Cancel export
            </Button>
          ) : (
            <Button variant="primary" onClick={onClose}>
              Close
            </Button>
          )
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" icon={Download} onClick={() => void start()} disabled={chosen.length === 0 || !folder.trim() || (scope === 'filtered' && !filtered)} loading={checking}>
              {chosen.length > 1 ? `Export ${chosen.length} files` : 'Export'}
            </Button>
          </>
        )
      }
    >
      {jobs ? (
        <ul className="tm-jobs">
          {jobs.map((job) => (
            <li key={job.exportId}>
              <div className="tm-job-head">
                {job.status === 'running' ? <CatLoader label="Exporting" size={22} className="tb-cat-inline" /> : job.status === 'done' ? <CheckCircle2 size={16} aria-hidden className="text-success" /> : job.status === 'failed' ? <TriangleAlert size={16} aria-hidden className="text-error" /> : null}
                <strong>{job.tm.name}</strong>
                <span className="muted small">
                  {job.pair.source} → {job.pair.target}
                </span>
                <span className="tm-job-state small">
                  {job.status === 'waiting'
                    ? 'Waiting'
                    : job.status === 'running'
                      ? job.total === 0
                        ? 'Starting'
                        : job.tm.server
                          ? `${formatNumber(job.exported)} exported · the TM has ${formatNumber(job.total)} entries`
                          : `${formatNumber(job.processed)} of ${formatNumber(job.total)} entries read · ${formatNumber(job.exported)} exported`
                      : job.status === 'done'
                        ? `${formatNumber(job.units ?? 0)} entries exported`
                        : job.status === 'cancelled'
                          ? 'Cancelled: no file written'
                          : job.status === 'skipped'
                            ? 'Not exported (cancelled)'
                            : 'Failed'}
                </span>
              </div>
              {/* A server reports its count only when it is done: its bar shows activity, not a share. */}
              {job.status === 'running' && (job.tm.server ? <progress className="tm-progress" aria-label={`Export of ${job.tm.name}`} /> : job.total > 0 && <progress className="tm-progress" max={job.total} value={job.processed} aria-label={`Export of ${job.tm.name}`} />)}
              {job.status === 'running' && job.tm.server && <span className="muted small">The server exports it; Cancel stops waiting for it, and the server may finish its own export.</span>}
              {job.error && <p className="inline-note is-warning">{job.error}</p>}
              {job.path && (
                <span className="tm-job-path small">
                  {job.path}{' '}
                  <button type="button" className="link-btn" onClick={() => void services.platform.revealInFolder(job.path!).catch(() => undefined)}>
                    Show in folder
                  </button>
                </span>
              )}
            </li>
          ))}
          {finished && <p className="muted small">The TMX files hold each entry with its languages, fields and context, as Trados exports them, and can be imported into any compatible translation memory.</p>}
        </ul>
      ) : (
        <div className="form-stack">
          <Field label="Translation memories">
            <div className="tm-export-list">
              {pairs.map((p) =>
                p.tms.length === 0 ? null : (
                  <div key={pairKey(p)} className="tm-export-pair">
                    <span className="tm-label">
                      {p.source} → {p.target}
                    </span>
                    {p.tms.map((tm) => {
                      const k = `${pairKey(p)}\u0000${tm.id}`;
                      const why = tm.error ?? tm.notExportable;
                      return (
                        <div key={k} className="tm-export-row" title={why ?? undefined}>
                          <Checkbox label={tm.name} checked={picked.includes(k)} disabled={Boolean(why)} onChange={(on) => setPicked((ps) => (on ? [...ps, k] : ps.filter((x) => x !== k)))} />
                          {why ? <span className="muted small">Not possible: {why}</span> : picked.includes(k) && <TextInput aria-label={`File name for ${tm.name}`} className="tm-file-name" value={nameOf({ pair: p, tm, key: k })} onChange={(e) => setNames((n) => ({ ...n, [k]: e.target.value }))} />}
                        </div>
                      );
                    })}
                  </div>
                ),
              )}
            </div>
          </Field>
          <Field label="Export scope">
            <SegmentedControl size="sm" ariaLabel="Export scope" value={scope} onChange={setScope} options={[{ value: 'full', label: 'Full TM' }, { value: 'filtered', label: 'Filtered Content' }]} />
          </Field>
          {scope === 'filtered' && (
            <div className="tb-grid">
              <Field label="Source contains" htmlFor="tm-filter-source">
                <TextInput id="tm-filter-source" value={filter.sourceContains ?? ''} onChange={(e) => setFilter((f) => ({ ...f, sourceContains: e.target.value }))} />
              </Field>
              <Field label="Translation contains" htmlFor="tm-filter-target">
                <TextInput id="tm-filter-target" value={filter.targetContains ?? ''} onChange={(e) => setFilter((f) => ({ ...f, targetContains: e.target.value }))} />
              </Field>
              <Field label="Changed on or after" htmlFor="tm-filter-date">
                <TextInput id="tm-filter-date" type="date" value={filter.changedFrom ?? ''} onChange={(e) => setFilter((f) => ({ ...f, changedFrom: e.target.value }))} />
              </Field>
            </div>
          )}
          {scope === 'filtered' && !filtered && <p className="muted small">Give at least one condition: only the entries that meet all of them are exported.</p>}
          <Field label="Destination folder" help="%DOWNLOADS% is your Downloads folder. A file of the same name is replaced only after you confirm it.">
            <div className="tb-row">
              <TextInput aria-label="Destination folder" className="tm-folder" value={folder} onChange={(e) => (setFolder(e.target.value), (lastFolder = e.target.value))} />
              {services.platform.pickFolder && (
                <Button size="sm" icon={FolderOpen} onClick={() => void pick()}>
                  Browse
                </Button>
              )}
            </div>
          </Field>
        </div>
      )}
    </Modal>
  );
}
