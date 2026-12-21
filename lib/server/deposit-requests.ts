import 'server-only'
import { and, desc, eq, sql } from 'drizzle-orm'
import { db } from '@/db'
import { deposits } from '@/db/ledger-schema'
import { assets, users } from '@/db/schema'
import { CASH_ASSET_ID, CASH_SYMBOL } from '@/lib/cash'
import { AuditAction, recordAudit } from './audit'
import { defaultConfirmationsFor } from './confirmations'
import { getUserDepositAddress } from './deposit-addresses'
import { notify, notifyAdmins } from './notifications'
import type { RequestContext } from './session'

/**
 * Customer-raised deposit requests.
 *
 * A customer submitting one is making a **claim** — "I have sent this" — not
 * reporting something the platform observed. That is why these land in
 * `pending_review` with `source = 'customer'`, kept apart from `detected`,
 * which means the transfer was actually seen.
 *
 * **Approving credits the claimed amount without verifying it.** That is the
 * operator's instruction, and the consequence is worth stating where whoever
 * next reads this will see it: nothing in this file, or anywhere below it,
 * checks that the money arrived. Whatever figure the customer typed becomes
 * real spendable balance the moment an operator clicks Approve — investable,
 * withdrawable, and counted toward referral commission. The single control is
 * that a human has to click, so the admin screen shows the amount plainly and
 * names it as unverified.
 *
 * To restore verification later, require `txHash` on approval and check it
 * against the chain or the custodian before calling `approveDepositRequest`.
 *
 * ### Dollars in, crypto underneath
 *
 * The amount is **dollars**, and that is what gets credited — no conversion,
 * no rate, no rounding. `gatewayAssetId` and `network` say where the money was
 * physically sent (a USDT address on Tron, say), which stays recorded on the
 * row so an operator can go and look for it; but the balance is cash.
 *
 * Both facts are true at once and both are kept. Previously only the second
 * was: a customer typing 5000 into a field labelled "Amount — USD" had 5000
 * *BTC* posted to their account, which the dashboard then multiplied by the
 * Bitcoin price.
 */

export class DepositRequestError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'unknown_asset'
      | 'no_address'
      | 'invalid_amount'
      | 'not_found'
      | 'wrong_status'
      | 'duplicate',
  ) {
    super(message)
    this.name = 'DepositRequestError'
  }
}

/* ------------------------------------------------------------------ */
/* Customer: raising a request                                         */
/* ------------------------------------------------------------------ */

export interface CreateDepositRequestInput {
  userId: string
  /**
   * The asset whose address the customer paid to — the *destination*, not the
   * denomination. Used to find their assigned address; never credited.
   */
  gatewayAssetId: string
  /** Dollars, as a decimal string. Never a float. */
  amount: string
  network?: string
  /** Optional: many customers can paste one, and it helps the operator look. */
  txHash?: string
  note?: string
  context?: RequestContext
}

