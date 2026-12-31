'use client'

import { useCallback, useEffect, useState } from 'react'
import { Ban, Coins, RotateCcw, Search, ShieldAlert, Users } from 'lucide-react'
import { CreditInterestDialog } from '@/components/admin/credit-interest-dialog'
import { Badge } from '@/components/ui/badge'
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
import { useToast } from '@/components/ui/toast'
import {
  fetchUsers,
  setAccountStatus,
  type AccountStatus,
  type AdminUserRecord,
} from '@/lib/api/admin'
import { formatDate } from '@/lib/utils'

/**
 * User administration.
 *
 * Identity verification was removed from the product, so this screen no
 * longer approves or rejects anything. What remains is the list of accounts
 * and the one destructive control an operator still has: suspending an
 * account, which revokes every one of its sessions immediately.
 */

const STATUS_FILTERS = [
  { value: 'all', label: 'All users' },
  { value: 'active', label: 'Active' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'closed', label: 'Closed' },
]

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback
}

/* ------------------------------------------------------------------ */
/* Decision dialog                                                     */
/* ------------------------------------------------------------------ */

export function UserReview({ currentAdminId }: { currentAdminId?: string }) {
  const { toast } = useToast()
  const [users, setUsers] = useState<AdminUserRecord[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  /** The customer whose interest dialog is open, or null when it is closed. */
  const [creditingUser, setCreditingUser] = useState<AdminUserRecord | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetchUsers({
        search,
        status: filter === 'all' ? undefined : (filter as AccountStatus),
        pageSize: 50,
      })
      setUsers(response.items)
      setLoadError(null)
    } catch (cause) {
      setLoadError(errorMessage(cause, 'Could not load users.'))
      setUsers([])
    }
  }, [search, filter])

  useEffect(() => {
    setUsers(null)
    const timer = setTimeout(() => void load(), 250)
    return () => clearTimeout(timer)
  }, [load])

  async function toggleStatus(user: AdminUserRecord) {
    const next: AccountStatus = user.status === 'active' ? 'suspended' : 'active'

    if (
      next === 'suspended' &&
      !window.confirm(
        `Suspend ${user.name}? Every one of their sessions is revoked immediately and they cannot sign in.`,
      )
    ) {
      return
    }

    try {
      await setAccountStatus(user.id, next)
      toast({
        tone: 'success',
        title: next === 'suspended' ? 'Account suspended' : 'Account reinstated',
        description:
          next === 'suspended'
            ? `${user.name} has been signed out everywhere.`
            : `${user.name} can sign in again.`,
      })
      void load()
    } catch (cause) {
      toast({
        tone: 'warn',
        title: 'Could not change that',
        description: errorMessage(cause, 'Try again.'),
      })
    }
  }

  if (loadError) {
    return (
      <Card className="border-negative/30 bg-negative/[0.05]">
        <CardBody className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-negative" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-negative">Could not load users</p>
            <p className="mt-1 text-sm leading-relaxed text-ink/75">{loadError}</p>
          </div>
        </CardBody>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex-col items-start gap-4 lg:flex-row lg:items-center">
          <div>
            <CardTitle>Users</CardTitle>
            <p className="mt-1 text-xs text-muted">
              {users === null ? 'Loading…' : `${users.length} shown`}
            </p>
          </div>
          <div className="flex w-full flex-col gap-3 lg:ml-auto lg:w-auto lg:flex-row">
            <div className="lg:w-48">
              <Select
                aria-label="Filter by account status"
                options={STATUS_FILTERS}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            </div>
            <div className="lg:w-64">
              <Input
                type="search"
                placeholder="Search name or email"
                aria-label="Search users"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                icon={<Search className="h-4 w-4" />}
              />
            </div>
          </div>
        </CardHeader>

        <CardBody className="p-4 sm:p-0">
          {users === null ? (
            <div className="p-1 sm:p-5">
              <SkeletonRows rows={6} />
            </div>
          ) : users.length === 0 ? (
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No users found"
              description="Nothing matches the current filter."
              className="border-0"
            />
          ) : (
            <>
              <TableWrap className="hidden lg:block">
                <Table className="min-w-[720px]">
                  <Thead>
                    <Tr>
                      <Th>Name</Th>
                      <Th>Email</Th>
                      <Th>Joined</Th>
                      <Th>Status</Th>
                      <Th numeric>Actions</Th>
                    </Tr>
                  </Thead>
                  <Tbody>
                    {users.map((user) => {
                      const self = user.id === currentAdminId
                      return (
                        <Tr key={user.id}>
                          <Td className="font-medium text-ink">
                            {user.name}
                            {user.role === 'admin' && (
                              <Badge tone="accent" className="ml-2">
                                admin
                              </Badge>
                            )}
                          </Td>
                          <Td className="text-muted">{user.email}</Td>
                          <Td className="text-muted">{formatDate(user.joined)}</Td>
                          <Td>
                            <Badge tone={user.status === 'active' ? 'success' : 'danger'} dot>
                              {user.status}
                            </Badge>
                          </Td>
                          <Td numeric>
                            <div className="flex justify-end gap-1">
                              {self ? (
                                <span className="text-xs italic text-muted">your account</span>
                              ) : (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setCreditingUser(user)}
                                    title="Credit interest from the treasury"
                                  >
                                    <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span className="sr-only">Credit interest</span>
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => toggleStatus(user)}
                                    title={
                                      user.status === 'active'
                                        ? 'Suspend and revoke every session'
                                        : 'Reinstate this account'
                                    }
                                  >
                                    {user.status === 'active' ? (
                                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                    ) : (
                                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                    )}
                                  </Button>
                                </>
                              )}
                            </div>
                          </Td>
                        </Tr>
                      )
                    })}
                  </Tbody>
                </Table>
              </TableWrap>

              <MobileCardList className="lg:hidden">
                {users.map((user) => {
                  const self = user.id === currentAdminId
                  return (
                    <MobileCard key={user.id}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-ink">{user.name}</p>
                          <p className="truncate text-xs text-muted">{user.email}</p>
                        </div>
                        <Badge tone={user.status === 'active' ? 'success' : 'danger'} dot>
                          {user.status}
                        </Badge>
                      </div>
                      <div className="mt-3 divide-y divide-line border-t border-line pt-1">
                        <MobileRow label="Joined" value={formatDate(user.joined)} />
                      </div>
                      {!self && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button size="sm" variant="ghost" onClick={() => setCreditingUser(user)}>
                            Credit interest
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => toggleStatus(user)}>
                            {user.status === 'active' ? 'Suspend' : 'Reinstate'}
                          </Button>
                        </div>
                      )}
                    </MobileCard>
                  )
                })}
              </MobileCardList>
            </>
          )}
        </CardBody>
      </Card>

      <CreditInterestDialog
        user={creditingUser}
        onClose={() => setCreditingUser(null)}
        onCredited={() => void load()}
      />
    </div>
  )
}
