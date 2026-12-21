'use client'

import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { CASH_ASSET_ID } from '@/lib/cash'
import { subscribeToPlan } from '@/lib/api/investments'
import { listBalances } from '@/lib/api/wallet'
import type { InvestmentPlan } from '@/lib/types'
import { formatMoney } from '@/lib/utils'

/**
 * Subscribing to a fixed-return plan.
 *
 * Laid out as the design specifies: the plan's terms, a wallet, an amount, and
 * No / Yes. Everything beyond that appears only once it is relevant — the
 * summary when an amount is entered, an error when something is wrong — so the
 * dialog opens looking exactly like the design and grows as it is filled in.
 *
 * **Dollars in, dollars locked, dollars returned.** The amount entered is the
 * amount locked: no quote is fetched and nothing is converted. This used to
 * divide the figure by a live price to get asset units, which meant the number
 * a customer agreed to was not the number stored, the same stake bought a
 * different contract from one minute to the next, and a price-provider outage
 * blocked investing altogether.
 *
 * **`acceptedTerms` is sent as `true` on pressing Yes, and no risk statement
 * is displayed.** The server still requires the flag — `subscribeToPlanSchema`
 * refuses without it — but at the operator's instruction the plan's risk
 * disclosure, the lock-up warning and the solvency statement were removed from
 * this dialog. The flag therefore no longer records that anything was shown;
 * it records only that the button was pressed.
 *
 * `plan.riskDisclosure` is still stored on every plan and frozen onto every
 * contract, so restoring the disclosure here is a display change, not a data
 * recovery.
 */

/** Mirrors the server's `computeReturn`. Shown for confirmation, never stored. */
function previewReturn(
  principal: number,
  ratePercent: number,
  basis: 'per_term' | 'annual',
  durationDays: number,
): number {
  if (!Number.isFinite(principal) || principal <= 0) return 0
  const effective = basis === 'per_term' ? ratePercent : (ratePercent * durationDays) / 365
  return (principal * effective) / 100
}

