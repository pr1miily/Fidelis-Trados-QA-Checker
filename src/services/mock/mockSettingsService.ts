import type { AppSettings, SessionState } from '../../models';
import { defaultAppSettings } from '../../config/defaults';
import type { SettingsService } from '../types';
import { latency, storage } from './storage';

const SETTINGS_KEY = 'settings';
const SESSION_KEY = 'session';

export class MockSettingsService implements SettingsService {
  private settings: AppSettings = { ...defaultAppSettings(), ...storage.read<Partial<AppSettings>>(SETTINGS_KEY, {}) };
  private session: SessionState = { lastRunByProject: {}, ...storage.read<Partial<SessionState>>(SESSION_KEY, {}) };

  /** Synchronous read for the mock engine's speed setting. */
  current(): AppSettings {
    return this.settings;
  }

  async getSettings(): Promise<AppSettings> {
    await latency(20, 50);
    return { ...this.settings };
  }

  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    await latency(20, 60);
    this.settings = { ...settings };
    storage.write(SETTINGS_KEY, this.settings);
    return { ...this.settings };
  }

  async getSession(): Promise<SessionState> {
    return structuredClone(this.session);
  }

  async saveSession(session: SessionState): Promise<void> {
    this.session = structuredClone(session);
    storage.write(SESSION_KEY, this.session);
  }

  async resetAll(): Promise<void> {
    await latency(100, 200);
    storage.clearAll();
  }
}
