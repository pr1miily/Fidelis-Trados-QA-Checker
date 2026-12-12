import type { TradosProject } from '../../models';
import { stripTags } from '../../lib/segmentText';
import { poolFor } from './data/segmentPools';
import type { IgnoreRule, QaIssue, QaProfile, QaRun, ReportRecord } from '../../models';
import { hashString } from '../../lib/ids';
import { createBuiltInProfiles, DEFAULT_PROFILE_ID } from '../../qa/builtInProfiles';
import { createDefaultConfiguration } from '../../qa/configuration';
import { DEFAULT_REPORT_OPTIONS, estimateReportSize } from '../../qa/reportFormatters';
import type { AppServices, IssuePatch, PlatformService } from '../types';
import { EXAMPLE_CUSTOM_RULES } from './data/exampleRules';
import { generateIssues } from './data/issueGenerator';
import { PROJECT_SPECS, buildProject } from './data/projectCatalog';
import { MockAiService } from './mockAiService';
import { MockProjectService } from './mockProjectService';
import { MOCK_ENGINE_VERSION, MockQaEngine, type MockRunRecipe } from './mockQaEngine';
import { MockIgnoreRuleService, MockProfileService } from './mockProfileService';
import { MockReportService } from './mockReportService';
import { MockResultsRepository } from './mockResultsRepository';
import { MockSettingsService } from './mockSettingsService';
import { createRng } from './rng';
import { applyIgnoreRules, summarizeRun } from '../../qa/runSummary';
import { storage } from './storage';
import { createMockDocuments } from './mockDocumentService';

/** Bump to reset everyone's local demo data after incompatible mock changes. */
const SEED_VERSION = 5; // 5: invented demo file names (no names copied from client tasks)
const HOUR = 3_600_000;

export function createMockServices(platform: PlatformService): AppServices {
  const freshInstall = storage.read<number>('seedVersion', 0) !== SEED_VERSION;
  if (freshInstall) {
    const now = Date.now();
    storage.clearAll();
    storage.write('seedTime', now);
    MockProjectService.seedRecent(now);
  }
  const seedTime = storage.read<number>('seedTime', Date.now());

  const settings = new MockSettingsService();
  const projects = new MockProjectService(seedTime);
  const profiles = new MockProfileService();
  const ignoreRules = new MockIgnoreRuleService();

  const regenerate = (run: QaRun): QaIssue[] => {
    const recipe = run.engineMeta?.recipe as MockRunRecipe | undefined;
    if (!recipe || recipe.version !== MOCK_ENGINE_VERSION) return [];
    const project = projects.resolveProject(run.projectId, run.projectFilePath);
    const issues = generateIssues({
      runId: run.id,
      project,
      configuration: recipe.configuration,
      aiEnabled: recipe.aiEnabled,
      seed: recipe.seed,
      intensity: recipe.intensity,
    });
    return applyIgnoreRules(issues, recipe.ignoreRules, project.id);
  };

  const results = new MockResultsRepository(regenerate);
  const engine = new MockQaEngine({
    getSpeed: () => settings.current().mockRunSpeed,
    nextRunNumber: (projectId) =>
      results.allRuns().filter((r) => r.projectId === projectId).reduce((max, r) => Math.max(max, r.number), 0) + 1,
  });
  const ai = new MockAiService();
  const reports = new MockReportService(results, platform);

  if (freshInstall) {
    seedDemoData({ seedTime, profiles, ignoreRules, results, reports, settings });
    storage.write('seedVersion', SEED_VERSION);
  }

  const documents = createMockDocuments(results);

  return { mode: 'mock', origin: 'demo', projects, engine, documents, results, profiles, ignoreRules, ai, reports, settings, platform, lookups: createMockLookups(documents) };
}

// ---------------------------------------------------------------------------
// Demo data: run history, a user profile, ignore rules and generated reports.

interface SeedContext {
  seedTime: number;
  profiles: MockProfileService;
  ignoreRules: MockIgnoreRuleService;
  results: MockResultsRepository;
  reports: MockReportService;
  settings: MockSettingsService;
}

interface SeedRun {
  hoursAgo: number;
  intensity: number;
  profileId: string;
  /** Share of findings already reviewed / ignored by the user. */
  reviewed: number;
  ignored: number;
}

