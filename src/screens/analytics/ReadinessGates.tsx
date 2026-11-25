import { useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, ChevronRight, SlidersHorizontal } from 'lucide-react';
import type { QaCategoryId } from '../../models';
import { cx } from '../../lib/cx';
import { formatDateTime } from '../../lib/format';
import type { FindingRef } from '../../qa/analytics';
import { CHECK_CATALOG } from '../../qa/checkCatalog';
import { GATE_INFO, type Gate, type GateResult, type Readiness } from '../../qa/readiness';
import { LEVEL_LABEL, type RiskLevel } from '../../qa/risk';
import { localStore } from '../../services/local/store';
import { useAppStore } from '../../state/appStore';
import { useReadinessStore } from '../../state/readinessStore';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/Layout';
import { Checkbox, NumberInput, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { FilterDropdown } from '../../components/FilterDropdown';
import { GateBadge, gateGroup, gateState, type GateGroup } from './readinessUi';

const GROUPS: { id: GateGroup; label: string }[] = [
  { id: 'blocking', label: 'Blocking the delivery' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'passed', label: 'Passed' },
];
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Why a gate has its result, in one sentence. */
function why(g: GateResult, r: Readiness): string {
  const s = gateState(g, r);
  if (g.id === 'approval') return s === 'pending' ? 'No reviewer has decided yet.' : s === 'outdated' ? `The decision was made on other evidence: ${g.actual}.` : `Decision in force: ${g.actual}.`;
  if (s === 'passed') return `${g.actual}, within the requirement (${g.expected}).`;
  if (s === 'notChecked') return `Not checked: ${g.actual}. Missing evidence never passes.`;
  return `${g.actual}; the requirement is ${g.expected}.`;
}

/**
 * The quality gates of the delivery or of a file, grouped by what they mean for the delivery: blocking, needing
 * attention (warnings, exceptions, not checked, decisions pending), passed. A row opens on its evidence.
 */
export function GateList({
  readiness: r,
  nameOf,
  expanded,
  onToggle,
  showPassed,
  onShowPassed,
  onDrill,
  onFile,
  onAllFiles,
}: {
  readiness: Readiness;
  nameOf: (target: string) => string;
  expanded: string[];
  onToggle: (id: string) => void;
  showPassed: boolean;
  onShowPassed: (show: boolean) => void;
  onDrill: (title: string, refs: FindingRef[]) => void;
  onFile: (key: string) => void;
  onAllFiles: () => void;
}) {
  if (r.gates.length === 0) return <EmptyState compact icon={SlidersHorizontal} title="No quality gate enabled" description="With no gate enabled, nothing is checked before a delivery. Enable gates under Configure gates." />;
  const delivery = r.target === 'delivery';
  return (
    <div className="rd-gates">
      {GROUPS.map(({ id, label }) => {
        const gates = r.gates.filter((g) => gateGroup(g, r) === id);
        if (!gates.length) return null;
        const hidden = id === 'passed' && !showPassed;
        return (
          <section key={id} className={cx('rd-group', `is-${id}`)} aria-label={label}>
            <header className="rd-group-head">
              <h3 className="rd-group-title">
                {label} <span className="muted">({gates.length})</span>
              </h3>
              {id === 'passed' && (
                <button type="button" className="link-btn small" aria-expanded={showPassed} onClick={() => onShowPassed(!showPassed)}>
                  {showPassed ? 'Hide' : 'Show'}
                </button>
              )}
            </header>
            {!hidden && (
              <ul className="rd-gate-list">
                {gates.map((g) => {
                  const open = expanded.includes(g.id);
                  const detailId = `rd-gate-${r.target}-${g.id}`;
                  const affected = [delivery && g.files.length ? plural(g.files.length, 'file') : '', g.findings.length ? plural(g.findings.length, 'finding') : ''].filter(Boolean).join(' · ');
                  return (
                    <li key={g.id} className={cx('rd-gate', open && 'is-open')}>
                      <button type="button" className="rd-gate-row" aria-expanded={open} aria-controls={detailId} onClick={() => onToggle(g.id)}>
                        <ChevronRight size={14} className="rd-chevron" aria-hidden />
                        <span className="rd-gate-name">
                          <span className="rd-gate-title">
                            <strong>{g.name}</strong>
                            <span className="rd-kind">{g.mandatory ? 'Mandatory' : 'Warning only'}</span>
                          </span>
                          <span className="small muted truncate" title={g.description}>
                            {g.description}
                          </span>
                        </span>
                        <span className="rd-gate-result small">
                          <span className="truncate">{g.id === 'approval' ? g.actual || '—' : g.actual}</span>
                          <span className="muted truncate">Expected: {g.expected}</span>
                        </span>
                        <span className="rd-gate-affected small muted">{affected || '—'}</span>
                        <span className="rd-gate-state">
                          <GateBadge gate={g} readiness={r} />
                        </span>
                      </button>
                      {open && (
                        <div className="rd-gate-detail" id={detailId}>
                          <dl className="rd-facts">
                            <dt>Checks</dt>
                            <dd>{g.description}</dd>
                            <dt>Why</dt>
                            <dd>{why(g, r)}</dd>
                            {g.exception && (
                              <>
                                <dt>Exception</dt>
                                <dd>
                                  Approved by {g.exception.reviewer} on {formatDateTime(g.exception.at)}: “{g.exception.comment}”. The gate still fails: the findings and QA results are unchanged.
                                </dd>
                              </>
                            )}
                            {delivery && g.files.length > 0 && (
                              <>
                                <dt>Files</dt>
                                <dd className="rd-file-links">
                                  {g.files.slice(0, 8).map((k) => (
                                    <button key={k} type="button" className="link-btn" onClick={() => onFile(k)}>
                                      {nameOf(k)}
                                    </button>
                                  ))}
                                  {g.files.length > 8 && (
                                    <button type="button" className="link-btn" onClick={onAllFiles}>
                                      and {g.files.length - 8} more in Files
                                    </button>
                                  )}
                                </dd>
                              </>
                            )}
                            {g.findings.length > 0 && (
                              <>
                                <dt>Findings</dt>
                                <dd>
                                  <Button size="sm" variant="secondary" icon={ArrowRight} onClick={() => onDrill(`${nameOf(r.target)}: ${g.name}`, g.findings)}>
                                    Show {plural(g.findings.length, 'finding')}
                                  </Button>
                                </dd>
                              </>
                            )}
                            {g.run && (
                              <>
                                <dt>Evidence</dt>
                                <dd>
                                  Run #{g.run.number} · {formatDateTime(g.run.completedAt)}
                                </dd>
                              </>
                            )}
                            {g.outcome !== 'pass' && (
                              <>
                                <dt>Recommended</dt>
                                <dd>{g.action}</dd>
                              </>
                            )}
                          </dl>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

const CATEGORY_OPTIONS = CHECK_CATALOG.map((c) => ({ value: c.id, label: c.label }));
const RISK_OPTIONS = (['low', 'moderate', 'high', 'critical'] as RiskLevel[]).map((l) => ({ value: l, label: LEVEL_LABEL[l] }));

/** The gates in force, edited in place; a save is a new version, the earlier ones are kept. */
export function GateEditor({ projectId, gates: inForce, nextVersion, onDone }: { projectId: string; gates: Gate[]; nextVersion: number; onDone: () => void }) {
  const saveGates = useReadinessStore((s) => s.saveGates);
  const toast = useAppStore((s) => s.toast);
  const [gates, setGates] = useState<Gate[]>(() => inForce.map((g) => ({ ...g })));
  const [note, setNote] = useState('');
  const changed = JSON.stringify(gates) !== JSON.stringify(inForce);
  const update = (i: number, patch: Partial<Gate>) => setGates((list) => list.map((g, n) => (n === i ? { ...g, ...patch } : g)));
  const move = (i: number, by: number) =>
    setGates((list) => {
      const next = [...list];
      const [g] = next.splice(i, 1);
      next.splice(i + by, 0, g);
      return next;
    });
  const save = (scope: string) => {
    const c = saveGates(scope, gates, localStore.read<string>('reviewerName', ''), note);
    toast({ tone: 'success', title: `Quality gates saved as version ${c.version}`, description: 'Decisions made with an earlier version are outdated and need a new review.' });
    onDone();
  };
  return (
    <div className="rd-editor">
      <ol className="rd-editor-list">
        {gates.map((g, i) => {
          const name = GATE_INFO[g.id].name;
          return (
            <li key={g.id} className={cx('rd-editor-row', !g.enabled && 'is-off')}>
              <span className="rd-editor-order">
                <Button size="sm" variant="ghost" icon={ArrowUp} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${name} up`} title="Move up" />
                <Button size="sm" variant="ghost" icon={ArrowDown} disabled={i === gates.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${name} down`} title="Move down" />
              </span>
              <Checkbox checked={g.enabled} onChange={(enabled) => update(i, { enabled })} label={name} description={GATE_INFO[g.id].description} className="rd-editor-gate" />
              <span className="rd-editor-controls">
                <SegmentedControl<'mandatory' | 'warning'>
                  size="sm"
                  ariaLabel={`${name}: what a failure means`}
                  value={g.mandatory ? 'mandatory' : 'warning'}
                  onChange={(v) => update(i, { mandatory: v === 'mandatory' })}
                  options={[
                    { value: 'mandatory', label: 'Mandatory', title: 'A failure blocks the delivery' },
                    { value: 'warning', label: 'Warning only', title: 'A failure is a warning' },
                  ]}
                />
                {g.limit !== undefined && (
                  <span className="rd-editor-threshold small">
                    {g.id === 'coverage' ? 'At least' : 'At most'}
                    <NumberInput value={g.limit} min={0} max={g.id === 'coverage' ? 100 : undefined} unit={g.id === 'coverage' ? '%' : g.id === 'density' ? '‰' : undefined} width={g.id === 'coverage' ? 84 : 76} onChange={(limit) => update(i, { limit: Math.max(0, limit) })} ariaLabel={`${name}: threshold`} />
                    {g.id === 'density' ? 'per 1,000 segments' : g.id === 'coverage' ? 'of the files' : 'open'}
                  </span>
                )}
                {g.id === 'risk' && (
                  <span className="rd-editor-threshold small">
                    At most
                    <Select<RiskLevel> aria-label={`${name}: highest level allowed`} value={g.maxRisk ?? 'moderate'} options={RISK_OPTIONS} onChange={(maxRisk) => update(i, { maxRisk })} />
                  </span>
                )}
                {g.id === 'categories' && <FilterDropdown<QaCategoryId> label="Categories" options={CATEGORY_OPTIONS} selected={g.categories ?? []} onChange={(categories) => update(i, { categories })} width={260} />}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="rd-editor-foot">
        <label className="rd-editor-note">
          <span className="field-label">Why (kept with the version)</span>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. The client requires zero warnings" />
        </label>
        <p className="small muted">Saving creates version {nextVersion}. Earlier versions are kept; decisions made with them become outdated and need a new review. Findings and QA results are not changed.</p>
        <div className="rd-actions">
          <Button size="sm" variant="primary" disabled={!changed} onClick={() => save(projectId)}>
            Save for this project
          </Button>
          <Button size="sm" variant="secondary" disabled={!changed} onClick={() => save('default')}>
            Save as default for all projects
          </Button>
          <Button size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}
