/**
 * Referral programme.
 *
 * No mock fallback: a fabricated referral count or commission figure is a
 * claim about money somebody believes they have earned.
 */

import { request } from './client'

export interface LevelRate {
  level: number
  ratePercent: string
  enabled: boolean
}

export interface ReferredAccount {
  id: string
  name: string
  joinedAt: string
  level: number
  hasDeposited: boolean
}

export interface ReferralSummary {
  code: string
  levels: LevelRate[]
  referrals: ReferredAccount[]
  totals: { level: number; count: number }[]
  earnings: { assetId: string; symbol: string; amount: string }[]
}

export async function fetchReferralSummary(): Promise<ReferralSummary> {
  return request<ReferralSummary>('/referrals')
}
