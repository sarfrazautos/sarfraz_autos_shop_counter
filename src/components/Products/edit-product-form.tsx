"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { toast } from "@/components/ui/toast";
import {
	Package,
	Check,
	ArrowLeft,
	Bike,
	Tag,
	Store,
	Building2,
	MapPin,
	DollarSign,
	Palette,
	RefreshCw,
	Eye,
	CheckCircle2,
	HelpCircle,
	Boxes,
	ChevronRight,
	X,
	Barcode,
	PencilLine,
	ShieldCheck,
	TrendingUp,
	ImageIcon,
	UploadCloud,
	Loader2,
	Lock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchProductById, updateProduct } from "@/lib/api/products/products-api";
import { INITIAL_PRODUCTS, type ProductType, type ProductCategory, type ProductItem } from "./types";

const AVAILABLE_ENGINE_MODELS = [
	{ id: "70cc", label: "70cc", category: "Engine Capacity" },
	{ id: "100cc", label: "100cc", category: "Engine Capacity" },
	{ id: "110cc", label: "110cc", category: "Engine Capacity" },
	{ id: "125cc", label: "125cc", category: "Engine Capacity" },
	{ id: "150cc", label: "150cc", category: "Engine Capacity" },
	{ id: "200cc", label: "200cc", category: "Engine Capacity" },
	{ id: "Universal", label: "Universal Fit", category: "Engine Capacity" },
	{ id: "Honda CD70", label: "Honda CD70", category: "Popular Motorcycle" },
	{ id: "Honda CG125", label: "Honda CG125", category: "Popular Motorcycle" },
	{ id: "Honda CD70 Dream", label: "Honda CD70 Dream", category: "Popular Motorcycle" },
	{ id: "Honda Pridor 100", label: "Honda Pridor 100", category: "Popular Motorcycle" },
	{ id: "Suzuki GS150", label: "Suzuki GS150", category: "Popular Motorcycle" },
	{ id: "Yamaha YBR125", label: "Yamaha YBR125", category: "Popular Motorcycle" },
	{ id: "Road Prince 70", label: "Road Prince 70", category: "Popular Motorcycle" },
];

const AVAILABLE_COLORS = [
	{ name: "Black", hex: "#18181b", border: "border-zinc-700" },
	{ name: "Red", hex: "#dc2626", border: "border-red-600" },
	{ name: "Silver / Chrome", hex: "#94a3b8", border: "border-slate-400" },
	{ name: "Blue", hex: "#2563eb", border: "border-blue-600" },
	{ name: "Golden", hex: "#d97706", border: "border-amber-600" },
	{ name: "Matte Grey", hex: "#475569", border: "border-slate-600" },
	{ name: "White", hex: "#f8fafc", border: "border-slate-300" },
	{ name: "Green", hex: "#16a34a", border: "border-emerald-600" },
];

const POPULAR_BRANDS = [
	"Crown",
	"Honda Genuine",
	"Atlas Honda",
	"Lifan",
	"Road Prince",
	"Unique",
	"United",
	"Universal / OEM",
];

const CATEGORIES: ProductCategory[] = [
	"Engine & Transmission",
	"Electrical & Lighting",
	"Brakes & Suspension",
	"Chassis & Body",
	"Cables & Control",
	"Tyres & Wheels",
];

interface EditProductFormProps {
	productId: string;
}

