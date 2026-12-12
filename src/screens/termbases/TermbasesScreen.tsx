import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { BookCheck, BookMarked, ChevronLeft, ChevronRight, ExternalLink, Info, Pencil, Plus, RefreshCw, Search, Trash, TriangleAlert, X } from 'lucide-react';
import { cx } from '../../lib/cx';
import { formatNumber } from '../../lib/format';
import type { TradosProject } from '../../models';
import { services } from '../../services';
import type { TradosEntryField, TradosTermbase, TradosTermbaseEntry, TradosTermbaseField } from '../../services/trados/types';
import type { TermEntrySpec } from '../../qa/bulkCorrection';
import { draftOf, editableFields, entryChanges, fieldValues, lastChange, statusField, statusesOf, type DraftLanguage } from '../../qa/termbaseEntries';
import { useAppStore } from '../../state/appStore';
import { Badge } from '../../components/Badges';
import { Button, IconButton } from '../../components/Button';
import { DataTable, type Column } from '../../components/DataTable';
import { Field, SearchInput, SegmentedControl, Select, TextInput } from '../../components/FormControls';
import { Card, CatLoader, EmptyState, PageHeader } from '../../components/Layout';
import { Modal, ScreenHiddenContext } from '../../components/Modal';
import { NoProjectState } from '../../components/NoProjectState';
import { SplitHandle, usePanelWidth } from '../../components/SplitHandle';
import { EntryStore, entryStore, listOf, pageNumbers, storeKey, useEntryStore, type EntrySort } from './entryStore';
import { TermbaseExport } from './TermbaseExport';
import { TermbaseProfiles } from './TermbaseProfiles';
import { TermbaseSync } from './TermbaseSync';

const PAGE_SIZES = [25, 50, 100, 200];
const ALL = '__all__';
/** Before a termbase is open: the hooks need a store. */
const NO_STORE = new EntryStore(async () => ({ entries: [], missing: [], failed: [] }), 1);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Tab = 'search' | 'sync' | 'export' | 'profiles';
const TABS: { value: Tab; label: string }[] = [
  { value: 'search', label: 'Search & edit' },
  { value: 'sync', label: 'Import & synchronize' },
  { value: 'export', label: 'Download / export' },
  { value: 'profiles', label: 'Saved profiles' },
];

