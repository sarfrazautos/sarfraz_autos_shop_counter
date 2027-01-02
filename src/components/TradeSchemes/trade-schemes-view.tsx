"use client";

import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import {
	fetchTradeSchemes,
	createTradeScheme,
	updateTradeScheme,
	deleteTradeScheme,
} from "@/lib/api/trade-schemes/trade-schemes-api";
import { fetchProducts } from "@/lib/api/products/products-api";
import {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";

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
import {
	BadgePercent,
	Search,
	Plus,
	Gift,
	Sparkles,
	CheckCircle2,
	PauseCircle,
	PlayCircle,
	Trash2,
	Edit3,
	Tag,
	ShoppingCart,
	AlertTriangle,
	Loader2,
	X,
} from "lucide-react";
import { ProductSearchSelect } from "./product-search-select";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
} from "@/components/ui/dialog";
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
	type TradeScheme,
	type SchemeType,
} from "./types";
import { TradeSchemesCardsSkeleton } from "@/components/Skeletons/trade-schemes-skeleton";
import { Card } from "@/components/ui/card";
import Link from "next/link";

const dates = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
function formatDate(value: string) {
	return Number.isFinite(Date.parse(value)) ? dates.format(new Date(value)) : value;
}

function schemeDates() {
	const today = new Date(Date.now() + 5 * 60 * 60 * 1000);
	const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
	return {
		defaultMonthStart: today.toISOString().slice(0, 7) + "-01",
		defaultMonthEnd: last.toISOString().slice(0, 10),
	};
}

