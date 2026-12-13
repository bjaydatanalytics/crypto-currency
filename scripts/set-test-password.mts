/**
 * Sets a password on a DEVELOPMENT account, for local testing.
 *
 *   npx tsx scripts/set-test-password.mts <email> <password>
 *
 * Hard-wired to `DATABASE_URL` and it refuses to run if that happens to equal
 * `PROD_DATABASE_URL`. There is deliberately no --target flag: this exists to
 * get into the local panel, and giving it a way to reach production would make
 * it a tool for resetting a real customer's credentials.
 *
 * Use `scripts/set-admin-password.mts` for the admin account instead — that one
 * reconciles against `.env.admin.local` rather than taking a password inline.
 */

import { config } from 'dotenv'

config({ path: '.env.local' })

const [email, password] = process.argv.slice(2)
if (!email || !password) {
  throw new Error('Usage: npx tsx scripts/set-test-password.mts <email> <password>')
}
if (password.length < 12) throw new Error('Use at least 12 characters.')

const devUrl = process.env.DATABASE_URL
if (!devUrl) throw new Error('DATABASE_URL is not set.')
if (devUrl === process.env.PROD_DATABASE_URL) {
  throw new Error('DATABASE_URL points at production. Refusing to run.')
}

const { hash } = await import('@node-rs/argon2')
const { neon } = await import('@neondatabase/serverless')
const sql = neon(devUrl)

// Mirrors ARGON_OPTIONS in lib/server/crypto.ts, so the login route verifies it.
const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 })

const [user] = await sql`
  update users
  set password_hash = ${passwordHash},
      password_changed_at = now(),
      failed_login_count = 0,
      locked_until = null,
      updated_at = now()
  where email = ${email.toLowerCase()}
  returning id, email, role`

if (!user) throw new Error(`No account for ${email} in the development database.`)

await sql`delete from rate_limits where key = ${'login:email:' + email.toLowerCase()} or key like 'login:ip:%'`

console.log(`Set on DEV only: ${user.email} (${user.role})`)
process.exit(0)
