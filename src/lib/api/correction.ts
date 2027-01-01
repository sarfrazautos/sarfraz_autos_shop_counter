export async function correctionFetch(url: string, init: RequestInit) {
  if (!['PATCH', 'PUT', 'DELETE'].includes(init.method ?? '')) return fetch(url, init);
  const note = window.prompt('Reason for the change (optional). Press Cancel to leave the record unchanged.');
  if (note === null) throw new Error('Change cancelled.');
  const headers = new Headers(init.headers);
  if (note.trim()) headers.set('X-Correction-Reason', encodeURIComponent(note.trim().slice(0, 500)));
  return fetch(url, { ...init, headers });
}