export function TradeSchemesView() {
	const queryClient = useQueryClient();

	const [searchInput, setSearchInput] = useState("");
	const [searchQuery, setSearchQuery] = useState("");
	const [selectedType, setSelectedType] = useState<string>("All");
	const [selectedStatus, setSelectedStatus] = useState<string>("All");
	const [currentPage, setCurrentPage] = useState(1);

	// Only commit the typed text to the query when the Search button / Enter is used
	const handleSearch = () => {
		setSearchQuery(searchInput.trim());
		setCurrentPage(1);
	};

	const hasActiveFilters =
		searchInput !== "" || searchQuery !== "" || selectedType !== "All" || selectedStatus !== "All";

	const handleClearFilters = () => {
		setSearchInput("");
		setSearchQuery("");
		setSelectedType("All");
		setSelectedStatus("All");
		setCurrentPage(1);
	};

	// TanStack Query for 12-item paginated trade schemes
	const { data: schemesData, isError, refetch, isLoading: isSchemesLoading, isFetching: isSchemesFetching } = useQuery({
		queryKey: queryKeys.tradeSchemes.list({
			page: currentPage,
			search: searchQuery,
			status: selectedStatus,
			type: selectedType,
		}),
		queryFn: () =>
			fetchTradeSchemes({
				page: currentPage,
				search: searchQuery,
				status: selectedStatus,
				type: selectedType,
			}),
		staleTime: 1000 * 60 * 5,
	});

	// Fetch products for dialog
	const { data: productsData } = useQuery({
		queryKey: queryKeys.products.list({ page: 1 }),
		queryFn: () => fetchProducts({ page: 1 }),
		staleTime: 1000 * 60 * 5,
	});

	const availableProducts = useMemo(() => productsData?.data ?? [], [productsData]);

	// Mutations
	const createMutation = useMutation({
		mutationFn: (payload: Record<string, unknown>) => createTradeScheme(payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.tradeSchemes.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			showNotice("Created trade promotional scheme successfully!");
			setIsAddOpen(false);
			setEditingScheme(null);
		},
		onError: (err: Error) => {
			alert(err.message || "Failed to create trade scheme");
		},
	});

	const updateMutation = useMutation({
		mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) => updateTradeScheme(id, payload),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.tradeSchemes.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			showNotice("Trade scheme updated successfully!");
			setIsAddOpen(false);
			setEditingScheme(null);
		},
		onError: (err: Error) => {
			alert(err.message || "Failed to update trade scheme");
		},
	});

	const deleteMutation = useMutation({
		mutationFn: (id: string) => deleteTradeScheme(id),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: queryKeys.tradeSchemes.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			showNotice("Scheme deleted successfully");
		},
	});

	// Dialog state for adding/editing a scheme
	const [isAddOpen, setIsAddOpen] = useState(false);
	const [editingScheme, setEditingScheme] = useState<TradeScheme | null>(null);
	const [selectedProductId, setSelectedProductId] = useState<string>(
		availableProducts[0]?.id || "PRD-101"
	);
	const [selectedProductObj, setSelectedProductObj] = useState<{
		id: string;
		name: string;
		sku: string;
		price: number;
		bikeModel: string;
		category?: string;
		imageUrl?: string;
	} | null>(null);
	const [schemeType, setSchemeType] = useState<SchemeType>("buy_x_get_y");
	const [buyQuantity, setBuyQuantity] = useState<number>(20);
	const [freeQuantity, setFreeQuantity] = useState<number>(1);
	const [netSchemeRate, setNetSchemeRate] = useState<number>(1280);
	const [applicableTier, setApplicableTier] = useState<
		"Wholesale Only" | "All Customers" | "Registered Dealers"
	>("Wholesale Only");
	const [validFrom, setValidFrom] = useState("");
	const [validTo, setValidTo] = useState("");
	const [schemeRemarks, setSchemeRemarks] = useState("");

	// Flash notification
	const [notice, setNotice] = useState<string | null>(null);
	const showNotice = (msg: string) => {
		setNotice(msg);
		setTimeout(() => setNotice(null), 3500);
	};

	// Active product selected in dialog
	const activeProduct = useMemo(() => {
		if (selectedProductObj && selectedProductObj.id === selectedProductId) {
			return selectedProductObj;
		}
		return (
			availableProducts.find((p) => p.id === selectedProductId) ||
			availableProducts[0]
		);
	}, [availableProducts, selectedProductId, selectedProductObj]);

	// Auto calculate savings % for dialog preview
	const previewSavings = useMemo(() => {
		if (schemeType === "buy_x_get_y") {
			const totalUnits = buyQuantity + freeQuantity;
			if (totalUnits <= 0) return 0;
			return Number(((freeQuantity / totalUnits) * 100).toFixed(1));
		} else if (schemeType === "net_rate") {
			if (!activeProduct?.price || activeProduct.price <= 0) return 0;
			const saving = activeProduct.price - netSchemeRate;
			return Number(((saving / activeProduct.price) * 100).toFixed(1));
		} else {
			return 10.0;
		}
	}, [schemeType, buyQuantity, freeQuantity, netSchemeRate, activeProduct]);

	// Schemes list
	const schemesList: TradeScheme[] = (schemesData?.data || []).map((s) => ({
		id: s.id,
		title: s.title,
		productId: s.productId,
		productName: s.productName,
		sku: s.productSku,
		bikeModel: s.bikeModel,
		category: s.category,
		regularPrice: s.regularWholesalePrice,
		schemeType: s.type,
		buyQuantity: s.buyQuantity,
		freeQuantity: s.freeQuantity,
		freeItemName: s.freeQuantity ? `${s.productName} (${s.freeQuantity}x Free)` : undefined,
		netSchemeRate: s.netSchemeRate || s.regularWholesalePrice,
		effectiveSavingsPercent: s.type === "buy_x_get_y"
			? Number(((s.freeQuantity / (s.buyQuantity + s.freeQuantity)) * 100).toFixed(1))
			: s.netSchemeRate ? Number((((s.regularWholesalePrice - s.netSchemeRate) / s.regularWholesalePrice) * 100).toFixed(1)) : 0,
		applicableTier: s.applicableTier as TradeScheme["applicableTier"],
		validFrom: s.validFrom,
		validTo: s.validTo,
		status: s.status,
		totalDispatchedBonus: 0,
		remarks: s.remarks,
	}));

	const filteredSchemes = schemesList;
	const totalPages = schemesData?.pagination?.totalPages || 1;
	const totalCount = schemesData?.pagination?.totalCount || 0;

	// Active scheme map for warning badge & banner
	const activeSchemeProductMap = useMemo(() => {
		const map = new Map<string, TradeScheme>();
		for (const s of schemesList) {
			if (s.status === "Active") {
				map.set(s.productId, s);
			}
		}
		return map;
	}, [schemesList]);

	const activeSchemeProductIds = useMemo(() => {
		return new Set(activeSchemeProductMap.keys());
	}, [activeSchemeProductMap]);

	const activeSchemeForSelected = (() => {
		const found = activeSchemeProductMap.get(selectedProductId);
		if (!found) return undefined;
		if (editingScheme && found.id === editingScheme.id) return undefined;
		return found;
	})();

	// Toggle scheme active/pause
	const handleToggleStatus = (schemeId: string) => {
		const target = filteredSchemes.find((s) => s.id === schemeId);
		if (!target) return;
		const nextStatus = target.status === "Active" ? "Paused" : "Active";
		updateMutation.mutate({ id: schemeId, payload: { status: nextStatus } });
	};

	// Delete scheme
	const [schemeToDelete, setSchemeToDelete] = useState<TradeScheme | null>(null);

	const handleDeleteScheme = (scheme: TradeScheme) => {
		setSchemeToDelete(scheme);
	};

	const handleConfirmDelete = () => {
		if (schemeToDelete) {
			deleteMutation.mutate(schemeToDelete.id);
			setSchemeToDelete(null);
		}
	};

	// Open Create dialog with fresh defaults
	const openCreateDialog = () => {
		const { defaultMonthStart, defaultMonthEnd } = schemeDates();
		setEditingScheme(null);
		const firstProd = availableProducts[0];
		setSelectedProductId(firstProd?.id || "PRD-101");
		setSelectedProductObj(firstProd ? {
			id: firstProd.id,
			name: firstProd.name,
			sku: firstProd.sku,
			price: firstProd.price,
			bikeModel: firstProd.bikeModel,
			category: firstProd.category,
			imageUrl: firstProd.imageUrl,
		} : null);
		setSchemeType("buy_x_get_y");
		setBuyQuantity(20);
		setFreeQuantity(1);
		setNetSchemeRate(firstProd ? Math.round(firstProd.price * 0.88) : 1280);
		setApplicableTier("Wholesale Only");
		setValidFrom(defaultMonthStart);
		setValidTo(defaultMonthEnd);
		setSchemeRemarks("");
		setIsAddOpen(true);
	};

	// Open Edit dialog pre-filled with existing scheme
	const openEditDialog = (scheme: TradeScheme) => {
		const { defaultMonthStart, defaultMonthEnd } = schemeDates();
		setEditingScheme(scheme);
		setSelectedProductId(scheme.productId);
		setSelectedProductObj({
			id: scheme.productId,
			name: scheme.productName,
			sku: scheme.sku,
			price: scheme.regularPrice,
			bikeModel: scheme.bikeModel,
			category: scheme.category,
		});
		setSchemeType(scheme.schemeType);
		setBuyQuantity(scheme.buyQuantity || 1);
		setFreeQuantity(scheme.freeQuantity || 0);
		setNetSchemeRate(scheme.netSchemeRate || scheme.regularPrice || 1);
		setApplicableTier(scheme.applicableTier as "Wholesale Only" | "All Customers" | "Registered Dealers");
		setValidFrom(scheme.validFrom || defaultMonthStart);
		setValidTo(scheme.validTo || defaultMonthEnd);
		setSchemeRemarks(scheme.remarks || "");
		setIsAddOpen(true);
	};

	// Create or update scheme handler
	const handleSaveScheme = () => {
		const { defaultMonthStart, defaultMonthEnd } = schemeDates();
		if (!activeProduct) return;

		const schemeTitle =
			schemeType === "buy_x_get_y"
				? `Buy ${buyQuantity} ${activeProduct.name} — Get ${freeQuantity} Free`
				: `Wholesale Scheme Rate (Rs. ${netSchemeRate}) for ${activeProduct.name}`;

		const payload = {
			...(editingScheme ? {} : { productId: activeProduct.id }),
			title: schemeTitle,
			type: schemeType,
			buyQuantity: schemeType === "buy_x_get_y" ? buyQuantity : 1,
			freeQuantity: schemeType === "buy_x_get_y" ? freeQuantity : 0,
			netSchemeRate: schemeType === "net_rate" ? netSchemeRate : null,
			applicableTier,
			validFrom: validFrom.includes("-") ? validFrom : defaultMonthStart,
			validTo: validTo.includes("-") ? validTo : defaultMonthEnd,
			status: editingScheme ? editingScheme.status : "Active",
			remarks: schemeRemarks.trim() || `Configured for ${applicableTier}`,
		};

		if (editingScheme) {
			updateMutation.mutate({ id: editingScheme.id, payload });
		} else {
			createMutation.mutate(payload);
		}
	};

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			{/* NOTICE FLASH */}
			{notice && (
				<div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 px-4 py-2.5 text-xs font-semibold flex items-center gap-2 shadow-xs animate-in fade-in">
					<CheckCircle2 className="size-4 text-emerald-600" />
					<span>{notice}</span>
				</div>
			)}

			<header className="flex flex-wrap items-center justify-between gap-4">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary"><BadgePercent className="size-6" /></div>
					<div>
						<h1 className="text-2xl font-semibold tracking-tight">Trade schemes</h1>
						<p className="text-sm text-muted-foreground">Free pieces and special wholesale rates</p>
					</div>
				</div>
				<div className="flex flex-wrap gap-2">
					<Button variant="outline" render={<Link href="/dashboard/counter" />}><ShoppingCart />Open counter</Button>
					<Button onClick={openCreateDialog}><Plus />New scheme</Button>
				</div>
			</header>

			<Card className="gap-3 p-4">
				<div className="flex flex-wrap items-center gap-3">
					<form className="flex min-w-0 flex-[1_1_22rem] gap-2" onSubmit={(event) => { event.preventDefault(); handleSearch(); }}>
						<Input value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
							placeholder="Search product, SKU or model" aria-label="Search schemes" className="h-9 min-w-0" />
						<Button type="submit" variant="secondary" className="h-9" disabled={isSchemesFetching} aria-label="Search">
							{isSchemesFetching ? <Spinner /> : <Search />}<span className="hidden sm:inline">Search</span>
						</Button>
					</form>
					<div className="flex flex-wrap items-center gap-2">
						<Select value={selectedType} onValueChange={(val) => { if (val) { setSelectedType(val); setCurrentPage(1); } }}>
							<SelectTrigger aria-label="Offer type" className="h-9! min-w-32 flex-1">
								<SelectValue>{selectedType === "All" ? "All offers" : selectedType === "buy_x_get_y" ? "Free pieces" : "Net rate"}</SelectValue>
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="All">All offers</SelectItem>
								<SelectItem value="buy_x_get_y">Free pieces</SelectItem>
								<SelectItem value="net_rate">Net rate</SelectItem>
							</SelectContent>
						</Select>
						<Select value={selectedStatus} onValueChange={(val) => { if (val) { setSelectedStatus(val); setCurrentPage(1); } }}>
							<SelectTrigger aria-label="Status" className="h-9! min-w-32 flex-1">
								<SelectValue>{selectedStatus === "All" ? "All statuses" : selectedStatus}</SelectValue>
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="All">All statuses</SelectItem>
								<SelectItem value="Active">Active</SelectItem>
								<SelectItem value="Paused">Paused</SelectItem>
								<SelectItem value="Expired">Expired</SelectItem>
							</SelectContent>
						</Select>
						{hasActiveFilters && <Button variant="ghost" onClick={handleClearFilters}><X />Clear</Button>}
					</div>
				</div>
			</Card>

			{isSchemesLoading ? <TradeSchemesCardsSkeleton /> : isError ? (
				<div role="alert" className="space-y-3 py-12 text-center">
					<p>Could not load trade schemes.</p>
					<Button variant="outline" onClick={() => refetch()}>Try again</Button>
				</div>
			) : filteredSchemes.length === 0 ? (
				<Card className="items-center py-12">
					<Tag className="size-7 text-muted-foreground" />
					<h2 className="font-semibold">{hasActiveFilters ? "No matching schemes" : "No schemes to display"}</h2>
					{hasActiveFilters ? <Button variant="outline" onClick={handleClearFilters}>Clear filters</Button>
						: <Button onClick={openCreateDialog}><Plus />New scheme</Button>}
				</Card>
			) : (
				<section className="space-y-4">
					<h2 className="flex items-center gap-2 font-semibold">
						{searchQuery || selectedType !== "All" || selectedStatus !== "All" ? "Matching schemes" : "All schemes"}
						<Badge variant="secondary">{totalCount}</Badge>
					</h2>
					<div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-4">
						{filteredSchemes.map((scheme) => {
							const bonus = scheme.schemeType === "buy_x_get_y";
							const active = scheme.status === "Active";
							return (
								<Card key={scheme.id} className="min-w-0 gap-0 py-0">
									<div className="flex flex-1 flex-col gap-4 p-5">
										<div className="flex items-center justify-between gap-2">
											<span className="break-all font-mono text-xs text-muted-foreground">{scheme.sku}</span>
											<Badge variant="secondary" className={active ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : ""}>
												<span className="size-1.5 rounded-full bg-current" />{scheme.status}
											</Badge>
										</div>
										<div className="flex-1 wrap-anywhere">
											<h3 className="text-base leading-snug font-semibold">{scheme.productName}</h3>
											<p className="mt-1 text-xs text-muted-foreground">{[scheme.bikeModel, scheme.category].filter(Boolean).join(" / ")}</p>
										</div>
										<div className="flex items-center gap-3 rounded-lg bg-muted/60 p-3" title={scheme.title}>
											<div className="grid size-9 shrink-0 place-items-center rounded-lg bg-background text-primary shadow-xs">
												{bonus ? <Gift className="size-5" /> : <Tag className="size-5" />}
											</div>
											<div className="wrap-anywhere">
												<p className="text-base font-semibold tabular-nums">
													{bonus ? `Buy ${scheme.buyQuantity}, get ${scheme.freeQuantity} free` : `Rs. ${scheme.netSchemeRate?.toLocaleString()} per unit`}
												</p>
												<p className="text-xs text-muted-foreground">
													Regular Rs. {scheme.regularPrice.toLocaleString()}
													{Number.isFinite(scheme.effectiveSavingsPercent) && scheme.effectiveSavingsPercent > 0 && <> &middot; Save {scheme.effectiveSavingsPercent}%</>}
												</p>
											</div>
										</div>
										<dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-2 text-sm">
											<dt className="text-muted-foreground">Customers</dt>
											<dd className="text-right">{scheme.applicableTier}</dd>
											<dt className="text-muted-foreground">Valid</dt>
											<dd className="text-right tabular-nums">{formatDate(scheme.validFrom)} &ndash; {formatDate(scheme.validTo)}</dd>
										</dl>
									</div>
									<div className="flex flex-wrap items-center gap-2 border-t px-5 py-3">
										<Button size="sm" variant="outline" disabled={updateMutation.isPending} onClick={() => handleToggleStatus(scheme.id)}>
											{active ? <><PauseCircle />Pause</> : <><PlayCircle />Activate</>}
										</Button>
										<Button size="sm" variant="ghost" onClick={() => openEditDialog(scheme)}><Edit3 />Edit</Button>
										<Button size="icon-sm" variant="ghost" className="ml-auto text-muted-foreground hover:text-destructive" aria-label={`Delete scheme for ${scheme.productName}`} onClick={() => handleDeleteScheme(scheme)}><Trash2 /></Button>
									</div>
								</Card>
							);
						})}
					</div>
				</section>
			)}

			{/* 12-Item Server Smart Pagination */}
			{totalPages > 1 && (
				<div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
					<p className="text-xs text-muted-foreground font-medium">
						Showing <strong className="text-foreground">{(currentPage - 1) * 12 + 1}</strong> to{" "}
						<strong className="text-foreground">{Math.min(currentPage * 12, totalCount)}</strong> of{" "}
						<strong className="text-foreground">{totalCount}</strong> schemes
					</p>

					<Pagination className="max-w-full overflow-x-auto justify-start sm:justify-end w-auto mx-0">
						<PaginationContent className="gap-1">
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

			{/* CREATE / EDIT SCHEME DIALOG MODAL */}
			<Dialog
				open={isAddOpen}
				onOpenChange={(open) => {
					setIsAddOpen(open);
					if (!open) setEditingScheme(null);
				}}
			>
				<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<BadgePercent className="size-5 text-primary" />
							{editingScheme ? "Edit Trade Scheme" : "Create New Trade Scheme"}
						</DialogTitle>
						<DialogDescription>Choose the offer, eligible customers and dates.</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-1 text-sm">
						{/* Product Picker (Create) or Read-Only Summary (Edit) */}
						{editingScheme ? (
							<div className="rounded-xl border bg-muted/40 px-3 py-2.5 flex items-center justify-between gap-2">
								<div className="min-w-0">
									<span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block">
										Spare Part
									</span>
									<p className="text-xs font-bold text-foreground truncate">
										{editingScheme.productName}
									</p>
								</div>
								<div className="text-right shrink-0">
									<span className="text-[10px] font-mono text-muted-foreground block">
										{editingScheme.sku}
									</span>
									<span className="text-[11px] font-mono font-semibold text-foreground">
										Rs. {editingScheme.regularPrice.toLocaleString()}
									</span>
								</div>
							</div>
						) : (
							<div className="space-y-1">
								<div className="flex items-center justify-between text-muted-foreground font-semibold">
									<span>Product</span>
								</div>
								<ProductSearchSelect
									selectedProductId={selectedProductId}
									availableProducts={availableProducts}
									activeSchemeProductIds={activeSchemeProductIds}
									onSelectProduct={(prod) => {
										setSelectedProductId(prod.id);
										setSelectedProductObj(prod);
										setNetSchemeRate(Math.round(prod.price * 0.88));
									}}
								/>
								{activeSchemeForSelected && (
									<div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 flex items-start gap-2.5 text-xs">
										<Sparkles className="size-4 text-amber-600 shrink-0 mt-0.5" />
										<div className="space-y-0.5 min-w-0">
											<span className="font-bold text-amber-900 dark:text-amber-200 block">
												Scheme Already Active for This Product
											</span>
											<p className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
												&ldquo;{activeSchemeForSelected.title}&rdquo; ({activeSchemeForSelected.schemeType === "buy_x_get_y" ? `Buy ${activeSchemeForSelected.buyQuantity} Get ${activeSchemeForSelected.freeQuantity} Free` : `Net Rs. ${activeSchemeForSelected.netSchemeRate}`}) is currently running.
											</p>
										</div>
									</div>
								)}
							</div>
						)}

						<div className="space-y-2">
							<p className="font-medium">Offer type</p>
							<div className="grid grid-cols-2 gap-2">
								<Button variant="outline" aria-pressed={schemeType === "buy_x_get_y"}
									className="h-10 aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:text-primary"
									onClick={() => setSchemeType("buy_x_get_y")}><Gift />Free pieces</Button>
								<Button variant="outline" aria-pressed={schemeType === "net_rate"}
									className="h-10 aria-pressed:border-primary aria-pressed:bg-primary/5 aria-pressed:text-primary"
									onClick={() => setSchemeType("net_rate")}><Tag />Net rate</Button>
							</div>
						</div>

						{/* Parameters: Buy Qty & Free Qty OR Net Rate */}
						{schemeType === "buy_x_get_y" ? (
							<div className="grid grid-cols-2 gap-3 p-3 bg-muted/40 rounded-xl border">
								<div className="space-y-1">
									<label htmlFor="buyQuantity" className="text-sm font-medium">
										Buy quantity
									</label>
									<Input id="buyQuantity"
										type="number"
										min={1}
										value={buyQuantity}
										onChange={(e) =>
											setBuyQuantity(Math.max(1, parseInt(e.target.value) || 1))
										}
										className="h-9 tabular-nums"
										placeholder="e.g. 20"
									/>

								</div>

								<div className="space-y-1">
									<label htmlFor="freeQuantity" className="text-sm font-medium">
										Free pieces
									</label>
									<Input id="freeQuantity"
										type="number"
										min={1}
										value={freeQuantity}
										onChange={(e) =>
											setFreeQuantity(Math.max(1, parseInt(e.target.value) || 1))
										}
										className="h-9 tabular-nums"
										placeholder="e.g. 1"
									/>

								</div>
							</div>
						) : (
							<div className="p-3 bg-muted/40 rounded-xl border space-y-1">
								<div className="flex justify-between items-center">
									<label htmlFor="netSchemeRate" className="text-sm font-medium">
										Discounted Scheme Rate (PKR):
									</label>
									<span className="text-[10px] text-muted-foreground line-through">
										Regular: Rs. {activeProduct?.price.toLocaleString()}
									</span>
								</div>
								<Input id="netSchemeRate"
									type="number"
									min={1}
									value={netSchemeRate}
									onChange={(e) =>
										setNetSchemeRate(Math.max(1, parseInt(e.target.value) || 1))
									}
									className="h-9 tabular-nums"
								/>
								<span className="text-[10px] text-emerald-600 block font-medium">
									Dealer saves Rs. {(activeProduct ? activeProduct.price - netSchemeRate : 0).toLocaleString()} per unit
								</span>
							</div>
						)}

						{/* Target Buyer Group */}
						<div className="space-y-1 w-full">
							<label htmlFor="applicableTier" className="font-semibold text-muted-foreground block text-xs">
								Eligible customers
							</label>
							<Select
								value={applicableTier}
								onValueChange={(val) => {
									if (val) setApplicableTier(val as TradeScheme["applicableTier"]);
								}}
							>
								<SelectTrigger id="applicableTier" className="w-full h-9 text-xs font-semibold bg-background">
									<SelectValue />
								</SelectTrigger>
								<SelectContent className="w-full max-w-[90vw]">
									<SelectItem value="Wholesale Only" className="text-xs">
										Wholesale Only (Auto Parts Shops)
									</SelectItem>
									<SelectItem value="Registered Dealers" className="text-xs">
										Verified Credit Dealers Only
									</SelectItem>
									<SelectItem value="All Customers" className="text-xs">
										All Customers (Retail & Workshop)
									</SelectItem>
								</SelectContent>
							</Select>
						</div>

						{/* Valid Date Range */}
						<div className="grid grid-cols-2 gap-3">
							<div className="space-y-1">
								<label htmlFor="validFrom" className="font-semibold text-muted-foreground">
									Start date
								</label>
								<Input id="validFrom"
									type="date"
									value={validFrom}
									onChange={(e) => setValidFrom(e.target.value)}
									className="h-9 min-w-0 text-sm"
								/>
							</div>
							<div className="space-y-1">
								<label htmlFor="validTo" className="font-semibold text-muted-foreground">
									End date
								</label>
								<Input id="validTo"
									type="date"
									value={validTo}
									onChange={(e) => setValidTo(e.target.value)}
									className="h-9 min-w-0 text-sm"
								/>
							</div>
						</div>

						{/* Scheme Remarks */}
						<div className="space-y-1">
							<label htmlFor="schemeRemarks" className="font-semibold text-muted-foreground">
								Campaign name or notes
							</label>
							<Input id="schemeRemarks"
								value={schemeRemarks}
								onChange={(e) => setSchemeRemarks(e.target.value)}
								placeholder="e.g. Official Crown Winter Promo"
								className="h-8 text-xs"
							/>
						</div>

						{/* Live Calculation Preview */}
						<div className="p-3 rounded-xl bg-muted/60 border flex items-center justify-between text-xs">
							<div>
								<span className="text-sm font-medium block">
									Offer preview
								</span>
								<span className="text-sm text-muted-foreground">
									{schemeType === "buy_x_get_y"
										? `Buy ${buyQuantity} + Get ${freeQuantity} Free`
										: `Scheme Price Rs. ${netSchemeRate.toLocaleString()}`}
								</span>
							</div>
							<span className="font-semibold tabular-nums text-base">
								~{previewSavings}% Off
							</span>
						</div>
					</div>

					<DialogFooter className="gap-2">
						<Button
							variant="outline"
							size="sm"
							onClick={() => {
								setIsAddOpen(false);
								setEditingScheme(null);
							}}
							className="cursor-pointer"
						>
							Cancel
						</Button>
						<Button
							size="sm"
							disabled={createMutation.isPending || updateMutation.isPending}
							onClick={handleSaveScheme}
							className="bg-primary text-primary-foreground font-bold cursor-pointer"
						>
							{createMutation.isPending || updateMutation.isPending ? (
								<>
									<Loader2 className="size-3.5 animate-spin mr-1.5" />
									Saving...
								</>
							) : editingScheme ? (
								"Save Changes"
							) : (
								"Save & Publish Scheme"
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* shadcn Delete Confirmation Dialog */}
			<AlertDialog
				open={!!schemeToDelete}
				onOpenChange={(open) => !open && setSchemeToDelete(null)}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-2">
							<AlertTriangle className="size-5" />
						</div>
						<AlertDialogTitle>Are you sure you want to delete this trade scheme?</AlertDialogTitle>
						<AlertDialogDescription>
							This will remove the scheme <span className="font-semibold text-foreground">&ldquo;{schemeToDelete?.title}&rdquo;</span> for <span className="font-semibold text-foreground">{schemeToDelete?.productName}</span> from active counter promotions.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel onClick={() => setSchemeToDelete(null)} className="cursor-pointer">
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
								"Yes, Delete Scheme"
							)}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	);
}
