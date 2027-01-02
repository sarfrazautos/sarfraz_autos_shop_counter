export const reports = {
	customers: ["Customers", "Balances and ledger entries"],
	vendors: ["Vendors", "Balances and ledger entries"],
	sales: ["Sales and returns", "Invoices, items, returns and claims"],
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
export type Download = Report | Archive | "all";
