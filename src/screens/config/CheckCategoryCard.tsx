import { ChevronRight, Pencil, Plus, Sparkles, Trash } from 'lucide-react';
import { Symbols } from '../../components/Symbols';
import type { CheckOptionDefinition, CheckSetting, CustomCheckRule, QaCategoryDefinition, QaCheckDefinition, Severity } from '../../models';
import { cx } from '../../lib/cx';
import { countCategory } from '../../qa/configuration';
import { useAppStore } from '../../state/appStore';
import { useAiActive } from '../../state/selectors';
import { CATEGORY_ICONS } from '../../ui/categoryIcons';
import { Button, IconButton } from '../../components/Button';
import { Badge, SEVERITY_META } from '../../components/Badges';
import { Checkbox, NumberInput, Select, TextInput, Toggle } from '../../components/FormControls';

function SeveritySelect({ value, onChange, disabled, label }: { value: Severity; onChange: (value: Severity) => void; disabled?: boolean; label: string }) {
  const Icon = SEVERITY_META[value].icon;
  return (
    <span className={cx('severity-select', `sev-${value}`)}>
      <Icon size={13} className={`sev-icon sev-${value}`} aria-hidden />
      <Select<Severity>
        value={value}
        onChange={onChange}
        disabled={disabled}
        aria-label={`Severity for ${label}`}
        options={[
          { value: 'error', label: 'Error' },
          { value: 'warning', label: 'Warning' },
          { value: 'info', label: 'Info' },
        ]}
      />
    </span>
  );
}

function CheckOption({ check, option, setting }: { check: QaCheckDefinition; option: CheckOptionDefinition; setting: CheckSetting }) {
  const setCheckOption = useAppStore((s) => s.setCheckOption);
  const value = setting.options[option.id] ?? option.defaultValue;
  const disabled = !setting.enabled;
  switch (option.kind) {
    case 'boolean':
      return (
        <div className="check-option">
          <Checkbox checked={Boolean(value)} onChange={(checked) => setCheckOption(check.id, option.id, checked)} label={<Symbols>{option.label}</Symbols>} disabled={disabled} />
        </div>
      );
    case 'number':
      return (
        <div className="check-option">
          <span className="check-option-label"><Symbols>{option.label}</Symbols></span>
          <NumberInput value={Number(value)} onChange={(v) => setCheckOption(check.id, option.id, v)} min={option.min} max={option.max} unit={option.unit} width={option.unit && option.unit.length > 3 ? 150 : 96} ariaLabel={option.label} />
        </div>
      );
    case 'select':
      return (
        <div className="check-option">
          <span className="check-option-label"><Symbols>{option.label}</Symbols></span>
          <Select value={String(value)} onChange={(v) => setCheckOption(check.id, option.id, v)} disabled={disabled} aria-label={option.label} options={option.choices ?? []} />
        </div>
      );
    default:
      return (
        <div className="check-option is-wide">
          <span className="check-option-label"><Symbols>{option.label}</Symbols></span>
          <TextInput value={String(value)} onChange={(e) => setCheckOption(check.id, option.id, e.target.value)} disabled={disabled} className="mono-input" aria-label={option.label} />
          {option.help && <span className="field-help"><Symbols>{option.help}</Symbols></span>}
        </div>
      );
  }
}

function CheckRow({ check, setting, aiLocked }: { check: QaCheckDefinition; setting: CheckSetting; aiLocked: boolean }) {
  const setCheckEnabled = useAppStore((s) => s.setCheckEnabled);
  const setCheckSeverity = useAppStore((s) => s.setCheckSeverity);
  return (
    <div className={cx('check-row-item', !setting.enabled && 'is-off')}>
      <div className="check-row-main">
        <Toggle checked={setting.enabled} onChange={(enabled) => setCheckEnabled(check.id, enabled)} size="sm" ariaLabel={check.label} />
        <div className="check-row-text">
          <div className="check-row-label">
            {check.label}
            {check.requiresAi && (
              <Badge tone={aiLocked ? 'neutral' : 'accent'} icon={Sparkles}>
                {aiLocked ? 'Needs AI' : 'AI'}
              </Badge>
            )}
          </div>
          <div className="check-row-desc"><Symbols>{check.description}</Symbols></div>
        </div>
        <SeveritySelect value={setting.severity} onChange={(severity) => setCheckSeverity(check.id, severity)} disabled={!setting.enabled} label={check.label} />
      </div>
      {setting.enabled && check.options && check.options.length > 0 && (
        <div className="check-options">
          {check.options.map((option) => (
            <CheckOption key={option.id} check={check} option={option} setting={setting} />
          ))}
        </div>
      )}
    </div>
  );
}

export function describeRule(rule: CustomCheckRule): string {
  const mode = rule.matchMode === 'regex' ? 'matches regex' : rule.matchMode === 'wholeWord' ? 'contains word' : 'contains';
  const when = rule.sourcePattern ? `If source ${mode} “${rule.sourcePattern}”, flag` : 'Flag';
  const what = rule.condition === 'targetMatches' ? `when translation ${mode} “${rule.targetPattern}”` : `when translation does not contain “${rule.targetPattern}”`;
  const langs = rule.targetLanguages.length > 0 ? ` · ${rule.targetLanguages.join(', ')}` : '';
  return `${when} ${what}${langs}`;
}

