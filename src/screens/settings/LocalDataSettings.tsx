import { useEffect, useMemo, useState } from 'react';
import { FileCog, FlaskConical, FolderOpen, HardDrive, LayoutTemplate, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react';
import type { DataSourceOverview } from '../../models';
import { services, setDemoMode } from '../../services';
import { formatBytes, formatDateTime, formatNumber } from '../../lib/format';
import { useAppStore } from '../../state/appStore';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badges';
import { Toggle } from '../../components/FormControls';
import { Card, DefinitionList, LanguagePair, Spinner } from '../../components/Layout';

/** Settings sections shown when the app reads real files: the local data folders, or the active Trados project. */

const inTrados = services.origin === 'trados';

const ACCESS_LABELS: Record<DataSourceOverview['access'], string> = {
  'dev-server': 'Dev server (browser preview)',
  trados: 'Trados Studio plugin',
};

function useOverview() {
  const [overview, setOverview] = useState<DataSourceOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    services.dataSource
      ?.getOverview()
      .then((o) => !cancelled && setOverview(o))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, []);
  return { overview, setOverview, error };
}

export function LocalDataSettings() {
  const { overview, setOverview, error } = useOverview();
  const rescanLocalData = useAppStore((s) => s.rescanLocalData);
  const resetDemoData = useAppStore((s) => s.resetDemoData);
  const confirm = useAppStore((s) => s.confirm);
  const toast = useAppStore((s) => s.toast);
  const languageDisplay = useAppStore((s) => s.settings.languageDisplay);
  const [rescanning, setRescanning] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const rescan = async () => {
    setRescanning(true);
    try {
      await rescanLocalData();
      const next = await services.dataSource?.getOverview();
      if (next) setOverview(next);
      toast(
        inTrados
          ? { tone: 'success', title: 'Project read again', description: 'The active Trados project and its files were read again.' }
          : { tone: 'success', title: 'Folders scanned', description: 'Projects, workbooks and templates were read again.' },
      );
    } catch (e) {
      toast({ tone: 'error', title: 'Scan failed', description: e instanceof Error ? e.message : String(e) });
    } finally {
      setRescanning(false);
    }
  };

  const templates = useMemo(() => {
    const list = overview?.templates ?? [];
    return [...list].filter((t) => showArchived || !t.archived).sort((a, b) => b.usedBy.length - a.usedBy.length || Number(a.archived) - Number(b.archived) || a.workflow.localeCompare(b.workflow) || a.name.localeCompare(b.name));
  }, [overview, showArchived]);
  const archivedCount = overview?.templates.filter((t) => t.archived).length ?? 0;
  const currentCount = (overview?.templates.length ?? 0) - archivedCount;

  return (
    <>
      <div id="settings-data">
        <Card
          title={inTrados ? 'Data source' : 'Local data'}
          icon={HardDrive}
          subtitle={
            inTrados
              ? 'QA input is the project opened in Fidelis, from the Trados Studio project list. QA opens its files read-only. Translations change only when you edit a segment, set a status or use Fix with AI.'
              : 'QA input comes from these folders. Files are opened read-only and never modified.'
          }
          actions={
            <Button variant="secondary" icon={RefreshCw} loading={rescanning} onClick={() => void rescan()}>
              {inTrados ? 'Read again' : 'Rescan folders'}
            </Button>
          }
        >
          {error ? (
            <p className="card-text tone-error-text">Could not read the data folders: {error}</p>
          ) : !overview ? (
            <div className="center-pad">
              <Spinner label="Scanning folders" />
            </div>
          ) : (
            <>
              <div className="data-folders">
                {overview.folders.map((folder) => (
                  <div key={folder.id} className="data-folder">
                    <div className="data-folder-head">
                      <FolderOpen size={15} aria-hidden />
                      <strong>{folder.label}</strong>
                      {folder.exists ? <Badge tone="success">Found</Badge> : <Badge tone="error">Missing</Badge>}
                    </div>
                    <div className="mono small muted break-all">{folder.path}</div>
                    <div className="small muted">
                      {formatNumber(folder.fileCount)} files · {formatBytes(folder.totalBytes)}
                    </div>
                  </div>
                ))}
              </div>
              <DefinitionList
                columns={3}
                items={[
                  { label: 'Trados projects (.sdlproj)', value: formatNumber(overview.reference.projects) },
                  { label: 'Source workbooks (.xlsx)', value: formatNumber(overview.reference.workbooks) },
                  { label: 'Bilingual files (.sdlxliff)', value: formatNumber(overview.reference.bilingualFiles) },
                  { label: 'Task reports', value: formatNumber(overview.reference.reports) },
                  { label: 'Project packages', value: formatNumber(overview.reference.packages) },
                  { label: 'Project templates', value: `${formatNumber(currentCount)} current · ${formatNumber(archivedCount)} archived` },
                  { label: 'File type settings', value: inTrados ? 'From the project' : formatNumber(overview.fileTypeSettings.length) },
                  { label: 'Access', value: ACCESS_LABELS[overview.access] },
                  { label: 'Last scan', value: formatDateTime(overview.scannedAt) },
                ]}
              />
              {overview.reference.skipped.length > 0 && (
                <details className="skipped-files">
                  <summary>
                    {formatNumber(overview.reference.skipped.length)} file{overview.reference.skipped.length === 1 ? '' : 's'} not used
                  </summary>
                  <ul>
                    {overview.reference.skipped.map((s) => (
                      <li key={s.name}>
                        <span className="mono small break-all">{s.name}</span> <span className="muted small">· {s.reason}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="scope-readonly">
                <ShieldCheck size={14} aria-hidden />
                <span>Each QA run fingerprints its input files (SHA-256) before and after checking, to confirm that nothing was changed.</span>
              </div>
            </>
          )}
          <div className="setting-row">
            <div>
              <div className="setting-title">Demo data</div>
              <div className="setting-desc">Shows fictional projects and QA results instead of {inTrados ? 'the Trados project' : 'the data folders'}, for demonstrations. A banner marks the app while demo data is on.</div>
            </div>
            <div className="setting-control">
              <Button
                variant="secondary"
                icon={FlaskConical}
                onClick={async () => {
                  if (await confirm({ title: 'Show demo data?', message: 'Fidelis reloads with fictional projects and results. Real project files are not read until you exit the demo.', confirmLabel: 'Show demo data' })) {
                    setDemoMode(true);
                    window.location.reload();
                  }
                }}
              >
                Show demo data
              </Button>
            </div>
          </div>
          <div className="setting-row">
            <div>
              <div className="setting-title">Reset app data</div>
              <div className="setting-desc">
                Clears QA run history, review statuses, ignore rules, saved profiles and preferences stored by Fidelis. {inTrados ? 'The Trados project and its files are not touched.' : 'Files in the data folders are not touched.'}
              </div>
            </div>
            <div className="setting-control">
              <Button
                variant="danger"
                icon={RotateCcw}
                onClick={async () => {
                  if (await confirm({ title: 'Reset app data?', message: 'Run history, review statuses, ignore rules, saved profiles and settings are cleared and the app reloads. The project files are not affected.', confirmLabel: 'Reset and reload', tone: 'danger' })) void resetDemoData();
                }}
              >
                Reset app data
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <div id="settings-templates">
        <Card
          title="Trados templates"
          icon={LayoutTemplate}
          subtitle={
            overview
              ? `${formatNumber(currentCount)} project templates ${inTrados ? 'registered in Trados Studio' : 'in Settings & Templates'}${archivedCount > 0 ? ` · ${formatNumber(archivedCount)} older versions in “_old” folders` : ''}`
              : undefined
          }
          actions={archivedCount > 0 ? <Toggle checked={showArchived} onChange={setShowArchived} label="Show older versions" size="sm" /> : undefined}
          padded={false}
        >
          {!overview ? (
            <div className="center-pad">
              <Spinner label="Reading templates" />
            </div>
          ) : (
            <div className="table-scroll templates-table">
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Template</th>
                    <th>Languages</th>
                    <th>Used by</th>
                    <th>QA settings</th>
                    <th>Translation resources</th>
                  </tr>
                </thead>
                <tbody>
                  {templates.map((t) => (
                    <tr key={t.path}>
                      <td className="template-name" title={t.path}>
                        <span className="template-title">{t.name}</span>
                        <span className="muted small">
                          {t.workflow}
                          {t.archived && ' · older version'}
                        </span>
                      </td>
                      <td className="nowrap">
                        <LanguagePair source={t.sourceLanguage} targets={t.targetLanguages} display={languageDisplay} compact />
                      </td>
                      <td className="nowrap">
                        {t.usedBy.length > 0 ? (
                          t.usedBy.map((name) => (
                            <Badge key={name} tone="accent">
                              {name}
                            </Badge>
                          ))
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="nowrap small" title={t.qa.highlights.join('\n')}>
                        {t.qa.present ? (
                          <>
                            {t.qa.enabledChecks} checks
                            {t.qa.regexRules > 0 && <span className="muted"> · {t.qa.regexRules} regex</span>}
                            {t.qa.wrongWordPairs > 0 && <span className="muted"> · {t.qa.wrongWordPairs} word pairs</span>}
                          </>
                        ) : (
                          <span className="muted">None</span>
                        )}
                      </td>
                      <td className="truncate-cell small" title={[...t.machineTranslation, ...t.translationMemories, ...t.termbases].join('\n')}>
                        {[...t.machineTranslation, ...t.translationMemories].join(', ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      {!inTrados && <div id="settings-filetypes">
        <Card title="File type settings" icon={FileCog} subtitle="Bilingual Excel settings exported from Trados: which columns hold the source, the translation and comments, and which patterns are protected as tags.">
          {!overview ? (
            <Spinner label="Reading settings" />
          ) : overview.fileTypeSettings.length === 0 ? (
            <p className="card-text muted">No .sdlftsettings files found.</p>
          ) : (
            <div className="filetype-list">
              {overview.fileTypeSettings.map((s) => (
                <details key={s.path} className="filetype-item">
                  <summary>
                    <span className="filetype-name">{s.name}</span>
                    <Badge tone="info">{s.workflow}</Badge>
                    <span className="muted small">
                      Source column {s.sourceColumn ?? '—'} · Translation {s.targetColumn ?? '—'}
                      {s.commentColumns.length > 0 && ` · Comments ${s.commentColumns.join(', ')}`} · {s.embeddedRules.length} protected patterns
                    </span>
                  </summary>
                  <div className="small muted">{s.fileType}</div>
                  <ul className="pattern-list">
                    {s.embeddedRules.map((rule, index) => (
                      <li key={index}>
                        <Badge>{rule.kind === 'tagPair' ? 'Tag pair' : 'Placeholder'}</Badge>
                        <code className="mono small break-all">{rule.pattern}</code>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
            </div>
          )}
        </Card>
      </div>}
    </>
  );
}
