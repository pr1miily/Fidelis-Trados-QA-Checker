import { logError, logWarning } from '../diagnostics/logger';
import type { AiAuthMethod, AiModelInfo, AiProviderId, AiProviderInfo, AiReasoningInfo, AiSettings } from '../../models';
import type { AiTransport } from '../types';

/**
 * Raw HTTP clients for the AI providers, sent through the host (AiTransport), which adds the API key.
 * No model is hard-coded: the models come from each provider's own models endpoint with the user's key,
 * so new models appear and retired ones disappear without a Fidelis update.
 */

const NO_SUBSCRIPTION = (provider: string, why: string) => `${provider} documents no sign-in that lets other apps use a subscription for their requests (${why}). Use an API key from the provider's console.`;

/**
 * Account sign-in is offered only where the provider documents it for third-party apps and for AI requests
 * (checked October 2026): OpenAI's Sign in with ChatGPT with plan usage (developers.openai.com/siwc).
 * The xAI, Qwen, DeepSeek and Kimi APIs are OpenAI-compatible (chat completions with a bearer key).
 */
export const AI_PROVIDERS: AiProviderInfo[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    keyHint: 'sk-…',
    requiresEndpoint: false,
    models: [],
    account: {
      label: 'ChatGPT account',
      action: 'Continue with ChatGPT',
      billing:
        'AI requests use your ChatGPT plan instead of API billing, within the weekly share you allow Fidelis in ChatGPT settings. OpenAI offers plan usage on Plus and Pro; in Business, Enterprise and Edu workspaces the admin decides (External access).',
    },
    features: ['Models listed by the provider', 'JSON output', 'ChatGPT plan sign-in'],
    consoleUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'google',
    label: 'Google Gemini',
    keyHint: 'AIza…',
    requiresEndpoint: false,
    models: [],
    accountUnavailable:
      'Google offers no sign-in that lets other apps use a Google AI Pro or Gemini subscription. Gemini API sign-in with OAuth bills a Google Cloud project like an API key and needs your organisation’s own OAuth client: use an API key from that project.',
    features: ['Models listed by the provider', 'JSON output'],
    consoleUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    keyHint: 'sk-ant-…',
    requiresEndpoint: false,
    models: [],
    accountUnavailable: 'Anthropic does not allow third-party apps to offer Claude.ai sign-in or to use Claude Free, Pro, Max, Team or Enterprise plans for their requests. Use an API key from the Claude Console.',
    features: ['Models listed by the provider'],
    consoleUrl: 'https://platform.claude.com/settings/keys',
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    keyHint: 'xai-…',
    requiresEndpoint: false,
    models: [],
    endpoints: [
      { value: 'https://api.x.ai/v1', label: 'Global (api.x.ai)' },
      { value: 'https://us.api.x.ai/v1', label: 'United States (us.api.x.ai)' },
    ],
    accountUnavailable: NO_SUBSCRIPTION('xAI', 'signing in with X or xAI only identifies you; SuperGrok and X Premium do not pay for API requests'),
    features: ['Models listed by the provider', 'Reasoning effort, where the model lists it', 'JSON output'],
    consoleUrl: 'https://console.x.ai',
  },
  {
    id: 'qwen',
    label: 'Alibaba Qwen (Model Studio)',
    keyHint: 'sk-…',
    requiresEndpoint: false,
    models: [],
    endpoints: [
      { value: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', label: 'Singapore (international)' },
      { value: 'https://dashscope-us.aliyuncs.com/compatible-mode/v1', label: 'US (Virginia)' },
      { value: 'https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1', label: 'Hong Kong (China)' },
      { value: 'https://dashscope.aliyuncs.com/compatible-mode/v1', label: 'China (Beijing)' },
    ],
    workspaceEndpoint: true,
    accountUnavailable: NO_SUBSCRIPTION(
      'Alibaba Cloud',
      'Qwen OAuth ended on 15 April 2026, and Coding Plan keys (sk-sp-…) may only be used in interactive coding tools, not in apps',
    ),
    features: ['Models listed by the provider', 'Thinking on or off (hybrid Qwen models)', 'Region and workspace endpoints', 'JSON output'],
    consoleUrl: 'https://modelstudio.console.alibabacloud.com',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    keyHint: 'sk-…',
    requiresEndpoint: false,
    models: [],
    accountUnavailable: NO_SUBSCRIPTION('DeepSeek', 'its API uses keys and prepaid balance only'),
    features: ['Models listed by the provider', 'Thinking on or off, with the effort levels the model lists', 'JSON output'],
    consoleUrl: 'https://platform.deepseek.com/api_keys',
  },
  {
    id: 'moonshot',
    label: 'Moonshot Kimi',
    keyHint: 'sk-…',
    requiresEndpoint: false,
    models: [],
    endpoints: [
      { value: 'https://api.moonshot.ai/v1', label: 'International (platform.kimi.ai keys)' },
      { value: 'https://api.moonshot.cn/v1', label: 'China (platform.kimi.com keys)' },
    ],
    accountUnavailable: NO_SUBSCRIPTION('Moonshot', 'Kimi sign-in is for Kimi’s own apps, and Kimi Code membership keys are for coding agents'),
    features: ['Models listed by the provider', 'Reasoning models marked in the list', 'JSON output'],
    consoleUrl: 'https://platform.kimi.ai/console/api-keys',
  },
  {
    id: 'azure-openai',
    label: 'Azure OpenAI',
    keyHint: 'Azure resource key',
    requiresEndpoint: true,
    endpointHint: 'https://<resource>.openai.azure.com',
    models: [],
    freeTextModel: true,
    accountUnavailable: 'Fidelis uses the resource key. Microsoft Entra ID sign-in needs an app registration in your tenant and is not built in.',
    features: ['Deployments listed where the resource allows it', 'JSON output'],
  },
  {
    id: 'custom',
    label: 'Custom endpoint (OpenAI-compatible)',
    keyHint: 'API key or token',
    requiresEndpoint: true,
    endpointHint: 'https://llm.your-company.local/v1',
    models: [],
    accountUnavailable: 'API key or token only.',
    features: ['Models listed by the server', 'JSON output where the server supports it'],
  },
];

