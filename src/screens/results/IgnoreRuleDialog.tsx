import { useEffect, useState } from 'react';
import { ListPlus } from 'lucide-react';
import type { IgnoreRuleKind, QaIssue } from '../../models';
import { cx } from '../../lib/cx';
import { checkLabel } from '../../qa/configuration';
import { useAppStore } from '../../state/appStore';
import { Button } from '../../components/Button';
import { Field, TextInput } from '../../components/FormControls';
import { Modal } from '../../components/Modal';
import { SegmentText } from '../../components/SegmentText';

export function IgnoreRuleDialog({ issue, projectId, projectName, onClose }: { issue: QaIssue | null; projectId: string; projectName: string; onClose: () => void }) {
  const addIgnoreRule = useAppStore((s) => s.addIgnoreRule);
  const customRules = useAppStore((s) => s.config.customRules);
  const [kind, setKind] = useState<IgnoreRuleKind>('exactSegment');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!issue) return;
    setKind('exactSegment');
    const highlight = issue.targetHighlights[0];
    const selected = highlight ? issue.target.slice(highlight.start, highlight.end).trim() : '';
    setText(selected.length >= 2 ? selected : '');
    setNote('');
  }, [issue]);

  if (!issue) return null;
  const check = checkLabel(issue.checkId, customRules);
  const options: { kind: IgnoreRuleKind; title: string; description: string }[] = [
    { kind: 'exactSegment', title: 'This exact segment', description: 'Ignore this check whenever this source and translation appear together.' },
    { kind: 'targetContains', title: 'When the translation contains…', description: 'Useful for brand names, product codes or accepted terms.' },
    { kind: 'file', title: 'Everywhere in this file', description: issue.fileName },
    { kind: 'project', title: 'Everywhere in this project', description: `All files of ${projectName}` },
  ];
  const valid = kind !== 'targetContains' || text.trim().length > 0;

  const save = async () => {
    if (!valid) return;
    setSaving(true);
    await addIgnoreRule({
      kind,
      checkId: issue.checkId,
      source: kind === 'exactSegment' ? issue.source : undefined,
      target: kind === 'exactSegment' ? issue.target : undefined,
      text: kind === 'targetContains' ? text.trim() : undefined,
      fileName: kind === 'file' ? issue.fileName : undefined,
      projectId,
      projectName,
      note: note.trim() || undefined,
    });
    setSaving(false);
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Add to ignore rules"
      description={
        <>
          Suppress <strong>{check}</strong> findings. Matching issues are marked as ignored now and in future runs. Rules can be removed in QA Configuration.
        </>
      }
      width={600}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" icon={ListPlus} loading={saving} disabled={!valid} onClick={() => void save()}>
            Add ignore rule
          </Button>
        </>
      }
    >
      <div className="segment-box small-box">
        <SegmentText text={issue.target} highlights={issue.targetHighlights} />
      </div>
      <div className="radio-cards" role="radiogroup" aria-label="Ignore scope">
        {options.map((option) => (
          <label key={option.kind} className={cx('radio-card', kind === option.kind && 'is-selected')}>
            <input type="radio" name="ignore-kind" checked={kind === option.kind} onChange={() => setKind(option.kind)} />
            <span>
              <span className="radio-card-title">{option.title}</span>
              <span className="radio-card-desc">{option.description}</span>
              {option.kind === 'targetContains' && kind === 'targetContains' && (
                <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Text in the translation" className="radio-card-input" autoFocus />
              )}
            </span>
          </label>
        ))}
      </div>
      <Field label="Note (optional)">
        <TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why is this acceptable? e.g. “Client glossary term”" />
      </Field>
    </Modal>
  );
}
