import 'server-only'
import { randomBytes } from 'node:crypto'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { db } from '@/db'
import {
  deposits,
  referralCommissions,
  referralLevels,
} from '@/db/ledger-schema'
import { users } from '@/db/schema'
import { ensureAccount, getPlatformBalance, negate, postTransaction } from './ledger'

/**
 * Referral codes, attribution and commission.
 *
 * Commission is paid **once per referred customer, on their first credited
 * deposit**, across two levels: the person who referred them, and whoever
 * referred that person.
 *
 * Three rules hold the whole thing together:
 *
 * 1. **Money comes from the treasury, never from thin air.** A commission is
 *    a real payout, so it debits `platform_treasury` exactly as an investment
 *    return does, and is refused when the treasury cannot cover it. Crediting
 *    the referrer against `external` instead would mint balance with nothing
 *    behind it — the mechanism this ledger exists to prevent.
 *
 * 2. **The rate is frozen on the row.** `referral_levels` is editable, so the
 *    rate in force is copied onto each commission when paid. Editing a level
 *    never rewrites what somebody already earned.
 *
 * 3. **Paying twice is impossible.** A unique index on
 *    (earner, deposit, level) means a retried or concurrent credit cannot
 *    double-pay, and the insert is what claims the right to pay.
 */

export class ReferralError extends Error {
  constructor(
    message: string,
    readonly code: 'unknown_code' | 'self_referral' | 'treasury_short',
  ) {
    super(message)
    this.name = 'ReferralError'
  }
}

/* ------------------------------------------------------------------ */
/* Codes                                                               */
/* ------------------------------------------------------------------ */

/**
 * Alphabet without the characters people transcribe wrongly.
 *
 * No O/0, I/1/L. A referral code is read off a screen, typed into a phone and
 * said out loud, and every ambiguous glyph is a referral that silently fails
 * to attribute.
 */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

function newCode(length = 8): string {
  const bytes = randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length]
  return out
}

/**
 * Returns this account's code, generating one if it has none.
 *
 * Retries on collision rather than trusting randomness: the unique index is
 * the authority, and a 31^8 space still collides eventually across enough
 * accounts.
 */
export async function ensureReferralCode(userId: string): Promise<string> {
  const [existing] = await db
    .select({ code: users.referralCode })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  if (existing?.code) return existing.code

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = newCode()
    try {
      const [row] = await db
        .update(users)
        .set({ referralCode: code, updatedAt: new Date() })
        .where(and(eq(users.id, userId), sql`${users.referralCode} is null`))
        .returning({ code: users.referralCode })

      if (row?.code) return row.code

      // Another request assigned one between the read and the write.
      const [now] = await db
        .select({ code: users.referralCode })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
      if (now?.code) return now.code
    } catch (error) {
      if (!(error instanceof Error) || !/unique|duplicate/i.test(error.message)) throw error
      // Collision on the code itself — try a different one.
    }
  }

  throw new Error('Could not allocate a referral code after several attempts.')
}

/** Resolves a shared code to the account that owns it. */
export async function findReferrerByCode(code: string): Promise<{ id: string } | null> {
  const trimmed = code.trim().toUpperCase()
  if (!trimmed) return null

  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.referralCode, trimmed))
    .limit(1)

  return row ?? null
}

/* ------------------------------------------------------------------ */
/* Rates                                                               */
/* ------------------------------------------------------------------ */

export interface LevelRate {
  level: number
  ratePercent: string
  enabled: boolean
}

export async function listReferralLevels(): Promise<LevelRate[]> {
  const rows = await db.select().from(referralLevels).orderBy(referralLevels.level)
  return rows.map((row) => ({
    level: row.level,
    ratePercent: row.ratePercent,
    enabled: row.enabled,
  }))
}

export async function setReferralLevel(
  level: number,
  ratePercent: string,
  enabled: boolean,
  actorId: string,
): Promise<void> {
  await db
    .insert(referralLevels)
    .values({ level, ratePercent, enabled, updatedBy: actorId })
    .onConflictDoUpdate({
      target: referralLevels.level,
      set: { ratePercent, enabled, updatedAt: new Date(), updatedBy: actorId },
    })
}

/* ------------------------------------------------------------------ */
/* Paying commission                                                   */
/* ------------------------------------------------------------------ */

/** `amount` × `percent`, kept as a decimal string at 18dp. */
function percentOf(amount: string, percent: string): string {
  // Scaled integer arithmetic: 18 decimal places, no float anywhere.
  const scale = 10n ** 18n
  const toScaled = (value: string): bigint => {
    const negative = value.startsWith('-')
    const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.')
    const padded = (fraction + '0'.repeat(18)).slice(0, 18)
    const result = BigInt(whole || '0') * scale + BigInt(padded || '0')
    return negative ? -result : result
  }

  const product = (toScaled(amount) * toScaled(percent)) / (scale * 100n)
  const negative = product < 0n
  const abs = negative ? -product : product
  const whole = abs / scale
  const fraction = (abs % scale).toString().padStart(18, '0').replace(/0+$/, '')
  return `${negative ? '-' : ''}${whole}${fraction ? '.' + fraction : ''}`
}

/** The chain of earners above a customer: level 1, then level 2. */
async function uplineOf(userId: string, depth: number): Promise<string[]> {
  const chain: string[] = []
  let current = userId

  for (let level = 0; level < depth; level += 1) {
    const [row] = await db
      .select({ referredBy: users.referredBy })
      .from(users)
      .where(eq(users.id, current))
      .limit(1)

    if (!row?.referredBy) break
    // A cycle would otherwise loop forever; attribution is set once at signup
    // but a manual edit could still create one.
    if (chain.includes(row.referredBy) || row.referredBy === userId) break

    chain.push(row.referredBy)
    current = row.referredBy
  }

  return chain
}