export async function createDepositRequest(input: CreateDepositRequestInput) {
  if (!/^\d+(\.\d{1,18})?$/.test(input.amount) || Number(input.amount) <= 0) {
    throw new DepositRequestError('Enter an amount greater than zero.', 'invalid_amount')
  }

  const [gateway] = await db
    .select()
    .from(assets)
    .where(eq(assets.id, input.gatewayAssetId))
    .limit(1)
  if (!gateway) throw new DepositRequestError('Unknown gateway.', 'unknown_asset')

  /*
   * Pinned to the address actually issued to this customer. A request against
   * a gateway they were never given has no destination the money could have
   * gone to, and would be unattributable on review.
   */
  const assigned = await getUserDepositAddress(
    input.userId,
    input.gatewayAssetId,
    input.network,
  )
  if (!assigned) {
    throw new DepositRequestError(
      `No ${gateway.symbol} deposit address is assigned to your account, so there is nowhere ` +
        'this could have been sent. Contact support.',
      'no_address',
    )
  }

  const [row] = await db
    .insert(deposits)
    .values({
      userId: input.userId,
      /*
       * Dollars. The gateway the customer paid through is recorded in
       * `network` and `address` below, where it belongs — it is a destination,
       * not a currency the customer's balance is held in.
       */
      assetId: CASH_ASSET_ID,
      amount: input.amount,
      network: assigned.network,
      address: assigned.address,
      txHash: input.txHash?.trim() || null,
      confirmations: 0,
      requiredConfirmations: defaultConfirmationsFor(
        input.gatewayAssetId,
        assigned.network,
      ),
      status: 'pending_review',
      source: 'customer',
      customerNote: input.note?.trim() || null,
      provider: 'customer',
    })
    .returning()

  await recordAudit({
    actorId: input.userId,
    actorRole: 'user',
    action: AuditAction.DepositRecorded,
    targetType: 'deposit',
    targetId: row.id,
    metadata: {
      source: 'customer',
      assetId: CASH_ASSET_ID,
      amount: input.amount,
      /** Where it was sent, as opposed to what was credited. */
      gateway: `${input.gatewayAssetId}:${assigned.network}`,
      unverified: true,
    },
    context: input.context,
  })

  const [customer] = await db
    .select({ firstName: users.firstName, lastName: users.lastName, email: users.email })
    .from(users)
    .where(eq(users.id, input.userId))
    .limit(1)

  const reference = row.id.split('-')[0].toUpperCase()

  await notify({
    userId: input.userId,
    kind: 'deposit_submitted',
    title: 'Deposit request submitted',
    body:
      `Your request to deposit $${input.amount} is awaiting review. ` +
      `Reference #${reference}.`,
    href: '/dashboard/deposits',
    email: true,
    ctaLabel: 'View your deposits',
  })

  await notifyAdmins({
    kind: 'deposit_pending_review',
    title: 'Deposit awaiting approval',
    body:
      `${customer ? `${customer.firstName} ${customer.lastName}` : 'A customer'} submitted ` +
      `$${input.amount} via ${gateway.symbol}. Reference #${reference}.`,
    href: '/admin/deposits',
    email: true,
    ctaLabel: 'Review it',
  })

  return { ...row, reference, assetSymbol: CASH_SYMBOL }
}

/* ------------------------------------------------------------------ */
/* Customer: their own requests                                        */
/* ------------------------------------------------------------------ */

/**
 * A customer's own deposit requests, newest first.
 *
 * Only the ones still awaiting a decision. Once approved, a deposit is a
 * ledger entry and shows in transaction history like any other — keeping a
 * copy here as well would have the same money appearing twice on one page.
 */
export async function listMyDepositRequests(userId: string) {
  const rows = await db
    .select({
      id: deposits.id,
      assetId: deposits.assetId,
      amount: deposits.amount,
      network: deposits.network,
      txHash: deposits.txHash,
      detectedAt: deposits.detectedAt,
    })
    .from(deposits)
    .where(and(eq(deposits.userId, userId), eq(deposits.status, 'pending_review')))
    .orderBy(desc(deposits.detectedAt))

  return rows.map((row) => ({
    ...row,
    reference: row.id.split('-')[0].toUpperCase(),
    symbol: row.assetId.toUpperCase(),
    detectedAt: row.detectedAt.toISOString(),
  }))
}

/* ------------------------------------------------------------------ */
/* Operator: the review queue                                          */
/* ------------------------------------------------------------------ */

export async function listPendingDepositRequests() {
  const rows = await db
    .select({
      id: deposits.id,
      userId: deposits.userId,
      userName: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
      userEmail: users.email,
      assetId: deposits.assetId,
      amount: deposits.amount,
      network: deposits.network,
      address: deposits.address,
      txHash: deposits.txHash,
      customerNote: deposits.customerNote,
      status: deposits.status,
      source: deposits.source,
      detectedAt: deposits.detectedAt,
    })
    .from(deposits)
    .innerJoin(users, eq(users.id, deposits.userId))
    .where(eq(deposits.status, 'pending_review'))
    .orderBy(desc(deposits.detectedAt))

  return rows.map((row) => ({
    ...row,
    reference: row.id.split('-')[0].toUpperCase(),
    symbol: row.assetId.toUpperCase(),
    detectedAt: row.detectedAt.toISOString(),
  }))
}

