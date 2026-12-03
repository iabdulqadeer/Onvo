export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, code = 'bad_request', details?: unknown) => new ApiError(400, code, message, details);
export const unauthorized = (message = 'Sign in to continue.', code = 'unauthorized') => new ApiError(401, code, message);
export const forbidden = (message = 'You do not have permission to do that.', code = 'forbidden') => new ApiError(403, code, message);
export const notFound = (what = 'Resource') => new ApiError(404, 'not_found', `${what} not found.`);
export const conflict = (message: string, code = 'conflict') => new ApiError(409, code, message);
