/**
 * The customer's own transaction history.
 *
 * Separate from `lib/api/transactions.ts`, which still serves the older
 * portfolio-style views and keeps a mock fallback for them. This one has no
 * fallback: it is the ledger, and a sampled row here would be a movement of
 * money that never happened.
 */

import { request } from './client'

export type Remark =
  | 'deposit'
  | 'withdrawal'
  | 'withdrawal_unlock'
  | 'investment_lock'
  | 'investment_release'
  | 'investment_return'
  | 'transfer'
  | 'adjustment'
  | 'fee'

/** Mirrors `REMARKS` in `lib/server/transactions.ts`. */
export const REMARK_LABELS: Record<Remark, string> = {
  deposit: 'Deposit',
  withdrawal: 'Withdraw',
  withdrawal_unlock: 'Withdraw reject',
  investment_lock: 'Invest',
  investment_release: 'Capital return',
  investment_return: 'Interest',
  transfer: 'Balance transfer',
  adjustment: 'Balance adjustment',
  fee: 'Fee',
}

export interface TransactionRow {
  id: string
  reference: string
  remark: Remark
  remarkLabel: string
  wallet: 'deposit' | 'interest'
  assetId: string
  symbol: string
  /** Signed decimal string, exactly as the ledger stores it. */
  amount: string
  direction: 'plus' | 'minus'
  description: string | null
  date: string
}

export interface TransactionHistoryFilters {
  search?: string
  wallet?: 'all' | 'deposit' | 'interest'
  direction?: 'all' | 'plus' | 'minus'
  remark?: Remark | 'any'
  page?: number
  pageSize?: number
}

export interface TransactionHistoryPage {
  items: TransactionRow[]
  page: number
  pageSize: number
  total: number
}

export async function listMyTransactions(
  filters: TransactionHistoryFilters = {},
): Promise<TransactionHistoryPage> {
  return request<TransactionHistoryPage>('/transactions', {
    query: {
      search: filters.search || undefined,
      wallet: filters.wallet && filters.wallet !== 'all' ? filters.wallet : undefined,
      direction:
        filters.direction && filters.direction !== 'all' ? filters.direction : undefined,
      remark: filters.remark && filters.remark !== 'any' ? filters.remark : undefined,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  })
}

/**
 * Every customer's movements. Admin only — the route enforces it.
 *
 * Shares the row shape with `listMyTransactions`, so the admin table and the
 * customer one cannot drift apart.
 */
export async function listAllTransactions(
  filters: TransactionHistoryFilters = {},
): Promise<TransactionHistoryPage> {
  return request<TransactionHistoryPage>('/admin/transactions', {
    query: {
      search: filters.search || undefined,
      direction:
        filters.direction && filters.direction !== 'all' ? filters.direction : undefined,
      remark: filters.remark && filters.remark !== 'any' ? filters.remark : undefined,
      page: filters.page,
      pageSize: filters.pageSize,
    },
  })
}
