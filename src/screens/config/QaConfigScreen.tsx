import { useMemo, useRef, useState } from 'react';
import {
  ChevronsDownUp,
  ChevronsUpDown,
  CircleCheck,
  CircleSlash,
  Ellipsis,
  FolderInput,
  Lock,
  RotateCcw,
  Save,
  SaveAll,
  Undo2,
} from 'lucide-react';
import type { CustomCheckRule, QaCategoryId, QaProfile } from '../../models';
import { CHECK_CATALOG } from '../../qa/checkCatalog';
import { countEnabledChecks } from '../../qa/configuration';
import { useAppStore } from '../../state/appStore';
import { useActiveProfile, useAiActive, useConfigDirty } from '../../state/selectors';
import { useHotkeys } from '../../hooks/useHotkeys';
import { Button, IconButton } from '../../components/Button';
import { Badge } from '../../components/Badges';
import { SearchInput } from '../../components/FormControls';
import { Card, EmptyState, PageHeader } from '../../components/Layout';
import { MenuList, Popover } from '../../components/Popover';
import { CheckCategoryCard } from './CheckCategoryCard';
import { CustomRuleDialog, LoadProfileDialog, SaveProfileDialog } from './ConfigDialogs';
import { IgnoreRulesPanel, ScopePanel } from './ConfigSidePanels';
import { MarketsPanel } from './MarketsPanel';