export function InvestDialog({
  plan,
  onClose,
  onDone,
}: {
  plan: InvestmentPlan | null
  onClose: () => void
  onDone: () => void
}) {
  const { toast } = useToast()
  /** Available dollars, as a decimal string. Never parsed for a balance check. */
  const [available, setAvailable] = useState<string | null>(null)
  const [loadingWallet, setLoadingWallet] = useState(true)
  const [usd, setUsd] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())

  useEffect(() => {
    if (!plan) return
    setUsd('')
    setError(null)
    setLoadingWallet(true)
    // A fresh key per opening: two separate contracts must not collide, and a
    // retry after a failure must not be mistaken for the same request twice.
    setKey(crypto.randomUUID())

    let active = true
    listBalances()
      .then((balances) => {
        if (!active) return
        const cash = balances.data.find((wallet) => wallet.assetId === CASH_ASSET_ID)
        setAvailable(cash ? String(cash.available) : '0')
      })
      .catch(() => active && setAvailable(null))
      .finally(() => active && setLoadingWallet(false))

    return () => {
      active = false
    }
  }, [plan])

  const availableUsd = available === null ? null : Number(available)
  const funded = availableUsd !== null && availableUsd > 0

  const usdAmount = Number(usd)
  /*
   * Cents, like every other dollar field. A principal carrying fractions of a
   * cent produces a return that cannot be paid out exactly.
   */
  const centsValid = usd.trim() === '' || /^\d+(\.\d{1,2})?$/.test(usd.trim())
  const valid = Number.isFinite(usdAmount) && usdAmount > 0 && centsValid

  const belowMinimum = valid && plan?.minimumAmount != null && usdAmount < plan.minimumAmount
  const aboveMaximum = valid && plan?.maximumAmount != null && usdAmount > plan.maximumAmount
  const overBalance = valid && availableUsd !== null && usdAmount > availableUsd

  const expectedReturn = plan
    ? previewReturn(
        valid ? usdAmount : 0,
        plan.fixedRatePercent ?? 0,
        plan.rateBasis ?? 'per_term',
        plan.duration ?? 0,
      )
    : 0

  const maturity = plan?.duration ? new Date(Date.now() + plan.duration * 86_400_000) : null

  function amountError(): string | undefined {
    if (usd.trim() !== '' && !centsValid) {
      return 'Dollars and cents only — at most two decimal places.'
    }
    if (!valid) return undefined
    if (belowMinimum) return `The minimum for this plan is $${formatMoney(plan!.minimumAmount!)}.`
    if (aboveMaximum) return `The maximum for this plan is $${formatMoney(plan!.maximumAmount!)}.`
    if (overBalance) return 'More than your available balance.'
    return undefined
  }

  async function submit() {
    if (!plan || !valid) return
    setBusy(true)
    setError(null)

    try {
      const result = await subscribeToPlan({
        planId: plan.id,
        assetId: CASH_ASSET_ID,
        // Exactly what they typed. The server re-validates and freezes this figure.
        amount: usd.trim(),
        idempotencyKey: key,
        // Pressing Yes, with the terms shown above the button, is the agreement.
        acceptedTerms: true,
      })
      toast({ tone: 'success', title: 'Investment opened', description: result.message })
      onDone()
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not open that investment.')
    } finally {
      setBusy(false)
    }
  }

  const ready =
    Boolean(plan) && funded && valid && !belowMinimum && !aboveMaximum && !overBalance

  const periods = plan?.duration ?? 0
  const perPeriod = plan?.fixedRatePercent && periods ? plan.fixedRatePercent / periods : 0

  return (
    <Modal
      open={Boolean(plan)}
      onClose={onClose}
      title={plan ? `Confirm to invest on ${plan.name.toUpperCase()}` : ''}
      size="md"
    >
      {plan && (
        <div className="space-y-5">
          {/* ---------- The terms, as the plan card stated them ---------- */}
          <div className="space-y-1 text-center text-sm">
            <p className="font-semibold text-ink">
              Invest:{' '}
              {plan.minimumAmount != null && plan.maximumAmount != null
                ? `$${formatMoney(plan.minimumAmount)} - $${formatMoney(plan.maximumAmount)}`
                : 'Any amount'}
            </p>
            <p className="text-muted">Interest: {plan.fixedRatePercent}%</p>
            <p className="text-muted">
              Every 24 hours for {periods} {periods === 1 ? 'time' : 'times'}
              {perPeriod > 0 && ` · ${perPeriod.toFixed(2)}% each`}
            </p>
          </div>

          {/*
            One wallet, so this is a statement rather than a choice — but it is
            kept as the design drew it, and it is where the customer reads what
            they have to work with.
          */}
          <Select
            label="Select Wallet"
            required
            value={funded ? CASH_ASSET_ID : ''}
            onChange={() => {}}
            disabled
            options={[
              {
                value: funded ? CASH_ASSET_ID : '',
                label: loadingWallet
                  ? 'Loading…'
                  : availableUsd === null
                    ? 'Balance unavailable'
                    : `Account Balance — $${formatMoney(availableUsd)} available`,
              },
            ]}
          />

          <Input
            label="Invest Amount"
            required
            value={usd}
            onChange={(event) => setUsd(event.target.value)}
            inputMode="decimal"
            placeholder="0.00"
            suffix="USD"
            error={amountError()}
            hint={
              availableUsd !== null ? `$${formatMoney(availableUsd)} available` : undefined
            }
          />

          {/* Appears only once there is something true to say about the amount */}
          {valid && !overBalance && !belowMinimum && !aboveMaximum && (
            <dl className="divide-y divide-line rounded-xl border border-accent/25 bg-accent/[0.04] text-sm">
              <div className="flex items-baseline justify-between gap-3 p-3">
                <dt className="text-muted">You lock</dt>
                <dd className="num text-ink">${formatMoney(usdAmount)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 p-3">
                <dt className="text-muted">Return owed at maturity</dt>
                <dd className="num font-medium text-accent">
                  ${formatMoney(expectedReturn)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 p-3">
                <dt className="text-muted">Paid back in total</dt>
                <dd className="num text-ink">${formatMoney(usdAmount + expectedReturn)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3 p-3">
                <dt className="text-muted">Available again on</dt>
                <dd className="num text-ink">{maturity ? maturity.toDateString() : '—'}</dd>
              </div>
            </dl>
          )}

          {!funded && !loadingWallet && (
            <p className="rounded-xl border border-warn/30 bg-warn/[0.06] p-3.5 text-sm leading-relaxed text-ink/80">
              You have no available balance to invest. Deposit funds first — anything already
              locked in another contract or a pending withdrawal cannot be used.
            </p>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-negative/30 bg-negative/[0.07] p-3.5 text-sm leading-relaxed text-negative"
            >
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-line pt-4 text-[13px]">
            <Button variant="navy" onClick={onClose} className="min-w-[80px]">
              No
            </Button>
            <Button onClick={submit} loading={busy} disabled={!ready} className="min-w-[80px]">
              Yes
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