/** Alibaba Model Studio workspace domains (region code of the workspace's own domain). */
export const QWEN_WORKSPACE_REGIONS: Record<string, string> = {
  'https://dashscope-intl.aliyuncs.com/compatible-mode/v1': 'ap-southeast-1',
  'https://dashscope-us.aliyuncs.com/compatible-mode/v1': 'us-east-1',
  'https://cn-hongkong.dashscope.aliyuncs.com/compatible-mode/v1': 'cn-hongkong',
  'https://dashscope.aliyuncs.com/compatible-mode/v1': 'cn-beijing',
};

/** The workspace-dedicated base URL of a Model Studio workspace in the region of `regionEndpoint`. */
export function qwenWorkspaceEndpoint(regionEndpoint: string, workspaceId: string): string | null {
  const region = QWEN_WORKSPACE_REGIONS[regionEndpoint];
  const id = workspaceId.trim().toLowerCase();
  return region && /^[a-z0-9][a-z0-9-]{0,62}$/.test(id) ? `https://${id}.${region}.maas.aliyuncs.com/compatible-mode/v1` : null;
}

/** The region (its shared base URL) and workspace ID of a Model Studio base URL. */
export function parseQwenEndpoint(endpoint: string): { region: string; workspace: string } {
  const match = /^https:\/\/([a-z0-9][a-z0-9-]*)\.([a-z0-9-]+)\.maas\.aliyuncs\.com\/compatible-mode\/v1$/.exec(trimSlash(endpoint));
  const region = match && Object.keys(QWEN_WORKSPACE_REGIONS).find((url) => QWEN_WORKSPACE_REGIONS[url] === match[2]);
  if (match && region) return { region, workspace: match[1] };
  return { region: QWEN_WORKSPACE_REGIONS[trimSlash(endpoint)] ? trimSlash(endpoint) : Object.keys(QWEN_WORKSPACE_REGIONS)[0], workspace: '' };
}

/** The base URL requests go to: the chosen endpoint, or the provider's first (default) one. */
export function baseUrl(s: Pick<AiSettings, 'provider' | 'endpoint'>): string {
  if (s.provider === 'openai') return 'https://api.openai.com/v1';
  if (s.provider === 'deepseek') return 'https://api.deepseek.com';
  const options = AI_PROVIDERS.find((p) => p.id === s.provider)?.endpoints;
  return trimSlash(s.endpoint) || options?.[0]?.value || '';
}

