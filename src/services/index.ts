import { createLocalServices } from './local';
import { createLocalFileBridge } from './local/fileBridge';
import { createMockServices } from './mock';
import { createPlatformService } from './platform';
import { createTradosServices } from './trados';
import type { AppServices } from './types';

/**
 * Composition root: the only place that decides which implementation backs the UI.
 *
 * - Inside Trados Studio (plugin): the project that is active in Trados, read-only.
 * - Browser preview (`npm run dev`): the local test data in
 *   "Reference Files" and "Settings & Templates", read-only.
 * - Demo data (mock services, fictional): only when the user asks for it, or when the
 *   host has no data source at all. The UI labels it as demo data in both cases.
 */
const DEMO_KEY = 'martell.demoMode';

function demoRequested(): boolean {
  try {
    return window.localStorage.getItem(DEMO_KEY) === '1';
  } catch {
    return false;
  }
}

/** Turns demo data on or off; the caller reloads the app. */
export function setDemoMode(enabled: boolean): void {
  try {
    if (enabled) window.localStorage.setItem(DEMO_KEY, '1');
    else window.localStorage.removeItem(DEMO_KEY);
  } catch {
    // Storage unavailable: demo mode cannot be remembered.
  }
}

const platform = createPlatformService();
const bridge = platform.trados ? null : createLocalFileBridge();

/** Why demo data is shown, if it is. */
export const demoReason: 'requested' | 'noDataSource' | null = demoRequested() ? 'requested' : !platform.trados && !bridge ? 'noDataSource' : null;

export const services: AppServices =
  demoReason !== null
    ? createMockServices(platform)
    : platform.trados
      ? createTradosServices(platform, platform.trados)
      : createLocalServices(platform, bridge!);

export type * from './types';
