/**
 * Session cookie name, isolated in its own module.
 *
 * `middleware.ts` runs on the Edge runtime and needs this constant. Importing
 * it from `lib/server/session.ts` would pull in Argon2 and `node:crypto`, which
 * the Edge runtime cannot load — so the shared value lives here, with no
 * imports of its own.
 *
 * The name still carries the old brand, deliberately. Renaming it does not
 * migrate the cookies already in people's browsers — every signed-in customer
 * would simply stop being recognised and be logged out the moment it deploys.
 * No customer ever sees this string, so the rename buys nothing and costs a
 * session. If it is ever changed, read both names for a transition period
 * rather than swapping it outright.
 */
export const SESSION_COOKIE = 'nexora_session'
