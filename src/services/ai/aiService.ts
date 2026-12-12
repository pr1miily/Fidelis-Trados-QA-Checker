import type { AiAccountStatus, AiAuthMethod, AiConnectionConfig, AiConnectionStatus, AiConnectionTestResult, AiFeatureInfo, AiModelInfo, AiProviderId, AiProviderInfo, AiSettings, AiUsageSnapshot } from '../../models';
import { defaultAiSettings } from '../../config/defaults';
import { localStore } from '../local/store';
import type { AiFixRequest, AiTermRequest, AiTermResult, AiReviewFinding, AiReviewRequest, AiReviewResult, AiService, AiTransport, AiExplainRequest, AiSuggestRequest, AiSuggestResult } from '../types';
import { AI_PROVIDERS, AiCancelledError, AiProviderError, complete, listModels, parseJsonAnswer } from './providers';

export const AI_FEATURES: AiFeatureInfo[] = [
  { id: 'explanations', label: 'Explanations', description: 'Explains in plain language why a segment may be incorrect.', state: 'available' },
  { id: 'suggestions', label: 'Suggested corrections', description: 'Proposes a corrected translation with each AI finding.', state: 'available' },
];

const SETTINGS_KEY = 'aiSettings';
const USAGE_KEY = 'aiUsage';
/** Room for the JSON answer and, on models that think, their reasoning. */
const MAX_TOKENS = 16000;

interface UsageLog {
  month: string;
  tokens: number;
  requests: number;
  segments: number;
}

