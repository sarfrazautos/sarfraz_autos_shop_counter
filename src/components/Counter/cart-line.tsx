import Image from "next/image";
import { AlertTriangle, Check, Gift, Lock, Minus, Plus, RotateCcw, Trash2, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BIKE_MODELS, type CounterCartItem } from "./types";

type Props = {
	item: CounterCartItem;
	position: number;
	branch: string;
	stock: number;
	scheme: { freeUnits: number; shortLabel: string; effectiveRate: number; hasScheme: boolean };
	discountRatio: number;
	readOnlyRate: boolean;
	editableBonus: boolean;
	updateQuantity: (id: string, delta: number) => void;
	setDirectQuantity: (id: string, quantity: number) => void;
	updateItemRate: (id: string, rate: number) => void;
	updateItemModel: (id: string, model: string) => void;
	updateItemFreeQty: (id: string, qty: number | null) => void;
	toggleNetScheme: (id: string) => void;
	toggleSchemeDisabled: (id: string) => void;
	toggleFixedRate: (id: string) => void;
	removeItem: (id: string) => void;
};

const labelStyle = "mb-1.5 block text-xs font-medium text-muted-foreground";
const numberStyle = "h-9 text-right tabular-nums font-semibold [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

export function CartLine({
	item, position, branch, stock, scheme, discountRatio, readOnlyRate, editableBonus,
	updateQuantity, setDirectQuantity, updateItemRate, updateItemModel, updateItemFreeQty,
	toggleNetScheme, toggleSchemeDisabled, toggleFixedRate, removeItem,
}: Props) {
	const { id, name, quantity, rate } = item;
	const delivered = quantity + scheme.freeUnits;
	const remaining = stock - delivered;
	const allowFree = !item.isSchemeDisabled && !item.isSchemeActive;
	const custom = item.freeQuantityOverride != null;
	let effectiveRate = scheme.hasScheme && scheme.effectiveRate < rate ? scheme.effectiveRate : rate;
	if (discountRatio > 0 && !item.isFixedRate) {
		effectiveRate = Number((effectiveRate * (1 - discountRatio)).toFixed(2));
	}

	return (
		<li className="space-y-3 p-3 @min-[520px]:p-4">
			<div className="flex items-start gap-3">
				<div className="hidden size-11 shrink-0 rounded-lg border bg-muted/20 p-1 @min-[440px]:block">
					<Image src={item.imageUrl || "/logo.png"} alt="" width={36} height={36} className="size-full object-contain" />
				</div>
				<div className="min-w-0 flex-1">
					<h3 className="text-sm font-semibold leading-5 [overflow-wrap:anywhere]">
						<span className="mr-1.5 text-xs font-normal text-muted-foreground">#{position}</span>{name}
					</h3>
					<div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
						<span>{branch} · {stock} in stock</span>
						<Badge variant="secondary" title={`${stock} in stock − ${delivered} on bill`}
							className={remaining < 0 ? "bg-rose-500/10 text-rose-700 dark:text-rose-300" :
								remaining <= 10 ? "bg-amber-500/10 text-amber-700 dark:text-amber-300" :
								"bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}>
							{remaining < 0 && <AlertTriangle />}{remaining} left
						</Badge>
					</div>
				</div>
				<div className="text-right">
					<span className="text-xs text-muted-foreground">Line total</span>
					<div className="whitespace-nowrap text-base font-bold tabular-nums">Rs. {(rate * quantity).toLocaleString()}</div>
				</div>
				<Button type="button" variant="ghost" size="icon-sm" className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
					aria-label={`Remove ${name}`} title="Remove item" onClick={() => removeItem(id)}><Trash2 /></Button>
			</div>
			<div className="grid grid-cols-2 gap-3 @min-[550px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(124px,1fr)_minmax(94px,0.8fr)]">
				<div className="min-w-0">
					<span className={labelStyle}>Bike model</span>
					<Select value={item.bikeModel} onValueChange={v => { if (v) updateItemModel(id, v); }}>
						<SelectTrigger aria-label={`Bike model for ${name}`} className="w-full data-[size=default]:h-9">
							<SelectValue className="truncate" />
						</SelectTrigger>
						<SelectContent>
							{BIKE_MODELS.map(model => <SelectItem key={model} value={model}>{model}</SelectItem>)}
						</SelectContent>
					</Select>
				</div>
				<label className="min-w-0">
					<span className={labelStyle}>{item.isSchemeActive ? "Net" : item.pricingTier} rate</span>
					<span className="relative block">
						<span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">Rs.</span>
						<Input type="number" step="any" min={0} value={rate} readOnly={readOnlyRate}
							onChange={e => updateItemRate(id, parseFloat(e.target.value) || 0)}
							className={numberStyle + " pl-8 read-only:bg-muted/40"} />
					</span>
				</label>
				<div className="min-w-0">
					<span className={labelStyle}>Quantity</span>
					<div className={`flex h-9 items-center rounded-lg border bg-background focus-within:ring-2 focus-within:ring-ring/40 ${quantity ? "border-input" : "border-destructive"}`}>
						<Button type="button" variant="ghost" size="icon-sm" aria-label={`Decrease ${name}`} onClick={() => updateQuantity(id, -1)}><Minus /></Button>
						<Input type="text" inputMode="numeric" pattern="[0-9]*" value={quantity || ""} placeholder="0"
							aria-label={`Quantity for ${name}`} aria-invalid={!quantity}
							onChange={e => setDirectQuantity(id, parseInt(e.target.value.replace(/[^0-9]/g, ""), 10) || 0)}
							className="min-w-0 flex-1 border-0 px-0 text-center font-semibold tabular-nums shadow-none focus-visible:ring-0" />
						<Button type="button" variant="ghost" size="icon-sm" aria-label={`Increase ${name}`} onClick={() => updateQuantity(id, 1)}><Plus /></Button>
					</div>
				</div>
				<div className="min-w-0">
					<span className={labelStyle}>{allowFree ? "Free pieces" : "Unit"}</span>
					{!quantity ? <span className="text-xs leading-9 text-destructive">Enter quantity</span> : allowFree ? (
						<div className="relative">
							<Gift className="pointer-events-none absolute left-2 top-2.5 size-4 text-muted-foreground" />
							<Input type="number" min={0} max={100000} placeholder="0" value={scheme.freeUnits || ""} readOnly={!editableBonus}
								aria-label={`Free pieces for ${name}`} title={editableBonus ? "Total free pieces for this bill only" : "Official free quantity"}
								onChange={e => {
									const pieces = Math.max(0, parseInt(e.target.value, 10) || 0);
									updateItemFreeQty(id, !pieces && !item.tradeScheme ? null : pieces);
								}}
								className={numberStyle + " pl-7 read-only:bg-muted/40 " + (scheme.freeUnits ? "border-emerald-500/50 text-emerald-700 dark:text-emerald-300 " : "") + (custom && editableBonus ? "pr-8" : "")} />
							{custom && editableBonus && <Button type="button" variant="ghost" size="icon-xs" className="absolute right-1 top-1.5"
								onClick={() => updateItemFreeQty(id, null)} aria-label="Reset to official offer" title="Reset to official offer"><RotateCcw /></Button>}
						</div>
					) : <span className="block rounded-lg bg-muted/50 px-3 text-sm leading-9">{item.unit || "Pcs"}</span>}
				</div>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				{item.offerGroup && <Badge variant="outline">{item.offerGroup.code} · {item.offerGroup.name}</Badge>}
				{item.tradeScheme ? <>
					<Button type="button" variant="outline" size="xs" aria-pressed={!item.isSchemeDisabled}
						onClick={() => toggleSchemeDisabled(id)} title={item.isSchemeDisabled ? "Enable scheme" : "Disable scheme"}
						className={item.isSchemeDisabled ? "" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}>
						{!item.isSchemeDisabled && <Check />}{item.isSchemeDisabled ? "Scheme off" : scheme.shortLabel || "Scheme on"}
					</Button>
					{!item.isSchemeDisabled && <Button type="button" size="xs" variant={item.isSchemeActive ? "secondary" : "outline"}
						aria-pressed={!!item.isSchemeActive} onClick={() => toggleNetScheme(id)}
						title={item.isSchemeActive ? "Return to free pieces" : "Apply a cash discount instead of free pieces"}>
						<Zap />{item.isSchemeActive ? "Net scheme on" : "Net scheme"}
					</Button>}
				</> : scheme.freeUnits > 0 && <Badge variant="secondary"><Gift />{quantity} + {scheme.freeUnits} free</Badge>}
				<Button type="button" size="xs" variant={item.isFixedRate ? "secondary" : "outline"}
					aria-pressed={!!item.isFixedRate} title="Exclude this item from the bill percentage discount"
					onClick={() => toggleFixedRate(id)}><Lock />{item.isFixedRate ? "Fixed · No discount" : "Fixed rate"}</Button>
				{effectiveRate < rate && <span className="ml-auto text-xs font-medium text-emerald-700 dark:text-emerald-300">Net Rs. {effectiveRate.toLocaleString()} / piece</span>}
			</div>
		</li>
	);
}
