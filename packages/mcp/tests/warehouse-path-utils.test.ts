import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isPathInside,
  isStrictSubpath,
  validatePartitionValue,
  validateTimeWindow,
} from '../src/warehouse/path-utils.js';

describe('warehouse path safety', () => {
  it('rejects traversal and SQL/path separators in partition values', () => {
    expect(() => validatePartitionValue('../BTCUSDT', 'symbol')).toThrow();
    expect(() => validatePartitionValue("BTC'USDT", 'symbol')).toThrow();
    expect(validatePartitionValue('BTCUSDT', 'symbol')).toBe('BTCUSDT');
  });

  it('does not confuse sibling paths with child paths', () => {
    const parent = resolve('data', 'lake');
    expect(isPathInside(join(parent, 'file.csv'), parent)).toBe(true);
    expect(isPathInside(resolve('data', 'lake-other', 'file.csv'), parent)).toBe(false);
  });

  it('requires strict subpaths when checking cleanup roots', () => {
    const root = resolve('data', 'tmp');
    expect(isStrictSubpath(root, root)).toBe(false);
    expect(isStrictSubpath(join(root, 'download-123'), root)).toBe(true);
    expect(isStrictSubpath(resolve('data', 'tmp-other', 'download-123'), root)).toBe(false);
    if (process.platform === 'win32') {
      expect(isStrictSubpath(root.toLowerCase(), root.toUpperCase())).toBe(false);
    }
  });

  it('validates ISO-8601 time windows and rejects inverted bounds', () => {
    expect(() =>
      validateTimeWindow({
        startTime: '2026-08-01T00:00:00Z',
        endTime: '2026-08-02T00:00:00+08:00',
      }),
    ).not.toThrow();
    expect(() =>
      validateTimeWindow({ startTime: '2026-08-02T00:00:00Z', endTime: '2026-08-01T00:00:00Z' }),
    ).toThrow('startTime must not be later than endTime.');
    expect(() => validateTimeWindow({ startTime: 'not-a-timestamp' })).toThrow(
      'startTime must be a valid ISO-8601 timestamp.',
    );
    expect(() => validateTimeWindow({ startTime: 'Aug 1, 2026' })).toThrow(
      'startTime must be a valid ISO-8601 timestamp.',
    );
    expect(() => validateTimeWindow({ endTime: '2026-08-01' })).toThrow(
      'endTime must be a valid ISO-8601 timestamp.',
    );
    expect(() => validateTimeWindow({ endTime: 'not-a-timestamp' })).toThrow(
      'endTime must be a valid ISO-8601 timestamp.',
    );
    expect(() => validateTimeWindow({ startTime: '2024-02-29T23:59:59Z' })).not.toThrow();
    for (const invalid of [
      '2026-02-31T00:00:00Z',
      '2026-02-29T00:00:00Z',
      '2026-04-31T00:00:00Z',
      '2026-08-01T24:00:00Z',
      '2026-08-01T00:00:00+25:00',
      '2026-08-01T00:00:00+08:60',
    ]) {
      expect(() => validateTimeWindow({ startTime: invalid })).toThrow(
        'startTime must be a valid ISO-8601 timestamp.',
      );
    }
  });
});