const thisMonth = () => new Date().toISOString().slice(0, 7);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A plain-language error for the UI. */
export function describeAiError(error: unknown, settings: AiSettings): string {
  if (error instanceof AiProviderError) {
    if (error.modelUnavailable) return `The model “${settings.model}” is not available from the provider any more (${error.message}). Choose another model in AI Settings.`;
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

const providerLabel = (id: AiProviderId) => AI_PROVIDERS.find((p) => p.id === id)?.label ?? id;

/** Stored settings over the defaults; nested limits too, so limits added later get their default. */
export function withDefaults(stored: Partial<AiSettings>): AiSettings {
  const defaults = defaultAiSettings();
  return { ...defaults, ...stored, limits: { ...defaults.limits, ...stored.limits }, features: { ...defaults.features, ...stored.features }, apiKeyHint: null };
}

/** How one provider is set up. The default provider's configuration is the top-level fields. */
export function providerConfig(s: AiSettings, id: AiProviderId): AiConnectionConfig {
  if (id === s.provider) return { method: s.method, model: s.model, endpoint: s.endpoint, reasoning: s.reasoning, lastTest: s.lastTest };
  return { method: 'apiKey', model: '', endpoint: '', reasoning: '', ...s.connections[id] };
}

/** The settings with one provider's configuration replaced (the top-level fields when it is the default). */
export function withProviderConfig(s: AiSettings, id: AiProviderId, config: AiConnectionConfig): AiSettings {
  if (id !== s.provider) return { ...s, connections: { ...s.connections, [id]: config } };
  return { ...s, method: config.method, model: config.model, endpoint: config.endpoint, reasoning: config.reasoning, lastTest: config.lastTest };
}

/** Makes a provider the default; the previous default keeps its configuration (and its credentials stay stored). */
export function setDefaultProvider(s: AiSettings, id: AiProviderId): AiSettings {
  if (id === s.provider) return s;
  const kept = { ...s, connections: { ...s.connections, [s.provider]: providerConfig(s, s.provider) } };
  const next = providerConfig(kept, id);
  const connections = { ...kept.connections };
  delete connections[id];
  return { ...kept, provider: id, connections, method: next.method, model: next.model, endpoint: next.endpoint, reasoning: next.reasoning, lastTest: next.lastTest };
}

/** The settings as one provider's connection, for its model list, its test and its requests. */
export function asProvider(s: AiSettings, id: AiProviderId): AiSettings {
  const config = providerConfig(s, id);
  return { ...s, provider: id, method: config.method, model: config.model, endpoint: config.endpoint, reasoning: config.reasoning, lastTest: config.lastTest };
}

/** The settings requests use with this sign-in: the method, and the model last chosen for it. */
export function connectionFor(s: AiSettings, method: AiAuthMethod = s.method): AiSettings {
  return method === s.method ? s : { ...s, method, model: s.models[`${s.provider}:${method}`] || s.model };
}

/** Who processes the AI requests, as shown in runs and confirmations: "OpenAI · ChatGPT plan · <model>". */
export function connectionLabel(s: AiSettings): string {
  const method = s.method === 'account' ? (s.provider === 'openai' ? 'ChatGPT plan' : 'account') : 'API key';
  return [providerLabel(s.provider), method, s.model].filter(Boolean).join(' · ');
}

/** Why the account sign-in of the default provider cannot be used now ('' when it can). */
export function accountProblem(s: AiSettings, connections: AiConnectionStatus[]): string {
  const account = connections.find((c) => c.provider === s.provider)?.account;
  if (!account?.supported) return account?.message ?? `${providerLabel(s.provider)} account sign-in is not available here.`;
  if (account.expired) return 'The ChatGPT sign-in has expired or was revoked.';
  if (!account.connected) return 'No ChatGPT account is connected.';
  if (!account.planUsage) return 'The ChatGPT sign-in did not allow plan usage.';
  return '';
}

/** AI can send requests with this sign-in: AI is on and the key is stored, or the account is connected with plan usage. */
export function aiReady(s: AiSettings, connections: AiConnectionStatus[], method: AiAuthMethod = s.method): boolean {
  if (!s.enabled) return false;
  if (method === 'apiKey') return Boolean(s.apiKeyHint);
  return accountProblem(s, connections) === '';
}

/** AI through the host (Trados plug-in), which keeps the API key and the account sign-in. */
export class ProviderAiService implements AiService {
  readonly available = true;
  private settings: AiSettings = withDefaults(localStore.read<Partial<AiSettings>>(SETTINGS_KEY, {}));
  private usage: UsageLog = localStore.read<UsageLog>(USAGE_KEY, { month: thisMonth(), tokens: 0, requests: 0, segments: 0 });
  private requestTimes: number[] = [];

  constructor(private readonly transport: AiTransport) {}

  listProviders(): AiProviderInfo[] {
    return AI_PROVIDERS;
  }

  listFeatures(): AiFeatureInfo[] {
    return AI_FEATURES;
  }

  async getSettings(): Promise<AiSettings> {
    const status = await this.transport.keyStatus(this.settings.provider).catch(() => null);
    return { ...structuredClone(this.settings), apiKeyHint: status?.stored ? status.hint : null };
  }

  /** keyFor: the provider the key belongs to (the default provider when not given). */
  async saveSettings(settings: AiSettings, apiKey?: string | null, keyFor: AiProviderId = settings.provider): Promise<AiSettings> {
    if (apiKey !== undefined) await this.transport.storeKey(keyFor, apiKey?.trim() || null, providerConfig(settings, keyFor).endpoint);
    const models = { ...settings.models };
    for (const id of [settings.provider, ...(Object.keys(settings.connections) as AiProviderId[])]) {
      const config = providerConfig(settings, id);
      if (config.model) models[`${id}:${config.method}`] = config.model;
    }
    this.settings = { ...structuredClone(settings), models, apiKeyHint: null };
    localStore.write(SETTINGS_KEY, this.settings);
    return this.getSettings();
  }

  async getConnections(): Promise<AiConnectionStatus[]> {
    return Promise.all(
      AI_PROVIDERS.map(async (p) => ({
        provider: p.id,
        keyHint: (await this.transport.keyStatus(p.id).catch(() => null))?.hint ?? null,
        account: await this.accountStatus(p),
      })),
    );
  }

  private async accountStatus(p: AiProviderInfo): Promise<AiAccountStatus> {
    if (!p.account) return { supported: false, connected: false, message: p.accountUnavailable };
    if (!this.transport.accountStatus) return { supported: false, connected: false, message: `${p.account.label} sign-in is available in the Fidelis plug-in in Trados Studio.` };
    return this.transport.accountStatus(p.id).catch((error: unknown) => ({ supported: true, connected: false, message: error instanceof Error ? error.message : String(error) }));
  }

  async connectAccount(provider: AiProviderId): Promise<AiAccountStatus> {
    if (!this.transport.connectAccount) throw new Error('Account sign-in is available in the Fidelis plug-in in Trados Studio.');
    return this.transport.connectAccount(provider);
  }

  async cancelConnectAccount(provider: AiProviderId): Promise<void> {
    await this.transport.cancelConnectAccount?.(provider);
  }

  async disconnectAccount(provider: AiProviderId): Promise<{ status: AiAccountStatus; revoked: boolean }> {
    if (!this.transport.disconnectAccount) throw new Error('Account sign-in is available in the Fidelis plug-in in Trados Studio.');
    const { revoked, ...status } = await this.transport.disconnectAccount(provider);
    return { status, revoked };
  }

  async removeKey(provider: AiProviderId): Promise<void> {
    await this.transport.storeKey(provider, null, '');
  }

  listModels(settings: AiSettings): Promise<AiModelInfo[]> {
    return listModels(settings, this.transport);
  }

  /** A typed key is stored first (the host needs it to call the provider); then the models are listed. */
  async testConnection(settings: AiSettings, apiKey?: string): Promise<AiConnectionTestResult> {
    const testedAt = new Date().toISOString();
    const label = AI_PROVIDERS.find((p) => p.id === settings.provider)?.label ?? settings.provider;
    const started = performance.now();
    try {
      if (settings.method === 'account') {
        // Listing the plan's models checks the sign-in without using the plan.
        const models = await listModels(settings, this.transport);
        const latencyMs = Math.round(performance.now() - started);
        if (settings.model && !models.some((m) => m.id === settings.model)) {
          return { ok: false, testedAt, latencyMs, model: settings.model, message: `Signed in to ChatGPT, but the model “${settings.model}” is not offered to your plan. Choose one of the ${models.length} available models.` };
        }
        return { ok: true, testedAt, latencyMs, model: settings.model, message: `Connected to ChatGPT · ${models.length} model${models.length === 1 ? '' : 's'} available to your plan.` };
      }
      if (apiKey?.trim()) await this.transport.storeKey(settings.provider, apiKey.trim(), settings.endpoint);
      if (settings.provider === 'azure-openai') {
        await complete(settings, this.transport, { system: 'Answer with the JSON object {"ok": true}.', user: 'ping', maxTokens: 64 });
        return { ok: true, testedAt, latencyMs: Math.round(performance.now() - started), model: settings.model, message: `Connected to ${label} · deployment “${settings.model}” answered.` };
      }
      const models = await listModels(settings, this.transport);
      const latencyMs = Math.round(performance.now() - started);
      if (settings.model && !models.some((m) => m.id === settings.model)) {
        return { ok: false, testedAt, latencyMs, model: settings.model, message: `Connected to ${label}, but the model “${settings.model}” is not offered to this key any more. Choose one of the ${models.length} available models.` };
      }
      return { ok: true, testedAt, latencyMs, model: settings.model, message: `Connected to ${label} · ${models.length} model${models.length === 1 ? '' : 's'} available to this key.` };
    } catch (error) {
      return { ok: false, testedAt, model: settings.model, message: describeAiError(error, settings) };
    }
  }

  async getUsage(): Promise<AiUsageSnapshot> {
    this.rollMonth();
    const period = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date());
    // Prices differ per model and change: no cost estimate is made.
    return { periodLabel: period, tokensUsed: this.usage.tokens, requests: this.usage.requests, segmentsReviewed: this.usage.segments, estimatedCostUsd: 0 };
  }

  private rollMonth() {
    if (this.usage.month !== thisMonth()) this.usage = { month: thisMonth(), tokens: 0, requests: 0, segments: 0 };
  }

  private budgetReached(): boolean {
    this.rollMonth();
    const { limits } = this.settings;
    return limits.stopWhenBudgetReached && limits.monthlyTokenBudget > 0 && this.usage.tokens >= limits.monthlyTokenBudget;
  }

  /** One request, within the requests-per-minute limit, counted in the monthly usage. */
  private async ask(s: AiSettings, system: string, user: string, segments: number, signal?: AbortSignal): Promise<string> {
    const perMinute = Math.max(1, this.settings.limits.maxRequestsPerMinute);
    this.requestTimes = this.requestTimes.filter((t) => Date.now() - t < 60_000);
    if (this.requestTimes.length >= perMinute) await wait(60_000 - (Date.now() - this.requestTimes[0]));
    this.requestTimes.push(Date.now());
    const answer = await complete(s, this.transport, { system, user, maxTokens: MAX_TOKENS }, signal);
    this.rollMonth();
    this.usage = { ...this.usage, tokens: this.usage.tokens + answer.inputTokens + answer.outputTokens, requests: this.usage.requests + 1, segments: this.usage.segments + segments };
    localStore.write(USAGE_KEY, this.usage);
    return answer.text;
  }

  /** AI review of a QA run's segments, in batches, within the limits of AI Settings. */
  async review(request: AiReviewRequest, onProgress: (done: number, total: number) => void): Promise<AiReviewResult> {
    const s = connectionFor(this.settings, request.method);
    const notes: string[] = [];
    // The QA profile alone decides which AI checks run (the QA run skips the AI step when it has none).
    const checks = request.checks;
    let segments = s.segmentsToSend === 'flaggedOnly' ? request.segments.filter((x) => request.flagged.has(x.key)) : request.segments;
    const limit = Math.max(1, s.limits.maxSegmentsPerRun);
    const overLimit = Math.max(0, segments.length - limit);
    if (overLimit > 0) notes.push(`${overLimit} segments not sent: the limit is ${limit} per QA run.`);
    segments = segments.slice(0, limit);
    const batch = Math.max(1, Math.min(200, s.batchSize));
    const system = reviewPrompt(request, checks, s);
    const byId = new Map(segments.map((x, i) => [String(i + 1), x]));
    const findings: AiReviewFinding[] = [];
    let reviewed = 0;
    for (let i = 0; i < segments.length; i += batch) {
      if (this.budgetReached()) {
        notes.push(`Monthly token budget reached: ${segments.length - reviewed} segments not reviewed.`);
        break;
      }
      const part = segments.slice(i, i + batch);
      const payload = part.map((x, j) => ({
        id: String(i + j + 1),
        source: x.source,
        translation: x.target,
        // Contextual comparison (an AI check of the profile) needs the neighbours whatever "Include neighbouring segments" says.
        ...(s.includeContext || checks.some((c) => c.id === 'ai.contextual') ? { previous: x.previous, next: x.next } : {}),
      }));
      let answer: { issues?: { id?: unknown; check?: unknown; problem?: unknown; explanation?: unknown; correction?: unknown; confidence?: unknown }[] };
      try {
        answer = parseJsonAnswer(await this.ask(s, system, JSON.stringify({ segments: payload }), part.length, request.signal));
      } catch (error) {
        if (error instanceof AiCancelledError) throw error;
        const message = describeAiError(error, s);
        if (reviewed === 0) throw new Error(message);
        notes.push(`Stopped after ${reviewed} segments: ${message}`);
        break;
      }
      // Validated before anything is shown: a known segment and check, a problem in words; the rest is optional.
      for (const issue of Array.isArray(answer.issues) ? answer.issues : []) {
        const segment = byId.get(String(issue?.id));
        const checkId = `ai.${String(issue?.check)}`;
        const problem = typeof issue?.problem === 'string' ? issue.problem.trim() : '';
        if (!segment || !checks.some((c) => c.id === checkId) || !problem) continue;
        const correction = typeof issue.correction === 'string' ? issue.correction.trim() : '';
        findings.push({
          key: segment.key,
          checkId,
          problem: problem.slice(0, 200),
          explanation: s.features.explanations === false || typeof issue.explanation !== 'string' ? '' : issue.explanation.trim().slice(0, 2000),
          // A "correction" equal to the current translation corrects nothing.
          correction: s.features.suggestions === false || !correction || correction === segment.target ? undefined : correction.slice(0, 10_000),
          confidence: typeof issue.confidence === 'number' && Number.isFinite(issue.confidence) ? Math.max(0, Math.min(1, issue.confidence)) : 0.5,
        });
      }
      reviewed += part.length;
      onProgress(reviewed, segments.length);
    }
    return { findings, reviewed, skipped: request.segments.length - reviewed, notes };
  }

  /** A corrected translation of one segment; the tag markers must come back unchanged (checked by the caller). */
  async fixSegment(request: AiFixRequest): Promise<{ translation: string; explanation: string }> {
    const system = [
      `You correct one translated segment from ${request.sourceLanguage} to ${request.targetLanguage}.`,
      'Tags are written as themselves, such as <b>, </b>, {0} or &#x1f384;, or as numbered markers such as ⟨1⟩, ⟨/1⟩ and ⟨2/⟩ (listed under "tags"): keep every tag exactly as it is, the same number of times and in the same order; change only the text around them.',
      'Fix the listed problems and anything else clearly wrong in meaning, grammar, spelling or terminology. Keep everything that is correct as it is, including placeholders such as {0} and %s.',
      'Answer with JSON only: {"translation": "<the corrected translation with the markers>", "explanation": "<what you changed, in English, one sentence>"}.',
    ].join('\n');
    const user = JSON.stringify({ source: request.source, translation: request.translation, tags: request.legend, problems: request.problems });
    let answer: { translation?: unknown; explanation?: unknown };
    try {
      answer = parseJsonAnswer(await this.ask(connectionFor(this.settings, request.method), system, user, 1));
    } catch (error) {
      throw new Error(describeAiError(error, connectionFor(this.settings, request.method)));
    }
    if (typeof answer.translation !== 'string' || !answer.translation.trim()) throw new AiProviderError('The model did not return a corrected translation.', 200);
    return { translation: answer.translation, explanation: typeof answer.explanation === 'string' ? answer.explanation : '' };
  }

  /** Bulk Termbase Correction: one segment, the termbase entry as the authority; checked by the caller before review. */
  async correctTerm(request: AiTermRequest): Promise<AiTermResult> {
    const s = connectionFor(this.settings, request.method);
    const { system, user } = termPrompt(request);
    try {
      return readTermCorrection(parseJsonAnswer(await this.ask(s, system, user, 1, request.signal)), request.translation);
    } catch (error) {
      if (error instanceof AiCancelledError) throw error;
      throw new Error(describeAiError(error, s));
    }
  }

  /** Translation context: an explanation and, when the segment should change, a suggestion. The caller shows them; nothing is written. */
  async explainSegment(request: AiExplainRequest): Promise<{ explanation: string; suggestion?: string }> {
    const { system, user } = explainPrompt(request);
    let answer: { explanation?: unknown; suggestion?: unknown };
    try {
      answer = parseJsonAnswer(await this.ask(connectionFor(this.settings, request.method), system, user, 1));
    } catch (error) {
      throw new Error(describeAiError(error, connectionFor(this.settings, request.method)));
    }
    if (typeof answer.explanation !== 'string' || !answer.explanation.trim()) throw new AiProviderError('The model did not return an explanation.', 200);
    const suggestion = typeof answer.suggestion === 'string' && answer.suggestion.trim() && answer.suggestion.trim() !== request.translation.trim() ? answer.suggestion : undefined;
    return { explanation: answer.explanation.trim(), suggestion };
  }

  /** Predictive QA: a summary of the rule-based risks and a review plan, from their evidence only. Nothing is written. */
  async summarizeRisks(request: { evidence: string[]; method?: AiAuthMethod }): Promise<{ summary: string; steps: string[]; via: string }> {
    const s = connectionFor(this.settings, request.method);
    const system = [
      'You help a localization QA lead plan preventive review. Below are quality risks found by transparent rules over the project\'s QA history, each with its evidence.',
      'Use only this evidence. Do not invent findings, numbers, files, terms or causes; when the evidence does not show a cause, say it is not known. These are predictions, not confirmed errors: never present them as errors.',
      'Answer in English with JSON only: {"summary": "<at most four sentences on the main risk patterns and how they combine>", "steps": ["<a preventive review step, most important first>", ...]} with at most five steps.',
    ].join('\n');
    let answer: { summary?: unknown; steps?: unknown };
    try {
      answer = parseJsonAnswer(await this.ask(s, system, JSON.stringify({ risks: request.evidence }), 1));
    } catch (error) {
      throw new Error(describeAiError(error, s));
    }
    if (typeof answer.summary !== 'string' || !answer.summary.trim()) throw new AiProviderError('The model did not return a summary.', 200);
    const steps = Array.isArray(answer.steps) ? answer.steps.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim().slice(0, 400)).slice(0, 5) : [];
    return { summary: answer.summary.trim().slice(0, 2000), steps, via: connectionLabel(s) };
  }

  /** Assisted resolution: a judgement of one finding and alternatives (tags checked by the caller). Nothing is written. */
  async suggestFixes(request: AiSuggestRequest): Promise<AiSuggestResult> {
    const s = connectionFor(this.settings, request.method);
    const { system, user } = suggestPrompt(request);
    let answer: { verdict?: unknown; assessment?: unknown; alternatives?: unknown };
    try {
      answer = parseJsonAnswer(await this.ask(s, system, user, 1));
    } catch (error) {
      throw new Error(describeAiError(error, s));
    }
    return readSuggestions(answer, request.translation, connectionLabel(s));
  }
}

