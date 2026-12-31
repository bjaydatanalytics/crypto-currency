/**
 * Creates the Resend sending records in Vercel DNS, then verifies the domain.
 *
 * Run with:
 *   node scripts/setup-resend-dns.mjs premierpioneerinvestment.com
 *
 * Requires `vercel login` and that the domain's nameservers are Vercel's
 * (ns1/ns2.vercel-dns.com). Check with:  nslookup -type=NS <domain>
 *
 * Why this is a script and not four dashboard entries: the DKIM value is a
 * ~216-character base64 public key. Typing or re-wrapping it by hand is the most
 * common reason a domain sits at "pending" forever — the records look present,
 * every field reads correctly at a glance, and mail just never starts flowing.
 * Pulling the values straight from Resend's API removes that failure entirely.
 *
 * Safe to re-run. Records that already exist are reported and skipped, so a
 * partial first attempt can be finished rather than untangled.
 */

import { existsSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const domain = process.argv[2]
if (!domain) {
  console.error('Usage: node scripts/setup-resend-dns.mjs <domain>')
  process.exit(1)
}

/* ------------------------------------------------------------------ */
/* Credentials                                                         */
/* ------------------------------------------------------------------ */

function resendKey() {
  if (process.env.RESEND_API_KEY) return process.env.RESEND_API_KEY

  for (const file of ['.env.local', '.env.vercel.local']) {
    if (!existsSync(file)) continue
    const match = readFileSync(file, 'utf8').match(/^RESEND_API_KEY\s*=\s*(.+)$/m)
    if (match) return match[1].trim().replace(/^["']|["']$/g, '')
  }

  return null
}

const key = resendKey()
if (!key) {
  console.error('RESEND_API_KEY not found in the environment, .env.local or .env.vercel.local.')
  process.exit(1)
}

async function resend(path, init = {}) {
  const response = await fetch(`https://api.resend.com${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      ...init.headers,
    },
  })

  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(`Resend ${path} responded ${response.status}: ${JSON.stringify(body)}`)
  }
  return body
}

/**
 * `shell: true` is required on Windows — npx is a .cmd shim and cannot be
 * spawned directly — but it makes cmd re-parse the argument list, which splits
 * any value containing a space into separate arguments.
 *
 * That silently mangles exactly one record: the SPF TXT value
 * `v=spf1 include:amazonses.com ~all`. The DKIM key has no spaces and goes
 * through untouched, so three of four records create cleanly and the domain
 * then never verifies for want of an SPF record nobody noticed was missing.
 */
function vercel(args) {
  const useShell = process.platform === 'win32'

  const prepared = useShell
    ? args.map((arg) => (/[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg))
    : args

  return spawnSync('npx', ['--yes', 'vercel@latest', ...prepared], {
    encoding: 'utf8',
    shell: useShell,
  })
}

/* ------------------------------------------------------------------ */
/* 1. Find the domain in Resend                                        */
/* ------------------------------------------------------------------ */

const { data: domains = [] } = await resend('/domains')
let record = domains.find((entry) => entry.name === domain)

if (!record) {
  console.log(`${domain} is not in Resend yet — adding it.`)
  record = await resend('/domains', {
    method: 'POST',
    body: JSON.stringify({ name: domain, region: 'us-east-1' }),
  })
}

// The list endpoint omits `records`; only the detail endpoint carries them.
const detail = await resend(`/domains/${record.id}`)

if (detail.status === 'verified') {
  console.log(`${domain} is already verified with Resend. Nothing to do.`)
  process.exit(0)
}

console.log(`${domain} — status "${detail.status}", ${detail.records.length} record(s) required.\n`)

/* ------------------------------------------------------------------ */
/* 2. Create each record in Vercel DNS                                 */
/* ------------------------------------------------------------------ */

const loggedIn = vercel(['whoami'])
if (loggedIn.status !== 0) {
  console.error('Vercel CLI is not logged in. Run `vercel login` first.\n')
  console.error('The records that still need creating:\n')
  for (const entry of detail.records) {
    console.error(`  ${entry.type.padEnd(5)} ${entry.name}  ${entry.value}`)
  }
  process.exit(1)
}

/**
 * The CLI appends promotional and tooling lines after the actual error, so the
 * last line of output is routinely not the reason anything failed. Prefer the
 * line the CLI marks as an error, and ignore machine-readable hint tags.
 */
function reasonFrom(output) {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('<claude-code-hint'))

  return lines.find((line) => line.startsWith('Error:') || line.startsWith('>')) ?? lines.pop() ?? 'failed'
}

let created = 0
let existing = 0
let failed = 0

for (const entry of detail.records) {
  const args = ['dns', 'add', domain, entry.name, entry.type, entry.value]

  // Vercel takes MX priority as a trailing positional argument.
  if (entry.type === 'MX' && entry.priority != null) {
    args.push(String(entry.priority))
  }

  const result = vercel(args)
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`

  if (result.status === 0) {
    created += 1
    console.log(`  + ${entry.type.padEnd(5)} ${entry.name}`)
  } else if (/already exists|duplicate/i.test(output)) {
    existing += 1
    console.log(`  = ${entry.type.padEnd(5)} ${entry.name}  (already present)`)
  } else {
    failed += 1
    console.error(`  ! ${entry.type.padEnd(5)} ${entry.name}  — ${reasonFrom(output)}`)
  }
}

console.log(`\n${created} created, ${existing} already present, ${failed} failed.`)

if (failed > 0) {
  console.error('Fix the failures above, then re-run. Not asking Resend to verify yet.')
  process.exit(1)
}

/* ------------------------------------------------------------------ */
/* 3. Ask Resend to verify, then wait for propagation                  */
/* ------------------------------------------------------------------ */

await resend(`/domains/${record.id}/verify`, { method: 'POST' })
console.log('\nVerification requested. Waiting for DNS to propagate…')

/**
 * Polled rather than checked once.
 *
 * Verification is not instant even on Vercel DNS — Resend reads the records
 * through a resolver that may hold a negative cache entry from the lookup it did
 * when the domain was first added. Checking once and reporting failure sends you
 * off debugging records that are in fact correct and simply not visible yet.
 */
const DEADLINE_MS = 5 * 60 * 1000
const INTERVAL_MS = 15 * 1000
const startedAt = Date.now()

while (Date.now() - startedAt < DEADLINE_MS) {
  await sleep(INTERVAL_MS)

  const current = await resend(`/domains/${record.id}`)
  const elapsed = Math.round((Date.now() - startedAt) / 1000)

  if (current.status === 'verified') {
    console.log(`\n✓ ${domain} verified after ${elapsed}s.`)
    console.log(`\nSet MAIL_FROM to:  "Premier Pioneer Investment <no-reply@${domain}>"`)
    console.log('Then redeploy and check /api/health.')
    process.exit(0)
  }

  if (current.status === 'failure') {
    console.error(`\n✗ Verification failed. Per-record status:`)
    for (const entry of current.records) {
      console.error(`  ${entry.status.padEnd(12)} ${entry.type.padEnd(5)} ${entry.name}`)
    }
    process.exit(1)
  }

  console.log(`  …${current.status} (${elapsed}s)`)
}

/**
 * A timeout is not a failure. The records are in place and Resend keeps
 * re-checking on its own, so the useful outcome here is "come back to it",
 * not "something is broken".
 */
console.log('\nStill pending after 5 minutes. The records are created and Resend keeps re-checking.')
console.log(`Check again with:  node scripts/setup-resend-dns.mjs ${domain}`)
