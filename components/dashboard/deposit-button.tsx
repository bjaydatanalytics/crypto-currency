'use client'

import { ArrowDownToLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDepositDialog } from './deposit-dialog-provider'

/** Opens the deposit dialog from anywhere inside the panel. */
export function DepositButton({ label = 'Deposit' }: { label?: string }) {
  const { openDeposit } = useDepositDialog()

  return (
    <Button onClick={openDeposit}>
      <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
      {label}
    </Button>
  )
}