/* ------------------------------------------------------------------ */
/* Operator: deciding                                                  */
/* ------------------------------------------------------------------ */

/**
 * Approves a customer's claim and credits it.
 *
 * **No verification happens here.** The amount the customer typed is credited
 * as-is. `confirmations` is left at whatever was observed — zero, for a claim
 * nobody checked — rather than being set to the required count, because
 * writing a confirmation figure the platform never saw would put a false
 * number in the ledger's own evidence trail. The audit entry records
 * `verified: false` so the decision is legible afterwards.
 *
 * Crediting goes through `creditConfirmedDeposit` with an explicit override,
 * so the ledger posting, the audit entry, the customer email and the referral
 * commission all run exactly as they do for a verified deposit.
 */
export async function approveDepositRequest(
  depositId: string,
  actor: { id: string; context?: RequestContext },
  options: { txHash?: string } = {},
) {
  const [deposit] = await db.select().from(deposits).where(eq(deposits.id, depositId)).limit(1)
  if (!deposit) throw new DepositRequestError('No deposit with that id.', 'not_found')

  if (deposit.status !== 'pending_review') {
    throw new DepositRequestError(
      `That request is "${deposit.status}", not awaiting review.`,
      'wrong_status',
    )
  }

  // An operator who looked up the transaction can record it as they approve.
  if (options.txHash?.trim()) {
    await db
      .update(deposits)
      .set({ txHash: options.txHash.trim() })
      .where(eq(deposits.id, depositId))
  }

  // Move out of pending_review so the shared credit path accepts it.
  await db
    .update(deposits)
    .set({ status: 'detected' })
    .where(and(eq(deposits.id, depositId), eq(deposits.status, 'pending_review')))

  const { creditConfirmedDeposit } = await import('./transfers')
  await creditConfirmedDeposit(depositId, actor, { skipConfirmationCheck: true })

  const [asset] = await db
    .select()
    .from(assets)
    .where(eq(assets.id, deposit.assetId))
    .limit(1)

  await notify({
    userId: deposit.userId,
    kind: 'deposit_approved',
    title: 'Deposit approved',
    body: `$${deposit.amount} has been credited to your balance.`,
    href: '/dashboard/transactions',
    /*
     * No email here: `creditConfirmedDeposit` has already sent the deposit
     * notice for this same credit. A second mail saying the same thing
     * teaches people to ignore both.
     */
  })

  return { credited: true }
}

export async function rejectDepositRequest(
  depositId: string,
  reason: string,
  actor: { id: string; context?: RequestContext },
) {
  const [deposit] = await db.select().from(deposits).where(eq(deposits.id, depositId)).limit(1)
  if (!deposit) throw new DepositRequestError('No deposit with that id.', 'not_found')

  if (deposit.status !== 'pending_review') {
    throw new DepositRequestError(
      `That request is "${deposit.status}", not awaiting review.`,
      'wrong_status',
    )
  }

  const { rejectDeposit } = await import('./transfers')
  await rejectDeposit(depositId, reason, actor)

  const [asset] = await db
    .select()
    .from(assets)
    .where(eq(assets.id, deposit.assetId))
    .limit(1)

  await notify({
    userId: deposit.userId,
    kind: 'deposit_rejected',
    title: 'Deposit request rejected',
    body:
      `Your request to deposit $${deposit.amount} was not approved. Reason: ${reason}`,
    href: '/dashboard/deposits',
    email: true,
    ctaLabel: 'View your deposits',
  })

  return { rejected: true }
}
