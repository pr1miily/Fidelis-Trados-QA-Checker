import { useEffect, useMemo, useRef } from 'react';
import { CircleCheck, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { LoadingCat } from '../components/LoadingCat';
import { cx } from '../lib/cx';
import { APP_NAME, APP_TAGLINE } from '../config/app';
import { formatNumber } from '../lib/format';
import { useAppStore, type ViewId } from '../state/appStore';
import { useConfigDirty, useCurrentRun } from '../state/selectors';
import { NAV_ITEMS, type NavItem } from '../ui/navigation';
import { Kbd } from '../components/Kbd';
import { ProgressBar } from '../components/DataViz';
import { openSidebarChannel, type PaneMessage, type ViewMessage } from './sidebarChannel';

const SECTIONS: { id: NavItem['section']; label: string }[] = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'qa', label: 'Quality assurance' },
  { id: 'setup', label: 'Setup' },
];

/** Everything the sidebar shows. Also sent to its copy in the Trados navigation pane, so it stays plain data. */
export interface SidebarModel {
  view: ViewId | null;
  /** Open issues of the current run; null when no run is loaded. */
  openCount: number | null;
  configDirty: boolean;
  run: { running: boolean; percent: number; stage: string; issuesFound: number } | null;
}

function useSidebarModel(): SidebarModel {
  const view = useAppStore((s) => s.view);
  const issues = useAppStore((s) => s.issues);
  const activeRun = useAppStore((s) => s.activeRun);
  const currentRun = useCurrentRun();
  const configDirty = useConfigDirty();
  const openCount = useMemo(() => (currentRun ? issues.filter((i) => i.status === 'open').length : null), [currentRun, issues]);
  const phase = activeRun?.progress.phase;
  const running = phase === 'running';
  const percent = Math.floor(activeRun?.progress.percent ?? 0);
  const stage = activeRun?.progress.stages.find((s) => s.status === 'running')?.label ?? 'Starting…';
  const issuesFound = activeRun?.progress.issuesFound ?? 0;
  const run = useMemo(() => (running || phase === 'completed' ? { running, percent, stage, issuesFound } : null), [running, phase, percent, stage, issuesFound]);
  return useMemo(() => ({ view, openCount, configDirty, run }), [view, openCount, configDirty, run]);
}

/** Keeps the sidebar copy in the Trados navigation pane in step with this view, and runs its clicks here. */
function useSidebarMirror(model: SidebarModel, theme: string, navigate: (view: ViewId) => void, dismissRun: () => void) {
  const channel = useRef<BroadcastChannel | null>(null);
  const latest = useRef({ model, theme, navigate, dismissRun });
  latest.current = { model, theme, navigate, dismissRun };

  useEffect(() => {
    const ch = openSidebarChannel();
    if (!ch) return;
    channel.current = ch;
    ch.onmessage = (event: MessageEvent<PaneMessage>) => {
      const { model: m, theme: t, navigate: go, dismissRun: dismiss } = latest.current;
      if (event.data.type === 'hello') ch.postMessage({ type: 'state', model: m, theme: t } satisfies ViewMessage);
      else if (event.data.type === 'navigate') go(event.data.view);
      else if (event.data.type === 'dismissRun') dismiss();
    };
    return () => {
      ch.close();
      channel.current = null;
    };
  }, []);

  useEffect(() => {
    channel.current?.postMessage({ type: 'state', model, theme } satisfies ViewMessage);
  }, [model, theme]);
}

/** The sidebar inside the Fidelis view. With inView false it only feeds the copy in the Trados navigation pane. */
export function Sidebar({ collapsed, onToggle, inView }: { collapsed: boolean; onToggle: () => void; inView: boolean }) {
  const model = useSidebarModel();
  const navigate = useAppStore((s) => s.navigate);
  const dismissRun = useAppStore((s) => s.dismissRun);
  const theme = useAppStore((s) => s.settings.theme);
  useSidebarMirror(model, theme, navigate, dismissRun);
  if (!inView) return null;
  return <SidebarView model={model} collapsed={collapsed} onNavigate={navigate} onDismissRun={dismissRun} onToggle={onToggle} />;
}

