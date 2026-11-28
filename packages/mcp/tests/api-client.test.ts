import { afterEach, describe, expect, it, vi } from 'vitest';
import { BinanceApiClient } from '../src/binance/api-client.js';
import { loadConfig } from '../src/config.js';

afterEach(() => vi.unstubAllGlobals());

describe('BinanceApiClient', () => {
  it('preserves the Binance error message for invalid Spot symbols', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ code: -1121, msg: 'Invalid symbol.' }), { status: 400 }),
        ),
    );

    await expect(new BinanceApiClient(loadConfig({})).get24hTicker('NOPEUSDT')).rejects.toThrow(
      'Binance returned HTTP 400: Invalid symbol.',
    );
  });

  it('bounds non-JSON error bodies', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('x'.repeat(500), { status: 502 })),
    );

    await expect(new BinanceApiClient(loadConfig({})).get24hTicker('BTCUSDT')).rejects.toThrow(
      `Binance returned HTTP 502: ${'x'.repeat(200)}`,
    );
  });

  it('requests multiple Spot 24h tickers in one batch call and surfaces Retry-After on 429', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            symbol: 'BTCUSDT',
            lastPrice: '90000',
            priceChangePercent: '1.5',
            quoteVolume: '1000000',
            highPrice: '91000',
            lowPrice: '89000',
          },
          {
            symbol: 'ETHUSDT',
            lastPrice: '3000',
            priceChangePercent: '2.0',
            quoteVolume: '500000',
            highPrice: '3100',
            lowPrice: '2900',
          },
        ]),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const tickers = await new BinanceApiClient(loadConfig({})).get24hTickers([
      'BTCUSDT',
      'ETHUSDT',
    ]);
    expect(tickers.map((ticker) => ticker.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
    const [calledUrl] = fetchMock.mock.calls[0] as [URL];
    expect(calledUrl.searchParams.get('symbols')).toBe('["BTCUSDT","ETHUSDT"]');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: -1003, msg: 'Too many requests.' }), {
          status: 429,
          headers: { 'Retry-After': '30' },
        }),
      ),
    );
    await expect(new BinanceApiClient(loadConfig({})).get24hTicker('BTCUSDT')).rejects.toThrow(
      'Binance returned HTTP 429: Too many requests. (retry after 30s)',
    );
  });

  it('formats HTTP-date Retry-After without appending seconds and rejects blank numeric fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: -1003, msg: 'Too many requests.' }), {
          status: 429,
          headers: { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' },
        }),
      ),
    );
    await expect(new BinanceApiClient(loadConfig({})).get24hTicker('BTCUSDT')).rejects.toThrow(
      'Binance returned HTTP 429: Too many requests. (retry after Wed, 21 Oct 2026 07:28:00 GMT)',
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            symbol: 'BTCUSDT',
            lastPrice: '',
            priceChangePercent: '1.0',
            quoteVolume: '100',
            highPrice: '100',
            lowPrice: '90',
          }),
          { status: 200 },
        ),
      ),
    );
    await expect(new BinanceApiClient(loadConfig({})).get24hTicker('BTCUSDT')).rejects.toThrow(
      'Invalid numeric lastPrice in Binance response',
    );
  });
});
