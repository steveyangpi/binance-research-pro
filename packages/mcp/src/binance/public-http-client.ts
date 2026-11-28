import type { BinanceKline, OrderBook, Ticker24h } from '../types/binance.js';

export type QueryValue = string | number | undefined;

export class BinanceApiError extends Error {
  public constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'BinanceApiError';
  }
}

export function formatRetryAfterHint(response: Response): string {
  if (response.status !== 429 && response.status !== 418) return '';
  const retryAfter = response.headers.get('retry-after')?.trim();
  if (!retryAfter) return '';
  const bounded = retryAfter.slice(0, 32);
  return ` (retry after ${/^\d+$/.test(bounded) ? `${bounded}s` : bounded})`;
}

export class BinancePublicHttpClient {
  public constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    private readonly serviceLabel: string,
  ) {}

  protected async get<T>(path: string, query: Record<string, QueryValue>): Promise<T> {
    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        const message = await this.errorMessage(response);
        const retryHint = formatRetryAfterHint(response);
        throw new BinanceApiError(
          `${this.serviceLabel} returned HTTP ${response.status}: ${message}${retryHint}`,
          response.status,
        );
      }
      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof BinanceApiError) throw error;
      const message = error instanceof Error ? error.message : 'Unknown network error';
      throw new BinanceApiError(`Unable to call ${this.serviceLabel} public API: ${message}`);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async errorMessage(response: Response): Promise<string> {
    const body = await response.text();
    try {
      const payload = JSON.parse(body) as { msg?: unknown };
      if (typeof payload.msg === 'string') return payload.msg;
    } catch {
      // Use the bounded response text below when Binance did not return JSON.
    }
    return body.slice(0, 200) || `Unknown ${this.serviceLabel} error`;
  }

  protected toKline(row: unknown[]): BinanceKline {
    if (row.length < 9) {
      throw new BinanceApiError(`Unexpected kline payload from ${this.serviceLabel}`);
    }
    return {
      openTime: this.number(row[0], 'openTime'),
      open: this.number(row[1], 'open'),
      high: this.number(row[2], 'high'),
      low: this.number(row[3], 'low'),
      close: this.number(row[4], 'close'),
      volume: this.number(row[5], 'volume'),
      closeTime: this.number(row[6], 'closeTime'),
      quoteAssetVolume: this.number(row[7], 'quoteAssetVolume'),
      tradeCount: this.number(row[8], 'tradeCount'),
    };
  }

  protected toTicker(value: unknown): Ticker24h {
    if (value === null || typeof value !== 'object') {
      throw new BinanceApiError(`Unexpected ticker payload from ${this.serviceLabel}`);
    }
    const row = value as Record<string, unknown>;
    return {
      symbol: this.string(row.symbol, 'symbol'),
      lastPrice: this.number(row.lastPrice, 'lastPrice'),
      priceChangePercent: this.number(row.priceChangePercent, 'priceChangePercent'),
      quoteVolume: this.number(row.quoteVolume, 'quoteVolume'),
      highPrice: this.number(row.highPrice, 'highPrice'),
      lowPrice: this.number(row.lowPrice, 'lowPrice'),
    };
  }

  protected toLevels(value: unknown, field: string): OrderBook['bids'] {
    if (!Array.isArray(value)) throw new BinanceApiError(`Unexpected ${field} payload`);
    return value.map((level) => {
      if (!Array.isArray(level) || level.length < 2) {
        throw new BinanceApiError(`Invalid ${field} level`);
      }
      return [this.number(level[0], field), this.number(level[1], field)];
    });
  }

  protected number(value: unknown, field: string): number {
    if (typeof value === 'number') {
      if (Number.isFinite(value)) return value;
    } else if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
    throw new BinanceApiError(`Invalid numeric ${field} in ${this.serviceLabel} response`);
  }

  protected string(value: unknown, field: string): string {
    if (typeof value !== 'string' || value.length === 0) {
      throw new BinanceApiError(`Invalid ${field} in ${this.serviceLabel} response`);
    }
    return value;
  }

  protected stringArray(value: unknown, field: string): string[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
      throw new BinanceApiError(`Invalid ${field} in ${this.serviceLabel} response`);
    }
    return value;
  }
}
