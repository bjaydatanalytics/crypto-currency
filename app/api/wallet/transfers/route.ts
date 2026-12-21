import { z } from 'zod'
import {
  badRequest,
  conflict,
  created,
  fail,
  ok,
  parseBody,
  withErrorHandling,
} from '@/lib/server/api'
import {
  findTransferRecipient,
  transferBalance,
  TransferError,
} from '@/lib/server/balance-transfer'
import { requireUser } from '@/lib/server/guard'
import { LedgerError } from '@/lib/server/ledger'
import { getRequestContext } from '@/lib/server/session'

/**
 * Sending balance to another customer.
 *
 * GET resolves a recipient so the sender can confirm who they are paying
 * before committing. POST performs the movement, which is irreversible —
 * ledger entries are immutable, so a mistake can only be put right by the
 * recipient sending it back.
 */

const transferSchema = z.object({
  recipientEmail: z.string().trim().email('Enter the recipient’s email address.').max(320),
  assetId: z.string().trim().min(1).max(32).toLowerCase(),
  /** Decimal string, not a number — floats cannot represent 18dp exactly. */
  amount: z
    .string()
    .trim()
    /* Dollars: the recipient's balance is a dollar figure too. */
    .regex(/^\d+(\.\d{1,2})?$/, 'Enter a dollar amount, to at most two decimal places.')
    .refine((value) => Number(value) > 0, 'Amount must be greater than zero.'),
  idempotencyKey: z.string().trim().min(8).max(200),
})

/** Maps a domain refusal onto a status. Everything here is the caller's input. */
function respondToTransferError(error: TransferError) {
  return error.code === 'unknown_recipient'
    ? fail('unknown_recipient', error.message, 404)
    : badRequest(error.message)
}

/** GET — who owns this email, for the confirmation step. */
export const GET = withErrorHandling(async (request: Request) => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  const email = new URL(request.url).searchParams.get('email')
  if (!email) return badRequest('Pass the recipient’s email address.')

  try {
    return ok({ recipient: await findTransferRecipient(email, guard.user.id) })
  } catch (error) {
    if (error instanceof TransferError) return respondToTransferError(error)

    /**
     * The same idempotency key twice.
     *
     * The first request already moved the money, so this is a replay — a
     * double-click, or a retry after a dropped response. Answering 409 says
     * so plainly; letting it fall through to a 500 would suggest the transfer
     * failed and invite the sender to try again with a fresh key, which
     * would send a second time.
     */
    if (error instanceof LedgerError && error.code === 'duplicate') {
      return conflict('That transfer has already been sent. It was not sent twice.')
    }
    throw error
  }
})

/** POST — move the funds. */
export const POST = withErrorHandling(async (request: Request) => {
  const guard = await requireUser()
  if (!guard.ok) return guard.response

  const body = await parseBody(request, transferSchema)
  if (!body.success) return body.response

  try {
    const result = await transferBalance({
      senderId: guard.user.id,
      senderEmail: guard.user.email,
      recipientEmail: body.data.recipientEmail,
      assetId: body.data.assetId,
      amount: body.data.amount,
      idempotencyKey: body.data.idempotencyKey,
      context: await getRequestContext(),
    })

    return created({
      ...result,
      message:
        `${result.amount} ${result.assetSymbol} sent to ${result.recipientName}. ` +
        'This cannot be reversed — ask them to send it back if it was a mistake.',
    })
  } catch (error) {
    if (error instanceof TransferError) return respondToTransferError(error)

    /**
     * The same idempotency key twice.
     *
     * The first request already moved the money, so this is a replay — a
     * double-click, or a retry after a dropped response. Answering 409 says
     * so plainly; letting it fall through to a 500 would suggest the transfer
     * failed and invite the sender to try again with a fresh key, which
     * would send a second time.
     */
    if (error instanceof LedgerError && error.code === 'duplicate') {
      return conflict('That transfer has already been sent. It was not sent twice.')
    }
    throw error
  }
})