export function QaConfigScreen() {
  const config = useAppStore((s) => s.config);
  const setAllChecksEnabled = useAppStore((s) => s.setAllChecksEnabled);
  const resetConfigToDefault = useAppStore((s) => s.resetConfigToDefault);
  const revertConfig = useAppStore((s) => s.revertConfig);
  const saveProfile = useAppStore((s) => s.saveProfile);
  const loadProfile = useAppStore((s) => s.loadProfile);
  const confirm = useAppStore((s) => s.confirm);
  const dialog = useAppStore((s) => s.dialog);
  const profile = useActiveProfile();
  const dirty = useConfigDirty();
  const aiActive = useAiActive();
  const counts = countEnabledChecks(config, aiActive);
  const searchRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<QaCategoryId>>(() => new Set<QaCategoryId>(['spacing', 'numbers', 'tags']));
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);
  const [ruleDialog, setRuleDialog] = useState<{ open: boolean; rule: CustomCheckRule | null }>({ open: false, rule: null });

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const ids = new Set<string>();
    const categories = new Set<QaCategoryId>();
    for (const category of CHECK_CATALOG) {
      const categoryHit = category.label.toLowerCase().includes(q);
      for (const check of category.checks) {
        if (categoryHit || `${check.label} ${check.description}`.toLowerCase().includes(q)) {
          ids.add(check.id);
          categories.add(category.id);
        }
      }
      if (category.id === 'custom') {
        for (const rule of config.customRules) {
          if (categoryHit || `${rule.name} ${rule.description} ${rule.targetPattern}`.toLowerCase().includes(q)) {
            ids.add(`custom.${rule.id}`);
            categories.add('custom');
          }
        }
      }
    }
    return { ids, categories };
  }, [query, config.customRules]);

  const categories = matches ? CHECK_CATALOG.filter((c) => matches.categories.has(c.id)) : CHECK_CATALOG;

  const save = () => {
    if (!profile || profile.builtIn) setSaveAsOpen(true);
    else void saveProfile();
  };

  const requestLoad = async (target: QaProfile) => {
    if (dirty && target.id !== profile?.id) {
      const ok = await confirm({ title: 'Discard unsaved changes?', message: `Your changes to “${profile?.name}” have not been saved.`, confirmLabel: 'Discard and load' });
      if (!ok) return;
    }
    loadProfile(target.id);
    setLoadOpen(false);
  };

  useHotkeys(
    {
      '/': () => searchRef.current?.focus(),
      'mod+s': save,
    },
    { enabled: dialog === null && !saveAsOpen && !loadOpen && !ruleDialog.open },
  );

  const toggleCategory = (id: QaCategoryId) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="page page-config">
      <PageHeader
        title="QA Configuration"
        subtitle="Choose exactly what the QA checker inspects. Configurations are stored as reusable QA profiles."
      />

      <div className="profile-bar card">
        <div className="profile-bar-main">
          <span className="profile-bar-label">Profile</span>
          <span className="profile-bar-name">{profile?.name ?? 'Custom configuration'}</span>
          {profile?.builtIn && <Badge icon={Lock}>Built-in</Badge>}
          {dirty && <Badge tone="warning">Unsaved changes</Badge>}
          <span className="profile-bar-desc muted">{profile?.description}</span>
        </div>
        <div className="profile-bar-actions">
          <Button variant="secondary" icon={FolderInput} onClick={() => setLoadOpen(true)}>
            Load Profile
          </Button>
          <Button variant="secondary" icon={Save} onClick={save} kbd="Ctrl+S" title={profile?.builtIn ? 'Built-in profiles are read-only: save as a new profile' : 'Save changes to this profile'}>
            Save Profile
          </Button>
          <Popover
            align="end"
            width={240}
            trigger={({ toggle }) => <IconButton icon={Ellipsis} label="More profile actions" variant="secondary" onClick={toggle} />}
          >
            {(close) => (
              <MenuList
                onClose={close}
                items={[
                  { label: 'Save as new profile…', icon: SaveAll, onSelect: () => setSaveAsOpen(true) },
                  { label: 'Revert unsaved changes', icon: Undo2, onSelect: revertConfig, disabled: !dirty },
                ]}
              />
            )}
          </Popover>
        </div>
      </div>

      <div className="config-layout">
        <div className="config-main">
          <div className="config-toolbar">
            <SearchInput ref={searchRef} value={query} onChange={setQuery} placeholder="Search checks" kbd="/" className="config-search" />
            <span className="config-count">
              <strong className="num">{counts.enabled}</strong> of <span className="num">{counts.total}</span> checks enabled
              {counts.enabled !== counts.runnable && <span className="muted"> · {counts.runnable} will run</span>}
            </span>
            <span className="toolbar-spacer" />
            <Button variant="ghost" size="sm" icon={CircleCheck} onClick={() => setAllChecksEnabled(true)}>
              Select All
            </Button>
            <Button variant="ghost" size="sm" icon={CircleSlash} onClick={() => setAllChecksEnabled(false)}>
              Clear All
            </Button>
            <Button
              variant="ghost"
              size="sm"
              icon={RotateCcw}
              onClick={async () => {
                if (await confirm({ title: 'Reset to default?', message: 'All checks, severities, options, scope and custom checks return to the factory defaults. The saved profile is not changed until you save.', confirmLabel: 'Reset' })) resetConfigToDefault();
              }}
            >
              Reset to Default
            </Button>
            <IconButton
              icon={expanded.size === CHECK_CATALOG.length ? ChevronsDownUp : ChevronsUpDown}
              label={expanded.size === CHECK_CATALOG.length ? 'Collapse all' : 'Expand all'}
              onClick={() => setExpanded(expanded.size === CHECK_CATALOG.length ? new Set() : new Set(CHECK_CATALOG.map((c) => c.id)))}
            />
          </div>

          {categories.length === 0 ? (
            <Card>
              <EmptyState compact title={`No checks match “${query}”`} description="Try another word, e.g. “tag”, “number” or “space”." />
            </Card>
          ) : (
            <div className="category-list">
              {categories.map((category) => (
                <CheckCategoryCard
                  key={category.id}
                  category={category}
                  expanded={matches ? true : expanded.has(category.id)}
                  onToggleExpanded={() => toggleCategory(category.id)}
                  visibleCheckIds={matches?.ids}
                  onEditRule={(rule) => setRuleDialog({ open: true, rule })}
                  onAddRule={() => setRuleDialog({ open: true, rule: null })}
                />
              ))}
            </div>
          )}
        </div>

        <aside className="config-side">
          <ScopePanel />
          <MarketsPanel />
          <IgnoreRulesPanel />
        </aside>
      </div>

      <SaveProfileDialog open={saveAsOpen} onClose={() => setSaveAsOpen(false)} initialName={profile && !profile.builtIn ? `${profile.name} (copy)` : ''} />
      <LoadProfileDialog open={loadOpen} onClose={() => setLoadOpen(false)} onLoad={(p) => void requestLoad(p)} />
      <CustomRuleDialog open={ruleDialog.open} rule={ruleDialog.rule} onClose={() => setRuleDialog({ open: false, rule: null })} />
    </div>
  );
}
