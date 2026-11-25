import { useEffect, useMemo, useState } from 'react';
import { Check, Lock, Trash } from 'lucide-react';
import type { CustomCheckRule, QaProfile, Severity } from '../../models';
import { cx } from '../../lib/cx';
import { makeId } from '../../lib/ids';
import { formatRelativeDay } from '../../lib/format';
import { countEnabledChecks } from '../../qa/configuration';
import { useAppStore } from '../../state/appStore';
import { Button, IconButton } from '../../components/Button';
import { Badge } from '../../components/Badges';
import { Checkbox, Field, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { Modal } from '../../components/Modal';
import { describeRule } from './CheckCategoryCard';

const EMPTY_RULE: CustomCheckRule = {
  id: '',
  name: '',
  description: '',
  enabled: true,
  severity: 'warning',
  matchMode: 'text',
  caseSensitive: false,
  sourcePattern: '',
  targetPattern: '',
  condition: 'targetMatches',
  targetLanguages: [],
};

export function CustomRuleDialog({ open, rule, onClose }: { open: boolean; rule: CustomCheckRule | null; onClose: () => void }) {
  const upsertCustomRule = useAppStore((s) => s.upsertCustomRule);
  const project = useAppStore((s) => s.project);
  const [draft, setDraft] = useState<CustomCheckRule>(EMPTY_RULE);

  useEffect(() => {
    if (open) setDraft(rule ?? { ...EMPTY_RULE, id: makeId('rule') });
  }, [open, rule]);

  const regexError = useMemo(() => {
    if (draft.matchMode !== 'regex') return null;
    for (const pattern of [draft.sourcePattern, draft.targetPattern]) {
      if (!pattern) continue;
      try {
        new RegExp(pattern, 'u');
      } catch (error) {
        return error instanceof Error ? error.message : 'Invalid regular expression';
      }
    }
    return null;
  }, [draft]);

  const valid = draft.name.trim().length > 0 && draft.targetPattern.trim().length > 0 && !regexError;
  // Editing what a rule matches turns an imported Trados rule into a regular Fidelis rule.
  const set = (patch: Partial<CustomCheckRule>) =>
    setDraft((d) => ({ ...d, ...patch, ...(['condition', 'sourcePattern', 'targetPattern', 'matchMode'].some((key) => key in patch) ? { tradosCondition: undefined } : {}) }));
  const languages = project?.targetLanguages ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={rule ? 'Edit custom check' : 'Add custom check'}
      description="Custom checks are saved in the QA profile and run with the other rule-based checks."
      width={620}
      initialFocus="#rule-name"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={Check}
            disabled={!valid}
            onClick={() => {
              upsertCustomRule({ ...draft, name: draft.name.trim() });
              onClose();
            }}
          >
            {rule ? 'Update check' : 'Add check'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="Name" htmlFor="rule-name">
          <TextInput id="rule-name" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Brand name stays in English" />
        </Field>
        <Field label="Severity">
          <Select<Severity>
            value={draft.severity}
            onChange={(severity) => set({ severity })}
            aria-label="Severity"
            options={[
              { value: 'error', label: 'Error' },
              { value: 'warning', label: 'Warning' },
              { value: 'info', label: 'Info' },
            ]}
          />
        </Field>
        <Field label="Description" className="span-2">
          <TextInput value={draft.description} onChange={(e) => set({ description: e.target.value })} placeholder="Shown as the expected behaviour in QA results" />
        </Field>
        <Field label="Match mode" className="span-2">
          <SegmentedControl
            value={draft.matchMode}
            onChange={(matchMode) => set({ matchMode })}
            options={[
              { value: 'text', label: 'Contains text' },
              { value: 'wholeWord', label: 'Whole word' },
              { value: 'regex', label: 'Regular expression' },
            ]}
            ariaLabel="Match mode"
          />
        </Field>
        <Field label="When the source contains (optional)" help="Leave empty to check every segment." className="span-2">
          <TextInput value={draft.sourcePattern} onChange={(e) => set({ sourcePattern: e.target.value })} className="mono-input" placeholder={draft.matchMode === 'regex' ? '\\bBrandName\\b' : 'BrandName'} />
        </Field>
        <Field label="Flag the segment when the translation" className="span-2">
          <div className="inline-fields">
            <Select<CustomCheckRule['condition']>
              value={draft.condition}
              onChange={(condition) => set({ condition })}
              aria-label="Condition"
              options={[
                { value: 'targetMatches', label: 'contains' },
                { value: 'targetDoesNotMatch', label: 'does not contain' },
              ]}
            />
            <TextInput value={draft.targetPattern} onChange={(e) => set({ targetPattern: e.target.value })} className="mono-input grow" placeholder={draft.matchMode === 'regex' ? '(?<![\\w-])email\\b' : 'cliquez ici'} />
          </div>
        </Field>
        {regexError && <div className="form-error span-2">Invalid regular expression: {regexError}</div>}
        <div className="span-2 inline-fields wrap">
          <Checkbox checked={draft.caseSensitive} onChange={(caseSensitive) => set({ caseSensitive })} label="Case sensitive" />
          <span className="muted">Target languages:</span>
          <Checkbox checked={draft.targetLanguages.length === 0} onChange={(all) => set({ targetLanguages: all ? [] : languages.slice(0, 1) })} label="All" />
          {languages.map((lang) => (
            <Checkbox
              key={lang}
              checked={draft.targetLanguages.includes(lang)}
              onChange={(checked) => set({ targetLanguages: checked ? [...draft.targetLanguages, lang] : draft.targetLanguages.filter((l) => l !== lang) })}
              label={lang}
            />
          ))}
        </div>
        {draft.targetPattern && (
          <div className="rule-preview span-2">
            <span className="muted">Preview:</span> {describeRule(draft)}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function SaveProfileDialog({ open, onClose, initialName }: { open: boolean; onClose: () => void; initialName: string }) {
  const saveProfileAs = useAppStore((s) => s.saveProfileAs);
  const profiles = useAppStore((s) => s.profiles);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(initialName);
      setDescription('');
    }
  }, [open, initialName]);

  const duplicate = profiles.some((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());
  const valid = name.trim().length > 0 && !duplicate;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    await saveProfileAs(name, description);
    setSaving(false);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Save QA profile"
      description="Saves the current checks, severities, options, scope and custom checks as a reusable profile."
      width={500}
      initialFocus="#profile-name"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} disabled={!valid} onClick={() => void save()}>
            Save profile
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Profile name" htmlFor="profile-name" help={duplicate ? 'A profile with this name already exists.' : undefined}>
          <TextInput id="profile-name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} placeholder="e.g. Client – FR marketing" />
        </Field>
        <Field label="Description">
          <TextInput value={description} onChange={(e) => setDescription(e.target.value)} placeholder="When should this profile be used?" />
        </Field>
      </div>
    </Modal>
  );
}

export function LoadProfileDialog({ open, onClose, onLoad }: { open: boolean; onClose: () => void; onLoad: (profile: QaProfile) => void }) {
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const deleteProfile = useAppStore((s) => s.deleteProfile);
  const confirm = useAppStore((s) => s.confirm);
  const [selected, setSelected] = useState(activeProfileId);

  useEffect(() => {
    if (open) setSelected(activeProfileId);
  }, [open, activeProfileId]);

  const chosen = profiles.find((p) => p.id === selected);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Load QA profile"
      description="Replaces the working configuration with the saved profile."
      width={640}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!chosen} onClick={() => chosen && onLoad(chosen)}>
            Load profile
          </Button>
        </>
      }
    >
      <div className="profile-list" role="listbox" aria-label="Profiles">
        {profiles.map((profile) => {
          const counts = countEnabledChecks(profile.configuration, true);
          return (
            <div
              key={profile.id}
              role="option"
              tabIndex={0}
              aria-selected={profile.id === selected}
              className={cx('profile-option', profile.id === selected && 'is-selected')}
              onClick={() => setSelected(profile.id)}
              onDoubleClick={() => onLoad(profile)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onLoad(profile);
                if (e.key === ' ') {
                  e.preventDefault();
                  setSelected(profile.id);
                }
              }}
            >
              <div className="profile-option-main">
                <div className="profile-option-name">
                  {profile.name}
                  {profile.builtIn ? (
                    <Badge icon={Lock}>Built-in</Badge>
                  ) : (
                    <Badge tone="info">Custom</Badge>
                  )}
                  {profile.id === activeProfileId && <Badge tone="accent">Active</Badge>}
                </div>
                <div className="profile-option-desc">{profile.description || 'No description'}</div>
                <div className="profile-option-meta muted">
                  {counts.enabled} of {counts.total} checks enabled · {profile.configuration.customRules.length} custom · updated {formatRelativeDay(profile.updatedAt)}
                </div>
              </div>
              {!profile.builtIn && (
                <IconButton
                  icon={Trash}
                  label={`Delete ${profile.name}`}
                  size="sm"
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (await confirm({ title: 'Delete profile?', message: `“${profile.name}” will be deleted. This cannot be undone.`, confirmLabel: 'Delete profile', tone: 'danger' })) {
                      await deleteProfile(profile.id);
                    }
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
