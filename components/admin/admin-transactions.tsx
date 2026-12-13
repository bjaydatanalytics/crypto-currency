'use client'

import { useCallback, useEffect, useState } from 'react'
import { Receipt, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { SkeletonRows } from '@/components/ui/skeleton'
import {
  MobileCard,
  MobileCardList,
  MobileRow,
  Table,
  TableWrap,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from '@/components/ui/table'
import {
  listAllTransactions,
  REMARK_LABELS,
  type Remark,
  type TransactionHistoryPage,
} from '@/lib/api/transaction-history'
import { cn, formatDate } from '@/lib/utils'

/**
 * Platform-wide ledger activity.
 *
 * Reads `/api/admin/transactions`, which is unscoped. It previously read the
 * customer route, so an operator opening "All transactions" was shown only
 * their own movements — and once that route was rebuilt around ledger
 * remarks, it crashed on fields the response no longer carried.
 *
 * Read-only by design. Approving or reversing a movement is a ledger write
 * and belongs behind its own audited endpoint, not a button on a list.
 */

const REMARK_FILTERS = [
  { value: 'any', label: 'All movements' },
  ...Object.entries(REMARK_LABELS).map(([value, label]) => ({ value, label })),
]

const DIRECTIONS = [
  { value: 'all', label: 'In and out' },
  { value: 'plus', label: 'In only' },
  { value: 'minus', label: 'Out only' },
]

/** Trims the ledger's full-scale decimals without altering the value. */
function trimZeros(value: string): string {
  const bare = value.startsWith('-') ? value.slice(1) : value
  const trimmed = bare.includes('.') ? bare.replace(/\.?0+$/, '') : bare
  return trimmed || '0'
}

export function AdminTransactions({
  remark: fixedRemark,
  title,
}: {
  /** Pins the screen to one movement type, e.g. the Deposits view. */
  remark?: Remark
  title: string
}) {
  const [data, setData] = useState<TransactionHistoryPage | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [remark, setRemark] = useState<string>(fixedRemark ?? 'any')
  const [direction, setDirection] = useState('all')
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState('')
  const [page, setPage] = useState(1)

  const load = useCallback(async () => {
    try {
      setData(null)
      setData(
        await listAllTransactions({
          remark: remark as Remark | 'any',
          direction: direction as 'all' | 'plus' | 'minus',
          search: applied,
          page,
          pageSize: 50,
        }),
      )
      setLoadError(null)
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load ledger activity.')
      setData({ items: [], page: 1, pageSize: 50, total: 0 })
    }
  }, [remark, direction, applied, page])

  useEffect(() => {
    void load()
  }, [load])

  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <Card>
      <CardHeader className="flex-col items-start gap-4 lg:flex-row lg:items-center">
        <div>
          <CardTitle>{title}</CardTitle>
          <p className="mt-1 text-xs text-muted">
            {data === null ? 'Loading…' : `${data.total} movement${data.total === 1 ? '' : 's'}`}
          </p>
        </div>

        <div className="flex w-full flex-col gap-3 lg:ml-auto lg:w-auto lg:flex-row">
          {!fixedRemark && (
            <div className="lg:w-48">
              <Select
                aria-label="Filter by movement"
                options={REMARK_FILTERS}
                value={remark}
                onChange={(event) => {
                  setRemark(event.target.value)
                  setPage(1)
                }}
              />
            </div>
          )}
          <div className="lg:w-40">
            <Select
              aria-label="Filter by direction"
              options={DIRECTIONS}
              value={direction}
              onChange={(event) => {
                setDirection(event.target.value)
                setPage(1)
              }}
            />
          </div>
          <form
            className="lg:w-64"
            onSubmit={(event) => {
              event.preventDefault()
              setApplied(search)
              setPage(1)
            }}
          >
            <Input
              type="search"
              placeholder="Reference or description"
              aria-label="Search ledger"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              icon={<Search className="h-4 w-4" />}
            />
          </form>
        </div>
      </CardHeader>

      <CardBody className="p-4 sm:p-0">
        {loadError ? (
          <div className="p-1 sm:p-5">
            <p className="text-sm font-medium text-negative">Could not load ledger activity</p>
            <p className="mt-1 text-sm leading-relaxed text-ink/75">{loadError}</p>
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        ) : data === null ? (
          <div className="p-1 sm:p-5">
            <SkeletonRows rows={6} />
          </div>
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-5 w-5" />}
            title="No movements"
            description="Nothing on the ledger matches these filters."
            className="border-0"
          />
        ) : (
          <>
            <TableWrap className="hidden lg:block">
              <Table className="min-w-[760px]">
                <Thead>
                  <Tr>
                    <Th>Date</Th>
                    <Th>Reference</Th>
                    <Th>Movement</Th>
                    <Th>Asset</Th>
                    <Th numeric>Amount</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {data.items.map((tx) => (
                    <Tr key={`${tx.id}-${tx.assetId}`}>
                      <Td className="text-muted">{formatDate(tx.date, 'datetime')}</Td>
                      <Td className="num text-muted">#{tx.reference}</Td>
                      <Td>
                        {tx.remarkLabel}
                        {tx.description && (
                          <span className="block text-xs text-muted">{tx.description}</span>
                        )}
                      </Td>
                      <Td>{tx.symbol}</Td>
                      <Td numeric>
                        <span
                          className={cn(
                            'num font-medium',
                            tx.direction === 'plus' ? 'text-positive' : 'text-negative',
                          )}
                        >
                          {tx.direction === 'plus' ? '+' : '−'}
                          {trimZeros(tx.amount)}
                        </span>
                      </Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </TableWrap>

            <MobileCardList className="lg:hidden">
              {data.items.map((tx) => (
                <MobileCard key={`${tx.id}-${tx.assetId}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{tx.remarkLabel}</p>
                      <p className="num truncate text-xs text-muted">#{tx.reference}</p>
                    </div>
                    <span
                      className={cn(
                        'num shrink-0 text-sm font-semibold',
                        tx.direction === 'plus' ? 'text-positive' : 'text-negative',
                      )}
                    >
                      {tx.direction === 'plus' ? '+' : '−'}
                      {trimZeros(tx.amount)} {tx.symbol}
                    </span>
                  </div>
                  <div className="mt-3 divide-y divide-line border-t border-line pt-1">
                    <MobileRow label="Date" value={formatDate(tx.date, 'datetime')} />
                  </div>
                </MobileCard>
              ))}
            </MobileCardList>

            {lastPage > 1 && (
              <div className="flex items-center justify-between gap-3 p-4 sm:px-5">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={data.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <p className="text-[13px] text-muted">
                  Page {data.page} of {lastPage}
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={data.page >= lastPage}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        )}
      </CardBody>
    </Card>
  )
}
