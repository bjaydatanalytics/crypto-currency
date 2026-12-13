'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Modal } from '@/components/ui/modal'
import { Select } from '@/components/ui/select'
import { useToast } from '@/components/ui/toast'
import { addWithdrawalAddress } from '@/lib/api/withdrawals'
import { getNetwork, networksForAsset } from '@/lib/deposit-networks'

/**
 * Saving a payout address.
 *
 * Withdrawals go only to addresses allow-listed in advance, and until now
 * there was no way for a customer to add one — the service function and the
 * endpoint existed, but nothing called them, so withdrawing was impossible
 * rather than merely gated.
 *
 * Two things this deliberately does not hide:
 *
 * - **The cooling-off window.** A new address cannot be withdrawn to for 24
 *   hours. That delay is what gives the account owner time to act on the
 *   security alert when somebody else added it, so the form states it before
 *   saving rather than surprising them afterwards.
 * - **The network.** Sending the right coin on the wrong chain is the most
 *   common way funds are lost for good, so the chain is picked explicitly and
 *   never inferred.
 *
 * The address itself is validated server-side with real checksum rules
 * (`lib/server/address-validation.ts`). Nothing here treats a shape match as
 * proof an address is real.
 */

export interface AssetChoice {
  assetId: string
  symbol: string
}

export function AddPayoutAddressDialog({
  open,
  assets,
  onClose,
  onSaved,
}: {
  open: boolean
  /** Assets this customer can hold, used to populate the picker. */
  assets: AssetChoice[]
  onClose: () => void
  onSaved: () => void
}) {
  const { toast } = useToast()
  const [assetId, setAssetId] = useState('')
  const [network, setNetwork] = useState('')
  const [address, setAddress] = useState('')
  const [confirmAddress, setConfirmAddress] = useState('')
  const [addressTag, setAddressTag] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setAssetId('')
    setNetwork('')
    setAddress('')
    setConfirmAddress('')
    setAddressTag('')
    setLabel('')
    setError(null)
  }, [open])

  // Only chains the asset genuinely exists on. Anything else loses the funds.
  const networks = useMemo(() => (assetId ? networksForAsset(assetId) : []), [assetId])
  const selectedNetwork = network ? getNetwork(network) : undefined
  const needsTag = selectedNetwork?.requiresTag ?? false

  /*
   * Typed twice, compared exactly. A single mistyped character sends funds
   * somewhere unrecoverable, and clipboard malware that swaps an address
   * usually swaps it once — so a mismatch is worth catching here.
   */
  const mismatch =
    confirmAddress.trim().length > 0 && address.trim() !== confirmAddress.trim()

  const ready =
    assetId !== '' &&
    network !== '' &&
    address.trim().length > 7 &&
    !mismatch &&
    confirmAddress.trim().length > 0 &&
    (!needsTag || addressTag.trim().length > 0) &&
    !busy

  async function submit() {
    if (!ready) return
    setBusy(true)
    setError(null)

    try {
      const result = await addWithdrawalAddress({
        assetId,
        network,
        address: address.trim(),
        addressTag: addressTag.trim() || undefined,
        label: label.trim() || undefined,
      })
      toast({ tone: 'success', title: 'Address saved', description: result.message })
      onSaved()
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save that address.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a payout address"
      description="Withdrawals are sent only to addresses you have saved here."
      size="md"
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-xl border border-warn/30 bg-warn/[0.06] p-4">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
          <p className="text-[13px] leading-relaxed text-ink/80">
            A new address cannot be withdrawn to for <strong>24 hours</strong>. You will be
            emailed as soon as it is added — if that was not you, contact support within the
            window.
          </p>
        </div>

        <Select
          label="Asset"
          required
          value={assetId}
          onChange={(event) => {
            setAssetId(event.target.value)
            // The old chain may not carry the new asset.
            setNetwork('')
          }}
          options={[
            { value: '', label: 'Select one' },
            ...assets.map((a) => ({ value: a.assetId, label: a.symbol })),
          ]}
        />

        <Select
          label="Network"
          required
          value={network}
          onChange={(event) => setNetwork(event.target.value)}
          disabled={assetId === ''}
          options={[
            {
              value: '',
              label: assetId === '' ? 'Choose an asset first' : 'Select one',
            },
            ...networks.map((n) => ({ value: n.id, label: n.label })),
          ]}
          hint={
            selectedNetwork
              ? `Funds sent on any other chain cannot be recovered.`
              : undefined
          }
        />

        <Input
          label="Address"
          required
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="Paste the receiving address"
          spellCheck={false}
          autoComplete="off"
        />

        <Input
          label="Confirm address"
          required
          value={confirmAddress}
          onChange={(event) => setConfirmAddress(event.target.value)}
          placeholder="Paste it again"
          spellCheck={false}
          autoComplete="off"
          error={mismatch ? 'The two addresses do not match.' : undefined}
        />

        {needsTag && (
          <Input
            label={selectedNetwork?.tagLabel ?? 'Memo / tag'}
            required
            value={addressTag}
            onChange={(event) => setAddressTag(event.target.value)}
            hint="This network needs a tag. A transfer sent without it arrives unattributed."
          />
        )}

        <Input
          label="Label"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="e.g. My Binance wallet"
          hint="Optional. Only you see this."
        />

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-negative/30 bg-negative/[0.07] p-3.5 text-sm leading-relaxed text-negative"
          >
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2.5 border-t border-line pt-4">
          <Button variant="navy" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={!ready}>
            Save address
          </Button>
        </div>
      </div>
    </Modal>
  )
}
