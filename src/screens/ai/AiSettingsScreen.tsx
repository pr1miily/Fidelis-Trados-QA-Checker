import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  KeyRound,
  Layers,
  Lock,
  LogIn,
  LogOut,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Star,
  Trash,
  Workflow,
} from 'lucide-react';
import type { AiAuthMethod, AiConnectionConfig, AiConnectionTestResult, AiFeatureId, AiModelInfo, AiProviderId, AiSettings, AiUsageSnapshot } from '../../models';
import { services } from '../../services';
import { asProvider, providerConfig, setDefaultProvider, withProviderConfig } from '../../services/ai/aiService';
import { CHATGPT_USAGE_URL, parseQwenEndpoint, qwenWorkspaceEndpoint, reasoningChoices } from '../../services/ai/providers';
import { localStore } from '../../services/local/store';
import { Modal } from '../../components/Modal';
import { cx } from '../../lib/cx';
import { formatCompact, formatNumber, formatRelativeDay } from '../../lib/format';
import { useAppStore } from '../../state/appStore';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Badges';
import { Meter } from '../../components/DataViz';
import { Checkbox, Field, NumberInput, SegmentedControl, Select, TextInput, Toggle } from '../../components/FormControls';
import { Card, PageHeader } from '../../components/Layout';

type ModelState = { state: 'idle' } | { state: 'loading' } | { state: 'ready'; list: AiModelInfo[] } | { state: 'error'; message: string };

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const levelLabel = (level: string) => (level === 'on' ? 'On' : level === 'off' ? 'Off' : level.charAt(0).toUpperCase() + level.slice(1));