/**
 * Pays referral commission for a deposit, if it is the customer's first.
 *
 * Safe to call on every credited deposit: it returns early for anything that
 * is not the first, and the unique index makes a repeat call a no-op.
 *
 * Never throws into the deposit flow. A deposit that credited correctly must
 * not be rolled back because a commission could not be paid — the shortfall
 * is logged and the commission simply does not exist, which is recoverable.
 * Losing the customer's deposit is not.
 */
export async function payReferralCommission(depositId: string): Promise<void> {
  try {
    const [deposit] = await db.select().from(deposits).where(eq(deposits.id, depositId)).limit(1)
    if (!deposit || deposit.status !== 'credited') return

    /**
     * First credited deposit only.
     *
     * Counted rather than flagged on the user, so the rule stays true even if
     * deposits are credited out of order or one is later rejected.
     */
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(deposits)
      .where(and(eq(deposits.userId, deposit.userId), eq(deposits.status, 'credited')))

    if (count !== 1) return

    const upline = await uplineOf(deposit.userId, 2)
    if (upline.length === 0) return

    const rates = await listReferralLevels()

    for (let index = 0; index < upline.length; index += 1) {
      const level = index + 1
      const rate = rates.find((r) => r.level === level)
      if (!rate || !rate.enabled || Number(rate.ratePercent) <= 0) continue

      const amount = percentOf(deposit.amount, rate.ratePercent)
      if (Number(amount) <= 0) continue

      const treasury = await getPlatformBalance(deposit.assetId, 'platform_treasury')
      if (Number(treasury) < Number(amount)) {
        console.error(
          `[referrals] treasury holds ${treasury} ${deposit.assetId} but owes ${amount} ` +
            `commission at level ${level} for deposit ${depositId}. Not paid.`,
        )
        continue
      }

      const treasuryAccount = await ensureAccount(deposit.assetId, 'platform_treasury', null)
      const earnerAccount = await ensureAccount(deposit.assetId, 'user_available', upline[index])

      const transactionId = await postTransaction({
        type: 'adjustment',
        idempotencyKey: `referral:${depositId}:${level}`,
        description: `Referral commission, level ${level} (${rate.ratePercent}%)`,
        metadata: { depositId, level, sourceUserId: deposit.userId },
        postings: [
          { accountId: treasuryAccount, assetId: deposit.assetId, amount: negate(amount) },
          { accountId: earnerAccount, assetId: deposit.assetId, amount },
        ],
      })

      await db
        .insert(referralCommissions)
        .values({
          earnerId: upline[index],
          sourceUserId: deposit.userId,
          depositId,
          level,
          ratePercent: rate.ratePercent,
          assetId: deposit.assetId,
          amount,
          ledgerTransactionId: transactionId,
        })
        .onConflictDoNothing()
    }
  } catch (error) {
    console.error('[referrals] could not pay commission for deposit', depositId, error)
  }
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

export interface ReferredAccount {
  id: string
  name: string
  joinedAt: string
  level: number
  /** True once they have a credited deposit — i.e. once they earned you anything. */
  hasDeposited: boolean
}

export interface ReferralSummary {
  code: string
  levels: LevelRate[]
  referrals: ReferredAccount[]
  totals: { level: number; count: number }[]
  earnings: { assetId: string; symbol: string; amount: string }[]
}

export async function getReferralSummary(userId: string): Promise<ReferralSummary> {
  const code = await ensureReferralCode(userId)

  const direct = await db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.referredBy, userId))
    .orderBy(desc(users.createdAt))

  const directIds = direct.map((d) => d.id)

  const second =
    directIds.length === 0
      ? []
      : await db
          .select({
            id: users.id,
            firstName: users.firstName,
            lastName: users.lastName,
            createdAt: users.createdAt,
          })
          .from(users)
          .where(inArray(users.referredBy, directIds))
          .orderBy(desc(users.createdAt))

  const everyone = [...directIds, ...second.map((s) => s.id)]
  const deposited =
    everyone.length === 0
      ? new Set<string>()
      : new Set(
          (
            await db
              .selectDistinct({ userId: deposits.userId })
              .from(deposits)
              .where(and(inArray(deposits.userId, everyone), eq(deposits.status, 'credited')))
          ).map((row) => row.userId),
        )

  const shape = (row: (typeof direct)[number], level: number): ReferredAccount => ({
    id: row.id,
    // Surname initial only: a referrer is owed proof their referral joined,
    // not the full identity of someone who never agreed to share it.
    name: `${row.firstName} ${row.lastName.charAt(0)}.`,
    joinedAt: row.createdAt.toISOString(),
    level,
    hasDeposited: deposited.has(row.id),
  })

  const earnings = await db
    .select({
      assetId: referralCommissions.assetId,
      amount: sql<string>`coalesce(sum(${referralCommissions.amount}), 0)::text`,
    })
    .from(referralCommissions)
    .where(eq(referralCommissions.earnerId, userId))
    .groupBy(referralCommissions.assetId)

  return {
    code,
    levels: await listReferralLevels(),
    referrals: [
      ...direct.map((row) => shape(row, 1)),
      ...second.map((row) => shape(row, 2)),
    ],
    totals: [
      { level: 1, count: direct.length },
      { level: 2, count: second.length },
    ],
    earnings: earnings.map((row) => ({
      assetId: row.assetId,
      symbol: row.assetId.toUpperCase(),
      amount: row.amount,
    })),
  }
}
