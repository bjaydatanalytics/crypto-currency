/**
 * Pushes `.env.vercel.local` into a Vercel project's environment.
 *
 * Doing this by hand through the dashboard is where mail configuration goes
 * wrong: MAIL_FROM gets pasted with the quotes still attached, APP_URL keeps a
 * trailing slash, or RESEND_API_KEY lands in Preview but not Production. Each
 * one fails quietly — the app boots, signup works, and the email simply never
 * arrives.
 *
 * Run with:
 *   node scripts/sync-env-to-vercel.mjs production
 *   node scripts/sync-env-to-vercel.mjs preview development   (several at once)
 *
 * Requires `vercel login` and `vercel link` to have been run first.
 *
 * Existing values are removed and re-added rather than merged: `vercel env add`
 * refuses to overwrite, and a half-applied sync is worse than none.
 */

import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const ENV_FILE = '.env.vercel.local'
const TARGETS = ['production', 'preview', 'development']

const environments = process.argv.slice(2)
if (environments.length === 0) {
  console.error(`Usage: node scripts/sync-env-to-vercel.mjs <${TARGETS.join('|')}> ...`)
  process.exit(1)
}

const unknown = environments.filter((name) => !TARGETS.includes(name))
if (unknown.length > 0) {
  console.error(`Unknown environment(s): ${unknown.join(', ')}`)
  process.exit(1)
}

if (!existsSync('.vercel/project.json')) {
  console.error('This directory is not linked to a Vercel project. Run `vercel link` first.')
  process.exit(1)
}

if (!existsSync(ENV_FILE)) {
  console.error(`${ENV_FILE} not found.`)
  process.exit(1)
}

/**
 * Minimal dotenv parse.
 *
 * Strips surrounding quotes, because a quoted MAIL_FROM pushed verbatim makes
 * every message's From header literally `"Premier Pioneer <no-reply@…>"` — which some
 * providers reject outright and others deliver with a mangled sender name.
 */
function parseEnvFile(contents) {
  const entries = []

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '' || line.startsWith('#')) continue

    const separator = line.indexOf('=')
    if (separator === -1) continue

    const key = line.slice(0, separator).trim()
    let value = line.slice(separator + 1).trim()

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length > 1) ||
      (value.startsWith("'") && value.endsWith("'") && value.length > 1)
    ) {
      value = value.slice(1, -1)
    }

    entries.push([key, value])
  }

  return entries
}

const entries = parseEnvFile(readFileSync(ENV_FILE, 'utf8'))

/**
 * Placeholders are a hard stop, not a warning.
 *
 * `APP_URL=https://YOUR-DOMAIN` is the shipped default, and it is used to build
 * every link inside every email. Pushed as-is, password reset and verification
 * mails go out pointing at a host that does not resolve — and they look fine
 * from the sending side, so nobody notices until a customer cannot sign in.
 */
const PLACEHOLDER = /YOUR-DOMAIN|your-domain\.com|example\.com|changeme|xxx/i

const placeholders = entries.filter(([, value]) => PLACEHOLDER.test(value))
if (placeholders.length > 0) {
  console.error(`${ENV_FILE} still contains placeholder values:\n`)
  for (const [key] of placeholders) console.error(`  - ${key}`)
  console.error('\nFill these in before syncing. Nothing was pushed.')
  process.exit(1)
}

const empty = entries.filter(([, value]) => value === '')
if (empty.length > 0) {
  console.error(`Empty values in ${ENV_FILE}: ${empty.map(([key]) => key).join(', ')}`)
  console.error('Remove the line or give it a value. Nothing was pushed.')
  process.exit(1)
}

/**
 * Mail needs all three or none of them work, so say which one is missing
 * rather than letting the deployment report "no transport configured" later.
 */
const names = new Set(entries.map(([key]) => key))
if (names.has('RESEND_API_KEY') && !names.has('MAIL_FROM')) {
  console.error('RESEND_API_KEY is set but MAIL_FROM is not — Resend rejects a send with no sender.')
  process.exit(1)
}

function vercel(args, input) {
  return spawnSync('npx', ['--yes', 'vercel@latest', ...args], {
    input,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  })
}

let failures = 0

for (const environment of environments) {
  console.log(`\n→ ${environment}`)

  for (const [key, value] of entries) {
    // Tolerated: `env rm` exits non-zero when the variable was never there,
    // which is the normal case on a first sync.
    vercel(['env', 'rm', key, environment, '--yes'])

    const added = vercel(['env', 'add', key, environment], value)

    if (added.status === 0) {
      console.log(`  ✓ ${key}`)
    } else {
      failures += 1
      const detail = (added.stderr || added.stdout || '').trim().split(/\r?\n/).pop()
      console.error(`  ✗ ${key} — ${detail ?? 'failed'}`)
    }
  }
}

if (failures > 0) {
  console.error(`\n${failures} variable(s) failed. Fix those, then re-run — the sync is idempotent.`)
  process.exit(1)
}

/**
 * Environment changes do not reach running functions. A deploy is not optional
 * housekeeping here; without it the next email still uses the old (or absent)
 * configuration, and the variables look correct in the dashboard the whole time.
 */
console.log('\nDone. Redeploy for these to take effect:  vercel --prod')
console.log('Then check:  curl https://<your-domain>/api/health   → mail.ok should be true')
