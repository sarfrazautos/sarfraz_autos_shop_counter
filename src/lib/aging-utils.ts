export interface AgingBuckets {
	bucket0To7: number;
	bucket8To15: number;
	bucket16To22: number;
	bucket23To28: number;
	bucketAbove28: number;
	unpaidCount: number;
}

export interface AgingLedgerEntry {
	debit: number;
	credit: number;
	date: Date;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

function round2(n: number): number {
	return Math.round(n * 100) / 100;
}

export function getDaysAgoInfo(
	dateStr?: string | Date | null
): { days: number; label: string; shortLabel: string } | null {
	if (!dateStr) return null;
	let parsed: Date;
	if (dateStr instanceof Date) {
		parsed = dateStr;
	} else {
		const clean = dateStr.trim();
		if (!clean) return null;
		parsed = new Date(/^\d{4}-\d{2}-\d{2}$/.test(clean) ? `${clean}T00:00:00+05:00` : clean);
	}
	if (Number.isNaN(parsed.getTime())) return null;

	const nowPkt = new Date(Date.now() + PKT_OFFSET_MS).toISOString().slice(0, 10);
	const txPkt = new Date(parsed.getTime() + PKT_OFFSET_MS).toISOString().slice(0, 10);
	const nowMs = new Date(`${nowPkt}T00:00:00Z`).getTime();
	const txMs = new Date(`${txPkt}T00:00:00Z`).getTime();
	const diffDays = Math.max(0, Math.round((nowMs - txMs) / MS_PER_DAY));

	if (diffDays === 0) return { days: 0, label: 'Today', shortLabel: 'Today' };
	if (diffDays === 1) return { days: 1, label: '1 day', shortLabel: '1d' };
	return { days: diffDays, label: `${diffDays} days`, shortLabel: `${diffDays}d` };
}

export function computeFifoAgingBuckets(
	balance: number,
	entries: AgingLedgerEntry[],
	fallbackDate: Date,
	nowMs = Date.now()
): AgingBuckets {
	let bucket0To7 = 0;
	let bucket8To15 = 0;
	let bucket16To22 = 0;
	let bucket23To28 = 0;
	let bucketAbove28 = 0;
	let unpaidCount = 0;

	if (balance > 0) {
		const sorted = [...entries].sort((a, b) => a.date.getTime() - b.date.getTime());
		const debits = sorted.filter((t) => t.debit > 0);
		let remainingCredits = sorted.reduce((sum, t) => sum + t.credit, 0);

		const unpaidSlices: Array<{ amount: number; date: Date }> = [];
		for (const d of debits) {
			if (remainingCredits >= d.debit) {
				remainingCredits = round2(remainingCredits - d.debit);
			} else {
				const unpaid = round2(d.debit - remainingCredits);
				remainingCredits = 0;
				if (unpaid > 0) {
					unpaidSlices.push({ amount: unpaid, date: d.date });
				}
			}
		}

		const slicesTotal = round2(unpaidSlices.reduce((sum, s) => sum + s.amount, 0));
		if (slicesTotal > balance) {
			let excess = round2(slicesTotal - balance);
			for (const s of unpaidSlices) {
				if (excess <= 0) break;
				if (excess >= s.amount) {
					excess = round2(excess - s.amount);
					s.amount = 0;
				} else {
					s.amount = round2(s.amount - excess);
					excess = 0;
				}
			}
		} else if (slicesTotal < balance) {
			const missing = round2(balance - slicesTotal);
			if (missing > 0) {
				unpaidSlices.push({ amount: missing, date: fallbackDate });
			}
		}

		for (const slice of unpaidSlices) {
			if (slice.amount <= 0) continue;
			unpaidCount += 1;
			const daysOld = Math.max(0, Math.floor((nowMs - slice.date.getTime()) / MS_PER_DAY));
			if (daysOld <= 7) {
				bucket0To7 = round2(bucket0To7 + slice.amount);
			} else if (daysOld <= 15) {
				bucket8To15 = round2(bucket8To15 + slice.amount);
			} else if (daysOld <= 22) {
				bucket16To22 = round2(bucket16To22 + slice.amount);
			} else if (daysOld <= 28) {
				bucket23To28 = round2(bucket23To28 + slice.amount);
			} else {
				bucketAbove28 = round2(bucketAbove28 + slice.amount);
			}
		}
	}

	return {
		bucket0To7,
		bucket8To15,
		bucket16To22,
		bucket23To28,
		bucketAbove28,
		unpaidCount,
	};
}
