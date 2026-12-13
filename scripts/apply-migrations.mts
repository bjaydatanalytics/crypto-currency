/**
 * Applies named migration files to a chosen database.
 *
 *   npx tsx scripts/apply-migrations.mts --target dev  0007 0008
 *   npx tsx scripts/apply-migrations.mts --target prod --confirm 0007 0008
 *
 * Why this exists rather than `drizzle-kit migrate`: these databases were
 * created with `db:push`, so `drizzle.__drizzle_migrations` is empty and
 * `migrate` would try to replay from 0000 against objects that already exist.
 * Nothing applies migrations on deploy either — `vercel.json` defines only the
 * cron, and `build` is plain `next build`.
 *
 * Each statement is attempted independently and an "already exists" failure is
 * counted as skipped, so a partially applied migration can be completed by
 * re-running rather than unpicked by hand.
 *
 * `--target prod` additionally requires `--confirm`, because the production
 * database has real customers behind it and a mistyped flag should not be
 * enough to write to it.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { config } from 'dotenv'

config({ path: '.env.local' })

const args = process.argv.slice(2)
const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : undefined
const confirmed = args.includes('--confirm')
const wanted = args.filter((a) => /^\d{4}$/.test(a))

if (target !== 'dev' && target !== 'prod') throw new Error('Pass --target dev or --target prod')
if (target === 'prod' && !confirmed) throw new Error('Refusing to write to production without --confirm')
if (wanted.length === 0) throw new Error('Pass one or more migration numbers, e.g. 0007 0008')

const url = target === 'prod' ? process.env.PROD_DATABASE_URL : process.env.DATABASE_URL
if (!url) throw new Error(`No connection string for --target ${target}`)

const { neon } = await import('@neondatabase/serverless')
const sql = neon(url)

const files = readdirSync('db/migrations')
  .filter((f) => f.endsWith('.sql') && wanted.some((n) => f.startsWith(n)))
  .sort()

if (files.length !== wanted.length) {
  throw new Error(`Expected ${wanted.length} migration files, found ${files.length}: ${files}`)
}

console.log(`target: ${target}`)

for (const file of files) {
  const statements = readFileSync(`db/migrations/${file}`, 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean)

  let applied = 0
  let skipped = 0

  for (const statement of statements) {
    try {
      await sql.query(statement)
      applied++
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      // Re-running a partially applied migration must be safe.
      if (/already exists|duplicate/i.test(message)) {
        skipped++
      } else {
        console.error(`\n${file} FAILED on:\n${statement.slice(0, 160)}\n`)
        throw error
      }
    }
  }

  console.log(`  ${file}: applied ${applied}, skipped ${skipped} (already present)`)
}

console.log('\nDone.')
process.exit(0)
