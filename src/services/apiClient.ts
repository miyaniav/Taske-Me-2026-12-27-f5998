import { auth } from '../lib/firebase';

export class ApiRequestError extends Error {
  status: number;
  code: string;

  constructor(status: number, message: string, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  requireAuth?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  } else if (options.requireAuth) {
    throw new ApiRequestError(401, 'Please sign in to complete this action.', 'UNAUTHENTICATED');
  }

  const response = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const errData = (payload ?? {}) as { error?: string; code?: string };
    throw new ApiRequestError(
      response.status,
      errData.error || `Request failed (${response.status}).`,
      errData.code || 'API_ERROR'
    );
  }

  if (payload === null || typeof payload !== 'object') {
    throw new ApiRequestError(
      response.status,
      `The server returned an empty or invalid response for ${path}.`,
      'INVALID_RESPONSE'
    );
  }

  return payload as T;
}
