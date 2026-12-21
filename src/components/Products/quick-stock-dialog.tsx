"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogDescription,
	DialogFooter,
	DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Minus, Equal, Store } from "lucide-react";
import type { ProductItem } from "./types";

interface QuickStockDialogProps {
	product: ProductItem | null;
	isOpen: boolean;
	onClose: () => void;
	onAddStock: (
		productId: string,
		branchId: "main" | "branch-2" | "branch-3",
		adjustment: { quantityChange?: number; newQuantity?: number }
	) => void;
}

type StockAdjustMode = "add" | "deduct" | "set";

export function QuickStockDialog({ product, isOpen, onClose, onAddStock }: QuickStockDialogProps) {
	const [selectedBranch, setSelectedBranch] = useState<"main" | "branch-2" | "branch-3">("main");
	const [mode, setMode] = useState<StockAdjustMode>("add");
	const [qtyInput, setQtyInput] = useState<string>("10");
	const [branchesList, setBranchesList] = useState<{ id: string; name: string; shortName: string }[]>([]);

	useEffect(() => {
		if (!isOpen) return;
		setMode("add");
		setQtyInput("10");
		if (branchesList.length === 0) {
			fetch("/api/branches")
				.then((r) => r.json())
				.then((res) => {
					if (res.success && Array.isArray(res.data)) {
						setBranchesList(res.data);
					}
				})
				.catch(() => {});
		}
	}, [isOpen, branchesList.length]);

	if (!product) return null;

	const currentBranchStock = product.branches.find((b) => b.branchId === selectedBranch)?.stock ?? 0;
	const parsedQty = parseInt(qtyInput, 10);
	const isValidQty = !isNaN(parsedQty) && (mode === "set" ? parsedQty >= 0 : parsedQty > 0);
	const previewNewStock = !isValidQty
		? currentBranchStock
		: mode === "add"
		? currentBranchStock + parsedQty
		: mode === "deduct"
		? Math.max(0, currentBranchStock - parsedQty)
		: Math.max(0, parsedQty);

	const handleSave = (e: React.FormEvent) => {
		e.preventDefault();
		if (!isValidQty) return;

		if (mode === "set") {
			onAddStock(product.id, selectedBranch, { newQuantity: parsedQty });
		} else {
			const delta = mode === "add" ? parsedQty : -parsedQty;
			onAddStock(product.id, selectedBranch, { quantityChange: delta });
		}
		onClose();
	};

	const branchOptions =
		branchesList.length > 0
			? branchesList
			: product.branches.map((b) => ({
					id: b.branchId,
					name: b.branchName,
					shortName: b.branchName,
			  }));

	return (
		<Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<div className="flex items-center gap-3">
						<div className="size-12 rounded-lg border bg-muted/30 p-1.5 shrink-0 flex items-center justify-center overflow-hidden shadow-2xs">
							<Image
								src={product.imageUrl || "/logo.png"}
								alt={product.name}
								width={40}
								height={40}
								className="size-full object-contain"
							/>
						</div>
						<div>
							<DialogTitle className="text-base font-semibold">
								Adjust Branch Stock
							</DialogTitle>
							<DialogDescription className="text-xs text-muted-foreground line-clamp-1">
								{product.name} ({product.sku})
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				<form onSubmit={handleSave} className="space-y-4 py-2">
					{/* Adjustment Mode Switcher */}
					<div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-muted/50 border">
						<button
							type="button"
							onClick={() => {
								setMode("add");
								setQtyInput("10");
							}}
							className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
								mode === "add"
									? "bg-background text-emerald-700 dark:text-emerald-400 shadow-2xs border border-emerald-500/30"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							<Plus className="size-3.5" />
							Add (+)
						</button>
						<button
							type="button"
							onClick={() => {
								setMode("deduct");
								setQtyInput("1");
							}}
							className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
								mode === "deduct"
									? "bg-background text-rose-700 dark:text-rose-400 shadow-2xs border border-rose-500/30"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							<Minus className="size-3.5" />
							Minus (-)
						</button>
						<button
							type="button"
							onClick={() => {
								setMode("set");
								setQtyInput(String(currentBranchStock));
							}}
							className={`py-1.5 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
								mode === "set"
									? "bg-background text-primary shadow-2xs border border-primary/30"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							<Equal className="size-3.5" />
							Set Exact
						</button>
					</div>

					<div className="space-y-1.5">
						<Label className="text-xs font-medium">Select Branch Godown</Label>
						<div className="grid grid-cols-1 gap-2">
							{branchOptions.map((br) => {
								const isSelected = selectedBranch === br.id;
								const curStock = product.branches.find((b) => b.branchId === br.id)?.stock ?? 0;

								return (
									<button
										key={br.id}
										type="button"
										onClick={() => {
											const nextBranch = br.id as "main" | "branch-2" | "branch-3";
											setSelectedBranch(nextBranch);
											if (mode === "set") {
												const nextCur = product.branches.find((b) => b.branchId === nextBranch)?.stock ?? 0;
												setQtyInput(String(nextCur));
											}
										}}
										className={`flex items-center justify-between p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
											isSelected
												? "border-primary bg-primary/[0.04] ring-1 ring-primary"
												: "border-border hover:bg-muted/50"
										}`}
									>
										<div className="flex items-center gap-2.5">
											<Store className="size-4 text-muted-foreground" />
											<span className="text-xs font-medium text-foreground">{br.name}</span>
										</div>
										<span className="text-xs font-mono text-muted-foreground">Current: {curStock}</span>
									</button>
								);
							})}
						</div>
					</div>

					<div className="space-y-1.5">
						<div className="flex items-center justify-between">
							<Label htmlFor="stock-qty" className="text-xs font-medium">
								{mode === "add"
									? `Quantity to Add (${product.unit})`
									: mode === "deduct"
									? `Quantity to Minus / Deduct (${product.unit})`
									: `New Exact Stock (${product.unit})`}
							</Label>
							<span className="text-[11px] font-mono text-muted-foreground">
								{currentBranchStock} &rarr;{" "}
								<strong
									className={
										previewNewStock > currentBranchStock
											? "text-emerald-600"
											: previewNewStock < currentBranchStock
											? "text-rose-600"
											: "text-foreground"
									}
								>
									{previewNewStock}
								</strong>
							</span>
						</div>
						<Input
							id="stock-qty"
							type="number"
							min={mode === "set" ? 0 : 1}
							value={qtyInput}
							onChange={(e) => setQtyInput(e.target.value)}
							className="h-9 font-mono font-bold"
							placeholder={mode === "set" ? "e.g. 47" : "e.g. 25"}
							required
						/>
					</div>

					<DialogFooter className="gap-2 sm:gap-0 pt-2 border-t">
						<DialogClose render={<Button type="button" size="sm" variant="outline" className="cursor-pointer">Cancel</Button>} />
						<Button
							type="submit"
							size="sm"
							variant={mode === "deduct" ? "destructive" : "default"}
							className="cursor-pointer font-semibold"
						>
							{mode === "add"
								? "Add to Inventory"
								: mode === "deduct"
								? "Deduct from Inventory"
								: "Set Exact Stock"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

