import { afterEach, describe, expect, it, vi } from 'vitest';
import { BinanceFuturesApiClient } from '../src/binance/futures-api-client.js';
import { loadConfig } from '../src/config.js';

const config = loadConfig({ BINANCE_PERSISTENT_CACHE_ENABLED: 'false' });

afterEach(() => vi.unstubAllGlobals());

describe('BinanceFuturesApiClient', () => {
  it('normalizes premium-index fields and funding values', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            symbol: 'KORUUSDT',
            markPrice: '16.92638434',
            indexPrice: '16.91201669',
            estimatedSettlePrice: '16.84733870',
            lastFundingRate: '0.00008243',
            nextFundingTime: 1786464000000,
            time: 1786441663143,
          }),
          { status: 200 },
        ),
      ),
    );

    const result = await new BinanceFuturesApiClient(config).getPremiumIndex('KORUUSDT');

    expect(result.symbol).toBe('KORUUSDT');
    expect(result.markPrice).toBe(16.92638434);
    expect(result.lastFundingRate).toBe(0.00008243);
  });

  it('preserves the Binance error message for invalid futures symbols', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ code: -1121, msg: 'Invalid symbol.' }), { status: 400 }),
        ),
    );

    await expect(new BinanceFuturesApiClient(config).getOpenInterest('NOPEUSDT')).rejects.toThrow(
      'Invalid symbol.',
    );
  });

  it('includes Retry-After hint on Futures HTTP 429 responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: -1003, msg: 'Too many requests.' }), {
          status: 429,
          headers: { 'Retry-After': '15' },
        }),
      ),
    );

    await expect(new BinanceFuturesApiClient(config).getOpenInterest('BTCUSDT')).rejects.toThrow(
      'Binance Futures returned HTTP 429: Too many requests. (retry after 15s)',
    );
  });

  it('normalizes missing or blank funding-rate markPrice to null instead of zero', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify([
            { symbol: 'BTCUSDT', fundingRate: '0.0001', fundingTime: 1700000000000, markPrice: '' },
            {
              symbol: 'BTCUSDT',
              fundingRate: '0.0002',
              fundingTime: 1700014400000,
              markPrice: '   ',
            },
            {
              symbol: 'BTCUSDT',
              fundingRate: '-0.0002',
              fundingTime: 1700028800000,
              markPrice: null,
            },
            {
              symbol: 'BTCUSDT',
              fundingRate: '0.0003',
              fundingTime: 1700057600000,
              markPrice: '91234.5',
            },
          ]),
          { status: 200 },
        ),
      ),
    );

    const history = await new BinanceFuturesApiClient(config).getFundingRateHistory('BTCUSDT', 4);
    expect(history.map((entry) => entry.markPrice)).toEqual([null, null, null, 91234.5]);
  });
});
