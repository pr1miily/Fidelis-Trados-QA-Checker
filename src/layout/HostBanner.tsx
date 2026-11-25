import { FlaskConical, PencilLine, RefreshCw, TriangleAlert } from 'lucide-react';
import { demoReason, services, setDemoMode } from '../services';
import { formatTime } from '../lib/format';
import { useAppStore } from '../state/appStore';
import { Button } from '../components/Button';

/**
 * One line above the screens for states that change what the user is looking at:
 * demo data, Trados not answering, files with unsaved changes in the Trados Editor.
 */
export function HostBanner() {
  const hostStatus = useAppStore((s) => s.hostStatus);
  const project = useAppStore((s) => s.project);
  const syncWithTrados = useAppStore((s) => s.syncWithTrados);

  if (demoReason) {
    return (
      <div className="host-banner is-demo" role="status">
        <FlaskConical size={15} aria-hidden />
        <span className="host-banner-text">
          <strong>Demo data.</strong>{' '}
          {demoReason === 'requested'
            ? 'Projects, files and QA results are fictional. Nothing is read from Trados or from disk.'
            : 'This preview has no access to project files, so it shows fictional projects and results.'}
        </span>
        {demoReason === 'requested' && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setDemoMode(false);
              window.location.reload();
            }}
          >
            Exit demo
          </Button>
        )}
      </div>
    );
  }

  if (hostStatus?.state === 'unavailable') {
    return (
      <div className="host-banner is-error" role="alert">
        <TriangleAlert size={15} aria-hidden />
        <span className="host-banner-text">
          <strong>Trados Studio is not answering.</strong>{' '}
          {hostStatus.lastSyncAt ? `Showing the last state loaded at ${formatTime(hostStatus.lastSyncAt)}, not live data.` : 'Nothing was loaded from Trados yet.'} QA runs and edits are disabled until Trados answers
          again. <span className="muted">{hostStatus.message}</span>
        </span>
        <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => void syncWithTrados('manual')}>
          Check again
        </Button>
      </div>
    );
  }

  const unsaved = services.origin === 'trados' ? (project?.files.filter((f) => f.editorState === 'unsaved') ?? []) : [];
  if (unsaved.length > 0) {
    return (
      <div className="host-banner is-warning" role="status">
        <PencilLine size={15} aria-hidden />
        <span className="host-banner-text" title={unsaved.map((f) => f.name).join('\n')}>
          <strong>
            {unsaved.length === 1 ? `${unsaved[0].name} has` : `${unsaved.length} files have`} unsaved changes in the Trados Editor.
          </strong>{' '}
          QA checks the saved files: save in Trados to include your latest edits.
        </span>
        <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => void syncWithTrados('manual')}>
          Refresh
        </Button>
      </div>
    );
  }
  return null;
}
