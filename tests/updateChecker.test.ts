import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest';
import {
  APP_VERSION,
  compareVersions,
  getAutoCheckEnabled,
  setAutoCheckEnabled,
  getLastCheckedTimestamp,
  checkForUpdates,
} from '../src/renderer/src/utils/updateChecker';

describe('UpdateChecker Service', () => {
  let storage: Record<string, string> = {};

  beforeAll(() => {
    const mockStorage = {
      getItem: (k: string) => storage[k] || null,
      setItem: (k: string, v: string) => {
        storage[k] = String(v);
      },
      removeItem: (k: string) => {
        delete storage[k];
      },
      clear: () => {
        storage = {};
      },
    };

    (global as any).localStorage = mockStorage;
  });

  beforeEach(() => {
    storage = {};
    vi.restoreAllMocks();
  });

  it('should expose valid current app version', () => {
    expect(APP_VERSION).toBe('3.0.0');
  });

  it('should correctly compare versions with and without prefix', () => {
    // Semantic Versioning (SemVer: MAJOR.MINOR.PATCH)
    expect(compareVersions('1.0.1', '1.0.0')).toBeGreaterThan(0);
    expect(compareVersions('1.1.0', '1.0.9')).toBeGreaterThan(0);
    expect(compareVersions('2.0.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', 'v1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.0.0', '1.0.1')).toBeLessThan(0);

    // SemVer supersedes legacy date-based versions
    expect(compareVersions('1.0.0', '20261024.1.0')).toBeGreaterThan(0);
    expect(compareVersions('20261024.1.0', '1.0.0')).toBeLessThan(0);
    expect(compareVersions('1.0.0', '2026.10.24')).toBeGreaterThan(0);

    // Legacy date-based formats comparison for backward compatibility
    expect(compareVersions('20261024.2.0', '20261024.1.0')).toBeGreaterThan(0);
    expect(compareVersions('v20261024.1.0', '20261024.1.0')).toBe(0);
    expect(compareVersions('20261025.1.0', '20261024.1.0')).toBeGreaterThan(0);
    expect(compareVersions('2026.10.25', '2026.10.24')).toBeGreaterThan(0);
    expect(compareVersions('2026.09.15', '2026.10.24')).toBeLessThan(0);
  });

  it('should default auto-check to false and support toggling', () => {
    // Default is explicitly FALSE
    expect(getAutoCheckEnabled()).toBe(false);

    setAutoCheckEnabled(true);
    expect(getAutoCheckEnabled()).toBe(true);

    setAutoCheckEnabled(false);
    expect(getAutoCheckEnabled()).toBe(false);
  });

  it('should report not configured without issuing any network request', async () => {
    const fetchMock = vi.fn();
    (global as any).fetch = fetchMock;

    const result = await checkForUpdates();
    expect(result.success).toBe(false);
    expect(result.hasUpdate).toBe(false);
    expect(result.currentVersion).toBe(APP_VERSION);
    expect(result.error).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getLastCheckedTimestamp()).toBeTruthy();
  });
});
