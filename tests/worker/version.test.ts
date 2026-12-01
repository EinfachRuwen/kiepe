import { describe, it, expect } from 'vitest';
import { compareVersions, updateAvailable } from '../../worker/version';

describe('Update-Prüfung', () => {
  it('vergleicht Versionen numerisch', () => {
    expect(compareVersions('1.10.0', '1.9.3')).toBeGreaterThan(0);
    expect(compareVersions('v1.1.0', '1.1.0')).toBe(0);
    expect(compareVersions('1.0.9', '1.1')).toBeLessThan(0);
  });
  const cur = { version: '1.1.0', commit: 'aaa', commitDate: '2026-12-01T10:00:00Z', builtAt: null };
  const up = { checkedAt: 0, version: '1.1.0', commit: 'aaa', commitDate: '2026-12-01T10:00:00Z', release: null };
  it('meldet neuere Versionen und neuere Commits', () => {
    expect(updateAvailable(cur, up)).toBe(false);
    expect(updateAvailable(cur, { ...up, version: '1.2.0' })).toBe(true);
    expect(updateAvailable(cur, { ...up, commit: 'bbb', commitDate: '2026-12-05T10:00:00Z' })).toBe(true);
    // eigener Merge-Commit ist neuer als Upstream: kein Update
    expect(updateAvailable({ ...cur, commit: 'ccc', commitDate: '2026-12-06T10:00:00Z' }, { ...up, commit: 'bbb', commitDate: '2026-12-05T10:00:00Z' })).toBe(false);
  });
});
