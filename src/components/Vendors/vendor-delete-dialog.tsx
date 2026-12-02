"use client";

import React from "react";
import {
	AlertDialog,
	AlertDialogContent,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Loader2, Trash2 } from "lucide-react";
import type { VendorProfile } from "./types";

interface VendorDeleteDialogProps {
	vendor: VendorProfile | null;
	isDeleting: boolean;
	errorMessage?: string | null;
	onClose: () => void;
	onConfirmDelete: () => void;
}

export function VendorDeleteDialog({
	vendor,
	isDeleting,
	errorMessage,
	onClose,
	onConfirmDelete,
}: VendorDeleteDialogProps) {
	return (
		<AlertDialog
			open={Boolean(vendor)}
			onOpenChange={(open) => {
				if (!open && !isDeleting) {
					onClose();
				}
			}}
		>
			<AlertDialogContent>
				<AlertDialogHeader>
					<div className="mx-auto sm:mx-0 size-10 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-600 mb-1">
						<AlertTriangle className="size-5" />
					</div>
					<AlertDialogTitle>Delete Vendor?</AlertDialogTitle>
					<AlertDialogDescription>
						Are you sure you want to permanently delete{" "}
						<span className="font-semibold text-foreground">{vendor?.name}</span>
						{vendor?.city ? ` (${vendor.city})` : ""}? This will remove the supplier from your
						directory, purchase dropdowns, and balance sheet.
					</AlertDialogDescription>
				</AlertDialogHeader>

				{vendor && vendor.currentBalance > 0 && (
					<div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
						<strong>Note:</strong> This vendor currently has an outstanding payable balance of{" "}
						<span className="font-mono font-bold">
							Rs. {vendor.currentBalance.toLocaleString()}
						</span>
						.
					</div>
				)}

				{errorMessage && (
					<div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">
						{errorMessage}
					</div>
				)}

				<AlertDialogFooter>
					<AlertDialogCancel disabled={isDeleting} onClick={onClose}>
						Cancel
					</AlertDialogCancel>
					<Button
						type="button"
						variant="destructive"
						disabled={isDeleting}
						onClick={onConfirmDelete}
						className="gap-1.5 cursor-pointer"
					>
						{isDeleting ? (
							<>
								<Loader2 className="size-3.5 animate-spin" />
								Deleting...
							</>
						) : (
							<>
								<Trash2 className="size-3.5" />
								Confirm Delete
							</>
						)}
					</Button>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
