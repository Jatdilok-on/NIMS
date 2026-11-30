import { describe, expect, it } from 'vitest';
import { assertReadOnlyMonitoringAccount } from '../lib/nasMonitor/collector';
import { generateOfflineNasReport } from '../lib/nasMonitor/reportGenerator';

describe('NBSM Read-Only Security & Offline Report Policy', () => {
  it('rejects privileged admin/root accounts for NAS monitoring', () => {
    expect(() => assertReadOnlyMonitoringAccount('root')).toThrow();
    expect(() => assertReadOnlyMonitoringAccount('Admin')).toThrow();
    expect(() => assertReadOnlyMonitoringAccount('administrator')).toThrow();
    expect(() => assertReadOnlyMonitoringAccount('nbsm_readonly')).not.toThrow();
  });
});

// Keep reference to ensure reportGenerator compiles cleanly in test suite
void generateOfflineNasReport;
