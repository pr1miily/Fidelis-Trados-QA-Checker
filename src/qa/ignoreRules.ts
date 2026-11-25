import type { IgnoreRule, QaIssue } from '../models';

/** True when the rule suppresses this finding. Shared by the engine and the UI. */
export function matchesIgnoreRule(rule: IgnoreRule, issue: QaIssue, projectId: string): boolean {
  if (rule.checkId !== issue.checkId) return false;
  if (rule.projectId && rule.projectId !== projectId) return false;
  switch (rule.kind) {
    case 'exactSegment':
      return rule.source === issue.source && rule.target === issue.target;
    case 'targetContains':
      return Boolean(rule.text) && issue.target.includes(rule.text ?? '');
    case 'file':
      return rule.fileName === issue.fileName;
    case 'project':
      return true;
    default:
      return false;
  }
}

export function findMatchingRule(rules: IgnoreRule[], issue: QaIssue, projectId: string): IgnoreRule | undefined {
  return rules.find((rule) => matchesIgnoreRule(rule, issue, projectId));
}

export function describeIgnoreRule(rule: IgnoreRule): string {
  switch (rule.kind) {
    case 'exactSegment':
      return 'This exact segment (same source and translation)';
    case 'targetContains':
      return `Translation contains “${rule.text ?? ''}”`;
    case 'file':
      return `Everywhere in ${rule.fileName ?? 'this file'}`;
    case 'project':
      return `Everywhere in project ${rule.projectName ?? ''}`.trim();
    default:
      return 'Custom condition';
  }
}
