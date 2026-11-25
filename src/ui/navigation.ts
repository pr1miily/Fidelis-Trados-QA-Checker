import {
  BookMarked,
  ChartLine,
  Database,
  FileChartColumn,
  FolderOpen,
  History,
  Languages,
  LayoutDashboard,
  ListChecks,
  Play,
  Settings,
  SlidersHorizontal,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type { ViewId } from '../state/appStore';
import { services } from '../services';

export interface NavItem {
  view: ViewId;
  label: string;
  icon: LucideIcon;
  shortcut: string;
  section: 'workspace' | 'qa' | 'setup';
}

export const NAV_ITEMS: NavItem[] = [
  { view: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, shortcut: 'Ctrl+1', section: 'workspace' },
  { view: 'projects', label: 'Projects', icon: FolderOpen, shortcut: 'Ctrl+2', section: 'workspace' },
  { view: 'translation', label: 'Translation', icon: Languages, shortcut: 'Ctrl+3', section: 'workspace' },
  { view: 'termbases', label: 'Termbases', icon: BookMarked, shortcut: 'Ctrl+4', section: 'workspace' },
  // No shortcut of its own (Ctrl+1 … Ctrl+9 are taken): the sidebar and the command palette open it.
  { view: 'tms', label: 'Translation Memories', icon: Database, shortcut: '', section: 'workspace' },
  { view: 'config', label: 'QA Configuration', icon: SlidersHorizontal, shortcut: 'Ctrl+5', section: 'qa' },
  // No shortcut of its own: F5 starts a run; the screen also holds External files.
  { view: 'run', label: 'QA Run', icon: Play, shortcut: '', section: 'qa' },
  { view: 'results', label: 'QA Results', icon: ListChecks, shortcut: 'Ctrl+6', section: 'qa' },
  // No shortcut of its own (Ctrl+1 … Ctrl+9 are taken): the sidebar and the command palette open it.
  { view: 'history', label: 'QA History', icon: History, shortcut: '', section: 'qa' },
  { view: 'analytics', label: 'Analytics', icon: ChartLine, shortcut: '', section: 'qa' },
  { view: 'reports', label: 'Reports', icon: FileChartColumn, shortcut: 'Ctrl+7', section: 'qa' },
  { view: 'ai', label: 'AI Settings', icon: Sparkles, shortcut: 'Ctrl+8', section: 'setup' },
  { view: 'settings', label: 'Settings', icon: Settings, shortcut: 'Ctrl+9', section: 'setup' },
];

export const VIEW_TITLES: Record<ViewId, string> = {
  dashboard: 'Dashboard',
  projects: 'Projects',
  translation: 'Translation',
  termbases: 'Termbases',
  tms: 'Translation Memories',
  config: 'QA Configuration',
  run: 'QA Run',
  results: 'QA Results',
  history: 'QA History',
  analytics: 'Analytics',
  reports: 'Reports',
  ai: 'AI Settings',
  settings: 'Settings',
};

export const SHORTCUT_GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: 'Global',
    items: [
      ['Ctrl+K', 'Command palette: jump to any screen, file or action'],
      ['Ctrl+O', 'Select Trados project'],
      ['F5', 'Run QA check'],
      ['Ctrl+1–9', 'Go to Dashboard … Settings (sidebar order)'],
      // Inside Trados the sidebar is in the navigation pane, which Trados collapses.
      ...(services.platform.host === 'trados' ? [] : [['Ctrl+B', 'Collapse / expand sidebar'] as [string, string]]),
      ['?', 'Show keyboard shortcuts'],
    ],
  },
  {
    title: 'QA Results',
    items: [
      ['Ctrl+F', 'Search issues'],
      ['↑ / ↓', 'Previous / next issue'],
      ['PgUp / PgDn / Home / End', 'Jump through the list'],
      ['Enter', 'Open the issue in Translation'],
      ['C / Shift+C', 'Copy source / translation'],
    ],
  },
  {
    title: 'Translation',
    items: [
      ['Ctrl+F', 'Search issues'],
      ['↑ / ↓', 'Previous / next issue'],
      ['Enter', 'Open issue details'],
      ['R', 'Mark as reviewed'],
      ['I', 'Ignore issue'],
      ['U', 'Reopen issue'],
      ['Space', 'Select issue for bulk actions'],
      ['C / Shift+C', 'Copy source / translation'],
      ['Esc', 'Close details panel'],
    ],
  },
  {
    title: 'QA Configuration',
    items: [
      ['/', 'Search checks'],
      ['Ctrl+S', 'Save profile'],
    ],
  },
];