/** Where ChatGPT users see and change how much of their plan Fidelis may use. */
export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage';

/** The provider answered with an error (or not with what was asked). */
export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The model is unknown, retired or not available to this key. */
    readonly modelUnavailable = false,
  ) {
    super(message);
  }
}

/** The user cancelled the QA run while the request was waiting for its answer. */
export class AiCancelledError extends AiProviderError {
  constructor() {
    super('The AI request was cancelled.', 0);
  }
}

export interface AiCompletion {
  text: string;
  inputTokens: number;
  outputTokens: number;
}

const ANTHROPIC_VERSION = '2023-06-01';
const AZURE_API_VERSION = '2024-10-21';
/** OpenAI models that do not take a chat prompt (embeddings, speech, images, moderation...). */
const NOT_CHAT = /embed|tts|whisper|dall-e|gpt-image|image|audio|realtime|transcribe|moderation|speech|search|computer-use|sora|davinci|babbage/i;

const trimSlash = (url: string) => url.trim().replace(/\/+$/, '');

/** Rate limits and overloaded or failing servers: asked again after these pauses (tests set them to 0). */
export const retryPolicy = { delaysMs: [2_000, 8_000] };
const RETRY_STATUS = new Set([408, 429, 500, 502, 503, 504, 529]);
/** The account has no credit or quota left: asking again does not help. */
const NO_CREDIT = /insufficient_quota|insufficient balance|credit balance|no credits|billing|quota exceeded|exceeded your current quota|arrearage|subscription_sharing_usage_limit_exceeded/i;
/** Some providers answer a wrong key with 400 (xAI) instead of 401. */
const KEY_REJECTED = /incorrect api key|invalid api key|invalid_api_key|invalid authentication|authentication fails|api key not valid/i;
/** Keys only work in the region (platform) where they were created. */
const REGION_BOUND: Partial<Record<AiProviderId, string>> = {
  qwen: ' Model Studio keys only work in the region where they were created: check the region (and workspace) in AI Settings.',
  moonshot: ' Kimi keys from platform.kimi.ai work with the international endpoint, keys from platform.kimi.com with the China endpoint.',
};

/** ChatGPT plan usage errors (developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery). */
const PLAN_ERRORS: Record<string, string> = {
  subscription_sharing_usage_limit_exceeded: `The ChatGPT plan usage limit for Fidelis has been reached. See or change it under Manage usage (${CHATGPT_USAGE_URL}).`,
  subscription_sharing_user_not_eligible:
    'ChatGPT plan usage is not available for this account or workspace (plan, workspace admin setting or policy). Use an OpenAI API key instead, or ask your ChatGPT workspace admin.',
  subscription_sharing_usage_unavailable: 'ChatGPT could not check your plan usage just now. Try again later.',
  subscription_sharing_user_unavailable: 'ChatGPT could not check your account just now. Try again later.',
  subscription_sharing_invalid_user: 'ChatGPT did not accept the sign-in. Sign in again in AI Settings.',
  subscription_sharing_route_not_supported: 'ChatGPT plan usage does not allow this request.',
  chatpass_v2_scope_not_authorized: 'The ChatGPT sign-in does not allow this request. Disconnect and sign in again in AI Settings, or use an API key.',
  chatpass_v2_invalid_authorization_context: 'The ChatGPT sign-in does not allow this request. Disconnect and sign in again in AI Settings, or use an API key.',
};

