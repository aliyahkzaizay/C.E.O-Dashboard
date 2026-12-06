import { ApiError } from '../types/checkin'

const wait = (ms = 600) => new Promise((r) => setTimeout(r, ms))

export async function mockSetCheckInOpen(_token: string, isOpen: boolean) {
  await wait()
  if (_token === 'fail-token') throw new ApiError('SERVER_ERROR', 'Could not save.', 500)
  return { is_open: isOpen }
}
