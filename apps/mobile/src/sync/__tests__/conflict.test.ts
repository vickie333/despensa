import { isNewerVersion } from '@/sync/conflict';

describe('isNewerVersion', () => {
  it('accepts anything when nothing is stored', () => {
    expect(isNewerVersion({ updatedAt: 1, lastOpId: 'a' }, null)).toBe(true);
  });

  it('prefers the larger updatedAt', () => {
    expect(isNewerVersion({ updatedAt: 2, lastOpId: 'a' }, { updatedAt: 1, lastOpId: 'z' })).toBe(true);
    expect(isNewerVersion({ updatedAt: 1, lastOpId: 'z' }, { updatedAt: 2, lastOpId: 'a' })).toBe(false);
  });

  it('breaks ties by lastOpId', () => {
    const a = { updatedAt: 5, lastOpId: 'a0000000' };
    const b = { updatedAt: 5, lastOpId: 'b0000000' };
    expect(isNewerVersion(b, a)).toBe(true);
    expect(isNewerVersion(a, b)).toBe(false);
    expect(isNewerVersion(a, a)).toBe(false);
  });
});