function planError(code: string | undefined, message: string, param?: string): string | undefined {
  if (code === 'subscription_sharing_unsupported_capability') return `ChatGPT plan usage does not support part of this request${param ? ` (${param})` : ''}: ${message}`;
  return code ? PLAN_ERRORS[code] : undefined;
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function errorText(body: string): string {
  try {
    const json = JSON.parse(body) as { error?: { message?: string } | string; message?: string; detail?: unknown };
    return (typeof json.error === 'string' ? json.error : json.error?.message) ?? json.message ?? (typeof json.detail === 'string' ? json.detail : '');
  } catch {
    return body.slice(0, 300);
  }
}

function errorCode(body: string): { code?: string; param?: string } {
  try {
    const json = JSON.parse(body) as { error?: { code?: string; param?: string } };
    return { code: json.error?.code, param: json.error?.param };
  } catch {
    return {};
  }
}

/** How one request is sent: sign-in, time limit and the run's cancellation. */
export interface CallOptions {
  auth?: AiAuthMethod;
  timeoutSeconds?: number;
  signal?: AbortSignal;
}

async function call<T>(transport: AiTransport, provider: AiProviderId, url: string, method: 'GET' | 'POST', body?: unknown, options: CallOptions = {}): Promise<T> {
  const { auth = 'apiKey', timeoutSeconds, signal } = options;
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (provider === 'anthropic') headers['anthropic-version'] = ANTHROPIC_VERSION;
  const request = {
    url,
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers,
    ...(auth === 'account' ? { auth: 'account' as const } : {}),
    ...(timeoutSeconds ? { timeoutMs: timeoutSeconds * 1000 } : {}),
  };
  const started = Date.now();
  const send = async () => {
    if (signal?.aborted) throw new AiCancelledError();
    try {
      return await transport.request(provider, request, signal);
    } catch (error) {
      if (signal?.aborted) throw new AiCancelledError();
      throw error;
    }
  };
  let response = await send();
  let attempts = 1;
  for (const delay of retryPolicy.delaysMs) {
    if (!RETRY_STATUS.has(response.status) || NO_CREDIT.test(response.body)) break;
    logWarning('ai', 'AI provider busy or rate limited: asking again', { context: { provider, status: response.status, attempt: attempts, delayMs: delay } });
    await pause(delay);
    response = await send();
    attempts++;
  }
  if (response.status < 200 || response.status >= 300) {
    const message = errorText(response.body) || `HTTP ${response.status}`;
    const modelUnavailable = /model/i.test(message) && /(not found|does not exist|deprecat|decommission|no longer|not available|not supported|unsupported|invalid model|retired)/i.test(message);
    const { code, param } = errorCode(response.body);
    const text = auth === 'account'
      ? planError(code, message, param) ?? (response.status === 401 || response.status === 403 ? `ChatGPT refused the request with this sign-in (${message}).` : message)
      : response.status === 401 || response.status === 403 || (response.status === 400 && KEY_REJECTED.test(message))
        ? `The provider rejected the API key (${message}).${response.status === 401 ? REGION_BOUND[provider] ?? '' : ''}`
        : response.status === 402 || (response.status === 429 && NO_CREDIT.test(response.body))
          ? `The provider account has no credit or quota left: ${message} Add credit in the provider's billing settings, then try again.`
          : response.status === 429
            ? `The provider's rate limit was reached (${message}). Try again later or lower the requests per minute in AI Settings.`
            : message;
    const failure = new AiProviderError(text, response.status, modelUnavailable);
    // URL host, status and timing only: request and reply bodies can hold segment text.
    logError('ai', `AI request failed with HTTP ${response.status}`, { error: failure, context: { provider, auth, code, host: /^https?:\/\/([^/?#]+)/i.exec(url)?.[1], attempts, elapsedMs: Date.now() - started } });
    throw failure;
  }
  // Streamed answers (ChatGPT plan usage) are read by the caller.
  if (/^\s*(event|data):/.test(response.body)) return response.body as T;
  try {
    return JSON.parse(response.body) as T;
  } catch {
    throw new AiProviderError('The provider sent an answer that is not JSON.', response.status);
  }
}

const viaAccount = (s: AiSettings) => s.provider === 'openai' && s.method === 'account';
const callOptions = (s: AiSettings, signal?: AbortSignal): CallOptions => ({ auth: viaAccount(s) ? 'account' : 'apiKey', timeoutSeconds: s.limits.requestTimeoutSeconds, signal });

/** Models that do not take a chat prompt, on providers whose lists mix every kind of model. */
const NOT_CHAT_QWEN = /embed|rerank|tts|asr|audio|speech|image|wan[x\d]|paraformer|sambert|cosyvoice|realtime|livetranslate|ocr/i;

/** The request fields that set reasoning on providers that document one switch for it. */
export function reasoningFields(s: Pick<AiSettings, 'provider' | 'reasoning'>): Record<string, unknown> {
  const r = s.reasoning;
  if (!r) return {};
  switch (s.provider) {
    case 'xai':
      return { reasoning_effort: r };
    case 'deepseek':
      return r === 'off' ? { thinking: { type: 'disabled' } } : { thinking: { type: 'enabled' }, ...(r === 'on' ? {} : { reasoning_effort: r }) };
    case 'qwen':
      return { enable_thinking: r !== 'off' };
    default:
      return {};
  }
}

/** Reasoning choices for a model: what its list says, or the documented on/off switch of the provider. */
export function reasoningChoices(provider: AiProviderId, model: AiModelInfo | undefined): AiReasoningInfo | undefined {
  if (provider === 'qwen') return { levels: ['on'], canDisable: true };
  if (provider === 'deepseek') return { levels: model?.reasoning?.levels.length ? model.reasoning.levels : ['on'], default: model?.reasoning?.default, canDisable: true };
  return model?.reasoning && (model.reasoning.levels.length > 0 || model.reasoning.canDisable) ? model.reasoning : undefined;
}

/** The models this key (or ChatGPT plan) can use, newest first where the provider says when they were released. */
export async function listModels(s: AiSettings, transport: AiTransport): Promise<AiModelInfo[]> {
  const options = callOptions(s);
  if (viaAccount(s)) {
    // ChatGPT plan: the account's own catalog in the server's order; "list" entries are the ones to offer.
    const json = await call<{ models?: { slug: string; display_name?: string; visibility?: string }[] }>(transport, 'openai', 'https://api.openai.com/v1/models', 'GET', undefined, options);
    return (json.models ?? []).filter((m) => m.visibility === 'list').map((m) => ({ id: m.slug, label: m.display_name ?? m.slug }));
  }
  switch (s.provider) {
    case 'xai': {
      // Chat and image-understanding models available to this key, with the reasoning efforts each accepts.
      type Grok = { id: string; created?: number; aliases?: string[]; input_modalities?: string[]; output_modalities?: string[]; capabilities?: { reasoning_effort?: string[]; default_reasoning_effort?: string | null } };
      const json = await call<{ models?: Grok[] }>(transport, 'xai', `${baseUrl(s)}/language-models`, 'GET', undefined, options);
      return (json.models ?? [])
        .filter((m) => !m.output_modalities || m.output_modalities.includes('text'))
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map((m) => ({
          id: m.id,
          label: m.aliases?.length ? `${m.id} (also ${m.aliases.join(', ')})` : m.id,
          features: [m.capabilities?.reasoning_effort?.length ? 'Reasoning' : '', m.input_modalities?.includes('image') ? 'Image input' : ''].filter(Boolean),
          reasoning: m.capabilities?.reasoning_effort?.length ? { levels: m.capabilities.reasoning_effort, default: m.capabilities.default_reasoning_effort ?? undefined } : undefined,
        }));
    }
    case 'deepseek': {
      type Seek = { id: string; name?: string; context_window?: number; input_modalities?: string[]; effort?: { supported_levels?: string[]; default_level?: string } };
      const json = await call<{ data?: Seek[] }>(transport, 'deepseek', `${baseUrl(s)}/models`, 'GET', undefined, options);
      return (json.data ?? []).map((m) => ({
        id: m.id,
        label: m.name && m.name !== m.id ? `${m.name} · ${m.id}` : m.id,
        features: [m.effort?.supported_levels?.length ? 'Thinking' : '', m.input_modalities?.includes('image') ? 'Image input' : '', m.context_window ? `${formatTokens(m.context_window)} context` : ''].filter(Boolean),
        reasoning: m.effort?.supported_levels?.length ? { levels: m.effort.supported_levels, default: m.effort.default_level, canDisable: true } : undefined,
      }));
    }
    case 'moonshot': {
      type Kimi = { id: string; created?: number; context_length?: number; supports_image_in?: boolean; supports_reasoning?: boolean };
      const json = await call<{ data?: Kimi[] }>(transport, 'moonshot', `${baseUrl(s)}/models`, 'GET', undefined, options);
      return (json.data ?? [])
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map((m) => ({
          id: m.id,
          label: m.id,
          features: [m.supports_reasoning ? 'Reasoning' : '', m.supports_image_in ? 'Image input' : '', m.context_length ? `${formatTokens(m.context_length)} context` : ''].filter(Boolean),
        }));
    }
    case 'qwen': {
      const json = await call<{ data?: { id: string; created?: number }[] }>(transport, 'qwen', `${baseUrl(s)}/models`, 'GET', undefined, options);
      return (json.data ?? [])
        .filter((m) => !NOT_CHAT_QWEN.test(m.id))
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0) || a.id.localeCompare(b.id))
        .map((m) => ({ id: m.id, label: m.id }));
    }
    case 'openai':
    case 'custom': {
      const json = await call<{ data?: { id: string; created?: number }[] }>(transport, s.provider, `${baseUrl(s)}/models`, 'GET', undefined, options);
      return (json.data ?? [])
        .filter((m) => s.provider === 'custom' || !NOT_CHAT.test(m.id))
        .sort((a, b) => (b.created ?? 0) - (a.created ?? 0))
        .map((m) => ({ id: m.id, label: m.id }));
    }
    case 'anthropic': {
      const models: { id: string; display_name?: string; created_at?: string }[] = [];
      let after: string | undefined;
      do {
        const json = await call<{ data?: typeof models; has_more?: boolean; last_id?: string }>(
          transport,
          'anthropic',
          `https://api.anthropic.com/v1/models?limit=1000${after ? `&after_id=${encodeURIComponent(after)}` : ''}`,
          'GET',
          undefined,
          options,
        );
        models.push(...(json.data ?? []));
        after = json.has_more ? json.last_id : undefined;
      } while (after);
      return models.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? '')).map((m) => ({ id: m.id, label: m.display_name ?? m.id }));
    }
    case 'google': {
      const models: { name: string; displayName?: string; supportedGenerationMethods?: string[] }[] = [];
      let token: string | undefined;
      do {
        const json = await call<{ models?: typeof models; nextPageToken?: string }>(
          transport,
          'google',
          `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`,
          'GET',
          undefined,
          options,
        );
        models.push(...(json.models ?? []));
        token = json.nextPageToken;
      } while (token);
      return models.filter((m) => m.supportedGenerationMethods?.includes('generateContent')).map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName ?? m.name }));
    }
    case 'azure-openai': {
      // Deployment names are the customer's own; newer resources do not list them (404), so the name can also be
      // typed. A rejected key, a quota or a network problem is reported, not shown as an empty list.
      try {
        const json = await call<{ data?: { id: string; model?: string }[] }>(transport, 'azure-openai', `${trimSlash(s.endpoint)}/openai/deployments?api-version=2022-12-01`, 'GET', undefined, options);
        return (json.data ?? []).map((d) => ({ id: d.id, label: d.model ? `${d.id} (${d.model})` : d.id }));
      } catch (error) {
        if (error instanceof AiProviderError && (error.status === 404 || error.status === 400)) return [];
        throw error;
      }
    }
  }
}

