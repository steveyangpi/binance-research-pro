import type { OrderBook } from '../types/binance.js';

export function summarizeOrderBook(orderBook: OrderBook, emptyMessage: string) {
  const bestBid = orderBook.bids[0]?.[0];
  const bestAsk = orderBook.asks[0]?.[0];
  if (bestBid === undefined || bestAsk === undefined) {
    throw new Error(emptyMessage);
  }
  const bidNotional = orderBook.bids.reduce((sum, [price, quantity]) => sum + price * quantity, 0);
  const askNotional = orderBook.asks.reduce((sum, [price, quantity]) => sum + price * quantity, 0);
  const totalNotional = bidNotional + askNotional;
  return {
    ...orderBook,
    bestBid,
    bestAsk,
    spread: bestAsk - bestBid,
    spreadPercent: bestAsk === 0 ? null : ((bestAsk - bestBid) / bestAsk) * 100,
    bidAskImbalance: totalNotional === 0 ? null : bidNotional / totalNotional,
  };
}
