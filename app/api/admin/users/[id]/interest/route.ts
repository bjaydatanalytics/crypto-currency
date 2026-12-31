import { badRequest, forbidden, notFound, ok, parseBody, withErrorHandling } from '@/lib/server/api'
import { requireAdmin } from '@/lib/server/guard'
import { creditInterest, InterestError } from '@/lib/server/interest'
import { getRequestContext } from '@/lib/server/session'
import { creditInterestSchema } from '@/lib/server/validation'

/**
 * POST — credit interest to a customer by hand.
 *
 * Debits `platform_treasury` and credits the customer's spendable balance, and
 * is refused when the treasury cannot cover it. See `lib/server/interest.ts`
 * for why that refusal is not optional.
 *
 * As with the user status endpoint, an admin cannot act on their own account:
 * an operator who can pay themselves is the one case where the audit trail
 * records a decision nobody independent ever made.
 */
export const POST = withErrorHandling(
  async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
    const guard = await requireAdmin()
    if (!guard.ok) return guard.response

    const { id } = await params

    if (id === guard.user.id) {
      return forbidden('You cannot credit interest to your own account.')
    }

    const parsed = await parseBody(request, creditInterestSchema)
    if (!parsed.success) return parsed.response

    try {
      const result = await creditInterest(
        {
          userId: id,
          amount: parsed.data.amount,
          reason: parsed.data.reason,
          idempotencyKey: parsed.data.idempotencyKey,
        },
        { id: guard.user.id, context: await getRequestContext() },
      )

      return ok(result)
    } catch (cause) {
      if (cause instanceof InterestError) {
        /*
         * Mapped by meaning, not collapsed into one status. A short treasury
         * is the operator's next action — fund it — while a duplicate means
         * the money already moved and retrying would pay twice.
         */
        if (cause.code === 'user_not_found') return notFound(cause.message)
        return badRequest(cause.message)
      }
      throw cause
    }
  },
)
