import type { AppConfig } from '../config.js';
import type { BinanceKline, ExchangeSymbol, OrderBook, Ticker24h } from '../types/binance.js';
import { BinanceApiError, BinancePublicHttpClient } from './public-http-client.js';

export { BinanceApiError };

export class BinanceApiClient extends BinancePublicHttpClient {
  public constructor(config: AppConfig) {
    super(config.BINANCE_REST_BASE_URL, config.BINANCE_REQUEST_TIMEOUT_MS, 'Binance');
  }

  public async getKlines(symbol: string, interval: string, limit: number): Promise<BinanceKline[]> {
    const response = await this.get<unknown[][]>('/api/v3/klines', { symbol, interval, limit });
    return response.map((row) => this.toKline(row));
  }

  public async get24hTicker(symbol?: string): Promise<Ticker24h[]> {
    const payload = await this.get<unknown>('/api/v3/ticker/24hr', { symbol });
    const rows = Array.isArray(payload) ? payload : [payload];
    return rows.map((row) => this.toTicker(row));
  }

  public async get24hTickers(symbols: string[]): Promise<Ticker24h[]> {
    const payload = await this.get<unknown>('/api/v3/ticker/24hr', {
      symbols: JSON.stringify(symbols),
    });
    const rows = Array.isArray(payload) ? payload : [payload];
    return rows.map((row) => this.toTicker(row));
  }

  public async getOrderBook(symbol: string, limit: number): Promise<OrderBook> {
    const payload = await this.get<Record<string, unknown>>('/api/v3/depth', { symbol, limit });
    return {
      lastUpdateId: this.number(payload.lastUpdateId, 'lastUpdateId'),
      bids: this.toLevels(payload.bids, 'bids'),
      asks: this.toLevels(payload.asks, 'asks'),
    };
  }

  public async getExchangeInfo(symbol: string): Promise<ExchangeSymbol> {
    const payload = await this.get<Record<string, unknown>>('/api/v3/exchangeInfo', { symbol });
    const symbols = payload.symbols;
    if (!Array.isArray(symbols) || symbols.length !== 1) {
      throw new BinanceApiError(`Binance did not return exchange information for ${symbol}`);
    }
    const row = symbols[0];
    if (row === null || typeof row !== 'object') {
      throw new BinanceApiError('Unexpected exchangeInfo payload from Binance');
    }
    const value = row as Record<string, unknown>;
    return {
      symbol: this.string(value.symbol, 'symbol'),
      status: this.string(value.status, 'status'),
      baseAsset: this.string(value.baseAsset, 'baseAsset'),
      quoteAsset: this.string(value.quoteAsset, 'quoteAsset'),
      baseAssetPrecision: this.number(value.baseAssetPrecision, 'baseAssetPrecision'),
      quoteAssetPrecision: this.number(value.quoteAssetPrecision, 'quoteAssetPrecision'),
      orderTypes: this.stringArray(value.orderTypes, 'orderTypes'),
      filters: this.filters(value.filters),
    };
  }

  private filters(value: unknown): ExchangeSymbol['filters'] {
    if (!Array.isArray(value)) throw new BinanceApiError('Invalid filters in Binance response');
    return value.map((entry) => {
      if (entry === null || typeof entry !== 'object') {
        throw new BinanceApiError('Invalid exchange filter in Binance response');
      }
      const filter = entry as Record<string, unknown>;
      const filterType = this.string(filter.filterType, 'filterType');
      const normalized: Record<string, string | number | boolean> = { filterType };
      for (const [key, item] of Object.entries(filter)) {
        if (key !== 'filterType' && ['string', 'number', 'boolean'].includes(typeof item)) {
          normalized[key] = item as string | number | boolean;
        }
      }
      return normalized as ExchangeSymbol['filters'][number];
    });
  }
}