/** Without onToggle (the copy in the Trados navigation pane) there is no Collapse button. */
export function SidebarView({
  model,
  collapsed,
  onNavigate,
  onDismissRun,
  onToggle,
}: {
  model: SidebarModel;
  collapsed: boolean;
  onNavigate: (view: ViewId) => void;
  onDismissRun: () => void;
  onToggle?: () => void;
}) {
  const { view, openCount, configDirty, run } = model;

  const badgeFor = (item: NavItem) => {
    if (item.view === 'results' && openCount !== null) return <span className="nav-count num" title="Open issues">{formatNumber(openCount)}</span>;
    if (item.view === 'config' && configDirty) return <span className="nav-dot" title="Unsaved profile changes" />;
    return null;
  };

  return (
    <aside className={cx('sidebar', collapsed && 'is-collapsed')}>
      <div className="sidebar-brand">
        <img src={`${import.meta.env.BASE_URL}icon.png`} alt="" width={26} height={26} />
        {!collapsed && (
          <div className="brand-text">
            <div className="brand-name">{APP_NAME}</div>
            <div className="brand-sub">{APP_TAGLINE}</div>
          </div>
        )}
      </div>

      <nav className="nav" aria-label="Main">
        {SECTIONS.map((section) => (
          <div key={section.id} className="nav-section">
            {!collapsed && <div className="nav-section-label">{section.label}</div>}
            {NAV_ITEMS.filter((item) => item.section === section.id).map((item) => {
              const active = view === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  className={cx('nav-item', active && 'is-active')}
                  onClick={() => onNavigate(item.view)}
                  title={collapsed ? `${item.label}${item.shortcut ? ` (${item.shortcut})` : ''}` : item.shortcut || undefined}
                  aria-current={active ? 'page' : undefined}
                >
                  <item.icon size={17} aria-hidden />
                  {!collapsed && <span className="nav-label">{item.label}</span>}
                  {!collapsed && badgeFor(item)}
                  {collapsed && badgeFor(item) && <span className="nav-dot is-floating" />}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* QA run status sits at the bottom, under the navigation. */}
      {run && (
        <div className={cx('run-card', collapsed && 'is-collapsed')}>
          <button type="button" className="run-card-main" onClick={() => onNavigate(run.running ? 'run' : 'results')} title={run.running ? 'View QA run progress' : 'View results'}>
            {run.running ? <LoadingCat size={15} aria-hidden /> : <CircleCheck size={15} className="tone-success" aria-hidden />}
            {!collapsed && (
              <span className="run-card-text">
                <span className="run-card-title">{run.running ? `QA running · ${run.percent}%` : 'QA run complete'}</span>
                <span className="run-card-sub">{run.running ? run.stage : `${formatNumber(run.issuesFound)} issues · view results`}</span>
              </span>
            )}
          </button>
          {!collapsed && run.running && <ProgressBar value={run.percent} size="sm" label="QA run progress" />}
          {!collapsed && !run.running && (
            <button type="button" className="run-card-close" aria-label="Dismiss" onClick={onDismissRun}>
              <X size={13} />
            </button>
          )}
        </div>
      )}

      {onToggle && (
        <div className="sidebar-footer">
          <button type="button" className="nav-item collapse-btn" onClick={onToggle} title={collapsed ? 'Expand sidebar (Ctrl+B)' : 'Collapse sidebar (Ctrl+B)'}>
            {collapsed ? <PanelLeftOpen size={17} aria-hidden /> : <PanelLeftClose size={17} aria-hidden />}
            {!collapsed && <span className="nav-label">Collapse</span>}
            {!collapsed && <Kbd>Ctrl+B</Kbd>}
          </button>
        </div>
      )}
    </aside>
  );
}
