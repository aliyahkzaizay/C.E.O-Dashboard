import { ApiError } from '../types/checkin'
import type { CheckInInfo, CheckInResult } from '../types/checkin'

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, { ...init, cache: 'no-store' })
  } catch {
    throw new ApiError('NETWORK_ERROR', 'Could not reach the server.')
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    const detail = body?.detail
    const message = typeof detail?.message === 'string'
      ? detail.message
      : res.status === 422 ? 'Enter a valid check-in identifier.' : 'Couldn’t complete check-in. Try again shortly.'
    throw new ApiError(detail?.code ?? 'UNKNOWN', message, res.status)
  }
  if (body === null) throw new ApiError('INVALID_RESPONSE', 'Couldn’t load the check-in response. Try again shortly.')
  return body
}

export function getCheckInInfo(token: string): Promise<CheckInInfo> {
  return request(`/api/check-ins/${encodeURIComponent(token)}`)
}

export function submitCheckIn(token: string, identifier: string): Promise<CheckInResult> {
  return request(`/api/check-ins/${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier }),
  })
}
