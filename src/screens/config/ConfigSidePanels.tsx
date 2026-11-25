import { useEffect } from 'react';
import { EyeOff, Funnel, ShieldCheck, Trash } from 'lucide-react';
import type { SegmentConfirmationLevel } from '../../models';
import { formatRelativeDay } from '../../lib/format';
import { checkLabel } from '../../qa/configuration';
import { describeIgnoreRule } from '../../qa/ignoreRules';
import { useAppStore } from '../../state/appStore';
import { IconButton } from '../../components/Button';
import { Checkbox } from '../../components/FormControls';
import { Card } from '../../components/Layout';

const STATUS_OPTIONS: { value: SegmentConfirmationLevel; label: string }[] = [
  { value: 'notTranslated', label: 'Not translated' },
  { value: 'draft', label: 'Draft' },
  { value: 'translated', label: 'Translated' },
  { value: 'translationRejected', label: 'Translation rejected' },
  { value: 'translationApproved', label: 'Translation approved' },
  { value: 'signOffRejected', label: 'Sign-off rejected' },
  { value: 'signedOff', label: 'Signed off' },
];

export function ScopePanel() {
  const scope = useAppStore((s) => s.config.scope);
  const setScope = useAppStore((s) => s.setScope);
  const project = useAppStore((s) => s.project);
  const toggleStatus = (value: SegmentConfirmationLevel, checked: boolean) =>
    setScope({ segmentStatuses: checked ? [...scope.segmentStatuses, value] : scope.segmentStatuses.filter((s) => s !== value) });
  const languages = project?.targetLanguages ?? [];

  return (
    <Card title="Scope" icon={Funnel} subtitle="Which segments are checked">
      <div className="scope-group">
        <div className="scope-label">Segment status</div>
        <div className="scope-checks">
          {STATUS_OPTIONS.map((option) => (
            <Checkbox key={option.value} checked={scope.segmentStatuses.includes(option.value)} onChange={(checked) => toggleStatus(option.value, checked)} label={option.label} />
          ))}
        </div>
      </div>
      <div className="scope-group">
        <div className="scope-label">Segments</div>
        <div className="scope-checks">
          <Checkbox checked={scope.includeLockedSegments} onChange={(includeLockedSegments) => setScope({ includeLockedSegments })} label="Include locked segments" />
          <Checkbox checked={scope.skipRepetitions} onChange={(skipRepetitions) => setScope({ skipRepetitions })} label="Check repetitions only once" />
          <Checkbox checked={scope.skipExactMatches} onChange={(skipExactMatches) => setScope({ skipExactMatches })} label="Skip 100% and context matches" />
        </div>
      </div>
      {languages.length > 1 && (
        <div className="scope-group">
          <div className="scope-label">Target languages</div>
          <div className="scope-checks">
            {languages.map((lang) => (
              <Checkbox
                key={lang}
                checked={scope.targetLanguages.length === 0 || scope.targetLanguages.includes(lang)}
                onChange={(checked) => {
                  const current = scope.targetLanguages.length === 0 ? languages : scope.targetLanguages;
                  const next = checked ? [...new Set([...current, lang])] : current.filter((l) => l !== lang);
                  setScope({ targetLanguages: next.length === languages.length ? [] : next });
                }}
                label={lang}
              />
            ))}
          </div>
        </div>
      )}
      <div className="scope-readonly">
        <ShieldCheck size={14} aria-hidden />
        <span>A QA run opens files read-only and never changes translations, segment statuses or the project.</span>
      </div>
    </Card>
  );
}

/** Set by *Manage Ignore Rules* (Translation) before opening QA Configuration: the Ignore rules panel scrolls into view. */
export const ignoreRulesReveal = { pending: false };

export function IgnoreRulesPanel() {
  const rules = useAppStore((s) => s.ignoreRules);
  const customRules = useAppStore((s) => s.config.customRules);
  const removeIgnoreRule = useAppStore((s) => s.removeIgnoreRule);
  const confirm = useAppStore((s) => s.confirm);
  useEffect(() => {
    if (!ignoreRulesReveal.pending) return;
    ignoreRulesReveal.pending = false;
    document.querySelector('.ignore-rules-card')?.scrollIntoView({ block: 'start' });
  }, []);

  return (
    <Card className="ignore-rules-card" title="Ignore rules" icon={EyeOff} subtitle={`${rules.length} rule${rules.length === 1 ? '' : 's'} · created from QA Results`} padded={false}>
      {rules.length === 0 ? (
        <div className="empty-inline pad">No ignore rules. Use “Add to ignore rules” on an issue to suppress known false positives.</div>
      ) : (
        <ul className="ignore-list">
          {rules.map((rule) => (
            <li key={rule.id} className="ignore-item">
              <div className="ignore-text">
                <div className="ignore-check">{checkLabel(rule.checkId, customRules)}</div>
                <div className="ignore-desc">{describeIgnoreRule(rule)}</div>
                <div className="ignore-meta muted">
                  {rule.projectName ? `${rule.projectName} · ` : ''}
                  {formatRelativeDay(rule.createdAt)}
                  {rule.note ? ` · ${rule.note}` : ''}
                </div>
              </div>
              <IconButton
                icon={Trash}
                label="Remove ignore rule"
                size="sm"
                onClick={async () => {
                  if (await confirm({ title: 'Remove ignore rule?', message: 'Matching findings will be reported again in future runs and reopened in the current run.', confirmLabel: 'Remove rule', tone: 'danger' })) {
                    await removeIgnoreRule(rule.id);
                  }
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
