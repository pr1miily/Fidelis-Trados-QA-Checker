import { useMemo, useState } from 'react';
import { ArrowRight, Info, ShieldAlert, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { QaCategoryId } from '../../models';
import { cx } from '../../lib/cx';
import { formatDateTime, formatNumber } from '../../lib/format';
import type { FindingRef } from '../../qa/analytics';
import type { AnalyticsLabels } from '../../qa/analyticsReport';
import type { ProjectHistory } from '../../qa/history';
import { LEVEL_LABEL, LEVEL_RANK, MIN_SCANS, RULES_VERSION, entityKey, outcomesOf, type Outcome, type RiskEntity, type RiskIndicator, type RiskLevel } from '../../qa/risk';
import { services } from '../../services';
import { aiRunRequest, useAppStore } from '../../state/appStore';
import { useRiskAssessment, useRiskStore } from '../../state/riskStore';
import { useProjectHistory } from '../../state/historyStore';
import { useAnalyticsStore } from '../../state/analyticsStore';
import { Button } from '../../components/Button';
import { Card, EmptyState } from '../../components/Layout';
import { SegmentedControl } from '../../components/FormControls';

const LEVEL_TONE: Record<RiskLevel, string> = { critical: 'is-new', high: 'is-recurring', moderate: 'is-changed', low: 'is-resolved', insufficient: 'is-muted' };
const STRENGTH: Record<RiskIndicator['strength'], string> = { strong: 'Strong evidence (4 scans or more)', moderate: 'Some evidence (2–3 scans)', limited: 'Limited evidence (fewer than 2 scans)' };
const OUTCOME_LABEL: Record<Outcome, string> = { confirmed: 'Confirmed', falseAlarm: 'False alarm', missed: 'Missed', correctLow: 'Correctly low', pending: 'Not scanned yet', notRated: 'Not rated' };
const LEVELS: RiskLevel[] = ['critical', 'high', 'moderate', 'low', 'insufficient'];

export function LevelChip({ level }: { level: RiskLevel }) {
  return <span className={cx('history-chip', LEVEL_TONE[level])}>{LEVEL_LABEL[level]}</span>;
}

type Tab = 'files' | 'pairs' | 'categories' | 'history';

/**
 * Predictive QA in Analytics: the rule-based risk assessment of the project (its files, language pairs, categories and
 * latest delivery), each risk with what may go wrong, why, the evidence, the previous findings and a preventive action;
 * feedback and the actions taken are kept with the assessment, and every assessment kept is compared with the QA runs
 * that followed. A risk is a prediction, never a finding.
 */
export function RiskPanel({ history, projectId, isOpenProject, labels, onDrill }: { history: ProjectHistory; projectId: string; isOpenProject: boolean; labels: AnalyticsLabels; onDrill: (title: string, refs: FindingRef[]) => void }) {
  const { assessment, record, records } = useRiskAssessment(history, projectId);
  const feedback = useRiskStore((s) => s.feedback);
  const action = useRiskStore((s) => s.action);
  const aiEnabled = useAppStore((s) => s.aiSettings.enabled);
  const [tab, setTab] = useState<Tab>('files');
  const [showAll, setShowAll] = useState(false);
  const [ai, setAi] = useState<{ key: string; summary?: string; steps?: string[]; via?: string; error?: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const outcomes = useMemo(() => records.map((r) => ({ record: r, outcomes: outcomesOf(r, history) })), [records, history]);
  if (!assessment) return null;

  const a = assessment;
  const nameOf = (e: Pick<RiskEntity, 'scope' | 'id'>) => (e.scope === 'file' ? labels.file(e.id) : e.scope === 'category' ? labels.category(e.id as QaCategoryId) : e.scope === 'delivery' ? `Run #${a.latestRun?.number}` : e.scope === 'project' ? 'Project' : e.id);
  const counts = (list: RiskEntity[]) => LEVELS.map((l) => [l, list.filter((e) => e.level === l).length] as const).filter(([, n]) => n > 0);
  const atRisk = (list: RiskEntity[]) => list.filter((e) => LEVEL_RANK[e.level] >= LEVEL_RANK.moderate).length;
  const previous = [...records].reverse().find((r) => r.latestRunId && r.latestRunId !== a.latestRun?.id);
  const aiKey = record?.id ?? '';

  // What the AI is given: the rules' results and their evidence, no segment text.
  const evidence = () => [
    `Project: ${LEVEL_LABEL[a.project.level]} (${a.project.scans} runs)`,
    ...a.project.indicators.map((i) => `Project: ${i.title}. ${i.evidence.join('; ')}`),
    ...[...a.files, ...a.pairs, ...a.categories]
      .filter((e) => LEVEL_RANK[e.level] >= LEVEL_RANK.moderate)
      .slice(0, 30)
      .map((e) => `${e.scope} ${nameOf(e)}: ${LEVEL_LABEL[e.level]}. ${e.indicators.map((i) => `${i.title} (${i.evidence.join('; ')})`).join(' | ')}`),
  ];
  const summarize = async () => {
    setAsking(true);
    try {
      const run = await aiRunRequest('a summary of the predicted QA risks');
      if (!run.enabled) return;
      setAi({ key: aiKey, ...(await services.ai.summarizeRisks!({ evidence: evidence(), method: run.method })) });
    } catch (error) {
      setAi({ key: aiKey, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setAsking(false);
    }
  };

  const indicatorView = (e: RiskEntity, i: RiskIndicator) => {
    const doneKey = `${entityKey(e)}:${i.id}`;
    return (
      <li key={i.id} className="risk-indicator">
        <div className="risk-indicator-head">
          <LevelChip level={i.level} />
          <strong>{i.title}</strong>
          <span className="muted small">{STRENGTH[i.strength]}</span>
        </div>
        <p className="small muted">Why: {i.why}</p>
        <ul className="risk-evidence small">
          {i.evidence.map((x, n) => (
            <li key={n}>{x}</li>
          ))}
        </ul>
        <div className="risk-indicator-actions">
          {i.findings.length > 0 && (
            <Button size="sm" variant="ghost" icon={ArrowRight} onClick={() => onDrill(`${nameOf(e)}: ${i.title}`, i.findings)}>
              The findings it rests on ({formatNumber(i.findings.length)})
            </Button>
          )}
          <label className="risk-action small">
            <input type="checkbox" checked={Boolean(record?.actions[doneKey])} disabled={!record} onChange={(ev) => record && action(record.id, doneKey, ev.target.checked)} />
            <span>
              <strong>Recommended:</strong> {i.action}
            </span>
          </label>
        </div>
      </li>
    );
  };

  const entityList = (list: RiskEntity[], empty: string) => {
    const shown = showAll ? list : list.filter((e) => LEVEL_RANK[e.level] >= LEVEL_RANK.moderate);
    return (
      <>
        <div className="results-toolbar is-bar">
          <span className="small">{counts(list).map(([l, n]) => `${n} ${LEVEL_LABEL[l].toLowerCase()}`).join(' · ') || 'Nothing assessed'}</span>
          <label className="small risk-show-all">
            <input type="checkbox" checked={showAll} onChange={(ev) => setShowAll(ev.target.checked)} /> Show low risk and insufficient data too
          </label>
        </div>
        {shown.length === 0 ? (
          <Card>
            <EmptyState compact icon={ShieldAlert} title={list.length ? 'Nothing at moderate risk or more' : empty} description={list.length ? 'Show the others to see the low-risk ones and those without enough history.' : undefined} />
          </Card>
        ) : (
          <ul className="risk-list">
            {shown.map((e) => {
              const key = entityKey(e);
              const verdict = record?.feedback[key]?.verdict;
              return (
                <li key={key} className="card">
                  <details>
                    <summary className="risk-summary">
                      <LevelChip level={e.level} />
                      <span className="risk-name truncate">{nameOf(e)}</span>
                      <span className="small muted risk-why truncate">{e.indicators.length ? e.indicators.map((i) => i.title).join(' · ') : e.level === 'insufficient' ? `Fewer than ${MIN_SCANS} scans: not enough history to rate it low` : 'No indicator in its history'}</span>
                      <span className="small muted num">
                        {e.scans} scan{e.scans === 1 ? '' : 's'} · {formatNumber(e.findings)} finding{e.findings === 1 ? '' : 's'}
                      </span>
                    </summary>
                    <div className="risk-body">
                      {e.indicators.length ? <ul className="risk-indicators">{e.indicators.map((i) => indicatorView(e, i))}</ul> : <p className="small muted">No risk indicator applies. {e.level === 'insufficient' ? 'Its history is too short to rate it low.' : 'Its scans so far show none of the patterns the rules look for.'}</p>}
                      {e.indicators.length > 0 && record && (
                        <div className="risk-feedback small">
                          <span className="muted">Was this useful?</span>
                          <Button size="sm" variant={verdict === 'useful' ? 'secondary' : 'ghost'} icon={ThumbsUp} onClick={() => feedback(record.id, key, verdict === 'useful' ? null : 'useful')}>
                            Useful
                          </Button>
                          <Button size="sm" variant={verdict === 'falseAlarm' ? 'secondary' : 'ghost'} icon={ThumbsDown} onClick={() => feedback(record.id, key, verdict === 'falseAlarm' ? null : 'falseAlarm')}>
                            False alarm
                          </Button>
                        </div>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </>
    );
  };

  // Every assessment kept, against the next scan of each file.
  const totals = outcomes.flatMap((x) => x.outcomes).reduce<Record<Outcome, number>>((t, o) => ({ ...t, [o.outcome]: t[o.outcome] + 1 }), { confirmed: 0, falseAlarm: 0, missed: 0, correctLow: 0, pending: 0, notRated: 0 });
  const userFalseAlarms = records.reduce((n, r) => n + Object.values(r.feedback).filter((f) => f.verdict === 'falseAlarm').length, 0);

  return (
    <>
      <p className="inline-note analytics-limits">
        <Info size={14} aria-hidden />
        <span>
          Predictions, not findings: these risks come from transparent rules (version {RULES_VERSION}) over the QA history and the project as it is now. They use every run kept for the project (the range and filters above do not apply). They point to where problems are likely; only a QA run reports errors. A level needs at least {MIN_SCANS} scans to be low; with less history it is <em>Insufficient data</em>.
        </span>
      </p>

      <div className="analytics-grid">
        <Card title="Project risk" icon={ShieldAlert}>
          <div className="analytics-indicator">
            <LevelChip level={a.project.level} />
            <span className="small">
              {a.latestRun ? `After Run #${a.latestRun.number}` : 'No run yet'} · {a.project.scans} run{a.project.scans === 1 ? '' : 's'} · assessed {formatDateTime(a.at)}
              {record ? ` · profile ${record.profile}` : ''}
            </span>
          </div>
          <p className="small muted">
            The highest level among the project's own indicators and its files, language pairs and categories. Files: {counts(a.files).map(([l, n]) => `${n} ${LEVEL_LABEL[l].toLowerCase()}`).join(', ') || 'none'}.
          </p>
          {!isOpenProject && <p className="small muted">This project is not open: its files' state now (changed, not scanned), its TMs and termbases and the profile's checks are not assessed.</p>}
          {services.ai.summarizeRisks && aiEnabled && (
            <div className="risk-ai">
              <Button size="sm" variant="secondary" icon={Sparkles} loading={asking} onClick={() => void summarize()} title="Sends the risks found and their evidence (no segment text) to the AI connection of AI Settings, once you allow it">
                {ai?.key === aiKey ? 'Summarize again' : 'Summarize with AI'}
              </Button>
              {ai?.key === aiKey && ai.error && <p className="tone-error-text small">{ai.error}</p>}
              {ai?.key === aiKey && ai.summary && (
                <div className="small">
                  <p className="suggestion-note">AI-generated from the rules' evidence · not verified · {ai.via}</p>
                  <p>{ai.summary}</p>
                  {ai.steps?.length ? (
                    <ol className="risk-evidence">
                      {ai.steps.map((x, n) => (
                        <li key={n}>{x}</li>
                      ))}
                    </ol>
                  ) : null}
                </div>
              )}
            </div>
          )}
        </Card>
        <Card title="Latest delivery" icon={ShieldAlert}>
          {a.delivery ? (
            <>
              <div className="analytics-indicator">
                <LevelChip level={a.delivery.level} />
                <span className="small">
                  Run #{a.latestRun?.number}
                  {previous ? ` · the project was ${LEVEL_LABEL[previous.level].toLowerCase()} after Run #${previous.latestRunNumber}` : ''}
                </span>
              </div>
              {a.delivery.indicators.length > 0 && <ul className="risk-indicators">{a.delivery.indicators.map((i) => indicatorView(a.delivery!, i))}</ul>}
              <p className="small">
                <strong>Files to review before completing it:</strong> {a.delivery.reviewFiles.length ? a.delivery.reviewFiles.map((k) => labels.file(k)).join(', ') : 'none at high or critical risk'}
              </p>
            </>
          ) : (
            <EmptyState compact icon={ShieldAlert} title="No delivery yet" description="Run QA to start the project's history." />
          )}
        </Card>
      </div>

      {a.project.indicators.length > 0 && (
        <Card title="Early warnings" icon={ShieldAlert}>
          <ul className="risk-indicators">{a.project.indicators.map((i) => indicatorView(a.project, i))}</ul>
        </Card>
      )}

      <div className="results-tabs">
        <SegmentedControl<Tab>
          value={tab}
          onChange={setTab}
          ariaLabel="Risk by"
          options={[
            { value: 'files', label: 'Files', count: atRisk(a.files) },
            { value: 'pairs', label: 'Language pairs', count: atRisk(a.pairs) },
            { value: 'categories', label: 'Categories', count: atRisk(a.categories) },
            { value: 'history', label: 'History', count: records.length },
          ]}
        />
      </div>
      {tab === 'files' && entityList(a.files, 'No file in the history')}
      {tab === 'pairs' && entityList(a.pairs, 'No language pair in the history')}
      {tab === 'categories' && entityList(a.categories, 'No category with findings')}
      {tab === 'history' && (
        <Card title="Predictions against what followed" icon={ShieldAlert}>
          <p className="small muted">
            Each assessment kept (a new one when the runs, rules, profile or a level change), each file against its next scan: rated at risk and findings there (<em>confirmed</em>) or none (<em>false alarm</em>); rated low and new or returning findings there (<em>missed</em>) or none (<em>correctly low</em>). Measured only: no accuracy is claimed beyond these counts.
          </p>
          <p className="small">
            <strong>So far:</strong> {totals.confirmed} confirmed · {totals.falseAlarm} false alarms · {totals.missed} missed · {totals.correctLow} correctly low · {totals.pending} not scanned again yet · {userFalseAlarms} marked false alarm by you
          </p>
          {records.length === 0 ? (
            <EmptyState compact icon={ShieldAlert} title="No assessment kept yet" />
          ) : (
            <div className="ctx-table-wrap">
              <table className="ctx-table">
                <thead>
                  <tr>
                    <th scope="col">Assessed</th>
                    <th scope="col">After</th>
                    <th scope="col">Rules</th>
                    <th scope="col">Project</th>
                    <th scope="col">Files at risk</th>
                    <th scope="col">Next scans</th>
                    <th scope="col">Actions taken</th>
                  </tr>
                </thead>
                <tbody>
                  {[...outcomes].reverse().map(({ record: r, outcomes: list }) => {
                    const by = (o: Outcome) => list.filter((x) => x.outcome === o).length;
                    return (
                      <tr key={r.id}>
                        <td>{formatDateTime(r.at)}</td>
                        <td>{r.latestRunNumber ? `Run #${r.latestRunNumber}` : '—'}</td>
                        <td>v{r.rulesVersion}</td>
                        <td>
                          <LevelChip level={r.level} />
                        </td>
                        <td className="num">{r.entities.filter((e) => e.scope === 'file' && LEVEL_RANK[e.level] >= LEVEL_RANK.moderate).length}</td>
                        <td className="small">{(['confirmed', 'falseAlarm', 'missed', 'correctLow', 'pending'] as Outcome[]).filter((o) => by(o)).map((o) => `${by(o)} ${OUTCOME_LABEL[o].toLowerCase()}`).join(' · ') || '—'}</td>
                        <td className="num">{Object.keys(r.actions).length}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

/** Early warning before a QA run: the open project's predicted risk, when moderate or more, with the way to its details. */
export function RiskWarning() {
  const project = useAppStore((s) => s.project);
  const navigate = useAppStore((s) => s.navigate);
  const { history } = useProjectHistory();
  const { assessment } = useRiskAssessment(history, project?.id ?? null);
  if (!assessment || LEVEL_RANK[assessment.project.level] < LEVEL_RANK.moderate) return null;
  const high = assessment.files.filter((f) => LEVEL_RANK[f.level] >= LEVEL_RANK.high).length;
  const notCurrent = assessment.files.filter((f) => f.indicators.some((i) => i.id === 'changed' || i.id === 'notScanned')).length;
  return (
    <p className="inline-note is-warning risk-warning">
      <ShieldAlert size={14} aria-hidden />
      <span>
        Before this run: the project is at <strong>{LEVEL_LABEL[assessment.project.level].toLowerCase()}</strong>, a prediction from its QA history (not findings)
        {high ? ` · ${high} file${high === 1 ? '' : 's'} at high or critical risk` : ''}
        {notCurrent ? ` · ${notCurrent} file${notCurrent === 1 ? '' : 's'} changed or never scanned` : ''}.
      </span>
      <Button
        size="sm"
        variant="secondary"
        icon={ArrowRight}
        onClick={() => {
          useAnalyticsStore.getState().update({ tab: 'risk', projectId: null });
          navigate('analytics');
        }}
      >
        See the risks
      </Button>
    </p>
  );
}
