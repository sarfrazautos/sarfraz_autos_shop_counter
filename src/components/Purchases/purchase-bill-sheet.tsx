"use client";

import React from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
	ShoppingCart,
	X,
	Zap,
	Gift,
	Paperclip,
	ExternalLink,
} from "lucide-react";
import type { PurchaseRecord } from "./types";

interface PurchaseBillSheetProps {
	purchase: PurchaseRecord | null;
	onClose: () => void;
}

export function PurchaseBillSheet({ purchase, onClose }: PurchaseBillSheetProps) {
	if (!purchase) return null;

	return (
		<div
			className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
			onClick={onClose}
		>
			<div
				className="bg-card border rounded-2xl max-w-2xl w-full max-h-[88vh] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95"
				onClick={(e) => e.stopPropagation()}
			>
				{/* Header */}
				<div className="p-4 border-b flex items-center justify-between bg-muted/30">
					<div className="flex items-center gap-3">
						<div className="size-9 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
							<ShoppingCart className="size-4" />
						</div>
						<div>
							<div className="flex items-center gap-2">
								<h3 className="font-heading font-bold text-sm text-foreground">
									Purchase Bill #{purchase.invoiceNumber}
								</h3>
								<Badge
									variant="outline"
									className="text-[10px] font-mono"
								>
									{purchase.paymentStatus}
								</Badge>
							</div>
							<p className="text-xs text-muted-foreground">
								{purchase.vendorName} •{" "}
								{new Date(purchase.purchaseDate).toLocaleDateString("en-GB", {
									day: "2-digit",
									month: "short",
									year: "numeric",
								})}{" "}
								• {purchase.branchShortName || purchase.branchId}
							</p>
						</div>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="size-7 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center cursor-pointer"
					>
						<X className="size-4" />
					</button>
				</div>

				{/* Items Table */}
				<div className="p-4 flex-1 overflow-y-auto space-y-4">
					<div className="rounded-xl border overflow-hidden">
						<table className="w-full text-xs text-left">
							<thead className="bg-muted/40 text-muted-foreground font-semibold border-b">
								<tr>
									<th className="py-2 px-3">#</th>
									<th className="py-2 px-3">Product Name & SKU</th>
									<th className="py-2 px-3 text-right">Cost Rate</th>
									<th className="py-2 px-3 text-center">Billed Qty</th>
									<th className="py-2 px-3 text-center">Free Bonus</th>
									<th className="py-2 px-3 text-right">Line Total</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-border">
								{(purchase.items || []).map((it, idx) => (
									<tr key={idx} className="hover:bg-muted/20">
										<td className="py-2 px-3 font-mono text-muted-foreground text-center">
											{idx + 1}
										</td>
										<td className="py-2 px-3">
											<span className="font-semibold text-foreground block">
												{it.productName}
											</span>
											<div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
												<span className="text-[10px] font-mono text-muted-foreground">
													{it.sku} • {it.bikeModel}
												</span>
												{it.isNetScheme && (
													<Badge className="text-[9px] py-0 px-1 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 flex items-center gap-0.5 font-bold">
														<Zap className="size-2 text-amber-500 fill-amber-500" />
														Net Scheme
													</Badge>
												)}
												{it.freeQuantity > 0 && (
													<Badge className="text-[9px] py-0 px-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-0.5 font-bold">
														<Gift className="size-2 text-emerald-600" />
														+{it.freeQuantity} Free
													</Badge>
												)}
											</div>
										</td>
										<td className="py-2 px-3 text-right font-mono font-semibold">
											Rs. {it.purchaseRate.toLocaleString()}
										</td>
										<td className="py-2 px-3 text-center font-mono font-bold">
											{it.quantity}
										</td>
										<td className="py-2 px-3 text-center font-mono text-emerald-600 font-bold">
											{it.freeQuantity > 0 ? `+${it.freeQuantity}` : "—"}
										</td>
										<td className="py-2 px-3 text-right font-mono font-bold text-foreground">
											Rs. {it.lineTotal.toLocaleString()}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>

					{purchase.remarks && (
						<div className="p-3 rounded-xl bg-muted/30 border text-xs text-muted-foreground space-y-1">
							<strong className="text-foreground">Remarks:</strong>
							<p>{purchase.remarks}</p>
						</div>
					)}

					{purchase.billAttachmentUrl && (
						<div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-between text-xs">
							<div className="flex items-center gap-2 text-sky-700 dark:text-sky-300 font-semibold">
								<Paperclip className="size-3.5" />
								<span>Vendor Original Paper Bill / Slip Attached</span>
							</div>
							<a
								href={purchase.billAttachmentUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex items-center gap-1 text-primary hover:underline font-bold"
							>
								<span>View Attachment</span>
								<ExternalLink className="size-3" />
							</a>
						</div>
					)}
				</div>

				{/* Footer */}
				<div className="p-4 border-t bg-muted/20 flex items-center justify-between flex-wrap gap-3 text-xs">
					{(purchase.discountAmount ?? 0) > 0 && (
						<div>
							<span className="text-muted-foreground block text-[11px]">Discount:</span>
							<strong className="font-mono font-bold text-emerald-600 text-sm">
								-Rs. {(purchase.discountAmount ?? 0).toLocaleString()}
							</strong>
						</div>
					)}
					<div>
						<span className="text-muted-foreground block text-[11px]">Total Bill Amount:</span>
						<strong className="font-mono font-black text-foreground text-sm">
							Rs. {purchase.totalAmount.toLocaleString()}
						</strong>
					</div>
					<div>
						<span className="text-muted-foreground block text-[11px]">Amount Paid:</span>
						<strong className="font-mono font-bold text-emerald-600 text-sm">
							Rs. {purchase.paidAmount.toLocaleString()}
						</strong>
					</div>
					<div>
						<span className="text-muted-foreground block text-[11px]">Balance Due (Khata):</span>
						<strong className="font-mono font-bold text-rose-600 text-sm">
							Rs. {purchase.balanceDue.toLocaleString()}
						</strong>
					</div>

					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={onClose}
						className="h-8 text-xs cursor-pointer"
					>
						Close
					</Button>
				</div>
			</div>
		</div>
	);
}