/**
 * Bulk Termbase Correction: the termbase entry decides the term; the model only fits an approved term into the
 * sentence (its grammatical form, agreement, articles, prepositions, contractions) and changes nothing else.
 */
export function termPrompt(request: AiTermRequest): { system: string; user: string } {
  const t = request.term;
  const system = [
    `You correct the terminology of one segment translated from ${request.sourceLanguage} to ${request.targetLanguage}. A termbase entry is the authority for one term; it is listed under "term".`,
    `Make the translation use an approved target term (${t.preferred ? 'the preferred one' : 'the one that fits this context'}) for the source term "${t.source}". Use the grammatical form the sentence needs (number, gender, case, definiteness, articles, prepositions, contractions or any other agreement of the target language), and adjust only the words that must change for it to fit grammatically.`,
    'Keep the meaning and everything else exactly as it is: same words, word order, punctuation, spelling and style. Do not rephrase, improve or correct anything else, even if you would translate it differently.',
    'Never use a forbidden term, and never use another translation of the source term than an approved one.',
    'Tags are written as themselves, such as <b>, </b>, {0} or &#x1f384;, or as numbered markers such as ⟨1⟩, ⟨/1⟩ and ⟨2/⟩ (listed under "tags"): keep every tag and placeholder exactly as it is, the same number of times and in the same order. Never change locked or protected content.',
    'If the translation already uses an approved term (in any grammatical form) and no forbidden term, answer "alreadyCorrect" with the translation unchanged.',
    'If you are not sure of the grammar, or the source term has another meaning in this segment than in the entry, answer "review" with your best correction (or the translation unchanged) and say why.',
    'Answer with JSON only: {"status": "corrected" | "alreadyCorrect" | "review", "translation": "<the full translation with the tags>", "reason": "<what you changed and why, in English, one sentence>"}.',
  ].join('\n');
  const user = JSON.stringify({
    term: { source: t.source, approved: t.approved, ...(t.preferred ? { preferred: t.preferred } : {}), forbidden: t.forbidden, ...(t.definition ? { definition: t.definition } : {}) },
    segment: { source: request.source, translation: request.translation, tags: request.legend },
  });
  return { system, user };
}

