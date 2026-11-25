import { useRef, useState } from 'react';
import { Copy, FileDown, FileUp, Info, Pencil, Plus, Trash } from 'lucide-react';
import type { TradosProject } from '../../models';
import { services } from '../../services';
import type { TradosTermbase } from '../../services/trados/types';
import { makeId } from '../../lib/ids';
import { NEW_PROFILE, sanitizeProfile, type FieldRule, type SyncMode, type SyncProfile } from '../../qa/termExchange';
import { useAppStore } from '../../state/appStore';
import { Button, IconButton } from '../../components/Button';
import { Checkbox, Field, Select, TextInput } from '../../components/FormControls';
import { Card, EmptyState } from '../../components/Layout';
import { Modal } from '../../components/Modal';
import { useProfiles } from './profileStore';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
const MODE_LABEL: Record<SyncMode, string> = { addOnly: 'Add only', addUpdate: 'Add & update', full: 'Full synchronization' };
const RULE_LABEL: Record<FieldRule, string> = { fillEmpty: 'Fill empty fields only', replace: 'Replace values', merge: 'Merge values', keep: 'Keep existing values' };

/**
 * Saved synchronization profiles: created, edited, duplicated, renamed, deleted, imported and exported as JSON, and set
 * as the default for the project or a termbase. A profile fills in the import and export settings; it never runs
 * anything, and removals are always chosen again in a fresh comparison.
 */
