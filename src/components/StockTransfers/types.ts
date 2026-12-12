export interface BranchOption {
	id: string;
	name: string;
	shortName: string;
	address?: string;
	phone?: string | null;
}

export interface TransferProductOption {
	id: string;
	name: string;
	sku: string;
	bikeModel: string;
	unit: string;
	price?: number;
	retailPrice?: number;
	costPrice?: number | string;
	branches: {
		branchId: string;
		branchName: string;
		stock: number;
	}[];
}

export interface TransferCartItem {
	productId: string;
	productName: string;
	sku: string;
	bikeModel: string;
	fromStock: number;
	toStock: number;
	unitCost: number;
	discountPercent: number;
	freeQuantity: number;
	isNetScheme: boolean;
	quantity: number;
}

export interface StockTransferRecord {
	id: string;
	transferNumber: string;
	fromBranchId: string;
	fromBranchName: string;
	toBranchId: string;
	toBranchName: string;
	totalItems: number;
	totalQuantity: number;
	totalValue: number;
	remarks: string;
	transferredBy: string;
	transferDate: string;
	items: {
		id: string;
		productId: string;
		productName: string;
		sku: string;
		bikeModel: string;
		quantity: number;
		unitCost: number;
		lineTotal: number;
	}[];
}
