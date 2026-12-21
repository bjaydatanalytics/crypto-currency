import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { assets } from '@/db/schema'
import { CASH_ASSET_ID } from '@/lib/cash'
import { ok, withErrorHandling } from '@/lib/server/api'
import { listUserDepositAddresses } from '@/lib/server/deposit-addresses'
import { requireUser } from '@/lib/server/guard'
import { getUserBalances } from '@/lib/server/ledger'

/**
 * The customer's balance, computed from the ledger.
 *
 * Balances come from summing immutable ledger entries — there is no stored
 * balance column anywhere that could drift or be edited. An account with no
 * deposits correctly returns zero, which is the truth, not an empty state
 * standing in for missing data.
 *
 * **One balance, in dollars.** Customers hold cash, not coins: $250 deposited
 * is $250 held. Earlier this returned a wallet per crypto asset with a USD
 * figure derived from a live quote, which meant the number a customer read as
 * their balance moved with the market and could not be shown at all when the
 * price provider was down. The crypto assets remain in the catalogue as market
 * data and as the networks deposits arrive on; no balance is held in them.
 *
 * No market lookup happens here at all any more — there is nothing to convert.
 */
export const GET = withErrorHandling(async () => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  const [balances, [cashAsset], depositAddresses] = await Promise.all([
    getUserBalances(guard.user.id),
    db.select().from(assets).where(eq(assets.id, CASH_ASSET_ID)).limit(1),
    listUserDepositAddresses(guard.user.id),
  ])

  const cash = balances.find((entry) => entry.assetId === CASH_ASSET_ID)
  const available = cash?.available ?? '0'
  const locked = cash?.locked ?? '0'

  /*
   * Kept as `wallets`, a one-entry array, because the shape is what the panel
   * and the admin screens already read. Returning a bare object would have
   * meant touching every consumer for no gain, and a list leaves room for a
   * second currency later without another reshape.
   */
  const wallets = [
    {
      assetId: CASH_ASSET_ID,
      symbol: cashAsset?.symbol ?? 'USD',
      name: cashAsset?.name ?? 'US Dollar',
      color: cashAsset?.color ?? '#2E7D32',
      network: null,
      available,
      locked,
      /*
       * Not derived from a quote: a dollar balance is already a dollar figure.
       * Summed in JS for display only — the decimal strings above stay
       * authoritative and nothing here feeds back into the ledger.
       */
      usdValue: Number(available) + Number(locked),
      depositable: depositAddresses.length > 0,
    },
  ]

  return ok({
    wallets,
    /**
     * True once at least one receiving address is assigned to this user. False
     * means deposits are genuinely unavailable to them — not that their
     * balance happens to be zero.
     */
    custodyEnabled: depositAddresses.length > 0,
    /** Always false now. A dollar balance has no price that could go stale. */
    pricesStale: false,
  })
})
