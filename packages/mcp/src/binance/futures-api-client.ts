import type { AppConfig } from '../config.js';
import type {
  BinanceKline,
  FuturesFundingRate,
  FuturesOpenInterest,
  FuturesPremiumIndex,
  OrderBook,
  Ticker24h,
} from '../types/binance.js';
import { BinancePublicHttpClient } from './public-http-client.js';

export class BinanceFuturesApiClient extends BinancePublicHttpClient {
  public constructor(config: AppConfig) {
    super(
      config.BINANCE_FUTURES_REST_BASE_URL,
      config.BINANCE_REQUEST_TIMEOUT_MS,
      'Binance Futures',
    );
  }

  public async getKlines(symbol: string, interval: string, limit: number): Promise<BinanceKline[]> {
    const response = await this.get<unknown[][]>('/fapi/v1/klines', { symbol, interval, limit });
    return response.map((row) => this.toKline(row));
  }

  public async get24hTicker(symbol?: string): Promise<Ticker24h[]> {
    const payload = await this.get<unknown>('/fapi/v1/ticker/24hr', { symbol });
    const rows = Array.isArray(payload) ? payload : [payload];
    return rows.map((row) => this.toTicker(row));
  }

  public async getOrderBook(symbol: string, limit: number): Promise<OrderBook> {
    const payload = await this.get<Record<string, unknown>>('/fapi/v1/depth', { symbol, limit });
    return {
      lastUpdateId: this.number(payload.lastUpdateId, 'lastUpdateId'),
      bids: this.toLevels(payload.bids, 'bids'),
      asks: this.toLevels(payload.asks, 'asks'),
    };
  }

  public async getPremiumIndex(symbol: string): Promise<FuturesPremiumIndex> {
    const payload = await this.get<Record<string, unknown>>('/fapi/v1/premiumIndex', { symbol });
    return {
      symbol: this.string(payload.symbol, 'symbol'),
      markPrice: this.number(payload.markPrice, 'markPrice'),
      indexPrice: this.number(payload.indexPrice, 'indexPrice'),
      estimatedSettlePrice: this.number(payload.estimatedSettlePrice, 'estimatedSettlePrice'),
      lastFundingRate: this.number(payload.lastFundingRate, 'lastFundingRate'),
      nextFundingTime: this.number(payload.nextFundingTime, 'nextFundingTime'),
      time: this.number(payload.time, 'time'),
    };
  }

  public async getOpenInterest(symbol: string): Promise<FuturesOpenInterest> {
    const payload = await this.get<Record<string, unknown>>('/fapi/v1/openInterest', { symbol });
    return {
      symbol: this.string(payload.symbol, 'symbol'),
      openInterest: this.number(payload.openInterest, 'openInterest'),
      time: this.number(payload.time, 'time'),
    };
  }

  public async getFundingRateHistory(symbol: string, limit: number): Promise<FuturesFundingRate[]> {
    const rows = await this.get<Array<Record<string, unknown>>>('/fapi/v1/fundingRate', {
      symbol,
      limit,
    });
    return rows.map((row) => ({
      symbol: this.string(row.symbol, 'symbol'),
      fundingRate: this.number(row.fundingRate, 'fundingRate'),
      fundingTime: this.number(row.fundingTime, 'fundingTime'),
      markPrice:
        row.markPrice === undefined ||
        row.markPrice === null ||
        (typeof row.markPrice === 'string' && row.markPrice.trim() === '')
          ? null
          : this.number(row.markPrice, 'markPrice'),
    }));
  }
}
