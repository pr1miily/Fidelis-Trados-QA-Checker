import { useMemo } from 'react';
import type { QaProfile, QaRun } from '../models';
import { configurationsEqual, normalizeConfiguration } from '../qa/configuration';
import { aiReady } from '../services/ai/aiService';
import { useAppStore } from './appStore';

export function useCurrentRun(): QaRun | undefined {
  const runs = useAppStore((s) => s.runs);
  const currentRunId = useAppStore((s) => s.currentRunId);
  return useMemo(() => runs.find((r) => r.id === currentRunId), [runs, currentRunId]);
}

export function useActiveProfile(): QaProfile | undefined {
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  return useMemo(() => profiles.find((p) => p.id === activeProfileId), [profiles, activeProfileId]);
}

/** True when the working configuration differs from the saved profile. */
export function useConfigDirty(): boolean {
  const config = useAppStore((s) => s.config);
  const profile = useActiveProfile();
  return useMemo(() => (profile ? !configurationsEqual(config, normalizeConfiguration(profile.configuration)) : false), [config, profile]);
}

/** AI checks only run when AI assistance is enabled and its sign-in (API key or account) can be used. */
export function useAiActive(): boolean {
  return useAppStore((s) => aiReady(s.aiSettings, s.aiConnections));
}

export function useProjectRuns(projectId: string | undefined): QaRun[] {
  const runs = useAppStore((s) => s.runs);
  return useMemo(() => (projectId ? runs.filter((r) => r.projectId === projectId) : []), [runs, projectId]);
}