/** The answer of termPrompt, validated: a known status (anything else is "review") and a translation. */
export function readTermCorrection(answer: { status?: unknown; translation?: unknown; reason?: unknown }, translation: string): AiTermResult {
  const text = typeof answer.translation === 'string' ? answer.translation.trim() : '';
  if (!text) throw new AiProviderError('The model did not return a translation.', 200);
  const status = answer.status === 'corrected' || answer.status === 'alreadyCorrect' ? answer.status : 'review';
  const reason = typeof answer.reason === 'string' ? answer.reason.trim().slice(0, 600) : '';
  // "Already correct" with a changed text is not trusted: the change is shown for review.
  return status === 'alreadyCorrect' && text !== translation.trim() ? { status: 'review', translation: text.slice(0, 10_000), reason } : { status, translation: status === 'alreadyCorrect' ? translation : text.slice(0, 10_000), reason };
}

/** Assisted resolution: the model's judgement of one finding and up to three alternatives. Never applied. */
export function suggestPrompt(request: AiSuggestRequest): { system: string; user: string } {
  const system = [
    `You help a translation reviewer resolve one QA finding in a segment translated from ${request.sourceLanguage} to ${request.targetLanguage}.`,
    'Use only the evidence given: the source, the translation, the segments around it, its Excel cell, the finding, the terminology and the translation memory listed. Never invent terms, TM matches or rules: a term or TM match you rely on must be one listed. When the evidence is not enough to decide, say so.',
    'Tags are written as themselves, such as <b>, </b>, {0} or %s, or as numbered markers such as ⟨1⟩, ⟨/1⟩ and ⟨2/⟩ (listed under "tags"): keep every tag and placeholder exactly as it is, the same number of times and in the same order.',
    'First judge the finding in this context: "error" (a real problem), "notError" (right in this context, for example a name, a brand or an intended difference) or "unsure"; explain in English in at most three short sentences.',
    'Unless it is "notError", give 1 to 3 alternative full translations, best first, each different from the current translation and from each other. Change only what the finding needs and keep everything that is correct. For each, say in one English sentence why it may be better (name the listed term, TM match or rule it follows) and give your confidence from 0 to 1.',
    'Answer with JSON only: {"verdict": "error" | "notError" | "unsure", "assessment": "<your judgement>", "alternatives": [{"translation": "<full translation with the tags>", "rationale": "<why>", "confidence": <0 to 1>}]}.',
  ].join('\n');
  const user = JSON.stringify({
    finding: request.finding,
    segment: { source: request.source, translation: request.translation, tags: request.legend },
    before: request.before,
    after: request.after,
    cell: request.cell,
    otherFindings: request.findings,
    terminology: request.terms,
    translationMemory: request.tm,
    notes: request.notes,
  });
  return { system, user };
}