const RUN_HISTORY: Record<string, SeedRun[]> = {
  'prj-storefront-q4': [
    { hoursAgo: 5 * 24 + 3, intensity: 1.7, profileId: DEFAULT_PROFILE_ID, reviewed: 0.86, ignored: 0.08 },
    { hoursAgo: 2 * 24 + 5, intensity: 1.3, profileId: DEFAULT_PROFILE_ID, reviewed: 0.55, ignored: 0.09 },
    { hoursAgo: 20, intensity: 1.0, profileId: DEFAULT_PROFILE_ID, reviewed: 0.17, ignored: 0.04 },
  ],
  'prj-campaign-bf26': [{ hoursAgo: 23, intensity: 1.05, profileId: DEFAULT_PROFILE_ID, reviewed: 0.3, ignored: 0.05 }],
  'prj-seller-center-32': [{ hoursAgo: 4 * 24 + 2, intensity: 1.2, profileId: 'builtin-ui', reviewed: 0.4, ignored: 0.06 }],
  'prj-mobile-v5': [
    { hoursAgo: 8 * 24 + 4, intensity: 1.4, profileId: 'builtin-ui', reviewed: 0.9, ignored: 0.05 },
    { hoursAgo: 7 * 24 + 22, intensity: 1.1, profileId: 'builtin-ui', reviewed: 0.7, ignored: 0.1 },
  ],
  'prj-legal-oct': [{ hoursAgo: 15 * 24, intensity: 0.6, profileId: 'builtin-full', reviewed: 1, ignored: 0 }],
};

const REVIEW_NOTES = [
  'Fixed in Trados Studio.',
  'Sent to the translator for correction.',
  'Confirmed with the client: acceptable.',
  'Intentional — matches the client glossary.',
];
const IGNORE_NOTES = ['False positive.', 'Intentional deviation, approved by the PM.'];

function seedDemoData(ctx: SeedContext): void {
  const { seedTime } = ctx;
  const iso = (hoursAgo: number) => new Date(seedTime - hoursAgo * HOUR).toISOString();

  const clientConfig = createDefaultConfiguration(EXAMPLE_CUSTOM_RULES);
  clientConfig.checks['spacing.beforePunctuation'].severity = 'error';
  clientConfig.checks['terminology.termbase'].severity = 'error';
  clientConfig.checks['length.maxCharacters'].enabled = true;
  clientConfig.checks['length.maxCharacters'].options.limit = 90;
  const userProfiles: QaProfile[] = [
    {
      id: 'user-northwind-fr',
      name: 'Northwind Retail – FR client',
      description: 'Client style guide: French typography and termbase terms are errors; 90-character limit for UI strings.',
      builtIn: false,
      createdAt: iso(20 * 24),
      updatedAt: iso(6 * 24),
      configuration: clientConfig,
    },
  ];
  ctx.profiles.seed(userProfiles);

  const rules: IgnoreRule[] = [
    {
      id: 'ign_seed_legal_length',
      kind: 'file',
      checkId: 'length.deviation',
      fileName: 'legal-terms-of-use.sdlxliff',
      projectId: 'prj-storefront-q4',
      projectName: 'Storefront_Web_Q4',
      note: 'Legal text: length differences are expected.',
      createdAt: iso(4 * 24),
    },
    {
      id: 'ign_seed_product_name',
      kind: 'exactSegment',
      checkId: 'untranslated.identical',
      source: 'Northwind® Seller Center',
      target: 'Northwind® Seller Center',
      projectId: 'prj-seller-center-32',
      projectName: 'SellerCenter_Release_3.2',
      note: 'Product name — stays in English.',
      createdAt: iso(5 * 24),
    },
    {
      id: 'ign_seed_cart',
      kind: 'targetContains',
      checkId: 'untranslated.partial',
      text: 'cart',
      projectId: 'prj-ph-helpcenter',
      projectName: 'PH_HelpCenter_0915',
      note: '“cart” is accepted in Filipino UI copy (client glossary).',
      createdAt: iso(9 * 24),
    },
  ];
  ctx.ignoreRules.seed(rules);

  const allProfiles = [...createBuiltInProfiles(EXAMPLE_CUSTOM_RULES), ...userProfiles];
  const runs: QaRun[] = [];
  const overrides: Record<string, Record<string, IssuePatch & { at: string }>> = {};

  for (const spec of PROJECT_SPECS) {
    const history = RUN_HISTORY[spec.id] ?? [];
    const project = buildProject(spec, seedTime);
    history.forEach((entry, index) => {
      const number = index + 1;
      const runId = `run_seed_${spec.id}_${number}`;
      const seed = hashString(runId);
      const profile = allProfiles.find((p) => p.id === entry.profileId) ?? allProfiles[0];
      const configuration = structuredClone(profile.configuration);
      const issues = applyIgnoreRules(
        generateIssues({ runId, project, configuration, aiEnabled: false, seed, intensity: entry.intensity }),
        rules,
        project.id,
      );
      const segments = project.files.reduce((sum, f) => sum + f.segmentCount, 0);
      const durationMs = Math.round(7000 + segments * 3.2 + (seed % 5000));
      const completedAt = seedTime - entry.hoursAgo * HOUR;
      const recipe: MockRunRecipe = { version: MOCK_ENGINE_VERSION, seed, intensity: entry.intensity, aiEnabled: false, configuration, ignoreRules: rules };
      runs.push(
        summarizeRun({
          runId,
          number,
          project,
          profile: { id: profile.id, name: profile.name },
          configuration,
          aiEnabled: false,
          issues,
          startedAt: new Date(completedAt - durationMs).toISOString(),
          completedAt: new Date(completedAt).toISOString(),
          durationMs,
          engineMeta: { recipe },
        }),
      );

      const rng = createRng(seed ^ 0x5eed);
      const patches: Record<string, IssuePatch & { at: string }> = {};
      for (const issue of issues) {
        if (issue.status === 'ignored') continue;
        const roll = rng();
        const at = new Date(completedAt + rng.int(1, 18) * HOUR * 0.5).toISOString();
        if (roll < entry.reviewed) {
          patches[issue.id] = { status: 'reviewed', at, ...(rng.chance(0.1) ? { note: rng.pick(REVIEW_NOTES) } : {}) };
        } else if (roll < entry.reviewed + entry.ignored) {
          patches[issue.id] = { status: 'ignored', at, ...(rng.chance(0.4) ? { note: rng.pick(IGNORE_NOTES) } : {}) };
        }
      }
      overrides[runId] = patches;
    });
  }
  ctx.results.seed(runs, overrides);

  const findRun = (projectId: string, number: number) => runs.find((r) => r.projectId === projectId && r.number === number);
  const reportFor = (run: QaRun | undefined, format: ReportRecord['format'], fileName: string, hoursAfter: number, options = DEFAULT_REPORT_OPTIONS): ReportRecord | null => {
    if (!run) return null;
    const issueCount = options.statuses === 'open' ? Math.round(run.summary.totalIssues * 0.6) : run.summary.totalIssues;
    return {
      id: `rpt_seed_${run.id}_${format}`,
      runId: run.id,
      runNumber: run.number,
      projectName: run.projectName,
      format,
      fileName: `${fileName}.${format}`,
      outputPath: `${ctx.settings.current().defaultReportFolder}\\${fileName}.${format}`,
      createdAt: new Date(new Date(run.completedAt).getTime() + hoursAfter * HOUR).toISOString(),
      sizeBytes: estimateReportSize(format, options.includeIssueList ? issueCount : 0),
      issueCount,
      options,
    };
  };
  ctx.reports.seed(
    [
      reportFor(findRun('prj-storefront-q4', 2), 'xlsx', 'Storefront_Web_Q4_QA_Run2', 0.6),
      reportFor(findRun('prj-storefront-q4', 3), 'html', 'Storefront_Web_Q4_QA_Run3_open-issues', 1.2, { ...DEFAULT_REPORT_OPTIONS, statuses: 'open' }),
      reportFor(findRun('prj-mobile-v5', 2), 'pdf', 'MobileApp_Strings_v5_QA_summary', 2, { ...DEFAULT_REPORT_OPTIONS, includeIssueList: false }),
      reportFor(findRun('prj-legal-oct', 1), 'csv', 'Legal_Terms_Update_Oct_QA_Run1', 0.4),
    ].filter((r): r is ReportRecord => r !== null),
  );

  void ctx.settings.saveSession({ lastProjectId: 'prj-storefront-q4', activeProfileId: DEFAULT_PROFILE_ID, lastRunByProject: {} });
}

