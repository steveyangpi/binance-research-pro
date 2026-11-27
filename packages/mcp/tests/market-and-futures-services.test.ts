import { describe, expect, it, vi } from 'vitest';
import type { BinanceApiClient } from '../src/binance/api-client.js';
import type { BinanceFuturesApiClient } from '../src/binance/futures-api-client.js';
import { TtlCache } from '../src/cache/ttl-cache.js';
import { loadConfig } from '../src/config.js';
import { FuturesAnalysisService } from '../src/services/futures-analysis-service.js';
import { MarketAnalysisService } from '../src/services/market-analysis-service.js';

describe('MarketAnalysisService and FuturesAnalysisService zero-value guards', () => {
  it('returns null imbalance and spreadPercent instead of NaN when Spot order-book denominators are zero', async () => {
    const config = loadConfig({ BINANCE_PERSISTENT_CACHE_ENABLED: 'false' });
    const client = {
      getOrderBook: vi.fn().mockResolvedValue({
        lastUpdateId: 1,
        bids: [[0, 0]],
        asks: [[0, 0]],
      }),
    } as unknown as BinanceApiClient;
    const service = new MarketAnalysisService(client, new TtlCache(), config);

    await expect(service.orderBookSummary('BTCUSDT', 5)).resolves.toMatchObject({
      spread: 0,
      spreadPercent: null,
      bidAskImbalance: null,
    });
  });

  it('returns null basisPercent and spreadPercent when Futures denominators are zero', async () => {
    const config = loadConfig({ BINANCE_PERSISTENT_CACHE_ENABLED: 'false' });
    const client = {
      getPremiumIndex: vi.fn().mockResolvedValue({
        symbol: 'BTCUSDT',
        markPrice: 100,
        indexPrice: 0,
        estimatedSettlePrice: 0,
        lastFundingRate: 0.0001,
        nextFundingTime: 1_750_000_000_000,
        time: 1_750_000_000_000,
      }),
      getOrderBook: vi.fn().mockResolvedValue({
        lastUpdateId: 1,
        bids: [[0, 0]],
        asks: [[0, 0]],
      }),
    } as unknown as BinanceFuturesApiClient;
    const service = new FuturesAnalysisService(client, new TtlCache(), config);

    await expect(service.markPrice('BTCUSDT')).resolves.toMatchObject({
      basisPercent: null,
      fundingRatePercent: 0.01,
    });
    await expect(service.orderBookSummary('BTCUSDT', 5)).resolves.toMatchObject({
      spread: 0,
      spreadPercent: null,
      bidAskImbalance: null,
    });
  });

  it('batches Spot compareMarkets into one get24hTickers request sorted by quoteVolume', async () => {
    const config = loadConfig({ BINANCE_PERSISTENT_CACHE_ENABLED: 'false' });
    const get24hTickers = vi.fn().mockResolvedValue([
      {
        symbol: 'ETHUSDT',
        lastPrice: 3000,
        priceChangePercent: 1,
        quoteVolume: 200,
        highPrice: 3100,
        lowPrice: 2900,
      },
      {
        symbol: 'BTCUSDT',
        lastPrice: 90000,
        priceChangePercent: 2,
        quoteVolume: 500,
        highPrice: 91000,
        lowPrice: 89000,
      },
    ]);
    const service = new MarketAnalysisService(
      { get24hTickers } as unknown as BinanceApiClient,
      new TtlCache(),
      config,
    );

    const compared = await service.compareMarkets(['ETHUSDT', 'BTCUSDT']);
    expect(get24hTickers).toHaveBeenCalledTimes(1);
    expect(get24hTickers).toHaveBeenCalledWith(['ETHUSDT', 'BTCUSDT']);
    expect(compared.map((item) => item.symbol)).toEqual(['BTCUSDT', 'ETHUSDT']);
  });
});
