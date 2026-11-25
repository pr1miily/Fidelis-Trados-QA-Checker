import type { IgnoreRule, QaProfile } from '../../models';
import { makeId } from '../../lib/ids';
import { createBuiltInProfiles } from '../../qa/builtInProfiles';
import { normalizeConfiguration } from '../../qa/configuration';
import { EXAMPLE_CUSTOM_RULES } from './data/exampleRules';
import type { IgnoreRuleService, QaProfileService } from '../types';
import { latency, storage } from './storage';

const PROFILES_KEY = 'userProfiles';
const IGNORE_KEY = 'ignoreRules';

/** Built-in profiles come from code; user profiles are stored locally. */
export class MockProfileService implements QaProfileService {
  private userProfiles: QaProfile[] = storage.read<QaProfile[]>(PROFILES_KEY, []);

  seed(profiles: QaProfile[]): void {
    this.userProfiles = profiles;
    storage.write(PROFILES_KEY, profiles);
  }

  async listProfiles(): Promise<QaProfile[]> {
    await latency(30, 80);
    const user = this.userProfiles.map((p) => ({ ...p, configuration: normalizeConfiguration(p.configuration) }));
    return [...createBuiltInProfiles(EXAMPLE_CUSTOM_RULES), ...user.sort((a, b) => a.name.localeCompare(b.name))];
  }

  async saveProfile(profile: QaProfile): Promise<QaProfile> {
    await latency(80, 180);
    if (profile.builtIn) throw new Error('Built-in profiles are read-only. Save a copy instead.');
    const saved: QaProfile = { ...profile, updatedAt: new Date().toISOString() };
    this.userProfiles = [saved, ...this.userProfiles.filter((p) => p.id !== profile.id)];
    storage.write(PROFILES_KEY, this.userProfiles);
    return saved;
  }

  async deleteProfile(profileId: string): Promise<void> {
    await latency(40, 90);
    this.userProfiles = this.userProfiles.filter((p) => p.id !== profileId);
    storage.write(PROFILES_KEY, this.userProfiles);
  }
}

export class MockIgnoreRuleService implements IgnoreRuleService {
  private rules: IgnoreRule[] = storage.read<IgnoreRule[]>(IGNORE_KEY, []);

  seed(rules: IgnoreRule[]): void {
    this.rules = rules;
    storage.write(IGNORE_KEY, rules);
  }

  /** Synchronous access for regenerating historical findings. */
  current(): IgnoreRule[] {
    return this.rules;
  }

  async listRules(): Promise<IgnoreRule[]> {
    await latency(20, 50);
    return [...this.rules].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async addRule(rule: Omit<IgnoreRule, 'id' | 'createdAt'>): Promise<IgnoreRule> {
    await latency(60, 120);
    const created: IgnoreRule = { ...rule, id: makeId('ign'), createdAt: new Date().toISOString() };
    this.rules = [created, ...this.rules];
    storage.write(IGNORE_KEY, this.rules);
    return created;
  }

  async removeRule(ruleId: string): Promise<void> {
    await latency(40, 80);
    this.rules = this.rules.filter((r) => r.id !== ruleId);
    storage.write(IGNORE_KEY, this.rules);
  }
}