const formatDate = (iso: string | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

const SUBTITLE = 'Search, view and maintain the termbases of the Trados project.';

/**
 * Termbase Management: the project's termbases (local and GroupShare) searched and read as the Trados Editor reads
 * them. Local entries are edited and deleted by Fidelis (MultiTerm's object model); GroupShare entries are edited and
 * added in Trados' own termbase editor and deleted through Trados' own GroupShare provider, with the user's rights.
 * Nothing changes without the user saving or confirming. The screen stays open (AppShell) while others show.
 */
export function TermbasesScreen() {
  const project = useAppStore((s) => s.project);
  // Kept open on other screens (AppShell), but another project's termbases are read only once this screen is shown:
  // listing and reading a whole termbase takes minutes of server requests.
  const hidden = useContext(ScreenHiddenContext);
  const [shownFor, setShownFor] = useState<string | null>(null);
  if (!hidden && project && shownFor !== project.id) setShownFor(project.id);
  if (!services.termbases) {
    return (
      <div className="page">
        <PageHeader title="Termbases" subtitle={SUBTITLE} />
        <Card>
          <EmptyState
            icon={BookMarked}
            title="Termbase Management works inside Trados Studio"
            description="Fidelis reads and changes the project's termbases through Trados Studio 2024 and MultiTerm. Open Fidelis in Trados to use it."
          />
        </Card>
      </div>
    );
  }
  if (!project) {
    return (
      <div className="page">
        <PageHeader title="Termbases" subtitle={SUBTITLE} />
        <NoProjectState description="Select a Trados project to work with its termbases." />
      </div>
    );
  }
  if (shownFor !== project.id) return null;
  return <TermbaseWorkspace key={project.id} project={project} />;
}

function TermbaseWorkspace({ project }: { project: TradosProject }) {
  const termbaseService = services.termbases!;
  const toast = useAppStore((s) => s.toast);
  const openTermCorrection = useAppStore((s) => s.openTermCorrection);
  const confirm = useAppStore((s) => s.confirm);
  const termbaseChanged = useAppStore((s) => s.termbaseChanged);
  const [termbases, setTermbases] = useState<TradosTermbase[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  const [termbaseName, setTermbaseName] = useState('');
  const [language, setLanguage] = useState('');
  const [query, setQuery] = useState('');
  /** The search text listed (empty: every entry). */
  const [searched, setSearched] = useState('');
  const [status, setStatus] = useState(ALL);
  const [sort, setSort] = useState<EntrySort>({ key: 'term', direction: 'asc' });
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(0);
  const [indexing, setIndexing] = useState(false);
  const [indexError, setIndexError] = useState<string | null>(null);
  /** The page's entries could not be read (key: the page's numbers, so the same page is not asked for again by itself). */
  const [readError, setReadError] = useState<{ key: string; message: string } | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  /** An entry to show once it is listed (added, or chosen in Add entry): its page opens. */
  const [reveal, setReveal] = useState<number | null>(null);
  const [editing, setEditing] = useState<TradosTermbaseEntry | null>(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [opening, setOpening] = useState(false);
  const [tab, setTab] = useState<Tab>('search');
  const searchSeq = useRef(0);
  /** The listing being read (termbase, language, text): the same one is not asked for twice. */
  const running = useRef<string | null>(null);
  const layoutRef = useRef<HTMLDivElement>(null);
  const entryPanel = usePanelWidth('martell.termbaseEntryWidth', 380);

  const loadTermbases = async () => {
    setListing(true);
    setListError(null);
    try {
      const list = await termbaseService.list(project);
      setTermbases(list);
      setTermbaseName((current) => (list.some((t) => t.name === current) ? current : ((list.find((t) => t.enabled && !t.error) ?? list[0])?.name ?? '')));
    } catch (error) {
      // A list read before stays (an expired GroupShare login, a server away); the error shows above it.
      setTermbases((current) => current ?? []);
      setListError(messageOf(error));
    } finally {
      setListing(false);
    }
  };
  useEffect(() => {
    void loadTermbases();
    // Once per project (the component is keyed by it); Refresh reads the list again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const termbase = termbases?.find((t) => t.name === termbaseName);
  const languages = termbase?.languages ?? [];
  useEffect(() => {
    if (languages.some((l) => l.name === language)) return;
    // The project's source language first, as the Termbase panel searches it.
    const source = project.sourceLanguage.toLowerCase();
    const match = languages.find((l) => l.locale && (source === l.locale.toLowerCase() || source.startsWith(`${l.locale.toLowerCase()}-`)));
    setLanguage(match?.name ?? languages[0]?.name ?? '');
    // Only a language the termbase (read again) no longer has is replaced.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termbase]);
  useEffect(() => {
    setStatus(ALL);
  }, [termbaseName]);

  // The termbase's cache, kept for the session: an entry read once is not read again (TermbaseSync forgets the ones it changes).
  const store = useEntryStore(
    useMemo(() => (termbase && !termbase.error ? entryStore(storeKey(project.id, termbase), (ids) => termbaseService.entries(project, termbase.name, ids), termbase.local) : NO_STORE), [project, termbase, termbaseService]),
  );
  const index = termbase && !termbase.error && language ? store.index(language, searched) : undefined;
  // Background reading is for the termbase and project open here: another's waits until it is opened again.
  useEffect(() => {
    store.suspended = false;
    store.load();
    return () => {
      store.suspended = true;
    };
  }, [store]);

  /** Lists every entry (an empty text) or a search's matches across the whole termbase: numbers only, kept in the cache. */
  const readIndex = async (text: string, again = false) => {
    if (!termbase || termbase.error || !language) return;
    const key = `${termbase.name}\u0000${language}\u0000${text}`;
    if (!again && running.current === key) return;
    running.current = key;
    const seq = ++searchSeq.current;
    const target = store;
    setIndexing(true);
    setIndexError(null);
    try {
      target.setIndex(language, text, await termbaseService.index(project, termbase.name, language, text));
    } catch (error) {
      // A listing in the cache stays shown, with the error above it.
      if (seq === searchSeq.current) setIndexError(messageOf(error));
    } finally {
      if (seq === searchSeq.current) {
        setIndexing(false);
        running.current = null;
      }
    }
  };
  useEffect(() => {
    // Not listed yet, or listed again after a change; a listing in the cache shows at once.
    if (!index) void readIndex(searched);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termbase?.name, termbase?.error, language, searched, index]);

  const refresh = async () => {
    // Read again from the termbase: the list and every entry as it is now.
    store.clear();
    await loadTermbases();
  };

  const statusDef = statusField(termbase);
  const version = store.version;
  const list = useMemo(() => (index ? listOf(index, store.entries, { status: status === ALL ? undefined : status, statusDef, sort }) : null), [index, store, version, status, statusDef, sort]);
  const pageCount = Math.max(1, Math.ceil((list?.ids.length ?? 0) / pageSize));
  const current = Math.min(page, pageCount - 1);
  const pageIds = useMemo(() => list?.ids.slice(current * pageSize, (current + 1) * pageSize) ?? [], [list, current, pageSize]);
  const rows = pageIds.flatMap((id) => store.entries.get(id) ?? []);
  const unread = pageIds.filter((id) => !store.entries.has(id) && !store.failed.has(id)).length;
  /** A status filter and the last change need every entry of the list read. */
  const wholeList = status !== ALL || sort.key === 'changed';
  const selected = (selectedId !== null ? store.entries.get(selectedId) : undefined) ?? null;
  const fullListing = language ? store.index(language, '') : undefined;
  const all = store.all;
  const allRead = all ? all.reduce((n, id) => n + (store.entries.has(id) ? 1 : 0), 0) : 0;

  useEffect(() => {
    setPage(0);
  }, [termbaseName, language, searched, status, sort, pageSize]);
  useEffect(() => {
    if (!index) return;
    // Read first in the background: the page shown and the two after it, or the whole list a filter or the last change needs.
    store.priority = wholeList ? index.ids : (list?.ids.slice(current * pageSize, (current + 3) * pageSize) ?? []);
    store.load();
  }, [store, index, list, wholeList, current, pageSize]);
  useEffect(() => {
    const key = pageIds.join(',');
    if (unread === 0 || readError?.key === key) return;
    store.read(pageIds).catch((error) => setReadError({ key, message: messageOf(error) }));
  }, [store, pageIds, unread, readError]);
  useEffect(() => {
    if (rows.length > 0 && (selectedId === null || !pageIds.includes(selectedId))) setSelectedId(rows[0].id);
  }, [rows, pageIds, selectedId]);
  useEffect(() => {
    if (reveal === null || !list) return;
    const at = list.ids.indexOf(reveal);
    if (at < 0) return;
    setPage(Math.floor(at / pageSize));
    setSelectedId(reveal);
    setReveal(null);
  }, [reveal, list, pageSize]);
  // Fidelis's own editor and Delete (local termbases, MultiTerm's object model); Trados' termbase editor and, for
  // GroupShare, Trados' own provider's Delete (with Trados' login and the user's rights on the termbase).
  const editable = Boolean(termbase && !termbase.notEditable && !termbase.error);
  const inTrados = Boolean(termbase && !termbase.error && !termbase.notEditableInTrados);
  const deletable = editable || Boolean(termbase && !termbase.local && !termbase.error && !termbase.notDeletableInTrados);
  const why = termbase?.error
    ? `It could not be opened: ${termbase.error}`
    : !editable && !inTrados && termbase
      ? `Fidelis cannot change this termbase: ${termbase.notEditableInTrados ?? termbase.notEditable}. Search and view only.`
      : null;
  const deleteWhy = deletable
    ? undefined
    : (why ?? (termbase?.local ? `Fidelis cannot change this termbase: ${termbase.notEditable}.` : `Trados cannot delete entries of this GroupShare termbase: ${termbase?.notDeletableInTrados}. Delete them in MultiTerm.`));
  // The second language of Trados' editor: the project's target language when the termbase has it.
  const targetLanguage = (() => {
    const others = languages.filter((l) => l.name !== language);
    const targets = project.targetLanguages.map((t) => t.toLowerCase());
    const match = others.find((l) => l.locale && targets.some((t) => t === l.locale!.toLowerCase() || t.startsWith(`${l.locale!.toLowerCase()}-`)));
    return (match ?? others[0] ?? languages[0])?.name ?? language;
  })();

  const openInMultiTerm = async () => {
    if (!termbase) return;
    try {
      await termbaseService.openInMultiTerm(project, termbase.name);
      toast({ tone: 'info', title: 'Opening MultiTerm', description: termbase.local ? `${termbase.name} opens in MultiTerm 2024.` : 'Open the server termbase in MultiTerm with your GroupShare login.' });
    } catch (error) {
      toast({ tone: 'error', title: 'MultiTerm could not be opened', description: messageOf(error), error, component: 'termbase' });
    }
  };

  /**
   * The entry as it is now (with the revision a change is checked against), before a change and after a refused one;
   * the row shows it. Null, with a notice, when it cannot be read (dropped from the list when it is gone).
   */
  const reload = async (entry: TradosTermbaseEntry): Promise<TradosTermbaseEntry | null> => {
    if (!termbase) return null;
    try {
      const fresh = await termbaseService.get(project, termbase.name, entry.id);
      store.put(fresh);
      return fresh;
    } catch (error) {
      toast({ tone: 'error', title: `Entry ${entry.id} could not be read`, description: messageOf(error), error, component: 'termbase' });
      store.remove(entry.id);
      return null;
    }
  };

  const startEdit = async (entry: TradosTermbaseEntry) => {
    if (!termbase) return;
    setOpening(true);
    try {
      if (editable) {
        const fresh = await reload(entry);
        if (fresh) setEditing(fresh);
        return;
      }
      // GroupShare: Trados' editor; the reply comes once the user closed it, with the entry read back.
      const outcome = await termbaseService.editInTrados(project, termbase.name, entry, { sourceLanguage: language, targetLanguage });
      if (outcome.saved && outcome.entry) saved(outcome.entry);
      else {
        if (outcome.entry) store.put(outcome.entry);
        toast({ tone: 'info', title: `Entry ${entry.id} not changed`, description: outcome.message ?? undefined });
      }
    } catch (error) {
      toast({ tone: 'error', title: "Trados' termbase editor failed", description: messageOf(error), error, component: 'termbase' });
    } finally {
      setOpening(false);
    }
  };

  const saved = (entry: TradosTermbaseEntry) => {
    // In place: the page, the selection and the filters stay.
    store.put(entry);
    setEditing(null);
    termbaseChanged();
    toast({ tone: 'success', title: `Entry ${entry.id} saved`, description: 'Read back from the termbase. The Termbase panel and the next QA run use the change; translations are not changed.' });
  };

  /** Opens the entry's page in the list of every entry (search and filter cleared). */
  const showEntry = (id: number) => {
    setQuery('');
    setSearched('');
    setStatus(ALL);
    setReveal(id);
  };

  const added = (entry: TradosTermbaseEntry) => {
    setAdding(false);
    store.put(entry);
    // Listed again (numbers only), so the entry is in its place in the index; the entries read stay.
    store.forget([]);
    showEntry(entry.id);
    termbaseChanged();
    toast({ tone: 'success', title: `Entry ${entry.id} saved in ${termbase?.name}`, description: 'Read back from the termbase. The Termbase panel and the next QA run use it.' });
  };

  const remove = async (shownEntry: TradosTermbaseEntry) => {
    if (!termbase) return;
    setDeleting(true);
    const entry = await reload(shownEntry);
    setDeleting(false);
    if (!entry) return;
    const terms = entry.languages.flatMap((l) => l.terms.map((t) => t.value)).slice(0, 4).join(', ');
    const ok = await confirm({
      title: `Delete entry ${entry.id}?`,
      message: termbase.local
        ? `The whole entry (${terms}) is deleted from ${termbase.name}, in all ${entry.languages.length} languages. A copy of the termbase is kept in Fidelis's backups folder before its first change. To remove one term only, use Edit.`
        : `The whole entry (${terms}) is deleted from the GroupShare termbase ${termbase.name}, in all ${entry.languages.length} languages, through Trados' GroupShare connection and with your rights on it. Fidelis cannot back up a GroupShare termbase. To remove one term only, use Edit.`,
      confirmLabel: 'Delete entry',
      tone: 'danger',
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await termbaseService.remove(project, termbase.name, entry);
      const ids = list?.ids ?? [];
      const at = ids.indexOf(entry.id);
      store.remove(entry.id);
      setSelectedId(ids[at + 1] ?? ids[at - 1] ?? null);
      termbaseChanged();
      toast({ tone: 'success', title: `Entry ${entry.id} deleted`, description: `From ${termbase.name}; read back: it is no longer in the termbase.` });
    } catch (error) {
      toast({ tone: 'error', title: 'The entry was not deleted', description: messageOf(error), error, component: 'termbase' });
      void reload(entry);
    } finally {
      setDeleting(false);
    }
  };

  const columns: Column<TradosTermbaseEntry>[] = [
    { id: 'id', header: 'Entry', width: '72px', sortKey: 'id', cell: (e) => <span className="num muted">{e.id}</span> },
    { id: 'terms', header: language || 'Terms', width: 'minmax(160px, 1.2fr)', sortKey: 'term', cell: (e) => <TermList terms={e.languages.find((l) => l.name === language)?.terms.map((t) => t.value) ?? []} /> },
    {
      id: 'other',
      header: 'Other languages',
      width: 'minmax(200px, 2fr)',
      hideBelow: 640,
      cell: (e) => (
        <span className="tb-other">
          {e.languages
            .filter((l) => l.name !== language)
            .map((l) => (
              <span key={l.name}>
                <span className="muted">{l.locale ?? l.name}</span> {l.terms.map((t) => t.value).join(' · ')}
              </span>
            ))}
        </span>
      ),
    },
    ...(statusDef
      ? [{ id: 'status', header: statusDef.name, width: 'minmax(100px, 0.6fr)', hideBelow: 820, cell: (e: TradosTermbaseEntry) => <span className="small">{statusesOf(e, statusDef).join(', ') || <span className="muted">—</span>}</span> }]
      : []),
    { id: 'changed', header: 'Last change', width: '140px', hideBelow: 1040, sortKey: 'changed', cell: (e) => <span className="small muted">{formatDate(lastChange(e))}</span> },
  ];

  if (termbases === null || termbases.length === 0) {
    return (
      <div className="page">
        <PageHeader title="Termbases" subtitle={project.name} />
        <Card>
          {termbases === null ? (
            <CatLoader label="Opening the project's termbases" />
          ) : (
            <EmptyState
              icon={listError ? TriangleAlert : BookMarked}
              title={listError ? 'The termbases could not be read' : 'This project has no termbases'}
              description={listError ?? 'Add termbases in Trados: Project Settings > Language Pairs > All Language Pairs > Termbases.'}
              actions={
                <Button icon={RefreshCw} onClick={() => void loadTermbases()} disabled={listing}>
                  Read again
                </Button>
              }
            />
          )}
        </Card>
      </div>
    );
  }

  const count = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;
  const listedComplete = fullListing?.complete ?? false;
  // Every entry is said to be read only when Trados' count of the termbase is listed and each listed entry is read.
  const progress = all && (
    <span className="tb-count muted small">
      {store.running && <CatLoader label="Reading entries in the background" size={22} className="tb-cat-inline" />}
      {store.error ? (
        <>
          Reading stopped: {store.error}{' '}
          <button type="button" className="link-btn" onClick={() => store.resume()}>
            Retry
          </button>
        </>
      ) : allRead >= all.length ? (
        listedComplete ? `All ${count(all.length, 'entry', 'entries')} read` : `${count(all.length, 'listed entry', 'listed entries')} read`
      ) : (
        <>
          {formatNumber(allRead)} of {count(all.length, 'entry', 'entries')} read{store.paused ? ' · paused' : ''}{' '}
          <button type="button" className="link-btn" onClick={() => (store.paused ? store.resume() : store.pause())}>
            {store.paused ? 'Resume' : 'Pause'}
          </button>
        </>
      )}
    </span>
  );
  const firstFailure = store.failed.values().next().value;
  const notice = why ? (
    <p className="inline-note is-warning tb-note">
      <Info size={14} aria-hidden />
      <span>{why}</span>
    </p>
  ) : (
    !termbase?.local &&
    termbase && (
      <p className="inline-note tb-note">
        <Info size={14} aria-hidden />
        <span>
          GroupShare: <strong>Edit</strong>, <strong>Add entry</strong>
          {deletable ? <> and <strong>Delete</strong></> : null} go through Trados’ GroupShare connection, with your rights on this termbase.
          {!deletable && termbase.notDeletableInTrados ? ` Delete: not possible (${termbase.notDeletableInTrados}).` : ''}
        </span>
      </p>
    )
  );

  return (
    <div className="page page-termbases">
      <div className="tb-head">
        <div className="tb-head-title">
          <h1 className="page-title">Termbases</h1>
          <span className="tb-head-project muted small" title={project.name}>
            {project.name}
          </span>
        </div>
        <div className="tb-head-bar">
          <Select
            aria-label="Termbase"
            className="tb-select tb-select-termbase"
            value={termbaseName}
            onChange={setTermbaseName}
            options={termbases.map((t) => ({ value: t.name, label: t.name, meta: t.error ? 'not opened' : !t.enabled ? 'off in project' : t.local ? 'local' : 'GroupShare' }))}
          />
          {termbase && !termbase.error && (
            <Badge tone={termbase.local ? 'neutral' : 'info'} title={termbase.local ? (termbase.path ?? undefined) : 'Opened through Trados’ GroupShare connection'}>
              {termbase.local ? 'Local' : 'GroupShare'}
            </Badge>
          )}
          {termbase?.readOnly && <Badge tone="warning">Read-only</Badge>}
          <SegmentedControl size="sm" ariaLabel="Termbase section" value={tab} onChange={setTab} options={TABS} />
          <div className="tb-head-actions">
            <IconButton icon={RefreshCw} label="Read the termbases and their entries again" onClick={() => void refresh()} disabled={listing || indexing} />
            <Button size="sm" icon={Plus} onClick={() => setAdding(true)} disabled={!termbase || Boolean(termbase.error)}>
              Add entry
            </Button>
            <IconButton icon={ExternalLink} label="Open in MultiTerm" onClick={() => void openInMultiTerm()} disabled={!termbase} />
          </div>
        </div>
      </div>
      {listError && (
        <p className="inline-note is-warning tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>The termbases could not be read again: {listError} The list read before is shown.</span>
        </p>
      )}
      {tab !== 'search' && termbase?.error && (
        <p className="inline-note is-warning tb-note">
          <TriangleAlert size={14} aria-hidden />
          <span>It could not be opened: {termbase.error}</span>
        </p>
      )}
      {/* Every section stays while another is open: the search, uploads, a comparison and export settings. */}
      {termbase && !termbase.error && (
        <>
          <div className="tb-panel" hidden={tab !== 'sync'}>
            <TermbaseSync key={termbase.name} project={project} termbase={termbase} />
          </div>
          <div className="tb-panel" hidden={tab !== 'export'}>
            <TermbaseExport key={termbase.name} project={project} termbase={termbase} />
          </div>
          <div className="tb-panel" hidden={tab !== 'profiles'}>
            <TermbaseProfiles project={project} termbase={termbase} />
          </div>
        </>
      )}
      <div className="tb-panel tb-panel-search" hidden={tab !== 'search'}>
        <div className="tb-toolbar">
          <Select aria-label="Language" className="tb-select" value={language} onChange={setLanguage} disabled={languages.length === 0} options={languages.map((l) => ({ value: l.name, label: l.name, meta: l.locale ?? undefined }))} />
          <form
            className="tb-search"
            onSubmit={(event) => {
              event.preventDefault();
              const text = query.trim();
              // The same search again: listed afresh from the termbase.
              if (text === searched) void readIndex(text, true);
              else setSearched(text);
            }}
          >
            <SearchInput value={query} onChange={setQuery} placeholder={`Search ${language || 'terms'} (empty: every entry)`} ariaLabel="Search terms" />
            <Button type="submit" icon={Search} disabled={!termbase || Boolean(termbase.error) || indexing}>
              Search
            </Button>
          </form>
          {statusDef && (
            <Select
              aria-label={statusDef.name}
              className="tb-select"
              value={status}
              onChange={setStatus}
              options={[
                { value: ALL, label: `${statusDef.name}: all` },
                // Counts once every entry of the list is read: a count of part of them would mislead.
                ...statusDef.picklist.map((v) => ({ value: v, label: v, meta: index && store.pending(index.ids) === 0 ? String(index.ids.filter((id) => statusesOf(store.entries.get(id)!, statusDef).includes(v)).length) : undefined })),
              ]}
            />
          )}
          {progress}
        </div>
        {notice}
        {indexError && index && (
          <p className="inline-note is-warning tb-note">
            <TriangleAlert size={14} aria-hidden />
            <span>
              The termbase could not be listed again: {indexError} The list read before is shown.{' '}
              <button type="button" className="link-btn" onClick={() => void readIndex(searched, true)}>
                Try again
              </button>
            </span>
          </p>
        )}
        {readError && (
          <p className="inline-note is-warning tb-note">
            <TriangleAlert size={14} aria-hidden />
            <span>
              The entries of this page could not be read: {readError.message}{' '}
              <button type="button" className="link-btn" onClick={() => setReadError(null)}>
                Try again
              </button>
            </span>
          </p>
        )}
        {store.failed.size > 0 && !store.error && (
          <p className="inline-note is-warning tb-note">
            <TriangleAlert size={14} aria-hidden />
            <span>
              {count(store.failed.size, 'entry', 'entries')} could not be read: {firstFailure}{' '}
              <button type="button" className="link-btn" onClick={() => store.resume()}>
                Retry
              </button>
            </span>
          </p>
        )}
        {list && wholeList && list.pending > 0 && (
          <p className="inline-note tb-note">
            <Info size={14} aria-hidden />
            <span>
              {status !== ALL ? `The ${statusDef?.name} filter` : 'Sorting by last change'} covers the entries read so far: {count(list.pending, 'entry is', 'entries are')} still to read
              {store.paused ? ' (reading paused)' : store.running ? ', and the list grows as they arrive' : ''}.
            </span>
          </p>
        )}
        {!searched && fullListing && !fullListing.complete && (
          <p className="inline-note is-warning tb-note">
            <TriangleAlert size={14} aria-hidden />
            <span>
              {fullListing.expected != null
                ? `Trados counts ${count(fullListing.expected, 'entry', 'entries')}; its language indexes list ${formatNumber(fullListing.ids.length)}, shown here. An entry without a term in any index is not listed: an export reads it, and checks the count.`
                : `Trados gives no count of the entries of this termbase: the ${count(fullListing.ids.length, 'entry', 'entries')} its language indexes list are shown.`}
            </span>
          </p>
        )}
        <div className="tb-layout" ref={layoutRef} style={entryPanel.style}>
          <Card padded={false} className={cx('tb-list', ((indexing && index) || (unread > 0 && rows.length > 0)) && 'is-busy')}>
            <DataTable
              rows={rows}
              columns={columns}
              rowKey={(e) => String(e.id)}
              rowHeight={40}
              ariaLabel="Termbase entries"
              selectedKey={selected ? String(selected.id) : null}
              onSelect={(e) => setSelectedId(e.id)}
              onActivate={(e) => (editable || inTrados) && !opening && void startEdit(e)}
              sort={sort}
              onSort={(key) => setSort((s) => (s.key === key ? { key: s.key, direction: s.direction === 'asc' ? 'desc' : 'asc' } : { key: key as EntrySort['key'], direction: 'asc' }))}
              empty={
                termbase?.error ? (
                  <EmptyState compact icon={TriangleAlert} title="The termbase could not be opened" description={termbase.error} />
                ) : !index ? (
                  indexError ? (
                    <EmptyState
                      compact
                      icon={TriangleAlert}
                      title="The termbase could not be listed"
                      description={indexError}
                      actions={
                        <Button icon={RefreshCw} onClick={() => void readIndex(searched, true)}>
                          Try again
                        </Button>
                      }
                    />
                  ) : (
                    <CatLoader label={searched ? 'Searching the termbase' : 'Listing the termbase’s entries'} />
                  )
                ) : unread > 0 ? (
                  <CatLoader label="Reading the entries" />
                ) : (
                  <EmptyState
                    compact
                    icon={Search}
                    title="No entries found"
                    description={
                      list && list.pending > 0
                        ? `None of the entries read so far has ${statusDef?.name} ${status}; ${count(list.pending, 'entry is', 'entries are')} still to read.`
                        : searched
                          ? `No ${language} term starts with “${searched}”${status !== ALL ? ` with ${statusDef?.name} ${status}` : ''}.`
                          : status !== ALL
                            ? `No entry has ${statusDef?.name} ${status}.`
                            : 'The termbase has no entries.'
                    }
                  />
                )
              }
            />
            {/* One indicator while a page or a new listing is read over the rows shown. */}
            {((indexing && index) || (unread > 0 && rows.length > 0)) && <CatLoader label="Reading the termbase" size={64} className="tb-busy" />}
            {list && list.ids.length > 0 && (
              <div className="tb-pager">
                <span className="tb-pager-range" aria-live="polite">
                  <span className="num">
                    {formatNumber(current * pageSize + 1)}–{formatNumber(Math.min((current + 1) * pageSize, list.ids.length))}
                  </span>{' '}
                  of <span className="num">{formatNumber(list.ids.length)}</span> {searched ? (list.ids.length === 1 ? 'match' : 'matches') : list.ids.length === 1 ? 'entry' : 'entries'}
                  {wholeList && list.pending > 0 ? ' so far' : ''}
                </span>
                <div className="tb-pager-controls">
                  <Select aria-label="Entries per page" className="tb-page-size" value={String(pageSize)} onChange={(v) => setPageSize(Number(v))} options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${n} / page` }))} />
                  <nav className="tb-pages" aria-label="Pages">
                    <button type="button" className="tb-page tb-page-step" aria-label="Previous page" title="Previous page" onClick={() => setPage(current - 1)} disabled={current === 0}>
                      <ChevronLeft size={14} aria-hidden />
                    </button>
                    {pageNumbers(current, pageCount).map((p, i) =>
                      p === null ? (
                        <span key={`gap-${i}`} className="tb-page-gap" aria-hidden>
                          …
                        </span>
                      ) : (
                        <button key={p} type="button" className={cx('tb-page', p === current && 'is-current')} aria-current={p === current ? 'page' : undefined} aria-label={`Page ${p + 1}`} onClick={() => setPage(p)}>
                          {formatNumber(p + 1)}
                        </button>
                      ),
                    )}
                    <button type="button" className="tb-page tb-page-step" aria-label="Next page" title="Next page" onClick={() => setPage(current + 1)} disabled={current >= pageCount - 1}>
                      <ChevronRight size={14} aria-hidden />
                    </button>
                  </nav>
                </div>
              </div>
            )}
          </Card>
          <SplitHandle containerRef={layoutRef} width={entryPanel.width} onChange={entryPanel.setWidth} />
          <Card
            className="tb-detail"
            title={selected ? `Entry ${selected.id}` : 'Entry'}
            icon={BookMarked}
            actions={
              selected && (
                <>
                  {(() => {
                    const spec = termbase ? correctionSpec(termbase.name, selected, project) : null;
                    return (
                      <span title={spec ? 'Bulk Termbase Correction: finds every segment of the project with this term and proposes corrections for review' : 'The entry needs a term in the project’s source language and one of its target languages'}>
                        <Button size="sm" icon={BookCheck} onClick={() => spec && openTermCorrection(spec)} disabled={!spec || !services.documents.canEdit}>
                          Correct in project
                        </Button>
                      </span>
                    );
                  })()}
                  <span title={why ?? (editable ? undefined : 'Opens the entry in Trados’ termbase editor')}>
                    <Button size="sm" icon={Pencil} onClick={() => void startEdit(selected)} disabled={(!editable && !inTrados) || opening} loading={opening}>
                      Edit
                    </Button>
                  </span>
                  <span title={deleteWhy ?? 'Deletes the whole entry, in all its languages'}>
                    <Button size="sm" variant="danger" icon={Trash} onClick={() => void remove(selected)} disabled={!deletable || deleting} loading={deleting}>
                      Delete entry
                    </Button>
                  </span>
                </>
              )
            }
          >
            {selected ? <EntryView entry={selected} /> : <EmptyState compact icon={BookMarked} title="No entry selected" description="Select an entry to see it in full." />}
          </Card>
        </div>
      </div>
      {editing && termbase && <EditEntryDialog project={project} termbase={termbase} entry={editing} onClose={() => setEditing(null)} onSaved={saved} onFailed={() => void reload(editing)} />}
      {adding && termbase && (
        <AddEntryDialog
          project={project}
          termbase={termbase}
          language={language}
          targetLanguage={targetLanguage}
          inTrados={inTrados}
          onAdded={added}
          onClose={() => setAdding(false)}
          onShow={(entry) => {
            setAdding(false);
            setTab('search');
            store.put(entry);
            showEntry(entry.id);
          }}
          onOpenMultiTerm={() => void openInMultiTerm()}
        />
      )}
    </div>
  );
}

/**
 * Bulk Termbase Correction of an entry: its terms in the project's source language, and the project's target languages
 * the entry has. The approved and forbidden terms are read by the scan, as Trados reads them for the termbase check.
 */
function correctionSpec(termbase: string, entry: TradosTermbaseEntry, project: TradosProject): TermEntrySpec | null {
  const same = (locale: string | null, language: string) => Boolean(locale) && (language.toLowerCase() === locale!.toLowerCase() || language.toLowerCase().startsWith(locale!.toLowerCase() + '-'));
  const source = entry.languages.find((l) => same(l.locale, project.sourceLanguage));
  const sourceTerms = source?.terms.map((t) => t.value).filter(Boolean) ?? [];
  const targetLanguages = project.targetLanguages.filter((t) => entry.languages.some((l) => l !== source && same(l.locale, t)));
  return sourceTerms.length > 0 && targetLanguages.length > 0 ? { termbase, entryId: entry.id, sourceTerms, targetLanguages, approved: [], forbidden: [] } : null;
}

function TermList({ terms }: { terms: string[] }) {
  if (terms.length === 0) return <span className="muted">—</span>;
  return <span className="tb-terms">{terms.join(' · ')}</span>;
}

function FieldList({ fields }: { fields: TradosEntryField[] }) {
  if (fields.length === 0) return null;
  return (
    <dl className="tb-fields">
      {fields.map((f, i) => (
        <div key={`${f.name}-${i}`}>
          <dt>{f.name}</dt>
          <dd>
            {f.value || <span className="muted">—</span>}
            {f.fields.length > 0 && <FieldList fields={f.fields} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const historyOf = (transactions: TradosTermbaseEntry['transactions']) =>
  transactions.map((x) => `${x.type === 'Origination' ? 'Created' : 'Changed'} by ${x.name || 'unknown'}, ${formatDate(x.date)}`).join(' · ');

/** A whole entry: its fields, each language with its fields and terms, and who created and changed it. */
function EntryView({ entry }: { entry: TradosTermbaseEntry }) {
  return (
    <div className="tb-entry">
      <FieldList fields={entry.fields} />
      {entry.languages.map((l) => (
        <section key={l.name} className="tb-language">
          <h3 className="tb-language-name">
            {l.name} {l.locale && <span className="muted">{l.locale}</span>}
          </h3>
          <FieldList fields={l.fields} />
          <ul className="tb-term-list">
            {l.terms.map((t, i) => (
              <li key={i}>
                <span className="tb-term" lang={l.locale ?? undefined}>
                  {t.value}
                </span>
                <FieldList fields={t.fields} />
                {t.transactions.length > 0 && <span className="tb-history muted small">{historyOf(t.transactions)}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {entry.transactions.length > 0 && <p className="tb-history muted small">Entry: {historyOf(entry.transactions)}</p>}
    </div>
  );
}

function FieldInputs({ definition, values, onChange, idPrefix }: { definition: TradosTermbaseField[]; values: Record<string, string>; onChange: (name: string, value: string) => void; idPrefix: string }) {
  const shown = definition.filter((f) => f.name in values);
  if (shown.length === 0) return null;
  return (
    <div className="tb-field-inputs">
      {shown.map((f) => {
        const id = `${idPrefix}-${f.name.replace(/\W+/g, '-')}`;
        const value = values[f.name];
        return (
          <Field key={f.name} label={`${f.name}${f.mandatory ? ' *' : ''}`} htmlFor={id}>
            {f.type === 'PickList' ? (
              <Select
                id={id}
                aria-label={f.name}
                value={value}
                onChange={(v) => onChange(f.name, v)}
                options={[{ value: '', label: '—' }, ...f.picklist.map((v) => ({ value: v, label: v })), ...(value && !f.picklist.includes(value) ? [{ value, label: value }] : [])]}
              />
            ) : (
              <TextInput id={id} value={value} onChange={(e) => onChange(f.name, e.target.value)} />
            )}
          </Field>
        );
      })}
    </div>
  );
}

function EditEntryDialog({
  project,
  termbase,
  entry,
  onClose,
  onSaved,
  onFailed,
}: {
  project: TradosProject;
  termbase: TradosTermbase;
  entry: TradosTermbaseEntry;
  onClose: () => void;
  onSaved: (entry: TradosTermbaseEntry) => void;
  /** The list reads the entry again; this dialog keeps the draft, based on the entry as it was. */
  onFailed: () => void;
}) {
  const toast = useAppStore((s) => s.toast);
  const [entryFields, setEntryFields] = useState(() => fieldValues(editableFields(termbase, 'entry'), entry.fields));
  const [languages, setLanguages] = useState(() => draftOf(termbase, entry));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const termDefs = editableFields(termbase, 'term');
  const languageDefs = editableFields(termbase, 'language');
  const changes = entryChanges(entry, entryFields, languages);
  const problem = languages.some((l) => l.terms.some((t) => t.original !== null && !t.value.trim())) ? 'A term cannot be empty: remove it instead.' : null;

  const update = (index: number, change: (l: DraftLanguage) => DraftLanguage) => setLanguages((current) => current.map((l, i) => (i === index ? change(l) : l)));
  const blankFields = (defs: TradosTermbaseField[]) => Object.fromEntries(defs.map((f) => [f.name, '']));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      onSaved(await services.termbases!.edit(project, termbase.name, entry, changes));
    } catch (e) {
      setError(`${messageOf(e)} The entry was read again: close this dialog and edit it again to start from it.`);
      toast({ tone: 'error', title: 'The entry was not saved', description: messageOf(e), error: e, component: 'termbase' });
      onFailed();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={`Edit entry ${entry.id}`}
      description={termbase.name}
      onClose={onClose}
      width={760}
      className="tb-edit"
      footer={
        <>
          <span className="footer-left muted small">{problem ?? (changes.length === 0 ? 'No changes yet.' : `${changes.length} change${changes.length === 1 ? '' : 's'} · the termbase is backed up before its first change`)}</span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void save()} loading={saving} disabled={changes.length === 0 || Boolean(problem)}>
            Save to termbase
          </Button>
        </>
      }
    >
      <div className="tb-edit-body">
        {error && (
          <p className="inline-note is-warning">
            <TriangleAlert size={14} aria-hidden />
            <span>{error}</span>
          </p>
        )}
        <FieldInputs definition={editableFields(termbase, 'entry')} values={entryFields} onChange={(name, value) => setEntryFields((f) => ({ ...f, [name]: value }))} idPrefix="entry" />
        {languages.map((l, li) => (
          <section key={l.name} className="tb-edit-language">
            <h3 className="tb-language-name">
              {l.name} {l.locale && <span className="muted">{l.locale}</span>}
            </h3>
            <FieldInputs definition={languageDefs} values={l.fields} onChange={(name, value) => update(li, (d) => ({ ...d, fields: { ...d.fields, [name]: value } }))} idPrefix={`lang-${li}`} />
            {l.terms.map((t, ti) => (
              <div key={ti} className="tb-edit-term">
                <div className="tb-edit-term-row">
                  <TextInput
                    aria-label={`${l.name} term ${ti + 1}`}
                    value={t.value}
                    lang={l.locale ?? undefined}
                    onChange={(e) => update(li, (d) => ({ ...d, terms: d.terms.map((x, i) => (i === ti ? { ...x, value: e.target.value } : x)) }))}
                  />
                  <IconButton
                    icon={X}
                    label={l.terms.length === 1 ? `The last ${l.name} term is removed in MultiTerm (with its language)` : 'Remove this term'}
                    disabled={l.terms.length === 1}
                    onClick={() => update(li, (d) => ({ ...d, terms: d.terms.filter((_, i) => i !== ti), removed: t.original !== null ? [...d.removed, t.original] : d.removed }))}
                  />
                </div>
                <FieldInputs
                  definition={termDefs}
                  values={t.fields}
                  onChange={(name, value) => update(li, (d) => ({ ...d, terms: d.terms.map((x, i) => (i === ti ? { ...x, fields: { ...x.fields, [name]: value } } : x)) }))}
                  idPrefix={`term-${li}-${ti}`}
                />
              </div>
            ))}
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => update(li, (d) => ({ ...d, terms: [...d.terms, { value: '', original: null, fields: blankFields(termDefs) }] }))}>
              Add {l.name} term
            </Button>
          </section>
        ))}
        <p className="muted small">
          In MultiTerm: adding a language to the entry or removing one, fields of other kinds (dates, numbers, pictures), cross references and fields that occur more than once. Translations in the project are not changed.
        </p>
      </div>
    </Modal>
  );
}

/**
 * Adding an entry: the term is checked against the termbase first, so a duplicate is found before it is created; then
 * Trados' own termbase editor opens with the terms filled in (a new entry, or the term added to the entry found), for
 * local and GroupShare termbases alike, with the user's rights. Fidelis shows the entry once it reads it back from the
 * termbase. Without Trados' editor, MultiTerm.
 */
function AddEntryDialog({
  project,
  termbase,
  language,
  targetLanguage,
  inTrados,
  onAdded,
  onClose,
  onShow,
  onOpenMultiTerm,
}: {
  project: TradosProject;
  termbase: TradosTermbase;
  language: string;
  targetLanguage: string;
  inTrados: boolean;
  onAdded: (entry: TradosTermbaseEntry) => void;
  onClose: () => void;
  onShow: (entry: TradosTermbaseEntry) => void;
  onOpenMultiTerm: () => void;
}) {
  const [term, setTerm] = useState('');
  const [translation, setTranslation] = useState('');
  const [target, setTarget] = useState(targetLanguage);
  const [checking, setChecking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<{ term: string; exact: TradosTermbaseEntry[]; similar: TradosTermbaseEntry[] } | { term: string; error: string } | null>(null);
  const normalize = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase();
  const others = (termbase.languages ?? []).filter((l) => l.name !== language);
  // The check must be of the term as it is now.
  const checked = result && !('error' in result) && result.term === term.trim() ? result : null;

  const check = async () => {
    const text = term.trim();
    if (!text) return;
    setChecking(true);
    setNotice(null);
    try {
      // Every entry with a term starting with it, across the whole termbase; the ones the index lists with the term itself
      // and the first 20 others are read in full.
      const found = await services.termbases!.index(project, termbase.name, language, text);
      const listedExact = found.ids.filter((_, i) => found.terms[i] !== null && normalize(found.terms[i]!) === normalize(text));
      const wanted = [...listedExact, ...found.ids.filter((id) => !listedExact.includes(id)).slice(0, 20)].slice(0, 200);
      const read = wanted.length > 0 ? (await services.termbases!.entries(project, termbase.name, wanted)).entries : [];
      const terms = (e: TradosTermbaseEntry) => e.languages.find((l) => l.name === language)?.terms.map((t) => normalize(t.value)) ?? [];
      const exact = read.filter((e) => terms(e).includes(normalize(text)));
      setResult({ term: text, exact, similar: read.filter((e) => !exact.includes(e)) });
    } catch (error) {
      setResult({ term: text, error: messageOf(error) });
    } finally {
      setChecking(false);
    }
  };

  /** Trados' editor: a new entry, or the term added to entryId. The reply comes once the user closed the editor. */
  const add = async (entryId?: number) => {
    if (!checked) return;
    setAdding(true);
    setNotice(null);
    try {
      const outcome = await services.termbases!.addInTrados(project, termbase.name, { sourceLanguage: language, targetLanguage: target, sourceTerm: checked.term, targetTerm: translation.trim() || undefined, entryId });
      if (outcome.saved && outcome.entry) onAdded(outcome.entry);
      else setNotice(outcome.message ?? 'Nothing was saved.');
    } catch (error) {
      setNotice(`Trados’ termbase editor failed: ${messageOf(error)}`);
    } finally {
      setAdding(false);
    }
  };

  const listed = (entries: TradosTermbaseEntry[], addTo: boolean) => (
    <ul className="tb-dupes">
      {entries.map((e) => (
        <li key={e.id}>
          <button type="button" className="link-btn" onClick={() => onShow(e)}>
            Entry {e.id}
          </button>{' '}
          {e.languages.map((l) => `${l.locale ?? l.name}: ${l.terms.map((t) => t.value).join(' · ')}`).join(' — ')}
          {addTo && inTrados && (
            <>
              {' '}
              <button type="button" className="link-btn" onClick={() => void add(e.id)} disabled={adding}>
                Add the translation to this entry
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <Modal
      open
      title="Add entry"
      description={termbase.name}
      onClose={onClose}
      width={660}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {inTrados ? (
            <Button variant={checked && checked.exact.length > 0 ? 'secondary' : 'primary'} icon={Plus} onClick={() => void add()} disabled={!checked || adding} loading={adding}>
              {checked && checked.exact.length > 0 ? 'Add a new entry anyway' : 'Add in Trados editor'}
            </Button>
          ) : (
            <Button variant="primary" icon={ExternalLink} onClick={onOpenMultiTerm} disabled={!checked}>
              Add in MultiTerm
            </Button>
          )}
        </>
      }
    >
      <div className="form-stack">
        <p className="inline-note">
          <Info size={14} aria-hidden />
          <span>
            {inTrados
              ? `The term is checked against ${termbase.name} first. Then Trados’ termbase editor opens with it filled in${termbase.local ? '' : ', with Trados’ GroupShare login and your rights on this termbase'}: complete the entry there and save it. Fidelis shows it once it reads it back from the termbase.`
              : `Trados’ termbase editor cannot change this termbase (${termbase.notEditableInTrados ?? 'not available'}). Check the term, then add it in MultiTerm.`}
          </span>
        </p>
        <form
          className="tb-search"
          onSubmit={(event) => {
            event.preventDefault();
            void check();
          }}
        >
          <TextInput aria-label={`${language} term`} placeholder={`${language} term`} value={term} onChange={(e) => setTerm(e.target.value)} autoFocus />
          <Button type="submit" icon={Search} loading={checking} disabled={!term.trim()}>
            Check for duplicates
          </Button>
        </form>
        {inTrados && others.length > 0 && (
          <div className="tb-search">
            <TextInput aria-label={`${target} term (optional)`} placeholder={`${target} term (optional)`} value={translation} onChange={(e) => setTranslation(e.target.value)} />
            <Select aria-label="Language of the translation" className="tb-select" value={target} onChange={setTarget} options={others.map((l) => ({ value: l.name, label: l.name, meta: l.locale ?? undefined }))} />
          </div>
        )}
        {result &&
          ('error' in result ? (
            <p className="inline-note is-warning">
              <TriangleAlert size={14} aria-hidden />
              <span>The termbase could not be checked: {result.error}</span>
            </p>
          ) : result.exact.length > 0 ? (
            <div>
              <p className="inline-note is-warning">
                <TriangleAlert size={14} aria-hidden />
                <span>
                  “{result.term}” is already in {termbase.name}. Edit that entry or add the translation to it, instead of adding another entry.
                </span>
              </p>
              {listed(result.exact, true)}
            </div>
          ) : (
            <div>
              <p className="inline-note">
                <Info size={14} aria-hidden />
                <span>
                  {termbase.name} has no {language} term “{result.term}” yet. {result.similar.length > 0 ? 'Similar entries:' : ''}
                </span>
              </p>
              {result.similar.length > 0 && listed(result.similar, false)}
            </div>
          ))}
        {result && !checked && <p className="muted small">The term changed: check it again.</p>}
        {notice && (
          <p className="inline-note is-warning">
            <TriangleAlert size={14} aria-hidden />
            <span>{notice}</span>
          </p>
        )}
      </div>
    </Modal>
  );
}
