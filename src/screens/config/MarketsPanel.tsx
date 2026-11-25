import { useMemo, useState } from 'react';
import { Symbols } from '../../components/Symbols';
import { Globe } from 'lucide-react';
import { TRADOS_LANGUAGES, languageDisplayName, marketRules } from '../../qa/markets';
import { useAppStore } from '../../state/appStore';
import { Button } from '../../components/Button';
import { SearchInput } from '../../components/FormControls';
import { Card } from '../../components/Layout';
import { Modal } from '../../components/Modal';

function MarketRow({ code, role }: { code: string; role?: string }) {
  const rules = marketRules(code);
  return (
    <div className="market-row">
      <div className="market-head">
        <span className="market-code mono">{code}</span>
        <span className="market-name">{languageDisplayName(code)}</span>
        {role && <span className="muted small">{role}</span>}
      </div>
      <div className="market-facts">
        <span className="mono">{rules.numbers}</span>
        <span className="muted">
          · {rules.script}
          {rules.direction === 'rtl' ? ' · right to left' : ''}
        </span>
      </div>
      {rules.notes.length > 0 && (
        <ul className="market-notes">
          {rules.notes.map((note) => (
            <li key={note}>
              <Symbols>{note}</Symbols>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// One empty array: a new [] per call would make the store selector change on every render (endless re-render without a project).
const NO_LANGUAGES: string[] = [];
// The languages Trados offers for projects: with a region (fr-FR), plus the ones without (fr, sr-Latn) at the end.
const ALL_LANGUAGES = [...TRADOS_LANGUAGES.filter((l) => !l.neutral), ...TRADOS_LANGUAGES.filter((l) => l.neutral)];
// A long list is drawn in parts: the search narrows it.
const SHOWN_AT_ONCE = 150;

/** The language rules QA applies to the project's languages, and to every language Trados knows (src/qa/markets.ts). */
export function MarketsPanel() {
  const languages = useAppStore((s) => s.project?.targetLanguages ?? NO_LANGUAGES);
  const sourceLanguage = useAppStore((s) => s.project?.sourceLanguage);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const matching = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_LANGUAGES.filter((l) => !q || `${l.code} ${l.name}`.toLowerCase().includes(q));
  }, [query]);

  return (
    <Card title="Project languages" icon={Globe} subtitle="Language rules applied to the source and each target language">
      {languages.length > 0 ? (
        <div className="market-list">
          {sourceLanguage && <MarketRow code={sourceLanguage} role="Source" />}
          {languages.map((code) => (
            <MarketRow key={code} code={code} />
          ))}
        </div>
      ) : (
        <p className="muted small">Open a project to see the rules for its languages.</p>
      )}
      <Button variant="secondary" size="sm" className="market-all" onClick={() => setOpen(true)}>
        All Trados languages ({TRADOS_LANGUAGES.filter((l) => !l.neutral).length})
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Trados languages"
        description="Every language Trados Studio 2024 offers. Number formats and scripts follow each language's locale data; the notes are the language rules the checks apply. Languages without notes get the language-neutral checks."
        width={720}
      >
        <SearchInput value={query} onChange={setQuery} placeholder="Search code or language" className="market-search" />
        <div className="market-list is-dialog">
          {matching.slice(0, SHOWN_AT_ONCE).map((l) => (
            <MarketRow key={l.code} code={l.code} />
          ))}
          {matching.length > SHOWN_AT_ONCE && <p className="muted small">{matching.length - SHOWN_AT_ONCE} more: search to narrow the list.</p>}
          {matching.length === 0 && <p className="muted small">No language matches.</p>}
        </div>
      </Modal>
    </Card>
  );
}
