import 'server-only'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { CASH_ASSET_ID, CASH_SYMBOL } from '@/lib/cash'
import { AuditAction, recordAudit } from './audit'
import {
  compareAmounts,
  ensureAccount,
  getPlatformBalance,
  negate,
  postTransaction,
} from './ledger'
import { notify } from './notifications'
import type { RequestContext } from './session'

/**
 * Operator-credited interest.
 *
 * Pays a customer interest that no contract produced — a goodwill payment, a
 * correction, a promotion, a return agreed outside the plan catalogue.
 *
 * Structured exactly like a contract maturity on purpose: the money comes out
 * of `platform_treasury` and lands in the customer's spendable balance, and
 * the posting is refused when the treasury cannot cover it. The alternative —
 * crediting a customer without debiting anything — is not available through
 * the ledger at all, because every transaction must sum to zero. That is
 * deliberate, and this feature does not get an exception: an operator who can
 * conjure interest is an operator who can pay one customer out of another's
 * deposit without any record that it happened.
 *
 * What differs from a maturity is only that a person chose the figure. So the
 * person, the figure and their stated reason are all recorded, and the reason
 * is shown to the customer.
 */

/**
 * Renders a ledger amount as dollars and cents.
 *
 * Ledger columns are `numeric(38, 18)`, so a balance reads back as
 * "98.000000000000000000". Shown to an operator in an error message that is
 * asking them to fund a shortfall, those eighteen places are noise around the
 * number they actually need.
 *
 * Truncated as a string rather than via `Number`, for the reason the rest of
 * this codebase avoids floats for money: the value is only ever displayed
 * here, but a parse-and-reformat habit is how one eventually reaches a path
 * where it is not.
 */
function asDollars(amount: string): string {
  const negative = amount.startsWith('-')
  const [whole, fraction = ''] = amount.replace('-', '').split('.')
  return `${negative ? '-' : ''}${whole}.${fraction.padEnd(2, '0').slice(0, 2)}`
}

export class InterestError extends Error {
  constructor(
    message: string,
    readonly code: 'user_not_found' | 'treasury_short' | 'duplicate',
  ) {
    super(message)
    this.name = 'InterestError'
  }
}

export interface CreditInterestInput {
  userId: string
  /** Dollars, to at most two decimal places. Validated at the route. */
  amount: string
  /** Why. Required — it is the only explanation this payment will ever carry. */
  reason: string
  /** Stable per real-world decision; the ledger's replay guard. */
  idempotencyKey: string
}

export interface CreditInterestResult {
  transactionId: string
  userId: string
  amount: string
  /** What the treasury holds after the debit. */
  treasuryBalance: string
}

export async function creditInterest(
  input: CreditInterestInput,
  actor: { id: string; context?: RequestContext },
): Promise<CreditInterestResult> {
  const [recipient] = await db
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1)

  if (!recipient) {
    throw new InterestError('No user with that id.', 'user_not_found')
  }

  /*
   * A suspended or closed account is not refused.
   *
   * Interest owed is owed regardless of whether someone may currently sign in,
   * and the usual reason to credit by hand is to correct something — often for
   * an account that was suspended while the problem was investigated. Blocking
   * it here would mean the correction cannot be made until access is restored,
   * which inverts the order those two things normally happen in.
   */

  const treasury = await getPlatformBalance(CASH_ASSET_ID, 'platform_treasury')
  if (compareAmounts(treasury, input.amount) < 0) {
    throw new InterestError(
      `The treasury holds $${asDollars(treasury)} but this would pay out $${input.amount}. ` +
        'Fund the treasury first — crediting anyway would take the shortfall from other customers’ balances.',
      'treasury_short',
    )
  }

  const treasuryAccount = await ensureAccount(CASH_ASSET_ID, 'platform_treasury', null)
  const availableAccount = await ensureAccount(CASH_ASSET_ID, 'user_available', recipient.id)

  let transactionId: string
  try {
    transactionId = await postTransaction({
      type: 'interest_credit',
      idempotencyKey: `interest-credit:${input.idempotencyKey}`,
      description: `Interest credited to ${recipient.email}: ${input.amount} ${CASH_SYMBOL}`,
      metadata: {
        userId: recipient.id,
        amount: input.amount,
        reason: input.reason,
        creditedBy: actor.id,
      },
      createdBy: actor.id,
      postings: [
        { accountId: treasuryAccount, assetId: CASH_ASSET_ID, amount: negate(input.amount) },
        { accountId: availableAccount, assetId: CASH_ASSET_ID, amount: input.amount },
      ],
    })
  } catch (cause) {
    /*
     * A duplicate is a double submission, not a failure to report as one. The
     * first posting stands; saying "already credited" is the honest answer and
     * stops an operator retrying until they accidentally pay twice under a
     * fresh key.
     */
    if (cause instanceof Error && cause.message.includes('already exists')) {
      throw new InterestError(
        'That credit has already been posted. Reload before trying again.',
        'duplicate',
      )
    }
    throw cause
  }

  await recordAudit({
    actorId: actor.id,
    actorRole: 'admin',
    action: AuditAction.InterestCredited,
    targetType: 'user',
    targetId: recipient.id,
    metadata: {
      amount: input.amount,
      assetId: CASH_ASSET_ID,
      reason: input.reason,
      transactionId,
    },
    context: actor.context,
  })

  /*
   * Told, not left to notice.
   *
   * Money appearing in an account with no explanation reads as an error to the
   * person it happened to, and the first thing they do is ask support what it
   * is. The reason the operator gave is carried through verbatim for that.
   */
  await notify({
    userId: recipient.id,
    kind: 'interest_credited',
    title: `$${input.amount} interest credited`,
    body: `${input.reason} The amount is available in your balance now.`,
    href: '/dashboard/transactions',
    email: true,
  })

  return {
    transactionId,
    userId: recipient.id,
    amount: input.amount,
    treasuryBalance: asDollars(await getPlatformBalance(CASH_ASSET_ID, 'platform_treasury')),
  }
}
