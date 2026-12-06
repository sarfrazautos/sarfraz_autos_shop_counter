/**
 * Parses an optional YYYY-MM-DD date string into a Date in Asia/Karachi (+05:00).
 * If the string matches today's PKT date or is empty/invalid, returns `new Date()`
 * so current-day entries preserve their exact timestamp.
 */
export function parseBackDateInput(dateStr?: string | null): Date {
  if (!dateStr || typeof dateStr !== 'string') return new Date();
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return new Date();

  const todayPkt = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split('T')[0];
  if (trimmed === todayPkt) return new Date();

  const parsed = new Date(`${trimmed}T12:00:00+05:00`);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}