/** The answer of suggestPrompt, validated: a known verdict, an assessment, alternatives that change something (at most 3). */
export function readSuggestions(answer: { verdict?: unknown; assessment?: unknown; alternatives?: unknown }, translation: string, via: string): AiSuggestResult {
  if (typeof answer.assessment !== 'string' || !answer.assessment.trim()) throw new AiProviderError('The model did not return an assessment.', 200);
  const verdict = answer.verdict === 'error' || answer.verdict === 'notError' ? answer.verdict : 'unsure';
  const seen = new Set([translation.trim()]);
  const alternatives: AiSuggestResult['alternatives'] = [];
  for (const a of Array.isArray(answer.alternatives) ? (answer.alternatives as { translation?: unknown; rationale?: unknown; confidence?: unknown }[]) : []) {
    const text = typeof a?.translation === 'string' ? a.translation.trim() : '';
    if (!text || seen.has(text) || alternatives.length >= 3) continue;
    seen.add(text);
    alternatives.push({
      translation: text.slice(0, 10_000),
      rationale: typeof a.rationale === 'string' ? a.rationale.trim().slice(0, 600) : '',
      confidence: typeof a.confidence === 'number' && Number.isFinite(a.confidence) ? Math.max(0, Math.min(1, a.confidence)) : 0.5,
    });
  }
  return { verdict, assessment: answer.assessment.trim().slice(0, 2000), alternatives, via };
}

