export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init?.body === undefined ? {} : { 'content-type': 'application/json' }),
      ...init?.headers
    }
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new ApiError(result.message || '请求失败', response.status);
  }
  return response.json() as Promise<T>;
}
