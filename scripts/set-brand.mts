/**
 * Changes the stored brand name and wordmark.
 *
 *   npx tsx scripts/set-brand.mts --name "Premier Pioneer" --wordmark "PREMIER PIONEER" --prod --dry-run
 *   npx tsx scripts/set-brand.mts --name "Premier Pioneer" --wordmark "PREMIER PIONEER" --prod --confirm
 *
 * Normally this is an operator's job at /admin/settings, which is the right
 * place for it: that path records who made the change in `updated_by`. This
 * script exists for the case where the change has to be made without an admin
 * session — and it deliberately leaves `updated_by` alone rather than inventing
 * an actor, so the audit trail says "last changed by whoever last used the UI"
 * instead of attributing the edit to someone who did not make it.
 *
 * The brand name is read by `getBrand()` and appears in page titles, the footer
 * and the From name on every email. It is read at request time, so a change
 * takes effect without a redeploy — except for the wordmark baked into the
 * Open Graph image, which is generated at build time.
 */

import { config } from 'dotenv'

config({ path: '.env.local' })

const args = process.argv.slice(2)

function flag(name: string): string | undefined {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? undefined : args[index + 1]
}

const dryRun = args.includes('--dry-run')
const confirmed = args.includes('--confirm')
const target = args.includes('--prod') ? 'prod' : 'dev'

if (!dryRun && !confirmed) {
  throw new Error('Pass --dry-run to preview, or --confirm to write.')
}

const name = flag('name')
const wordmark = flag('wordmark')

if (!name && !wordmark) {
  throw new Error('Nothing to change. Pass --name and/or --wordmark.')
}

/** Matches the varchar(64) columns — a longer value would be truncated. */
for (const [label, value] of [['name', name], ['wordmark', wordmark]] as const) {
  if (value && value.length > 64) {
    throw new Error(`--${label} is ${value.length} characters; the column holds 64.`)
  }
}

const devUrl = process.env.DATABASE_URL
const prodUrl = process.env.PROD_DATABASE_URL

const url = target === 'prod' ? prodUrl : devUrl
if (!url) {
  throw new Error(`${target === 'prod' ? 'PROD_DATABASE_URL' : 'DATABASE_URL'} is not set.`)
}
if (target === 'prod' && prodUrl === devUrl) {
  throw new Error('PROD_DATABASE_URL and DATABASE_URL are identical — refusing to run.')
}

const { neon } = await import('@neondatabase/serverless')
const sql = neon(url)

const host = url.match(/@([^/]+)\//)?.[1] ?? 'unknown host'
console.log(`Target: ${target} (${host})\n`)

const [before] = (await sql`
  select brand_name, brand_wordmark, updated_at
  from site_settings
  where id = 1
`) as { brand_name: string | null; brand_wordmark: string | null; updated_at: Date }[]

if (!before) {
  throw new Error(
    'No site_settings row. Save branding once at /admin/settings to create it — ' +
      'this script updates the row, it does not seed it.',
  )
}

console.log('  current:')
console.log(`    name:     ${before.brand_name ?? '(unset — using compiled default)'}`)
console.log(`    wordmark: ${before.brand_wordmark ?? '(unset — using compiled default)'}`)
console.log(`    changed:  ${before.updated_at.toISOString()}`)

console.log('\n  after:')
console.log(`    name:     ${name ?? before.brand_name ?? '(unchanged)'}`)
console.log(`    wordmark: ${wordmark ?? before.brand_wordmark ?? '(unchanged)'}`)

if (dryRun) {
  console.log('\nDry run — nothing written.')
  process.exit(0)
}

/**
 * `coalesce` on the parameter, so an omitted flag leaves its column alone.
 * Passing only --name must not blank the wordmark.
 */
await sql`
  update site_settings
  set brand_name = coalesce(${name ?? null}, brand_name),
      brand_wordmark = coalesce(${wordmark ?? null}, brand_wordmark),
      updated_at = now()
  where id = 1
`

const [after] = (await sql`
  select brand_name, brand_wordmark from site_settings where id = 1
`) as { brand_name: string | null; brand_wordmark: string | null }[]

console.log(`\n✓ Written. name="${after.brand_name}" wordmark="${after.brand_wordmark}"`)

if (target === 'prod') {
  console.log('\nThe site picks this up on the next request — no redeploy needed.')
  console.log('The Open Graph image is generated at build time, so redeploy to update that.')
}