/** One prompt, one answer (asked for as JSON). */
export async function complete(s: AiSettings, transport: AiTransport, prompt: { system: string; user: string; maxTokens: number }, signal?: AbortSignal): Promise<AiCompletion> {
  if (!s.model.trim()) throw new AiProviderError('Choose a model in AI Settings.', 0);
  const options = callOptions(s, signal);
  if (viaAccount(s)) {
    // ChatGPT plan usage: Responses API only, streamed and not stored; no temperature or token limit
    // (rejected on this route); the system prompt as instructions (system items are rejected).
    const stream = await call<string>(
      transport,
      'openai',
      'https://api.openai.com/v1/responses',
      'POST',
      { model: s.model, instructions: prompt.system, input: [{ role: 'user', content: prompt.user }], store: false, stream: true },
      options,
    );
    return readResponseStream(stream);
  }
  switch (s.provider) {
    case 'openai':
    case 'custom':
    case 'azure-openai':
    case 'xai':
    case 'qwen':
    case 'deepseek':
    case 'moonshot': {
      const url =
        s.provider === 'azure-openai'
          ? `${trimSlash(s.endpoint)}/openai/deployments/${encodeURIComponent(s.model)}/chat/completions?api-version=${AZURE_API_VERSION}`
          : `${baseUrl(s)}/chat/completions`;
      // No temperature or token limit: current reasoning models reject non-default values.
      // Reasoning text (reasoning_content) is not read: only the answer in content counts.
      const body: Record<string, unknown> = {
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        response_format: { type: 'json_object' },
        ...reasoningFields(s),
      };
      if (s.provider !== 'azure-openai') body.model = s.model;
      type Chat = { choices?: { message?: { content?: string; refusal?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      let json: Chat;
      try {
        json = await call<Chat>(transport, s.provider, url, 'POST', body, options);
      } catch (error) {
        // Some OpenAI-compatible servers (and some models in thinking mode) refuse response_format: ask again without it.
        if (!(error instanceof AiProviderError) || error.status !== 400 || !/response_format|json/i.test(error.message)) throw error;
        delete body.response_format;
        json = await call<Chat>(transport, s.provider, url, 'POST', body, options);
      }
      const message = json.choices?.[0]?.message;
      if (message?.refusal) throw new AiProviderError(`The model declined: ${message.refusal}`, 200);
      return { text: message?.content ?? '', inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: json.usage?.completion_tokens ?? 0 };
    }
    case 'anthropic': {
      const json = await call<{ content?: { type: string; text?: string }[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } }>(
        transport,
        'anthropic',
        'https://api.anthropic.com/v1/messages',
        'POST',
        { model: s.model, max_tokens: prompt.maxTokens, system: prompt.system, messages: [{ role: 'user', content: prompt.user }] },
        options,
      );
      if (json.stop_reason === 'refusal') throw new AiProviderError('The model declined this request.', 200);
      const text = (json.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('');
      return { text, inputTokens: json.usage?.input_tokens ?? 0, outputTokens: json.usage?.output_tokens ?? 0 };
    }
    case 'google': {
      const json = await call<{
        candidates?: { content?: { parts?: { text?: string }[] } }[];
        promptFeedback?: { blockReason?: string };
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      }>(transport, 'google', `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.model)}:generateContent`, 'POST', {
        systemInstruction: { parts: [{ text: prompt.system }] },
        contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }, options);
      const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      if (!text && json.promptFeedback?.blockReason) throw new AiProviderError(`The provider blocked the request (${json.promptFeedback.blockReason}).`, 200);
      return { text, inputTokens: json.usageMetadata?.promptTokenCount ?? 0, outputTokens: json.usageMetadata?.candidatesTokenCount ?? 0 };
    }
  }
}

/**
 * A streamed Responses API answer (server-sent events, read whole by the host). Successful only with
 * response.completed; failure events carry the plan-usage error codes.
 */
export function readResponseStream(stream: string): AiCompletion {
  let text = '';
  let completed: { usage?: { input_tokens?: number; output_tokens?: number } } | undefined;
  let failure: { code?: string; message?: string; param?: string } | undefined;
  for (const block of stream.split(/\r?\n\r?\n/)) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
      .join('\n');
    if (!data || data === '[DONE]') continue;
    let event: {
      type?: string;
      delta?: string;
      code?: string;
      message?: string;
      param?: string;
      response?: { error?: { code?: string; message?: string; param?: string }; incomplete_details?: { reason?: string }; usage?: { input_tokens?: number; output_tokens?: number } };
    };
    try {
      event = JSON.parse(data);
    } catch {
      continue;
    }
    if (event.type === 'response.output_text.delta') text += event.delta ?? '';
    else if (event.type === 'response.completed') completed = event.response;
    else if (event.type === 'response.failed') failure = event.response?.error ?? {};
    else if (event.type === 'error') failure = { code: event.code, message: event.message, param: event.param };
    else if (event.type === 'response.incomplete') failure = { message: `the answer was cut off (${event.response?.incomplete_details?.reason ?? 'incomplete'})` };
  }
  if (failure) {
    const message = failure.message ?? 'the request failed';
    throw new AiProviderError(planError(failure.code, message, failure.param) ?? `ChatGPT could not answer: ${message}`, 200, failure.param === 'model');
  }
  if (!completed) throw new AiProviderError('The ChatGPT answer stopped before it was complete. Try again.', 200);
  return { text, inputTokens: completed.usage?.input_tokens ?? 0, outputTokens: completed.usage?.output_tokens ?? 0 };
}

const formatTokens = (n: number) => (n >= 1_000_000 ? `${Math.round(n / 100_000) / 10}M` : `${Math.round(n / 1000)}K`);

/** The JSON object in a model answer (models sometimes wrap it in a code fence or a sentence). */
export function parseJsonAnswer<T>(text: string): T {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1)) as T;
    } catch {
      // Fall through to the error below.
    }
  }
  throw new AiProviderError('The model did not answer in the expected format. Try again or choose another model.', 200);
}
