import { ChevronDown, FolderOpen, Search, SlidersHorizontal } from 'lucide-react';
import { LoadingCat } from '../components/LoadingCat';
import { services } from '../services';
import { useAppStore } from '../state/appStore';
import { useActiveProfile, useConfigDirty } from '../state/selectors';
import { Button } from '../components/Button';
import { Kbd } from '../components/Kbd';
import { LanguagePair } from '../components/Layout';
import { Popover, MenuList } from '../components/Popover';

function tradosPlaceholder(state: 'ready' | 'unavailable' | undefined): string {
  if (state === 'unavailable') return 'Trados Studio not answering';
  if (state === 'ready') return 'Select a Trados project';
  return 'Connecting to Trados…';
}

export function TopBar() {
  const project = useAppStore((s) => s.project);
  const projectLoading = useAppStore((s) => s.projectLoading);
  const hostStatus = useAppStore((s) => s.hostStatus);
  const inTrados = services.origin === 'trados';
  const languageDisplay = useAppStore((s) => s.settings.languageDisplay);
  const openDialog = useAppStore((s) => s.openDialog);
  const navigate = useAppStore((s) => s.navigate);
  const activeRun = useAppStore((s) => s.activeRun);
  const profiles = useAppStore((s) => s.profiles);
  const loadProfile = useAppStore((s) => s.loadProfile);
  const confirm = useAppStore((s) => s.confirm);
  const profile = useActiveProfile();
  const dirty = useConfigDirty();
  const running = activeRun?.progress.phase === 'running';

  const switchProfile = async (id: string) => {
    if (dirty && !(await confirm({ title: 'Discard unsaved changes?', message: `Your changes to “${profile?.name}” have not been saved. Load another profile anyway?`, confirmLabel: 'Discard and load' }))) return;
    loadProfile(id);
  };

  return (
    <header className="topbar">
      <button type="button" className="project-switcher" onClick={() => openDialog('selectProject')} title="Select Trados project (Ctrl+O)">
        <FolderOpen size={16} className="project-switcher-icon" aria-hidden />
        {project ? (
          <span className="project-switcher-text">
            <span className="project-switcher-name">{project.name}</span>
            <LanguagePair source={project.sourceLanguage} targets={project.targetLanguages} display={languageDisplay} compact />
          </span>
        ) : (
          <span className="project-switcher-text">
            <span className="project-switcher-name is-placeholder">{projectLoading ? 'Opening project…' : inTrados ? tradosPlaceholder(hostStatus?.state) : 'Select a Trados project'}</span>
          </span>
        )}
        {projectLoading ? <LoadingCat size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
      </button>

      <button type="button" className="command-trigger" onClick={() => openDialog('commandPalette')}>
        <Search size={14} aria-hidden />
        <span>Search screens, files and actions…</span>
        <Kbd>Ctrl+K</Kbd>
      </button>

      <div className="topbar-actions">
        <Popover
          align="end"
          width={300}
          trigger={({ toggle, open }) => (
            <button type="button" className="profile-trigger" onClick={toggle} aria-expanded={open} title="Active QA profile">
              <SlidersHorizontal size={14} aria-hidden />
              <span className="profile-trigger-label">Profile</span>
              <span className="profile-trigger-name">
                {profile?.name ?? 'Custom'}
                {dirty && <span className="modified-mark" title="Unsaved changes">•</span>}
              </span>
              <ChevronDown size={14} aria-hidden />
            </button>
          )}
        >
          {(close) => (
            <MenuList
              onClose={close}
              items={[
                ...profiles.map((p) => ({
                  label: p.name,
                  hint: p.id === profile?.id ? 'Active' : p.builtIn ? 'Built-in' : undefined,
                  onSelect: () => void switchProfile(p.id),
                })),
                { label: 'Open QA Configuration…', icon: SlidersHorizontal, onSelect: () => navigate('config') },
              ]}
            />
          )}
        </Popover>
        {/* Runs start from the QA Run screen, the command palette or F5; only a run in progress shows here. */}
        {running && (
          <Button variant="secondary" icon={LoadingCat} className="run-pill" onClick={() => navigate('run')}>
            Running… {Math.floor(activeRun.progress.percent)}%
          </Button>
        )}
      </div>
    </header>
  );
}
