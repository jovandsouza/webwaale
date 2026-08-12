export interface FieldError {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly fields?: FieldError[];

  constructor(status: number, message: string, fields?: FieldError[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fields = fields;
  }
}

/**
 * Small typed wrapper around fetch for the WebWaale REST API.
 * - Sends JSON and includes cookies (for the admin session).
 * - Turns network failures and non-2xx responses into useful ApiErrors.
 */
export async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(0, 'Unable to reach the server. Please check your connection and try again.');
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body && typeof (body as { error: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `Request failed (${response.status}).`;
    const fields =
      body && typeof body === 'object' && 'fields' in body && Array.isArray((body as { fields: unknown }).fields)
        ? ((body as { fields: FieldError[] }).fields)
        : undefined;
    throw new ApiError(response.status, message, fields);
  }

  return body as T;
}
