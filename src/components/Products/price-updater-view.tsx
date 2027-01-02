"use client";
import { GroupSelect } from "./product-groups";

import { useState, useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { catalogPage } from "./catalog-page"
import { bulkUpdatePrices } from "@/lib/api/products/products-api";
import {
	BadgeDollarSign,
	Search,
	RotateCcw,
	Filter,
	ArrowUpRight,
	ArrowDownRight,
	Percent,
	Check,
	CheckCircle2,
	Eye,
	SlidersHorizontal,
	ArrowLeft,
	Boxes,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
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
	type ProductItem,
	type ProductCategory,
	type ProductType,
} from "./types";

const ITEMS_PER_PAGE = 25;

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

const CATEGORIES: (ProductCategory | "all")[] = [
	"all",
	"Engine & Transmission",
	"Electrical & Lighting",
	"Brakes & Suspension",
	"Chassis & Body",
	"Cables & Control",
	"Tyres & Wheels",
];

const BRANDS = [
	"all",
	"Crown",
	"Honda Genuine",
	"Atlas Honda",
	"Lifan",
	"Yamaha",
	"Suzuki",
];

const BIKE_MODELS = [
	"all",
	"Honda CD70",
	"Honda CG125",
	"Honda CD70 Dream",
	"Suzuki GS150",
	"Yamaha YBR125",
	"Crown 70cc / Universal",
];

export function PriceUpdaterView() {
	const queryClient = useQueryClient();

	// Draft Filter states (user inputs - typing here does NOT re-render the table)
	const [searchQuery, setSearchQuery] = useState("");
	const [minPrice, setMinPrice] = useState<string>("");
	const [maxPrice, setMaxPrice] = useState<string>("");
	const [selectedCategory, setSelectedCategory] = useState<string>("all");
	const [selectedBrand, setSelectedBrand] = useState<string>("all");
	const [selectedModel, setSelectedModel] = useState<string>("all");
	const [selectedType, setSelectedType] = useState<string>("all");
	const [group,setGroup] = useState("all");

	// Applied Filters (only updated when user clicks the Preview button)
	const [appliedFilters, setAppliedFilters] = useState({
		group:"all",
		searchQuery: "",
		minPrice: "",
		maxPrice: "",
		selectedCategory: "all",
		selectedBrand: "all",
		selectedModel: "all",
		selectedType: "all",
	});

	// Pagination
	const [currentPage, setCurrentPage] = useState(1);

	const facets = useQuery({
		queryKey:["products","price-filters"],
		queryFn:async ():Promise<{categories:string[];models:string[]}>=>{
			const res=await fetch("/api/products?facets=1")
			if(!res.ok) throw Error("Unable to load filters")
			return res.json()
		}
	})
	const dynamicCategories = ["all", ...facets.data?.categories ?? []]
	const dynamicBikeModels = ["all", ...facets.data?.models ?? []]

	// Multi-select for price update targeting
	const [selectedIds, setSelectedIds] = useState<string[]>([]);

	// Price adjustment configuration
	const [adjustmentDirection, setAdjustmentDirection] = useState<"increase" | "decrease">("increase");
	const [adjustmentType, setAdjustmentType] = useState<"percentage" | "fixed">("percentage");
	const [adjustmentValue, setAdjustmentValue] = useState<number>(10);
	const [targetPriceField, setTargetPriceField] = useState<"both" | "retail" | "wholesale">("wholesale");

	// Preview state: false until admin clicks "Preview Price Changes"
	const [isPreviewActive, setIsPreviewActive] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [successBanner, setSuccessBanner] = useState<{
		count: number;
		adjustmentText: string;
	} | null>(null);

	const preview = useQuery({
		queryKey:["products","pricing",appliedFilters,currentPage],
		enabled:isPreviewActive,
		queryFn:({signal})=>catalogPage(new URLSearchParams({
			pricing:"1",page:String(currentPage),search:appliedFilters.searchQuery,
			...(appliedFilters.group !== "all" ? { group:appliedFilters.group } : {}),
			min:appliedFilters.minPrice,max:appliedFilters.maxPrice,category:appliedFilters.selectedCategory,
			bikeModel:appliedFilters.selectedModel,type:appliedFilters.selectedType,brand:appliedFilters.selectedBrand
		}),signal)
	})
	const isLoading = preview.isLoading
	const filteredProducts = useMemo(()=>isPreviewActive ? preview.data?.data ?? [] : [],[isPreviewActive,preview.data])
	const total = preview.data?.pagination.totalCount ?? 0
	const [savedRows,saveRows] = useState<ProductItem[]>([])
	const products = useMemo(()=>[...filteredProducts,...savedRows.filter(row=>!filteredProducts.some(p=>p.id===row.id))],[filteredProducts,savedRows])
	const changePage = (page:number)=>{
		saveRows(products.filter(p=>selectedIds.includes(p.id)))
		setCurrentPage(page)
	}

	// Auto-select all filtered items when filtered list changes if desired
	const filteredIds = useMemo(() => filteredProducts.map((p) => p.id), [filteredProducts]);

	// Checkbox multi-select helpers
	const allSelected =
		filteredProducts.length > 0 &&
		filteredProducts.every((p) => selectedIds.includes(p.id));
	const someSelected =
		selectedIds.length > 0 &&
		!allSelected &&
		filteredProducts.some((p) => selectedIds.includes(p.id));

	const handleToggleSelectAll = () => {
		if (allSelected) {
			// Unselect only currently filtered items
			setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
		} else {
			// Select all currently filtered items
			setSelectedIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
		}
	};

	const handleToggleSelectOne = (id: string) => {
		setSelectedIds((prev) =>
			prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
		);
	};

	// Reset all filter fields
	const handleResetFilters = () => {
		setMinPrice("");
		setMaxPrice("");
		setSelectedCategory("all");
		setSelectedBrand("all");
		setSelectedModel("all");
		setSelectedType("all");
		setGroup("all");
		setSearchQuery("");
		setAppliedFilters({
			group:"all",
			searchQuery: "",
			minPrice: "",
			maxPrice: "",
			selectedCategory: "all",
			selectedBrand: "all",
			selectedModel: "all",
			selectedType: "all",
		});
		setCurrentPage(1);
		setIsPreviewActive(false);
		setSelectedIds([]); saveRows([]);
	};

	// Calculate adjusted price for a single product
	const calculateNewPrice = (current: number) => {
		if (!isPreviewActive) return current;
		const multiplier = adjustmentDirection === "increase" ? 1 : -1;

		const change = adjustmentType === "percentage" ? current * adjustmentValue / 100 : adjustmentValue;
		return Math.round((current + multiplier * change + Number.EPSILON) * 100) / 100;
	};

	// Trigger preview mode with current filter inputs
	const handleApplyPreview = () => {
		setAppliedFilters({
			searchQuery,
			minPrice,
			maxPrice,
			selectedCategory,
			selectedBrand,
			selectedModel,
			selectedType,
			group,
		});
		setCurrentPage(1);
		setIsPreviewActive(true);
		setSuccessBanner(null);
		setSelectedIds([]); saveRows([]);
	};

	// Reset preview
	const handleCancelPreview = () => {
		setIsPreviewActive(false);
	};

	// Save and commit updated prices
	const handleSavePrices = async () => {
		const targetIds = products.filter(p=>selectedIds.includes(p.id)).map(p=>p.id);
		if (targetIds.length !== selectedIds.length) return alert("Refresh the preview and check your selection.")
		if (!targetIds.length || !window.confirm("Apply these prices to " + targetIds.length + " selected products?")) return;
		setIsSaving(true);

		const updates = targetIds.map((id) => {
			const prod = products.find((p) => p.id === id);
			const newPrice = calculateNewPrice(prod?.price || 0);
			return {
				id,
				newPrice,
				field: (targetPriceField === "wholesale" ? "wholesale" : "retail") as "wholesale" | "retail",
				reason: `Bulk price adjustment ${adjustmentDirection === "increase" ? "+" : "-"}${adjustmentValue}${
					adjustmentType === "percentage" ? "%" : " Rs."
				}`,
			};
		});

		try {
			await bulkUpdatePrices(updates);
			queryClient.invalidateQueries({ queryKey: queryKeys.products.all });

			const adjLabel = `${adjustmentDirection === "increase" ? "+" : "-"}${adjustmentValue}${
				adjustmentType === "percentage" ? "%" : " Rs."
			}`;

			setIsPreviewActive(false);
			setSelectedIds([]); saveRows([]);
			setSuccessBanner({
				count: targetIds.length,
				adjustmentText: adjLabel,
			});
		} catch (err: any) {
			console.error("Bulk price update error:", err);
			alert(err.message || "Failed to update prices");
		} finally {
			setIsSaving(false);
			setIsPreviewActive(false);
		}
	};

	const totalPages = preview.data?.pagination.totalPages || 1
	const paginatedProducts = filteredProducts

	// Total stock value impact calculation
	const impactSummary = useMemo(() => {
		const targetProducts = products.filter(p => selectedIds.includes(p.id));

		const currentSum = targetProducts.reduce((sum, p) => sum + p.price, 0);
		const avgPrice = targetProducts.length ? Number((currentSum / targetProducts.length).toFixed(2)) : 0;

		const newSum = targetProducts.reduce((sum, p) => sum + calculateNewPrice(p.price), 0);
		const newAvgPrice = targetProducts.length ? Number((newSum / targetProducts.length).toFixed(2)) : 0;
		const diffSum = newSum - currentSum;

		return {
			count: targetProducts.length,
			avgPrice,
			newAvgPrice,
			diffSum,
		};
	}, [products, selectedIds, isPreviewActive, adjustmentDirection, adjustmentType, adjustmentValue]);

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
						<BadgeDollarSign className="size-6" />
					</div>
					<h1 className="text-2xl font-semibold tracking-tight">Price updater</h1>
				</div>
				<Button variant="outline" render={<Link href="/dashboard/products" />} nativeButton={false}>
					<ArrowLeft /> Products
				</Button>
			</header>
			{successBanner && (
				<Card role="status" className="flex-row flex-wrap items-center gap-3 p-4">
					<CheckCircle2 className="size-5 text-emerald-600" />
					<p className="flex-1">Updated {successBanner.count} products ({successBanner.adjustmentText})</p>
					<Button size="sm" variant="outline" onClick={() => setSuccessBanner(null)}>Dismiss</Button>
				</Card>
			)}
			<div className="grid gap-4 @5xl:grid-cols-[minmax(0,1.6fr)_minmax(360px,1fr)]">
				<Card className="min-w-0 gap-4 p-5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h2 className="flex items-center gap-2 font-semibold"><Filter className="size-4 text-primary" />Product filters</h2>
						<GroupSelect filter value={group} onChange={v=>{setGroup(v);setIsPreviewActive(false);setSelectedIds([]);saveRows([])}}/>
						<Button variant="ghost" size="sm" onClick={handleResetFilters}><RotateCcw /> Reset</Button>
					</div>
					<div className="relative">
						<Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
						<Input
							aria-label="Search products" placeholder="Search by product name or SKU"
							value={searchQuery}
							onChange={(e) => {
								setSearchQuery(e.target.value);
								setIsPreviewActive(false);
							}}
							onKeyDown={(e) => {
								if (e.key === "Enter") {
									e.preventDefault();
									handleApplyPreview();
								}
							}}
							className="pl-9 h-9"
						/>
					</div>
					<div className="grid grid-cols-1 gap-4 @sm:grid-cols-2 @2xl:grid-cols-3">

						<div className="min-w-0 space-y-1.5">
							<label htmlFor="price-min" className="block text-sm font-medium">Min price</label>
							<div className="relative">
								<span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">Rs.</span>
								<Input
									type="number"
									placeholder="e.g. 100"
									id="price-min" value={minPrice}
									onChange={(e) => {
										setMinPrice(e.target.value);
										setIsPreviewActive(false);
									}}
									className="pl-9 h-9 tabular-nums"
								/>
							</div>
						</div>

						<div className="min-w-0 space-y-1.5">
							<label htmlFor="price-max" className="block text-sm font-medium">Max price</label>
							<div className="relative">
								<span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">Rs.</span>
								<Input
									type="number"
									placeholder="e.g. 500"
									id="price-max" value={maxPrice}
									onChange={(e) => {
										setMaxPrice(e.target.value);
										setIsPreviewActive(false);
									}}
									className="pl-9 h-9 tabular-nums"
								/>
							</div>
						</div>

						<div className="min-w-0 space-y-1.5">
							<label htmlFor="price-category" className="block text-sm font-medium">Category</label>
							<Select
								value={selectedCategory}
								onValueChange={(val) => {
									if (val) {
										setSelectedCategory(val);
										setIsPreviewActive(false);
									}
								}}
							>
								<SelectTrigger id="price-category" className="h-9! w-full min-w-0">
									<SelectValue placeholder="All Categories" />
								</SelectTrigger>
								<SelectContent>
									{dynamicCategories.map((cat) => (
										<SelectItem key={cat} value={cat}>
											{cat === "all" ? "All Categories" : cat}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="min-w-0 space-y-1.5">
							<label htmlFor="price-brand" className="block text-sm font-medium">Brand</label>
							<Select
								value={selectedBrand}
								onValueChange={(val) => {
									if (val) {
										setSelectedBrand(val);
										setIsPreviewActive(false);
									}
								}}
							>
								<SelectTrigger id="price-brand" className="h-9! w-full min-w-0">
									<SelectValue placeholder="All Brands" />
								</SelectTrigger>
								<SelectContent>
									{BRANDS.map((b) => (
										<SelectItem key={b} value={b}>
											{b === "all" ? "All Brands" : b}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="min-w-0 space-y-1.5">
							<label htmlFor="price-model" className="block text-sm font-medium">Bike Model</label>
							<Select
								value={selectedModel}
								onValueChange={(val) => {
									if (val) {
										setSelectedModel(val);
										setIsPreviewActive(false);
									}
								}}
							>
								<SelectTrigger id="price-model" className="h-9! w-full min-w-0">
									<SelectValue placeholder="All Models" />
								</SelectTrigger>
								<SelectContent>
									{dynamicBikeModels.map((m) => (
										<SelectItem key={m} value={m}>
											{m === "all" ? "All Models" : m}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>

						<div className="min-w-0 space-y-1.5">
							<label htmlFor="price-type" className="block text-sm font-medium">Listing Type</label>
							<Select
								value={selectedType}
								onValueChange={(val) => {
									if (val) {
										setSelectedType(val);
										setIsPreviewActive(false);
									}
								}}
							>
								<SelectTrigger id="price-type" className="h-9! w-full min-w-0">
									<SelectValue placeholder="All Types" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="all">All Types</SelectItem>
									<SelectItem value="Wholesale">Wholesale Only</SelectItem>
									<SelectItem value="Retail">Retail Only</SelectItem>
									<SelectItem value="Both">Both (Universal)</SelectItem>
								</SelectContent>
							</Select>
						</div>
					</div>
				</Card>
				<Card className="min-w-0 gap-4 p-5">
					<h2 className="flex min-h-8 items-center gap-2 font-semibold"><SlidersHorizontal className="size-4 text-primary" />Price adjustment</h2>
					<div role="group" aria-label="Direction" className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
						{(["increase", "decrease"] as const).map(direction => (
							<Button key={direction} variant="ghost" aria-pressed={adjustmentDirection === direction}
								className="aria-pressed:bg-background aria-pressed:shadow-sm"
								onClick={() => setAdjustmentDirection(direction)}>
								{direction === "increase" ? <><ArrowUpRight /> Increase</> : <><ArrowDownRight /> Decrease</>}
							</Button>
						))}
					</div>
					<div className="grid gap-3 @sm:grid-cols-[1fr_0.8fr]">
						<div className="space-y-1.5">
							<label htmlFor="adjust-method" className="block text-sm font-medium">Method</label>
							<Select value={adjustmentType} onValueChange={v => { if (v === "percentage" || v === "fixed") setAdjustmentType(v) }}>
								<SelectTrigger id="adjust-method" className="h-9! w-full"><SelectValue>{adjustmentType === "percentage" ? "Percentage" : "Fixed amount"}</SelectValue></SelectTrigger>
								<SelectContent>
									<SelectItem value="percentage"><Percent /> Percentage</SelectItem>
									<SelectItem value="fixed">Fixed amount</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="space-y-1.5">
							<label htmlFor="adjust-value" className="block text-sm font-medium">Value</label>
						<div className="relative">
							<Input id="adjust-value"
								type="number"
								min="1"
								value={adjustmentValue || ""}
								onChange={(e) => setAdjustmentValue(Math.max(1, Number(e.target.value)))}
								className="h-9 pr-9 tabular-nums"
							/>
							<span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-semibold pointer-events-none">
								{adjustmentType === "percentage" ? "%" : "Rs."}
							</span>
						</div>
					</div>

					</div>
					<div className="mt-auto flex flex-wrap gap-2">
						{!isPreviewActive ? (
							<Button
								type="button"
								onClick={handleApplyPreview}
								className="flex-1 h-9"
							>
								<Eye className="size-3.5" /> Preview changes
							</Button>
						) : (
							<>
								<Button
									type="button"
									variant="outline"
									onClick={handleCancelPreview}
									className="h-9"
								>
									Close preview
								</Button>
								<Button
									type="button"
									disabled={isSaving || !selectedIds.length || !preview.data || preview.isError}
									onClick={handleSavePrices}
									className="flex-1 h-9"
								>
									{isSaving ? (
										<>
											<Spinner className="size-3.5 animate-spin" />
											<span>Saving...</span>
										</>
									) : (
										<>
											<Check className="size-3.5 stroke-[3]" />
											<span>Apply prices ({impactSummary.count})</span>
										</>
									)}
								</Button>
							</>
						)}
					</div>
				</Card>
			</div>
			{preview.isError || facets.isError ? <p role="alert">Unable to load pricing data</p> : isLoading ? (
				<Card role="status" className="items-center p-10"><Spinner />Loading products...</Card>
			) : !isPreviewActive ? (
				<Card className="items-center gap-2 border-dashed px-4 py-10 text-center shadow-none">
					<Boxes className="mb-1 size-7 text-muted-foreground" />
					<h2 className="font-semibold">Price comparison</h2>
					<p className="text-sm text-muted-foreground">Preview changes to compare prices and choose which products to update.</p>
				</Card>
			) : (
				<Card className="min-w-0 gap-0 py-0">
					<div className="flex flex-wrap items-center justify-between gap-3 border-b p-5">
						<div>
							<h2 className="flex items-center gap-2 font-semibold">Price comparison <Badge variant="secondary">{total} matches</Badge></h2>
							<p className="mt-1 text-sm text-muted-foreground">Select all applies to this page only.</p>
						</div>
						<div className="flex flex-wrap items-center gap-3 text-sm tabular-nums">
							<Badge variant="outline">{selectedIds.length} selected across pages</Badge>
							{selectedIds.length > 0 && <>
								<span>Average Rs. {impactSummary.avgPrice.toLocaleString()} &rarr; <strong>Rs. {impactSummary.newAvgPrice.toLocaleString()}</strong></span>
								<span>Total change {impactSummary.diffSum > 0 ? "+" : ""}Rs. {impactSummary.diffSum.toLocaleString()}</span>
							</>}
						</div>
					</div>
					<div className="overflow-x-auto">
						<Table className="min-w-[950px]">
							<TableHeader>
								<TableRow className="bg-muted/50 hover:bg-muted/50">
									<TableHead className="w-10 px-3 text-center">
										<Checkbox
											checked={allSelected}
											indeterminate={someSelected}
											onCheckedChange={handleToggleSelectAll}
											aria-label="Select this page"
										/>
									</TableHead>
									<TableHead className="text-sm font-medium text-muted-foreground min-w-[220px]">
										Product
									</TableHead>
									<TableHead className="text-sm font-medium text-muted-foreground min-w-[130px]">
										Category
									</TableHead>
									<TableHead className="text-center text-sm font-medium text-muted-foreground w-[90px]">
										Type
									</TableHead>
									<TableHead className="text-sm font-medium text-muted-foreground min-w-[120px]">
										Bike Model
									</TableHead>
									<TableHead className="text-right text-sm font-medium text-muted-foreground w-[120px]">
										Current Price
									</TableHead>
									<TableHead className="text-right text-sm font-medium text-muted-foreground w-[160px]">
										Proposed price
									</TableHead>
									<TableHead className="text-center text-sm font-medium text-muted-foreground w-[100px]">
										Stock
									</TableHead>
								</TableRow>
							</TableHeader>

							<TableBody>
								{paginatedProducts.length > 0 ? (
									paginatedProducts.map((p) => {
										const isSelected = selectedIds.includes(p.id);
										const newPrice = calculateNewPrice(p.price);
										const priceDiff = newPrice - p.price;

										return (
											<TableRow
												key={p.id}
												className={`transition-colors ${
													isSelected ? "bg-muted/40" : ""
												}`}
											>
												<TableCell className="px-3 text-center">
													<Checkbox
														checked={isSelected}
														onCheckedChange={() => handleToggleSelectOne(p.id)}
														aria-label={`Select ${p.name}`}
													/>
												</TableCell>

												<TableCell className="py-3">
													<div className="flex items-center gap-2.5">
														<div className="size-9 rounded-md border bg-muted/30 p-1 shrink-0 flex items-center justify-center overflow-hidden shadow-2xs">
															<Image
																src={p.imageUrl || "/logo.png"}
																alt={p.name}
																width={32}
																height={32}
																className="size-full object-contain"
															/>
														</div>
														<div className="flex flex-col gap-0.5 min-w-0">
															<span className="font-medium whitespace-normal break-words max-w-[240px]">
																{p.name}
															</span>
															<span className="text-xs text-muted-foreground">
																{p.sku}
															</span>
														</div>
													</div>
												</TableCell>

												<TableCell className="text-xs text-muted-foreground">
													{p.category}
												</TableCell>

												<TableCell className="text-center">
													<Badge variant="outline">{p.type}</Badge>
												</TableCell>

												<TableCell className="text-xs font-medium text-foreground">
													{p.bikeModel}
												</TableCell>

												<TableCell className="text-right tabular-nums">
													Rs. {p.price.toLocaleString()}
												</TableCell>

												{/* Updated Price Column */}
												<TableCell className="text-right tabular-nums">
													<div className="flex flex-col items-end gap-0.5">
														<span className="text-sm font-semibold text-foreground">
															Rs. {newPrice.toLocaleString()}
														</span>
														<span
															className={`text-xs font-medium flex items-center gap-0.5 ${
																priceDiff > 0
																	? "text-emerald-600 dark:text-emerald-400"
																	: priceDiff < 0
																	? "text-rose-600 dark:text-rose-400"
																	: "text-muted-foreground"
															}`}
														>
															{priceDiff > 0 ? (
																<ArrowUpRight className="size-3" />
															) : priceDiff < 0 ? (
																<ArrowDownRight className="size-3" />
															) : null}
															{priceDiff >= 0 ? "+" : ""}
															Rs. {priceDiff.toLocaleString()} ({p.price > 0 ? Math.round((priceDiff / p.price) * 100) : 0}%)
														</span>
													</div>
												</TableCell>

												<TableCell className="text-center">
													<span className="font-mono text-xs text-muted-foreground">
														{p.totalStock} {p.unit}
													</span>
												</TableCell>
											</TableRow>
										);
									})
								) : (
									<TableRow>
										<TableCell colSpan={8} className="h-32 text-center text-muted-foreground text-xs">
											No products match the selected price range or filter criteria.
										</TableCell>
									</TableRow>
								)}
							</TableBody>
						</Table>
					</div>

					{/* Pagination Controls (12 per page) */}
					{totalPages > 1 && (
						<div className="p-4 border-t flex flex-col @3xl:flex-row items-center justify-between gap-3">
							<span className="text-xs text-muted-foreground font-medium">
								Showing <strong className="text-foreground">{(currentPage - 1) * ITEMS_PER_PAGE + 1}</strong> to{" "}
								<strong className="text-foreground">{Math.min(currentPage * ITEMS_PER_PAGE, total)}</strong> of{" "}
								<strong className="text-foreground">{total}</strong> products
							</span>
							<Pagination className="justify-center sm:justify-end w-auto mx-0">
								<PaginationContent className="gap-1">
									<PaginationItem>
										<PaginationPrevious
											href="#"
											onClick={(e) => {
												e.preventDefault();
												changePage(Math.max(1,currentPage-1));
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
													onClick={(e) => {
														e.preventDefault();
														changePage(item);
													}}
													isActive={currentPage === item}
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
												changePage(Math.min(totalPages,currentPage+1));
											}}
											className={currentPage === totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
										/>
									</PaginationItem>
								</PaginationContent>
							</Pagination>
						</div>
					)}
				</Card>
			)}
		</div>
	);
}
