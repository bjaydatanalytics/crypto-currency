'use client'

import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { DepositDialog } from './deposit-dialog'

/**
 * Lets anything in the panel open the deposit dialog.
 *
 * The Deposit control lives in the sidebar, which is a sibling of the page —
 * not an ancestor — so the dialog cannot be local state in either. Holding it
 * at the layout means one dialog instance for the whole panel, and the sidebar
 * button opens it in place rather than navigating, which is what the design
 * asks for.
 */

interface DepositDialogValue {
  openDeposit: () => void
}

const DepositDialogContext = createContext<DepositDialogValue>({ openDeposit: () => {} })

export function DepositDialogProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)

  const value = useMemo(() => ({ openDeposit: () => setOpen(true) }), [])
  const close = useCallback(() => setOpen(false), [])

  return (
    <DepositDialogContext.Provider value={value}>
      {children}
      <DepositDialog open={open} onClose={close} />
    </DepositDialogContext.Provider>
  )
}

export function useDepositDialog(): DepositDialogValue {
  return useContext(DepositDialogContext)
}
