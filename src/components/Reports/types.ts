export interface CustomerAgingRow {
	id: string;
	customerName: string;
	phone: string;
	city: string;
	route: string;
	salesman: string;
	totalBalance: number;
	bucket0To7: number; // 0 - 7 days
	bucket8To15: number; // 8 - 15 days
	bucket16To22: number; // 16 - 22 days
	bucket23To28: number; // 23 - 28 days
	bucketAbove28: number; // 28+ days
	lastPaymentDate: string;
	unpaidInvoicesCount: number;
}

export const INITIAL_AGING_DATA: CustomerAgingRow[] = [];

export const AGING_ROUTES: string[] = [
	"All Routes",
	"Saddar Auto Market",
	"Gulshan-e-Iqbal",
	"Malir & Korangi",
	"Nazimabad / Liaquatabad",
	"Interior Sindh Route",
	"Baluchistan Route",
];

export const AGING_SALESMEN: string[] = [
	"All Collectors",
	"Tariq Mehmood",
	"Sarfraz Ahmed",
	"Kashif Raza",
];
