// Client gọi backend Flask. Vite proxy /api → http://127.0.0.1:5000 (vite.config.ts).
// Xác thực tạm: header X-User-Id = người dùng đang chọn ở góc trái dưới.

const USER_KEY = 'vibeerp-bo-user';
let userId = (() => { try { return localStorage.getItem(USER_KEY) ?? 'u-an'; } catch { return 'u-an'; } })();

export function setApiUser(id: string) { userId = id; }
export function apiUser() { return userId; }

/** Lỗi trả về từ backend: {error: {code, message, details}} */
export class ApiFail extends Error {
  constructor(message: string, public status: number, public code: string, public details: string[] = []) { super(message); }
}

function flatten(details: unknown, path = ''): string[] {
  if (details == null) return [];
  if (typeof details === 'string') return [path ? `${path}: ${details}` : details];
  if (Array.isArray(details)) return details.flatMap(d => flatten(d, path));
  if (typeof details === 'object') {
    return Object.entries(details as Record<string, unknown>)
      .flatMap(([k, v]) => flatten(v, k === 'json' || k === 'query' ? path : path ? `${path}.${k}` : k));
  }
  return [String(details)];
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'X-User-Id': userId, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiFail('Không kết nối được backend (http://127.0.0.1:5000)', 0, 'network');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    throw new ApiFail(e?.message ?? `Lỗi HTTP ${res.status}`, res.status, e?.code ?? 'http', flatten(e?.details));
  }
  return data as T;
}

/** Đường dẫn back-office: bo('/orders') = /api/backoffice/orders */
export const bo = {
  get: <T = unknown>(path: string) => api<T>('GET', `/backoffice${path}`),
  post: <T = unknown>(path: string, body: unknown = {}) => api<T>('POST', `/backoffice${path}`, body),
  patch: <T = unknown>(path: string, body: unknown) => api<T>('PATCH', `/backoffice${path}`, body),
};
