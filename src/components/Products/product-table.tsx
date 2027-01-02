"use client";

import Link from "next/link";
import Image from "next/image";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import {
	Eye,
	Plus,
	Trash2,
	AlertCircle,
	CheckCircle2,
	PencilLine,
	Star,
} from "lucide-react";
import type { ProductItem } from "./types";

interface ProductTableProps {
	products: ProductItem[];
	selectedIds: string[];
	onToggleSelectAll: () => void;
	onToggleSelectOne: (id: string) => void;
	onViewProduct: (product: ProductItem) => void;
	onAddStock?: (product: ProductItem) => void;
	onDeleteProduct: (product: ProductItem) => void;
}

export function ProductTable({
	products,
	selectedIds,
	onToggleSelectAll,
	onToggleSelectOne,
	onViewProduct,
	onAddStock,
	onDeleteProduct,
}: ProductTableProps) {
	const queryClient = useQueryClient();

	const handleTogglePin = async (product: ProductItem) => {
		try {
			const res = await fetch("/api/products/pin", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ productId: product.id, isPinned: !product.isPinned }),
			});
			if (res.ok) {
				queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			}
		} catch {
			// ignore
		}
	};
	const selectedOnPage = products.filter(product => selectedIds.includes(product.id)).length;
	const allSelected = products.length > 0 && selectedOnPage === products.length;
	const someSelected = selectedOnPage > 0 && !allSelected;

	const getStatusBadge = (status: ProductItem["status"]) => {
		switch (status) {
			case "In Stock":
				return (
					<Badge
						className="border-0 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-400 font-medium text-xs whitespace-nowrap"
						variant="outline"
					>
						<CheckCircle2 className="size-3 mr-1" />
						In Stock
					</Badge>
				);
			case "Low Stock":
				return (
					<Badge
						className="border-0 bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:bg-amber-500/10 dark:text-amber-400 font-medium text-xs whitespace-nowrap"
						variant="outline"
					>
						<AlertCircle className="size-3 mr-1" />
						Low Stock
					</Badge>
				);
			case "Out of Stock":
				return (
					<Badge
						className="border-0 bg-rose-500/15 text-rose-700 hover:bg-rose-500/25 dark:bg-rose-500/10 dark:text-rose-400 font-medium text-xs whitespace-nowrap"
						variant="outline"
					>
						Out of Stock
					</Badge>
				);
			default:
				return <Badge variant="secondary">{status}</Badge>;
		}
	};

	return (
		<Table className="min-w-[900px]">
			<TableHeader>
				<TableRow className="bg-muted/40 hover:bg-muted/40 [&>th]:h-11 [&>th]:px-3 [&>th]:text-muted-foreground">
					<TableHead className="w-12 text-center">
						<Checkbox checked={allSelected} indeterminate={someSelected} onCheckedChange={onToggleSelectAll}
							aria-label="Select this page" />
					</TableHead>
					<TableHead className="min-w-60">Product</TableHead>
					<TableHead className="min-w-40">Bike model / Category</TableHead>
					<TableHead className="text-right">Wholesale price</TableHead>
					<TableHead className="text-right">Stock</TableHead>
					<TableHead className="text-center">Status</TableHead>
					<TableHead className="text-right">Actions</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{products.length > 0 ? (
					products.map((product) => {
						const isSelected = selectedIds.includes(product.id);
						const activeStock = product.totalStock;
						const activeStatus: ProductItem["status"] = activeStock <= 0
								? "Out of Stock"
								: activeStock <= product.lowStockThreshold
								? "Low Stock"
								: "In Stock";

						return (
							<TableRow
								key={product.id}
								className={`hover:bg-muted/50 transition-colors ${
									isSelected ? "bg-primary/[0.03]" : ""
								}`}
							>
								{/* Checkbox Single */}
								<TableCell className="h-16 px-3 text-center">
									<Checkbox
										checked={isSelected}
										onCheckedChange={() => onToggleSelectOne(product.id)}
										aria-label={`Select ${product.name}`}
										className="cursor-pointer"
									/>
								</TableCell>

								{/* Product Image, Name & SKU */}
								<TableCell className="h-16 px-4">
									<div className="flex items-center gap-3">
										<div className="size-11 rounded-lg border bg-muted/30 p-1 shrink-0 flex items-center justify-center overflow-hidden shadow-2xs group-hover:border-primary/40 transition-colors">
											<Image
												src={product.imageUrl || "/logo.png"}
												alt={product.name}
												width={40}
												height={40}
												className="size-full object-contain"
											/>
										</div>
										<div className="flex flex-col min-w-0">
											<span className="font-medium whitespace-normal wrap-anywhere max-w-[360px]" title={product.name}>
												{product.name}
											</span>
											<div className="flex flex-wrap items-center gap-2 mt-1">
												<span className="text-xs text-muted-foreground">
													{product.sku}
												</span>
												<Badge variant="outline" className="text-xs text-muted-foreground">{product.type || "Both"}</Badge>
												{product.groupCode && <Badge variant="secondary">{product.groupCode==="none" ? "Unassigned" : "Group "+product.groupCode}</Badge>}
											</div>
										</div>
									</div>
								</TableCell>

								<TableCell className="px-3">
									<div className="max-w-56 whitespace-normal wrap-anywhere">{product.bikeModel}</div>
									<div className="mt-1 text-xs whitespace-normal text-muted-foreground">{product.category}</div>
								</TableCell>
								<TableCell className="px-3 text-right font-semibold tabular-nums">
									Rs. {product.price.toLocaleString()}
								</TableCell>
								<TableCell className="px-3 text-right tabular-nums">
									{activeStock.toLocaleString()} <span className="text-xs text-muted-foreground">{product.unit}</span>
								</TableCell>
								{/* Status */}
								<TableCell className="h-16 px-3 text-center">
									{getStatusBadge(activeStatus)}
								</TableCell>

								{/* Actions: View Details, Edit, Delete */}
								<TableCell className="h-16 px-4 text-right">
									<TooltipProvider>
										<div className="flex items-center justify-end gap-0.5">
											{/* 1. Restock / Add Stock Icon */}
											{onAddStock && (
												<Tooltip>
													<TooltipTrigger
														render={
															<Button
																aria-label="Restock / Add Quantity"
																size="icon"
																variant="ghost"
																className="size-8 text-muted-foreground hover:text-foreground"
																onClick={() => onAddStock(product)}
															/>
														}
													>
														<Plus className="size-3.5 stroke-[2.5]" />
													</TooltipTrigger>
													<TooltipContent className="text-xs">Add Stock / Restock</TooltipContent>
												</Tooltip>
											)}

											{/* Pin Priority Star Icon */}
											<Tooltip>
												<TooltipTrigger
													render={
														<Button
															aria-label={product.isPinned ? "Unpin Priority" : "Pin to Top of Search"}
															size="icon"
															variant="ghost"
															className={`size-8 rounded-lg cursor-pointer ${
																product.isPinned
																	? "text-amber-500 border-amber-400/60 bg-amber-500/10"
																	: "text-muted-foreground hover:text-amber-500"
															}`}
															onClick={() => handleTogglePin(product)}
														/>
													}
												>
													<Star className={`size-3.5 ${product.isPinned ? "fill-amber-500" : ""}`} />
												</TooltipTrigger>
												<TooltipContent className="text-xs">
													{product.isPinned ? "Pinned to Top (Click to Unpin)" : "Pin to Top of Search"}
												</TooltipContent>
											</Tooltip>

											{/* 2. View Icon */}
											<Tooltip>
												<TooltipTrigger
													render={
														<Button
															aria-label="View Product Details"
															size="icon"
															variant="ghost"
															className="size-8 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
															onClick={() => onViewProduct(product)}
														/>
													}
												>
													<Eye className="size-3.5" />
												</TooltipTrigger>
												<TooltipContent className="text-xs">View Product Details</TooltipContent>
											</Tooltip>

											{/* 2. Update / Edit Product Icon */}
											<Tooltip>
												<TooltipTrigger
													render={
														<Button
															aria-label="Update Product"
															size="icon"
															variant="ghost"
															className="size-8 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
															render={<Link href={`/dashboard/products/edit/${product.id}`} />}
															nativeButton={false}
														/>
													}
												>
													<PencilLine className="size-3.5 " />
												</TooltipTrigger>
												<TooltipContent className="text-xs">Update Product</TooltipContent>
											</Tooltip>

											{/* 3. Delete Icon */}
											<Tooltip>
												<TooltipTrigger
													render={
														<Button
															aria-label="Delete Product"
															size="icon"
															variant="ghost"
															className="size-8 rounded-lg text-muted-foreground hover:text-destructive hover:border-destructive/40 cursor-pointer"
															onClick={() => onDeleteProduct(product)}
														/>
													}
												>
													<Trash2 className="size-3.5" />
												</TooltipTrigger>
												<TooltipContent className="text-xs">Delete Product</TooltipContent>
											</Tooltip>
										</div>
									</TooltipProvider>
								</TableCell>
							</TableRow>
						);
					})
				) : (
					<TableRow>
						<TableCell colSpan={7} className="h-32 text-center text-muted-foreground text-sm">
							No products match the selected criteria or search.
						</TableCell>
					</TableRow>
				)}
			</TableBody>
		</Table>
	);
}
