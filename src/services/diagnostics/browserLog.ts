import { TEST_ERROR_MESSAGE, type DiagnosticInfo, type DiagnosticsTransport, type LogEntry, type LogSettings, type LogStatus, type LogWrite } from './logger';

/**
 * Log of the browser preview: this browser's localStorage (no files). Keeps the newest entries within the
 * retention period, at most MAX_ENTRIES; when storage is full or blocked, the entries stay in memory.
 */
const KEY = 'martell.diagnostics.log';
const SETTINGS_KEY = 'martell.diagnostics.settings';
const MAX_ENTRIES = 3000;
const DEFAULTS: LogSettings = { retentionDays: 30, maxFileMegabytes: 5, minimumLevel: 'Info' };
const RANK = { DEBUG: 0, INFO: 1, WARNING: 2, ERROR: 3, FATAL: 4 } as const;

export function createBrowserLog(storage: Storage | undefined = safeStorage()): DiagnosticsTransport {
  let memory: LogEntry[] = load();
  let lastError: string | null = null;

  function load(): LogEntry[] {
    try {
      return JSON.parse(storage?.getItem(KEY) ?? '[]') as LogEntry[];
    } catch {
      return [];
    }
  }

  function settings(): LogSettings {
    try {
      return { ...DEFAULTS, ...(JSON.parse(storage?.getItem(SETTINGS_KEY) ?? '{}') as Partial<LogSettings>) };
    } catch {
      return DEFAULTS;
    }
  }

  function save(): void {
    const oldest = dayOffset(-settings().retentionDays);
    memory = memory.filter((e) => e.time.slice(0, 10) >= oldest).slice(-MAX_ENTRIES);
    try {
      if (!storage) throw new Error('Browser storage is not available.');
      storage.setItem(KEY, JSON.stringify(memory));
      lastError = null;
    } catch (error) {
      lastError = `The browser does not allow Fidelis to store the log (${error instanceof Error ? error.message : String(error)}). Entries are kept until the page is closed.`;
    }
  }

  async function status(): Promise<LogStatus> {
    const own = settings();
    return {
      ...own,
      folder: null,
      usingFallback: false,
      writable: lastError === null,
      lastError,
      files: 0,
      totalBytes: new Blob([JSON.stringify(memory)]).size,
      oldestDay: memory[0]?.time.slice(0, 10) ?? null,
      latest: memory[memory.length - 1] ?? null,
      unwritten: lastError === null ? 0 : memory.length,
    };
  }

  return {
    storage: 'browser',
    async write(entries: LogWrite[]) {
      const minimum = RANK[settings().minimumLevel.toUpperCase() as keyof typeof RANK] ?? 1;
      for (const e of entries) {
        if (RANK[e.level] < minimum) continue;
        memory.push({
          time: e.time,
          level: e.level,
          component: e.component,
          source: 'ui',
          message: e.message,
          correlationId: e.correlationId,
          exception: e.exceptionType ? { type: e.exceptionType, message: e.exceptionMessage ?? '', stack: e.stack ?? '' } : undefined,
          context: e.context,
        });
      }
      save();
    },
    async read({ from, to, max = 5000 }) {
      const entries = memory.filter((e) => (!from || e.time.slice(0, 10) >= from) && (!to || e.time.slice(0, 10) <= to));
      return { entries: entries.slice(-max), truncated: entries.length > max };
    },
    status,
    async clear() {
      const had = memory.length > 0 ? 1 : 0;
      memory = [];
      save();
      return had;
    },
    async saveSettings(next) {
      const merged = { ...settings(), ...next };
      try {
        storage?.setItem(SETTINGS_KEY, JSON.stringify(merged));
      } catch {
        // Kept for this page only.
      }
      save();
      return status();
    },
    async testError() {
      throw new Error(TEST_ERROR_MESSAGE);
    },
    async info(): Promise<DiagnosticInfo> {
      return {
        host: 'browser',
        os: typeof navigator === 'undefined' ? undefined : navigator.platform,
        runtime: typeof navigator === 'undefined' ? undefined : navigator.userAgent,
        culture: typeof navigator === 'undefined' ? undefined : navigator.language,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        log: await status(),
      };
    },
  };
}

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function dayOffset(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
