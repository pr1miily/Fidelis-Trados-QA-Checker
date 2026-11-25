import type {
  AiConnectionTestResult,
  AiFeatureInfo,
  AiProviderInfo,
  AiSettings,
  AiUsageSnapshot,
} from '../../models';
import { defaultAiSettings } from '../../config/defaults';
import type { AiService } from '../types';
import { latency, storage } from './storage';
import { AI_PROVIDERS as LIVE_PROVIDERS } from '../ai/providers';
import { AI_FEATURES as LIVE_FEATURES } from '../ai/aiService';

const SETTINGS_KEY = 'aiSettings';

export const AI_PROVIDERS: AiProviderInfo[] = [
  {
    id: 'anthropic',
    label: 'Anthropic',
    keyHint: 'sk-ant-…',
    requiresEndpoint: false,
    models: [
      { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', note: 'Balanced quality and speed', recommended: true },
      { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', note: 'Highest quality, slower' },
      { id: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5', note: 'Fastest, lowest cost' },
    ],
  },
  {
    id: 'azure-openai',
    label: 'Azure OpenAI',
    keyHint: 'Azure resource key',
    requiresEndpoint: true,
    endpointHint: 'https://<resource>.openai.azure.com',
    models: [],
    freeTextModel: true,
  },
  {
    id: 'custom',
    label: 'Custom endpoint (OpenAI-compatible)',
    keyHint: 'API key or token',
    requiresEndpoint: true,
    endpointHint: 'https://llm.your-company.local/v1',
    models: [],
    freeTextModel: true,
  },
  {
    id: 'google',
    label: 'Google Gemini',
    keyHint: 'AIza…',
    requiresEndpoint: false,
    models: [
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', recommended: true },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', note: 'Faster, lower cost' },
    ],
  },
  {
    id: 'openai',
    label: 'OpenAI',
    keyHint: 'sk-…',
    requiresEndpoint: false,
    models: [
      { id: 'gpt-5', label: 'GPT-5', recommended: true },
      { id: 'gpt-5-mini', label: 'GPT-5 mini', note: 'Faster, lower cost' },
    ],
  },
];

/** The live functions, marked as previews: demo mode simulates their findings. */
export const AI_FEATURES: AiFeatureInfo[] = LIVE_FEATURES.map((feature) => ({ ...feature, state: 'preview' }));

function maskKey(key: string): string {
  const trimmed = key.trim();
  const prefix = /^[a-zA-Z]+-(?:[a-zA-Z]+-)?/.exec(trimmed)?.[0] ?? '';
  return `${prefix}…${trimmed.slice(-4)}`;
}

/**
 * MOCK ONLY. No request leaves the machine. The key itself is never stored by
 * the mock, only a masked hint. The Trados plug-in encrypts the key with
 * Windows data protection (AiGateway.cs).
 */
export class MockAiService implements AiService {
  private settings: AiSettings = (() => {
    const stored = storage.read<Partial<AiSettings>>(SETTINGS_KEY, {});
    return { ...defaultAiSettings(), ...stored, limits: { ...defaultAiSettings().limits, ...stored.limits } };
  })();

  listProviders(): AiProviderInfo[] {
    // The demo models for the first five; the other providers as the live app offers them.
    return [...AI_PROVIDERS, ...LIVE_PROVIDERS.filter((p) => !AI_PROVIDERS.some((m) => m.id === p.id))];
  }

  listFeatures(): AiFeatureInfo[] {
    return AI_FEATURES;
  }

  async getSettings(): Promise<AiSettings> {
    await latency(30, 70);
    return structuredClone(this.settings);
  }

  async saveSettings(settings: AiSettings, apiKey?: string | null): Promise<AiSettings> {
    await latency(150, 300);
    let apiKeyHint = this.settings.apiKeyHint;
    if (apiKey === null) apiKeyHint = null;
    else if (typeof apiKey === 'string' && apiKey.trim()) apiKeyHint = maskKey(apiKey);
    this.settings = { ...structuredClone(settings), apiKeyHint };
    storage.write(SETTINGS_KEY, this.settings);
    return structuredClone(this.settings);
  }

  async testConnection(settings: AiSettings, apiKey?: string): Promise<AiConnectionTestResult> {
    await latency(900, 1500);
    const provider = this.listProviders().find((p) => p.id === settings.provider);
    const testedAt = new Date().toISOString();
    const key = apiKey?.trim();
    if (provider?.requiresEndpoint && !/^https:\/\/\S+/.test(settings.endpoint.trim())) {
      return { ok: false, testedAt, message: 'A valid HTTPS endpoint URL is required for this provider.' };
    }
    if (!key && !settings.apiKeyHint) {
      return { ok: false, testedAt, message: 'No API key provided. Enter a key to test the connection.' };
    }
    if (key && key.length < 20) {
      return { ok: false, testedAt, message: '401 Unauthorized: the provider rejected this API key (simulated).' };
    }
    if (!settings.model.trim()) {
      return { ok: false, testedAt, message: 'Choose a model or deployment name.' };
    }
    const latencyMs = Math.round(280 + Math.random() * 380);
    return {
      ok: true,
      testedAt,
      latencyMs,
      model: settings.model,
      message: `Connected to ${provider?.label ?? 'provider'} · model “${settings.model}” available (simulated).`,
    };
  }

  async getUsage(): Promise<AiUsageSnapshot> {
    await latency(40, 90);
    const period = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date());
    const active = this.settings.enabled && this.settings.apiKeyHint;
    return {
      periodLabel: period,
      tokensUsed: active ? 312_480 : 0,
      requests: active ? 214 : 0,
      segmentsReviewed: active ? 1_842 : 0,
      estimatedCostUsd: active ? 1.87 : 0,
    };
  }
}
