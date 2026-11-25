import { useMemo, useState } from 'react';
import { Download, FolderOpen, Scale } from 'lucide-react';
import { Marked } from 'marked';
import { services } from '../../services';
import { useAppStore } from '../../state/appStore';
import { LEGAL_PDF_NAME, parseLegalDoc, type LegalDoc } from '../../legal/legalDocs';
import { Button } from '../../components/Button';
import { Card } from '../../components/Layout';

// docs/legal is the single source; the files are compiled into the interface.
const SOURCES = import.meta.glob('../../../docs/legal/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const DOCS = Object.values(SOURCES).map(parseLegalDoc).sort((a, b) => a.order - b.order);
const CONTROL = DOCS.find((d) => d.id === 'control');
const POLICIES = DOCS.filter((d) => d.id !== 'control');

const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// Links open outside Fidelis (inside Trados, the plug-in hands them to the default browser).
const markdown = new Marked({
  gfm: true,
  renderer: {
    link({ href, tokens }) {
      return `<a href="${escapeAttr(href)}" target="_blank" rel="noreferrer">${this.parser.parseInline(tokens)}</a>`;
    },
  },
});

function DocMeta({ doc }: { doc: LegalDoc }) {
  return (
    <div className="legal-meta">
      <span>Version {doc.version}</span>
      <span>Revised {doc.revised}</span>
    </div>
  );
}

export function LegalSettings() {
  const toast = useAppStore((s) => s.toast);
  const [active, setActive] = useState(POLICIES[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const doc = POLICIES.find((d) => d.id === active) ?? POLICIES[0];
  const html = useMemo(() => (doc ? (markdown.parse(doc.body) as string) : ''), [doc]);

  const download = async () => {
    setBusy(true);
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}legal.pdf`);
      if (!response.ok) throw new Error(`The legal documentation is not included in this build (HTTP ${response.status}).`);
      const data = new Uint8Array(await response.arrayBuffer());
      const { platform } = services;
      if (platform.saveReportFile) {
        // Inside Trados: saved in the user's Downloads folder (resolved by the plug-in), never over an existing file.
        const path = await platform.saveReportFile('%DOWNLOADS%', LEGAL_PDF_NAME, data);
        setSavedPath(path);
        toast({ tone: 'success', title: 'Legal documentation saved', description: path });
      } else {
        platform.downloadFile(LEGAL_PDF_NAME, data, 'application/pdf');
      }
    } catch (error) {
      toast({ tone: 'error', title: 'Could not save the legal documentation', description: error instanceof Error ? error.message : String(error), error, component: 'settings' });
    } finally {
      setBusy(false);
    }
  };

  const onTabKey = (event: React.KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = POLICIES[(index + step + POLICIES.length) % POLICIES.length];
    setActive(next.id);
    document.getElementById(`legal-tab-${next.id}`)?.focus();
  };

  if (!doc) return null;
  return (
    <Card
      title="Legal, privacy & compliance"
      icon={Scale}
      className="legal-card"
      actions={
        <>
          {savedPath && (
            <Button variant="ghost" size="sm" icon={FolderOpen} onClick={() => void services.platform.revealInFolder(savedPath)}>
              Show in folder
            </Button>
          )}
          <Button variant="secondary" size="sm" icon={Download} loading={busy} onClick={() => void download()}>
            Download Legal Documentation
          </Button>
        </>
      }
    >
      {CONTROL && (
        <p className="legal-intro">
          Eight documents describing how Fidelis handles data, AI services, security and licences, written from the audited behaviour of Fidelis QA. Document set {CONTROL.version}, revised {CONTROL.revised}. They describe the software; they are not legal advice and claim no compliance with any law or certification. Organizations that deploy Fidelis assess their own legal and compliance obligations.
        </p>
      )}
      <div className="legal-tabs" role="tablist" aria-label="Legal documents">
        {POLICIES.map((policy, index) => (
          <button
            key={policy.id}
            id={`legal-tab-${policy.id}`}
            type="button"
            role="tab"
            aria-selected={policy.id === doc.id}
            aria-controls="legal-panel"
            tabIndex={policy.id === doc.id ? 0 : -1}
            className="legal-tab"
            onClick={() => setActive(policy.id)}
            onKeyDown={(e) => onTabKey(e, index)}
          >
            <span className="legal-tab-num">{policy.order}</span> {policy.title}
          </button>
        ))}
      </div>
      <div id="legal-panel" className="legal-panel" role="tabpanel" aria-labelledby={`legal-tab-${doc.id}`} tabIndex={0}>
        <h3 className="legal-title">{doc.title}</h3>
        <DocMeta doc={doc} />
        <div className="legal-doc" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </Card>
  );
}
