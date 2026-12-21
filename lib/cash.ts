/**
 * The cash asset.
 *
 * Customer balances are denominated in dollars, not crypto. A customer who
 * deposits $250 has $250 — the figure is stored, not reconstructed from a
 * market quote, so it cannot drift when a price moves and cannot be blocked
 * when a provider is down.
 *
 * Dollars are modelled as one more `assetId` rather than a separate balance
 * column, because the ledger is double-entry with no stored balance anywhere.
 * A parallel dollar column would be a second source of truth that could drift
 * from the entries it is supposed to summarise. As an asset, dollars inherit
 * the whole existing machinery — postings, locks, idempotency, audit — and
 * there is still exactly one place the balance comes from.
 *
 * The crypto assets stay in the catalogue, but only as market data and as the
 * networks deposits physically arrive on. No customer balance is held in them.
 *
 * This file carries no server imports so client components can share the
 * constants rather than restating them.
 */

/** The asset every customer balance is held in. */
export const CASH_ASSET_ID = 'usd'

export const CASH_SYMBOL = 'USD'

/**
 * Cents. Deliberately not 18: a dollar amount with sub-cent precision cannot
 * be paid out, and allowing one in means a balance that can never reach zero.
 */
export const CASH_DECIMALS = 2

/**
 * Always exactly one.
 *
 * Not fetched, and not cached — a dollar is the unit prices are quoted *in*,
 * so looking it up would introduce a dependency that can fail and a number
 * that can be wrong. Code that needs a price map for the cash asset pins this
 * value rather than consulting the market service.
 */
export const CASH_PRICE_USD = 1

/** True for the cash asset. Reads better than an inline string compare. */
export function isCashAsset(assetId: string): boolean {
  return assetId === CASH_ASSET_ID
}
