/**
 * Replaces the old placeholder brand in the plan catalogue.
 *
 *   npx tsx scripts/rebrand-plans.mts --target dev  --dry-run
 *   npx tsx scripts/rebrand-plans.mts --target prod --confirm
 *
 * Every plan's `yield_source` named "Nexora" — the placeholder the project was
 * built against — in a sentence stating who owes the money: "Returns are
 * funded from Nexora's own proprietary trading revenue". That text is shown on
 * the plan before anyone subscribes, so it was telling investors the
 * obligation belonged to a company that does not exist.
 *
 * Only `investment_plans` is touched. The same sentence is frozen onto every
 * `investments` row at subscription, and those are deliberately left alone:
 * they record what was actually disclosed to that customer on that day, and
 * rewriting them would edit the history of an agreement rather than correct a
 * template. Future subscriptions pick up the corrected text.
 *
 * Idempotent — a second run finds nothing to change.
 */

import { config } from 'dotenv'

config({ path: '.env.local' })

const OLD = 'Nexora'
const NEW = 'Premier Pioneer'

const args = process.argv.slice(2)
const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : undefined
const dryRun = args.includes('--dry-run')
const confirmed = args.includes('--confirm')

if (target !== 'dev' && target !== 'prod') throw new Error('Pass --target dev or --target prod')
if (!dryRun && !confirmed) throw new Error('Pass --dry-run to preview, or --confirm to write.')
if (target === 'prod' && !confirmed && !dryRun) {
  throw new Error('Refusing to write to production without --confirm')
}

const devUrl = process.env.DATABASE_URL
const prodUrl = process.env.PROD_DATABASE_URL
const url = target === 'prod' ? prodUrl : devUrl

if (!url) throw new Error(`No connection string for --target ${target}`)
if (target === 'prod' && prodUrl === devUrl) {
  throw new Error('PROD_DATABASE_URL and DATABASE_URL are identical — refusing to run.')
}

const { neon } = await import('@neondatabase/serverless')
const sql = neon(url)

const host = url.match(/@([^/]+)\//)?.[1] ?? 'unknown host'
console.log(`Target: ${target} (${host})\n`)

/**
 * Every text column a plan shows a customer is checked, not just the one
 * known to be affected. A rebrand that leaves the name in a summary nobody
 * thought to look at is the same bug, found later by a customer.
 */
const rows = (await sql`
  select id, name, summary, yield_source, risk_disclosure
  from investment_plans
  order by id
`) as Array<{
  id: string
  name: string
  summary: string | null
  yield_source: string | null
  risk_disclosure: string | null
}>

const affected = rows.filter((row) =>
  [row.name, row.summary, row.yield_source, row.risk_disclosure].some((value) =>
    (value ?? '').includes(OLD),
  ),
)

if (affected.length === 0) {
  console.log('No plan mentions the old brand. Nothing to do.')
  process.exit(0)
}

console.log(`${affected.length} of ${rows.length} plan(s) mention "${OLD}":\n`)
for (const row of affected) {
  const fields = (['name', 'summary', 'yield_source', 'risk_disclosure'] as const).filter((field) =>
    (row[field] ?? '').includes(OLD),
  )
  console.log(`  ${row.id}  →  ${fields.join(', ')}`)
}

const sample = affected[0].yield_source ?? ''
const at = sample.indexOf(OLD)
if (at !== -1) {
  console.log(`\n  before: …${sample.slice(Math.max(0, at - 40), at + 50)}…`)
  console.log(
    `  after:  …${sample.slice(Math.max(0, at - 40), at + 50).replaceAll(OLD, NEW)}…`,
  )
}

if (dryRun) {
  console.log('\nDry run — nothing written.')
  process.exit(0)
}

const updated = await sql`
  update investment_plans
  set name = replace(name, ${OLD}, ${NEW}),
      summary = replace(summary, ${OLD}, ${NEW}),
      yield_source = replace(yield_source, ${OLD}, ${NEW}),
      risk_disclosure = replace(risk_disclosure, ${OLD}, ${NEW})
  where name like ${'%' + OLD + '%'}
     or summary like ${'%' + OLD + '%'}
     or yield_source like ${'%' + OLD + '%'}
     or risk_disclosure like ${'%' + OLD + '%'}
  returning id
`

console.log(`\n✓ Updated ${updated.length} plan(s).`)

const remaining = (await sql`
  select count(*)::int n from investment_plans
  where name like ${'%' + OLD + '%'} or summary like ${'%' + OLD + '%'}
     or yield_source like ${'%' + OLD + '%'} or risk_disclosure like ${'%' + OLD + '%'}
`) as Array<{ n: number }>

console.log(`Plans still mentioning "${OLD}": ${remaining[0].n}`)
console.log(
  '\nExisting contracts keep the text they were signed under, by design — ' +
    'see the note at the top of this file.',
)
