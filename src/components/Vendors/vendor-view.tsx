"use client";
import { correctionFetch } from "@/lib/api/correction";

import React, { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
	Building2,
	Plus,
	Search,
	Wallet,
	Users,
	Receipt,
	RefreshCw,
} from "lucide-react";
import { VendorTable } from "./vendor-table";
import { VendorModal } from "./vendor-modal";
import { ReportPager } from "@/components/report-pager"
import { useVendorList } from "./use-vendor-statement"
import { VendorLedgerModal } from "./vendor-ledger-modal";
import { VendorDeleteDialog } from "./vendor-delete-dialog";
import type { VendorProfile } from "./types";
import Link from "next/link";

export function VendorView() {
	const [page, setPage] = useState(1)
	const [term, setTerm] = useState("")
	const list = useVendorList(term, page)
	const { vendors = [], totalPayable = 0 } = list.data ?? {}
	const isLoading = list.isLoading
	const [searchQuery, setSearchQuery] = useState("");

	// Modals
	const [isModalOpen, setIsModalOpen] = useState(false);
	const [vendorToEdit, setVendorToEdit] = useState<VendorProfile | null>(null);

	const [isLedgerOpen, setIsLedgerOpen] = useState(false);
	const [selectedVendorForLedger, setSelectedVendorForLedger] = useState<VendorProfile | null>(null);

	const [vendorToDelete, setVendorToDelete] = useState<VendorProfile | null>(null);
	const [isDeleting, setIsDeleting] = useState(false);
	const [deleteError, setDeleteError] = useState<string | null>(null);

	const fetchVendors = () => list.refetch()
	useEffect(() => {
		const timer = setTimeout(() => {
			setTerm(searchQuery)
			setPage(1)
		}, 300)
		return () => clearTimeout(timer)
	}, [searchQuery])

	const handleSaveVendor = async (vendorData: Partial<VendorProfile>) => {
		if (vendorToEdit) {
			const res = await correctionFetch(`/api/vendors/${vendorToEdit.id}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(vendorData),
			});
			if (!res.ok) throw new Error("Failed to update vendor");
		} else {
			const res = await fetch(`/api/vendors`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(vendorData),
			});
			if (!res.ok) throw new Error("Failed to create vendor");
		}
		fetchVendors();
	};

	const handleConfirmDelete = async () => {
		if (!vendorToDelete) return;
		setIsDeleting(true);
		setDeleteError(null);
		try {
			const res = await correctionFetch(`/api/vendors/${vendorToDelete.id}`, {
				method: "DELETE",
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) {
				throw new Error(data.error || "Failed to delete vendor");
			}
			setVendorToDelete(null);
			await fetchVendors();
		} catch (err: any) {
			setDeleteError(err.message || "Failed to delete vendor");
		} finally {
			setIsDeleting(false);
		}
	};

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><Building2 className="size-6" /></div>
					<h1 className="text-2xl font-semibold tracking-tight">Vendors</h1>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button variant="outline" render={<Link href="/dashboard/purchases/new" />}><Receipt />New purchase bill</Button>
					<Button onClick={() => { setVendorToEdit(null); setIsModalOpen(true); }}><Plus />Add vendor</Button>
				</div>
			</header>

			<Card className="grid grid-cols-[2fr_3fr] gap-px bg-border py-0 @4xl:grid-cols-[1fr_1.4fr_2.2fr]">
				<div className="bg-card px-5 py-4">
					<p className="flex items-center gap-2 text-sm text-muted-foreground"><Users className="size-4 shrink-0" />{term.trim() ? "Matching vendors" : "Total vendors"}</p>
					{isLoading ? <Skeleton className="mt-1.5 h-7 w-12" /> :
						<p className="mt-1.5 text-xl font-semibold tabular-nums">{list.data?.pagination.totalCount ?? <>&mdash;</>}</p>}
				</div>
				<div className="min-w-0 bg-card px-5 py-4">
					<p className="flex items-center gap-2 text-sm text-muted-foreground"><Wallet className="size-4 shrink-0" />{term.trim() ? "Payable for matches" : "Total payable"}</p>
					{isLoading ? <Skeleton className="mt-1.5 h-7 w-28 max-w-full" /> :
						<p className="mt-1.5 text-xl font-semibold tracking-tight tabular-nums wrap-anywhere">
							{list.data ? <><span className="text-sm font-medium text-muted-foreground">Rs. </span>{totalPayable.toLocaleString()}</> : <>&mdash;</>}
						</p>}
				</div>
				<div className="col-span-2 flex min-w-0 items-center gap-2 bg-card p-4 @4xl:col-span-1">
					<div className="relative min-w-0 flex-1">
						<Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
						<Input type="search" aria-label="Search vendors" placeholder="Name, contact, phone or city" className="h-9 pl-9"
							value={searchQuery} onChange={e => setSearchQuery(e.target.value)} />
					</div>
					<Button variant="outline" className="h-9" aria-label="Refresh vendors" onClick={fetchVendors} disabled={list.isFetching}>
						<RefreshCw className={list.isFetching ? "animate-spin" : ""} /><span className="hidden @md:inline">Refresh</span>
					</Button>
				</div>
			</Card>

			<Card className="min-w-0 gap-0 py-0">
				{list.isError ? <p role="alert" className="py-12 text-center">Unable to load vendors. Try refreshing.</p> :
				<VendorTable
					vendors={vendors}
					isLoading={isLoading}
					onEdit={(v) => {
						setVendorToEdit(v);
						setIsModalOpen(true);
					}}
					onViewLedger={(v) => {
						setSelectedVendorForLedger(v);
						setIsLedgerOpen(true);
					}}
					onDelete={(v) => {
						setDeleteError(null);
						setVendorToDelete(v);
					}}
				/>}
				<ReportPager label="Vendors" info={list.data?.pagination} onChange={setPage} />
			</Card>

			{/* Delete Vendor Confirmation Dialog */}
			<VendorDeleteDialog
				vendor={vendorToDelete}
				isDeleting={isDeleting}
				errorMessage={deleteError}
				onClose={() => {
					setVendorToDelete(null);
					setDeleteError(null);
				}}
				onConfirmDelete={handleConfirmDelete}
			/>

			{/* Add / Edit Vendor Modal */}
			<VendorModal
				isOpen={isModalOpen}
				onClose={() => {
					setIsModalOpen(false);
					setVendorToEdit(null);
				}}
				onSave={handleSaveVendor}
				vendorToEdit={vendorToEdit}
			/>

			{/* Vendor Khata Ledger Modal */}
			<VendorLedgerModal key={isLedgerOpen ? selectedVendorForLedger?.id : "closed"}
				vendor={selectedVendorForLedger}
				isOpen={isLedgerOpen}
				onClose={() => {
					setIsLedgerOpen(false);
					setSelectedVendorForLedger(null);
				}}
				onPaymentRecorded={() => {
					void fetchVendors();
				}}
			/>
		</div>
	);
}
