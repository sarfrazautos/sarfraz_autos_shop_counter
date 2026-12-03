"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
	DialogClose,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Package,
	Store,
	Building2,
	MapPin,
	Tag,
	Bike,
	Layers,
	DollarSign,
	PencilLine,
	TrendingUp,
	ShoppingCart,
	Loader2,
} from "lucide-react";
import type { ProductItem } from "./types";

interface ProductDetailDialogProps {
	product: ProductItem | null;
	isOpen: boolean;
	onClose: () => void;
}

interface SalesHistoryRow {
	id: string;
	invoiceNumber: string;
	customerName: string;
	customerCity: string;
	branchId: string;
	quantity: number;
	freeQuantity: number;
	unitRate: number;
	lineTotal: number;
	date: string;
}

interface PurchaseHistoryRow {
	id: string;
	invoiceNumber: string;
	vendorName: string;
	branchId: string;
	quantity: number;
	freeQuantity: number;
	purchaseRate: number;
	lineTotal: number;
	date: string;
}

interface HistorySummary {
	totalSoldQty: number;
	totalSoldFreeQty: number;
	totalSalesAmount: number;
	salesCount: number;
	totalPurchasedQty: number;
	totalPurchasedFreeQty: number;
	totalPurchaseAmount: number;
	purchasesCount: number;
}

