import { AdminShell } from '@/components/admin/admin-shell'
import { AdminTransactions } from '@/components/admin/admin-transactions'

export default function AdminTransactionsPage() {
  return (
    <AdminShell data="live" title="Transactions" description="All ledger activity, every customer">
      <div className="space-y-6">
        <AdminTransactions title="All transactions" />
      </div>
    </AdminShell>
  )
}
