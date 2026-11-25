import { useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen, FolderSearch, Info } from 'lucide-react';
import { services } from '../services';
import { cx } from '../lib/cx';
import { formatNumber, formatProjectSize, formatRelativeDay } from '../lib/format';
import { useAppStore, withLastRun } from '../state/appStore';
import { Button } from '../components/Button';
import { SearchInput, TextInput } from '../components/FormControls';
import { LanguagePair } from '../components/Layout';
import { Modal } from '../components/Modal';
import { Badge } from '../components/Badges';
import { CreatedDateFilter } from '../components/CreatedDateFilter';
import { createdLabel, createdMatches, isCreatedFilterActive, localDay, noMatch, NO_CREATED_FILTER } from '../lib/createdFilter';

export function SelectProjectDialog() {
  const open = useAppStore((s) => s.dialog === 'selectProject');
  const close = useAppStore((s) => s.closeDialog);
  const recent = useAppStore((s) => s.recentProjects);
  const runs = useAppStore((s) => s.runs);
  const current = useAppStore((s) => s.project);
  const loading = useAppStore((s) => s.projectLoading);
  const languageDisplay = useAppStore((s) => s.settings.languageDisplay);
  const openProject = useAppStore((s) => s.openProject);
  const browseForProject = useAppStore((s) => s.browseForProject);
  const toast = useAppStore((s) => s.toast);
  const hostStatus = useAppStore((s) => s.hostStatus);
  const inTrados = services.origin === 'trados';
  const [query, setQuery] = useState('');
  const created = useAppStore((s) => s.projectCreatedFilter);
  const setCreated = useAppStore((s) => s.setProjectCreatedFilter);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  // By keyboard only: a row under the mouse stays where it is.
  const moveTo = (index: number) => {
    setActive(index);
    listRef.current?.querySelectorAll('.project-option')[index]?.scrollIntoView({ block: 'nearest' });
  };
  const [pathMode, setPathMode] = useState(false);
  const [path, setPath] = useState('');

  useEffect(() => {
    if (open) {
      setQuery('');
      setPathMode(false);
      setPath('');
      setActive(0);
    }
  }, [open]);

  const projects = useMemo(() => {
    const q = query.trim().toLowerCase();
    return withLastRun(recent, runs).filter((p) => createdMatches(created, p.createdAt) && (!q || `${p.name} ${p.projectFilePath} ${p.targetLanguages.join(' ')} ${p.customer ?? ''}`.toLowerCase().includes(q)));
  }, [recent, runs, query, created]);
  const withoutDate = useMemo(() => recent.filter((p) => !localDay(p.createdAt)).length, [recent]);

  useEffect(() => setActive(0), [query, created]);

  const choose = async (projectFilePath: string) => {
    const ok = await openProject(projectFilePath);
    if (ok) {
      close();
      toast({ tone: 'success', title: `Opened ${useAppStore.getState().project?.name ?? 'project'}` });
    }
  };

  const browse = () => {
    if (services.platform.isDesktop) void browseForProject();
    else setPathMode(true);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Select Trados project"
      description={
        inTrados
          ? 'All projects in Trados Studio. Opening one here reads it in Fidelis; the project selected in Trados does not change.'
          : 'Choose a Trados Studio 2024 project (.sdlproj). All target files are checked together, read-only.'
      }
      width={760}
      initialFocus=".project-picker-search input"
      footer={
        <>
          {!inTrados && (
            <Button variant="ghost" icon={FolderSearch} onClick={browse} className="footer-left">
              Browse for .sdlproj…
            </Button>
          )}
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" icon={FolderOpen} loading={loading} disabled={projects.length === 0} onClick={() => projects[active] && void choose(projects[active].projectFilePath)}>
            Open project
          </Button>
        </>
      }
    >
      {pathMode && (
        <div className="path-open">
          <TextInput
            value={path}
            onChange={(e) => setPath(e.target.value)}
            placeholder="D:\Localization\Studio 2024\Projects\MyProject\MyProject.sdlproj"
            autoFocus
            onKeyDown={(e) => e.key === 'Enter' && path.trim().toLowerCase().endsWith('.sdlproj') && void choose(path)}
            aria-label="Project file path"
          />
          <Button variant="secondary" disabled={!path.trim().toLowerCase().endsWith('.sdlproj')} onClick={() => void choose(path)}>
            Open
          </Button>
          <div className="path-open-note">
            <Info size={13} aria-hidden />{' '}
            {services.mode === 'mock'
              ? 'The browser preview cannot open a file dialog. Mock mode simulates the contents of projects outside the demo list.'
              : 'The browser preview cannot open a file dialog, and only files inside “Reference Files” can be read. Projects found there are listed below.'}
          </div>
        </div>
      )}
      <div className="project-picker-search">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search recent projects by name, path, language or customer"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              moveTo(Math.min(projects.length - 1, active + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              moveTo(Math.max(0, active - 1));
            } else if (e.key === 'Enter' && projects[active]) {
              e.preventDefault();
              void choose(projects[active].projectFilePath);
            }
          }}
        />
        <CreatedDateFilter filter={created} onChange={setCreated} withoutDate={withoutDate} />
      </div>
      <div ref={listRef} className="project-picker-list" role="listbox" aria-label="Recent projects">
        {projects.length === 0 && (
          <div className="empty-inline">
            {recent.length > 0 && (query || isCreatedFilterActive(created)) ? (
              <>
                {noMatch(query, created)}{' '}
                {isCreatedFilterActive(created) && (
                  <button type="button" className="link-btn" onClick={() => setCreated({ ...NO_CREATED_FILTER, mode: created.mode })}>
                    Clear the date
                  </button>
                )}
              </>
            ) : inTrados
              ? hostStatus?.state === 'unavailable'
                ? (hostStatus.message ?? 'Trados project data is unavailable.')
                : 'Trados Studio has no projects.'
              : 'No projects found.'}
          </div>
        )}
        {projects.map((p, index) => (
          <button
            key={p.id}
            type="button"
            role="option"
            aria-selected={index === active}
            className={cx('project-option', index === active && 'is-active')}
            onMouseMove={() => setActive(index)}
            disabled={Boolean(p.error)}
            title={p.error}
            onClick={() => void choose(p.projectFilePath)}
          >
            <span className="project-option-main">
              <span className="project-option-name">
                {p.name}
                {current?.id === p.id && <Badge tone="accent">Current</Badge>}
                {p.currentInTrados && <Badge tone="info">Selected in Trados</Badge>}
              </span>
              <span className="project-option-path mono" title={p.projectFilePath}>
                {p.projectFilePath}
              </span>
            </span>
            <span className="project-option-meta">
              <LanguagePair source={p.sourceLanguage} targets={p.targetLanguages} display={languageDisplay} compact />
              <span className="muted num">
                {formatProjectSize(p)}
              </span>
              {p.createdAt && <span className="muted">{createdLabel(p.createdAt)}</span>}
            </span>
            <span className="project-option-qa">
              {p.lastRun ? (
                <>
                  <span className={cx('qa-chip', p.lastRun.errors > 0 ? 'is-error' : p.lastRun.warnings > 0 ? 'is-warning' : 'is-ok')}>
                    {p.lastRun.errors > 0 ? `${formatNumber(p.lastRun.errors)} errors` : p.lastRun.warnings > 0 ? `${formatNumber(p.lastRun.warnings)} warnings` : 'Passed'}
                  </span>
                  <span className="muted">{formatRelativeDay(p.lastRun.completedAt)}</span>
                </>
              ) : (
                <span className="muted">Not checked yet</span>
              )}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
