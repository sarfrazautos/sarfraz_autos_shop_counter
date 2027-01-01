export async function correctionFetch(url: string, init: RequestInit, suppliedReason?: string) {
  if (!['PATCH', 'PUT', 'DELETE'].includes(init.method ?? '')) return fetch(url, init);
  const deleting = init.method === 'DELETE';
  const note = suppliedReason ?? window.prompt(deleting
    ? 'Enter the reason for deletion. Cancel to keep the record.'
    : 'Reason for the change (optional). Press Cancel to leave the record unchanged.');
  if (note === null) throw new Error('Change cancelled.');
  if (deleting && !note.trim()) throw new Error('Deletion cancelled. A reason is required.');
  const headers = new Headers(init.headers);
  if (note.trim()) headers.set('X-Correction-Reason', encodeURIComponent(note.trim().slice(0, 500)));
  return fetch(url, { ...init, headers });
}
