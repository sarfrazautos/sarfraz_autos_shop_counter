"use client";

import { useState } from "react";
import { BulkGroup, GroupSelect, useGroups } from "./product-groups";
import { BRAND_NAME_WITH_BRANCH } from "@/lib/branch-config";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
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
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";
import {
	Search,
	Trash2,
	Plus,
	SlidersHorizontal,
	Package,
	AlertTriangle,
	RotateCcw,
	Loader2,
} from "lucide-react";

import { queryKeys } from "@/lib/query-keys";
import {
	fetchProducts,
	deleteProduct,
	adjustProductStock,
} from "@/lib/api/products/products-api";
import type { ProductItem } from "./types";
import { ProductStatsCards } from "./product-stats";
import { ProductTable } from "./product-table";
import { ProductDetailDialog } from "./product-detail-dialog";
import { QuickStockDialog } from "./quick-stock-dialog";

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

export function ProductsView() {
	const queryClient = useQueryClient();

	const [searchQuery, setSearchQuery] = useState("");
	const selectedBranch = "all" as const;
	const [selectedModel, setSelectedModel] = useState<string>("all");
	const [selectedStatus, setSelectedStatus] = useState<string>("all");
	const [currentPage, setCurrentPage] = useState(1);

	// Multi-select state
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [group,setGroup] = useState("all");
	const groups = useGroups();
	const requestedGroup = groups.data ? group : undefined;

	// Dialog states
	const [viewProduct, setViewProduct] = useState<ProductItem | null>(null);
	const [stockProduct, setStockProduct] = useState<ProductItem | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<ProductItem | null>(null);
	const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);

	const bikeModelFilters = [
		"all",
		"Honda CD70",
		"Honda CG125",
		"Honda CD70 Dream",
		"Suzuki GS150",
		"Yamaha YBR125",
	];

	const statusFilters = [
		{ id: "all", label: "All stock levels" },
		{ id: "In Stock", label: "In Stock" },
		{ id: "Low Stock", label: "Low Stock" },
		{ id: "Out of Stock", label: "Out of Stock" },
	];

	// TanStack Query for 12-item paginated server data with caching
	const { data, isLoading, isError, error } = useQuery({
		queryKey: queryKeys.products.list({
			group: requestedGroup,
			page: currentPage,
			search: searchQuery,
			branchId: selectedBranch,
			bikeModel: selectedModel,
			status: selectedStatus,
		}),
		queryFn: () =>
			fetchProducts({
				group: requestedGroup,
				page: currentPage,
				search: searchQuery,
				branchId: selectedBranch,
				bikeModel: selectedModel,
				status: selectedStatus,
			}),
		staleTime: 1000 * 60 * 5, // 5 minutes fresh in cache
	});

	const products: ProductItem[] = data?.data || [];
	const totalPages = data?.pagination?.totalPages || 1;
	const totalCount = data?.pagination?.totalCount || 0;

	// Delete mutation
	const deleteMutation = useMutation({
		mutationFn: (id: string) => deleteProduct(id),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			setDeleteTarget(null);
		},
	});

	// Stock adjustment mutation
	const stockMutation = useMutation({
		mutationFn: (payload: {
			productId: string;
			branchId: string;
			quantityChange?: number;
			newQuantity?: number;
		}) => adjustProductStock(payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			setStockProduct(null);
		},
	});

	// Handlers
	const handleToggleSelectAll = () => {
		setSelectedIds(previous => {
			const pageIds = products.map(p => p.id);
			const selected = new Set(previous);
			const remove = pageIds.every(id => selected.has(id));
			for (const id of pageIds) {
				if (remove) selected.delete(id);
				else selected.add(id);
			}
			return [...selected];
		});
	};

	const handleToggleSelectOne = (id: string) => {
		setSelectedIds((prev) =>
			prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
		);
	};

	const handleConfirmSingleDelete = () => {
		if (!deleteTarget) return;
		deleteMutation.mutate(deleteTarget.id);
	};

	const handleConfirmBulkDelete = async () => {
		const reason = window.prompt("Enter one reason for deleting the selected products.");
		if (!reason?.trim()) return;
		for (const id of selectedIds) {
			await deleteProduct(id, reason);
		}
		queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
		setSelectedIds([]);
		setBulkDeleteConfirmOpen(false);
	};

	const handleAddStock = (
		productId: string,
		branchId: "main",
		adjustment: { quantityChange?: number; newQuantity?: number }
	) => {
		stockMutation.mutate({
			productId,
			branchId,
			...adjustment,
		});
	};

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><Package className="size-6" /></div>
					<h1 className="text-2xl font-semibold tracking-tight">All products</h1>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button variant="outline" render={<Link href="/dashboard/products/price-updater" />} nativeButton={false}>
						<SlidersHorizontal />Price updater
					</Button>
					<Button variant="outline" render={<Link href="/dashboard/trade-schemes" />} nativeButton={false}>Trade schemes</Button>
					<Button render={<Link href="/dashboard/products/add" />} nativeButton={false}><Plus />Add product</Button>
				</div>
			</header>
			<ProductStatsCards stats={data?.stats} />
			<Card className="min-w-0 gap-0 py-0">
				<div className="flex flex-wrap items-center gap-3 border-b p-4">
					<div className="relative min-w-0 flex-[2_1_18rem]">
						<Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input type="search" aria-label="Search products" placeholder="Search by name, SKU, category or bike"
							value={searchQuery} onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }}
							className="h-9 pl-9" />
					</div>
					<Select value={selectedModel} onValueChange={v => { if (v) { setSelectedModel(v); setCurrentPage(1); } }}>
						<SelectTrigger aria-label="Bike model" className="h-9! flex-1 basis-44">
							<SelectValue>{selectedModel === "all" ? "All bike models" : selectedModel}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							{bikeModelFilters.map(model => <SelectItem key={model} value={model}>{model === "all" ? "All bike models" : model}</SelectItem>)}
						</SelectContent>
					</Select>
					<Select value={selectedStatus} onValueChange={v => { if (v) { setSelectedStatus(v); setCurrentPage(1); } }}>
						<SelectTrigger aria-label="Stock level" className="h-9! flex-1 basis-40">
							<SelectValue>{statusFilters.find(st => st.id === selectedStatus)?.label}</SelectValue>
						</SelectTrigger>
						<SelectContent>
							{statusFilters.map(st => <SelectItem key={st.id} value={st.id}>{st.label}</SelectItem>)}
						</SelectContent>
					</Select>
					<GroupSelect filter value={group} onChange={v=>{setGroup(v);setCurrentPage(1)}} />
					<Button variant="ghost" disabled={!searchQuery && selectedModel === "all" && selectedStatus === "all" && group==="all"}
						onClick={() => { setGroup("all"); setSearchQuery(""); setSelectedModel("all"); setSelectedStatus("all"); setCurrentPage(1); }}>
						<RotateCcw />Reset
					</Button>
				</div>
				{selectedIds.length > 0 && (
					<div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2">
						<Badge variant="secondary">{selectedIds.length} selected across pages</Badge>
						{groups.data && <BulkGroup ids={selectedIds} done={()=>{setSelectedIds([]);setCurrentPage(1)}} />}
						<Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>Clear selection</Button>
						<Button className="ml-auto" variant="destructive" size="sm" onClick={() => setBulkDeleteConfirmOpen(true)}>
							<Trash2 />Delete selected ({selectedIds.length})
						</Button>
					</div>
				)}
				{isLoading ? (
					<div className="flex flex-col items-center justify-center py-20 bg-card rounded-xl border">
						<Loader2 className="size-8 animate-spin text-primary mb-2" />
						<p className="text-xs text-muted-foreground">Loading products...</p>
					</div>
				) : isError ? (
					<div className="flex flex-col items-center justify-center py-20 bg-card rounded-xl border border-destructive/20 text-destructive">
						<AlertTriangle className="size-8 mb-2" />
						<p className="text-sm font-semibold">Failed to load products</p>
						<p className="text-xs text-muted-foreground mt-1">{(error as Error)?.message}</p>
					</div>
				) : (
					<ProductTable
						products={products}
						selectedIds={selectedIds}
						onToggleSelectAll={handleToggleSelectAll}
						onToggleSelectOne={handleToggleSelectOne}
						onViewProduct={(p: ProductItem) => setViewProduct(p)}
						onAddStock={(p: ProductItem) => setStockProduct(p)}
						onDeleteProduct={(p: ProductItem) => setDeleteTarget(p)}
					/>
				)}

				{/* 12-Item Server Smart Pagination */}
				{totalPages > 1 && (
					<div className="flex flex-col @4xl:flex-row items-center justify-between gap-3 border-t p-4">
						<p className="text-xs text-muted-foreground font-medium">
							Showing{" "}
							<strong className="text-foreground">{(currentPage - 1) * 12 + 1}</strong> to{" "}
							<strong className="text-foreground">{Math.min(currentPage * 12, totalCount)}</strong> of{" "}
							<strong className="text-foreground">{totalCount}</strong> products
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

			<ProductDetailDialog
				product={viewProduct}
				isOpen={!!viewProduct}
				onClose={() => setViewProduct(null)}
			/>

			{/* Quick Restock Dialog */}
			<QuickStockDialog
				product={stockProduct}
				isOpen={!!stockProduct}
				onClose={() => setStockProduct(null)}
				onAddStock={handleAddStock}
			/>

			{/* Delete Confirmation Alert Dialog (Single Item) */}
			<AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-2">
							<AlertTriangle className="size-5" />
						</div>
						<AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
						<AlertDialogDescription>
							This will remove <span className="font-semibold text-foreground">{deleteTarget?.name}</span> ({deleteTarget?.sku}) from the {BRAND_NAME_WITH_BRANCH} parts catalog.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel onClick={() => setDeleteTarget(null)} className="cursor-pointer">
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={handleConfirmSingleDelete}
							className="bg-destructive text-destructive-foreground hover:bg-destructive/90 cursor-pointer"
						>
							Delete Product
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			{/* Bulk Delete Confirmation Alert Dialog */}
			<AlertDialog open={bulkDeleteConfirmOpen} onOpenChange={setBulkDeleteConfirmOpen}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-2">
							<AlertTriangle className="size-5" />
						</div>
						<AlertDialogTitle>Delete {selectedIds.length} Selected Products?</AlertDialogTitle>
						<AlertDialogDescription>
							This action cannot be undone. All {selectedIds.length} chosen spare parts will be removed from your catalog and inventory records.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel onClick={() => setBulkDeleteConfirmOpen(false)} className="cursor-pointer">
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={handleConfirmBulkDelete}
							className="bg-destructive text-destructive-foreground hover:bg-destructive/90 cursor-pointer"
						>
							Delete All Selected
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
