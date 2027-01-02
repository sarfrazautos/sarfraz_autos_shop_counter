"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Building2, BookOpen, Edit2, Trash2 } from "lucide-react";
import type { VendorProfile } from "./types";

interface VendorTableProps {
	vendors: VendorProfile[];
	isLoading: boolean;
	onEdit: (vendor: VendorProfile) => void;
	onViewLedger: (vendor: VendorProfile) => void;
	onDelete: (vendor: VendorProfile) => void;
}

export function VendorTable({ vendors, isLoading, onEdit, onViewLedger, onDelete }: VendorTableProps) {
	if (isLoading) {
		return (
			<div role="status" aria-label="Loading vendors" className="space-y-3 p-4">
				{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-12" />)}
			</div>
		);
	}

	if (!vendors.length) {
		return (
			<div className="flex flex-col items-center gap-3 py-14">
				<Building2 className="size-7 text-muted-foreground" />
				<p className="font-medium">No vendors found</p>
			</div>
		);
	}

	return (
		<Table>
			<TableHeader className="bg-muted/50">
				<TableRow className="[&_th]:h-11 [&_th]:px-4 [&_th]:text-xs [&_th]:text-muted-foreground">
					<TableHead>Vendor</TableHead>
					<TableHead>Contact</TableHead>
					<TableHead>City</TableHead>
					<TableHead className="text-right">Balance (Rs.)</TableHead>
					<TableHead className="text-center">Status</TableHead>
					<TableHead className="text-right">Actions</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{vendors.map(vendor => (
					<TableRow key={vendor.id} className="[&_td]:px-4 [&_td]:py-3.5">
						<TableCell className="min-w-48 max-w-sm whitespace-normal">
							<div className="flex items-center gap-3">
								<span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted font-semibold">
									{vendor.name.charAt(0).toUpperCase()}
								</span>
								<div className="min-w-0 wrap-anywhere">
									<p className="font-semibold">{vendor.name}</p>
									<p className="mt-0.5 font-mono text-xs text-muted-foreground">{vendor.id}</p>
								</div>
							</div>
						</TableCell>
						<TableCell>
							{vendor.contactPerson && <p className="max-w-52 whitespace-normal wrap-anywhere">{vendor.contactPerson}</p>}
							<p className={vendor.contactPerson ? "mt-0.5 text-xs text-muted-foreground" : ""}>{vendor.phone || <>&mdash;</>}</p>
						</TableCell>
						<TableCell>{vendor.city || <>&mdash;</>}</TableCell>
						<TableCell className="text-right font-semibold tabular-nums">
							{vendor.currentBalance.toLocaleString()}
							<p className="mt-0.5 text-xs font-normal text-muted-foreground">
								{vendor.currentBalance > 0 ? "Payable" : vendor.currentBalance < 0 ? "Advance" : "Settled"}
							</p>
						</TableCell>
						<TableCell className="text-center">
							<Badge variant="secondary" className={vendor.status === "Active" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : ""}>
								<span className="size-1.5 rounded-full bg-current" />{vendor.status}
							</Badge>
						</TableCell>
						<TableCell>
							<div className="flex items-center justify-end gap-1">
								<Button variant="outline" size="sm" onClick={() => onViewLedger(vendor)}><BookOpen />Ledger</Button>
								<Button variant="ghost" size="icon-sm" onClick={() => onEdit(vendor)} title="Edit vendor" aria-label={`Edit ${vendor.name}`}><Edit2 /></Button>
								<Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={() => onDelete(vendor)} title="Delete vendor" aria-label={`Delete ${vendor.name}`}><Trash2 /></Button>
							</div>
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}