/**
 * Demo TM and termbase (fictional): the TM holds the demo segments' translations, the termbase the demo term list,
 * with each term's variant marked forbidden. The Translation panels show them like real Trados lookups.
 */
function createMockLookups(documents: AppServices['documents']): NonNullable<AppServices['lookups']> {
  const translations = async (project: TradosProject) => {
    const map = new Map<string, string>();
    for (const file of project.files) {
      const read = await documents.getSegments(project, file).catch(() => null);
      for (const s of read?.segments ?? []) if (s.target.trim()) map.set(stripTags(s.source).trim(), stripTags(s.target));
    }
    return map;
  };
  return {
    tm: {
      async lookup(project, _source, target, texts) {
        const map = await translations(project);
        const tm = `Demo TM ${target} (fictional)`;
        const matches = new Map(texts.map((text) => [text, map.has(text.trim()) ? [{ tm, score: 100, context: false, source: text, target: map.get(text.trim())!, changedBy: 'demo.user', changed: new Date(Date.now() - 86_400_000).toISOString(), useCount: 3 }] : []]));
        return { tms: [tm], problems: [], matches };
      },
    },
    terminology: {
      async lookup(_project, _source, target, texts) {
        const terms = poolFor(target).termbase;
        return new Map(
          texts.map((text) => [
            text,
            terms
              .map((t, entryId) => ({ t, entryId: entryId + 1 }))
              .filter(({ t }) => text.toLowerCase().includes(t.en.toLowerCase()))
              .map(({ t, entryId }) => ({
                entryId,
                sourceTerm: t.en,
                targetTerms: [t.approved],
                forbiddenTerms: t.variant && t.variant !== t.approved ? [t.variant] : [],
                termbase: 'Demo termbase (fictional)',
                definition: null,
                details: [{ term: t.approved, status: 'Status: Approved', forbidden: false }, ...(t.variant && t.variant !== t.approved ? [{ term: t.variant, status: 'Status: Forbidden', forbidden: true }] : [])],
              })),
          ]),
        );
      },
    },
  };
}
