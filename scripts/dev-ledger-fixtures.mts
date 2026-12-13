/**
 * Balanced ledger movements for testing the transactions screen, in DEV only.
 *
 *   npx tsx scripts/dev-ledger-fixtures.mts <email>           # create
 *   npx tsx scripts/dev-ledger-fixtures.mts --remove          # remove all
 *
 * These are fake movements. They post real rows to the real ledger tables, so
 * the account's balance genuinely changes — which is the point, since the
 * history and the balance are the same data and a fixture that only faked one
 * would prove nothing.
 *
 * Every transaction balances to zero across two entries, exactly as
 * `postTransaction` requires, so the ledger stays internally consistent and
 * `verifyLedgerIntegrity` keeps passing.
 *
 * Rows are tagged `devseed-` in `idempotency_key`, which is how `--remove`
 * finds them again. Hard-wired to `DATABASE_URL` and refuses to run against
 * production.
 */

import { config } from 'dotenv'

config({ path: '.env.local' })

const args = process.argv.slice(2)
const remove = args.includes('--remove')
const email = args.find((a) => !a.startsWith('--'))

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is not set.')
if (url === process.env.PROD_DATABASE_URL) {
  throw new Error('DATABASE_URL points at production. Refusing to run.')
}

const { neon } = await import('@neondatabase/serverless')
const sql = neon(url)

/* --- removal ---------------------------------------------------------- */

if (remove) {
  const txs = await sql`select id from ledger_transactions where idempotency_key like 'devseed-%'`
  const ids = (txs as any[]).map((t) => t.id)
  if (ids.length === 0) {
    console.log('No dev fixtures found.')
    process.exit(0)
  }
  // Entries first: they reference the transaction with onDelete restrict.
  await sql`delete from ledger_entries where transaction_id = any(${ids})`
  await sql`delete from ledger_transactions where id = any(${ids})`
  console.log(`Removed ${ids.length} fixture transaction(s) and their entries.`)
  process.exit(0)
}

/* --- creation --------------------------------------------------------- */

if (!email) throw new Error('Pass an account email, or --remove.')

const [user] = await sql`select id, email from users where email = ${email.toLowerCase()}`
if (!user) throw new Error(`No account for ${email} in the development database.`)

const [external] = await sql`
  select id from ledger_accounts where type='external' and asset_id='usdt' limit 1`
if (!external) throw new Error('No external USDT account exists to balance against.')

let [available] = await sql`
  select id from ledger_accounts
  where user_id=${user.id} and type='user_available' and asset_id='usdt'`
if (!available) {
  ;[available] = await sql`
    insert into ledger_accounts (user_id, type, asset_id)
    values (${user.id}, 'user_available', 'usdt') returning id`
}

/** One of each movement the history can show, in both directions. */
const MOVEMENTS: Array<[type: string, amount: string, description: string]> = [
  ['deposit', '500.00', 'Deposit confirmed on Tron'],
  ['investment_lock', '-200.00', 'Invest in Starter'],
  ['investment_release', '200.00', 'Capital returned at maturity'],
  ['investment_return', '10.00', 'Interest paid on Starter'],
  ['withdrawal', '-50.00', 'Withdrawal to TR7NH...'],
  ['fee', '-1.50', 'Network fee'],
]

for (const [type, amount, description] of MOVEMENTS) {
  const key = `devseed-${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const [tx] = await sql`
    insert into ledger_transactions (type, idempotency_key, description)
    values (${type}, ${key}, ${description}) returning id`

  await sql`insert into ledger_entries (transaction_id, account_id, asset_id, amount)
            values (${tx.id}, ${available.id}, 'usdt', ${amount})`
  await sql`insert into ledger_entries (transaction_id, account_id, asset_id, amount)
            values (${tx.id}, ${external.id}, 'usdt', ${(-Number(amount)).toFixed(2)})`

  console.log(`  ${type.padEnd(20)} ${amount.padStart(9)}`)
}

const [sum] = await sql`
  select coalesce(sum(e.amount), 0)::text total
  from ledger_entries e
  join ledger_transactions t on t.id = e.transaction_id
  where t.idempotency_key like 'devseed-%'`

console.log(`\nCreated for ${user.email}. Fixture entries sum to zero: ${Number(sum.total) === 0}`)
console.log('Remove them with: npx tsx scripts/dev-ledger-fixtures.mts --remove')
process.exit(0)
