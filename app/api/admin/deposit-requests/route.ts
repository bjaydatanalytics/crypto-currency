import { z } from 'zod'
import { badRequest, ok, parseBody, withErrorHandling } from '@/lib/server/api'
import {
  approveDepositRequest,
  DepositRequestError,
  listPendingDepositRequests,
  rejectDepositRequest,
} from '@/lib/server/deposit-requests'
import { requireAdmin } from '@/lib/server/guard'
import { getRequestContext } from '@/lib/server/session'

/**
 * The deposit approval queue.
 *
 * Approving credits the customer's claimed amount without verifying it
 * arrived — the operator's decision is the only check. The admin UI states
 * that at the point of clicking; see `lib/server/deposit-requests.ts`.
 */
export const GET = withErrorHandling(async () => {
  const guard = await requireAdmin()
  if (!guard.ok) return guard.response

  return ok({ requests: await listPendingDepositRequests() })
})

const decisionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('approve'),
    id: z.string().uuid(),
    /** Optional even on approval — the operator may not have looked it up. */
    txHash: z.string().trim().max(128).optional(),
  }),
  z.object({
    action: z.literal('reject'),
    id: z.string().uuid(),
    // Required: the person refused is entitled to know why.
    reason: z.string().trim().min(3, 'Give a reason.').max(500),
  }),
])

export const POST = withErrorHandling(async (request: Request) => {
  const guard = await requireAdmin()
  if (!guard.ok) return guard.response

  const body = await parseBody(request, decisionSchema)
  if (!body.success) return body.response

  const actor = { id: guard.user.id, context: await getRequestContext() }

  try {
    if (body.data.action === 'approve') {
      await approveDepositRequest(body.data.id, actor, { txHash: body.data.txHash })
      return ok({
        message: 'Approved and credited. The customer has been notified.',
      })
    }

    await rejectDepositRequest(body.data.id, body.data.reason, actor)
    return ok({ message: 'Rejected. The customer has been told, with your reason.' })
  } catch (error) {
    if (error instanceof DepositRequestError) return badRequest(error.message)
    throw error
  }
})
