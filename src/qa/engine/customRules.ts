import type { CustomCheckRule, TextRange } from '../../models';
import { customCheckId } from '../checkCatalog';
import { escapeRegex, maskTags, quote } from './text';
import type { Finding, QaSegment } from './types';

/**
 * User-defined and Trados-imported rules ("custom.<id>").
 *
 * Fidelis rules: when the source matches `sourcePattern` (or always, if empty) the
 * segment is flagged if the target matches / does not match `targetPattern`.
 * Imported Trados rules (`tradosCondition`) follow the QA Checker's ProcessorRegEx:
 * match counts on the segment text without tags, e.g. SourceNotTarget = the source
 * matches and the target does not.
 */

export interface CompiledRule {
  rule: CustomCheckRule;
  checkId: string;
  source: RegExp | null;
  target: RegExp | null;
}

function build(pattern: string, mode: CustomCheckRule['matchMode'], caseSensitive: boolean): RegExp {
  const body = mode === 'regex' ? pattern : mode === 'wholeWord' ? `(?<![\\p{L}\\p{N}_])${escapeRegex(pattern)}(?![\\p{L}\\p{N}_])` : escapeRegex(pattern);
  const flags = caseSensitive ? 'g' : 'gi';
  try {
    return new RegExp(body, `${flags}u`);
  } catch (error) {
    // Patterns written for .NET (Trados) may not be valid in Unicode mode.
    if (mode === 'wholeWord') throw error;
    return new RegExp(body, flags);
  }
}

/** Which patterns a rule needs. */
function needs(rule: CustomCheckRule): { source: boolean; target: boolean } {
  switch (rule.tradosCondition) {
    case 'SourceOnly':
      return { source: true, target: false };
    case 'TargetOnly':
      return { source: false, target: true };
    case undefined:
      return { source: false, target: true };
    default:
      return { source: true, target: true };
  }
}

/** Compiles a rule; returns an error message when its pattern is invalid. */
export function compileCustomRule(rule: CustomCheckRule): CompiledRule | { error: string } {
  const required = needs(rule);
  if (required.target && !rule.targetPattern.trim()) return { error: `Rule “${rule.name}” has no translation pattern.` };
  if (required.source && !rule.sourcePattern.trim()) return { error: `Rule “${rule.name}” has no source pattern.` };
  try {
    const useSource = rule.tradosCondition ? required.source : Boolean(rule.sourcePattern.trim());
    return {
      rule,
      checkId: customCheckId(rule.id),
      source: useSource ? build(rule.sourcePattern, rule.matchMode, rule.caseSensitive) : null,
      target: required.target ? build(rule.targetPattern, rule.matchMode, rule.caseSensitive) : null,
    };
  } catch (error) {
    return { error: `Rule “${rule.name}” has an invalid pattern: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function matches(pattern: RegExp | null, text: string): { ranges: TextRange[]; texts: string[] } {
  const ranges: TextRange[] = [];
  const texts: string[] = [];
  if (!pattern) return { ranges, texts };
  for (const match of text.matchAll(new RegExp(pattern.source, pattern.flags))) {
    if (match[0].length === 0) continue;
    ranges.push({ start: match.index, end: match.index + match[0].length });
    texts.push(match[0]);
  }
  return { ranges, texts };
}

const listed = (texts: string[]) => [...new Set(texts)].map((t) => quote(t)).join(', ');

function evaluateTradosRule(compiled: CompiledRule, segment: QaSegment): Finding[] {
  const { rule } = compiled;
  // Tags are masked (same offsets), like the QA Checker's plain-text comparison.
  const source = matches(compiled.source, maskTags(segment.source));
  const target = matches(compiled.target, maskTags(segment.target));
  const [s, t] = [source.ranges.length, target.ranges.length];
  let report = false;
  switch (rule.tradosCondition) {
    case 'TargetAndSource':
      report = s > 0 && t > 0;
      break;
    case 'TargetNotSource':
      report = s === 0 && t > 0;
      break;
    case 'SourceNotTarget':
      report = s > 0 && t === 0;
      break;
    case 'DifferentCount':
      report = s > 0 && t > 0 && s !== t;
      break;
    case 'SourceOnly':
      report = s > 0;
      break;
    case 'TargetOnly':
      report = t > 0;
      break;
  }
  if (!report) return [];
  const expected = rule.description || 'Follow the rule of the Trados QA settings.';
  // Conditions on the translation's matches alone: each match is its own finding. The others compare counts.
  if (rule.tradosCondition === 'TargetOnly' || rule.tradosCondition === 'TargetNotSource') {
    return target.ranges.map((range, i) => ({
      checkId: compiled.checkId,
      message: rule.name,
      detail: `The translation has the match ${quote(target.texts[i])}${compiled.source ? (s > 0 ? ` and the source has ${s} (${listed(source.texts)})` : ' and the source has none') : ''}. Trados condition: ${rule.tradosCondition}.`,
      expected,
      sourceHighlights: source.ranges,
      targetHighlights: [range],
    }));
  }
  const parts: string[] = [];
  if (compiled.source) parts.push(s > 0 ? `the source has ${s} match${s === 1 ? '' : 'es'} (${listed(source.texts)})` : 'the source has no match');
  if (compiled.target) parts.push(t > 0 ? `the translation has ${t} match${t === 1 ? '' : 'es'} (${listed(target.texts)})` : 'the translation has no match');
  return [
    {
      checkId: compiled.checkId,
      message: rule.name,
      detail: `${parts.join(' and ')}. Trados condition: ${rule.tradosCondition}.`.replace(/^./, (c) => c.toUpperCase()),
      expected,
      sourceHighlights: source.ranges,
      targetHighlights: target.ranges,
    },
  ];
}

export function evaluateCustomRule(compiled: CompiledRule, segment: QaSegment, targetLanguage: string): Finding[] {
  const { rule } = compiled;
  if (rule.targetLanguages.length > 0 && !rule.targetLanguages.includes(targetLanguage)) return [];
  if (rule.tradosCondition) return evaluateTradosRule(compiled, segment);

  const sourceHits = compiled.source ? matches(compiled.source, maskTags(segment.source)) : null;
  if (sourceHits && sourceHits.ranges.length === 0) return [];
  const targetHits = matches(compiled.target, maskTags(segment.target));
  const expected = rule.description || 'Follow the custom rule defined in the QA profile.';

  if (rule.condition === 'targetMatches') {
    // One finding per match in the translation.
    return targetHits.ranges.map((range, i) => ({
      checkId: compiled.checkId,
      message: rule.name,
      detail: `The translation contains ${quote(targetHits.texts[i])}${sourceHits ? ` while the source contains ${listed(sourceHits.texts)}` : ''}.`,
      expected,
      sourceHighlights: sourceHits?.ranges ?? [],
      targetHighlights: [range],
    }));
  }
  if (rule.condition === 'targetDoesNotMatch' && targetHits.ranges.length === 0) {
    return [
      {
        checkId: compiled.checkId,
        message: rule.name,
        detail: sourceHits
          ? `The source contains ${listed(sourceHits.texts)}, but the translation has no match for ${quote(rule.targetPattern, 60)}.`
          : `The translation has no match for ${quote(rule.targetPattern, 60)}.`,
        expected,
        sourceHighlights: sourceHits?.ranges ?? [],
      },
    ];
  }
  return [];
}
