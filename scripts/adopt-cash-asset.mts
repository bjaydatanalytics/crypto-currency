/**
 * Adopts the dollar as the balance currency, and redenominates balances 1:1.
 *
 *   npx tsx scripts/adopt-cash-asset.mts --target dev --dry-run
 *   npx tsx scripts/adopt-cash-asset.mts --target dev
 *   npx tsx scripts/adopt-cash-asset.mts --target prod --confirm
 *
 * Two things happen:
 *
 *  1. The `usd` asset is added to the catalogue. It is a catalogue row, not a
 *     schema change, so there is no migration to apply alongside it.
 *
 *  2. Every non-zero customer balance, in whatever crypto asset it is held,
 *     becomes the same number of dollars.
 *
 * ### Why 1:1, and why that is the correct reading
 *
 * Every balance currently on these databases was entered as a dollar figure.
 * The deposit dialog has always been labelled "Amount — USD" and showed the
 * customer "Amount you entered: $N". What the old code then did was store N as
 * *units of the chosen crypto*, so a customer asking to deposit $5,000 of
 * Bitcoin had 5,000 BTC posted to their account, and the dashboard multiplied
 * that by the BTC price.
 *
 * So 1:1 on the stored number is not an exchange rate. It is recovering the
 * figure the customer actually typed, which was dollars all along.
 *
 * ### How the redenomination is posted
 *
 * As a balanced `adjustment` against `external`, per asset:
 *
 *     user_available/<crypto>  -X     external/<crypto>  +X
 *     external/usd             -X     user_available/usd  +X
 *
 * `external` and not `platform_treasury`, deliberately. The treasury is what
 * maturity payouts are checked against — `matureInvestment` refuses to pay a
 * return the treasury cannot cover — so routing conversions through it would
 * drive its dollar balance negative and silently block every payout. `external`
 * already represents the world outside the platform and is what deposits and
 * withdrawals post against, which is exactly what this is: the USDT position
 * leaves the books, the dollar position arrives.
 *
 * Locked balances are converted the same way. Whatever holds the lock — an
 * investment contract or an in-flight withdrawal — is repointed to `usd` in the
 * same run. Converting locked funds without repointing the thing that owns them
 * would leave a contract maturing into, or a withdrawal settling against, an
 * asset the customer no longer holds.
 *
 * The platform treasury is converted too. Maturity payouts are checked against
 * it, so leaving it in USDT while contracts become dollar-denominated would
 * block every payout with an empty-treasury error.
 *
 * ### What is deliberately NOT touched
 *
 * `deposits` rows and settled `withdrawals` keep the asset they were recorded
 * against. Those are history, and rewriting history would make the audit trail
 * describe an event that did not happen. The redenomination appears as its own
 * `adjustment` transaction instead, which is the honest record: the balance
 * changed denomination on this date, by this operation, and here is the entry
 * that did it.
 *
 * ### Safety
 *
 * `--target prod` additionally requires `--confirm`. The idempotency key is
 * derived from the user and the balance being converted, so a second run
 * cannot double-convert: it reports the posting as already applied and moves
 * on. Run with `--dry-run` first — it prints every balance it would touch and
 * writes nothing.
 */

import { config } from 'dotenv'

config({ path: '.env.local' })

const args = process.argv.slice(2)
const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : undefined
const confirmed = args.includes('--confirm')
const dryRun = args.includes('--dry-run')

if (target !== 'dev' && target !== 'prod') throw new Error('Pass --target dev or --target prod')
if (target === 'prod' && !confirmed && !dryRun) {
  throw new Error('Refusing to write to production without --confirm')
}

const url = target === 'prod' ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL
if (!url) throw new Error(`No connection string for --target ${target}`)

const { neon } = await import('@neondatabase/serverless')
const sql = neon(url)

console.log(`target : ${target}${dryRun ? '  (DRY RUN — nothing will be written)' : ''}`)

/* ------------------------------------------------------------------ */
/* 1. The catalogue row                                                */
/* ------------------------------------------------------------------ */

const [existing] = await sql`select id from assets where id = 'usd'`

