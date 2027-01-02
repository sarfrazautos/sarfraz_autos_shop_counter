"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ShoppingCart, Eye, Edit2, Trash2, FileDown } from "lucide-react";
import type { PurchaseRecord } from "./types";
import { downloadPurchaseBillPdf } from "@/lib/bill-pdf";

interface PurchaseTableProps {
	purchases: PurchaseRecord[];
	isLoading: boolean;
	onViewDetails: (purchase: PurchaseRecord) => void;
	onDeletePurchase?: (purchase: PurchaseRecord) => void;
}

export function PaymentBadge({ status }: { status: string }) {
	const color = status === "Paid"
		? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
		: status === "Partial" ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "";
	return <Badge variant="secondary" className={color}><span className="size-1.5 rounded-full bg-current" />{status}</Badge>;
}

export function PurchaseTable({ purchases, isLoading, onViewDetails, onDeletePurchase }: PurchaseTableProps) {
	if (isLoading) {
		return (
			<div role="status" aria-label="Loading bills" className="space-y-3 p-4">
				{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12" />)}
			</div>
		);
	}
	if (!purchases.length) {
		return (
			<div className="flex flex-col items-center gap-3 py-14">
				<ShoppingCart className="size-7 text-muted-foreground" />
				<p className="text-sm font-medium">No purchase bills found</p>
			</div>
		);
	}
	return (
		<Table className="tabular-nums">
			<TableHeader className="bg-muted/50">
				<TableRow className="[&_th]:h-11 [&_th]:px-4 [&_th]:text-xs [&_th]:text-muted-foreground">
					<TableHead>Invoice</TableHead>
					<TableHead>Vendor</TableHead>
					<TableHead>Date / branch</TableHead>
					<TableHead className="text-right">Received</TableHead>
					<TableHead className="text-right">Total (Rs.)</TableHead>
					<TableHead className="text-center">Status</TableHead>
					<TableHead className="text-right">Actions</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{purchases.map(p => {
					const lines = p.items?.length || 0;
					const units = p.items?.reduce((sum, item) => sum + item.quantity + (item.freeQuantity || 0), 0) || 0;
					return (
						<TableRow key={p.id} className="[&_td]:px-4 [&_td]:py-3.5">
							<TableCell className="min-w-36 max-w-52 whitespace-normal wrap-anywhere">
								<button type="button" onClick={() => onViewDetails(p)} className="cursor-pointer text-left font-semibold hover:underline">{p.invoiceNumber}</button>
								<p className="mt-0.5 font-mono text-xs text-muted-foreground">{p.id}</p>
							</TableCell>
							<TableCell className="min-w-40 max-w-64 whitespace-normal wrap-anywhere">
								<p className="font-medium">{p.vendorName}</p>
								<p className="mt-0.5 font-mono text-xs text-muted-foreground">{p.vendorId}</p>
							</TableCell>
							<TableCell>
								{new Date(p.purchaseDate).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
								<p className="mt-0.5 text-xs text-muted-foreground">{p.branchShortName || p.branchId}</p>
							</TableCell>
							<TableCell className="text-right">
								{units.toLocaleString()} pcs
								<p className="mt-0.5 text-xs text-muted-foreground">{lines} {lines === 1 ? "line" : "lines"}</p>
							</TableCell>
							<TableCell className="text-right">
								<p className="font-semibold">{p.totalAmount.toLocaleString()}</p>
								{p.balanceDue > 0 && <p className="mt-0.5 text-xs text-muted-foreground">Due {p.balanceDue.toLocaleString()}</p>}
							</TableCell>
							<TableCell className="text-center"><PaymentBadge status={p.paymentStatus} /></TableCell>
							<TableCell>
								<div className="flex items-center justify-end gap-1">
									<Button variant="outline" size="sm" onClick={() => onViewDetails(p)}><Eye />View bill</Button>
									<Button variant="ghost" size="icon-sm" title="Download bill PDF" aria-label={`Download bill ${p.invoiceNumber}`} onClick={() => downloadPurchaseBillPdf(p)}><FileDown /></Button>
									<Button variant="ghost" size="icon-sm" title="Edit bill" aria-label={`Edit bill ${p.invoiceNumber}`}
										render={<Link href={`/dashboard/purchases/edit/${encodeURIComponent(p.id)}`} />}><Edit2 /></Button>
									{onDeletePurchase && <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive"
										title="Delete bill and reverse stock" aria-label={`Delete bill ${p.invoiceNumber}`} onClick={() => onDeletePurchase(p)}><Trash2 /></Button>}
								</div>
							</TableCell>
						</TableRow>
					);
				})}
			</TableBody>
		</Table>
	);
}
