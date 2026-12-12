import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cx } from '../lib/cx';
import { APP_NAME } from '../config/app';
import { services } from '../services';
import { useAppStore, type ViewId } from '../state/appStore';
import { useWindowWidth } from '../hooks/useElementSize';
import { useHotkeys } from '../hooks/useHotkeys';
import { NAV_ITEMS, VIEW_TITLES } from '../ui/navigation';
import { ConfirmDialog, Toaster } from '../components/Feedback';
import { ScreenHiddenContext } from '../components/Modal';
import { closeFloatingLayers } from '../components/floatingLayer';
import { DashboardScreen } from '../screens/dashboard/DashboardScreen';
import { ProjectsScreen } from '../screens/projects/ProjectsScreen';
import { QaConfigScreen } from '../screens/config/QaConfigScreen';
import { QaRunScreen } from '../screens/run/QaRunScreen';
import { QaResultsScreen } from '../screens/results/QaResultsScreen';
import { HistoryScreen } from '../screens/history/HistoryScreen';
import { AnalyticsScreen } from '../screens/analytics/AnalyticsScreen';
import { ReportsScreen } from '../screens/reports/ReportsScreen';
import { TermbasesScreen } from '../screens/termbases/TermbasesScreen';
import { TranslationMemoriesScreen } from '../screens/tms/TranslationMemoriesScreen';
import { AiSettingsScreen } from '../screens/ai/AiSettingsScreen';
import { SettingsScreen } from '../screens/settings/SettingsScreen';
import { CommandPalette } from './CommandPalette';
import { MatchingCorrectionDialog } from '../screens/results/MatchingCorrectionDialog';
import { TermCorrectionDialog } from '../screens/results/TermCorrectionDialog';
import { HostBanner } from './HostBanner';
import { SelectProjectDialog } from './SelectProjectDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { Sidebar } from './Sidebar';
import { StatusBar } from './StatusBar';
import { TopBar } from './TopBar';

const SCREENS: Record<ViewId, () => React.ReactNode> = {
  dashboard: () => <DashboardScreen />,
  projects: () => <ProjectsScreen />,
  // One component; the keys keep their state (filters, selection, open panel) apart.
  translation: () => <QaResultsScreen key="translation" review />,
  termbases: () => <TermbasesScreen />,
  tms: () => <TranslationMemoriesScreen />,
  config: () => <QaConfigScreen />,
  run: () => <QaRunScreen />,
  results: () => <QaResultsScreen key="results" />,
  history: () => <HistoryScreen />,
  analytics: () => <AnalyticsScreen />,
  reports: () => <ReportsScreen />,
  ai: () => <AiSettingsScreen />,
  settings: () => <SettingsScreen />,
};

/**
 * Screens kept once opened, hidden while another shows (ScreenHiddenContext: their dialogs, menus and shortcuts are off
 * meanwhile), so the work on them stays: Projects (search, selection, checked files), Translation and QA Results
 * (filters, Same Source, segment QA status, sort, search, selection, details panel, checked rows, scroll), QA
 * Configuration (search, open categories), Termbases (the termbase read, search, uploads, exports), Translation
 * Memories (TMs, search, results, entry being edited), History (runs, comparison, selection) and Analytics (range,
 * filters, tab, drill-down). The others start afresh: Reports and AI Settings take their defaults again (the run
 * shown, an unsaved API key is not kept), the Dashboard and Settings show the store's state.
 */
const KEPT = new Set<ViewId>(['projects', 'translation', 'results', 'config', 'termbases', 'tms', 'history', 'analytics']);

const AUTO_COLLAPSE_WIDTH = 1180;
/** Inside Trados the sidebar is shown in the navigation pane, not in the view. */
// Inside Trados the sidebar is the copy in the Trados navigation pane, also with demo data (services.origin is then 'demo').
const SIDEBAR_IN_VIEW = services.platform.host !== 'trados';

