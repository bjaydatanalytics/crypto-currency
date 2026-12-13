import 'server-only'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { assets, users } from '@/db/schema'
import { AuditAction, recordAudit } from './audit'
import { ensureAccount, getUserBalances, hasSufficientFunds, negate, postTransaction } from './ledger'
import { sendTransactionNotice } from './mailer'
import type { RequestContext } from './session'

/**
 * Sending balance to another customer.
 *
 * One ledger transaction, two postings: the sender's spendable account is
 * debited and the recipient's is credited by the same amount. It sums to
 * zero, so no value is created or destroyed — the money changes hands and
 * the platform's total is unmoved.
 *
 * **There is no transfer between "deposit" and "interest" wallets.** The
 * ledger holds one spendable account per asset; those two figures on the
 * dashboard are different views of it, with interest being the subset paid
 * out by matured contracts. A transfer between them would be a transaction
 * from an account to itself, which is a no-op dressed up as a feature.
 *
 * **A completed transfer cannot be reversed.** Ledger entries are immutable,
 * so putting it right means the recipient sending it back. That is why the
 * caller is expected to confirm the recipient before this runs.
 */

export class TransferError extends Error {
  constructor(
    message: string,
    readonly code:
      | 'unknown_recipient'
      | 'self_transfer'
      | 'unknown_asset'
      | 'insufficient_funds'
      | 'recipient_inactive'
      | 'invalid_amount',
  ) {
    super(message)
    this.name = 'TransferError'
  }
}

/** What the sender is shown before confirming. */
export interface RecipientPreview {
  id: string
  /** First name and surname initial — enough to recognise, not a full identity. */
  name: string
}

/**
 * Resolves a recipient by email.
 *
 * Returns a shortened name rather than the full one: the sender needs enough
 * to catch a wrong address before sending, and the recipient never agreed to
 * have their full identity shown to whoever types their email.
 *
 * This does confirm that an address is registered, which is an enumeration
 * signal. It is accepted deliberately — sending money to the wrong person is
 * irreversible, so confirming the destination matters more — and the route
 * that calls it requires a session.
 */
export async function findTransferRecipient(
  email: string,
  senderId: string,
): Promise<RecipientPreview> {
  const normalised = email.trim().toLowerCase()

  const [row] = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      status: users.status,
    })
    .from(users)
    .where(eq(users.email, normalised))
    .limit(1)

  if (!row) throw new TransferError('No account uses that email address.', 'unknown_recipient')
  if (row.id === senderId) {
    throw new TransferError('That is your own account.', 'self_transfer')
  }
  if (row.status !== 'active') {
    throw new TransferError(
      'That account cannot receive transfers at the moment.',
      'recipient_inactive',
    )
  }

  return { id: row.id, name: `${row.firstName} ${row.lastName.charAt(0)}.` }
}

export interface TransferInput {
  senderId: string
  senderEmail: string
  recipientEmail: string
  assetId: string
  /** Decimal string in asset units — never a float. */
  amount: string
  /** Supplied by the client so a double-submit cannot send twice. */
  idempotencyKey: string
  context?: RequestContext
}

export interface TransferResult {
  transactionId: string
  recipientName: string
  amount: string
  assetSymbol: string
}

export async function transferBalance(input: TransferInput): Promise<TransferResult> {
  if (!/^\d+(\.\d{1,18})?$/.test(input.amount) || Number(input.amount) <= 0) {
    throw new TransferError('Enter an amount greater than zero.', 'invalid_amount')
  }

  const recipient = await findTransferRecipient(input.recipientEmail, input.senderId)

  const [asset] = await db
    .select()
    .from(assets)
    .where(eq(assets.id, input.assetId))
    .limit(1)
  if (!asset) throw new TransferError('Unknown asset.', 'unknown_asset')

  /**
   * Checked against the spendable balance only.
   *
   * Anything locked in a running contract or a pending withdrawal is not the
   * sender's to give away, and `user_locked` is deliberately not consulted.
   */
  const balances = await getUserBalances(input.senderId)
  const available = balances.find((b) => b.assetId === input.assetId)?.available ?? '0'

  if (!hasSufficientFunds(available, input.amount)) {
    throw new TransferError(
      `You have ${available} ${asset.symbol} available, which is less than ${input.amount}.`,
      'insufficient_funds',
    )
  }

  const senderAccount = await ensureAccount(input.assetId, 'user_available', input.senderId)
  const recipientAccount = await ensureAccount(input.assetId, 'user_available', recipient.id)

  // Debit the sender, credit the recipient. Sums to zero.
  const transactionId = await postTransaction({
    type: 'transfer',
    idempotencyKey: `transfer:${input.idempotencyKey}`,
    description: `Balance transfer of ${input.amount} ${asset.symbol}`,
    metadata: { senderId: input.senderId, recipientId: recipient.id },
    postings: [
      { accountId: senderAccount, assetId: input.assetId, amount: negate(input.amount) },
      { accountId: recipientAccount, assetId: input.assetId, amount: input.amount },
    ],
  })

  await recordAudit({
    actorId: input.senderId,
    actorRole: 'user',
    action: AuditAction.AdminUpdatedUser,
    targetType: 'ledger_transaction',
    targetId: transactionId,
    metadata: {
      kind: 'balance_transfer',
      recipientId: recipient.id,
      assetId: input.assetId,
      amount: input.amount,
    },
    context: input.context,
  })

  /*
   * Both sides are told. The sender gets a record of money leaving, and the
   * recipient learns funds arrived without having to check — and an
   * unexpected debit is how a compromised account is noticed.
   */
  const [recipientRow] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, recipient.id))
    .limit(1)

  await sendTransactionNotice({
    userId: input.senderId,
    to: input.senderEmail,
    kind: 'withdrawal',
    amount: input.amount,
    asset: asset.symbol,
  }).catch(() => {
    // A delivery failure must not undo a committed ledger movement.
  })

  if (recipientRow) {
    await sendTransactionNotice({
      userId: recipient.id,
      to: recipientRow.email,
      kind: 'deposit',
      amount: input.amount,
      asset: asset.symbol,
    }).catch(() => {})
  }

  return {
    transactionId,
    recipientName: recipient.name,
    amount: input.amount,
    assetSymbol: asset.symbol,
  }
}
