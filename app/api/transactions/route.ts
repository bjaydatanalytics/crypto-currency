import { ok, withErrorHandling } from '@/lib/server/api'
import { requireUser } from '@/lib/server/guard'
import {
  listUserTransactions,
  REMARKS,
  type Direction,
  type Remark,
  type WalletView,
} from '@/lib/server/transactions'

/**
 * The signed-in customer's transaction history.
 *
 * Filters are applied in SQL by `listUserTransactions`, so `total` counts the
 * filtered set and paging stays consistent between requests.
 *
 * Unrecognised filter values fall back to "no filter" rather than erroring. A
 * stale bookmark or a hand-edited query string should show the unfiltered
 * history, not a failure.
 */
export const GET = withErrorHandling(async (request: Request) => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  const params = new URL(request.url).searchParams

  const walletRaw = params.get('wallet')
  const wallet: WalletView =
    walletRaw === 'deposit' || walletRaw === 'interest' ? walletRaw : 'all'

  const directionRaw = params.get('direction')
  const direction: Direction =
    directionRaw === 'plus' || directionRaw === 'minus' ? directionRaw : 'all'

  const remarkRaw = params.get('remark')
  const remark: Remark | 'any' =
    remarkRaw && remarkRaw in REMARKS ? (remarkRaw as Remark) : 'any'

  return ok(
    await listUserTransactions({
      userId: guard.user.id,
      search: params.get('search') ?? undefined,
      wallet,
      direction,
      remark,
      page: Number(params.get('page') ?? '1') || 1,
      pageSize: Number(params.get('pageSize') ?? '15') || 15,
    }),
  )
})