export function AppShell() {
  const view = useAppStore((s) => s.view);
  const navigate = useAppStore((s) => s.navigate);
  const dialog = useAppStore((s) => s.dialog);
  const openDialog = useAppStore((s) => s.openDialog);
  const closeDialog = useAppStore((s) => s.closeDialog);
  const startRun = useAppStore((s) => s.startRun);
  const sidebarCollapsed = useAppStore((s) => s.settings.sidebarCollapsed);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const project = useAppStore((s) => s.project);
  const windowWidth = useWindowWidth();
  const collapsed = sidebarCollapsed || windowWidth < AUTO_COLLAPSE_WIDTH;
  const contentRef = useRef<HTMLElement>(null);
  // The kept screens opened so far, in the order they were opened.
  const [opened, setOpened] = useState<ViewId[]>(() => (KEPT.has(view) ? [view] : []));
  if (KEPT.has(view) && !opened.includes(view)) setOpened([...opened, view]);

  const toggleSidebar = useCallback(() => {
    void updateSettings({ sidebarCollapsed: !collapsed });
  }, [collapsed, updateSettings]);

  // A list or menu opened on one screen does not stay over the next (also when the Trados sidebar pane navigates).
  useEffect(() => closeFloatingLayers(), [view]);

  useEffect(() => {
    document.title = project ? `${VIEW_TITLES[view]} · ${project.name} — ${APP_NAME}` : APP_NAME;
  }, [view, project]);

  // Where each kept screen was scrolled to: shown again at the same place; the others start at the top, and so does
  // every screen when another project is opened.
  const scrolled = useRef(new Map<ViewId, number>());
  const shownView = useRef(view);
  useLayoutEffect(() => {
    shownView.current = view;
    contentRef.current?.scrollTo({ top: KEPT.has(view) ? (scrolled.current.get(view) ?? 0) : 0 });
  }, [view]);
  const projectId = project?.id;
  useEffect(() => {
    scrolled.current.clear();
    contentRef.current?.scrollTo({ top: 0 });
  }, [projectId]);

  // Each screen's own shortcut (Ctrl+1 … Ctrl+9); a screen without one has none.
  const navBindings = Object.fromEntries(NAV_ITEMS.filter((item) => item.shortcut).map((item) => [item.shortcut.replace('Ctrl+', 'mod+'), () => navigate(item.view)]));

  useHotkeys(
    {
      ...navBindings,
      'mod+k': () => (dialog === 'commandPalette' ? closeDialog() : openDialog('commandPalette')),
      'mod+o': () => openDialog('selectProject'),
      f5: () => void startRun(),
      'mod+enter': () => void startRun(),
      ...(SIDEBAR_IN_VIEW ? { 'mod+b': toggleSidebar } : {}),
      'shift+?': () => openDialog('shortcuts'),
    },
    { enabled: dialog === null || dialog === 'commandPalette' },
  );

  return (
    <div className={cx('app', !SIDEBAR_IN_VIEW ? 'no-sidebar' : collapsed && 'sidebar-collapsed')}>
      <Sidebar collapsed={collapsed} onToggle={toggleSidebar} inView={SIDEBAR_IN_VIEW} />
      <div className="main">
        <TopBar />
        <div className="host-banner-slot">
          <HostBanner />
        </div>
        <main className="content" ref={contentRef} id="content" onScroll={(e) => scrolled.current.set(shownView.current, e.currentTarget.scrollTop)}>
          {!KEPT.has(view) && SCREENS[view]()}
          {opened.map((id) => (
            <ScreenHiddenContext.Provider key={id} value={view !== id}>
              <div className="screen-kept" hidden={view !== id}>
                {SCREENS[id]()}
              </div>
            </ScreenHiddenContext.Provider>
          ))}
        </main>
        <StatusBar />
      </div>
      <SelectProjectDialog />
      <CommandPalette onToggleSidebar={SIDEBAR_IN_VIEW ? toggleSidebar : undefined} />
      <ShortcutsDialog />
      {/* Over every screen: a scan, generation or apply goes on while you look elsewhere. */}
      <MatchingCorrectionDialog />
      <TermCorrectionDialog />
      <ConfirmDialog />
      <Toaster />
    </div>
  );
}
