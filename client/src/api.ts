const TOKEN_KEY = 'manhaj-token';
export const getToken = (): string => localStorage.getItem(TOKEN_KEY) || '';
export function setToken(t: string): void {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `خطأ ${res.status}`);
  return data as T;
}
export async function downloadCsv(path: string, filename: string): Promise<void> {
  const res = await fetch(path, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('تعذر تنزيل الملف');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
export const money = (minor: number, currency = 'ILS'): string =>
  `${(minor / 100).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ${currency === 'ILS' ? '₪' : currency}`;
export const fmt = (n: number | null | undefined): string =>
  n == null ? '—' : n.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
