"use client";

import Link from "next/link";
import React, { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import {
	FileSpreadsheet,
	Upload,
	CheckCircle2,
	AlertTriangle,
	Loader2,
	Search,
	Package,
	ArrowRight,
	Check,
	ArrowLeft,
	SlidersHorizontal,
	RefreshCw,
	X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

type MatchStatus = "new" | "price_changed" | "same_price";
type SchemeStatus = "new_scheme" | "scheme_changed" | "same_scheme" | "none";
type FilterTab = "all" | MatchStatus | "scheme_changes";
type TargetField = "wholesale" | "retail" | "cost";

interface SchemeSnapshot {
	id?: string;
	buyQuantity: number;
	freeQuantity: number;
	title?: string;
}

interface ParsedExcelRow {
	sku: string;
	name: string;
	urduName: string;
	bikeModel: string;
	category: string;
	price: number;
	ctnQty: number;
	qtyScheme: number;
	focScheme: number;
}

interface ComparedRow extends ParsedExcelRow {
	status: MatchStatus;
	currentPrice: number | null;
	existingProductId: string | null;
	existingName: string | null;
	imageUrl: string;
	schemeStatus: SchemeStatus;
	currentScheme: SchemeSnapshot | null;
	incomingScheme: SchemeSnapshot | null;
}

const KNOWN_CATEGORY_HINTS = ["70cc/125cc", "CNG RICKSHAW", "ELECTRIC VEHICLES", "FIT 150"];

function parseRowsFromSheetMatrix(matrix: unknown[][], sheetName: string): ParsedExcelRow[] {
	const deduped = new Map<string, ParsedExcelRow>();
	let currentCategory = "Spare Parts";
	let colIdx = {
		sku: 1,
		model: 2,
		name: 3,
		urdu: 4,
		ctnQty: 5,
		cp: 6,
		qty: 7,
		foc: 8,
	};
	let hasHeader = false;

	for (const [index, rawRow] of matrix.entries()) {
		if (!Array.isArray(rawRow)) continue;
		const cells = rawRow.map((c) => String(c ?? "").trim());
		const nonEmpty = cells.filter(Boolean);
		if (nonEmpty.length === 0) continue;

		// Detect category banner row (e.g. "2026-12-05 11:45:25,,,,,,,,70cc/125cc,")
		const upperJoined = nonEmpty.join(" ").toUpperCase();
		const matchedHint = KNOWN_CATEGORY_HINTS.find((h) => upperJoined.includes(h.toUpperCase()));
		if (matchedHint && nonEmpty.length <= 3) {
			currentCategory = matchedHint;
			continue;
		}
		if (
			cells[8] &&
			!cells[1] &&
			!cells[2] &&
			!cells[3] &&
			cells[8].toUpperCase() !== "FOC"
		) {
			currentCategory = cells[8];
			continue;
		}

		// Detect header row
		const lowerCells = cells.map((c) => c.toLowerCase().replace(/\s+/g, " "));
		const itemCodeIdx = lowerCells.findIndex(
			(c) => c === "item code" || c === "sku" || c === "code"
		);
		const nameIdx = lowerCells.findIndex((c) => c === "name" || c === "product name" || c === "item");
		if (itemCodeIdx !== -1 && nameIdx !== -1) {
			hasHeader = true;
			const modelIdx = lowerCells.findIndex((c) => c === "model" || c === "bike model");
			const cpIdx = lowerCells.findIndex(
				(c) => c === "cp" || c === "price" || c === "rate" || c === "wholesale"
			);
			if (cpIdx < 0) throw new Error(sheetName + ": Missing price column.");
			const ctnIdx = lowerCells.findIndex((c) => c.includes("ctn"));
			const qtyIdx = lowerCells.findIndex((c) => c === "qty");
			const focIdx = lowerCells.findIndex((c) => c === "foc");
			colIdx = {
				sku: itemCodeIdx,
				model: modelIdx !== -1 ? modelIdx : itemCodeIdx + 1,
				name: nameIdx,
				urdu: nameIdx + 1,
				ctnQty: ctnIdx !== -1 ? ctnIdx : nameIdx + 2,
				cp: cpIdx !== -1 ? cpIdx : nameIdx + 3,
				qty: qtyIdx !== -1 ? qtyIdx : nameIdx + 4,
				foc: focIdx !== -1 ? focIdx : nameIdx + 5,
			};
			continue;
		}

		// Skip metadata/banner rows before first header
		if (!hasHeader) continue;

		const sku = cells[colIdx.sku] || "";
		const name = cells[colIdx.name] || "";
		const location = sheetName + " row " + (index + 1);
		if (!sku || !name) throw new Error(location + ": Missing product code or name.");
		if (deduped.has(sku.toLowerCase())) throw new Error(location + ": Duplicate product code " + sku);
		if (sku.toLowerCase() === "item code" || sku.toLowerCase() === "sku") continue;

		const cleanedPrice = (cells[colIdx.cp] || "")
			.replace(/^(?:rs\.?|pkr)\s*/i, "")
			.trim();
		const price = Number(cleanedPrice.replace(/,/g, ""));
		if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(cleanedPrice) || !Number.isFinite(price) || price <= 0)
			throw new Error(location + ": Enter a positive price with up to two decimal places for " + sku);
		const urduRaw = cells[colIdx.urdu] || "";
		const urduName = urduRaw === "-" ? "" : urduRaw;

		const parsed: ParsedExcelRow = {
			sku,
			name,
			urduName,
			bikeModel: cells[colIdx.model] || "Universal",
			category: currentCategory,
			price,
			ctnQty: parseInt(cells[colIdx.ctnQty] || "0", 10) || 0,
			qtyScheme: parseInt(cells[colIdx.qty] || "0", 10) || 0,
			focScheme: parseInt(cells[colIdx.foc] || "0", 10) || 0,
		};

		deduped.set(sku.toLowerCase(), parsed);
	}

	return Array.from(deduped.values());
}

export function ExcelProductUploadView() {
	const queryClient = useQueryClient();
	const fileInputRef = useRef<HTMLInputElement>(null);

	const [fileName, setFileName] = useState<string>("");
	const [parsedRows, setParsedRows] = useState<ParsedExcelRow[]>([]);
	const [comparedRows, setComparedRows] = useState<ComparedRow[]>([]);
	const [selectedSkus, setSelectedSkus] = useState<Set<string>>(new Set());

	const [activeTab, setActiveTab] = useState<FilterTab>("all");
	const [searchInput, setSearchInput] = useState("");
	const [appliedSearchQuery, setAppliedSearchQuery] = useState("");
	const [targetField, setTargetField] = useState<TargetField>("wholesale");
	const [syncRetail, setSyncRetail] = useState(false);
	const [syncSchemes, setSyncSchemes] = useState(true);

	const [isParsing, setIsParsing] = useState(false);
	const [isComparing, setIsComparing] = useState(false);
	const [isApplying, setIsApplying] = useState(false);
	const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());
	const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

	const isBusy = isParsing || isComparing || isApplying;

	const runDbComparison = async (rows: ParsedExcelRow[], field: TargetField) => {
		if (rows.length === 0) return;
		setIsComparing(true);
		setNotice(null);

		try {
			const res = await fetch("/api/products/excel-upload/preview", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					targetField: field,
					items: rows.map((r) => ({
						sku: r.sku,
						price: r.price,
						qtyScheme: r.qtyScheme,
						focScheme: r.focScheme,
					})),
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to compare products with database");
			}

			const resultMap = new Map<string, any>(
				(json.results || []).map((r: any) => [String(r.sku).trim().toLowerCase(), r])
			);

			const merged: ComparedRow[] = rows.map((row) => {
				const match = resultMap.get(row.sku.trim().toLowerCase());
				return {
					...row,
					status: (match?.status || "new") as MatchStatus,
					currentPrice: match?.currentPrice ?? null,
					existingProductId: match?.existingProductId ?? null,
					existingName: match?.existingName ?? null,
					imageUrl: match?.imageUrl || "",
					schemeStatus: (match?.schemeStatus || "none") as SchemeStatus,
					currentScheme: match?.currentScheme ?? null,
					incomingScheme: match?.incomingScheme ?? null,
				};
			});

			setComparedRows(merged);
			setBrokenImages(new Set());

			// Auto-select Price Changed and Scheme Changed / New Scheme rows
			const initialSelected = new Set<string>();
			for (const r of merged) {
				if (
					r.status === "price_changed" ||
					r.schemeStatus === "scheme_changed" ||
					r.schemeStatus === "new_scheme"
				) {
					initialSelected.add(r.sku);
				}
			}
			setSelectedSkus(initialSelected);
		} catch (err: any) {
			setNotice({ type: "error", text: err?.message || "Database comparison failed" });
		} finally {
			setIsComparing(false);
		}
	};

	const handleFileChange = async (file: File | undefined) => {
		if (!file || isBusy) return;
		setNotice(null);

		const lowerName = file.name.toLowerCase();
		if (lowerName.endsWith(".pdf")) {
			setNotice({
				type: "error",
				text: "PDF files cannot be imported directly. Please upload an Excel (.xlsx, .xls) or CSV (.csv) price list.",
			});
			return;
		}
		if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".xls") && !lowerName.endsWith(".csv")) {
			setNotice({
				type: "error",
				text: "Unsupported file type. Please upload .xlsx, .xls, or .csv.",
			});
			return;
		}

		setParsedRows([]);
		setIsParsing(true);
		setFileName(file.name);
		setComparedRows([]);
		setSelectedSkus(new Set());

		try {
			const XLSX = await import("xlsx");
			const buffer = await file.arrayBuffer();
			const workbook = XLSX.read(buffer, { type: "array" });

			const allParsed: ParsedExcelRow[] = [];
			for (const sheetName of workbook.SheetNames) {
				const sheet = workbook.Sheets[sheetName];
				const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }) as unknown[][];
				const sheetRows = parseRowsFromSheetMatrix(matrix, sheetName);
				allParsed.push(...sheetRows);
			}

			// Deduplicate across sheets
			const dedupedMap = new Map<string, ParsedExcelRow>();
			for (const r of allParsed) {
				if (dedupedMap.has(r.sku.toLowerCase())) throw new Error("Duplicate product code across sheets: " + r.sku);
				dedupedMap.set(r.sku.toLowerCase(), r);
			}
			const finalRows = Array.from(dedupedMap.values());

			if (finalRows.length === 0) {
				setParsedRows([]);
				setNotice({
					type: "error",
					text: "No valid product rows found. Make sure the sheet has ITEM CODE, NAME, and CP columns.",
				});
				return;
			}

			setParsedRows(finalRows);
			setIsParsing(false);
			await runDbComparison(finalRows, targetField);
		} catch (err: any) {
			console.error("Excel parse error:", err);
			setNotice({ type: "error", text: err?.message || "Failed to read Excel/CSV file." });
		} finally {
			setIsParsing(false);
		}
	};

	const handleTargetFieldChange = async (val: string | null) => {
		if (!val) return;
		const nextField = val as TargetField;
		setTargetField(nextField);
		if (parsedRows.length > 0) {
			await runDbComparison(parsedRows, nextField);
		}
	};

	const counts = useMemo(() => {
		return {
			all: comparedRows.length,
			new: comparedRows.filter((r) => r.status === "new").length,
			price_changed: comparedRows.filter((r) => r.status === "price_changed").length,
			same_price: comparedRows.filter((r) => r.status === "same_price").length,
			scheme_changes: comparedRows.filter(
				(r) => r.schemeStatus === "new_scheme" || r.schemeStatus === "scheme_changed"
			).length,
		};
	}, [comparedRows]);

	const filteredRows = useMemo(() => {
		const q = appliedSearchQuery.trim().toLowerCase();
		return comparedRows.filter((row) => {
			if (activeTab === "scheme_changes") {
				if (row.schemeStatus !== "new_scheme" && row.schemeStatus !== "scheme_changed") {
					return false;
				}
			} else if (activeTab !== "all" && row.status !== activeTab) {
				return false;
			}
			if (!q) return true;
			return (
				row.sku.toLowerCase().includes(q) ||
				row.name.toLowerCase().includes(q) ||
				row.bikeModel.toLowerCase().includes(q) ||
				row.category.toLowerCase().includes(q)
			);
		});
	}, [comparedRows, activeTab, appliedSearchQuery]);

	const allFilteredSelected =
		filteredRows.length > 0 && filteredRows.every((r) => selectedSkus.has(r.sku));

	const toggleSelectAllFiltered = () => {
		if (isBusy) return;
		setSelectedSkus((prev) => {
			const next = new Set(prev);
			if (allFilteredSelected) {
				for (const r of filteredRows) next.delete(r.sku);
			} else {
				for (const r of filteredRows) next.add(r.sku);
			}
			return next;
		});
	};

	const selectOnlyStatus = (status: MatchStatus) => {
		if (isBusy) return;
		const next = new Set<string>();
		for (const r of comparedRows) {
			if (r.status === status) next.add(r.sku);
		}
		setSelectedSkus(next);
		setActiveTab(status);
	};

	const selectOnlySchemeChanges = () => {
		if (isBusy) return;
		const next = new Set<string>();
		for (const r of comparedRows) {
			if (r.schemeStatus === "new_scheme" || r.schemeStatus === "scheme_changed") {
				next.add(r.sku);
			}
		}
		setSelectedSkus(next);
		setActiveTab("scheme_changes");
	};

	const selectNewAndChanged = () => {
		if (isBusy) return;
		const next = new Set<string>();
		for (const r of comparedRows) {
			if (
				r.status === "new" ||
				r.status === "price_changed" ||
				r.schemeStatus === "new_scheme" ||
				r.schemeStatus === "scheme_changed"
			) {
				next.add(r.sku);
			}
		}
		setSelectedSkus(next);
		setActiveTab("all");
	};

	const clearSelection = () => {
		if (isBusy) return;
		setSelectedSkus(new Set());
	};

	const toggleRow = (sku: string) => {
		if (isBusy) return;
		setSelectedSkus((prev) => {
			const next = new Set(prev);
			if (next.has(sku)) next.delete(sku);
			else next.add(sku);
			return next;
		});
	};

	const handleApplySelected = async () => {
		if (isBusy || selectedSkus.size === 0) return;

		const itemsToApply = comparedRows.filter((r) => selectedSkus.has(r.sku));
		if (itemsToApply.length === 0) return;

		setIsApplying(true);
		setNotice(null);

		try {
			const res = await fetch("/api/products/excel-upload/apply", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					targetField,
					syncRetailWithWholesale: targetField === "wholesale" && syncRetail,
					syncSchemes,
					items: itemsToApply.map((it) => ({
						sku: it.sku,
						name: it.name,
						bikeModel: it.bikeModel,
						category: it.category,
						price: it.price,
						qtyScheme: it.qtyScheme,
						focScheme: it.focScheme,
					})),
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) {
				throw new Error(json.error || "Failed to apply changes");
			}

			await queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			await queryClient.invalidateQueries({ queryKey: queryKeys.tradeSchemes.all });
			await runDbComparison(parsedRows, targetField);

			setNotice({
				type: "success",
				text: json.message || "Selected products and prices updated across the system.",
			});
		} catch (err: any) {
			setNotice({ type: "error", text: err?.message || "Failed to apply changes" });
		} finally {
			setIsApplying(false);
		}
	};

	const handleSearchSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		setAppliedSearchQuery(searchInput.trim());
	};

	const handleClearSearch = () => {
		setSearchInput("");
		setAppliedSearchQuery("");
	};

	const handleReset = () => {
		if (isBusy) return;
		setFileName("");
		setParsedRows([]);
		setComparedRows([]);
		setSelectedSkus(new Set());
		setSearchInput("");
		setAppliedSearchQuery("");
		setActiveTab("all");
		setNotice(null);
		if (fileInputRef.current) fileInputRef.current.value = "";
	};

	const priceLabels = { wholesale: "Wholesale price (CP)", retail: "Retail price", cost: "Cost price" };
	const filters = [
		["all", "All products"],
		["new", "New"],
		["price_changed", "Price changes"],
		["same_price", "Same price"],
		["scheme_changes", "Scheme changes"],
	] as const;

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
						<FileSpreadsheet className="size-6" />
					</div>
					<h1 className="text-2xl font-semibold tracking-tight">Excel product upload</h1>
				</div>
				<Button variant="outline" render={<Link href="/dashboard/products" />} nativeButton={false}>
					<ArrowLeft /> Products
				</Button>
			</header>
			<div className="grid gap-4 @5xl:grid-cols-[minmax(0,1.6fr)_minmax(360px,1fr)]">
				<Card className="min-w-0 gap-4 p-5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h2 className="flex items-center gap-2 font-semibold"><Upload className="size-4 text-primary" />Price list</h2>
						<div className="flex gap-1.5">
							{["XLSX", "XLS", "CSV"].map(ext => <Badge key={ext} variant="outline" className="text-muted-foreground">{ext}</Badge>)}
						</div>
					</div>
					<div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/20 px-4 py-6 text-center">
						<FileSpreadsheet className="size-7 text-muted-foreground" />
						<div className="max-w-full space-y-1">
							<p className="wrap-anywhere text-sm font-medium">{fileName || "Choose an Excel or CSV price list"}</p>
							<p className="text-sm text-muted-foreground">Use columns ITEM CODE, MODEL, NAME and CP.</p>
						</div>
						<div className="flex flex-wrap justify-center gap-2">
							<input
								ref={fileInputRef}
								id="excel-file-input"
								type="file"
								accept=".xlsx,.xls,.csv"
								disabled={isBusy}
								onChange={(e) => handleFileChange(e.target.files?.[0])}
								hidden
							/>
							<Button
								type="button"
								variant="default"
								size="sm"
								disabled={isBusy}
								onClick={() => fileInputRef.current?.click()}
								className="h-9"
							>
								{isParsing ? (
									<>
										<Loader2 className="size-3.5 animate-spin" />
										Reading...
									</>
								) : (
									<>
										<Upload className="size-3.5" />
										{fileName ? "Replace file" : "Choose file"}
									</>
								)}
							</Button>

							{fileName && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={isBusy}
									onClick={handleReset}
									className="h-9"
								>
									<X className="size-3.5" />
									Clear
								</Button>
							)}
						</div>
					</div>
				</Card>
				<Card className="min-w-0 gap-4 p-5">
					<h2 className="flex items-center gap-2 font-semibold"><SlidersHorizontal className="size-4 text-primary" />Import settings</h2>
					<div className="space-y-2">
						<label htmlFor="target-price-field" className="block text-sm font-medium">Price to update</label>
						<Select value={targetField} onValueChange={handleTargetFieldChange} disabled={isBusy}>
							<SelectTrigger id="target-price-field" className="h-9! w-full">
								<SelectValue>{priceLabels[targetField]}</SelectValue>
							</SelectTrigger>
							<SelectContent>
								{Object.entries(priceLabels).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
							</SelectContent>
						</Select>
					</div>
					<div className="divide-y rounded-xl border px-3">
						{targetField === "wholesale" && (
							<label className="flex cursor-pointer items-center gap-3 py-3 text-sm font-medium">
								<Checkbox
									checked={syncRetail}
									onCheckedChange={(v) => setSyncRetail(Boolean(v))}
									disabled={isBusy}
								/>
								<span>Match retail prices to wholesale</span>
							</label>
						)}

						<label className="flex cursor-pointer items-center gap-3 py-3 text-sm font-medium">
							<Checkbox
								checked={syncSchemes}
								onCheckedChange={(v) => setSyncSchemes(Boolean(v))}
								disabled={isBusy}
							/>
							<span>Update trade schemes</span>
						</label>
					</div>
				</Card>
			</div>
			{notice && (
				<div
					role="status"
					aria-live="polite"
					className={`p-3 rounded-xl border text-sm flex items-center gap-2 ${
						notice.type === "success"
							? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
							: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
					}`}
				>
					{notice.type === "success" ? (
						<CheckCircle2 className="size-4 shrink-0" />
					) : (
						<AlertTriangle className="size-4 shrink-0" />
					)}
					<span className="font-medium">{notice.text}</span>
				</div>
			)}
			{!isComparing && !comparedRows.length && !notice && (
				<Card className="items-center gap-2 px-4 py-9 text-center shadow-none">
					<Package className="mb-1 size-7 text-muted-foreground" />
					<h2 className="font-semibold">Product preview</h2>
					<p className="text-sm text-muted-foreground">{isParsing ? "Reading your price list..." : "Review new products, prices and schemes before applying changes."}</p>
				</Card>
			)}
			{(isComparing || comparedRows.length > 0) && (
				<Card className="min-w-0 gap-0 py-0">
					<div className="space-y-4 border-b p-5">
						<div className="flex flex-wrap items-center justify-between gap-3">
							<div>
								<h2 className="font-semibold">Product preview</h2>
								<p className="text-sm text-muted-foreground">{filteredRows.length} shown &middot; {selectedSkus.size} selected across all filters</p>
							</div>

							<Button
								type="button"
								size="sm"
								disabled={isBusy || selectedSkus.size === 0}
								onClick={handleApplySelected}
								className="h-9"
							>
								{isApplying ? (
									<>
										<Loader2 className="size-3.5 animate-spin" />
										Applying ({selectedSkus.size.toLocaleString()})...
									</>
								) : (
									<>
										<Check className="size-3.5" />
										Apply changes ({selectedSkus.size.toLocaleString()})
									</>
								)}
							</Button>
						</div>
						<div role="group" aria-label="Filter products" className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
							{filters.map(([key, label]) => (
								<Button key={key} variant="ghost" disabled={isBusy} aria-pressed={activeTab === key}
									onClick={() => setActiveTab(key)} className="text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
									{label} <Badge variant="secondary" className="tabular-nums">{isComparing ? "..." : counts[key]}</Badge>
								</Button>
							))}
						</div>
						<div className="flex flex-wrap items-center justify-between gap-3">
							<search className="min-w-0 flex-1 basis-72 max-w-md">
								<form onSubmit={handleSearchSubmit} className="flex items-center gap-1.5">
									<div className="relative min-w-0 flex-1">
										<label htmlFor="excel-preview-search" className="sr-only">
											Filter uploaded products
										</label>
										<Search className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
										<Input
											id="excel-preview-search"
											type="search"
											value={searchInput}
											onChange={(e) => setSearchInput(e.target.value)}
											placeholder="Search SKU, name, model..."
											autoCorrect="off"
											autoCapitalize="none"
											spellCheck={false}
											disabled={isBusy}
											className="h-8.5 pl-8.5 pr-7 text-xs bg-background"
										/>
										{(searchInput || appliedSearchQuery) && (
											<button
												type="button"
												onClick={handleClearSearch}
												disabled={isBusy}
												className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-muted-foreground hover:text-foreground cursor-pointer"
												aria-label="Clear search"
											>
												<X className="size-3.5" />
											</button>
										)}
									</div>
									<Button
										type="submit"
										variant="outline"
										size="sm"
										disabled={isBusy}
										className="h-8.5 px-2.5 text-xs font-semibold gap-1 shrink-0 cursor-pointer"
									>
										<Search className="size-3.5" />
										<span>Search</span>
									</Button>
								</form>
							</search>

							<div className="flex flex-wrap items-center gap-2">
								<span className="text-sm text-muted-foreground">Select</span>
								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={isBusy || counts.price_changed === 0}
									onClick={() => selectOnlyStatus("price_changed")}
									className="h-8.5 px-2.5 text-xs font-semibold border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 cursor-pointer whitespace-nowrap"
									title="Select only products with changed prices"
								>
									Changed ({counts.price_changed})
								</Button>

								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={isBusy || counts.new === 0}
									onClick={() => selectOnlyStatus("new")}
									className="h-8.5 px-2.5 text-xs font-semibold border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10 cursor-pointer whitespace-nowrap"
									title="Select only new products"
								>
									New ({counts.new})
								</Button>

								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={isBusy || counts.scheme_changes === 0}
									onClick={selectOnlySchemeChanges}
									className="h-8.5 px-2.5 text-xs font-semibold border-purple-500/40 text-purple-700 dark:text-purple-300 hover:bg-purple-500/10 cursor-pointer whitespace-nowrap"
									title="Select only products with new or changed schemes"
								>
									Schemes ({counts.scheme_changes})
								</Button>

								<Button
									type="button"
									variant="outline"
									size="sm"
									disabled={isBusy || counts.new + counts.price_changed + counts.scheme_changes === 0}
									onClick={selectNewAndChanged}
									className="h-8.5 px-2.5 text-xs font-semibold border-primary/40 text-primary hover:bg-primary/10 cursor-pointer whitespace-nowrap"
									title="Select new, price-changed, and scheme-changed products"
								>
									All changes
								</Button>

								{selectedSkus.size > 0 && (
									<Button
										type="button"
										variant="outline"
										size="icon"
										disabled={isBusy}
										onClick={clearSelection}
										className="size-8.5 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
										title={`Clear selection (${selectedSkus.size})`}
										aria-label="Clear selection"
									>
										<X className="size-3.5" />
									</Button>
								)}

								<Button
									type="button"
									variant="outline"
									size="icon"
									disabled={isBusy || parsedRows.length === 0}
									onClick={() => runDbComparison(parsedRows, targetField)}
									className="size-8.5 cursor-pointer shrink-0"
									title="Refresh comparison"
									aria-label="Refresh comparison"
								>
									<RefreshCw className={`size-3.5 ${isComparing ? "animate-spin" : ""}`} />
								</Button>
							</div>
						</div>
					</div>
					<div
						tabIndex={0}
						role="region"
						aria-label="Uploaded Excel Products Comparison Table"
						className="overflow-auto max-h-[560px]"
					>
						<table className="w-full min-w-[1040px] text-sm text-left border-collapse">
							<thead className="bg-muted text-muted-foreground font-semibold border-b sticky top-0 z-10">
								<tr>
									<th className="py-2.5 px-3 w-10 text-center">
										<Checkbox
											checked={allFilteredSelected}
											onCheckedChange={toggleSelectAllFiltered}
											disabled={isBusy || filteredRows.length === 0}
											aria-label="Select all filtered products"
										/>
									</th>
									<th className="py-2.5 px-2 w-12 text-center"><span className="sr-only">Image</span></th>
									<th className="py-2.5 px-3">SKU</th>
									<th className="py-2.5 px-3">Product Name</th>
									<th className="py-2.5 px-3">Model / Category</th>
									<th className="py-2.5 px-3 text-right">Current Price</th>
									<th className="py-2.5 px-3 text-right">File price</th>
									<th className="py-2.5 px-3 text-center">Buy + free</th>
									<th className="py-2.5 px-3 text-center">Status</th>
								</tr>
							</thead>
							<tbody className="divide-y divide-border">
								{isComparing ? (
									Array.from({ length: 8 }).map((_, i) => (
										<tr key={i}>
											<td className="py-3 px-3"><Skeleton className="h-4 w-4 mx-auto" /></td>
											<td className="py-3 px-2"><Skeleton className="h-8 w-8 rounded-md mx-auto" /></td>
											<td className="py-3 px-3"><Skeleton className="h-4 w-24" /></td>
											<td className="py-3 px-3"><Skeleton className="h-4 w-48" /></td>
											<td className="py-3 px-3"><Skeleton className="h-4 w-28" /></td>
											<td className="py-3 px-3"><Skeleton className="h-4 w-16 ml-auto" /></td>
											<td className="py-3 px-3"><Skeleton className="h-4 w-16 ml-auto" /></td>
											<td className="py-3 px-3"><Skeleton className="h-4 w-20 mx-auto" /></td>
											<td className="py-3 px-3"><Skeleton className="h-5 w-20 mx-auto rounded-full" /></td>
										</tr>
									))
								) : filteredRows.length === 0 ? (
									<tr>
										<td colSpan={9} className="py-12 text-center text-muted-foreground">
											No products match the active filter.
										</td>
									</tr>
								) : (
									filteredRows.map((row) => {
										const isChecked = selectedSkus.has(row.sku);
										const diff =
											row.currentPrice !== null ? row.price - row.currentPrice : null;

										return (
											<tr
												key={row.sku}
												className={`hover:bg-muted/30 transition-colors ${
													isChecked ? "bg-muted/40" : ""
												}`}
											>
												<td className="py-2.5 px-3 text-center">
													<Checkbox
														checked={isChecked}
														onCheckedChange={() => toggleRow(row.sku)}
														disabled={isBusy}
														aria-label={`Select ${row.name}`}
													/>
												</td>
												<td className="py-2.5 px-2 text-center">
													{row.imageUrl && !brokenImages.has(row.sku) ? (
														<img
															src={row.imageUrl}
															alt={row.name}
															onError={() =>
																setBrokenImages((prev) => {
																	const next = new Set(prev);
																	next.add(row.sku);
																	return next;
																})
															}
															className="size-8 rounded-md object-cover border mx-auto"
														/>
													) : (
														<div
															className="size-8 rounded-md border bg-muted/40 flex items-center justify-center mx-auto text-muted-foreground"
															title="No image"
														>
															<Package className="size-3.5 opacity-60" />
														</div>
													)}
												</td>
												<td className="py-2.5 px-3 text-xs text-muted-foreground whitespace-nowrap">
													{row.sku}
												</td>
												<td className="py-2.5 px-3">
													<div className="font-semibold text-foreground">{row.name}</div>
													{row.urduName && (
														<div className="text-xs text-muted-foreground" dir="rtl">
															{row.urduName}
														</div>
													)}
												</td>
												<td className="py-2.5 px-3">
													<div className="font-medium text-foreground">{row.bikeModel}</div>
													<div className="text-xs text-muted-foreground">{row.category}</div>
												</td>
												<td className="py-2.5 px-3 text-right tabular-nums text-muted-foreground whitespace-nowrap">
													{row.currentPrice !== null
														? `Rs. ${row.currentPrice.toLocaleString()}`
														: "—"}
												</td>
												<td className="py-2.5 px-3 text-right tabular-nums font-bold whitespace-nowrap">
													<div className="flex items-center justify-end gap-1.5">
														{row.status === "price_changed" && (
															<ArrowRight className="size-3 text-amber-600" />
														)}
														<span>Rs. {row.price.toLocaleString()}</span>
													</div>
													{diff !== null && Math.abs(diff) >= 0.01 && (
														<span
															className={`text-xs tabular-nums ${
																diff > 0 ? "text-emerald-600" : "text-rose-600"
															}`}
														>
															{diff > 0 ? "+" : ""}
															{diff.toLocaleString()}
														</span>
													)}
												</td>
												<td className="py-2.5 px-3 text-center whitespace-nowrap">
													{row.schemeStatus === "scheme_changed" && row.incomingScheme && row.currentScheme ? (
														<div className="flex flex-col items-center gap-0.5">
															<span className="text-xs tabular-nums text-muted-foreground line-through">
																{row.currentScheme.buyQuantity} + {row.currentScheme.freeQuantity}
															</span>
															<Badge variant="secondary">
																{row.incomingScheme.buyQuantity} + {row.incomingScheme.freeQuantity} Free
															</Badge>
														</div>
													) : row.schemeStatus === "new_scheme" && row.incomingScheme ? (
														<Badge className="text-xs tabular-nums bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
															+ {row.incomingScheme.buyQuantity} + {row.incomingScheme.freeQuantity} Free
														</Badge>
													) : row.schemeStatus === "same_scheme" && row.incomingScheme ? (
														<span className="text-xs tabular-nums text-muted-foreground">
															{row.incomingScheme.buyQuantity} + {row.incomingScheme.freeQuantity} Free
														</span>
													) : row.currentScheme ? (
														<span className="text-xs tabular-nums text-muted-foreground">
															Keep: {row.currentScheme.buyQuantity} + {row.currentScheme.freeQuantity}
														</span>
													) : (
														<span className="text-muted-foreground">—</span>
													)}
												</td>
												<td className="py-2.5 px-3 text-center whitespace-nowrap">
													{row.status === "new" ? (
														<Badge className="text-xs bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
															New
														</Badge>
													) : row.status === "price_changed" ? (
														<Badge className="text-xs bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
															Changed
														</Badge>
													) : (
														<Badge variant="outline" className="text-xs text-muted-foreground">
															Same price
														</Badge>
													)}
												</td>
											</tr>
										);
									})
								)}
							</tbody>
						</table>
					</div>
				</Card>
			)}
		</div>
	);
}