/** Translation context: what is right or wrong with one segment in its context, and a suggestion. Never applied. */
export function explainPrompt(request: AiExplainRequest): { system: string; user: string } {
  const system = [
    `You help a translation reviewer understand one segment translated from ${request.sourceLanguage} to ${request.targetLanguage}, in its context: the segments around it, its Excel cell, the QA findings, the approved terminology and the translation memory.`,
    'Explain in English, in at most five short sentences, whether the translation is right in this context, what each QA finding means for it and whether it is a real problem, and what should change. Do not repeat the texts.',
    'When the translation should change, give the full corrected translation. Tags appear as text such as <p1>, </p1> or {0}: keep every tag exactly as it is, the same number of times and in the same order.',
    'Answer with JSON only: {"explanation": "<your explanation>", "suggestion": "<the full corrected translation, or an empty string when it is right>"}.',
  ].join('\n');
  const user = JSON.stringify({
    segment: { source: request.source, translation: request.translation },
    before: request.before,
    after: request.after,
    cell: request.cell,
    findings: request.findings,
    terminology: request.terms,
    translationMemory: request.tm,
    notes: request.notes,
  });
  return { system, user };
}


function reviewPrompt(request: AiReviewRequest, checks: AiReviewRequest['checks'], s: AiSettings): string {
  return [
    `You are a senior translation quality reviewer for ${request.sourceLanguage} → ${request.targetLanguage} (e-commerce and software texts).`,
    'Review each translation against its source and report only real problems of meaning a professional reviewer would correct.',
    'Do not report punctuation, spacing, tags, placeholders, number formats or capitalization: other checks cover them. Do not report matters of taste.',
    'Tags appear as text such as <p1> or {0}; keep them unchanged in corrections.',
    'Report each problem under exactly one of these checks:',
    ...checks.map((c) => `- ${c.id.replace(/^ai\./, '')}: ${c.description}`),
    'Answer with JSON only, in this form (an empty list when there is nothing to report):',
    `{"issues": [{"id": "<segment id>", "check": "<check name above>", "problem": "<short title in English, max 8 words>", "explanation": "<why, in English, 1-2 sentences>"${s.features.suggestions === false ? '' : ', "correction": "<the full corrected translation>"'}, "confidence": <0 to 1>}]}`,
  ].join('\n');
}
