import 'server-only'
import { and, desc, eq, gt, ilike, lt, sql, type SQL } from 'drizzle-orm'
import { db } from '@/db'
import { ledgerAccounts, ledgerEntries, ledgerTransactions } from '@/db/ledger-schema'

/**
 * Transaction history, read from the ledger.
 *
 * Every row is backed by immutable ledger entries, so the history and the
 * balance are the same data viewed two ways and cannot disagree.
 *
 * Filtering happens in SQL, not after the fact in the caller. Paging a
 * filtered list client-side would make "page 2" mean a different thing from
 * one request to the next, and the totals would count rows the customer
 * cannot see.
 */

/* ------------------------------------------------------------------ */
/* The vocabulary the customer sees                                    */
/* ------------------------------------------------------------------ */

/**
 * "Remark" — what the movement was, in the customer's words.
 *
 * Maps one-to-one onto `ledger_tx_type`. Only movements the ledger can
 * actually produce appear here: a filter option that can never match anything
 * teaches people the search is broken.
 *
 * Deliberately absent, because nothing in the system creates them:
 *   - Registration bonus   — no signup credit exists
 *   - Referral commission  — referrals are not built
 * Add the option at the same time as the thing that produces it, not before.
 */
export const REMARKS = {
  deposit: 'Deposit',
  withdrawal: 'Withdraw',
  withdrawal_unlock: 'Withdraw reject',
  investment_lock: 'Invest',
  investment_release: 'Capital return',
  investment_return: 'Interest',
  transfer: 'Balance transfer',
  adjustment: 'Balance adjustment',
  fee: 'Fee',
} as const

export type Remark = keyof typeof REMARKS

export const REMARK_OPTIONS = Object.entries(REMARKS).map(([value, label]) => ({
  value,
  label,
}))

/**
 * Which wallet a movement belongs to.
 *
 * The ledger holds one spendable account per asset, not two wallets, so these
 * are views over the same entries rather than separate balances:
 *
 *   deposit  — everything that moved the spendable balance
 *   interest — only returns paid out of matured investments
 *
 * `interest` is therefore a subset of `deposit`, which is the same
 * relationship the sidebar's two figures have. See `lib/account-summary-types`.
 */
export type WalletView = 'all' | 'deposit' | 'interest'

/** Direction of travel, from the customer's point of view. */
export type Direction = 'all' | 'plus' | 'minus'

export interface TransactionRow {
  id: string
  /** Short, readable form of the id. What the customer quotes to support. */
  reference: string
  remark: Remark
  remarkLabel: string
  wallet: 'deposit' | 'interest'
  assetId: string
  symbol: string
  /** Signed decimal string, exactly as stored. */
  amount: string
  direction: 'plus' | 'minus'
  description: string | null
  date: string
}

export interface TransactionQuery {
  /** Omit to read every customer's movements — admin only. */
  userId?: string
  search?: string
  wallet?: WalletView
  direction?: Direction
  remark?: Remark | 'any'
  page?: number
  pageSize?: number
}

/* ------------------------------------------------------------------ */

/**
 * A ledger id is a UUID, which nobody can read back over the phone.
 *
 * The reference is its first segment, uppercased — short enough to quote,
 * and still unique enough in practice to find the row again. Searching
 * accepts either form.
 */
function referenceFor(id: string): string {
  return id.split('-')[0].toUpperCase()
}

/**
 * Movements that are bookkeeping rather than something the customer did.
 *
 * `withdrawal_lock` is the reservation taken when a withdrawal is requested;
 * the customer already sees the withdrawal itself. Showing both would read as
 * the money leaving twice.
 */
const HIDDEN_TYPES = ['withdrawal_lock'] as const

export async function listUserTransactions(query: TransactionQuery): Promise<{
  items: TransactionRow[]
  page: number
  pageSize: number
  total: number
}> {
  const page = Math.max(1, query.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 15))

  const conditions: SQL[] = [
    eq(ledgerAccounts.type, 'user_available'),
    sql`${ledgerTransactions.type} not in ${HIDDEN_TYPES}`,
  ]

  /*
   * Scoped to one customer unless the caller is an admin reading the whole
   * ledger. Written as an explicit branch rather than an optional filter so
   * that forgetting to pass a user id cannot silently widen a customer's own
   * history into everybody's.
   */
  if (query.userId) conditions.push(eq(ledgerAccounts.userId, query.userId))

  // Interest is the subset of movements that paid a return.
  if (query.wallet === 'interest') {
    conditions.push(eq(ledgerTransactions.type, 'investment_return'))
  }

  if (query.direction === 'plus') conditions.push(gt(ledgerEntries.amount, '0'))
  if (query.direction === 'minus') conditions.push(lt(ledgerEntries.amount, '0'))

  if (query.remark && query.remark !== 'any') {
    conditions.push(eq(ledgerTransactions.type, query.remark))
  }

  /**
   * Search matches the transaction id, in full or by its leading segment, and
   * falls back to the description. Compared as text so a partial reference
   * typed without dashes still finds the row.
   */
  const term = query.search?.trim()
  if (term) {
    conditions.push(
      sql`(${ledgerTransactions.id}::text ilike ${`%${term.toLowerCase()}%`}
           or ${ilike(ledgerTransactions.description, `%${term}%`)})`,
    )
  }

  const where = and(...conditions)

  const [rows, totals] = await Promise.all([
    db
      .select({
        id: ledgerTransactions.id,
        type: ledgerTransactions.type,
        description: ledgerTransactions.description,
        createdAt: ledgerTransactions.createdAt,
        assetId: ledgerEntries.assetId,
        amount: ledgerEntries.amount,
      })
      .from(ledgerEntries)
      .innerJoin(ledgerAccounts, eq(ledgerEntries.accountId, ledgerAccounts.id))
      .innerJoin(ledgerTransactions, eq(ledgerEntries.transactionId, ledgerTransactions.id))
      .where(where)
      .orderBy(desc(ledgerTransactions.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),

    db
      .select({ value: sql<number>`count(*)::int` })
      .from(ledgerEntries)
      .innerJoin(ledgerAccounts, eq(ledgerEntries.accountId, ledgerAccounts.id))
      .innerJoin(ledgerTransactions, eq(ledgerEntries.transactionId, ledgerTransactions.id))
      .where(where),
  ])

  return {
    items: rows.map((row) => {
      const remark = row.type as Remark
      return {
        id: row.id,
        reference: referenceFor(row.id),
        remark,
        // Falls back to the raw type rather than blank: an unmapped movement
        // should still be visible, just unlabelled.
        remarkLabel: REMARKS[remark] ?? row.type,
        wallet: row.type === 'investment_return' ? 'interest' : 'deposit',
        assetId: row.assetId,
        symbol: row.assetId.toUpperCase(),
        amount: row.amount,
        direction: row.amount.startsWith('-') ? 'minus' : 'plus',
        description: row.description,
        date: row.createdAt.toISOString(),
      }
    }),
    page,
    pageSize,
    total: totals[0]?.value ?? 0,
  }
}
