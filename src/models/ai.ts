import type { IsoDateString } from './common';

export type AiProviderId = 'anthropic' | 'azure-openai' | 'custom' | 'deepseek' | 'google' | 'moonshot' | 'openai' | 'qwen' | 'xai';

export interface AiModelInfo {
  id: string;
  label: string;
  note?: string;
  recommended?: boolean;
  /** What the provider's model list says about the model ("Reasoning", "Image input", "1M context"). */
  features?: string[];
  /** Reasoning settings the provider lists for this model; absent when it lists none. */
  reasoning?: AiReasoningInfo;
}

/** Reasoning levels a model accepts, as its provider lists them. */
export interface AiReasoningInfo {
  levels: string[];
  /** The level used when none is sent. */
  default?: string;
  /** Reasoning can be switched off ("off" is offered). */
  canDisable?: boolean;
}

/** A provider endpoint the user picks (region), with its official base URL. */
export interface AiEndpointOption {
  value: string;
  label: string;
}

export interface AiProviderInfo {
  id: AiProviderId;
  label: string;
  /** Hint shown in the API key field. */
  keyHint: string;
  requiresEndpoint: boolean;
  endpointHint?: string;
  models: AiModelInfo[];
  /** Free-text model / deployment name instead of a list. */
  freeTextModel?: boolean;
  /** Official account sign-in that may pay for Fidelis's requests: its name, button and who pays. */
  account?: { label: string; action: string; billing: string };
  /** Without `account`: why no account sign-in is offered. */
  accountUnavailable?: string;
  /** Official regional endpoints (base URLs) to choose from; the first is the default. */
  endpoints?: AiEndpointOption[];
  /** Alibaba Model Studio: the base URL can be the workspace's own domain, built from its ID. */
  workspaceEndpoint?: boolean;
  /** What this integration supports, shown in AI Settings. */
  features?: string[];
  /** Where keys are created. */
  consoleUrl?: string;
}

/** Per provider: how Fidelis connects to it. Several providers can be set up; one is the default. */
export interface AiConnectionConfig {
  method: AiAuthMethod;
  model: string;
  /** Base URL: Azure or custom endpoint, or the chosen region of Qwen, Kimi or xAI. */
  endpoint: string;
  /** '' = the model's own default; 'off', 'on' or a level the model lists. */
  reasoning: string;
  lastTest?: AiConnectionTestResult;
}

/** How Fidelis authenticates to the provider: the user's own API key, or their account (ChatGPT plan). */
export type AiAuthMethod = 'apiKey' | 'account';

export interface AiAccountStatus {
  /** Account sign-in can be used from here (provider offers it and the host implements it). */
  supported: boolean;
  connected: boolean;
  /** Signed in before; the sign-in expired or was revoked. */
  expired?: boolean;
  email?: string | null;
  /** The account allowed its plan to pay for requests (ChatGPT: the chatgpt.tokens.use.direct scope). */
  planUsage?: boolean;
  /** Why sign-in is not available, or why its state could not be read. */
  message?: string;
}

/** What is set up for one provider, for the AI connections list. */
export interface AiConnectionStatus {
  provider: AiProviderId;
  keyHint: string | null;
  account: AiAccountStatus;
}

/** What an AI finding carries besides the problem. Which AI checks run is the QA profile's choice, not AI Settings'. */
export type AiFeatureId = 'explanations' | 'suggestions';

/** Maturity of an AI function: available, or shown in advance (demo data). */
export type AiFeatureState = 'available' | 'preview' | 'planned';

export interface AiFeatureInfo {
  id: AiFeatureId;
  label: string;
  description: string;
  state: AiFeatureState;
}

export interface AiUsageLimits {
  /** One AI request is stopped after this many seconds. */
  requestTimeoutSeconds: number;
  maxSegmentsPerRun: number;
  monthlyTokenBudget: number;
  maxRequestsPerMinute: number;
  stopWhenBudgetReached: boolean;
}

export interface AiConnectionTestResult {
  ok: boolean;
  testedAt: IsoDateString;
  latencyMs?: number;
  message: string;
  model?: string;
}

export interface AiSettings {
  enabled: boolean;
  provider: AiProviderId;
  model: string;
  endpoint: string;
  /** The UI never receives the stored key, only a masked hint such as "sk-…9fA2". */
  apiKeyHint: string | null;
  /** The sign-in the default connection (provider) uses. */
  method: AiAuthMethod;
  /** When the account cannot be used, offer this provider's API key instead: asked every time, never automatic. */
  fallbackToApiKey: boolean;
  /** Last model chosen per connection ("openai:account"), restored when switching back to it. */
  models: Partial<Record<string, string>>;
  /** Reasoning setting of the default connection (see AiConnectionConfig.reasoning). */
  reasoning: string;
  /**
   * The other providers' configurations. The default provider's lives in the top-level fields
   * (method, model, endpoint, reasoning, lastTest), which the AI requests use.
   */
  connections: Partial<Record<AiProviderId, AiConnectionConfig>>;
  /** Providers the user allowed to receive segment text (organization and content owner policy), asked before the first request. */
  approvedProviders: AiProviderId[];
  segmentsToSend: 'flaggedOnly' | 'allInScope';
  includeContext: boolean;
  batchSize: number;
  features: Record<AiFeatureId, boolean>;
  limits: AiUsageLimits;
  lastTest?: AiConnectionTestResult;
}

export interface AiUsageSnapshot {
  periodLabel: string;
  tokensUsed: number;
  requests: number;
  segmentsReviewed: number;
  estimatedCostUsd: number;
}
