'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, Check } from 'lucide-react'
import { DashboardHeader } from '@/components/dashboard/dashboard-header'
import { Button } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { listQuotes } from '@/lib/api/markets'
import { lookupRecipient, sendBalance, type RecipientPreview } from '@/lib/api/transfers'
import { listBalances } from '@/lib/api/wallet'
import { formatMoney } from '@/lib/utils'

/**
 * Transfer Balance.
 *
 * Sends spendable balance to another customer. Two steps on purpose: the
 * recipient is resolved and shown by name before anything moves, because a
 * completed transfer cannot be reversed — ledger entries are immutable, so a
 * mistake can only be undone by the recipient sending it back.
 *
 * There is no "deposit wallet to interest wallet" transfer, because those are
 * two views of one account rather than two balances. Moving between them
 * would be a transaction from an account to itself.
 */

interface WalletOption {
  assetId: string
  symbol: string
  available: number
  price: number | null
}

export default function TransferBalancePage() {
  const { toast } = useToast()

  const [wallets, setWallets] = useState<WalletOption[] | null>(null)
  const [assetId, setAssetId] = useState('')
  const [email, setEmail] = useState('')
  const [usd, setUsd] = useState('')

  const [recipient, setRecipient] = useState<RecipientPreview | null>(null)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [key, setKey] = useState(() => crypto.randomUUID())

  const load = useCallback(async () => {
    try {
      const [balances, quotes] = await Promise.all([listBalances(), listQuotes()])
      const priceByAsset = new Map(quotes.data.map((q) => [q.assetId, q.price]))
      setWallets(
        balances.data
          .filter((w) => w.available > 0)
          .map((w) => ({
            assetId: w.assetId,
            symbol: w.symbol,
            available: w.available,
            price: priceByAsset.get(w.assetId) ?? null,
          })),
      )
    } catch {
      setWallets([])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (wallets && wallets.length > 0 && assetId === '') setAssetId(wallets[0].assetId)
  }, [wallets, assetId])

  const wallet = useMemo(
    () => wallets?.find((w) => w.assetId === assetId) ?? null,
    [wallets, assetId],
  )

  const usdAmount = Number(usd)
  const valid = Number.isFinite(usdAmount) && usdAmount > 0
  const assetAmount = valid && wallet?.price ? usdAmount / wallet.price : null
  const availableUsd = wallet?.price != null ? wallet.available * wallet.price : null
  const overBalance = assetAmount !== null && wallet !== null && assetAmount > wallet.available

  /** The recipient must be re-confirmed if the address changes. */
  useEffect(() => {
    setRecipient(null)
  }, [email])

  async function check() {
    if (!email.trim()) return
    setChecking(true)
    setError(null)
    try {
      const { recipient: found } = await lookupRecipient(email.trim())
      setRecipient(found)
    } catch (cause) {
      setRecipient(null)
      setError(cause instanceof Error ? cause.message : 'Could not find that account.')
    } finally {
      setChecking(false)
    }
  }

  function amountError(): string | undefined {
    if (!valid || !wallet) return undefined
    if (wallet.price == null) return `No price is available for ${wallet.symbol} right now.`
    if (overBalance) return 'More than your available balance.'
    return undefined
  }

  const ready =
    recipient !== null && wallet !== null && assetAmount !== null && !overBalance && !busy

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!ready || !wallet || assetAmount === null || !recipient) return

    setBusy(true)
    setError(null)
    try {
      const result = await sendBalance({
        recipientEmail: email.trim(),
        assetId: wallet.assetId,
        amount: assetAmount.toFixed(18).replace(/0+$/, '').replace(/\.$/, ''),
        idempotencyKey: key,
      })
      toast({ tone: 'success', title: 'Transfer sent', description: result.message })
      setUsd('')
      setEmail('')
      setRecipient(null)
      setKey(crypto.randomUUID())
      void load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send that transfer.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DashboardHeader title="Transfer Balance" />

      <div className="space-y-5 p-4 sm:p-6">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-ink">Transfer Balance</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Send part of your available balance to another customer. Only funds that are not
            locked in a running plan or a pending withdrawal can be sent.
          </p>
        </div>

        <div className="max-w-2xl">
          <Card>
            <CardBody>
              {wallets === null ? (
                <p className="text-sm text-muted">Loading your balances…</p>
              ) : wallets.length === 0 ? (
                <p className="rounded-xl border border-warn/30 bg-warn/[0.06] p-4 text-sm leading-relaxed text-ink/80">
                  You have no spendable balance to send. Anything locked in a plan or a pending
                  withdrawal cannot be transferred.
                </p>
              ) : (
                <form onSubmit={submit} className="space-y-5">
                  <div className="flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/[0.06] p-4">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-warn"
                      aria-hidden="true"
                    />
                    <p className="text-[13px] leading-relaxed text-ink/80">
                      A transfer cannot be reversed. Check the recipient before sending — if it
                      goes to the wrong account, only they can send it back.
                    </p>
                  </div>

                  <Select
                    label="From wallet"
                    required
                    value={assetId}
                    onChange={(event) => setAssetId(event.target.value)}
                    options={wallets.map((w) => ({
                      value: w.assetId,
                      label:
                        w.price == null
                          ? `${w.symbol} — ${w.available} (no price)`
                          : `${w.symbol} — $${formatMoney(w.available * w.price)} available`,
                    }))}
                  />

                  <div className="flex flex-wrap items-end gap-2.5">
                    <div className="min-w-[220px] flex-1">
                      <Input
                        label="Recipient email"
                        required
                        type="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        placeholder="them@example.com"
                        autoComplete="off"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={check}
                      loading={checking}
                      disabled={email.trim() === '' || recipient !== null}
                    >
                      {recipient ? 'Confirmed' : 'Find account'}
                    </Button>
                  </div>

                  {recipient && (
                    <p className="flex items-center gap-2 rounded-xl border border-positive/30 bg-positive/[0.06] p-3.5 text-sm text-ink/85">
                      <Check className="h-4 w-4 shrink-0 text-positive" aria-hidden="true" />
                      Sending to <strong className="font-semibold">{recipient.name}</strong>
                    </p>
                  )}

                  <Input
                    label="Amount"
                    required
                    value={usd}
                    onChange={(event) => setUsd(event.target.value)}
                    inputMode="decimal"
                    placeholder="0.00"
                    suffix="USD"
                    error={amountError()}
                    hint={
                      availableUsd !== null
                        ? `$${formatMoney(availableUsd)} available in ${wallet?.symbol}`
                        : undefined
                    }
                  />

                  {assetAmount !== null && !overBalance && recipient && (
                    <dl className="divide-y divide-line rounded-xl border border-line bg-elevate/[0.02] text-sm">
                      <div className="flex items-baseline justify-between gap-3 p-3">
                        <dt className="text-muted">They receive</dt>
                        <dd className="num text-ink">
                          {assetAmount.toFixed(8).replace(/\.?0+$/, '')} {wallet?.symbol}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 p-3">
                        <dt className="text-muted">Recipient</dt>
                        <dd className="text-ink">{recipient.name}</dd>
                      </div>
                    </dl>
                  )}

                  {error && (
                    <p
                      role="alert"
                      className="rounded-lg border border-negative/30 bg-negative/[0.07] p-3.5 text-sm leading-relaxed text-negative"
                    >
                      {error}
                    </p>
                  )}

                  <Button type="submit" fullWidth loading={busy} disabled={!ready}>
                    Send transfer
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>

                  <p className="text-center text-xs leading-relaxed text-muted">
                    The transfer is immediate and appears in both accounts&apos; transaction
                    history straight away.
                  </p>
                </form>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  )
}
