import { correctionFetch } from './correction';
const pending = new Map<string, Promise<Response>>();

export async function submitOnce(url: string, init: RequestInit) {
  if (init.method !== 'POST') return correctionFetch(url, init);
  const draft = JSON.stringify([url, init.body]);
  const running = pending.get(draft);
  if (running) return (await running).clone();
  const send = async () => {
    const bytes = new TextEncoder().encode(draft);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    const slot = 'shop-retry-' + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    const previous = sessionStorage.getItem(slot);
    const token = previous && Number(previous.split('.')[0]) > Date.now() - 86400000
      ? previous : Date.now() + '.' + crypto.randomUUID();
    sessionStorage.setItem(slot, token);
    const headers = new Headers(init.headers);
    headers.set('Idempotency-Key', token);
    if (previous === token) headers.set('X-Shop-Retry', '1');
    const response = await fetch(url, { ...init, headers });
    await response.clone().json();
    if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 408)) {
      sessionStorage.removeItem(slot);
    }
    return response;
  };
  const request = send();
  pending.set(draft, request);
  try { return (await request).clone(); }
  finally { pending.delete(draft); }
}
