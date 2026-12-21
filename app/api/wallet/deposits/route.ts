import { z } from 'zod'
import { badRequest, created, fail, ok, parseBody, withErrorHandling } from '@/lib/server/api'
import {
  createDepositRequest,
  DepositRequestError,
  listMyDepositRequests,
} from '@/lib/server/deposit-requests'
import { requireUser } from '@/lib/server/guard'
import { checkRateLimit, RULES } from '@/lib/server/rate-limit'
import { getRequestContext } from '@/lib/server/session'

/**
 * A customer declaring that they have sent a deposit.
 *
 * This records a claim, not an arrival. The row lands in `pending_review`
 * and credits nothing until an operator approves it.
 *
 * `assetId` names the gateway they paid to; `amount` is in dollars, and
 * dollars are what gets credited.
 *
 * Rate-limited per account: without a limit one customer could fill the
 * review queue faster than an operator could read it.
 */
const depositRequestSchema = z.object({
  /** The gateway paid to — a destination, not the denomination. */
  assetId: z.string().trim().min(1).max(32).toLowerCase(),
  network: z.string().trim().max(64).optional(),
  /**
   * Dollars, as a decimal string — floats cannot represent money exactly.
   * Capped at two places because a balance with fractions of a cent in it can
   * never be fully withdrawn.
   */
  amount: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Enter a dollar amount, to at most two decimal places.')
    .refine((value) => Number(value) > 0, 'Amount must be greater than zero.'),
  /** Optional. Supplying it helps an operator find the transfer. */
  txHash: z.string().trim().max(128).optional(),
  note: z.string().trim().max(500).optional(),
})

export const POST = withErrorHandling(async (request: Request) => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  const limit = await checkRateLimit(`deposit-request:${guard.user.id}`, RULES.kycSubmit)
  if (!limit.allowed) {
    const minutes = Math.ceil(limit.retryAfterSeconds / 60)
    return fail(
      'rate_limited',
      `Too many deposit requests. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      429,
    )
  }

  const body = await parseBody(request, depositRequestSchema)
  if (!body.success) return body.response

  try {
    const deposit = await createDepositRequest({
      userId: guard.user.id,
      gatewayAssetId: body.data.assetId,
      amount: body.data.amount,
      network: body.data.network,
      txHash: body.data.txHash,
      note: body.data.note,
      context: await getRequestContext(),
    })

    return created({
      id: deposit.id,
      reference: deposit.reference,
      amount: deposit.amount,
      symbol: deposit.assetSymbol,
      status: deposit.status,
      message:
        `Request #${deposit.reference} submitted. It appears in your deposit history as ` +
        'pending review, and your balance updates once an operator approves it.',
    })
  } catch (error) {
    if (error instanceof DepositRequestError) return badRequest(error.message)
    throw error
  }
})

/** The caller's own requests still awaiting a decision. */
export const GET = withErrorHandling(async () => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  return ok({ requests: await listMyDepositRequests(guard.user.id) })
})
