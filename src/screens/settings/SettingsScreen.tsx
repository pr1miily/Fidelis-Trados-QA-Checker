import { useEffect, useState } from 'react';
import { Symbols } from '../../components/Symbols';
import { BriefcaseBusiness, Database, FileChartColumn, FileCog, FolderGit2, Globe, HardDrive, History, Info, Keyboard, LayoutTemplate, ListChecks, Palette, RotateCcw, ScrollText, Settings, ShieldCheck, Trash } from 'lucide-react';
import type { AppSettings, MockRunSpeed, ReportFormat } from '../../models';
import { APP_NAME, APP_TAGLINE, APP_VERSION } from '../../config/app';
import { demoReason, services, setDemoMode } from '../../services';
import type { HostInfo } from '../../services/types';
import { cx } from '../../lib/cx';
import { useAppStore } from '../../state/appStore';
import { PROJECT_PROFILE_ID, isTradosProfileId } from '../../qa/builtInProfiles';
import { runsToRemove } from '../../qa/history';
import { SHORTCUT_GROUPS } from '../../ui/navigation';
import { THEMES } from '../../ui/themes';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badges';
import { Field, SegmentedControl, Select, TextInput, Toggle } from '../../components/FormControls';
import { Kbd } from '../../components/Kbd';
import { Card, PageHeader } from '../../components/Layout';
import { DiagnosticsSettings } from './DiagnosticsSettings';
import { LegalSettings } from './LegalSettings';
import { LocalDataSettings } from './LocalDataSettings';

function SettingRow({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="setting-row">
      <div>
        <div className="setting-title">{title}</div>
        {description && <div className="setting-desc">{description}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </div>
  );
}

const live = services.mode === 'live';
const inTrados = services.origin === 'trados';

const SECTIONS = [
  { id: 'general', label: 'General', icon: Settings },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'results', label: 'Results & review', icon: ListChecks },
  { id: 'history', label: 'QA history', icon: History },
  { id: 'reports', label: 'Reports', icon: FileChartColumn },
  ...(live
    ? [
        { id: 'data', label: inTrados ? 'Data source' : 'Local data', icon: HardDrive },
        { id: 'templates', label: 'Trados templates', icon: LayoutTemplate },
        // Inside Trados the project's own file type settings are used; there are no exported settings files.
        ...(inTrados ? [] : [{ id: 'filetypes', label: 'File type settings', icon: FileCog }]),
      ]
    : []),
  { id: 'shortcuts', label: 'Keyboard shortcuts', icon: Keyboard },
  ...(live ? [] : [{ id: 'demo', label: 'Demo data', icon: Database }]),
  { id: 'diagnostics', label: 'Diagnostics & Logs', icon: ScrollText },
  { id: 'about', label: 'About', icon: Info },
];

const SERVICES_LABEL = services.mode === 'mock' ? 'Demo data (fictional)' : inTrados ? `Active Trados project · ${services.engine.name}` : `Local test data · ${services.engine.name}`;

