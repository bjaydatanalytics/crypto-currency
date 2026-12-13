/**
 * Balance transfers between customers.
 *
 * No mock fallback. A simulated transfer is money somebody believes they
 * sent, or received.
 */

import { request } from './client'

export interface RecipientPreview {
  id: string
  name: string
}

export async function lookupRecipient(email: string): Promise<{ recipient: RecipientPreview }> {
  return request('/wallet/transfers', { query: { email } })
}

export interface TransferInput {
  recipientEmail: string
  assetId: string
  /** Decimal string in asset units. */
  amount: string
  idempotencyKey: string
}

export async function sendBalance(input: TransferInput): Promise<{
  transactionId: string
  recipientName: string
  amount: string
  assetSymbol: string
  message: string
}> {
  return request('/wallet/transfers', { method: 'POST', body: input })
}
