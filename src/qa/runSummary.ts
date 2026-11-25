import type {
  CheckOutcome,
  FileQaResult,
  IgnoreRule,
  QaCategoryId,
  QaConfiguration,
  QaIssue,
  QaRun,
  TradosProject,
} from '../models';
import { activeChecks } from './configuration';
import { findMatchingRule } from './ignoreRules';
import { fileStatusFor } from './runStats';

/** Marks findings that match an ignore rule as ignored. */
export function applyIgnoreRules(issues: QaIssue[], rules: IgnoreRule[], projectId: string): QaIssue[] {
  if (rules.length === 0) return issues;
  return issues.map((issue) => {
    const rule = findMatchingRule(rules, issue, projectId);
    return rule ? { ...issue, status: 'ignored', ignoredByRuleId: rule.id } : issue;
  });
}

export interface RunSummaryInput {
  runId: string;
  number: number;
  project: TradosProject;
  profile: { id: string; name: string };
  configuration: QaConfiguration;
  aiEnabled: boolean;
  issues: QaIssue[];
  startedAt: string;
  completedAt: string;
  durationMs: number;
  engineMeta?: Record<string, unknown>;
}

/** The run's totals, per-file and per-check results after its findings changed (segments re-checked after an edit). */
export function recountRun(run: QaRun, issues: QaIssue[]): QaRun {
  // Fixed findings are kept only to show the edit: not findings of the run any more.
  const counted = issues.filter((i) => i.ignoredByRuleId === undefined && !i.fixedAt);
  const files = run.files.map((file) => {
    const own = counted.filter((i) => i.fileId === file.fileId);
    const errors = own.filter((i) => i.severity === 'error').length;
    const warnings = own.filter((i) => i.severity === 'warning').length;
    return { ...file, issues: own.length, errors, warnings, infos: own.length - errors - warnings, status: fileStatusFor(errors, warnings) };
  });
  const checks = run.checks.map((check) => {
    const count = counted.filter((i) => i.checkId === check.checkId).length;
    return { ...check, issues: count, passed: count === 0 };
  });
  const byCategory: Partial<Record<QaCategoryId, number>> = {};
  for (const issue of counted) byCategory[issue.categoryId] = (byCategory[issue.categoryId] ?? 0) + 1;
  const errors = counted.filter((i) => i.severity === 'error').length;
  const warnings = counted.filter((i) => i.severity === 'warning').length;
  return {
    ...run,
    files,
    checks,
    summary: {
      ...run.summary,
      totalIssues: counted.length,
      errors,
      warnings,
      infos: counted.length - errors - warnings,
      ignoredByRules: issues.length - counted.length,
      checksPassed: checks.filter((c) => c.passed).length,
      byCategory,
    },
  };
}

/** Builds the run record (totals, per-file and per-check results) from its findings. */
export function summarizeRun(input: RunSummaryInput): QaRun {
  const { project, configuration, issues } = input;
  const scopeLanguages = configuration.scope.targetLanguages;
  const files = project.files.filter((f) => scopeLanguages.length === 0 || scopeLanguages.includes(f.targetLanguage));
  const counted = issues.filter((i) => i.ignoredByRuleId === undefined);

  const fileResults: FileQaResult[] = files.map((file) => {
    const own = counted.filter((i) => i.fileId === file.id);
    const errors = own.filter((i) => i.severity === 'error').length;
    const warnings = own.filter((i) => i.severity === 'warning').length;
    const infos = own.length - errors - warnings;
    return {
      fileId: file.id,
      fileName: file.name,
      filePath: file.path,
      targetLanguage: file.targetLanguage,
      words: file.wordCount,
      segments: file.segmentCount,
      issues: own.length,
      errors,
      warnings,
      infos,
      status: fileStatusFor(errors, warnings),
    };
  });

  const checks: CheckOutcome[] = activeChecks(configuration, input.aiEnabled).map((check) => {
    const count = counted.filter((i) => i.checkId === check.checkId).length;
    return {
      checkId: check.checkId,
      categoryId: check.categoryId,
      label: check.label,
      severity: check.severity,
      issues: count,
      passed: count === 0,
    };
  });

  const byCategory: Partial<Record<QaCategoryId, number>> = {};
  for (const issue of counted) byCategory[issue.categoryId] = (byCategory[issue.categoryId] ?? 0) + 1;

  const errors = counted.filter((i) => i.severity === 'error').length;
  const warnings = counted.filter((i) => i.severity === 'warning').length;

  return {
    id: input.runId,
    number: input.number,
    projectId: project.id,
    projectName: project.name,
    projectFilePath: project.projectFilePath,
    sourceLanguage: project.sourceLanguage,
    targetLanguages: scopeLanguages.length > 0 ? scopeLanguages : project.targetLanguages,
    profileId: input.profile.id,
    profileName: input.profile.name,
    startedAt: input.startedAt,
    completedAt: input.completedAt,
    status: 'completed',
    aiAssisted: input.aiEnabled,
    summary: {
      filesChecked: files.length,
      segmentsChecked: files.reduce((sum, f) => sum + f.segmentCount, 0),
      wordsChecked: files.reduce((sum, f) => sum + f.wordCount, 0),
      totalIssues: counted.length,
      errors,
      warnings,
      infos: counted.length - errors - warnings,
      ignoredByRules: issues.length - counted.length,
      checksRun: checks.length,
      checksPassed: checks.filter((c) => c.passed).length,
      durationMs: input.durationMs,
      byCategory,
    },
    files: fileResults,
    checks,
    engineMeta: input.engineMeta,
  };
}
