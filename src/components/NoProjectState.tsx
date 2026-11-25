import { FolderOpen, FolderSearch, RefreshCw, TriangleAlert } from 'lucide-react';
import { LoadingCat } from './LoadingCat';
import { services } from '../services';
import { useAppStore } from '../state/appStore';
import { Button } from './Button';
import { EmptyState } from './Layout';

/**
 * Placeholder for screens that need a project. Inside Trados Studio it also explains a missing
 * connection or a project that could not be read, instead of showing an empty screen.
 */
export function NoProjectState({ description }: { description?: string }) {
  const hostStatus = useAppStore((s) => s.hostStatus);
  const loading = useAppStore((s) => s.projectLoading);
  const projectError = useAppStore((s) => s.projectError);
  const projectCount = useAppStore((s) => s.recentProjects.length);
  const openDialog = useAppStore((s) => s.openDialog);
  const syncWithTrados = useAppStore((s) => s.syncWithTrados);
  const inTrados = services.origin === 'trados';

  const select = (
    <Button variant="primary" icon={FolderOpen} kbd="Ctrl+O" onClick={() => openDialog('selectProject')}>
      Select Project
    </Button>
  );

  if (inTrados && (!hostStatus || loading)) {
    return <EmptyState icon={LoadingCat} title={loading ? 'Reading the project…' : 'Connecting to Trados Studio…'} description="Fidelis reads Trados projects read-only." />;
  }
  if (inTrados && hostStatus?.state === 'unavailable') {
    return (
      <EmptyState
        icon={TriangleAlert}
        title="Trados Studio is not answering"
        description={`${hostStatus.message ?? 'The Fidelis plug-in got no answer.'} No demo data is shown in its place.`}
        actions={
          <Button variant="secondary" icon={RefreshCw} onClick={() => void syncWithTrados('manual')}>
            Check again
          </Button>
        }
      />
    );
  }
  if (projectError) {
    return <EmptyState icon={TriangleAlert} title="The project could not be read" description={projectError} actions={select} />;
  }
  return (
    <EmptyState
      icon={FolderSearch}
      title="No project selected"
      description={inTrados ? `Select one of the ${projectCount} projects in Trados Studio. Every file in the project is checked in one run.` : description}
      actions={select}
    />
  );
}
