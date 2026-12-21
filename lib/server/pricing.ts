import 'server-only'
import { CASH_ASSET_ID, CASH_PRICE_USD } from '@/lib/cash'
import type { ServedQuote } from './market-service'

/**
 * USD prices by asset, with the dollar pinned.
 *
 * Every consumer that converts a holding to dollars builds its price map
 * through here rather than straight off `market.quotes`. The market service
 * deliberately does not quote the dollar — a dollar is the unit prices are
 * expressed *in*, so asking a provider for its price would add a dependency
 * that can fail and a number that can only ever be wrong.
 *
 * Without the pin, a dollar balance would have no price, and the code that
 * notices unpriced holdings would report a funded account as stale or as
 * zero — the exact failure that made crypto-denominated balances unsafe to
 * show in the first place.
 */
export function priceMapFrom(quotes: ServedQuote[]): Map<string, number> {
  const prices = new Map(quotes.map((quote) => [quote.assetId, quote.price]))
  prices.set(CASH_ASSET_ID, CASH_PRICE_USD)
  return prices
}