if (existing) {
  console.log('usd asset     : already present')
} else if (dryRun) {
  console.log('usd asset     : would insert')
} else {
  await sql`
    insert into assets (id, symbol, name, color, decimals, network, provider_id, tradable, display_order)
    values ('usd', 'USD', 'US Dollar', '#2E7D32', 2, null, null, false, 0)`
  console.log('usd asset     : inserted')
}

/* ------------------------------------------------------------------ */
/* 2. Balances to redenominate                                         */
/* ------------------------------------------------------------------ */

interface Holding {
  user_id: string | null
  email: string | null
  asset_id: string
  type: 'user_available' | 'user_locked' | 'platform_treasury'
  total: string
}

/*
 * Every non-dollar balance, whichever asset it sits in. Written as "not usd"
 * rather than a list of coins, so an account held in something nobody thought
 * of is converted too instead of being quietly left behind to be multiplied by
 * a market rate.
 */
const holdings = (await sql`
  select a.user_id, u.email, e.asset_id, a.type, sum(e.amount)::text as total
  from ledger_entries e
  join ledger_accounts a on a.id = e.account_id
  left join users u on u.id = a.user_id
  where e.asset_id <> 'usd'
    and a.type in ('user_available', 'user_locked', 'platform_treasury')
  group by a.user_id, u.email, e.asset_id, a.type
  having sum(e.amount) <> 0
  order by a.type, u.email`) as unknown as Holding[]

if (holdings.length === 0) {
  console.log('\nNo non-dollar balances. Nothing to redenominate.')
} else {
  console.log(`\n${holdings.length} balance(s) to convert to dollars 1:1:`)
  for (const h of holdings) {
    const who = h.email ?? '(platform)'
    console.log(
      `  ${who.padEnd(32)} ${h.type.padEnd(17)} ${h.total.padStart(26)} ${h.asset_id.toUpperCase()}`,
    )
  }
}

/* What owns the locked funds, and therefore has to move with them. */

const contracts = (await sql`
  select i.id, i.plan_name, i.asset_id, i.principal::text, i.expected_return::text, i.status, u.email
  from investments i join users u on u.id = i.user_id
  where i.asset_id <> 'usd' and i.status not in ('matured', 'cancelled')
  order by u.email`) as unknown as Array<Record<string, string>>

if (contracts.length > 0) {
  console.log(`\n${contracts.length} live contract(s) to repoint to usd:`)
  for (const c of contracts) {
    console.log(`  ${c.email.padEnd(32)} ${c.plan_name}: ${c.principal} + ${c.expected_return} ${c.asset_id.toUpperCase()} (${c.status})`)
  }
}

/*
 * In-flight withdrawals hold locked funds exactly as a contract does. Settled
 * and rejected ones are history and stay as they are; these have not been paid
 * yet, so they must settle against the dollars the customer now holds.
 */
const openWithdrawals = (await sql`
  select w.id, w.asset_id, w.amount::text, w.status, w.network, u.email
  from withdrawals w join users u on u.id = w.user_id
  where w.asset_id <> 'usd'
    and w.status in ('requested', 'pending_approval', 'approved', 'broadcasting')
  order by u.email`) as unknown as Array<Record<string, string>>

if (openWithdrawals.length > 0) {
  console.log(`\n${openWithdrawals.length} in-flight withdrawal(s) to repoint to usd:`)
  for (const w of openWithdrawals) {
    console.log(`  ${w.email.padEnd(32)} ${w.amount} ${w.asset_id.toUpperCase()}: ${w.status}, pays out on ${w.network}`)
  }
}

/* ------------------------------------------------------------------ */
/* 3. Apply                                                            */
/* ------------------------------------------------------------------ */

/** Finds or creates a ledger account, mirroring `ensureAccount`. */
async function accountFor(assetId: string, type: string, userId: string | null): Promise<string> {
  const found = userId
    ? await sql`select id from ledger_accounts where asset_id = ${assetId} and type = ${type} and user_id = ${userId}`
    : await sql`select id from ledger_accounts where asset_id = ${assetId} and type = ${type} and user_id is null`

  if (found[0]) return found[0].id as string

  const [created] = await sql`
    insert into ledger_accounts (asset_id, type, user_id)
    values (${assetId}, ${type}, ${userId})
    returning id`
  return created.id as string
}

if (dryRun) {
  console.log('\nDRY RUN — no postings made.')
  process.exit(0)
}

