import { ok, withErrorHandling } from '@/lib/server/api'
import { requireAdmin } from '@/lib/server/guard'
import {
  listUserTransactions,
  REMARKS,
  type Direction,
  type Remark,
} from '@/lib/server/transactions'

/**
 * Every customer's ledger movements.
 *
 * The admin screen previously read `/api/transactions`, which scopes to the
 * signed-in user — so an operator looking at "All transactions" was shown
 * only their own. This route is the platform-wide read it always needed.
 *
 * `requireAdmin` rather than `requireUser`: this is the one transaction
 * endpoint that crosses account boundaries.
 */
export const GET = withErrorHandling(async (request: Request) => {
  const guard = await requireAdmin()
  if (!guard.ok) return guard.response

  const params = new URL(request.url).searchParams

  const directionRaw = params.get('direction')
  const direction: Direction =
    directionRaw === 'plus' || directionRaw === 'minus' ? directionRaw : 'all'

  const remarkRaw = params.get('remark')
  const remark: Remark | 'any' =
    remarkRaw && remarkRaw in REMARKS ? (remarkRaw as Remark) : 'any'

  return ok(
    await listUserTransactions({
      // No userId: read the whole ledger.
      search: params.get('search') ?? undefined,
      direction,
      remark,
      page: Number(params.get('page') ?? '1') || 1,
      pageSize: Number(params.get('pageSize') ?? '50') || 50,
    }),
  )
})
