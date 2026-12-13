'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Users } from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/dashboard-header'
import { Button } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { useToast } from '@/components/ui/toast'
import { SkeletonRows } from '@/components/ui/skeleton'
import { fetchReferralSummary, type ReferralSummary } from '@/lib/api/referrals'
import { formatDate } from '@/lib/utils'

/**
 * My Referrals.
 *
 * Shows the share link, what each level pays, who has joined and what has
 * actually been earned. Commission figures come from `referral_commissions`,
 * which is only written when the ledger movement succeeded — so this screen
 * cannot show earnings that were not really paid.
 */

/** Trims the ledger's full-scale decimals for display. */
function trimZeros(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') || '0' : value
}

export default function ReferralsPage() {
  const { toast } = useToast()
  const [data, setData] = useState<ReferralSummary | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [origin, setOrigin] = useState('')

  useEffect(() => {
    // Read from the browser so the link matches whatever host they are on,
    // rather than a build-time constant that is wrong on every other domain.
    setOrigin(window.location.origin)
  }, [])

  const load = useCallback(async () => {
    try {
      setData(await fetchReferralSummary())
      setLoadError(null)
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : 'Could not load your referrals.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const link = data && origin ? `${origin}/register?ref=${data.code}` : ''

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast({
        tone: 'warn',
        title: 'Could not copy',
        description: 'Select the link and copy it manually.',
      })
    }
  }

  const activeLevels = data?.levels.filter((l) => l.enabled && Number(l.ratePercent) > 0) ?? []

  return (
    <>
      <DashboardHeader title="Referrals" />

      <div className="space-y-5 p-4 sm:p-6">
        <div>
          <p className="text-[13px] text-muted">Referrals</p>
          <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-ink">My Referrals</h1>
        </div>

        {loadError && (
          <Card className="border-negative/30 bg-negative/[0.05]">
            <CardBody>
              <p className="text-sm font-medium text-negative">Could not load your referrals</p>
              <p className="mt-1 text-sm leading-relaxed text-ink/75">{loadError}</p>
              <Button variant="secondary" className="mt-4" onClick={() => void load()}>
                Try again
              </Button>
            </CardBody>
          </Card>
        )}

        {/* ---------- Share link ---------- */}
        <Card className="shadow-card">
          <CardBody>
            <h2 className="text-lg font-bold tracking-tight text-ink">Refer &amp; enjoy the bonus</h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
              {activeLevels.length > 0 ? (
                <>
                  You earn a commission when someone you referred makes their{' '}
                  <strong className="font-medium text-ink">first deposit</strong>
                  {activeLevels.length > 1 && ', and a smaller one when their referrals do'}.
                  Rates are set by the operator and shown below.
                </>
              ) : (
                'Share your link to invite people. No commission rate is currently configured, so referrals are recorded but nothing is paid out.'
              )}
            </p>

            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-wider text-muted">Your referral link</p>
                {link && (
                  <button
                    type="button"
                    onClick={copy}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent/10"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                )}
              </div>
              <p className="num break-all rounded-xl border border-line bg-base-800 p-3.5 text-sm leading-relaxed text-ink">
                {link || 'Loading…'}
              </p>
            </div>

            {activeLevels.length > 0 && (
              <dl className="mt-4 flex flex-wrap gap-3">
                {activeLevels.map((level) => (
                  <div
                    key={level.level}
                    className="rounded-xl border border-accent/25 bg-accent/[0.05] px-4 py-2.5"
                  >
                    <dt className="text-xs text-muted">Level {level.level}</dt>
                    <dd className="num text-base font-semibold text-accent">
                      {trimZeros(level.ratePercent)}%
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </CardBody>
        </Card>

        {/* ---------- Earned ---------- */}
        {data && data.earnings.length > 0 && (
          <Card className="shadow-card">
            <CardBody>
              <h2 className="text-sm font-semibold uppercase tracking-wide text-ink">
                Commission earned
              </h2>
              <ul className="mt-3 flex flex-wrap gap-4">
                {data.earnings.map((earning) => (
                  <li key={earning.assetId} className="num text-xl font-bold text-positive">
                    {trimZeros(earning.amount)}{' '}
                    <span className="text-sm font-medium text-muted">{earning.symbol}</span>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        )}

        {/* ---------- Downline ---------- */}
        {data === null && !loadError ? (
          <Card>
            <CardBody>
              <SkeletonRows rows={3} />
            </CardBody>
          </Card>
        ) : data && data.referrals.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" aria-hidden="true" />}
            title="Nobody has joined through your link yet"
            description="Share the link above. Anyone who signs up through it appears here, and you earn when they make their first deposit."
          />
        ) : (
          data && (
            <>
              <div className="flex flex-wrap items-center gap-4">
                {data.totals.map((total) => (
                  <p key={total.level} className="text-[13px] text-muted">
                    Level {total.level}:{' '}
                    <strong className="num font-semibold text-ink">{total.count}</strong>
                  </p>
                ))}
              </div>

              <ul className="space-y-3">
                {data.referrals.map((person) => (
                  <li key={person.id}>
                    <Card className="flex flex-wrap items-center justify-between gap-3 p-4 shadow-card">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">{person.name}</p>
                        <p className="mt-0.5 text-[13px] text-muted">
                          Level {person.level}
                          <span className="mx-1.5">·</span>
                          Joined {formatDate(person.joinedAt)}
                        </p>
                      </div>
                      <span
                        className={
                          person.hasDeposited
                            ? 'rounded-full bg-positive/12 px-2.5 py-1 text-[11px] font-medium text-positive'
                            : 'rounded-full border border-line px-2.5 py-1 text-[11px] text-muted'
                        }
                      >
                        {person.hasDeposited ? 'Deposited' : 'No deposit yet'}
                      </span>
                    </Card>
                  </li>
                ))}
              </ul>
            </>
          )
        )}
      </div>
    </>
  )
}
