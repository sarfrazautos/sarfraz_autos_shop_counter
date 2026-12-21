/**
 * Returns today's YYYY-MM-DD date string in Asia/Karachi (+05:00).
 */
export function getTodayPktDateString(): string {
  return new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().split('T')[0];
}

/**
 * Formats a Date as YYYY-MM-DD in Asia/Karachi (+05:00).
 */
export function formatPktDateString(date: Date): string {
  return new Date(date.getTime() + 5 * 60 * 60 * 1000).toISOString().split('T')[0];
}

/**
 * Returns start-of-day UTC instant for a YYYY-MM-DD date in Asia/Karachi (+05:00).
 */
export function pktStartOfDay(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000+05:00`);
}

/**
 * Returns end-of-day UTC instant for a YYYY-MM-DD date in Asia/Karachi (+05:00).
 */
export function pktEndOfDay(dateStr: string): Date {
  return new Date(`${dateStr}T23:59:59.999+05:00`);
}

/**
 * Validates that a YYYY-MM-DD string represents a real calendar date (no Feb 31 rollover)
 * within [2000-01-01, todayPkt + 1 day].
 */
export function isValidCalendarDateString(dateStr: string): boolean {
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 2000 || month < 1 || month > 12 || day < 1 || day > 31) return false;

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return false;
  }

  // Reject dates more than 1 day in the future (Asia/Karachi)
  const maxAllowed = new Date(Date.now() + 5 * 60 * 60 * 1000 + 24 * 60 * 60 * 1000)
    .toISOString()
    .split('T')[0];
  return dateStr <= maxAllowed;
}

/**
 * Parses an optional YYYY-MM-DD date string into a Date in Asia/Karachi (+05:00).
 * If the string matches today's PKT date, returns `new Date()`.
 * Throws an Error if a non-empty string is an invalid or out-of-range calendar date.
 */
export function parseBackDateInput(dateStr?: string | null): Date {
  if (!dateStr || typeof dateStr !== 'string' || !dateStr.trim()) return new Date();
  const trimmed = dateStr.trim();
  if (!isValidCalendarDateString(trimmed)) {
    throw new Error(`Invalid or out-of-range date: "${trimmed}"`);
  }

  const todayPkt = getTodayPktDateString();
  if (trimmed === todayPkt) return new Date();

  const parsed = new Date(`${trimmed}T12:00:00+05:00`);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date: "${trimmed}"`);
  }
  return parsed;
}
