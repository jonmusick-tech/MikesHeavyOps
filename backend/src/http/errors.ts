export class ApiError extends Error {
  status: number
  code: string
  headers: Record<string, string>
  constructor(status: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.headers = headers
  }
}

export const unauthorized = (message = 'Sign in again.') => new ApiError(401, 'unauthorized', message)
export const forbidden = (message = 'Your role does not allow this.') => new ApiError(403, 'forbidden', message)
export const notFound = (message = 'Not found.') => new ApiError(404, 'not_found', message)
export const invalid = (message: string) => new ApiError(400, 'invalid_request', message)
