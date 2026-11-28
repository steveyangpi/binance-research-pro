import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SqliteCache } from '../src/cache/sqlite-cache.js';

const temporaryDirectories: string[] = [];

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('SqliteCache', () => {
  it('reuses a cached response after the cache instance restarts', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'binance-mcp-cache-'));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, 'cache.sqlite');
    let loaderCalls = 0;

    const first = new SqliteCache(databasePath, 100);
    const firstValue = await first.getOrLoad('futures:ticker:KORUUSDT', 60_000, async () => {
      loaderCalls += 1;
      return { lastPrice: 16.84 };
    });
    first.close();

    const second = new SqliteCache(databasePath, 100);
    const secondValue = await second.getOrLoad('futures:ticker:KORUUSDT', 60_000, async () => {
      loaderCalls += 1;
      return { lastPrice: 99 };
    });
    second.close();

    expect(firstValue).toEqual({ lastPrice: 16.84 });
    expect(secondValue).toEqual(firstValue);
    expect(loaderCalls).toBe(1);
  });

  it('bypasses cache reads and writes when ttlMs is zero', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'binance-mcp-cache-'));
    temporaryDirectories.push(directory);
    const cache = new SqliteCache(join(directory, 'cache.sqlite'), 100);
    let loaderCalls = 0;
    try {
      const first = await cache.getOrLoad('spot:ticker:BTCUSDT', 0, async () => {
        loaderCalls += 1;
        return { lastPrice: 100 };
      });
      const second = await cache.getOrLoad('spot:ticker:BTCUSDT', 0, async () => {
        loaderCalls += 1;
        return { lastPrice: 101 };
      });
      expect(first).toEqual({ lastPrice: 100 });
      expect(second).toEqual({ lastPrice: 101 });
      expect(loaderCalls).toBe(2);
    } finally {
      cache.close();
    }
  });

  it('reloads expired entries and recovers from corrupted JSON rows', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'binance-mcp-cache-'));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, 'cache.sqlite');
    const cache = new SqliteCache(databasePath, 100);
    let now = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      let calls = 0;
      await expect(
        cache.getOrLoad('spot:ticker:BTCUSDT', 1000, async () => {
          calls += 1;
          return { lastPrice: 100 };
        }),
      ).resolves.toEqual({ lastPrice: 100 });

      now += 2000;
      await expect(
        cache.getOrLoad('spot:ticker:BTCUSDT', 1000, async () => {
          calls += 1;
          return { lastPrice: 105 };
        }),
      ).resolves.toEqual({ lastPrice: 105 });
      expect(calls).toBe(2);

      const raw = new DatabaseSync(databasePath);
      try {
        raw
          .prepare('UPDATE cache_entries SET value_json = ? WHERE key = ?')
          .run('{not-valid-json', 'spot:ticker:BTCUSDT');
      } finally {
        raw.close();
      }

      await expect(
        cache.getOrLoad('spot:ticker:BTCUSDT', 1000, async () => {
          calls += 1;
          return { lastPrice: 110 };
        }),
      ).resolves.toEqual({ lastPrice: 110 });
      expect(calls).toBe(3);
    } finally {
      nowSpy.mockRestore();
      cache.close();
    }
  });

  it('evicts the oldest entries once periodic cleanup runs past maxEntries', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'binance-mcp-cache-'));
    temporaryDirectories.push(directory);
    const databasePath = join(directory, 'cache.sqlite');
    const cache = new SqliteCache(databasePath, 5);
    let now = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      for (let index = 0; index < 50; index += 1) {
        now += 10;
        await cache.getOrLoad(`k:${index}`, 60_000, async () => index);
      }

      const raw = new DatabaseSync(databasePath);
      try {
        const rows = raw
          .prepare('SELECT key FROM cache_entries ORDER BY updated_at ASC')
          .all() as Array<{ key: string }>;
        expect(rows.map((row) => row.key)).toEqual(['k:45', 'k:46', 'k:47', 'k:48', 'k:49']);
      } finally {
        raw.close();
      }
    } finally {
      nowSpy.mockRestore();
      cache.close();
    }
  });
});