let converted = 0
let skipped = 0

for (const holding of holdings) {
  /*
   * Keyed on the user, the account type and the exact amount. A re-run with
   * the same balance is refused as a duplicate; a genuinely different balance
   * (because something moved in between) gets its own key and is converted,
   * which is the behaviour wanted either way.
   */
  const key =
    `cash-adoption:${holding.user_id ?? 'platform'}:${holding.type}:` +
    `${holding.asset_id}:${holding.total}`

  const [already] = await sql`
    select id from ledger_transactions where idempotency_key = ${key}`
  if (already) {
    skipped++
    continue
  }

  const fromCrypto = await accountFor(holding.asset_id, holding.type, holding.user_id)
  const toUsd = await accountFor('usd', holding.type, holding.user_id)
  const externalCrypto = await accountFor(holding.asset_id, 'external', null)
  const externalUsd = await accountFor('usd', 'external', null)

  const amount = holding.total
  const negated = amount.startsWith('-') ? amount.slice(1) : `-${amount}`
  const symbol = holding.asset_id.toUpperCase()

  const [tx] = await sql`
    insert into ledger_transactions (type, idempotency_key, description, metadata)
    values (
      'adjustment', ${key},
      ${`Redenominate ${amount} ${symbol} to USD (${holding.type})`},
      ${JSON.stringify({
        reason: 'cash_asset_adoption',
        note: 'Entered as dollars, stored as crypto units. This recovers the figure.',
        from: holding.asset_id,
        to: 'usd',
        userId: holding.user_id,
        accountType: holding.type,
        amount,
      })}
    )
    returning id`

  await sql`
    insert into ledger_entries (transaction_id, account_id, asset_id, amount)
    values
      (${tx.id}, ${fromCrypto},     ${holding.asset_id}, ${negated}),
      (${tx.id}, ${externalCrypto}, ${holding.asset_id}, ${amount}),
      (${tx.id}, ${externalUsd},    'usd',               ${negated}),
      (${tx.id}, ${toUsd},          'usd',               ${amount})`

  console.log(
    `  ${amount} ${symbol} -> $${amount}  (${holding.email ?? 'platform treasury'}, ${holding.type})`,
  )
  converted++
}

if (contracts.length > 0) {
  const updated = await sql`
    update investments set asset_id = 'usd', updated_at = now()
    where asset_id <> 'usd' and status not in ('matured', 'cancelled')
    returning id`
  console.log(`  repointed ${updated.length} live contract(s) to usd`)
}

if (openWithdrawals.length > 0) {
  const updated = await sql`
    update withdrawals set asset_id = 'usd'
    where asset_id <> 'usd' and status in ('requested', 'pending_approval', 'approved', 'broadcasting')
    returning id`
  console.log(`  repointed ${updated.length} in-flight withdrawal(s) to usd`)
}

console.log(`\nConverted ${converted}, skipped ${skipped} (already applied).`)

/* ------------------------------------------------------------------ */
/* 4. Prove it balances                                                */
/* ------------------------------------------------------------------ */

const check = await sql`
  select e.asset_id, sum(e.amount)::text as total
  from ledger_entries e
  group by e.asset_id
  order by e.asset_id`

console.log('\nLedger totals per asset (every one must be exactly 0):')
let balanced = true
for (const row of check as unknown as Array<{ asset_id: string; total: string }>) {
  const zero = Number(row.total) === 0
  if (!zero) balanced = false
  console.log(`  ${row.asset_id.padEnd(6)} ${row.total} ${zero ? '' : '  <-- OUT OF BALANCE'}`)
}

const userTotals = await sql`
  select e.asset_id, a.type, sum(e.amount)::text as total
  from ledger_entries e
  join ledger_accounts a on a.id = e.account_id
  where a.type in ('user_available', 'user_locked')
  group by e.asset_id, a.type
  having sum(e.amount) <> 0
  order by e.asset_id`

console.log('\nCustomer balances now held:')
for (const row of userTotals as unknown as Array<Record<string, string>>) {
  console.log(`  ${row.asset_id.padEnd(6)} ${row.type.padEnd(15)} ${row.total}`)
}

if (!balanced) throw new Error('Ledger is out of balance. Investigate before going further.')

process.exit(0)
