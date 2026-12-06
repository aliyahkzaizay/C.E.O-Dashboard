export type CheckInInfo = {
  display_name: string       // event / organization name
  identifier_label: string   // e.g. "RIN" or "Email"
  is_open: boolean
}

export type CheckInResult = {
  status: 'accepted'
  message: string
}

// Check-in request errors
export class ApiError extends Error {
  code: string
  status: number
  constructor(code: string, message: string, status = 0) {
    super(message)
    this.code = code
    this.status = status
  }
}