import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CornerDownLeft,
  FileText,
  FolderOpen,
  Keyboard,
  Palette,
  PanelLeftClose,
  Play,
  Search,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { cx } from '../lib/cx';
import { categoryLabel } from '../qa/checkCatalog';
import { useAppStore } from '../state/appStore';
import { useCurrentRun } from '../state/selectors';
import { CATEGORY_ICONS } from '../ui/categoryIcons';
import { NAV_ITEMS } from '../ui/navigation';
import { THEMES } from '../ui/themes';
import { Kbd } from '../components/Kbd';
import { splitFileName } from '../components/FileName';

interface Command {
  id: string;
  group: string;
  label: string;
  hint?: string;
  keywords?: string;
  icon: LucideIcon;
  shortcut?: string;
  run: () => void;
}

export function CommandPalette({ onToggleSidebar }: { onToggleSidebar?: () => void }) {
  const open = useAppStore((s) => s.dialog === 'commandPalette');
  const close = useAppStore((s) => s.closeDialog);
  const navigate = useAppStore((s) => s.navigate);
  const openDialog = useAppStore((s) => s.openDialog);
  const startRun = useAppStore((s) => s.startRun);
  const recent = useAppStore((s) => s.recentProjects);
  const project = useAppStore((s) => s.project);
  const profiles = useAppStore((s) => s.profiles);
  const loadProfile = useAppStore((s) => s.loadProfile);
  const openProject = useAppStore((s) => s.openProject);
  const showIssues = useAppStore((s) => s.showIssues);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const run = useCurrentRun();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      { id: 'run', group: 'Actions', label: 'Run QA check', icon: Play, shortcut: 'F5', run: () => void startRun(), keywords: 'start check scan' },
      { id: 'select', group: 'Actions', label: 'Select Trados project…', icon: FolderOpen, shortcut: 'Ctrl+O', run: () => openDialog('selectProject'), keywords: 'open sdlproj' },
      ...(onToggleSidebar ? [{ id: 'sidebar', group: 'Actions', label: 'Collapse / expand sidebar', icon: PanelLeftClose, shortcut: 'Ctrl+B', run: onToggleSidebar }] : []),
      { id: 'shortcuts', group: 'Actions', label: 'Show keyboard shortcuts', icon: Keyboard, shortcut: '?', run: () => openDialog('shortcuts') },
      ...NAV_ITEMS.map((item) => ({ id: `nav-${item.view}`, group: 'Go to', label: item.label, icon: item.icon, shortcut: item.shortcut, run: () => navigate(item.view) })),
      ...profiles.map((p) => ({ id: `profile-${p.id}`, group: 'QA profiles', label: `Load profile: ${p.name}`, icon: SlidersHorizontal, run: () => loadProfile(p.id), keywords: p.description })),
      ...THEMES.map((t) => ({ id: `theme-${t.id}`, group: 'Themes', label: `Theme: ${t.label}`, icon: Palette, run: () => void updateSettings({ theme: t.id }), keywords: `${t.mode} color appearance` })),
      ...recent
        .filter((p) => p.id !== project?.id)
        .map((p) => ({ id: `project-${p.id}`, group: 'Recent projects', label: `Open project: ${p.name}`, hint: p.projectFilePath, icon: FolderOpen, run: () => void openProject(p.projectFilePath) })),
    ];
    if (run) {
      const categories = Object.keys(run.summary.byCategory) as (keyof typeof run.summary.byCategory)[];
      list.push(
        ...categories.map((id) => ({
          id: `cat-${id}`,
          group: 'Show issues by category',
          label: `Show ${categoryLabel(id)} issues`,
          hint: `${run.summary.byCategory[id] ?? 0} issues`,
          icon: CATEGORY_ICONS[id],
          run: () => showIssues({ categories: [id] }),
        })),
        ...run.files.map((f) => ({
          id: `file-${f.fileId}`,
          group: 'Show issues in file',
          label: splitFileName(f.fileName).head,
          hint: `${f.issues} issues · ${f.fileName}`,
          keywords: f.fileName,
          icon: FileText,
          run: () => showIssues({ fileIds: [f.fileId] }),
        })),
      );
    }
    return list;
  }, [startRun, openDialog, onToggleSidebar, navigate, profiles, loadProfile, updateSettings, recent, project, openProject, run, showIssues]);

  const filtered = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const result = words.length
      ? commands.filter((c) => {
          const text = `${c.label} ${c.keywords ?? ''} ${c.group}`.toLowerCase();
          return words.every((w) => text.includes(w));
        })
      : commands.filter((c) => !c.group.startsWith('Show issues in file'));
    return result.slice(0, 60);
  }, [commands, query]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const execute = (command: Command | undefined) => {
    if (!command) return;
    close();
    command.run();
  };

  let lastGroup = '';
  return createPortal(
    <div className="modal-overlay palette-overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-search">
          <Search size={16} aria-hidden />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type a command, screen, project or file name…"
            aria-label="Command"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                execute(filtered[active]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                close();
              }
            }}
          />
          <Kbd>Esc</Kbd>
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {filtered.length === 0 && <div className="palette-empty">No matching commands</div>}
          {filtered.map((command, index) => {
            const header = command.group !== lastGroup ? command.group : null;
            lastGroup = command.group;
            return (
              <div key={command.id}>
                {header && <div className="palette-group">{header}</div>}
                <button
                  type="button"
                  role="option"
                  aria-selected={index === active}
                  data-index={index}
                  className={cx('palette-item', index === active && 'is-active')}
                  onMouseMove={() => setActive(index)}
                  onClick={() => execute(command)}
                >
                  <command.icon size={15} aria-hidden />
                  <span className="palette-label">{command.label}</span>
                  {command.hint ? <span className="palette-hint">{command.hint}</span> : <span className="palette-spacer" />}
                  {command.shortcut && <Kbd>{command.shortcut}</Kbd>}
                  {index === active && <CornerDownLeft size={13} className="palette-enter" aria-hidden />}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