export function TermbaseProfiles({ project, termbase }: { project: TradosProject; termbase: TradosTermbase }) {
  const toast = useAppStore((s) => s.toast);
  const confirm = useAppStore((s) => s.confirm);
  const [profiles, saveProfiles] = useProfiles();
  const [editing, setEditing] = useState<SyncProfile | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const create = () => setEditing({ ...NEW_PROFILE, id: makeId('profile'), name: `${termbase.name} profile`, termbase: termbase.name, project: project.name });
  const duplicate = (p: SyncProfile) => saveProfiles([...profiles, { ...p, id: makeId('profile'), name: `${p.name} (copy)`, defaultFor: undefined }]);
  const remove = async (p: SyncProfile) => {
    if (!(await confirm({ title: `Delete profile ${p.name}?`, message: 'Only the saved settings are deleted; no termbase or file is changed.', confirmLabel: 'Delete profile', tone: 'danger' }))) return;
    saveProfiles(profiles.filter((x) => x.id !== p.id));
  };
  const store = (p: SyncProfile) => {
    saveProfiles(profiles.some((x) => x.id === p.id) ? profiles.map((x) => (x.id === p.id ? p : x)) : [...profiles, p]);
    setEditing(null);
    toast({ tone: 'success', title: `Profile ${p.name} saved` });
  };
  const toggleDefault = (p: SyncProfile, kind: 'projects' | 'termbases', key: string) => {
    const has = p.defaultFor?.[kind].includes(key);
    // One default per project and per termbase.
    saveProfiles(
      profiles.map((x) => {
        const d = x.defaultFor ?? { projects: [], termbases: [] };
        const without = { ...d, [kind]: d[kind].filter((k) => k !== key) };
        return x.id === p.id ? { ...x, defaultFor: has ? without : { ...without, [kind]: [...without[kind], key] } } : { ...x, defaultFor: without };
      }),
    );
  };

  const exportProfiles = async () => {
    try {
      const path = await services.platform.saveReportFile!('%DOWNLOADS%', 'Fidelis termbase profiles.json', new TextEncoder().encode(JSON.stringify({ fidelisTermbaseProfiles: 1, profiles }, null, 2)));
      toast({ tone: 'success', title: 'Profiles exported', description: path });
    } catch (error) {
      toast({ tone: 'error', title: 'The profiles were not exported', description: messageOf(error), error, component: 'termbase' });
    }
  };
  const importProfiles = async (file: File) => {
    try {
      const data = JSON.parse(await file.text()) as { profiles?: unknown[] } | unknown[];
      const list = Array.isArray(data) ? data : (data.profiles ?? []);
      const imported = list.map((p) => sanitizeProfile(p, makeId('profile'))).filter((p): p is SyncProfile => p !== null).map((p) => ({ ...p, defaultFor: undefined }));
      if (imported.length === 0) throw new Error('The file has no Fidelis termbase profiles.');
      saveProfiles([...profiles, ...imported]);
      toast({ tone: 'success', title: `${imported.length} profile${imported.length === 1 ? '' : 's'} imported`, description: 'Only known settings are kept; anything else in the file is ignored.' });
    } catch (error) {
      toast({ tone: 'error', title: 'The profiles were not imported', description: messageOf(error), error, component: 'termbase' });
    }
  };

  return (
    <div className="tb-flow">
      <Card
        title="Saved profiles"
        subtitle={`${profiles.length} profile${profiles.length === 1 ? '' : 's'}`}
        actions={
          <>
            <Button size="sm" icon={Plus} onClick={create}>
              New profile
            </Button>
            <Button size="sm" icon={FileUp} onClick={() => input.current?.click()}>
              Import
            </Button>
            <Button size="sm" icon={FileDown} onClick={() => void exportProfiles()} disabled={profiles.length === 0}>
              Export all
            </Button>
            <input ref={input} type="file" accept=".json" hidden onChange={(e) => (e.target.files?.[0] && void importProfiles(e.target.files[0]), (e.target.value = ''))} />
          </>
        }
      >
        <p className="inline-note">
          <Info size={14} aria-hidden />
          <span>A profile keeps settings only (column mapping, mode, rules, export preferences): no terminology, no login. It fills in the settings when you upload or export; it never applies changes, and removals are always chosen again after a fresh comparison.</span>
        </p>
        {profiles.length === 0 ? (
          <EmptyState compact title="No profiles yet" description="Create one here, or save the settings of a synchronization as a profile." />
        ) : (
          <ul className="tb-profiles">
            {profiles.map((p) => (
              <li key={p.id}>
                <div>
                  <strong>{p.name}</strong>
                  <span className="muted small">
                    {[p.client, p.project, p.termbase].filter(Boolean).join(' · ') || 'Any project'} · {MODE_LABEL[p.mode]} · {RULE_LABEL[p.fieldRule]}
                    {p.mapping?.length ? ` · ${p.mapping.filter((m) => m.role.role !== 'ignore').length} mapped columns` : ''}
                    {p.export ? ` · export ${p.export.format.toUpperCase()}` : ''}
                  </span>
                  <div className="tb-row">
                    <Checkbox label="Default for this project" checked={Boolean(p.defaultFor?.projects.includes(project.id))} onChange={() => toggleDefault(p, 'projects', project.id)} />
                    <Checkbox label={`Default for ${termbase.name}`} checked={Boolean(p.defaultFor?.termbases.includes(termbase.name))} onChange={() => toggleDefault(p, 'termbases', termbase.name)} />
                  </div>
                </div>
                <div className="tb-row">
                  <IconButton icon={Pencil} label="Edit or rename" onClick={() => setEditing(p)} />
                  <IconButton icon={Copy} label="Duplicate" onClick={() => duplicate(p)} />
                  <IconButton icon={Trash} label="Delete" onClick={() => void remove(p)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {editing && <ProfileDialog profile={editing} termbase={termbase} onClose={() => setEditing(null)} onSave={store} />}
    </div>
  );
}

function ProfileDialog({ profile, termbase, onClose, onSave }: { profile: SyncProfile; termbase: TradosTermbase; onClose: () => void; onSave: (p: SyncProfile) => void }) {
  const [p, setP] = useState(profile);
  const entryFields = (termbase.fields ?? []).filter((f) => f.level === 'EntryLevel').map((f) => f.name);
  const set = (patch: Partial<SyncProfile>) => setP({ ...p, ...patch });
  return (
    <Modal
      open
      title={profile.name ? `Profile: ${profile.name}` : 'New profile'}
      onClose={onClose}
      width={620}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => onSave({ ...p, name: p.name.trim() })} disabled={!p.name.trim()}>
            Save profile
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Name">
          <TextInput value={p.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
        </Field>
        <div className="tb-row">
          <Field label="Client">
            <TextInput value={p.client ?? ''} onChange={(e) => set({ client: e.target.value || undefined })} />
          </Field>
          <Field label="Project">
            <TextInput value={p.project ?? ''} onChange={(e) => set({ project: e.target.value || undefined })} />
          </Field>
          <Field label="Termbase">
            <TextInput value={p.termbase ?? ''} onChange={(e) => set({ termbase: e.target.value || undefined })} />
          </Field>
        </div>
        <div className="tb-row">
          <Field label="Default mode">
            <Select aria-label="Default mode" value={p.mode} onChange={(mode) => set({ mode })} options={(Object.keys(MODE_LABEL) as SyncMode[]).map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
          </Field>
          <Field label="Changed field values">
            <Select aria-label="Changed field values" value={p.fieldRule} onChange={(fieldRule) => set({ fieldRule })} options={(Object.keys(RULE_LABEL) as FieldRule[]).map((r) => ({ value: r, label: RULE_LABEL[r] }))} />
          </Field>
          <Field label="Between synonyms">
            <TextInput value={p.separator} onChange={(e) => set({ separator: e.target.value })} />
          </Field>
        </div>
        <Field label="Terminology missing from a complete file, by default">
          <Select aria-label="Missing terminology" value={p.missingDefault} onChange={(missingDefault) => set({ missingDefault })} options={[{ value: 'keep', label: 'Keep it' }, { value: 'markObsolete', label: 'Mark it obsolete (where the termbase has a status field)' }]} />
        </Field>
        <p className="muted small">Removing terms or entries is never a profile default: it is chosen row by row in the review, and confirmed before anything is applied.</p>
        {entryFields.length > 0 && (
          <Field label="Fields that tell meanings apart">
            <div className="tb-checks">
              {entryFields.map((f) => (
                <Checkbox key={f} label={f} checked={p.contextFields.includes(f)} onChange={(on) => set({ contextFields: on ? [...p.contextFields, f] : p.contextFields.filter((x) => x !== f) })} />
              ))}
            </div>
          </Field>
        )}
        <Checkbox label="Case-sensitive matching" checked={p.caseSensitive} onChange={(caseSensitive) => set({ caseSensitive })} />
        {p.mapping?.length ? <p className="muted small">Column mapping: {p.mapping.filter((m) => m.role.role !== 'ignore').map((m) => m.header).join(', ')} (saved from a synchronization).</p> : null}
      </div>
    </Modal>
  );
}