export function ProductDetailDialog({ product, isOpen, onClose }: ProductDetailDialogProps) {
	const [activeTab, setActiveTab] = useState<"overview" | "sales" | "purchases">("overview");
	const [isLoadingHistory, setIsLoadingHistory] = useState(false);
	const [salesHistory, setSalesHistory] = useState<SalesHistoryRow[]>([]);
	const [purchaseHistory, setPurchaseHistory] = useState<PurchaseHistoryRow[]>([]);
	const [historySummary, setHistorySummary] = useState<HistorySummary | null>(null);

	useEffect(() => {
		if (!isOpen || !product?.id) return;
		setActiveTab("overview");
		setIsLoadingHistory(true);
		fetch(`/api/products/${encodeURIComponent(product.id)}`)
			.then((r) => r.json())
			.then((res) => {
				if (res.success && res.data) {
					setSalesHistory(res.data.salesHistory || []);
					setPurchaseHistory(res.data.purchaseHistory || []);
					setHistorySummary(res.data.historySummary || null);
				}
			})
			.catch((err) => console.error("Failed to fetch product history:", err))
			.finally(() => setIsLoadingHistory(false));
	}, [isOpen, product?.id]);

	if (!product) return null;

	const branchIcons = {
		main: <Store className="size-3.5 text-emerald-600" />,
		"branch-2": <Building2 className="size-3.5 text-sky-600" />,
		"branch-3": <MapPin className="size-3.5 text-amber-600" />,
	};

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
				<DialogHeader>
					<div className="flex items-start gap-4 pb-1">
						{/* Product Image Thumbnail */}
						<div className="size-16 rounded-xl border bg-muted/30 p-1.5 shrink-0 flex items-center justify-center overflow-hidden shadow-xs">
							<Image
								src={product.imageUrl || "/logo.png"}
								alt={product.name}
								width={64}
								height={64}
								className="size-full object-contain"
							/>
						</div>

						<div className="flex-1 min-w-0 space-y-1">
							<div className="flex flex-wrap items-center gap-1.5">
								<span className="font-mono text-xs text-muted-foreground px-2 py-0.5 rounded bg-muted">
									{product.sku}
								</span>
								<Badge
									variant="outline"
									className={`text-xs ${
										product.status === "In Stock"
											? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
											: product.status === "Low Stock"
											? "bg-amber-500/10 text-amber-600 border-amber-500/20"
											: "bg-rose-500/10 text-rose-600 border-rose-500/20"
									}`}
								>
									{product.status}
								</Badge>
								{product.type && (
									<Badge variant="outline" className="text-xs bg-muted text-muted-foreground">
										{product.type}
									</Badge>
								)}
							</div>
							<DialogTitle className="text-base font-bold font-heading text-foreground leading-snug line-clamp-2">
								{product.name}
							</DialogTitle>
							<DialogDescription className="text-xs text-muted-foreground">
								Specs, branch stock, party-wise sales history &amp; vendor purchase rates
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				{/* Tab Switcher */}
				<div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-muted/50 border">
					<button
						type="button"
						onClick={() => setActiveTab("overview")}
						className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
							activeTab === "overview"
								? "bg-background text-foreground shadow-2xs border"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						<Package className="size-3.5" />
						Overview &amp; Stock
					</button>
					<button
						type="button"
						onClick={() => setActiveTab("sales")}
						className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
							activeTab === "sales"
								? "bg-background text-emerald-700 dark:text-emerald-400 shadow-2xs border border-emerald-500/30"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						<TrendingUp className="size-3.5" />
						Sales ({historySummary?.salesCount ?? salesHistory.length})
					</button>
					<button
						type="button"
						onClick={() => setActiveTab("purchases")}
						className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
							activeTab === "purchases"
								? "bg-background text-blue-700 dark:text-blue-400 shadow-2xs border border-blue-500/30"
								: "text-muted-foreground hover:text-foreground"
						}`}
					>
						<ShoppingCart className="size-3.5" />
						Purchases ({historySummary?.purchasesCount ?? purchaseHistory.length})
					</button>
				</div>

				{/* TAB 1: OVERVIEW */}
				{activeTab === "overview" && (
					<div className="space-y-4 py-1 text-sm">
						<div className="grid grid-cols-2 gap-2.5 text-xs">
							<div className="p-3 rounded-lg border bg-card space-y-1">
								<span className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
									<Bike className="size-3.5" /> Bike Model
								</span>
								<p className="font-semibold text-foreground text-sm">{product.bikeModel}</p>
							</div>

							<div className="p-3 rounded-lg border bg-card space-y-1">
								<span className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
									<Tag className="size-3.5" /> Category
								</span>
								<p className="font-semibold text-foreground text-sm">{product.category}</p>
							</div>

							<div className="p-3 rounded-lg border bg-card space-y-1">
								<span className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
									<DollarSign className="size-3.5" /> Counter Sale Price
								</span>
								<p className="font-bold text-foreground text-sm font-mono">
									Rs. {product.price.toLocaleString()}
								</p>
								<span className="text-[10px] text-muted-foreground">Cost: Rs. {product.costPrice}</span>
							</div>

							<div className="p-3 rounded-lg border bg-card space-y-1">
								<span className="text-muted-foreground flex items-center gap-1.5 text-[11px]">
									<Layers className="size-3.5" /> Total Quantity
								</span>
								<p className="font-bold text-foreground text-sm font-mono">
									{product.totalStock} {product.unit}
								</p>
								<span className="text-[10px] text-muted-foreground">Threshold: {product.lowStockThreshold}</span>
							</div>
						</div>

						<div className="space-y-2 pt-1">
							<p className="text-xs font-semibold text-foreground flex items-center gap-1.5">
								<Store className="size-3.5 text-primary" /> Branch Stock Availability
							</p>
							<div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
								{product.branches.map((b) => (
									<div key={b.branchId} className="p-2.5 rounded-lg border bg-muted/40 flex flex-col justify-between">
										<div className="flex items-center gap-1.5">
											{branchIcons[b.branchId]}
											<span className="text-[11px] font-medium text-foreground truncate">
												{b.branchName.split(" ")[0]} {b.branchName.split(" ")[1]}
											</span>
										</div>
										<p className="text-sm font-bold font-mono text-foreground mt-1">
											{b.stock} <span className="text-[11px] font-normal text-muted-foreground">{product.unit}</span>
										</p>
									</div>
								))}
							</div>
						</div>
					</div>
				)}

				{/* TAB 2: PARTY-WISE SALES HISTORY */}
				{activeTab === "sales" && (
					<div className="space-y-3 py-1">
						{isLoadingHistory ? (
							<div className="py-12 text-center text-xs text-muted-foreground">
								<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
								Loading party-wise sales history...
							</div>
						) : (
							<>
								<div className="grid grid-cols-3 gap-2 text-xs">
									<div className="p-2.5 rounded-lg border bg-emerald-500/5">
										<span className="text-[10px] text-muted-foreground uppercase font-bold">Total Sold Qty</span>
										<div className="text-sm font-mono font-black text-emerald-700 dark:text-emerald-400">
											{historySummary?.totalSoldQty ?? 0} {product.unit}
										</div>
									</div>
									<div className="p-2.5 rounded-lg border bg-amber-500/5">
										<span className="text-[10px] text-muted-foreground uppercase font-bold">Free Bonus Given</span>
										<div className="text-sm font-mono font-black text-amber-700 dark:text-amber-400">
											+{historySummary?.totalSoldFreeQty ?? 0} {product.unit}
										</div>
									</div>
									<div className="p-2.5 rounded-lg border bg-card">
										<span className="text-[10px] text-muted-foreground uppercase font-bold">Total Sales Value</span>
										<div className="text-sm font-mono font-black text-foreground">
											Rs. {(historySummary?.totalSalesAmount ?? 0).toLocaleString()}
										</div>
									</div>
								</div>

								<div className="rounded-xl border overflow-hidden max-h-72 overflow-y-auto">
									<table className="w-full text-xs text-left">
										<thead className="bg-muted/50 text-muted-foreground font-semibold border-b sticky top-0">
											<tr>
												<th className="py-2 px-2.5">Date</th>
												<th className="py-2 px-2.5">Inv #</th>
												<th className="py-2 px-2.5">Party / Customer</th>
												<th className="py-2 px-2 text-center">Qty</th>
												<th className="py-2 px-2 text-right">Rate</th>
												<th className="py-2 px-2.5 text-right">Total</th>
											</tr>
										</thead>
										<tbody className="divide-y">
											{salesHistory.length === 0 ? (
												<tr>
													<td colSpan={6} className="py-8 text-center text-muted-foreground">
														No sales recorded for this product yet.
													</td>
												</tr>
											) : (
												salesHistory.map((row) => (
													<tr key={row.id} className="hover:bg-muted/20">
														<td className="py-2 px-2.5 text-muted-foreground whitespace-nowrap">
															{new Date(row.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
														</td>
														<td className="py-2 px-2.5 font-mono font-bold text-primary">
															{row.invoiceNumber}
														</td>
														<td className="py-2 px-2.5 font-medium">
															{row.customerName}
														</td>
														<td className="py-2 px-2 text-center font-mono font-bold">
															{row.quantity}
															{row.freeQuantity > 0 && (
																<span className="text-emerald-600 text-[10px] ml-0.5">(+{row.freeQuantity})</span>
															)}
														</td>
														<td className="py-2 px-2 text-right font-mono">
															Rs. {row.unitRate.toLocaleString()}
														</td>
														<td className="py-2 px-2.5 text-right font-mono font-bold">
															Rs. {row.lineTotal.toLocaleString()}
														</td>
													</tr>
												))
											)}
										</tbody>
									</table>
								</div>
							</>
						)}
					</div>
				)}

				{/* TAB 3: VENDOR PURCHASE HISTORY */}
				{activeTab === "purchases" && (
					<div className="space-y-3 py-1">
						{isLoadingHistory ? (
							<div className="py-12 text-center text-xs text-muted-foreground">
								<Loader2 className="size-5 animate-spin mx-auto mb-2 text-primary" />
								Loading vendor purchase history...
							</div>
						) : (
							<>
								<div className="grid grid-cols-3 gap-2 text-xs">
									<div className="p-2.5 rounded-lg border bg-blue-500/5">
										<span className="text-[10px] text-muted-foreground uppercase font-bold">Total Purchased</span>
										<div className="text-sm font-mono font-black text-blue-700 dark:text-blue-400">
											{historySummary?.totalPurchasedQty ?? 0} {product.unit}
											{(historySummary?.totalPurchasedFreeQty ?? 0) > 0 && (
												<span className="text-xs ml-1">(+{historySummary?.totalPurchasedFreeQty} Free)</span>
											)}
										</div>
									</div>
									<div className="p-2.5 rounded-lg border bg-card">
										<span className="text-[10px] text-muted-foreground uppercase font-bold">Latest Cost Rate</span>
										<div className="text-sm font-mono font-black text-foreground">
											Rs. {(purchaseHistory[0]?.purchaseRate ?? product.costPrice).toLocaleString()}
										</div>
									</div>
									<div className="p-2.5 rounded-lg border bg-card">
										<span className="text-[10px] text-muted-foreground uppercase font-bold">Total Purchase Cost</span>
										<div className="text-sm font-mono font-black text-foreground">
											Rs. {(historySummary?.totalPurchaseAmount ?? 0).toLocaleString()}
										</div>
									</div>
								</div>

								<div className="rounded-xl border overflow-hidden max-h-72 overflow-y-auto">
									<table className="w-full text-xs text-left">
										<thead className="bg-muted/50 text-muted-foreground font-semibold border-b sticky top-0">
											<tr>
												<th className="py-2 px-2.5">Date</th>
												<th className="py-2 px-2.5">Bill #</th>
												<th className="py-2 px-2.5">Vendor / Party</th>
												<th className="py-2 px-2 text-center">Qty</th>
												<th className="py-2 px-2 text-right">Purchase Rate</th>
												<th className="py-2 px-2.5 text-right">Total</th>
											</tr>
										</thead>
										<tbody className="divide-y">
											{purchaseHistory.length === 0 ? (
												<tr>
													<td colSpan={6} className="py-8 text-center text-muted-foreground">
														No purchases recorded for this product yet.
													</td>
												</tr>
											) : (
												purchaseHistory.map((row) => (
													<tr key={row.id} className="hover:bg-muted/20">
														<td className="py-2 px-2.5 text-muted-foreground whitespace-nowrap">
															{new Date(row.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}
														</td>
														<td className="py-2 px-2.5 font-mono font-bold text-primary">
															{row.invoiceNumber}
														</td>
														<td className="py-2 px-2.5 font-medium">
															{row.vendorName}
														</td>
														<td className="py-2 px-2 text-center font-mono font-bold">
															{row.quantity}
															{row.freeQuantity > 0 && (
																<span className="text-emerald-600 text-[10px] ml-0.5">(+{row.freeQuantity})</span>
															)}
														</td>
														<td className="py-2 px-2 text-right font-mono font-bold text-blue-700 dark:text-blue-400">
															Rs. {row.purchaseRate.toLocaleString()}
														</td>
														<td className="py-2 px-2.5 text-right font-mono font-bold">
															Rs. {row.lineTotal.toLocaleString()}
														</td>
													</tr>
												))
											)}
										</tbody>
									</table>
								</div>
							</>
						)}
					</div>
				)}

				<DialogFooter className="gap-2 sm:gap-0 pt-2 border-t flex items-center justify-between">
					<Link href={`/dashboard/products/edit/${product.id}`} onClick={onClose}>
						<Button size="sm" variant="outline" className="gap-1.5 cursor-pointer">
							<PencilLine className="size-3.5" />
							Edit Product
						</Button>
					</Link>
					<DialogClose render={<Button size="sm" variant="default" className="cursor-pointer">Close</Button>} />
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
