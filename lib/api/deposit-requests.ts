/**
 * Customer deposit requests and the operator queue.
 *
 * No mock fallback: a simulated deposit is money somebody believes they sent.
 */

import { request } from './client'

export interface SubmitDepositInput {
  assetId: string
  network?: string
  /** Decimal string in asset units. */
  amount: string
  txHash?: string
  note?: string
}

export async function submitDepositRequest(input: SubmitDepositInput): Promise<{
  id: string
  reference: string
  amount: string
  symbol: string
  status: string
  message: string
}> {
  return request('/wallet/deposits', { method: 'POST', body: input })
}

export interface MyDepositRequest {
  id: string
  reference: string
  assetId: string
  symbol: string
  amount: string
  network: string
  txHash: string | null
  detectedAt: string
}

/** The signed-in customer's own requests awaiting a decision. */
export async function fetchMyDepositRequests(): Promise<{ requests: MyDepositRequest[] }> {
  return request('/wallet/deposits')
}

export interface PendingDepositRequest {
  id: string
  reference: string
  userId: string
  userName: string
  userEmail: string
  assetId: string
  symbol: string
  amount: string
  network: string
  address: string
  txHash: string | null
  customerNote: string | null
  detectedAt: string
}

export async function listDepositRequests(): Promise<{ requests: PendingDepositRequest[] }> {
  return request('/admin/deposit-requests')
}

export async function decideDepositRequest(
  input:
    | { action: 'approve'; id: string; txHash?: string }
    | { action: 'reject'; id: string; reason: string },
): Promise<{ message: string }> {
  return request('/admin/deposit-requests', { method: 'POST', body: input })
}