export function SettingsScreen() {
  const settings = useAppStore((s) => s.settings);
  const profiles = useAppStore((s) => s.profiles);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const resetDemoData = useAppStore((s) => s.resetDemoData);
  const confirm = useAppStore((s) => s.confirm);
  const toast = useAppStore((s) => s.toast);
  const [folder, setFolder] = useState(settings.defaultReportFolder);
  const runs = useAppStore((s) => s.runs);
  const currentRunId = useAppStore((s) => s.currentRunId);
  const pruneHistory = useAppStore((s) => s.pruneHistory);
  const [cleaning, setCleaning] = useState(false);
  // What Clean up now would remove with the settings as they are.
  const removable = runsToRemove(runs, settings.historyKeepRuns, settings.historyKeepDays, new Date(), new Set(currentRunId ? [currentRunId] : []));
  const cleanUp = async () => {
    const ok = await confirm({
      title: `Remove ${removable.length} QA run${removable.length === 1 ? '' : 's'}?`,
      message: 'They are removed from QA History, QA Results and Reports for good, with their findings and review statuses. Each project keeps its latest run; translation files and projects are not affected.',
      confirmLabel: 'Remove runs',
      tone: 'danger',
    });
    if (!ok) return;
    setCleaning(true);
    try {
      const removed = await pruneHistory();
      toast({ tone: 'success', title: `${removed} QA run${removed === 1 ? '' : 's'} removed` });
    } finally {
      setCleaning(false);
    }
  };
  const falsePositives = useAppStore((s) => s.falsePositives);
  const clearFalsePositives = useAppStore((s) => s.clearFalsePositives);
  const clearFeedback = async () => {
    const ok = await confirm({
      title: `Remove ${falsePositives.length} false-positive mark${falsePositives.length === 1 ? '' : 's'}?`,
      message: 'Later QA runs report these findings again. Findings already ignored stay ignored; QA rules are not affected.',
      confirmLabel: 'Remove marks',
      tone: 'danger',
    });
    if (ok) clearFalsePositives();
  };
  const [hostInfo, setHostInfo] = useState<HostInfo | null>(null);

  useEffect(() => {
    void services.platform.getHostInfo().then(setHostInfo);
  }, []);

  const update = (patch: Partial<AppSettings>) => {
    void updateSettings(patch).then(() => toast({ tone: 'success', title: 'Setting saved' }));
  };

  return (
    <div className="page page-settings">
      <PageHeader title="Settings" subtitle="Application preferences. Changes are saved automatically." />
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((section) => (
            <a key={section.id} href={`#settings-${section.id}`} className="settings-nav-item" onClick={(e) => {
              e.preventDefault();
              document.getElementById(`settings-${section.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}>
              <section.icon size={15} aria-hidden /> {section.label}
            </a>
          ))}
        </nav>
        <div className="settings-content">
          <div id="settings-general">
            <Card title="General" icon={Settings}>
              <SettingRow title="Open the last project on startup" description="Restores the project and the last viewed QA run.">
                <Toggle checked={settings.openLastProjectOnStartup} onChange={(v) => update({ openLastProjectOnStartup: v })} ariaLabel="Open the last project on startup" />
              </SettingRow>
              <SettingRow title="Default QA profile" description="Applied to the open project at once and to every project opened. “Project's Trados QA settings” uses the QA settings stored in each Trados project (Default when it has none).">
                <Select
                  value={isTradosProfileId(settings.defaultProfileId) ? PROJECT_PROFILE_ID : settings.defaultProfileId}
                  onChange={(defaultProfileId) => update({ defaultProfileId })}
                  aria-label="Default QA profile"
                  options={[{ value: PROJECT_PROFILE_ID, label: "Project's Trados QA settings" }, ...profiles.filter((p) => !isTradosProfileId(p.id)).map((p) => ({ value: p.id, label: p.name }))]}
                />
              </SettingRow>
              <SettingRow title="Language display" description="How languages are shown in lists and headers.">
                <SegmentedControl<AppSettings['languageDisplay']>
                  value={settings.languageDisplay}
                  onChange={(languageDisplay) => update({ languageDisplay })}
                  size="sm"
                  options={[
                    { value: 'code', label: 'Codes (fr-FR)' },
                    { value: 'name', label: 'Names (French)' },
                  ]}
                />
              </SettingRow>
              {!inTrados && <SettingRow title="Collapse the sidebar" description="Icons only. Also toggled with Ctrl+B; collapses automatically on narrow windows.">
                <Toggle checked={settings.sidebarCollapsed} onChange={(v) => update({ sidebarCollapsed: v })} ariaLabel="Collapse the sidebar" />
              </SettingRow>}
            </Card>
          </div>

          <div id="settings-appearance">
            <Card title="Appearance" icon={Palette}>
              <div className="theme-grid" role="radiogroup" aria-label="Theme">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={settings.theme === t.id}
                    className={cx('theme-option', settings.theme === t.id && 'is-selected')}
                    onClick={() => update({ theme: t.id })}
                  >
                    {/* data-theme gives the preview that theme's colors */}
                    <span className="theme-preview" data-theme={t.id} aria-hidden>
                      <span className="theme-preview-side" />
                      <span className="theme-preview-main">
                        <span className="theme-preview-line" />
                        <span className="theme-preview-line is-short" />
                        <span className="theme-preview-accent" />
                      </span>
                    </span>
                    <span className="theme-name">{t.label}</span>
                  </button>
                ))}
              </div>
            </Card>
          </div>

          <div id="settings-results">
            <Card title="Results & review" icon={ListChecks}>
              <SettingRow title="Table density" description="Compact uses shorter rows and hides the check name under each issue. Text is never cut off.">
                <SegmentedControl<AppSettings['tableDensity']>
                  value={settings.tableDensity}
                  onChange={(tableDensity) => update({ tableDensity })}
                  size="sm"
                  options={[
                    { value: 'comfortable', label: 'Comfortable' },
                    { value: 'compact', label: 'Compact' },
                  ]}
                />
              </SettingRow>
              <SettingRow title="Move to the next issue after review" description="After Mark as reviewed (R) or Ignore (I), select the next issue automatically.">
                <Toggle checked={settings.autoAdvanceAfterReview} onChange={(v) => update({ autoAdvanceAfterReview: v })} ariaLabel="Move to the next issue after review" />
              </SettingRow>
              <SettingRow title="Confirm before ignoring issues">
                <Toggle checked={settings.confirmBeforeIgnore} onChange={(v) => update({ confirmBeforeIgnore: v })} ariaLabel="Confirm before ignoring issues" />
              </SettingRow>
              <SettingRow title="Always show whitespace" description={<Symbols>Show spaces (·) and no-break spaces (°) in all segments, not only in highlighted issues.</Symbols>}>
                <Toggle checked={settings.showWhitespace} onChange={(v) => update({ showWhitespace: v })} ariaLabel="Always show whitespace" />
              </SettingRow>
              <SettingRow title="Translation memory lookup" description="Translation screen: matches for the selected segment from the project's TMs (Trados only, read-only). Each segment is one search in each TM.">
                <Toggle checked={settings.tmLookup} onChange={(v) => update({ tmLookup: v })} ariaLabel="Translation memory lookup" />
              </SettingRow>
              <SettingRow title="Termbase lookup" description="Translation screen: terms of the selected segment from the project's termbases, with definitions and status (Trados only, read-only).">
                <Toggle checked={settings.termLookup} onChange={(v) => update({ termLookup: v })} ariaLabel="Termbase lookup" />
              </SettingRow>
            </Card>
          </div>

          <div id="settings-history">
            <Card title="QA history" icon={History}>
              <SettingRow title="Runs kept per project" description={`QA History compares runs, so earlier runs are kept: ${runs.length} run${runs.length === 1 ? '' : 's'} of ${new Set(runs.map((r) => r.projectId)).size} project${new Set(runs.map((r) => r.projectId)).size === 1 ? '' : 's'} on this computer now. The newest are kept; older ones are removed after the next QA run. Up to 500 runs in all.`}>
                <Select<string>
                  value={String(settings.historyKeepRuns)}
                  onChange={(v) => update({ historyKeepRuns: Number(v) })}
                  aria-label="Runs kept per project"
                  options={[10, 25, 50, 100, 200, 0].map((n) => ({ value: String(n), label: n === 0 ? 'All (up to 500 in all)' : `Newest ${n}` }))}
                />
              </SettingRow>
              <SettingRow title="Remove runs older than" description="Each project keeps its latest run, however old.">
                <Select<string>
                  value={String(settings.historyKeepDays)}
                  onChange={(v) => update({ historyKeepDays: Number(v) })}
                  aria-label="Remove runs older than"
                  options={[0, 30, 90, 180, 365].map((n) => ({ value: String(n), label: n === 0 ? 'Never' : `${n} days` }))}
                />
              </SettingRow>
              <SettingRow title="Clean up now" description={removable.length ? `${removable.length} run${removable.length === 1 ? '' : 's'} beyond these settings, with their findings and review statuses.` : 'Every run is within these settings.'}>
                <Button variant="secondary" size="sm" icon={Trash} onClick={() => void cleanUp()} disabled={removable.length === 0} loading={cleaning}>
                  Remove {removable.length || ''} run{removable.length === 1 ? '' : 's'}
                </Button>
              </SettingRow>
              <SettingRow
                title="False-positive feedback"
                description={`Findings marked as not an error, with your notes: ${falsePositives.length} on this computer. Later runs ignore the same finding again while the segment and the message stay the same. QA rules never change because of them.`}
              >
                <div className="inline-fields">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={falsePositives.length === 0}
                    onClick={() => services.platform.downloadFile(`fidelis-false-positives-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(falsePositives, null, 2), 'application/json')}
                  >
                    Export
                  </Button>
                  <Button variant="ghost" size="sm" icon={Trash} disabled={falsePositives.length === 0} onClick={() => void clearFeedback()}>
                    Clear
                  </Button>
                </div>
              </SettingRow>
            </Card>
          </div>

          <div id="settings-reports">
            <Card title="Reports" icon={FileChartColumn}>
              <SettingRow title="Default report format">
                <Select<ReportFormat>
                  value={settings.defaultReportFormat}
                  onChange={(defaultReportFormat) => update({ defaultReportFormat })}
                  aria-label="Default report format"
                  options={[
                    { value: 'xlsx', label: 'Excel (.xlsx)' },
                    { value: 'csv', label: 'CSV (.csv)' },
                    { value: 'html', label: 'HTML (.html)' },
                    { value: 'pdf', label: 'PDF (.pdf)' },
                  ]}
                />
              </SettingRow>
              <Field label="Default output folder" help="Reports are always written outside the Trados project folder structure you choose here; project files are never touched.">
                <div className="inline-fields">
                  <TextInput value={folder} onChange={(e) => setFolder(e.target.value)} className="grow mono-input" />
                  <Button variant="secondary" disabled={folder === settings.defaultReportFolder || !folder.trim()} onClick={() => update({ defaultReportFolder: folder.trim() })}>
                    Save folder
                  </Button>
                </div>
              </Field>
            </Card>
          </div>

          {live && <LocalDataSettings />}

          <div id="settings-shortcuts">
            <Card title="Keyboard shortcuts" icon={Keyboard}>
              <div className="shortcut-groups is-inline">
                {SHORTCUT_GROUPS.map((group) => (
                  <section key={group.title} className="shortcut-group">
                    <h3>{group.title}</h3>
                    <dl>
                      {group.items.map(([keys, label]) => (
                        <div key={keys} className="shortcut-row">
                          <dt>
                            {keys.split(' / ').map((k, i) => (
                              <span key={k}>
                                {i > 0 && <span className="muted"> / </span>}
                                <Kbd>{k}</Kbd>
                              </span>
                            ))}
                          </dt>
                          <dd>{label}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ))}
              </div>
            </Card>
          </div>

          {!live && <div id="settings-demo">
            <Card
              title="Demo data"
              icon={Database}
              actions={
                demoReason === 'requested' ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDemoMode(false);
                      window.location.reload();
                    }}
                  >
                    Exit demo
                  </Button>
                ) : (
                  <Badge tone="warning">No data source</Badge>
                )
              }
            >
              <p className="card-text">
                {demoReason === 'requested'
                  ? 'Demo data is switched on: projects, QA findings, reports and AI responses are fictional, and nothing is read from Trados Studio or from disk. Exit demo to return to real project data.'
                  : 'This preview has no access to project files, so it runs on demo data: projects, QA findings, reports and AI responses are fictional. Inside Trados Studio, Fidelis reads real project files.'}
              </p>
              <SettingRow title="Simulated QA run speed" description="How long a mock QA run takes.">
                <SegmentedControl<MockRunSpeed>
                  value={settings.mockRunSpeed}
                  onChange={(mockRunSpeed) => update({ mockRunSpeed })}
                  size="sm"
                  options={[
                    { value: 'fast', label: 'Fast (~6 s)' },
                    { value: 'realistic', label: 'Realistic (~15 s)' },
                    { value: 'slow', label: 'Slow (~30 s)' },
                  ]}
                />
              </SettingRow>
              <SettingRow title="Reset demo data" description="Restores the demo projects, run history, profiles, ignore rules and settings.">
                <Button
                  variant="danger"
                  icon={RotateCcw}
                  onClick={async () => {
                    if (await confirm({ title: 'Reset all demo data?', message: 'Saved profiles, review statuses, ignore rules, reports and settings are cleared and the app reloads.', confirmLabel: 'Reset and reload', tone: 'danger' })) void resetDemoData();
                  }}
                >
                  Reset demo data
                </Button>
              </SettingRow>
            </Card>
          </div>}

          <DiagnosticsSettings />

          <div id="settings-about">
            <Card title="About" icon={Info}>
              <dl className="deflist deflist-2 compact">
                <div className="deflist-row">
                  <dt>Application</dt>
                  <dd>
                    {APP_NAME} v{hostInfo?.version ?? APP_VERSION} <span className="muted">· {APP_TAGLINE}</span>
                  </dd>
                </div>
                <div className="deflist-row">
                  <dt>Target</dt>
                  <dd>Trados Studio 2024 projects (.sdlproj, .sdlxliff)</dd>
                </div>
                <div className="deflist-row">
                  <dt>Runtime</dt>
                  <dd>
                    {hostInfo?.label ?? '—'}
                    {hostInfo?.details && <span className="muted"> · {hostInfo.details}</span>}
                  </dd>
                </div>
                <div className="deflist-row">
                  <dt>Services</dt>
                  <dd>{SERVICES_LABEL}</dd>
                </div>
              </dl>
              <div className="scope-readonly">
                <ShieldCheck size={14} aria-hidden />
                <span>QA is read-only by design: project and bilingual files are opened for reading only. Translations change only when you edit a segment, set a status or use Fix with AI. A file open in the Trados Editor changes in the open document (saved by Trados); any other file is written directly, checked first and backed up.</span>
              </div>
              <div className="about-dev">
                <img className="about-avatar" src={`${import.meta.env.BASE_URL}icon.png`} alt="" width={56} height={56} />
                <div className="about-dev-text">
                  <div className="about-name">Ed Martell R.</div>
                  <div className="about-role">Creator &amp; Developer</div>
                </div>
                <div className="about-links">
                  {/* Inside Trados, the plug-in opens these in the default browser. */}
                  <a className="btn btn-secondary btn-sm" href="https://edmartell-portfolio.vercel.app/" target="_blank" rel="noreferrer">
                    <Globe size={14} aria-hidden /> Portfolio
                  </a>
                  <a className="btn btn-secondary btn-sm" href="https://www.linkedin.com/in/ed-martell-regala-726306180" target="_blank" rel="noreferrer">
                    <BriefcaseBusiness size={14} aria-hidden /> LinkedIn
                  </a>
                  <a className="btn btn-secondary btn-sm" href="https://github.com/pr1miily" target="_blank" rel="noreferrer">
                    <FolderGit2 size={14} aria-hidden /> GitHub
                  </a>
                </div>
              </div>
            </Card>
            <LegalSettings />
          </div>
        </div>
      </div>
    </div>
  );
}
