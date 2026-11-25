import { useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Download, FileText, ListChecks, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { cx } from '../../lib/cx';
import { formatDateTime } from '../../lib/format';
import type { FindingRef } from '../../qa/analytics';
import type { AnalyticsLabels } from '../../qa/analyticsReport';
import type { ProjectHistory } from '../../qa/history';
import { GATE_INFO, STATUS_LABEL, latestDecision, type Approval, type DeliveryReadiness, type Readiness, type ReadinessStatus } from '../../qa/readiness';
import { readinessHtml, readinessTables } from '../../qa/readinessReport';
import { REPORT_STYLE, tablesToXlsx } from '../../qa/reportFormatters';
import { toCsv } from '../../qa/termExchange';
import { APP_NAME } from '../../config/app';
import { services } from '../../services';
import { useAppStore } from '../../state/appStore';
import { INITIAL_READINESS_VIEW, useAnalyticsStore, type ReadinessSection, type ReadinessView } from '../../state/analyticsStore';
import { useReadiness, useReadinessStore, type ReadinessFileInfo } from '../../state/readinessStore';
import { SeverityBadge } from '../../components/Badges';
import { Button } from '../../components/Button';
import { DataTable, type Column, type TableSort } from '../../components/DataTable';
import { FileName } from '../../components/FileName';
import { SearchInput, SegmentedControl, Select } from '../../components/FormControls';
import { CatLoader, EmptyState } from '../../components/Layout';
import { MenuList, Popover } from '../../components/Popover';
import { GateEditor, GateList } from './ReadinessGates';
import { ReadinessRail, outstandingOf } from './ReadinessRail';
import { FILE_STATE_META, GATE_META, ReadinessBadge, StateBadge, decisionState, gateGroup, gateState, type StateMeta } from './readinessUi';

/** Minutes after which the files' state read for the assessment is shown as old (reassess to read them again). */
const STALE_MINUTES = 15;
const ORDER: ReadinessStatus[] = ['blocked', 'notEvaluated', 'review', 'warnings', 'ready'];
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Delivery readiness in Analytics, one workspace: the delivery's status and overview on top; the quality gates, files,
 * outstanding findings, decisions and history as sections of one panel; and beside them the delivery or file selected
 * with its review decision. Everything is computed from the QA history, the risk and the files as they are now; nothing
 * here changes a finding, a file or a risk. A decision is recorded apart, tied to the evidence.
 */
export function ReadinessPanel({ history, projectId, projectName, labels, onDrill }: { history: ProjectHistory; projectId: string; projectName: string; labels: AnalyticsLabels; onDrill: (title: string, refs: FindingRef[]) => void }) {
  const { readiness: r, scope, config, isOpen, checking, checkedAt, files, refresh } = useReadiness(history, projectId);
  const view = useAnalyticsStore((s) => s.readiness) ?? INITIAL_READINESS_VIEW;
  const update = useAnalyticsStore((s) => s.update);
  const approvals = useReadinessStore((s) => s.approvals);
  const configs = useReadinessStore((s) => s.configs);
  const [editing, setEditing] = useState(false);
  const setView = (patch: Partial<ReadinessView>) => update({ readiness: { ...useAnalyticsStore.getState().readiness, ...patch } });

  if (!r || !config) return <CatLoader label="Assessing the delivery" />;

  const nameOf = (target: string) => (target === 'delivery' ? projectName : labels.file(target));
  const current = (view.target !== 'delivery' && r.files.find((f) => f.target === view.target)) || r.delivery;
  const select = (target: string) => setView({ target });
  const approvalRequired = config.gates.some((g) => g.id === 'approval' && g.enabled);
  const projectApprovals = approvals.filter((a) => a.projectId === projectId);
  const nextVersion = Math.max(1, ...Object.values(configs).flat().map((c) => c.version)) + 1;
  const outstanding = outstandingOf(current);
  const toggle = (id: string) => setView({ expanded: view.expanded.includes(id) ? view.expanded.filter((x) => x !== id) : [...view.expanded, id] });

  const sections: { value: ReadinessSection; label: string; count?: number }[] = [
    { value: 'gates', label: 'Quality gates', count: current.gates.length },
    { value: 'files', label: 'Files', count: r.files.length },
    { value: 'findings', label: 'Outstanding findings', count: outstanding.length },
    { value: 'approvals', label: 'Reviews', count: projectApprovals.length },
    { value: 'history', label: 'History' },
  ];

  return (
    <div className="rd">
      <ReadinessHeader readiness={r} projectName={projectName} scope={scope} files={files} isOpen={isOpen} checking={checking} checkedAt={checkedAt} approvalRequired={approvalRequired} onRefresh={refresh} onSection={(section, patch) => setView({ section, ...patch })} report={<ReportMenu readiness={r} approvals={projectApprovals} nameOf={nameOf} projectName={projectName} />} />

      <div className="rd-body">
        <section className="card rd-main" aria-label="Readiness details">
          <div className="rd-main-head">
            <SegmentedControl<ReadinessSection> size="sm" ariaLabel="Readiness section" value={view.section} onChange={(section) => setView({ section })} options={sections} />
            {view.section === 'gates' && !editing && (
              <Button size="sm" variant="ghost" icon={SlidersHorizontal} onClick={() => setEditing(true)}>
                Configure gates
              </Button>
            )}
            {view.section === 'findings' && outstanding.length > 0 && (
              <Button size="sm" variant="secondary" icon={ArrowRight} onClick={() => onDrill(`${nameOf(current.target)}: outstanding findings`, outstanding)}>
                Show all {outstanding.length}
              </Button>
            )}
          </div>
          <div className="rd-main-body">
            {(view.section === 'gates' || view.section === 'findings') && <TargetLine readiness={current} nameOf={nameOf} onBack={() => select('delivery')} editing={view.section === 'gates' && editing} />}
            {view.section === 'gates' &&
              (editing ? (
                <GateEditor key={`${projectId}-${config.version}`} projectId={projectId} gates={config.gates} nextVersion={nextVersion} onDone={() => setEditing(false)} />
              ) : (
                <GateList readiness={current} nameOf={nameOf} expanded={view.expanded} onToggle={toggle} showPassed={view.showPassed} onShowPassed={(showPassed) => setView({ showPassed })} onDrill={onDrill} onFile={select} onAllFiles={() => setView({ section: 'files', status: 'attention' })} />
              ))}
            {view.section === 'files' && <FilesSection readiness={r} files={files} view={view} setView={setView} nameOf={nameOf} checking={checking} isOpen={isOpen} onDrill={onDrill} />}
            {view.section === 'findings' && <FindingsSection refs={outstanding} labels={labels} title={nameOf(current.target)} onDrill={onDrill} />}
            {view.section === 'approvals' && <ReviewsSection readiness={r} approvals={projectApprovals} approvalRequired={approvalRequired} nameOf={nameOf} onTarget={select} />}
            {view.section === 'history' && <HistorySection projectId={projectId} />}
          </div>
        </section>

        <aside className="card rd-rail" aria-label="Selected for review">
          <ReadinessRail readiness={current} projectId={projectId} configVersion={config.version} approvalRequired={approvalRequired} nameOf={nameOf} onBack={() => select('delivery')} onDrill={onDrill} onGates={view.section === 'gates' ? undefined : () => setView({ section: 'gates' })} />
        </aside>
      </div>
    </div>
  );
}

function TargetLine({ readiness, nameOf, onBack, editing }: { readiness: Readiness; nameOf: (t: string) => string; onBack: () => void; editing: boolean }) {
  if (editing) return <p className="rd-target small muted">Quality gates in force for this project. A save applies to the delivery and every file.</p>;
  if (readiness.target === 'delivery') return <p className="rd-target small muted">For the delivery: every file of the project. Select a file in Files to see its own.</p>;
  return (
    <p className="rd-target small">
      <span className="muted">For the file</span> <strong>{nameOf(readiness.target)}</strong>
      <button type="button" className="link-btn" onClick={onBack}>
        <ArrowLeft size={12} aria-hidden /> Back to the delivery
      </button>
    </p>
  );
}

function ReadinessHeader({
  readiness: r,
  projectName,
  scope,
  files,
  isOpen,
  checking,
  checkedAt,
  approvalRequired,
  onRefresh,
  onSection,
  report,
}: {
  readiness: DeliveryReadiness;
  projectName: string;
  scope: 'project' | 'default' | 'builtIn';
  files: Map<string, ReadinessFileInfo>;
  isOpen: boolean;
  checking: boolean;
  checkedAt: string | null;
  approvalRequired: boolean;
  onRefresh: () => void;
  onSection: (section: ReadinessSection, patch?: Partial<ReadinessView>) => void;
  report: ReactNode;
}) {
  const d = r.delivery;
  const groups = d.gates.map((g) => ({ g, group: gateGroup(g, d), state: gateState(g, d) }));
  const quality = groups.filter((x) => x.g.id !== 'approval');
  const passed = quality.filter((x) => x.group === 'passed').length;
  const failed = quality.filter((x) => x.group === 'blocking').length;
  const notChecked = quality.filter((x) => x.state === 'notChecked').length;
  const warnings = quality.filter((x) => x.group === 'attention').length - notChecked;
  const attention = r.files.filter((f) => f.status !== 'ready').length;
  const pending = approvalRequired ? [d, ...r.files].filter((x) => ['pending', 'outdated'].includes(decisionState(x, true))).length : 0;
  const infos = [...files.values()];
  const changed = infos.filter((i) => i.state?.status === 'changed').length;
  const ageMinutes = checkedAt ? (Date.now() - Date.parse(checkedAt)) / 60000 : 0;
  const old = ageMinutes > STALE_MINUTES;
  const pairs = [...new Set(infos.filter((i) => i.target).map((i) => `${i.source ?? '?'} → ${i.target}`))];
  const meta = [pairs.slice(0, 3).join(', ') + (pairs.length > 3 ? ` +${pairs.length - 3}` : ''), plural(r.files.length, 'file'), r.latestRun ? `Run #${r.latestRun.number}, ${formatDateTime(r.latestRun.completedAt)}` : 'No QA run yet', `Gates v${r.configVersion} (${scope === 'project' ? 'this project' : scope === 'default' ? 'default' : 'built-in'})`].filter(Boolean);
  const evidence: { value: string; detail: string; meta?: StateMeta } = !isOpen
    ? { value: 'Not known', detail: 'Open the project to read its files', meta: FILE_STATE_META.unknown }
    : checking
      ? { value: 'Checking…', detail: 'Reading the files (SHA-256)', meta: FILE_STATE_META.checking }
      : changed
        ? { value: `${changed} changed`, detail: `Since their latest scan · read ${checkedAt ? formatDateTime(checkedAt) : ''}`, meta: FILE_STATE_META.changed }
        : !checkedAt
          ? { value: 'Not verified', detail: 'The files can be read inside Trados only', meta: FILE_STATE_META.unknown }
          : { value: 'Current', detail: `Files read ${formatDateTime(checkedAt)}${old ? ' · reassess' : ''}`, meta: old ? GATE_META.outdated : FILE_STATE_META.passed };

  return (
    <section className="card rd-head" aria-label="Delivery readiness">
      <div className="rd-head-top">
        <div className="rd-head-main">
          <ReadinessBadge status={d.status} large />
          <div className="rd-head-text">
            <h2 className="rd-title">{projectName}</h2>
            <p className="rd-meta small muted">
              {meta.join(' · ')} · assessed {formatDateTime(r.at)}
            </p>
          </div>
        </div>
        <div className="rd-actions">
          <Button size="sm" variant="secondary" icon={RefreshCw} loading={checking} disabled={!isOpen} onClick={onRefresh} title={isOpen ? 'Read the files (SHA-256) and the decisions recorded again, and assess again' : 'Open the project to read its files again'}>
            Reassess
          </Button>
          {report}
        </div>
      </div>
      <ul className="rd-reasons">
        {d.reasons.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ul>
      <div className="rd-stats">
        <Stat label="Passed" value={`${passed} of ${quality.length}`} detail="quality gates" meta={GATE_META.passed} onClick={() => onSection('gates', { target: 'delivery', showPassed: true })} />
        <Stat label="Failed" value={String(failed)} detail="blocking the delivery" meta={failed ? GATE_META.failed : undefined} onClick={() => onSection('gates', { target: 'delivery' })} />
        <Stat label="Warnings" value={String(warnings)} detail="warnings and exceptions" meta={warnings ? GATE_META.warning : undefined} onClick={() => onSection('gates', { target: 'delivery' })} />
        <Stat label="Not checked" value={String(notChecked)} detail="evidence missing" meta={notChecked ? GATE_META.notChecked : undefined} onClick={() => onSection('gates', { target: 'delivery' })} />
        <Stat label="Files needing attention" value={`${attention} of ${r.files.length}`} detail="not ready yet" onClick={() => onSection('files', { status: 'attention' })} />
        <Stat label="Pending reviews" value={approvalRequired ? String(pending) : 'Not required'} detail={approvalRequired ? 'delivery and files, new or outdated' : 'no Approval gate'} meta={pending ? GATE_META.pending : undefined} onClick={() => onSection('approvals')} />
        <Stat label="Evidence" value={evidence.value} detail={evidence.detail} meta={evidence.meta} onClick={() => onSection('files', { status: 'all' })} />
      </div>
    </section>
  );
}

function Stat({ label, value, detail, meta, onClick }: { label: string; value: string; detail: string; meta?: StateMeta; onClick: () => void }) {
  const Icon = meta?.icon;
  return (
    <button type="button" className={cx('rd-stat', meta && `is-${meta.tone}`)} onClick={onClick}>
      <span className="rd-stat-label">{label}</span>
      <span className="rd-stat-value">
        {Icon && <Icon size={14} aria-hidden />}
        {value}
      </span>
      <span className="rd-stat-detail">{detail}</span>
    </button>
  );
}

interface FileRow {
  r: Readiness;
  info: ReadinessFileInfo;
  name: string;
  outstanding: number;
  open: string[];
}

function FilesSection({ readiness, files, view, setView, nameOf, checking, isOpen, onDrill }: { readiness: DeliveryReadiness; files: Map<string, ReadinessFileInfo>; view: ReadinessView; setView: (p: Partial<ReadinessView>) => void; nameOf: (t: string) => string; checking: boolean; isOpen: boolean; onDrill: (title: string, refs: FindingRef[]) => void }) {
  const [sort, setSort] = useState<TableSort | null>({ key: 'status', direction: 'asc' });
  const all: FileRow[] = readiness.files.map((r) => ({ r, info: files.get(r.target) ?? {}, name: nameOf(r.target), outstanding: outstandingOf(r).length, open: r.gates.filter((g) => g.id !== 'approval' && gateGroup(g, r) !== 'passed').map((g) => g.name) }));
  const q = view.query.trim().toLowerCase();
  const rows = all
    .filter((x) => (view.status === 'all' ? true : view.status === 'attention' ? x.r.status !== 'ready' : x.r.status === view.status))
    .filter((x) => !q || x.name.toLowerCase().includes(q) || `${x.info.source} ${x.info.target}`.toLowerCase().includes(q))
    .sort((a, b) => {
      if (!sort) return 0;
      const by = sort.key === 'file' ? a.name.localeCompare(b.name) : sort.key === 'findings' ? a.outstanding - b.outstanding : sort.key === 'scan' ? (a.info.lastScan?.run.completedAt ?? '').localeCompare(b.info.lastScan?.run.completedAt ?? '') : ORDER.indexOf(a.r.status) - ORDER.indexOf(b.r.status);
      return sort.direction === 'asc' ? by : -by;
    });
  const count = (s: ReadinessView['status']) => all.filter((x) => (s === 'all' ? true : s === 'attention' ? x.r.status !== 'ready' : x.r.status === s)).length;
  const fileState = (x: FileRow) => (!isOpen ? FILE_STATE_META.unknown : checking ? FILE_STATE_META.checking : x.info.state ? FILE_STATE_META[x.info.state.status] : FILE_STATE_META.unknown);
  const columns: Column<FileRow>[] = [
    { id: 'status', header: 'Readiness', width: '170px', sortKey: 'status', cell: (x) => <ReadinessBadge status={x.r.status} /> },
    {
      id: 'file',
      header: 'File',
      width: 'minmax(220px, 2fr)',
      sortKey: 'file',
      cell: (x) => (
        <span className="rd-file-cell">
          <FileName name={x.name} />
          <span className="small muted">{x.info.target ? `${x.info.source ?? '?'} → ${x.info.target}` : 'Language pair not known'}</span>
        </span>
      ),
    },
    { id: 'gates', header: 'Outstanding gates', width: 'minmax(160px, 1.4fr)', hideBelow: 880, cell: (x) => <span className="small truncate" title={x.open.join(', ')}>{x.open.join(', ') || '—'}</span> },
    { id: 'findings', header: 'Findings', width: '84px', align: 'end', sortKey: 'findings', headerTitle: 'Outstanding findings behind its gates', cell: (x) => <span className="num small">{x.outstanding || '—'}</span> },
    { id: 'scan', header: 'Last scan', width: '150px', sortKey: 'scan', hideBelow: 1020, cell: (x) => <span className="small">{x.info.lastScan ? `Run #${x.info.lastScan.run.number} · ${formatDateTime(x.info.lastScan.run.completedAt)}` : 'Never'}</span> },
    { id: 'evidence', header: 'Evidence', width: '160px', hideBelow: 760, cell: (x) => <StateBadge meta={fileState(x)} /> },
    { id: 'review', header: 'Review', width: '120px', hideBelow: 1140, cell: (x) => <StateBadge meta={GATE_META[decisionState(x.r, x.r.gates.some((g) => g.id === 'approval'))]} /> },
  ];
  const statusOptions: { value: ReadinessView['status']; label: string; meta: ReactNode }[] = [
    { value: 'all', label: 'All files', meta: count('all') },
    { value: 'attention', label: 'Needing attention', meta: count('attention') },
    ...ORDER.map((s) => ({ value: s, label: STATUS_LABEL[s], meta: count(s) })),
  ];
  return (
    <div className="rd-files">
      <div className="rd-toolbar">
        <SearchInput value={view.query} onChange={(query) => setView({ query })} placeholder="Search files or languages" />
        <Select<ReadinessView['status']> aria-label="Readiness of the files" value={view.status} onChange={(status) => setView({ status })} options={statusOptions} />
        <span className="small muted">
          {rows.length} of {all.length} · select a file to review it; Enter or double-click shows its findings
        </span>
      </div>
      <div className="rd-table" style={{ height: Math.max(180, Math.min(560, 36 + rows.length * 56)) }}>
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(x) => x.r.target}
          rowHeight={56}
          ariaLabel="Files of the delivery"
          selectedKey={view.target}
          onSelect={(x) => setView({ target: x.r.target })}
          onActivate={(x) => {
            const refs = outstandingOf(x.r);
            if (refs.length) onDrill(`${x.name}: outstanding findings`, refs);
          }}
          sort={sort}
          onSort={(key) => setSort((s) => (s?.key === key ? { key, direction: s.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: 'asc' }))}
          empty={<EmptyState compact icon={FileText} title={all.length ? 'No file matches' : 'No file'} description={all.length ? 'Clear the search or choose All files.' : undefined} />}
        />
      </div>
    </div>
  );
}

function FindingsSection({ refs, labels, title, onDrill }: { refs: FindingRef[]; labels: AnalyticsLabels; title: string; onDrill: (title: string, refs: FindingRef[]) => void }) {
  if (!refs.length) return <EmptyState compact icon={ListChecks} title="No outstanding finding" description="No finding stands behind a gate that is not passing." />;
  const byRule = new Map<string, FindingRef[]>();
  for (const f of refs) byRule.set(f.issue.checkId, [...(byRule.get(f.issue.checkId) ?? []), f]);
  const rows = [...byRule.entries()].sort((a, b) => b[1].length - a[1].length);
  return (
    <>
      <p className="small muted">The open findings behind the gates that are not passing, by rule. They open in the Findings tab, and from there in Translation and QA Results.</p>
      <div className="rd-table-plain">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Rule</th>
              <th scope="col">Severity</th>
              <th scope="col" className="num">
                Findings
              </th>
              <th scope="col" className="num">
                Files
              </th>
              <th scope="col">
                <span className="sr-only">Show</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([checkId, list]) => (
              <tr key={checkId}>
                <td>{labels.check(checkId)}</td>
                <td>
                  <SeverityBadge severity={list[0].issue.severity} />
                </td>
                <td className="num">{list.length}</td>
                <td className="num">{new Set(list.map((f) => f.key)).size}</td>
                <td className="rd-cell-action">
                  <Button size="sm" variant="ghost" icon={ArrowRight} onClick={() => onDrill(`${title}: ${labels.check(checkId)}`, list)}>
                    Show
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ReviewsSection({ readiness: r, approvals, approvalRequired, nameOf, onTarget }: { readiness: DeliveryReadiness; approvals: Approval[]; approvalRequired: boolean; nameOf: (t: string) => string; onTarget: (t: string) => void }) {
  const states = r.files.map((f) => decisionState(f, approvalRequired));
  const tally = (['approved', 'pending', 'outdated', 'rejected'] as const).map((s) => [s, states.filter((x) => x === s).length] as const).filter(([, n]) => n > 0);
  const inForce = (a: Approval) => {
    const x = a.target === 'delivery' ? r.delivery : r.files.find((f) => f.target === a.target);
    const latest = latestDecision(approvals, a.projectId, a.target);
    if (latest?.id !== a.id) return { label: 'Superseded', tone: 'neutral', icon: GATE_META.notRequired.icon } as StateMeta;
    return x?.approvalValid && x.approval?.id === a.id ? ({ ...GATE_META.approved, label: 'In force' } as StateMeta) : GATE_META.outdated;
  };
  return (
    <>
      <dl className="rd-summary">
        <dt>Approval</dt>
        <dd>{approvalRequired ? 'Required: the Approval gate is on. Each file and the delivery need a reviewer’s decision for the evidence as it is now.' : 'Not required: the Approval gate is off. Decisions can still be recorded.'}</dd>
        <dt>Delivery</dt>
        <dd>
          <StateBadge meta={GATE_META[decisionState(r.delivery, approvalRequired)]} />
        </dd>
        <dt>Files</dt>
        <dd className="rd-tally">{tally.length ? tally.map(([s, n]) => <StateBadge key={s} meta={{ ...GATE_META[s], label: `${n} ${GATE_META[s].label.toLowerCase()}` }} />) : <span className="small muted">No decision required or recorded</span>}</dd>
      </dl>
      <h3 className="rd-subtitle">Decisions recorded, newest first (never edited or removed)</h3>
      {approvals.length === 0 ? (
        <p className="small muted">No decision yet. Decide in the panel on the right, for the delivery or the file selected.</p>
      ) : (
        <div className="rd-table-plain">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">For</th>
                <th scope="col">Decision</th>
                <th scope="col">Reviewer</th>
                <th scope="col">Exceptions and reason</th>
                <th scope="col">Gates</th>
                <th scope="col">State</th>
              </tr>
            </thead>
            <tbody>
              {[...approvals].reverse().map((a) => (
                <tr key={a.id}>
                  <td className="nowrap">{formatDateTime(a.at)}</td>
                  <td>
                    <button type="button" className="link-btn" onClick={() => onTarget(a.target)}>
                      {a.target === 'delivery' ? 'Delivery' : nameOf(a.target)}
                    </button>
                  </td>
                  <td>
                    <StateBadge meta={GATE_META[a.decision]} />
                  </td>
                  <td>{a.reviewer}</td>
                  <td className="small">{[a.exceptions.map((g) => GATE_INFO[g].name).join(', '), a.comment].filter(Boolean).join(' · ') || '—'}</td>
                  <td>v{a.configVersion}</td>
                  <td>
                    <StateBadge meta={inForce(a)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function HistorySection({ projectId }: { projectId: string }) {
  const assessments = useReadinessStore((s) => s.assessments);
  const configs = useReadinessStore((s) => s.configs);
  const kept = assessments.filter((x) => x.projectId === projectId).slice(-50).reverse();
  const versions = [...(configs[projectId] ?? []).map((c) => ({ ...c, scope: 'This project' })), ...(configs.default ?? []).map((c) => ({ ...c, scope: 'Default' }))].sort((a, b) => b.version - a.version);
  return (
    <>
      <h3 className="rd-subtitle">Assessments kept: a new one when the status or the evidence changes</h3>
      {kept.length ? (
        <div className="rd-table-plain">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Delivery</th>
                <th scope="col">Gates</th>
                <th scope="col" className="num">
                  Blocked files
                </th>
                <th scope="col" className="num">
                  Files needing review
                </th>
              </tr>
            </thead>
            <tbody>
              {kept.map((x) => (
                <tr key={x.id}>
                  <td className="nowrap">{formatDateTime(x.at)}</td>
                  <td>
                    <ReadinessBadge status={x.status} />
                  </td>
                  <td>v{x.configVersion}</td>
                  <td className="num">{x.files.filter((f) => f.status === 'blocked').length}</td>
                  <td className="num">{x.files.filter((f) => f.status === 'review').length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="small muted">None kept yet: one is kept once a QA run exists.</p>
      )}
      <h3 className="rd-subtitle">Gate configurations: every save is a version, kept</h3>
      <div className="rd-table-plain">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Version</th>
              <th scope="col">For</th>
              <th scope="col">Saved</th>
              <th scope="col">Why</th>
              <th scope="col">Gates on</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.version}>
                <td>v{v.version}</td>
                <td>{v.scope}</td>
                <td className="small">
                  {formatDateTime(v.savedAt)}
                  {v.savedBy ? ` · ${v.savedBy}` : ''}
                </td>
                <td className="small">{v.note ?? '—'}</td>
                <td className="small">
                  {v.gates
                    .filter((g) => g.enabled)
                    .map((g) => `${GATE_INFO[g.id].name}${g.mandatory ? '' : ' (warning)'}`)
                    .join(', ')}
                </td>
              </tr>
            ))}
            <tr>
              <td>v1</td>
              <td>Built-in</td>
              <td className="small">—</td>
              <td className="small">The defaults</td>
              <td className="small muted">Used until a version is saved</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

function ReportMenu({ readiness, approvals, nameOf, projectName }: { readiness: DeliveryReadiness; approvals: Approval[]; nameOf: (t: string) => string; projectName: string }) {
  const toast = useAppStore((s) => s.toast);
  const save = async (format: 'xlsx' | 'csv' | 'html' | 'pdf') => {
    const tables = readinessTables(readiness, approvals, (t) => (t === 'delivery' ? `Delivery (${projectName})` : nameOf(t)), projectName);
    const html = () => readinessHtml(tables, projectName, REPORT_STYLE, APP_NAME);
    const name = `Delivery readiness ${projectName} ${new Date().toISOString().slice(0, 10)}.${format}`;
    try {
      const data = format === 'xlsx' ? tablesToXlsx(tables) : format === 'csv' ? new TextEncoder().encode(tables.map((t) => `${t.name}\n${toCsv(t.header, t.rows)}`).join('\n\n')) : format === 'html' ? new TextEncoder().encode(html()) : await services.platform.printToPdf!(html());
      if (services.platform.saveReportFile) {
        const path = await services.platform.saveReportFile('%DOWNLOADS%', name, data);
        toast({ tone: 'success', title: 'Delivery Readiness Report saved', description: path });
        void services.platform.revealInFolder(path).catch(() => undefined);
      } else services.platform.downloadFile(name, data, { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', html: 'text/html', pdf: 'application/pdf' }[format]);
    } catch (e) {
      toast({ tone: 'error', title: 'The report was not saved', description: e instanceof Error ? e.message : String(e), error: e });
    }
  };
  return (
    <Popover
      trigger={({ open, toggle }) => (
        <Button size="sm" variant="secondary" icon={Download} onClick={toggle} aria-haspopup="menu" aria-expanded={open}>
          Report
        </Button>
      )}
    >
      {(close) => (
        <MenuList
          onClose={close}
          items={[
            { label: 'Excel workbook (.xlsx)', icon: FileText, onSelect: () => void save('xlsx') },
            { label: 'CSV (.csv)', icon: FileText, onSelect: () => void save('csv') },
            { label: 'HTML report (.html)', icon: FileText, onSelect: () => void save('html') },
            ...(services.platform.printToPdf ? [{ label: 'PDF report (.pdf)', icon: FileText, onSelect: () => void save('pdf') }] : []),
          ]}
        />
      )}
    </Popover>
  );
}
