export const periods = ["All dates", "Today", "Yesterday", "Last 7 Days", "This Month", "Last Month", "Custom"] as const;
export type Period = typeof periods[number];

export function quickDates(period: Exclude<Period, "Custom">, today: string): [string, string] {
	const [year, month, day] = today.split("-").map(Number);
	const date = (d: number, m = month) => new Date(Date.UTC(year, m - 1, d)).toISOString().slice(0, 10);
	switch (period) {
		case "All dates": return ["", ""];
		case "Today": return [today, today];
		case "Yesterday": return [date(day - 1), date(day - 1)];
		case "Last 7 Days": return [date(day - 6), today];
		case "This Month": return [date(1), today];
		case "Last Month": return [date(1, month - 1), date(0)];
	}
}

export const reports = {
	customers: ["Customers", "Balances and ledger entries"],
	vendors: ["Vendors", "Balances and ledger entries"],
	sales: ["Sales and returns", "Invoices, items, returns and claims"],
	groups: ["Product groups & points", "Group settings, assignments, invoice discounts and customer points"],
	purchases: ["Purchases", "Bills and purchased items"],
	banking: ["Bank accounts", "Balances and transactions"],
	cash: ["Cash register", "Daily sessions, entries and closing history"],
	inventory: ["Inventory", "Products, stock, prices and transfers"],
	couriers: ["Couriers", "COD ledger and payment allocations"],
	attendance: ["Attendance", "Team members and attendance records"],
};

export const archives = {
	images: ["Product images", "Photos linked to products"],
	slips: ["Payment slips", "Order, customer and vendor proofs"],
	bills: ["Purchase bills", "Attachments linked to purchases"],
};

export type Report = keyof typeof reports;
export type Archive = keyof typeof archives;
export type Option = Report | Archive;
export type Download = Option | "all" | "selected";

export function validSelection(value: unknown): value is Option[] {
	return Array.isArray(value) && value.length <= Object.keys(reports).length + Object.keys(archives).length &&
		new Set(value).size === value.length && value.every(id => typeof id === "string" &&
			(Object.hasOwn(reports, id) || Object.hasOwn(archives, id)));
}
