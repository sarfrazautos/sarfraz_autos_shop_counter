"use client";
import { GroupSelect, useGroups } from "./product-groups";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { toast } from "@/components/ui/toast";
import {
	Package,
	PencilLine,
	Check,
	ArrowLeft,
	Bike,
	DollarSign,
	Palette,
	Eye,
	CheckCircle2,
	Boxes,
	ShieldCheck,
	ImageIcon,
	UploadCloud,
	Loader2,
	Lock,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import { fetchProductById, updateProduct } from "@/lib/api/products/products-api";
import { type ProductType, type ProductCategory } from "./types";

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
	const groups = useGroups();
	const [groupCode,setGroupCode]=useState<string>();
	const queryClient = useQueryClient();

	const { data: remoteData, isLoading, isError } = useQuery({
		queryKey: [...queryKeys.products.detail(productId),!!groups.data],
		queryFn: () => fetchProductById(productId,!!groups.data),
		enabled: !groups.isPending,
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
	const originalStock = useRef(0);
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
	const LOW_STOCK_THRESHOLD = 15;

	const [totalStock, setTotalStock] = useState(0);
	const stockStatus = totalStock <= 0 ? "Out of Stock" : totalStock <= LOW_STOCK_THRESHOLD ? "Low Stock" : "In Stock";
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

		originalStock.current = loadedProduct.totalStock;
		setTotalStock(loadedProduct.totalStock);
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

	const handleTotalStockChange = (val: number) => setTotalStock(Math.max(0, Math.trunc(val)));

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
		if (isUploadingImage) return window.alert("Wait for the upload to finish.");
		setIsSubmitting(true);
		setShowSuccessBanner(false);

		try {
			await updateProduct(productId, {
				groupCode: groupCode === loadedProduct?.groupCode ? undefined : groupCode,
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
				originalStock: originalStock.current,
				lowStockThreshold: LOW_STOCK_THRESHOLD,
				status: stockStatus,
				imageUrl: productImage || "/logo.png",
				isFixedRate,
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

	if ((groups.isPending || isLoading) && !loadedProduct) {
		return <Card role="status" className="items-center py-16 text-sm text-muted-foreground"><Spinner />Loading product...</Card>;
	}

	if (isError || !loadedProduct) {
		return (
			<Card role="alert" className="items-center py-16">
				<Package className="size-8 text-muted-foreground" />
				<h1 className="font-semibold">Could not load this product</h1>
				<Button variant="outline" render={<Link href="/dashboard/products" />} nativeButton={false}>
					<ArrowLeft />Products
				</Button>
			</Card>
		);
	}

	const hasPhoto = productImage && productImage !== "/logo.png";
	const models = [...AVAILABLE_ENGINE_MODELS];
	for (const id of selectedModels) {
		if (!models.some(model => model.id === id)) models.push({ id, label: id, category: "Popular Motorcycle" });
	}

	const prices = [
		{ label: "Cost price", urdu: "خریداری ریٹ", value: costPrice, update: setCostPrice, required: true },
		{ label: "Retail price", urdu: "گاہک ریٹ", value: retailPrice, update: setRetailPrice, required: true },
		{ label: "Wholesale price", urdu: "ہول سیل ریٹ", value: wholesalePrice, update: setWholesalePrice, required: false },
	];

	return (
		<div className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div className="flex items-center gap-3">
					<div className="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
						<PencilLine className="size-6" />
					</div>
					<h1 className="text-2xl font-semibold tracking-tight">Edit product</h1>
				</div>
				<Button variant="outline" render={<Link href="/dashboard/products" />} nativeButton={false}>
					<ArrowLeft /> Products
				</Button>
			</header>
			{showSuccessBanner && (
				<Card role="status" className="flex-row flex-wrap items-center gap-3 p-4">
					<CheckCircle2 className="size-5 text-emerald-600" />
					<p className="flex-1 wrap-anywhere"><strong>{productName}</strong> ({sku}) updated.</p>
					<Button variant="outline" size="sm" onClick={() => setShowSuccessBanner(false)}>Dismiss</Button>
					<Button size="sm" render={<Link href="/dashboard/products" />} nativeButton={false}>View inventory</Button>
				</Card>
			)}
			<form onSubmit={handleSubmit} className="grid items-start gap-4 @5xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
				<div className="grid min-w-0 gap-4">
					<Card className="gap-4 p-5">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h2 className="flex items-center gap-2 font-semibold"><Package className="size-4 text-primary" />Product details</h2>
							<GroupSelect value={groupCode ?? loadedProduct?.groupCode ?? "none"} onChange={setGroupCode}/>
							<Badge variant="outline" className="font-mono text-muted-foreground">SKU {sku}</Badge>
						</div>
						<label className="space-y-2 text-sm font-medium">
							<span className="flex justify-between">Product name * <span className="font-normal text-muted-foreground">{productName.length} characters</span></span>
							<Input className="h-9" value={productName} onChange={e => setProductName(e.target.value)}
								placeholder="e.g. Crown CD70 Cylinder Kit" required />
						</label>
						<div className="grid gap-4 @xl:grid-cols-2">
							<div className="min-w-0 space-y-2">
								<label htmlFor="brand" className="block text-sm font-medium">Brand *</label>
								<Select value={brandName} onValueChange={v => { if (v) setBrandName(v) }}>
									<SelectTrigger id="brand" className="h-9! w-full"><SelectValue /></SelectTrigger>
									<SelectContent>
										{Array.from(new Set([...POPULAR_BRANDS, brandName])).map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
									</SelectContent>
								</Select>
							</div>
							<div className="min-w-0 space-y-2">
								<label htmlFor="category" className="block text-sm font-medium">Category *</label>
								<Select value={category} onValueChange={v => { if (v) setCategory(v as ProductCategory) }}>
									<SelectTrigger id="category" className="h-9! w-full"><SelectValue /></SelectTrigger>
									<SelectContent>
										{Array.from(new Set([...CATEGORIES, category])).map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
									</SelectContent>
								</Select>
							</div>
						</div>
						<fieldset className="min-w-0">
							<legend className="mb-2 text-sm font-medium">Listing type</legend>
							<div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
								{(["Wholesale", "Retail", "Both"] as const).map(type => (
									<Button type="button" key={type} variant="ghost" aria-pressed={listingType === type}
										onClick={() => setListingType(type)}
										className="flex-1 text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm">
										{listingType === type && <Check />}{type}
									</Button>
								))}
							</div>
						</fieldset>
					</Card>
					<Card className="gap-4 p-5">
						<h2 className="flex items-center gap-2 font-semibold"><DollarSign className="size-4 text-primary" />Pricing</h2>
						<div className="grid gap-3 @xl:grid-cols-3">
							{prices.map(price => (
								<label key={price.label} className="flex flex-col justify-between gap-2 text-sm font-medium">
									<span className="block">{price.label}{price.required && " *"} <span lang="ur" dir="rtl" className="inline-block text-xs font-normal text-muted-foreground">{price.urdu}</span></span>
									<span className="relative block">
										<span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground">Rs.</span>
										<Input type="number" className="h-9 pl-10 tabular-nums" placeholder="0"
											value={price.value || ""} required={price.required} onChange={e => price.update(Number(e.target.value))} />
									</span>
								</label>
							))}
						</div>
						{costPrice > 0 && (retailPrice > 0 || wholesalePrice > 0) && (
							<div className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl bg-muted/50 p-3 text-sm tabular-nums">
								{retailPrice > 0 && <span>Retail profit <strong>Rs. {retailProfit.toLocaleString()}</strong> ({retailMarginPercent}% of cost)</span>}
								{wholesalePrice > 0 && <span>Wholesale profit <strong>Rs. {wholesaleProfit.toLocaleString()}</strong> ({wholesaleMarginPercent}% of cost)</span>}
							</div>
						)}
						<label className="flex cursor-pointer items-center gap-2 text-sm">
							<Checkbox checked={isFixedRate} onCheckedChange={v => setIsFixedRate(Boolean(v))} />
							<Lock className="size-4 text-muted-foreground" />Fixed rate (exclude from bill percentage discounts)
						</label>
						<div className="flex flex-wrap items-center gap-3 border-t pt-4">
							<label htmlFor="stock" className="flex items-center gap-2 text-sm font-medium"><Boxes className="size-4 text-primary" />Shop stock (pcs) *</label>
							<Input id="stock" type="number" className="h-9 w-28 grow" placeholder="0" required
								value={totalStock} onChange={e => handleTotalStockChange(Number(e.target.value))} />
							<div className="flex gap-1">
								{[90, 100, 200].map(qty => <Button key={qty} type="button" variant="outline" size="sm"
									aria-label={"Set stock to " + qty} onClick={() => handleTotalStockChange(qty)}>{qty}</Button>)}
							</div>
						</div>
					</Card>
					<Card className="gap-4 p-5">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h2 className="flex items-center gap-2 font-semibold"><Bike className="size-4 text-primary" />Bike compatibility</h2>
							<div className="flex gap-1">
								<Button type="button" variant="outline" size="sm" onClick={() => setSelectedModels(["70cc", "100cc", "110cc", "125cc"])}>Select common</Button>
								<Button type="button" variant="ghost" size="sm" onClick={() => setSelectedModels([])}>Clear</Button>
							</div>
						</div>
						{(["Engine Capacity", "Popular Motorcycle"] as const).map(group => (
							<fieldset key={group} className="min-w-0">
								<legend className="mb-2 text-sm font-medium">{group === "Engine Capacity" ? "Engine size" : "Bike models"}</legend>
								<div className="flex flex-wrap gap-2">
									{models.filter(m => m.category === group).map(m => (
										<Button key={m.id} type="button" size="sm" variant="outline" aria-pressed={selectedModels.includes(m.id)}
											className="aria-pressed:border-primary/40 aria-pressed:bg-primary/5 aria-pressed:text-primary"
											onClick={() => toggleBikeModel(m.id)}>
											{selectedModels.includes(m.id) && <Check />}{m.label}
										</Button>
									))}
								</div>
							</fieldset>
						))}
						<h2 className="flex items-center gap-2 border-t pt-4 font-semibold"><Palette className="size-4 text-primary" />Colors and finishes</h2>
						<div className="flex flex-wrap gap-2">
							{AVAILABLE_COLORS.map(col => (
								<Button key={col.name} type="button" variant="outline" aria-pressed={selectedColors.includes(col.name)}
									className="aria-pressed:border-primary/40 aria-pressed:bg-primary/5" onClick={() => toggleColor(col.name)}>
									<span className={"size-4 rounded-full border " + col.border} style={{ backgroundColor: col.hex }} />
									{col.name}{selectedColors.includes(col.name) && <Check />}
								</Button>
							))}
						</div>
					</Card>
				</div>
				<Card className="min-w-0 gap-4 p-5 @5xl:sticky @5xl:top-4">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<h2 className="flex items-center gap-2 font-semibold"><Eye className="size-4 text-primary" />Live preview</h2>
						<Badge variant="secondary">{stockStatus}</Badge>
					</div>
					<div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-muted/20 p-4">
						{productImage ? (
							<Image src={productImage} width={120} height={120} alt={productName || "Product"} className="size-28 object-contain" />
						) : <ImageIcon className="my-3 size-9 text-muted-foreground" />}
						<input hidden type="file" accept="image/*" onChange={handleFileChange} ref={fileInputRef} />
						<div className="flex flex-wrap justify-center gap-2">
							<Button type="button" variant="outline" disabled={isUploadingImage} onClick={() => fileInputRef.current?.click()}>
								{isUploadingImage ? <><Loader2 className="animate-spin" />Uploading...</> : <><UploadCloud />{hasPhoto ? "Replace photo" : "Upload photo"}</>}
							</Button>
							{hasPhoto && <Button type="button" variant="ghost" disabled={isUploadingImage} onClick={() => setProductImage("/logo.png")}>Remove</Button>}
						</div>
						<p className="text-xs text-muted-foreground">PNG, JPG or WebP</p>
					</div>
					<div className="space-y-1">
						<h3 className="wrap-anywhere text-lg font-semibold">{productName || "Untitled product"}</h3>
						<p className="text-sm text-muted-foreground">{brandName} &middot; {category}</p>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<Badge variant="outline">{listingType}</Badge>
						{isFixedRate && <Badge variant="secondary">Fixed rate</Badge>}
						{AVAILABLE_COLORS.filter(c => selectedColors.includes(c.name)).map(c => (
							<span key={c.name} title={c.name} aria-label={c.name} role="img" className={"size-4 rounded-full border " + c.border} style={{ backgroundColor: c.hex }} />
						))}
					</div>
					<p className="text-sm text-muted-foreground">{selectedModels.join(", ") || "Universal fit"}</p>
					<dl className="grid grid-cols-[1fr_auto] gap-2 border-y py-4 text-sm tabular-nums">
						<dt className="text-muted-foreground">Retail</dt><dd className="text-right font-semibold">Rs. {retailPrice.toLocaleString()}</dd>
						<dt className="text-muted-foreground">Wholesale</dt><dd className="text-right font-semibold">Rs. {wholesalePrice.toLocaleString()}</dd>
						<dt className="text-muted-foreground">Stock</dt><dd className="text-right font-semibold">{totalStock.toLocaleString()} pcs</dd>
					</dl>
					<p className="flex items-center gap-2 text-sm text-muted-foreground"><ShieldCheck className="size-4" />7-day checking warranty</p>
					<Button type="submit" className="h-10 w-full" disabled={isSubmitting || isUploadingImage || !productName.trim()}>
						{isSubmitting ? <><Spinner />Saving...</> : <><CheckCircle2 />Save changes</>}
					</Button>
				</Card>
			</form>
		</div>
	);
}