export function EditProductForm({ productId }: EditProductFormProps) {
	const queryClient = useQueryClient();

	const { data: remoteData, isLoading, isError } = useQuery({
		queryKey: queryKeys.products.detail(productId),
		queryFn: () => fetchProductById(productId),
		staleTime: 0,
		refetchOnMount: "always",
	});

	const loadedProduct = remoteData?.data;

	// Core form fields populated dynamically from database product
	const [productName, setProductName] = useState("");
	const [listingType, setListingType] = useState<ProductType>("Wholesale");
	const [brandName, setBrandName] = useState("Crown");
	const [category, setCategory] = useState<ProductCategory>("Engine & Transmission");
	const [sku, setSku] = useState("");
	const [productImage, setProductImage] = useState<string>("/logo.png");
	const [isUploadingImage, setIsUploadingImage] = useState(false);
	const fileInputRef = useRef<HTMLInputElement>(null);

	// Multi-select bike models (70cc, 100cc, 110cc, etc.)
	const [selectedModels, setSelectedModels] = useState<string[]>([]);

	// Multi-select colors
	const [selectedColors, setSelectedColors] = useState<string[]>(["Silver / Chrome", "Black"]);

	// Pricing
	const [costPrice, setCostPrice] = useState<number>(0);
	const [retailPrice, setRetailPrice] = useState<number>(0);
	const [wholesalePrice, setWholesalePrice] = useState<number>(0);
	const [isFixedRate, setIsFixedRate] = useState<boolean>(false);

	// Stock & Inventory
	const [stockStatus, setStockStatus] = useState<"In Stock" | "Low Stock" | "Out of Stock">("In Stock");
	const [totalStock, setTotalStock] = useState<number>(0);
	const LOW_STOCK_THRESHOLD = 15;

	const [saddarStock, setSaddarStock] = useState<number>(0);
	const [gulshanStock, setGulshanStock] = useState<number>(0);
	const [dhaStock, setDhaStock] = useState<number>(0);
	const [hydratedId, setHydratedId] = useState<string | null>(null);

	useEffect(() => {
		if (!loadedProduct || hydratedId === loadedProduct.id) return;
		const apiBrand = (loadedProduct as { brand?: string }).brand;
		const detectedBrand =
			(typeof apiBrand === "string" && apiBrand.trim()) ||
			POPULAR_BRANDS.find((b) => loadedProduct.name.toLowerCase().includes(b.toLowerCase())) ||
			"Crown";

		setProductName(loadedProduct.name || "");
		setListingType((loadedProduct.type as ProductType) || "Wholesale");
		setBrandName(detectedBrand);
		setCategory((loadedProduct.category as ProductCategory) || "Engine & Transmission");
		setSku(loadedProduct.sku || "");
		setProductImage(loadedProduct.imageUrl || "/logo.png");

		const parsedModels = (loadedProduct.bikeModel || "")
			.split(",")
			.map((m) => m.trim())
			.filter(Boolean);
		setSelectedModels(parsedModels.length > 0 ? parsedModels : ["Universal"]);

		const wp = Number(loadedProduct.price || 0);
		const rp = Number((loadedProduct as any).retailPrice || wp);
		setCostPrice(Number(loadedProduct.costPrice || 0));
		setRetailPrice(rp);
		setWholesalePrice(wp);
		setIsFixedRate(Boolean(loadedProduct.isFixedRate));

		setStockStatus(loadedProduct.status || "In Stock");
		setTotalStock(Number(loadedProduct.totalStock || 0));

		const b1 = loadedProduct.branches?.find((b) => b.branchId === "main")?.stock ?? 0;
		const b2 = loadedProduct.branches?.find((b) => b.branchId === "branch-2")?.stock ?? 0;
		const b3 = loadedProduct.branches?.find((b) => b.branchId === "branch-3")?.stock ?? 0;
		setSaddarStock(b1);
		setGulshanStock(b2);
		setDhaStock(b3);
		setHydratedId(loadedProduct.id);
	}, [loadedProduct, hydratedId]);

	const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file) return;

		try {
			setIsUploadingImage(true);
			const formData = new FormData();
			formData.append("file", file);

			const res = await fetch("/api/upload", {
				method: "POST",
				body: formData,
			});

			const json = await res.json();
			if (json.success && json.url) {
				setProductImage(json.url);
				toast.add({
					title: "Photo Uploaded",
					description: "Uploaded product image successfully!",
					type: "success",
				});
			} else {
				alert(json.error || "Failed to upload image");
			}
		} catch (err: any) {
			console.error("Upload error:", err);
			alert("Error uploading image: " + err.message);
		} finally {
			setIsUploadingImage(false);
		}
	};

	// UI Loading & Submission state
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [showSuccessBanner, setShowSuccessBanner] = useState(false);

	// Automatic Stock Distribution across 3 branches
	const autoDistributeStock = (total: number) => {
		if (total <= 0) {
			setSaddarStock(0);
			setGulshanStock(0);
			setDhaStock(0);
			return;
		}
		const base = Math.floor(total / 3);
		const remainder = total % 3;
		const s1 = base + (remainder > 0 ? 1 : 0);
		const s2 = base + (remainder > 1 ? 1 : 0);
		const s3 = base;
		setSaddarStock(s1);
		setGulshanStock(s2);
		setDhaStock(s3);
	};

	// Handle Total Stock Input change with automatic branch splitting
	const handleTotalStockChange = (val: number) => {
		const safeVal = Math.max(0, val);
		setTotalStock(safeVal);

		if (safeVal === 0) setStockStatus("Out of Stock");
		else if (safeVal <= LOW_STOCK_THRESHOLD) setStockStatus("Low Stock");
		else setStockStatus("In Stock");

		autoDistributeStock(safeVal);
	};

	// Toggle bike model tag
	const toggleBikeModel = (modelId: string) => {
		setSelectedModels((prev) =>
			prev.includes(modelId) ? prev.filter((m) => m !== modelId) : [...prev, modelId]
		);
	};

	// Toggle color swatch
	const toggleColor = (colorName: string) => {
		setSelectedColors((prev) =>
			prev.includes(colorName) ? prev.filter((c) => c !== colorName) : [...prev, colorName]
		);
	};

	// Form Submit handler
	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		setIsSubmitting(true);
		setShowSuccessBanner(false);

		try {
			await updateProduct(productId, {
				name: productName,
				brand: brandName,
				sku,
				category,
				listingType,
				bikeModel: selectedModels.join(", ") || "Universal",
				costPrice,
				retailPrice,
				wholesalePrice,
				price: wholesalePrice,
				totalStock,
				lowStockThreshold: LOW_STOCK_THRESHOLD,
				status: stockStatus,
				imageUrl: productImage || "/logo.png",
				isFixedRate,
				saddarStock,
				gulshanStock,
				dhaStock,
			} as any);

			queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.products.detail(productId) });
			queryClient.invalidateQueries({ queryKey: queryKeys.tradeSchemes.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
			queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.analytics(30) });
			setIsSubmitting(false);
			setShowSuccessBanner(true);
		} catch (err: any) {
			console.error("Failed to update product:", err);
			alert(err.message || "Failed to update product");
			setIsSubmitting(false);
		}
	};

	// Profit Calculations
	const retailProfit = retailPrice - costPrice;
	const wholesaleProfit = wholesalePrice - costPrice;
	const retailMarginPercent = costPrice > 0 ? Math.round((retailProfit / costPrice) * 100) : 0;
	const wholesaleMarginPercent = costPrice > 0 ? Math.round((wholesaleProfit / costPrice) * 100) : 0;

	if (isLoading && !loadedProduct) {
		return (
			<div className="flex flex-col items-center justify-center py-28 text-muted-foreground gap-3">
				<Loader2 className="size-8 animate-spin text-primary" />
				<p className="text-xs font-semibold">Loading product details ({productId})...</p>
			</div>
		);
	}

	if ((isError || !loadedProduct) && !isLoading) {
		return (
			<div className="max-w-xl mx-auto py-20 text-center space-y-4">
				<Package className="size-10 text-muted-foreground mx-auto opacity-50" />
				<h2 className="text-base font-bold">Product Not Found</h2>
				<p className="text-xs text-muted-foreground">
					Could not load product <strong>{productId}</strong> from the database.
				</p>
				<Link href="/dashboard/products">
					<Button variant="outline" size="sm" className="gap-1.5 cursor-pointer">
						<ArrowLeft className="size-3.5" /> Back to All Products
					</Button>
				</Link>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-6 max-w-7xl mx-auto w-full pb-16">
			{/* Breadcrumb & Top Bar */}
			<div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b pb-4">
				<div className="flex items-center gap-2 text-xs text-muted-foreground">
					<Link
						href="/dashboard/products"
						className="hover:text-foreground transition-colors flex items-center gap-1 font-medium"
					>
						<ArrowLeft className="size-3.5" />
						All Products
					</Link>
					<ChevronRight className="size-3 text-muted-foreground/50" />
					<span className="text-foreground font-semibold">
						Update Product ({sku || productId})
					</span>
				</div>

				<div className="flex items-center gap-2">
					<Button
						variant="outline"
						size="sm"
						className="text-xs text-muted-foreground hover:text-foreground"
						render={<Link href="/dashboard/products" />}
						nativeButton={false}
					>
						Cancel
					</Button>
				</div>
			</div>

			{/* Success Notification Banner */}
			{showSuccessBanner && (
				<div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-800 dark:text-emerald-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
					<div className="flex items-center gap-3">
						<div className="size-8 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
							<CheckCircle2 className="size-5 text-emerald-600 dark:text-emerald-400" />
						</div>
						<div>
							<h4 className="font-semibold text-sm">Product Updated Successfully!</h4>
							<p className="text-xs text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
								<strong>{productName}</strong> ({sku}) changes have been saved and synced across all 3 branches.
							</p>
						</div>
					</div>
					<div className="flex items-center gap-2 self-end sm:self-auto">
						<Button
							size="sm"
							variant="outline"
							onClick={() => setShowSuccessBanner(false)}
							className="text-xs border-emerald-500/30 bg-background"
						>
							Dismiss
						</Button>
						<Button
							size="sm"
							className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
							render={<Link href="/dashboard/products" />}
							nativeButton={false}
						>
							View in Inventory
						</Button>
					</div>
				</div>
			)}

			{/* Page Heading */}
			<div>
				<div className="flex items-center gap-2">
					<h1 className="font-heading text-2xl font-bold tracking-tight text-foreground">
						Update Spare Part
					</h1>
					<Badge variant="outline" className="font-mono text-xs">
						{sku}
					</Badge>
				</div>
				<p className="text-xs text-muted-foreground mt-1">
					Modify pricing, compatible motorcycle models, stock distribution, or category classification for this part.
				</p>
			</div>

			{/* Main Form Layout (2 Columns: Form Fields on Left, Sticky Live Preview on Right) */}
			<form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
				{/* LEFT COLUMN: Main Form Sections (8 cols) */}
				<div className="lg:col-span-8 flex flex-col gap-6">
					{/* STEP 1: General Product Info */}
					<div className="rounded-xl border bg-card p-5 shadow-xs space-y-4">
						<div className="flex items-center justify-between border-b pb-3">
							<div className="flex items-center gap-2">
								<div className="size-7 rounded-lg bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400">
									<PencilLine className="size-4" />
								</div>
								<div>
									<h2 className="text-sm font-semibold text-foreground">Step 1: General Information</h2>
									<p className="text-[11px] text-muted-foreground">Product title, listing type, brand, and category</p>
								</div>
							</div>
							<span className="text-[11px] font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded">
								Step 1 of 4
							</span>
						</div>

						{/* Product Name */}
						<div className="space-y-1.5">
							<label className="text-xs font-medium text-foreground flex items-center justify-between">
								<span>Product Name / Description *</span>
								<span className="text-[11px] text-muted-foreground font-normal">
									{productName.length}/100 chars
								</span>
							</label>
							<Input
								value={productName}
								onChange={(e) => setProductName(e.target.value)}
								placeholder="e.g. Crown CD70 Cylinder Kit Standard 47mm"
								required
								className="h-9 text-sm"
							/>
						</div>

						{/* Listing Type Selection (Wholesale, Retail, Both) */}
						<div className="space-y-2">
							<label className="text-xs font-medium text-foreground flex items-center gap-1.5">
								<Tag className="size-3.5 text-primary" />
								<span>Listing Type *</span>
								<span className="text-[11px] text-muted-foreground font-normal">
									(Who can purchase this listing?)
								</span>
							</label>
							<div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
								{/* Wholesale Option */}
								<div
									onClick={() => setListingType("Wholesale")}
									className={`cursor-pointer rounded-lg border p-3 flex flex-col justify-between transition-all ${
										listingType === "Wholesale"
											? "border-blue-500 bg-blue-50/50 dark:bg-blue-950/20 ring-2 ring-blue-500/20"
											: "border-border hover:border-muted-foreground/30 bg-card"
									}`}
								>
									<div className="flex items-center justify-between mb-1.5">
										<Badge
											variant="outline"
											className="bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 font-semibold text-[11px]"
										>
											Wholesale
										</Badge>
										{listingType === "Wholesale" && <Check className="size-4 text-blue-600" />}
									</div>
									<p className="text-[11px] text-muted-foreground leading-snug">
										Discounted rates for dealers, repair shops, and mechanics.
									</p>
								</div>

								{/* Retail Option */}
								<div
									onClick={() => setListingType("Retail")}
									className={`cursor-pointer rounded-lg border p-3 flex flex-col justify-between transition-all ${
										listingType === "Retail"
											? "border-purple-500 bg-purple-50/50 dark:bg-purple-950/20 ring-2 ring-purple-500/20"
											: "border-border hover:border-muted-foreground/30 bg-card"
									}`}
								>
									<div className="flex items-center justify-between mb-1.5">
										<Badge
											variant="outline"
											className="bg-purple-50 text-purple-600 border-purple-200 dark:bg-purple-950/40 dark:text-purple-400 font-semibold text-[11px]"
										>
											Retail
										</Badge>
										{listingType === "Retail" && <Check className="size-4 text-purple-600" />}
									</div>
									<p className="text-[11px] text-muted-foreground leading-snug">
										Standard counter walk-in price for individual motorcycle owners.
									</p>
								</div>

								{/* Both Option */}
								<div
									onClick={() => setListingType("Both")}
									className={`cursor-pointer rounded-lg border p-3 flex flex-col justify-between transition-all ${
										listingType === "Both"
											? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 ring-2 ring-emerald-500/20"
											: "border-border hover:border-muted-foreground/30 bg-card"
									}`}
								>
									<div className="flex items-center justify-between mb-1.5">
										<Badge
											variant="outline"
											className="bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 font-semibold text-[11px]"
										>
											Both (Universal)
										</Badge>
										{listingType === "Both" && <Check className="size-4 text-emerald-600" />}
									</div>
									<p className="text-[11px] text-muted-foreground leading-snug">
										Available on counter as retail, and eligible for bulk dealer invoices.
									</p>
								</div>
							</div>
						</div>

						{/* Brand & Category Grid (100% full width) */}
						<div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
							{/* Brand Selection */}
							<div className="space-y-1.5">
								<label className="text-xs font-medium text-foreground flex items-center justify-between">
									<span>Brand Name *</span>
									<span className="text-[10px] text-muted-foreground">Manufacturer</span>
								</label>
								<Select
									value={brandName}
									onValueChange={(val) => {
										if (val) setBrandName(val);
									}}
								>
									<SelectTrigger className="h-9 text-xs w-full">
										<SelectValue placeholder="Select Brand..." />
									</SelectTrigger>
									<SelectContent>
										{POPULAR_BRANDS.map((b) => (
											<SelectItem key={b} value={b} className="text-xs">
												{b}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>

							{/* Category */}
							<div className="space-y-1.5">
								<label className="text-xs font-medium text-foreground">Category *</label>
								<Select
									value={category}
									onValueChange={(val) => {
										if (val) setCategory(val as ProductCategory);
									}}
								>
									<SelectTrigger className="h-9 text-xs w-full">
										<SelectValue placeholder="Select Category..." />
									</SelectTrigger>
									<SelectContent>
										{CATEGORIES.map((c) => (
											<SelectItem key={c} value={c} className="text-xs">
												{c}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</div>
						</div>

						{/* Part SKU Code (Low opacity auto-generated display text) */}
						<div className="pt-1">
							<div className="rounded-lg border bg-muted/40 p-3 flex items-center justify-between">
								<div className="flex items-center gap-2.5">
									<Barcode className="size-4 text-muted-foreground/50 shrink-0" />
									<div>
										<span className="text-[10px] uppercase tracking-wider text-muted-foreground/60 font-semibold block">
											Part SKU Code
										</span>
										<span className="font-mono text-xs font-semibold text-muted-foreground/80 tracking-wider">
											{sku}
										</span>
									</div>
								</div>
								<Badge
									variant="outline"
									className="text-[10px] font-mono text-muted-foreground/60 border-muted-foreground/20 bg-background/50"
								>
									Assigned SKU
								</Badge>
							</div>
						</div>
					</div>

					{/* PRODUCT IMAGE & VISUAL ASSETS SECTION */}
					<div className="rounded-xl border bg-card p-5 shadow-xs space-y-4">
						<div className="flex items-center justify-between border-b pb-3">
							<div className="flex items-center gap-2">
								<div className="size-7 rounded-lg bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400">
									<ImageIcon className="size-4" />
								</div>
								<div>
									<h2 className="text-sm font-semibold text-foreground">Product Image & Visuals</h2>
									<p className="text-[11px] text-muted-foreground">Attach product photo for counter catalog & invoice display</p>
								</div>
							</div>
							<Badge variant="outline" className={`text-[10px] font-mono ${productImage.startsWith("http") ? "bg-sky-500/10 text-sky-600 border-sky-500/30 font-semibold" : ""}`}>
								{productImage.startsWith("http") ? "Vercel Blob Hosted" : "Current Asset"}
							</Badge>
						</div>

						<div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
							{/* Image preview box */}
							<div className="sm:col-span-4 flex flex-col items-center justify-center p-3 rounded-xl border bg-muted/20 border-dashed">
								<div className="size-24 rounded-lg bg-card border p-2 flex items-center justify-center shadow-xs overflow-hidden">
									<Image
										src={productImage || "/logo.png"}
										alt={productName || "Product"}
										width={80}
										height={80}
										className="size-full object-contain"
									/>
								</div>
								<span className="text-[10px] font-mono text-muted-foreground mt-2 truncate max-w-full">
									{productImage.startsWith("http") ? "Vercel Blob Active" : productImage}
								</span>
							</div>

							{/* Upload controls */}
							<div className="sm:col-span-8 space-y-2.5">
								<div className="p-3 rounded-lg border bg-background/50 space-y-2">
									<div className="flex items-center justify-between text-xs">
										<span className="font-semibold text-foreground flex items-center gap-1.5">
											<UploadCloud className="size-3.5 text-primary" />
											Product Photo File
										</span>
										<Badge variant="secondary" className="text-[10px]">
											{productImage.startsWith("http") ? "CDN Linked" : "Active"}
										</Badge>
									</div>
									<p className="text-[11px] text-muted-foreground">
										Upload updated spare parts photo to Vercel Blob storage (1.0 GB Free). PNG, JPG or WebP supported.
									</p>
									<div className="flex items-center gap-2 pt-1">
										<input
											ref={fileInputRef}
											type="file"
											accept="image/*"
											className="hidden"
											onChange={handleFileChange}
										/>
										<Button
											type="button"
											variant="outline"
											size="sm"
											disabled={isUploadingImage}
											onClick={() => fileInputRef.current?.click()}
											className="h-8 text-xs cursor-pointer gap-1.5"
										>
											{isUploadingImage ? (
												<>
													<Loader2 className="size-3 animate-spin text-primary" /> Uploading to Blob...
												</>
											) : (
												<>
													<UploadCloud className="size-3 text-primary" /> Change Photo
												</>
											)}
										</Button>
										{productImage !== "/logo.png" && (
											<Button
												type="button"
												variant="ghost"
												size="sm"
												onClick={() => setProductImage("/logo.png")}
												className="h-8 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
											>
												Reset to Logo
											</Button>
										)}
									</div>
								</div>
							</div>
						</div>
					</div>

					{/* STEP 2: Bike Compatibility & Colors */}
					<div className="rounded-xl border bg-card p-5 shadow-xs space-y-5">
						<div className="flex items-center justify-between border-b pb-3">
							<div className="flex items-center gap-2">
								<div className="size-7 rounded-lg bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400">
									<Bike className="size-4" />
								</div>
								<div>
									<h2 className="text-sm font-semibold text-foreground">
										Step 2: Compatible Bike Models & Colors
									</h2>
									<p className="text-[11px] text-muted-foreground">
										Select multiple engine sizes (70cc, 100cc, 110cc...) and available finishes
									</p>
								</div>
							</div>
							<span className="text-[11px] font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded">
								Step 2 of 4
							</span>
						</div>

						{/* Multi-Select Bike Engine Displacement / Models */}
						<div className="space-y-3">
							<div className="flex items-center justify-between">
								<label className="text-xs font-medium text-foreground flex items-center gap-1.5">
									<Bike className="size-3.5 text-primary" />
									<span>Compatible Bike Models *</span>
									<span className="text-[11px] text-muted-foreground font-normal">
										(Select multiple: 70cc, 100cc, 110cc, etc.)
									</span>
								</label>
								<div className="flex items-center gap-2">
									<button
										type="button"
										onClick={() => setSelectedModels(["70cc", "100cc", "110cc", "125cc"])}
										className="text-[11px] text-primary hover:underline cursor-pointer"
									>
										Select Common
									</button>
									<span className="text-muted-foreground text-xs">•</span>
									<button
										type="button"
										onClick={() => setSelectedModels([])}
										className="text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
									>
										Clear
									</button>
								</div>
							</div>

							{/* Interactive Tags for Engine Displacements */}
							<div className="space-y-1.5">
								<p className="text-[11px] font-medium text-muted-foreground">
									Engine Capacities / CC Ratings:
								</p>
								<div className="flex flex-wrap gap-2">
									{AVAILABLE_ENGINE_MODELS.filter((m) => m.category === "Engine Capacity").map((m) => {
										const isSelected = selectedModels.includes(m.id);
										return (
											<button
												key={m.id}
												type="button"
												onClick={() => toggleBikeModel(m.id)}
												className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border ${
													isSelected
														? "bg-primary text-primary-foreground border-primary shadow-xs font-semibold ring-2 ring-primary/20"
														: "bg-muted/50 hover:bg-muted text-foreground border-border hover:border-muted-foreground/30"
												}`}
											>
												{isSelected && <Check className="size-3 stroke-[3]" />}
												<span>{m.label}</span>
											</button>
										);
									})}
								</div>
							</div>

							{/* Popular Specific Motorcycles */}
							<div className="space-y-1.5 pt-2">
								<p className="text-[11px] font-medium text-muted-foreground">
									Popular Bike Models in Pakistan:
								</p>
								<div className="flex flex-wrap gap-2">
									{AVAILABLE_ENGINE_MODELS.filter((m) => m.category === "Popular Motorcycle").map((m) => {
										const isSelected = selectedModels.includes(m.id);
										return (
											<button
												key={m.id}
												type="button"
												onClick={() => toggleBikeModel(m.id)}
												className={`cursor-pointer px-2.5 py-1 rounded-md text-xs transition-all flex items-center gap-1.5 border ${
													isSelected
														? "bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800 font-semibold"
														: "bg-background hover:bg-muted/50 text-muted-foreground border-border"
												}`}
											>
												{isSelected && <Check className="size-3 text-sky-600 dark:text-sky-400 stroke-[3]" />}
												<span>{m.label}</span>
											</button>
										);
									})}
								</div>
							</div>

							{/* Selected models summary pills */}
							<div className="flex flex-wrap items-center gap-1.5 pt-1">
								<span className="text-[11px] text-muted-foreground mr-1">Active for:</span>
								{selectedModels.length === 0 ? (
									<span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
										No bike models selected yet
									</span>
								) : (
									selectedModels.map((sm) => (
										<span
											key={sm}
											className="inline-flex items-center gap-1 bg-primary/10 text-primary text-[11px] font-medium px-2 py-0.5 rounded-full border border-primary/20"
										>
											{sm}
											<button
												type="button"
												onClick={() => toggleBikeModel(sm)}
												className="hover:text-rose-500 cursor-pointer"
											>
												<X className="size-2.5" />
											</button>
										</span>
									))
								)}
							</div>
						</div>

						{/* Color Selection (Multi-select swatches) */}
						<div className="space-y-2.5 pt-3 border-t">
							<div className="flex items-center justify-between">
								<label className="text-xs font-medium text-foreground flex items-center gap-1.5">
									<Palette className="size-3.5 text-primary" />
									<span>Available Colors / Finishes</span>
									<span className="text-[11px] text-muted-foreground font-normal">
										(Select colors in stock)
									</span>
								</label>
								<span className="text-[11px] text-muted-foreground">
									{selectedColors.length} selected
								</span>
							</div>

							<div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
								{AVAILABLE_COLORS.map((col) => {
									const isSelected = selectedColors.includes(col.name);
									return (
										<button
											key={col.name}
											type="button"
											onClick={() => toggleColor(col.name)}
											className={`cursor-pointer p-2.5 rounded-lg border text-left flex items-center justify-between transition-all ${
												isSelected
													? "border-primary bg-primary/5 ring-1 ring-primary/30"
													: "border-border hover:border-muted-foreground/30 bg-card"
											}`}
										>
											<div className="flex items-center gap-2">
												<span
													className={`size-4 rounded-full border shrink-0 ${col.border}`}
													style={{ backgroundColor: col.hex }}
												/>
												<span className="text-xs font-medium text-foreground truncate">
													{col.name}
												</span>
											</div>
											{isSelected && <Check className="size-3.5 text-primary stroke-[3] shrink-0" />}
										</button>
									);
								})}
							</div>
						</div>
					</div>

					{/* STEP 3: Clear Pricing & Rates */}
					<div className="rounded-xl border bg-card p-5 shadow-xs space-y-4">
						<div className="flex items-center justify-between border-b pb-3">
							<div className="flex items-center gap-2">
								<div className="size-7 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
									<DollarSign className="size-4" />
								</div>
								<div>
									<h2 className="text-sm font-semibold text-foreground">Step 3: Pricing & Rates</h2>
									<p className="text-[11px] text-muted-foreground">
										Cost price, walk-in counter retail price, and bulk wholesale discount
									</p>
								</div>
							</div>
							<span className="text-[11px] font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded">
								Step 3 of 4
							</span>
						</div>

						{/* 3 Clear Pricing Cards */}
						<div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
							{/* 1. Cost Price (خریداری ریٹ) */}
							<div className="p-3.5 rounded-lg border bg-muted/20 space-y-2">
								<div className="flex items-center justify-between">
									<span className="text-xs font-semibold text-foreground">
										1. Cost Price (خریداری ریٹ) *
									</span>
									<span className="text-[10px] text-muted-foreground font-mono">Shop Cost</span>
								</div>
								<p className="text-[10px] text-muted-foreground leading-snug">
									The actual price Sarfraz Autos paid to purchase this part from factory / supplier.
								</p>
								<div className="relative pt-1">
									<span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
										Rs.
									</span>
									<Input
										type="number"
										value={costPrice || ""}
										onChange={(e) => setCostPrice(Number(e.target.value))}
										placeholder="1100"
										required
										className="pl-9 h-9 font-mono text-sm bg-background"
									/>
								</div>
							</div>

							{/* 2. Retail Price (گاہک ریٹ) */}
							<div className="p-3.5 rounded-lg border border-purple-500/20 bg-purple-500/5 space-y-2">
								<div className="flex items-center justify-between">
									<span className="text-xs font-semibold text-purple-700 dark:text-purple-300">
										2. Retail Price (گاہک ریٹ) *
									</span>
									<span className="text-[10px] text-purple-600 dark:text-purple-400 font-mono">Walk-in</span>
								</div>
								<p className="text-[10px] text-muted-foreground leading-snug">
									The normal counter sale price charged to end customers visiting the shop.
								</p>
								<div className="relative pt-1">
									<span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
										Rs.
									</span>
									<Input
										type="number"
										value={retailPrice || ""}
										onChange={(e) => setRetailPrice(Number(e.target.value))}
										placeholder="1450"
										required
										className="pl-9 h-9 font-mono text-sm font-bold bg-background text-foreground"
									/>
								</div>
							</div>

							{/* 3. Wholesale Price (ہول سیل ریٹ) */}
							<div className="p-3.5 rounded-lg border border-blue-500/20 bg-blue-500/5 space-y-2">
								<div className="flex items-center justify-between">
									<span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
										3. Wholesale Rate (ڈیلر ریٹ)
									</span>
									<span className="text-[10px] text-blue-600 dark:text-blue-400 font-mono">Mechanic / Dealer</span>
								</div>
								<p className="text-[10px] text-muted-foreground leading-snug">
									Discounted rate offered to mechanics, workshops, and bulk wholesale dealers.
								</p>
								<div className="relative pt-1">
									<span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
										Rs.
									</span>
									<Input
										type="number"
										value={wholesalePrice || ""}
										onChange={(e) => setWholesalePrice(Number(e.target.value))}
										placeholder="1280"
										className="pl-9 h-9 font-mono text-sm bg-background"
									/>
								</div>
							</div>
						</div>

						{/* Simple Profit Transparency Summary */}
						<div className="rounded-lg border bg-muted/40 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
							<div className="flex items-center gap-3">
								<TrendingUp className="size-4 text-emerald-600" />
								<div>
									<span className="text-muted-foreground text-[11px]">Walk-in Customer Profit: </span>
									<span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
										+Rs. {retailProfit.toLocaleString()} ({retailMarginPercent}% profit)
									</span>
								</div>
							</div>

							<div className="text-[11px] text-muted-foreground">
								Wholesale / Dealer Profit:{" "}
								<strong className="font-mono text-blue-600 dark:text-blue-400">
									+Rs. {wholesaleProfit.toLocaleString()} ({wholesaleMarginPercent}% profit)
								</strong>
							</div>
						</div>

						{/* Default Fixed Rate Toggle */}
						<div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
							<div className="space-y-0.5">
								<div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
									<Lock className="size-3.5 text-amber-600 dark:text-amber-400" />
									<span>Default Fixed Rate (No % Bill Discount)</span>
								</div>
								<p className="text-[11px] text-muted-foreground">
									When enabled, this item is automatically marked <strong>Fixed</strong> in Counter POS, Sale Edit, and Purchase Entry so overall bill % discounts do not apply to it.
								</p>
							</div>
							<Button
								type="button"
								variant={isFixedRate ? "default" : "outline"}
								size="sm"
								onClick={() => setIsFixedRate((v) => !v)}
								className={`shrink-0 gap-1.5 cursor-pointer text-xs font-semibold ${
									isFixedRate
										? "bg-amber-600 hover:bg-amber-700 text-white border-amber-600"
										: "border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
								}`}
							>
								<Lock className="size-3.5" />
								{isFixedRate ? "Fixed Rate ON" : "Mark as Fixed Rate"}
							</Button>
						</div>
					</div>

					{/* STEP 4: Stock Levels & 3-Branch Auto-Distribution */}
					<div className="rounded-xl border bg-card p-5 shadow-xs space-y-5">
						<div className="flex items-center justify-between border-b pb-3">
							<div className="flex items-center gap-2">
								<div className="size-7 rounded-lg bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400">
									<Boxes className="size-4" />
								</div>
								<div>
									<h2 className="text-sm font-semibold text-foreground">
										Step 4: Available Stock & Branch Allocation
									</h2>
									<p className="text-[11px] text-muted-foreground">
										Input total stock quantity — it automatically divides equally across all 3 branches
									</p>
								</div>
							</div>
							<span className="text-[11px] font-mono text-muted-foreground bg-muted px-2 py-0.5 rounded">
								Step 4 of 4
							</span>
						</div>

						{/* Stock Status Pills */}
						<div className="space-y-2">
							<label className="text-xs font-medium text-foreground flex items-center justify-between">
								<span>Stock Status *</span>
								<span className="text-[11px] text-muted-foreground font-normal">
									(Current availability state)
								</span>
							</label>
							<div className="grid grid-cols-3 gap-3">
								<button
									type="button"
									onClick={() => {
										setStockStatus("In Stock");
										if (totalStock === 0) handleTotalStockChange(90);
									}}
									className={`cursor-pointer rounded-lg border p-2.5 text-center flex items-center justify-center gap-2 transition-all ${
										stockStatus === "In Stock"
											? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-300 font-semibold ring-2 ring-emerald-500/20"
											: "border-border hover:border-muted-foreground/30 bg-card text-muted-foreground"
									}`}
								>
									<span className="size-2 rounded-full bg-emerald-500" />
									<span className="text-xs">In Stock</span>
									{stockStatus === "In Stock" && <Check className="size-3.5 stroke-[3]" />}
								</button>

								<button
									type="button"
									onClick={() => {
										setStockStatus("Low Stock");
										if (totalStock > LOW_STOCK_THRESHOLD) handleTotalStockChange(LOW_STOCK_THRESHOLD);
									}}
									className={`cursor-pointer rounded-lg border p-2.5 text-center flex items-center justify-center gap-2 transition-all ${
										stockStatus === "Low Stock"
											? "border-amber-500 bg-amber-50/50 dark:bg-amber-950/20 text-amber-700 dark:text-amber-300 font-semibold ring-2 ring-amber-500/20"
											: "border-border hover:border-muted-foreground/30 bg-card text-muted-foreground"
									}`}
								>
									<span className="size-2 rounded-full bg-amber-500" />
									<span className="text-xs">Low Stock</span>
									{stockStatus === "Low Stock" && <Check className="size-3.5 stroke-[3]" />}
								</button>

								<button
									type="button"
									onClick={() => {
										setStockStatus("Out of Stock");
										handleTotalStockChange(0);
									}}
									className={`cursor-pointer rounded-lg border p-2.5 text-center flex items-center justify-center gap-2 transition-all ${
										stockStatus === "Out of Stock"
											? "border-rose-500 bg-rose-50/50 dark:bg-rose-950/20 text-rose-700 dark:text-rose-300 font-semibold ring-2 ring-rose-500/20"
											: "border-border hover:border-muted-foreground/30 bg-card text-muted-foreground"
									}`}
								>
									<span className="size-2 rounded-full bg-rose-500" />
									<span className="text-xs">Out of Stock</span>
									{stockStatus === "Out of Stock" && <Check className="size-3.5 stroke-[3]" />}
								</button>
							</div>
						</div>

						{/* Total Available Quantity */}
						<div className="space-y-1.5">
							<label className="text-xs font-medium text-foreground flex items-center justify-between">
								<span>Total Available Stock Quantity *</span>
								<div className="flex items-center gap-1">
									<button
										type="button"
										onClick={() => handleTotalStockChange(90)}
										className="text-[10px] text-primary hover:underline cursor-pointer"
									>
										90 (30 each)
									</button>
									<span className="text-muted-foreground text-[10px]">•</span>
									<button
										type="button"
										onClick={() => handleTotalStockChange(100)}
										className="text-[10px] text-primary hover:underline cursor-pointer"
									>
										100
									</button>
									<span className="text-muted-foreground text-[10px]">•</span>
									<button
										type="button"
										onClick={() => handleTotalStockChange(200)}
										className="text-[10px] text-primary hover:underline cursor-pointer"
									>
										200
									</button>
								</div>
							</label>
							<div className="relative">
								<Input
									type="number"
									value={totalStock}
									onChange={(e) => handleTotalStockChange(Number(e.target.value))}
									placeholder="e.g. 90, 100, 200"
									required
									className="h-9 font-mono text-sm font-bold"
								/>
								<span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-medium pointer-events-none">
									Pcs
								</span>
							</div>
							<p className="text-[11px] text-muted-foreground">
								Total inventory across shop. When you change this, branches below update automatically.
							</p>
						</div>

						{/* 3-Branch Breakdown */}
						<div className="rounded-xl border p-4 bg-muted/20 space-y-3">
							<div className="flex items-center justify-between">
								<div>
									<span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
										<Building2 className="size-3.5 text-primary" />
										3-Branch Stock Allocation (Auto-Calculated)
									</span>
									<p className="text-[10px] text-muted-foreground mt-0.5">
										Divided equally (e.g. 90 stock = 30 per branch; 100 stock = 34 in 1st branch, 33 in 2nd and 3rd).
									</p>
								</div>
								<button
									type="button"
									onClick={() => autoDistributeStock(totalStock)}
									className="text-[11px] text-primary hover:underline cursor-pointer flex items-center gap-1"
								>
									<RefreshCw className="size-3" /> Re-balance
								</button>
							</div>

							<div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
								{/* Branch 1: Saddar */}
								<div className="p-3 rounded-lg border bg-card space-y-1.5">
									<div className="flex items-center justify-between text-xs font-medium text-foreground">
										<span className="flex items-center gap-1.5">
											<Store className="size-3.5 text-emerald-600" />
											1st Branch (Saddar)
										</span>
										<Badge variant="outline" className="text-[10px] font-mono">Main</Badge>
									</div>
									<Input
										type="number"
										value={saddarStock}
										onChange={(e) => setSaddarStock(Math.max(0, Number(e.target.value)))}
										className="h-8 font-mono text-xs"
									/>
									<span className="text-[10px] text-muted-foreground">Head Office Counter</span>
								</div>

								{/* Branch 2: Gulshan */}
								<div className="p-3 rounded-lg border bg-card space-y-1.5">
									<div className="flex items-center justify-between text-xs font-medium text-foreground">
										<span className="flex items-center gap-1.5">
											<Building2 className="size-3.5 text-sky-600" />
											2nd Branch (Gulshan)
										</span>
										<Badge variant="outline" className="text-[10px] font-mono">Branch 2</Badge>
									</div>
									<Input
										type="number"
										value={gulshanStock}
										onChange={(e) => setGulshanStock(Math.max(0, Number(e.target.value)))}
										className="h-8 font-mono text-xs"
									/>
									<span className="text-[10px] text-muted-foreground">Gulshan Auto Market</span>
								</div>

								{/* Branch 3: DHA */}
								<div className="p-3 rounded-lg border bg-card space-y-1.5">
									<div className="flex items-center justify-between text-xs font-medium text-foreground">
										<span className="flex items-center gap-1.5">
											<MapPin className="size-3.5 text-amber-600" />
											3rd Branch (DHA)
										</span>
										<Badge variant="outline" className="text-[10px] font-mono">Branch 3</Badge>
									</div>
									<Input
										type="number"
										value={dhaStock}
										onChange={(e) => setDhaStock(Math.max(0, Number(e.target.value)))}
										className="h-8 font-mono text-xs"
									/>
									<span className="text-[10px] text-muted-foreground">Phase 2 Branch</span>
								</div>
							</div>
						</div>

						{/* Standard Warranty Notice */}
						<div className="flex items-center gap-2 p-2.5 rounded-lg border bg-muted/30 text-xs text-muted-foreground">
							<ShieldCheck className="size-4 text-emerald-600 shrink-0" />
							<span>Standard shop policy: <strong>7-Day Checking Warranty</strong> applies to this product listing.</span>
						</div>
					</div>

					{/* Bottom Actions Bar */}
					<div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
						<Button
							type="button"
							variant="outline"
							className="w-full sm:w-auto text-xs cursor-pointer"
							render={<Link href="/dashboard/products" />}
							nativeButton={false}
						>
							<ArrowLeft className="size-3.5 mr-1.5" /> Back to All Products
						</Button>

						<div className="flex items-center gap-2.5 w-full sm:w-auto">
							<Button
								type="submit"
								disabled={isSubmitting || !productName.trim()}
								className="w-full sm:w-auto text-xs font-semibold gap-2 cursor-pointer shadow-xs bg-primary text-primary-foreground hover:bg-primary/90"
							>
								{isSubmitting ? (
									<>
										<Spinner className="size-4 animate-spin" />
										<span>Updating Product...</span>
									</>
								) : (
									<>
										<CheckCircle2 className="size-4" />
										<span>Update Product</span>
									</>
								)}
							</Button>
						</div>
					</div>
				</div>

				{/* RIGHT COLUMN: Sticky Live Preview & Summary Card (4 cols) */}
				<div className="lg:col-span-4 sticky top-6 space-y-4">
					{/* Live Catalog Preview Card */}
					<div className="rounded-xl border bg-card p-5 shadow-xs space-y-4">
						<div className="flex items-center justify-between border-b pb-3">
							<span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
								<Eye className="size-3.5 text-primary" /> Live Card Preview
							</span>
							<Badge variant="outline" className="text-[10px] uppercase font-mono tracking-wider">
								POS Counter View
							</Badge>
						</div>

						{/* Mock Card Preview */}
						<div className="rounded-lg border bg-gradient-to-b from-card to-muted/20 p-4 space-y-3">
							{/* Header row: SKU & Stock Status */}
							<div className="flex items-center justify-between">
								<span className="font-mono text-xs font-semibold text-muted-foreground/80 bg-muted px-2 py-0.5 rounded">
									{sku}
								</span>
								<Badge
									variant="outline"
									className={`text-xs ${
										stockStatus === "In Stock"
											? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
											: stockStatus === "Low Stock"
											? "bg-amber-500/10 text-amber-600 border-amber-500/20"
											: "bg-rose-500/10 text-rose-600 border-rose-500/20"
									}`}
								>
									{stockStatus}
								</Badge>
							</div>

							{/* Product Image Preview in Card */}
							<div className="w-full h-32 rounded-lg border bg-muted/30 p-2 flex items-center justify-center overflow-hidden relative">
								<Image
									src={productImage || "/logo.png"}
									alt={productName || "Product"}
									width={100}
									height={100}
									className="max-h-full max-w-full object-contain"
								/>
								<span className="absolute bottom-1.5 right-1.5 text-[9px] font-mono bg-background/80 px-1.5 py-0.5 rounded text-muted-foreground border">
									PNG
								</span>
							</div>

							{/* Product Title */}
							<div>
								<h3 className="font-heading font-bold text-sm text-foreground leading-snug line-clamp-2">
									{productName || "Untitled Spare Part"}
								</h3>
								<div className="flex items-center gap-1.5 mt-1 text-[11px] text-muted-foreground">
									<span>Brand: <strong className="text-foreground">{brandName}</strong></span>
									<span>•</span>
									<span>{category}</span>
								</div>
							</div>

							{/* Listing Type & Colors */}
							<div className="flex flex-wrap items-center gap-1.5 pt-1">
								<Badge
									variant="outline"
									className={`text-[11px] rounded-full font-medium ${
										listingType === "Wholesale"
											? "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400"
											: listingType === "Retail"
											? "bg-purple-50 text-purple-600 border-purple-200 dark:bg-purple-950/40 dark:text-purple-400"
											: "bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400"
									}`}
								>
									{listingType}
								</Badge>

								{/* Color Swatch Dots */}
								{selectedColors.map((colName) => {
									const c = AVAILABLE_COLORS.find((x) => x.name === colName);
									return (
										<span
											key={colName}
											title={colName}
											className="size-3.5 rounded-full border border-border shadow-2xs inline-block"
											style={{ backgroundColor: c?.hex || "#999" }}
										/>
									);
								})}
							</div>

							{/* Compatible Bike Models Tags */}
							<div className="space-y-1 pt-1 border-t border-border/50">
								<span className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
									Compatible Models ({selectedModels.length}):
								</span>
								<div className="flex flex-wrap gap-1">
									{selectedModels.length === 0 ? (
										<span className="text-[11px] text-muted-foreground italic">None selected</span>
									) : (
										selectedModels.map((m) => (
											<span
												key={m}
												className="bg-muted text-foreground text-[10px] px-1.5 py-0.5 rounded font-medium"
											>
												{m}
											</span>
										))
									)}
								</div>
							</div>

							{/* Price and Stock Counter */}
							<div className="pt-2 border-t flex items-end justify-between">
								<div>
									<span className="text-[10px] text-muted-foreground block">Counter Retail</span>
									<span className="font-heading text-lg font-bold text-foreground">
										Rs. {retailPrice.toLocaleString()}
									</span>
									{wholesalePrice > 0 && (
										<span className="text-[10px] text-blue-600 dark:text-blue-400 block font-mono">
											Wholesale: Rs. {wholesalePrice.toLocaleString()}
										</span>
									)}
								</div>

								<div className="text-right">
									<span className="text-[10px] text-muted-foreground block">Available Stock</span>
									<span className="font-mono text-sm font-bold text-foreground">
										{totalStock} Pcs
									</span>
								</div>
							</div>
						</div>

						{/* Quick Branch Breakdown Box */}
						<div className="p-3 rounded-lg border bg-muted/20 space-y-1.5 text-xs">
							<span className="text-[11px] font-semibold text-muted-foreground block">
								Branch Inventory Allocation:
							</span>
							<div className="space-y-1 text-[11px]">
								<div className="flex justify-between items-center">
									<span className="text-muted-foreground flex items-center gap-1">
										<Store className="size-3 text-emerald-600" /> Saddar (Main)
									</span>
									<span className="font-mono font-medium">{saddarStock} Pcs</span>
								</div>
								<div className="flex justify-between items-center">
									<span className="text-muted-foreground flex items-center gap-1">
										<Building2 className="size-3 text-sky-600" /> Gulshan
									</span>
									<span className="font-mono font-medium">{gulshanStock} Pcs</span>
								</div>
								<div className="flex justify-between items-center">
									<span className="text-muted-foreground flex items-center gap-1">
										<MapPin className="size-3 text-amber-600" /> DHA
									</span>
									<span className="font-mono font-medium">{dhaStock} Pcs</span>
								</div>
							</div>
						</div>

						{/* Warranty Badge */}
						<div className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1">
							<ShieldCheck className="size-3.5 text-emerald-600" />
							<span>Warranty: <strong className="text-foreground">7 Days Check Warranty</strong></span>
						</div>

						{/* Submit button inside sidebar */}
						<Button
							type="submit"
							disabled={isSubmitting || !productName.trim()}
							className="w-full text-xs font-semibold gap-2 cursor-pointer shadow-xs bg-primary text-primary-foreground hover:bg-primary/90 mt-2"
						>
							{isSubmitting ? (
								<>
									<Spinner className="size-4 animate-spin" />
									<span>Updating...</span>
								</>
							) : (
								<>
									<CheckCircle2 className="size-4" />
									<span>Update Product</span>
								</>
							)}
						</Button>
					</div>

					{/* Helpful Tips Card */}
					<div className="rounded-xl border bg-muted/30 p-4 space-y-2 text-xs">
						<h4 className="font-semibold text-foreground flex items-center gap-1.5">
							<HelpCircle className="size-3.5 text-primary" />
							Editing Tips
						</h4>
						<ul className="list-disc list-inside text-muted-foreground space-y-1 text-[11px] leading-relaxed">
							<li>
								Modifying total stock updates live inventory counts across all 3 Sarfraz Autos branches.
							</li>
							<li>
								Price changes immediately reflect in the POS checkout counter and receipt generator.
							</li>
						</ul>
					</div>
				</div>
			</form>
		</div>
	);
}

