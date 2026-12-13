/**
 * Operator-editable site settings.
 *
 * No mock fallback: a settings screen that appears to save and does not is
 * exactly the bug this replaces.
 */

import { request } from './client'

export interface Brand {
  name: string
  wordmark: string
  tagline: string
  description: string
}

export async function fetchBrand(): Promise<{ brand: Brand }> {
  return request('/admin/settings')
}

export async function saveBrand(input: Partial<Brand>): Promise<{ brand: Brand; message: string }> {
  return request('/admin/settings', { method: 'PUT', body: input })
}