function CustomRuleRow({ rule, onEdit }: { rule: CustomCheckRule; onEdit: (rule: CustomCheckRule) => void }) {
  const upsertCustomRule = useAppStore((s) => s.upsertCustomRule);
  const deleteCustomRule = useAppStore((s) => s.deleteCustomRule);
  const confirm = useAppStore((s) => s.confirm);
  return (
    <div className={cx('check-row-item', !rule.enabled && 'is-off')}>
      <div className="check-row-main">
        <Toggle checked={rule.enabled} onChange={(enabled) => upsertCustomRule({ ...rule, enabled })} size="sm" ariaLabel={rule.name} />
        <div className="check-row-text">
          <div className="check-row-label">
            {rule.name}
            <Badge>{rule.matchMode === 'regex' ? 'Regex' : rule.matchMode === 'wholeWord' ? 'Whole word' : 'Text'}</Badge>
          </div>
          <div className="check-row-desc">{describeRule(rule)}</div>
        </div>
        <SeveritySelect value={rule.severity} onChange={(severity) => upsertCustomRule({ ...rule, severity })} disabled={!rule.enabled} label={rule.name} />
        <IconButton icon={Pencil} label={`Edit ${rule.name}`} size="sm" onClick={() => onEdit(rule)} />
        <IconButton
          icon={Trash}
          label={`Delete ${rule.name}`}
          size="sm"
          onClick={async () => {
            if (await confirm({ title: 'Delete custom check?', message: `“${rule.name}” is removed from the working configuration. Save the profile to make it permanent.`, confirmLabel: 'Delete', tone: 'danger' })) deleteCustomRule(rule.id);
          }}
        />
      </div>
    </div>
  );
}

export function CheckCategoryCard({
  category,
  expanded,
  onToggleExpanded,
  visibleCheckIds,
  onEditRule,
  onAddRule,
}: {
  category: QaCategoryDefinition;
  expanded: boolean;
  onToggleExpanded: () => void;
  /** When searching: the matching checks (others hidden). */
  visibleCheckIds?: Set<string>;
  onEditRule: (rule: CustomCheckRule) => void;
  onAddRule: () => void;
}) {
  const config = useAppStore((s) => s.config);
  const setCategoryEnabled = useAppStore((s) => s.setCategoryEnabled);
  const navigate = useAppStore((s) => s.navigate);
  const aiActive = useAiActive();
  const Icon = CATEGORY_ICONS[category.id];
  const { enabled, total } = countCategory(config, category.id);
  const isCustom = category.id === 'custom';
  const isAi = category.id === 'ai';
  const aiLocked = isAi && !aiActive;
  const checks = visibleCheckIds ? category.checks.filter((c) => visibleCheckIds.has(c.id)) : category.checks;
  const rules = visibleCheckIds && isCustom ? config.customRules.filter((r) => visibleCheckIds.has(`custom.${r.id}`)) : config.customRules;

  const severities = isCustom
    ? config.customRules.filter((r) => r.enabled).map((r) => r.severity)
    : category.checks.filter((c) => config.checks[c.id]?.enabled).map((c) => config.checks[c.id].severity);
  const severityCounts = { error: 0, warning: 0, info: 0 } as Record<Severity, number>;
  severities.forEach((s) => severityCounts[s]++);

  return (
    <section className={cx('category-card', expanded && 'is-expanded', enabled === 0 && 'is-off')}>
      <div className="category-header">
        <button type="button" className="category-expand" onClick={onToggleExpanded} aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Expand'} ${category.label}`}>
          <ChevronRight size={16} className="category-chevron" aria-hidden />
        </button>
        <Checkbox
          checked={total > 0 && enabled === total}
          indeterminate={enabled > 0 && enabled < total}
          onChange={(checked) => setCategoryEnabled(category.id, checked)}
          disabled={total === 0}
          ariaLabel={`Enable all ${category.label} checks`}
        />
        <button type="button" className="category-title-btn" onClick={onToggleExpanded}>
          <Icon size={16} className="category-icon" aria-hidden />
          <span className="category-text">
            <span className="category-label">
              {category.label}
              {isAi && <Badge tone={aiLocked ? 'neutral' : 'accent'}>{aiLocked ? 'AI off' : 'Preview'}</Badge>}
            </span>
            <span className="category-desc"><Symbols>{category.description}</Symbols></span>
          </span>
        </button>
        <span className="category-sev" aria-label="Severity of enabled checks">
          {(['error', 'warning', 'info'] as Severity[]).map((s) =>
            severityCounts[s] > 0 ? (
              <span key={s} className={`mini-sev sev-${s}`} title={`${severityCounts[s]} ${SEVERITY_META[s].label.toLowerCase()} check${severityCounts[s] === 1 ? '' : 's'}`}>
                {(() => {
                  const SevIcon = SEVERITY_META[s].icon;
                  return <SevIcon size={12} aria-hidden />;
                })()}
                {severityCounts[s]}
              </span>
            ) : null,
          )}
        </span>
        <span className="category-count num">
          {enabled}/{total}
        </span>
      </div>
      {expanded && (
        <div className="category-body">
          {aiLocked && (
            <div className="inline-note">
              <Sparkles size={14} aria-hidden />
              <span>AI assistance is turned off. These checks are kept in the profile and run once AI assistance is enabled and connected.</span>
              <Button variant="ghost" size="sm" onClick={() => navigate('ai')}>
                Open AI Settings
              </Button>
            </div>
          )}
          {isCustom ? (
            <>
              {rules.length === 0 && <div className="empty-inline">No custom checks yet. Add rules for brand names, forbidden terms or client conventions.</div>}
              {rules.map((rule) => (
                <CustomRuleRow key={rule.id} rule={rule} onEdit={onEditRule} />
              ))}
              <div className="category-footer">
                <Button variant="secondary" size="sm" icon={Plus} onClick={onAddRule}>
                  Add custom check
                </Button>
              </div>
            </>
          ) : (
            checks.map((check) => <CheckRow key={check.id} check={check} setting={config.checks[check.id]} aiLocked={aiLocked} />)
          )}
        </div>
      )}
    </section>
  );
}
