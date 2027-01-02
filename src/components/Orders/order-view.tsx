"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Search,
	ReceiptText,
	Loader2,
	AlertTriangle,
	X,
	TrendingUp,
	RefreshCw,
} from "lucide-react";
import { queryKeys } from "@/lib/query-keys";
import {
	fetchOrders,
	updateOrderStatus,
	cancelOrder,
} from "@/lib/api/orders/orders-api";
import { type OrderRecord, type OrderStatus } from "./types";
import { OrderStatsCards } from "./order-stats";
import { OrderTable } from "./order-table";
import { InvoiceSheet } from "./invoice-sheet";
import { OrderEditDialog } from "./order-edit-dialog";

export function OrderView() {
	const queryClient = useQueryClient();

	const [selectedType, setSelectedType] = useState<string>("all");
	const [selectedStatus, setSelectedStatus] = useState<string>("all");
	const [selectedBranch, setSelectedBranch] = useState<string>("all");
	const [searchInput, setSearchInput] = useState("");
	const [activeSearch, setActiveSearch] = useState("");
	const [currentPage, setCurrentPage] = useState(1);
	const [selectedInvoiceOrder, setSelectedInvoiceOrder] = useState<OrderRecord | null>(null);
	const [isInvoiceOpen, setIsInvoiceOpen] = useState(false);
	const [editTargetOrder, setEditTargetOrder] = useState<OrderRecord | null>(null);
	const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
	const [deleteTargetOrder, setDeleteTargetOrder] = useState<OrderRecord | null>(null);

	const ORDERS_PAGE_SIZE = 12;

	function getPaginationItems(currentPage: number, totalPages: number): (number | "ellipsis")[] {
		if (totalPages <= 7) {
			return Array.from({ length: totalPages }, (_, i) => i + 1);
		}
		if (currentPage <= 4) {
			return [1, 2, 3, 4, 5, "ellipsis", totalPages];
		}
		if (currentPage >= totalPages - 3) {
			return [1, "ellipsis", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
		}
		return [1, "ellipsis", currentPage - 1, currentPage, currentPage + 1, "ellipsis", totalPages];
	}

	const { data: meData } = useQuery({
		queryKey: ["auth", "me"],
		queryFn: async () => {
			const res = await fetch("/api/auth/me");
			return res.json();
		},
		staleTime: 1000 * 60 * 5,
	});
	const sessionUser = meData?.user;
	const isStaff = sessionUser?.userType === "staff";
	const canProcessReturn =
		!isStaff || (Array.isArray(sessionUser?.allowedPages) && sessionUser.allowedPages.includes("sale-returns"));
	const effectiveBranch = isStaff && sessionUser?.branchId ? sessionUser.branchId : selectedBranch;

	const typeTabs = [
		{ id: "all", label: "All orders" },
		{ id: "Wholesale", label: "Wholesale" },
		{ id: "Retail", label: "Retail" },
	];

	// TanStack Query for 12-item paginated orders
	const { data, isLoading, isFetching, isError, error } = useQuery({
		queryKey: queryKeys.orders.list({
			page: currentPage,
			search: activeSearch,
			status: selectedStatus,
			type: selectedType,
			branchId: effectiveBranch,
		}),
		queryFn: () =>
			fetchOrders({
				page: currentPage,
				search: activeSearch,
				status: selectedStatus,
				type: selectedType,
				branchId: effectiveBranch,
			}),
		staleTime: 1000 * 60 * 5,
	});

	const handleSearchSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		setActiveSearch(searchInput.trim());
		setCurrentPage(1);
	};

	const ordersList: OrderRecord[] = data?.data || [];
	const totalPages = data?.pagination?.totalPages || 1;
	const totalCount = data?.pagination?.totalCount || 0;

	// Mutations
	const statusMutation = useMutation({
		mutationFn: ({ id, status, version }: { id: string; status: OrderStatus; version?: string }) =>
			updateOrderStatus(id, status, version),
		onError: error => window.alert(error.message),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.analytics(30) });
		},
	});

	const deleteMutation = useMutation({
		mutationFn: (order: OrderRecord) => cancelOrder(order.id, order.editVersion),
		onError: error => window.alert(error.message),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.bankAccounts.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.couriers.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.cashRegister.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.analytics(30) });
		},
	});

	const handleOpenInvoice = (order: OrderRecord) => {
		setSelectedInvoiceOrder(order);
		setIsInvoiceOpen(true);
	};

	const handleOpenEdit = (order: OrderRecord) => {
		setEditTargetOrder(order);
		setIsEditDialogOpen(true);
	};

	const handleStatusChange = (orderId: string, newStatus: OrderStatus) => {
		statusMutation.mutate({ id: orderId, status: newStatus, version: ordersList.find(o => o.id === orderId)?.editVersion });
	};

	const handleDeleteOrder = (order: OrderRecord) => {
		setDeleteTargetOrder(order);
	};

	const handleConfirmDelete = () => {
		if (deleteTargetOrder) {
			deleteMutation.mutate(deleteTargetOrder);
			setDeleteTargetOrder(null);
		}
	};

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><ReceiptText className="size-6" /></div>
					<h1 className="text-2xl font-semibold tracking-tight">Orders &amp; sales</h1>
				</div>
				<div className="flex items-center gap-2">
					<Button
						type="button"
						variant="outline"
						size="icon"
						aria-label="Refresh orders"
						title="Refresh orders"
						aria-busy={isFetching}
						disabled={isFetching}
						onClick={() => queryClient.invalidateQueries({ queryKey: [...queryKeys.orders.all, "list"] })}
					>
						<RefreshCw className={isFetching ? "motion-safe:animate-spin" : ""} />
					</Button>
					<Button variant="outline" render={<Link href="/dashboard/reports/top-selling" />} nativeButton={false}>
						<TrendingUp />Top selling report
					</Button>
				</div>
			</header>
			<OrderStatsCards loading={!data} totalOrders={totalCount} totalRevenue={data?.pagination.revenue ?? 0} pendingCount={data?.pagination.pending ?? 0} />
			<Card className="min-w-0 gap-0 py-0">
				<div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
					<form onSubmit={handleSearchSubmit} className="flex min-w-0 flex-1 basis-80 items-center gap-2">
						<div className="relative min-w-0 flex-1">
							<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
							<Input aria-label="Search by invoice, customer or phone" placeholder="Invoice, customer or phone"
								value={searchInput} onChange={e => setSearchInput(e.target.value)} className="h-9 px-9" />
							{(searchInput || activeSearch) && (
								<Button type="button" size="icon" variant="ghost" aria-label="Clear search"
									className="absolute top-1/2 right-1 size-7 -translate-y-1/2 text-muted-foreground"
									onClick={() => { setSearchInput(""); setActiveSearch(""); setCurrentPage(1); }}>
									<X />
								</Button>
							)}
						</div>
						<Button type="submit" className="h-9">Search</Button>
					</form>
					<Select value={selectedStatus} onValueChange={v => { if (v) { setSelectedStatus(v); setCurrentPage(1); } }}>
						<SelectTrigger aria-label="Order status" className="h-9! w-full @sm:w-40">
							<SelectValue>{selectedStatus === "all" ? "All statuses" : selectedStatus}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="all">All statuses</SelectItem>
							{["Completed", "Pending", "In-Progress", "Cancelled"].map(status =>
								<SelectItem key={status} value={status}>{status}</SelectItem>
							)}
						</SelectContent>
					</Select>
					<div role="group" aria-label="Order type" className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
						{typeTabs.map(tab => (
							<Button key={tab.id} variant="ghost" size="sm" aria-pressed={selectedType === tab.id}
								className="flex-1 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm"
								onClick={() => { setSelectedType(tab.id); setCurrentPage(1); }}>
								{tab.label}
							</Button>
						))}
					</div>
				</div>
				{isError ? (
					<div className="flex flex-col items-center justify-center py-20 bg-card rounded-xl border border-destructive/20 text-destructive">
						<AlertTriangle className="size-8 mb-2" />
						<p className="text-sm font-semibold">Failed to load orders</p>
						<p className="text-xs text-muted-foreground mt-1">{(error as Error)?.message}</p>
					</div>
				) : (
					<OrderTable
						loadingRows={isLoading ? ORDERS_PAGE_SIZE : 0}
						orders={ordersList}
						onViewInvoice={handleOpenInvoice}
						onEditOrder={isStaff ? undefined : handleOpenEdit}
						onStatusChange={isStaff ? undefined : handleStatusChange}
						onDeleteOrder={isStaff ? undefined : handleDeleteOrder}
						isStaff={isStaff}
						canProcessReturn={canProcessReturn}
					/>
				)}

				{/* 12-Item Server Pagination */}
				{totalPages > 1 && (
					<div className="flex flex-col @4xl:flex-row items-center justify-between gap-3 border-t p-4">
						<p className="text-xs text-muted-foreground font-medium">
							Showing{" "}
							<strong className="text-foreground">
								{(currentPage - 1) * ORDERS_PAGE_SIZE + 1}
							</strong>{" "}
							to <strong className="text-foreground">{Math.min(currentPage * ORDERS_PAGE_SIZE, totalCount)}</strong>{" "}
							of <strong className="text-foreground">{totalCount}</strong> orders
						</p>

						<Pagination className="justify-center sm:justify-end w-auto mx-0">
							<PaginationContent className="flex-wrap justify-center gap-1">
								<PaginationItem>
									<PaginationPrevious
										href="#"
										onClick={(e) => {
											e.preventDefault();
											if (currentPage > 1) setCurrentPage((p) => p - 1);
										}}
										className={currentPage === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
									/>
								</PaginationItem>

								{getPaginationItems(currentPage, totalPages).map((item, idx) => {
									if (item === "ellipsis") {
										return (
											<PaginationItem key={`ellipsis-${idx}`}>
												<PaginationEllipsis />
											</PaginationItem>
										);
									}
									return (
										<PaginationItem key={item}>
											<PaginationLink
												href="#"
												isActive={item === currentPage}
												onClick={(e) => {
													e.preventDefault();
													setCurrentPage(item);
												}}
												className="cursor-pointer size-8 text-xs font-semibold"
											>
												{item}
											</PaginationLink>
										</PaginationItem>
									);
								})}

								<PaginationItem>
									<PaginationNext
										href="#"
										onClick={(e) => {
											e.preventDefault();
											if (currentPage < totalPages) setCurrentPage((p) => p + 1);
										}}
										className={currentPage === totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
									/>
								</PaginationItem>
							</PaginationContent>
						</Pagination>
					</div>
				)}
			</Card>

			{/* Left-Side Sheet Invoice Drawer with Print Button */}
			<InvoiceSheet
				order={selectedInvoiceOrder}
				isOpen={isInvoiceOpen}
				onClose={() => setIsInvoiceOpen(false)}
			/>

			{/* Comprehensive Order Edit Dialog */}
			<OrderEditDialog
				order={editTargetOrder}
				isOpen={isEditDialogOpen}
				onClose={() => {
					setIsEditDialogOpen(false);
					setEditTargetOrder(null);
				}}
				onOrderUpdated={() => {
					queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
					queryClient.invalidateQueries({ queryKey: ["order"] });
					queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
					queryClient.invalidateQueries({ queryKey: queryKeys.ledger.all });
					queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
					queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
				}}
			/>

			{/* shadcn Delete Confirmation Dialog */}
			<AlertDialog
				open={!!deleteTargetOrder}
				onOpenChange={(open) => !open && setDeleteTargetOrder(null)}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-2">
							<AlertTriangle className="size-5" />
						</div>
						<AlertDialogTitle>Are you sure you want to delete this order?</AlertDialogTitle>
						<AlertDialogDescription>
							This will cancel invoice <span className="font-semibold text-foreground">#{deleteTargetOrder?.invoiceNumber}</span> for <span className="font-semibold text-foreground">{deleteTargetOrder?.customerName}</span> (Rs. {(deleteTargetOrder?.netBill ?? deleteTargetOrder?.totalAmount)?.toLocaleString()}) and restore inventory stock to the branch.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel onClick={() => setDeleteTargetOrder(null)} className="cursor-pointer">
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={handleConfirmDelete}
							className="bg-red-600 hover:bg-red-700 text-white font-medium cursor-pointer"
						>
							{deleteMutation.isPending ? (
								<>
									<Loader2 className="size-3.5 animate-spin mr-1.5" />
									Deleting...
								</>
							) : (
								"Yes, Delete Order"
							)}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
