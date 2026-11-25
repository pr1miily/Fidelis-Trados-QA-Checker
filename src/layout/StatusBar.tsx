import { CircleDot, Keyboard, MonitorCog, ShieldCheck } from 'lucide-react';
import { services } from '../services';
import { cx } from '../lib/cx';
import { formatNumber, formatRelativeDay } from '../lib/format';
import { useAppStore } from '../state/appStore';
import { useCurrentRun } from '../state/selectors';

function DataSourceItem() {
  const hostStatus = useAppStore((s) => s.hostStatus);
  if (services.mode === 'mock') {
    return (
      <span className="status-item status-mock" title="Demo data: fictional projects and results. No Trados files are read and no AI requests are made.">
        <CircleDot size={11} aria-hidden />
        Demo data (fictional)
      </span>
    );
  }
  if (services.origin === 'trados') {
    const state = hostStatus?.state;
    const label =
      state === 'ready' ? 'Trados Studio · connected' : state === 'unavailable' ? 'Trados Studio · not answering' : 'Trados Studio · connecting…';
    return (
      <span
        className={cx('status-item status-trados', state === 'unavailable' ? 'is-error' : state !== 'ready' && 'is-idle')}
        title={state === 'unavailable' ? hostStatus?.message : 'QA reads the projects of Trados Studio read-only. Translations change only when you edit a segment, set a status or use Fix with AI.'}
      >
        <CircleDot size={11} aria-hidden />
        {label}
      </span>
    );
  }
  return (
    <span className="status-item status-live" title="Projects, workbooks and settings are read from the local “Reference Files” and “Settings & Templates” folders, read-only.">
      <CircleDot size={11} aria-hidden />
      Local data · Reference Files
    </span>
  );
}

export function StatusBar() {
  const project = useAppStore((s) => s.project);
  const openDialog = useAppStore((s) => s.openDialog);
  const run = useCurrentRun();
  return (
    <footer className="statusbar">
      <DataSourceItem />
      {services.platform.host === 'trados' && (
        <span className="status-item" title="Running inside Trados Studio 2024">
          <MonitorCog size={12} aria-hidden />
          Trados Studio plugin
        </span>
      )}
      <span className="status-item" title="QA runs open files read-only and check (SHA-256) that they are unchanged afterwards. Translations change only when you edit a segment, set a status or use Fix with AI.">
        <ShieldCheck size={12} aria-hidden />
        QA read-only
      </span>
      {project && (
        <span className="status-item status-path" title={project.projectFilePath}>
          {project.projectFilePath}
        </span>
      )}
      <span className="status-spacer" />
      {run && (
        <span className="status-item">
          Run #{run.number} · {formatRelativeDay(run.completedAt)} · {formatNumber(run.summary.totalIssues)} issues
        </span>
      )}
      <button type="button" className="status-item status-btn" onClick={() => openDialog('shortcuts')}>
        <Keyboard size={12} aria-hidden />
        Shortcuts <kbd className="kbd kbd-mini">?</kbd>
      </button>
    </footer>
  );
}