export function AiSettingsScreen() {
  const saved = useAppStore((s) => s.aiSettings);
  const saveAiSettings = useAppStore((s) => s.saveAiSettings);
  const toast = useAppStore((s) => s.toast);
  const confirm = useAppStore((s) => s.confirm);
  const connections = useAppStore((s) => s.aiConnections);
  const navigate = useAppStore((s) => s.navigate);
  const refreshAiConnections = useAppStore((s) => s.refreshAiConnections);
  const [connecting, setConnecting] = useState<AiProviderId | null>(null);
  const [welcome, setWelcome] = useState(false);
  const providers = useMemo(() => services.ai.listProviders(), []);
  const features = useMemo(() => services.ai.listFeatures(), []);
  const [draft, setDraft] = useState<AiSettings>(saved);
  // The provider being configured; the default provider (draft.provider) processes the AI requests.
  const [selected, setSelected] = useState<AiProviderId>(saved.provider);
  // A key typed (or a removal asked) stays bound to the provider it was typed for.
  const [keyEdit, setKeyEdit] = useState<{ provider: AiProviderId; key: string; remove: boolean } | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState<AiProviderId | null>(null);
  const [saving, setSaving] = useState(false);
  const [usage, setUsage] = useState<AiUsageSnapshot | null>(null);
  // The models the provider offers to the stored key (asked from the provider, never a fixed list).
  const [models, setModels] = useState<ModelState>({ state: 'idle' });
  const [typedModel, setTypedModel] = useState(false);
  const available = services.ai.available !== false;

  const lastSaved = useRef(saved);
  useEffect(() => {
    // A key stored by a test changes only the key hint: unsaved edits (and the test result) stay.
    const onlyHint = JSON.stringify({ ...saved, apiKeyHint: null }) === JSON.stringify({ ...lastSaved.current, apiKeyHint: null });
    setDraft((d) => (onlyHint ? { ...d, apiKeyHint: saved.apiKeyHint } : saved));
    lastSaved.current = saved;
  }, [saved]);

  useEffect(() => {
    void services.ai.getUsage().then(setUsage);
  }, [saved]);

  const providerOf = (id: AiProviderId) => providers.find((p) => p.id === id) ?? providers[0];
  const statusOf = (id: AiProviderId) => connections.find((c) => c.provider === id);
  const set = (patch: Partial<AiSettings>) => setDraft((d) => ({ ...d, ...patch }));
  const setFeature = (id: AiFeatureId, value: boolean) => setDraft((d) => ({ ...d, features: { ...d.features, [id]: value } }));
  const setLimit = (patch: Partial<AiSettings['limits']>) => setDraft((d) => ({ ...d, limits: { ...d.limits, ...patch } }));

  // ---- the provider being configured
  const provider = providerOf(selected);
  const config = providerConfig(draft, selected);
  const ed = asProvider(draft, selected);
  const savedEd = asProvider(saved, selected);
  const setConfig = (patch: Partial<AiConnectionConfig>) => setDraft((d) => withProviderConfig(d, selected, { ...providerConfig(d, selected), ...patch }));
  const apiKey = keyEdit?.provider === selected ? keyEdit.key : '';
  const removeKey = keyEdit?.provider === selected && keyEdit.remove;
  const keyHint = statusOf(selected)?.keyHint ?? null;
  const hasKey = (Boolean(keyHint) && !removeKey) || apiKey.trim().length > 0;
  const account = statusOf(selected)?.account;
  const useAccount = config.method === 'account' && Boolean(provider.account);
  const accountReady = Boolean(account?.connected && account.planUsage);
  const qwen = selected === 'qwen' ? parseQwenEndpoint(config.endpoint) : null;
  // Live services list the models with the stored key; the demo service has its own sample list.
  const canList =
    Boolean(services.ai.listModels) && (useAccount ? accountReady : Boolean(keyHint) && (!provider.requiresEndpoint || /^https:\/\/\S+/.test(savedEd.endpoint)));
  const modelList = models.state === 'ready' ? models.list : !services.ai.listModels && provider.models.length > 0 ? provider.models : null;
  const modelGone = Boolean(models.state === 'ready' && config.model && !models.list.some((m) => m.id === config.model));
  const useModelList = Boolean(modelList && modelList.length > 0);
  const knownModel = !config.model || Boolean(modelList?.some((m) => m.id === config.model)) || modelGone;
  const modelInfo = modelList?.find((m) => m.id === config.model);
  const reasoning = reasoningChoices(selected, modelInfo);

  // ---- the default connection (what the AI requests use)
  const defaultProvider = providerOf(draft.provider);
  const defaultAccount = statusOf(draft.provider)?.account;
  const defaultUsesAccount = draft.method === 'account' && Boolean(defaultProvider.account);
  const defaultKey = Boolean(statusOf(draft.provider)?.keyHint) || (keyEdit?.provider === draft.provider && keyEdit.key.trim().length > 0);
  const defaultReady = defaultUsesAccount ? Boolean(defaultAccount?.connected && defaultAccount.planUsage) : defaultKey;

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved) || Boolean(keyEdit && (keyEdit.key || keyEdit.remove));

  const loadModels = async (settings: AiSettings) => {
    if (!services.ai.listModels) return;
    setModels({ state: 'loading' });
    try {
      setModels({ state: 'ready', list: await services.ai.listModels(settings) });
    } catch (error) {
      setModels({ state: 'error', message: errorText(error) });
    }
  };
  const listSettings = () => ({ ...ed, endpoint: provider.requiresEndpoint ? savedEd.endpoint : ed.endpoint });

  useEffect(() => {
    setTypedModel(false);
    if (canList) void loadModels(listSettings());
    else setModels({ state: 'idle' });
    // Asked again when the provider, its stored key, sign-in or endpoint changes, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canList, selected, keyHint, config.method, provider.requiresEndpoint ? savedEd.endpoint : config.endpoint]);

  const configure = (id: AiProviderId) => {
    setSelected(id);
    setShowKey(false);
  };

  /** "DeepSeek (default) · key stored": what is set up, shown in the provider list. */
  const optionLabel = (id: AiProviderId) => {
    const c = statusOf(id);
    const signedIn = c?.account.connected && c.account.planUsage;
    const state = [c?.keyHint ? 'key stored' : '', signedIn ? 'signed in' : ''].filter(Boolean).join(', ');
    return `${providerOf(id).label}${id === draft.provider ? ' (default)' : ''}${state ? ` · ${state}` : ''}`;
  };

  const changeMethod = (method: AiAuthMethod) => {
    // Each sign-in keeps its own model: a ChatGPT plan and an API key do not offer the same ones.
    setDraft((d) => {
      const current = providerConfig(d, selected);
      const remembered = { ...d.models, [`${selected}:${current.method}`]: current.model };
      return withProviderConfig({ ...d, models: remembered }, selected, { ...current, method, model: remembered[`${selected}:${method}`] ?? '', reasoning: '', lastTest: undefined });
    });
  };

  const makeDefault = (id: AiProviderId) => {
    setDraft((d) => setDefaultProvider(d, id));
    toast({ tone: 'info', title: `${providerOf(id).label} will be the default`, description: 'Save the settings to use it for AI requests. The other providers keep their keys and settings.' });
  };

  const connect = async (id: AiProviderId) => {
    if (!services.ai.connectAccount) return;
    setConnecting(id);
    try {
      const status = await services.ai.connectAccount(id);
      await refreshAiConnections();
      if (status.planUsage) {
        toast({ tone: 'success', title: 'ChatGPT account connected', description: status.email ?? undefined });
        // OpenAI's guidelines: say once, at the first sign-in, that requests now use the ChatGPT plan.
        if (!localStore.read('chatgptPlanWelcomeShown', false)) setWelcome(true);
      } else {
        toast({ tone: 'warning', title: 'Signed in, but plan usage was not allowed', description: 'Fidelis can only use your ChatGPT plan when you allow it at sign-in. Sign in again and allow it, or use an API key.' });
      }
    } catch (error) {
      if (/cancelled\.$/.test(errorText(error))) toast({ tone: 'info', title: 'ChatGPT sign-in cancelled' });
      else toast({ tone: 'error', title: 'ChatGPT sign-in did not finish', description: errorText(error), error, component: 'ai' });
    } finally {
      setConnecting(null);
    }
  };

  const disconnect = async (id: AiProviderId) => {
    const ok = await confirm({
      title: 'Disconnect your ChatGPT account?',
      message: 'Fidelis signs out at OpenAI and deletes the sign-in from this computer. AI requests that use your ChatGPT plan stop until you sign in again. A stored API key stays.',
      confirmLabel: 'Disconnect',
      tone: 'danger',
    });
    if (!ok || !services.ai.disconnectAccount) return;
    try {
      const { revoked } = await services.ai.disconnectAccount(id);
      await refreshAiConnections();
      if (revoked) toast({ tone: 'success', title: 'ChatGPT account disconnected' });
      else toast({ tone: 'warning', title: 'Disconnected on this computer only', description: 'OpenAI did not confirm the sign-out. You can also disconnect Fidelis in your ChatGPT settings.' });
    } catch (error) {
      toast({ tone: 'error', title: 'Could not disconnect', description: errorText(error), error, component: 'ai' });
    }
  };

  /** Tests one provider's connection (its stored or typed key, or its account) by listing its models. */
  const test = async (id: AiProviderId) => {
    setTesting(id);
    const typed = keyEdit?.provider === id && keyEdit.key.trim() ? keyEdit.key.trim() : undefined;
    const result: AiConnectionTestResult = await services.ai.testConnection(asProvider(draft, id), typed);
    setTesting(null);
    setDraft((d) => withProviderConfig(d, id, { ...providerConfig(d, id), lastTest: result }));
    if (typed) {
      // The test stored the typed key: it is no longer pending.
      setKeyEdit(null);
      await refreshAiConnections();
    }
    if (id === selected && services.ai.listModels && result.ok) void loadModels({ ...asProvider(draft, id) });
  };

  const save = async () => {
    setSaving(true);
    try {
      await saveAiSettings(draft, keyEdit?.remove ? null : keyEdit?.key.trim() ? keyEdit.key.trim() : undefined, keyEdit?.provider);
      setKeyEdit(null);
      setShowKey(false);
    } catch (error) {
      toast({ tone: 'error', title: 'AI settings not saved', description: errorText(error), error, component: 'ai' });
    } finally {
      setSaving(false);
    }
  };

  const discard = () => {
    setDraft(saved);
    setKeyEdit(null);
  };

  const status = !draft.enabled
    ? { tone: 'neutral' as const, label: 'Disabled' }
    : !available
      ? { tone: 'warning' as const, label: 'Needs Trados Studio' }
      : !defaultReady
        ? { tone: 'warning' as const, label: defaultUsesAccount ? (defaultAccount?.expired ? 'ChatGPT sign-in expired' : 'Needs ChatGPT sign-in') : 'Needs API key' }
        : !draft.model.trim()
          ? { tone: 'warning' as const, label: 'Choose a model' }
          : selected === draft.provider && modelGone
            ? { tone: 'warning' as const, label: 'Model not available' }
            : draft.lastTest?.ok
              ? { tone: 'success' as const, label: services.mode === 'mock' ? 'Connected (simulated)' : 'Connected' }
              : draft.lastTest
                ? { tone: 'warning' as const, label: 'Not connected' }
                : { tone: 'warning' as const, label: 'Not tested' };

  return (
    <div className="page page-ai">
      <PageHeader
        title="AI Settings"
        subtitle={
          available
            ? 'The optional AI review layer. Requests go from this computer straight to the provider you choose, with your own API key or account.'
            : 'AI requests need the Fidelis plug-in in Trados Studio, which keeps the API key. Settings are kept here.'
        }
        actions={<Badge tone={status.tone}>{status.label}</Badge>}
      />

      <section className="ai-explainer card">
        <div className="ai-explainer-text">
          <h2>
            <Sparkles size={16} aria-hidden /> AI is an additional QA layer, not a replacement
          </h2>
          <p>
            Deterministic rules stay the foundation: tags, numbers, placeholders, spacing and terminology are checked the same way every time. The AI layer reviews meaning on top of them,
            catching problems that rules cannot see; every AI finding is labelled with its confidence for a linguist to verify. Fix with AI writes a corrected translation only when you click it.
          </p>
        </div>
        <div className="ai-layers" aria-hidden>
          <div className="ai-layer">
            <Workflow size={16} />
            <div>
              <strong>1 · Rule-based checks</strong>
              <span>Always on · precise · repeatable</span>
            </div>
          </div>
          <div className="ai-layer is-ai">
            <Bot size={16} />
            <div>
              <strong>2 · AI review (optional)</strong>
              <span>Context · meaning · omissions</span>
            </div>
          </div>
          <div className="ai-layer is-human">
            <ShieldCheck size={16} />
            <div>
              <strong>3 · Your review</strong>
              <span>Changes only when you click Fix with AI</span>
            </div>
          </div>
        </div>
      </section>

      <div className="ai-layout">
        <div className="ai-main">
          <Card title="AI assistance" icon={Bot} subtitle="Turn the AI review on and choose the provider that processes it.">
            <div className="setting-row">
              <div>
                <div className="setting-title">Enable AI assistance</div>
                <div className="setting-desc">Adds the “Running AI-assisted checks” step to QA runs and enables the AI-assisted check category.</div>
              </div>
              <Toggle checked={draft.enabled} onChange={(enabled) => set({ enabled })} ariaLabel="Enable AI assistance" />
            </div>
            {draft.enabled && !defaultReady && (
              <div className="inline-note is-warning">
                <CircleAlert size={14} aria-hidden />{' '}
                {defaultUsesAccount
                  ? 'Connect your ChatGPT account (with plan usage allowed); AI checks are skipped until then.'
                  : `Add an API key for ${defaultProvider.label} (the default connection) and test it; AI checks are skipped until a key is stored.`}
              </div>
            )}
            <div className="ai-provider">
              <div className="form-grid">
                <Field
                  label="Provider"
                  className="span-2"
                  help={
                    <>
                      {selected === draft.provider ? 'The default: it processes every AI request.' : 'Not the default: Set as default to use it for AI requests.'}
                      {provider.features?.length ? <span className="field-help-line">{provider.features.join(' · ')}</span> : null}
                    </>
                  }
                >
                  <div className="inline-fields provider-pick">
                    <Select value={selected} onChange={configure} className="grow" aria-label="Provider" options={providers.map((p) => ({ value: p.id, label: optionLabel(p.id) }))} />
                    {selected !== draft.provider && (
                      <Button variant="ghost" icon={Star} onClick={() => makeDefault(selected)}>
                        Set as default
                      </Button>
                    )}
                  </div>
                </Field>
                {provider.account && account?.supported && (
                  <Field label="Sign in with" help={useAccount ? 'Your ChatGPT plan pays; no API billing.' : 'Your own API key, billed to your OpenAI API account.'}>
                    <SegmentedControl<AiAuthMethod>
                      value={config.method}
                      onChange={changeMethod}
                      ariaLabel="Sign in with"
                      options={[
                        { value: 'apiKey', label: 'API key' },
                        { value: 'account', label: provider.account.label },
                      ]}
                    />
                  </Field>
                )}
                {provider.endpoints && !provider.workspaceEndpoint && (
                  <Field label="Region" help="Keys only work on the platform (region) where they were created.">
                    <Select value={config.endpoint || provider.endpoints[0].value} onChange={(endpoint) => setConfig({ endpoint })} aria-label="Region" options={provider.endpoints} />
                  </Field>
                )}
                {qwen && provider.endpoints && (
                  <>
                    <Field label="Region" help="Model Studio keys only work in the region where they were created.">
                      <Select
                        value={qwen.region}
                        onChange={(region) => setConfig({ endpoint: qwen.workspace ? (qwenWorkspaceEndpoint(region, qwen.workspace) ?? region) : region })}
                        aria-label="Region"
                        options={provider.endpoints}
                      />
                    </Field>
                    <Field label="Workspace ID (optional)" help="For the workspace’s own domain ({WorkspaceId}.<region>.maas.aliyuncs.com). Empty: the region’s shared domain.">
                      <TextInput
                        value={qwen.workspace}
                        onChange={(e) => setConfig({ endpoint: e.target.value.trim() ? (qwenWorkspaceEndpoint(qwen.region, e.target.value) ?? qwen.region) : qwen.region })}
                        placeholder="llm-…"
                        className="mono-input"
                        aria-label="Workspace ID"
                        spellCheck={false}
                      />
                    </Field>
                  </>
                )}
                {provider.requiresEndpoint && (
                  <Field label="Endpoint URL" className="span-2">
                    <TextInput value={config.endpoint} onChange={(e) => setConfig({ endpoint: e.target.value })} placeholder={provider.endpointHint} className="mono-input" />
                  </Field>
                )}
                <Field
                  label={provider.freeTextModel ? 'Model or deployment name' : 'Model'}
                  help={
                    models.state === 'loading'
                      ? useAccount
                        ? 'Asking ChatGPT which models your plan offers…'
                        : 'Asking the provider which models this key can use…'
                      : models.state === 'ready'
                        ? [
                            useAccount
                              ? `Using ChatGPT plan · ${models.list.length} model${models.list.length === 1 ? '' : 's'} offered to your plan.`
                              : `${models.list.length} model${models.list.length === 1 ? '' : 's'} offered to this key.`,
                            modelInfo?.features?.length ? modelInfo.features.join(' · ') : '',
                          ]
                            .filter(Boolean)
                            .join(' ')
                        : services.ai.listModels && !canList
                          ? useAccount
                            ? 'Connect your ChatGPT account to list the models your plan offers.'
                            : 'Save or test the API key to list the models it can use.'
                          : undefined
                  }
                >
                  <div className="inline-fields">
                    {useModelList && !typedModel && knownModel ? (
                      <Select
                        value={config.model}
                        onChange={(model) => {
                          if (model === '__custom') setTypedModel(true);
                          else setConfig({ model, reasoning: '' });
                        }}
                        className="grow"
                        aria-label="Model"
                        options={[
                          ...(config.model ? [] : [{ value: '', label: 'Choose a model…' }]),
                          ...(modelGone ? [{ value: config.model, label: `${config.model} (not offered any more)` }] : []),
                          ...modelList!.map((m) => ({ value: m.id, label: m.label === m.id ? m.id : m.label.includes(m.id) ? m.label : `${m.label} · ${m.id}` })),
                          { value: '__custom', label: 'Type a model ID…' },
                        ]}
                      />
                    ) : (
                      <TextInput
                        value={config.model}
                        onChange={(e) => setConfig({ model: e.target.value })}
                        placeholder={provider.freeTextModel ? 'Your deployment name' : 'Exact model ID from your provider'}
                        className="grow mono-input"
                        aria-label="Model ID"
                      />
                    )}
                    {services.ai.listModels && (
                      <Button variant="ghost" icon={RefreshCw} loading={models.state === 'loading'} disabled={!canList} onClick={() => void loadModels(listSettings())} title="Ask the provider again which models this key can use">
                        Refresh
                      </Button>
                    )}
                  </div>
                </Field>
                {reasoning && (
                  <Field label="Reasoning" help="More reasoning: slower answers, more tokens.">
                    <Select
                      value={config.reasoning}
                      onChange={(value) => setConfig({ reasoning: value })}
                      aria-label="Reasoning"
                      options={[
                        { value: '', label: `Model default${reasoning.default ? ` (${levelLabel(reasoning.default)})` : ''}` },
                        ...(reasoning.canDisable ? [{ value: 'off', label: 'Off' }] : []),
                        ...reasoning.levels.map((level) => ({ value: level, label: levelLabel(level) })),
                      ]}
                    />
                  </Field>
                )}
                {modelGone && (
                  <div className="inline-note is-warning span-2">
                    <CircleAlert size={14} aria-hidden /> “{config.model}” is not offered to this key any more (retired or not available). Choose another model: AI checks and Fix with AI stop until you do.
                  </div>
                )}
                {models.state === 'error' && (
                  <div className="inline-note is-warning span-2">
                    <CircleAlert size={14} aria-hidden /> The models could not be listed: {models.message}
                  </div>
                )}
                {useAccount && provider.account && (
                  <div className="account-box span-2">
                    <div className="account-state">
                      {accountReady ? <CircleCheck size={16} className="tone-success-text" aria-hidden /> : <CircleAlert size={16} className="tone-warning-text" aria-hidden />}
                      <div>
                        <strong>{accountReady ? 'Using ChatGPT plan' : account?.expired ? 'ChatGPT sign-in expired' : account?.connected ? 'Signed in, plan usage not allowed' : 'No ChatGPT account connected'}</strong>
                        <span className="muted">
                          {account?.email ?? (connecting === provider.id ? 'Finish the sign-in in your browser (Fidelis waits up to 5 minutes). The first time, the browser may ask you to sign in twice: finish both.' : 'Sign in with your ChatGPT account. Fidelis never sees your password.')}
                        </span>
                      </div>
                    </div>
                    <p className="account-note">{provider.account.billing}</p>
                    <div className="account-actions">
                      <Button variant={account?.connected ? 'ghost' : 'primary'} icon={LogIn} loading={connecting === provider.id} disabled={connecting !== null} onClick={() => void connect(provider.id)}>
                        {account?.connected ? 'Sign in again' : provider.account.action}
                      </Button>
                      {connecting === provider.id && services.ai.cancelConnectAccount && (
                        <Button variant="ghost" onClick={() => void services.ai.cancelConnectAccount?.(provider.id)}>
                          Cancel
                        </Button>
                      )}
                      {(account?.connected || account?.expired) && (
                        <Button variant="ghost" icon={LogOut} onClick={() => void disconnect(provider.id)}>
                          Disconnect
                        </Button>
                      )}
                      <a href={CHATGPT_USAGE_URL} target="_blank" rel="noreferrer">
                        Manage usage <ExternalLink size={12} aria-hidden />
                      </a>
                    </div>
                  </div>
                )}
                {useAccount && (
                  <div className="span-2">
                    <Checkbox
                      checked={draft.fallbackToApiKey}
                      onChange={(fallbackToApiKey) => set({ fallbackToApiKey })}
                      label="Offer my OpenAI API key when the ChatGPT plan cannot be used"
                      description="Fidelis asks every time before it uses the API key, which is billed to your API account. Off: AI checks are skipped instead."
                    />
                  </div>
                )}
                <Field
                  label={useAccount ? 'API key (optional: only used when you choose it)' : 'API key'}
                  className="span-2"
                  help={
                    keyHint && !removeKey
                      ? `A key is stored (${keyHint}). Enter a new key to replace it.`
                      : `Stored encrypted with Windows data protection by the Trados plug-in. The key is never shown again after saving.${provider.consoleUrl ? ` Create keys at ${provider.consoleUrl}.` : ''}`
                  }
                >
                  <div className="inline-fields">
                    <TextInput
                      type={showKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(e) => setKeyEdit({ provider: selected, key: e.target.value, remove: false })}
                      placeholder={keyHint && !removeKey ? `•••••••••••• ${keyHint}` : provider.keyHint}
                      icon={KeyRound}
                      className="grow mono-input"
                      autoComplete="off"
                      spellCheck={false}
                      aria-label="API key"
                    />
                    <Button variant="ghost" icon={showKey ? EyeOff : Eye} onClick={() => setShowKey(!showKey)} disabled={!apiKey} aria-label={showKey ? 'Hide key' : 'Show key'} title={showKey ? 'Hide key' : 'Show key'} />
                    {keyHint && !removeKey && (
                      <Button variant="ghost" icon={Trash} onClick={() => setKeyEdit({ provider: selected, key: '', remove: true })}>
                        Remove key
                      </Button>
                    )}
                  </div>
                </Field>
              </div>
              <div className="test-row">
                <Button variant="secondary" icon={PlugZap} loading={testing === selected} disabled={(useAccount && !accountReady) || (!useAccount && !hasKey) || testing !== null} onClick={() => void test(selected)}>
                  {useAccount ? 'Test ChatGPT connection' : 'Test connection'}
                </Button>
                {config.lastTest && testing !== selected && (
                  <span className={cx('test-result', config.lastTest.ok ? 'is-ok' : 'is-error')} role="status">
                    {config.lastTest.ok ? <CircleCheck size={15} aria-hidden /> : <CircleAlert size={15} aria-hidden />}
                    <span>
                      {config.lastTest.message}
                      {config.lastTest.latencyMs !== undefined && <span className="muted"> · {config.lastTest.latencyMs} ms</span>}
                      <span className="muted"> · {formatRelativeDay(config.lastTest.testedAt)}</span>
                    </span>
                  </span>
                )}
                {draft.approvedProviders.includes(selected) && (
                  <Button className="test-row-end" variant="ghost" size="sm" onClick={() => set({ approvedProviders: draft.approvedProviders.filter((x) => x !== selected) })} title="Fidelis asks again before it sends segment text to this provider">
                    Withdraw text sharing
                  </Button>
                )}
              </div>
            </div>
          </Card>

          {/* Side by side; one column on narrow screens (.grid-2). */}
          <div className="grid-2">
            <Card
              title="AI findings"
              icon={Layers}
              subtitle="What each AI finding includes. Which AI checks run, and their severity, is set in the QA profile (QA Configuration, AI-assisted checks)."
              actions={
                <Button variant="ghost" size="sm" onClick={() => navigate('config')}>
                  Open QA Configuration
                </Button>
              }
            >
              <ul className="feature-list">
                {features.map((feature) => (
                  <li key={feature.id} className={cx('feature-item', !draft.features[feature.id] && 'is-off')}>
                    <Toggle checked={draft.features[feature.id]} onChange={(value) => setFeature(feature.id, value)} size="sm" ariaLabel={feature.label} disabled={!draft.enabled} />
                    <div className="feature-text">
                      <div className="feature-title">
                        {feature.label}
                        {feature.state !== 'available' && <Badge tone={feature.state === 'preview' ? 'accent' : 'neutral'}>{feature.state === 'preview' ? (services.mode === 'mock' ? 'Preview · mock' : 'Preview') : 'Planned'}</Badge>}
                      </div>
                      <div className="feature-desc">{feature.description}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>

            <Card title="Data sent to the provider" icon={Lock} subtitle="Before the first AI request to a provider, Fidelis asks you to confirm that your organization and the content owner allow sending segment text to it.">
              <div className="form-stack">
                <Field label="Segments to review">
                  <SegmentedControl<AiSettings['segmentsToSend']>
                    value={draft.segmentsToSend}
                    onChange={(segmentsToSend) => set({ segmentsToSend })}
                    ariaLabel="Segments to review"
                    options={[
                      { value: 'flaggedOnly', label: 'Only segments flagged by rules' },
                      { value: 'allInScope', label: 'All segments in scope' },
                    ]}
                  />
                </Field>
                <Checkbox checked={draft.includeContext} onChange={(includeContext) => set({ includeContext })} label="Include neighbouring segments as context" description="Improves accuracy; sends more text per request." />
                <Field label="Segments per request" help="More segments per request means fewer requests but longer answers.">
                  <NumberInput value={draft.batchSize} onChange={(batchSize) => set({ batchSize })} min={1} max={200} ariaLabel="Segments per request" />
                </Field>
              </div>
            </Card>
          </div>

          <Card title="Usage limits" icon={Gauge}>
            <div className="form-grid">
              <Field label="Max segments per QA run">
                <NumberInput value={draft.limits.maxSegmentsPerRun} onChange={(v) => setLimit({ maxSegmentsPerRun: v })} min={1} max={1_000_000} width={140} unit="segments" ariaLabel="Max segments per QA run" />
              </Field>
              <Field label="Monthly token budget">
                <NumberInput value={draft.limits.monthlyTokenBudget} onChange={(v) => setLimit({ monthlyTokenBudget: v })} min={0} step={100000} width={160} unit="tokens" ariaLabel="Monthly token budget" />
              </Field>
              <Field label="Max requests per minute">
                <NumberInput value={draft.limits.maxRequestsPerMinute} onChange={(v) => setLimit({ maxRequestsPerMinute: v })} min={1} max={10000} width={120} unit="/ min" ariaLabel="Max requests per minute" />
              </Field>
              <Field label="Time limit per request" help="A request that takes longer is stopped and reported. Cancelling a QA run also stops the request in progress.">
                <NumberInput value={draft.limits.requestTimeoutSeconds} onChange={(v) => setLimit({ requestTimeoutSeconds: v })} min={10} max={1800} width={120} unit="s" ariaLabel="Time limit per request" />
              </Field>
            </div>
            <Checkbox checked={draft.limits.stopWhenBudgetReached} onChange={(v) => setLimit({ stopWhenBudgetReached: v })} label="Skip AI checks when a limit is reached" description="Rule-based checks always complete; only the AI step is skipped." />
          </Card>
        </div>

        <aside className="ai-side">
          <Card title="Status">
            <dl className="deflist deflist-1 compact">
              <div className="deflist-row">
                <dt>AI assistance</dt>
                <dd>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </dd>
              </div>
              <div className="deflist-row">
                <dt>Default provider</dt>
                <dd>{defaultProvider.label}</dd>
              </div>
              <div className="deflist-row">
                <dt>Model</dt>
                <dd className="mono small">{draft.model || '—'}</dd>
              </div>
              <div className="deflist-row">
                <dt>Sign-in</dt>
                <dd>{defaultUsesAccount ? `ChatGPT plan${defaultAccount?.email ? ` (${defaultAccount.email})` : ''}` : 'API key'}</dd>
              </div>
              <div className="deflist-row">
                <dt>API key</dt>
                <dd>{statusOf(draft.provider)?.keyHint ?? <span className="muted">Not set</span>}</dd>
              </div>
              {draft.reasoning && (
                <div className="deflist-row">
                  <dt>Reasoning</dt>
                  <dd>{levelLabel(draft.reasoning)}</dd>
                </div>
              )}
              {defaultUsesAccount && (
                <div className="deflist-row">
                  <dt>Fallback</dt>
                  <dd>{draft.fallbackToApiKey ? 'API key, after asking' : 'Off'}</dd>
                </div>
              )}
            </dl>
          </Card>
          <Card title="Usage this month" subtitle={usage ? `${usage.periodLabel} · ${services.mode === 'mock' ? 'simulated' : usage.requests === 0 ? 'no requests sent' : 'counted on this computer'}` : undefined}>
            {usage && (
              <div className="usage">
                <div className="usage-row">
                  <span>Tokens</span>
                  <span className="num">
                    {formatCompact(usage.tokensUsed)} / {formatCompact(saved.limits.monthlyTokenBudget)}
                  </span>
                </div>
                <Meter value={usage.tokensUsed} max={saved.limits.monthlyTokenBudget} />
                <dl className="deflist deflist-1 compact">
                  <div className="deflist-row">
                    <dt>Requests</dt>
                    <dd className="num">{formatNumber(usage.requests)}</dd>
                  </div>
                  <div className="deflist-row">
                    <dt>Segments reviewed</dt>
                    <dd className="num">{formatNumber(usage.segmentsReviewed)}</dd>
                  </div>
                </dl>
              </div>
            )}
          </Card>
          <Card title="Privacy & security">
            <ul className="bullet-list">
              <li>API keys are stored encrypted (Windows data protection) and never displayed after saving; requests go only to each provider's own addresses.</li>
              <li>A ChatGPT sign-in happens on OpenAI's own page in your browser. Fidelis keeps only its tokens, encrypted the same way, and sends them only to OpenAI.</li>
              <li>Segment text goes to a provider only after you allowed it for that provider; project files are never uploaded.</li>
              <li>AI changes a translation only when you click Fix with AI; tags stay unchanged and Undo puts the previous text back.</li>
              <li>AI findings are marked with an AI badge, the provider and model, and a confidence score. API costs are billed by your provider; subscriptions do not cover them, except a ChatGPT plan with plan usage.</li>
            </ul>
          </Card>
        </aside>
      </div>

      <Modal
        open={welcome}
        title="You're using your ChatGPT plan"
        onClose={() => {
          localStore.write('chatgptPlanWelcomeShown', true);
          setWelcome(false);
        }}
        footer={
          <Button
            variant="primary"
            onClick={() => {
              localStore.write('chatgptPlanWelcomeShown', true);
              setWelcome(false);
            }}
          >
            Got it
          </Button>
        }
      >
        <p>
          AI requests that Fidelis sends with your ChatGPT account use your ChatGPT plan, not API billing, once you choose ChatGPT account as the sign-in for OpenAI and save. You can see and limit how much of your plan Fidelis may use in{' '}
          <a href={CHATGPT_USAGE_URL} target="_blank" rel="noreferrer">
            ChatGPT settings → Usage
          </a>
          .
        </p>
      </Modal>

      {dirty && (
        <div className="save-bar" role="region" aria-label="Unsaved changes">
          <span>You have unsaved AI settings.</span>
          <Button variant="ghost" icon={RotateCcw} onClick={discard}>
            Discard
          </Button>
          <Button
            variant="primary"
            icon={Save}
            loading={saving}
            onClick={() => {
              if (draft.enabled && !defaultReady)
                toast({
                  tone: 'warning',
                  title: defaultUsesAccount ? 'AI enabled without a ChatGPT sign-in' : `AI enabled without a ${defaultProvider.label} API key`,
                  description: defaultUsesAccount ? 'AI checks will be skipped until your ChatGPT account is connected.' : 'AI checks will be skipped until a key is stored for the default provider.',
                });
              void save();
            }}
          >
            Save settings
          </Button>
        </div>
      )}
    </div>
  );
}
