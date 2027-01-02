"use client";

import { useBillProfits, ProfitValue } from "@/components/Reports/profit";
import { useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import {
	DropdownMenu,
	DropdownMenuTrigger,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
	Printer,
	Ellipsis,
	RotateCw,
	Clock,
	Ban,
	RotateCcw,
	Trash2,
	CheckCircle2,
	MessageCircle,
	Paperclip,
	ExternalLink,
	X,
	Zap,
	Gift,
	Pencil,
	Landmark,
	FileDown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { OrderRecord, OrderStatus } from "./types";
import { downloadSaleInvoicePdf } from "@/lib/bill-pdf";

import { Skeleton } from "@/components/ui/skeleton";

interface OrderTableProps {
	loadingRows?: number;
	orders: OrderRecord[];
	onViewInvoice: (order: OrderRecord) => void;
	onEditOrder?: (order: OrderRecord) => void;
	onStatusChange?: (orderId: string, status: OrderStatus) => void;
	onDeleteOrder?: (order: OrderRecord) => void;
	isStaff?: boolean;
	canProcessReturn?: boolean;
}

export function OrderTable({
	loadingRows = 0,
	orders,
	onViewInvoice,
	onEditOrder,
	onDeleteOrder,
	isStaff = false,
	canProcessReturn = true,
}: OrderTableProps) {
	const profits = useBillProfits(orders.filter(o => o.status === "Completed").map(o => o.invoiceNumber));
	const [selectedProofOrder, setSelectedProofOrder] = useState<OrderRecord | null>(null);

	const STATUS_META: Record<
		OrderStatus,
		{ label: string; className: string; Icon: typeof CheckCircle2 }
	> = {
		Completed: {
			label: "Completed",
			className: "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
			Icon: CheckCircle2,
		},
		"In-Progress": {
			label: "In-Progress",
			className: "bg-blue-500/15 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400",
			Icon: RotateCw,
		},
		Pending: {
			label: "Pending",
			className: "bg-amber-500/15 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
			Icon: Clock,
		},
		Cancelled: {
			label: "Cancelled",
			className: "bg-rose-500/15 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",
			Icon: Ban,
		},
	};

	const getStatusBadge = (status: OrderStatus) => {
		const meta = STATUS_META[status] ?? {
			label: status,
			className: "bg-muted text-muted-foreground",
			Icon: CheckCircle2,
		};
		const Icon = meta.Icon;

		return (
			<Badge variant="outline" className={cn("gap-1 border-0", meta.className)}>
				<Icon />{meta.label}
			</Badge>
		);
	};

	const handleDirectWhatsApp = (order: OrderRecord) => {
		let rawPhone = (order.customerPhone || "").replace(/[^0-9]/g, "");
		if (rawPhone.startsWith("0")) rawPhone = "92" + rawPhone.slice(1);
		else if (rawPhone.length === 10 && rawPhone.startsWith("3")) rawPhone = "92" + rawPhone;

		const totalPaid = Math.max(
			0,
			Number(order.cashReceived || 0) +
				Number(order.onlineReceived || 0) -
				Number(order.changeReturned || 0)
		);
		const isCod = order.paymentMethod === "COD / Courier";
		const isCancelled = order.status === "Cancelled";
		const cumBal = isCod || isCancelled
			? Number(order.openingBalance || 0)
			: Number(order.openingBalance || 0) + Number(order.netBill || 0) - totalPaid;

		const msg =
			`*SARFRAZ AUTOS — ORDER ${order.invoiceNumber}*${isCancelled ? " (CANCELLED)" : ""}\n` +
			`Customer: ${order.customerName} (${order.customerCity})\n` +
			`Total Bill: Rs. ${order.netBill.toLocaleString()}\n` +
			`Paid: Rs. ${totalPaid.toLocaleString()}\n` +
			(!isCancelled && totalPaid > order.netBill ? `Of which paid toward old dues: Rs. ${(totalPaid - order.netBill).toLocaleString()}\n` : "") +
			(!isCancelled && order.changeReturned ? `Change returned: Rs. ${order.changeReturned.toLocaleString()}\n` : "") +
			`Balance Due: Rs. ${cumBal.toLocaleString()}\n` +
			`_Thank you for your business!_`;

		window.open(`https://wa.me/${rawPhone}?text=${encodeURIComponent(msg)}`, "_blank", "noopener,noreferrer");
	};

	return (
		<div className="min-w-0">
			<div className="min-w-0">
				{loadingRows > 0 && <span role="status" className="sr-only">Loading orders</span>}
				<Table aria-busy={loadingRows > 0} className="min-w-[940px]">
					<TableHeader>
						<TableRow className="bg-muted/40 hover:bg-muted/40 [&>th]:h-11 [&>th]:px-3 [&>th]:text-muted-foreground">
							<TableHead className="pl-5!">Order / Date</TableHead>
							<TableHead className="min-w-40">Customer</TableHead>
							<TableHead className="min-w-48">Products</TableHead>
							<TableHead className="text-right">Qty</TableHead>
							<TableHead className="text-right">Net amount</TableHead>
							<TableHead className="text-center">Status</TableHead>
							<TableHead className="pr-5! text-right">Actions</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{loadingRows > 0 ? (
							Array.from({ length: loadingRows }, (_, index) => (
								<TableRow key={index} aria-hidden="true" className="hover:bg-transparent [&>td]:px-3 [&>td]:py-3">
									<TableCell className="pl-5!">
										<Skeleton className="h-4 w-24" />
										<Skeleton className="mt-2 h-3 w-20" />
									</TableCell>
									<TableCell>
										<Skeleton className="h-4 w-32" />
										<Skeleton className="mt-2 h-4 w-24" />
									</TableCell>
									<TableCell>
										<Skeleton className="h-4 w-40" />
										<Skeleton className="mt-2 h-3 w-28" />
									</TableCell>
									<TableCell><Skeleton className="ml-auto h-4 w-6" /></TableCell>
									<TableCell><Skeleton className="ml-auto h-4 w-20" /></TableCell>
									<TableCell><Skeleton className="mx-auto h-5 w-20 rounded-full" /></TableCell>
									<TableCell className="pr-5!">
										<div className="flex justify-end gap-2">
											<Skeleton className="size-8" />
											<Skeleton className="size-8" />
										</div>
									</TableCell>
								</TableRow>
							))
						) : orders.length > 0 ? (
							orders.map((order) => {
								const primaryItem = order.items[0];
								const moreItemsCount = order.items.length > 1 ? order.items.length - 1 : 0;

								return (
									<TableRow key={order.id} className="hover:bg-muted/30 transition-colors">
										<TableCell className="py-3 pr-3 pl-5">
											<div className="font-semibold">{order.id}</div>
											<div className="mt-1 text-xs text-muted-foreground">{order.date}</div>
										</TableCell>
										<TableCell className="px-3 py-3">
											<div className="max-w-56 font-medium whitespace-normal wrap-anywhere">{order.customerName}</div>
											<div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
												<Badge variant="outline" className="text-muted-foreground">{order.type || "Both"}</Badge>
												<span className="max-w-36 whitespace-normal wrap-anywhere">{order.customerCity}</span>
											</div>
										</TableCell>
										{/* Products with individual quantities badges */}
										<TableCell className="py-2.5 px-3">
											<div className="flex items-center gap-1.5 flex-wrap">
												{primaryItem && (
													<span className="w-full max-w-72 whitespace-normal wrap-anywhere" title={primaryItem.name}>
														{primaryItem.name}
													</span>
												)}
												{moreItemsCount > 0 && (
													<Badge variant="outline" className="text-xs text-muted-foreground">
														+{moreItemsCount} more
													</Badge>
												)}
												{/* Trade Scheme Indicators */}
												{order.items.some(
													(i) => i.isNetScheme || i.subLabel?.includes("Net Scheme")
												) && (
													<Badge
														variant="outline"
														className="text-xs py-0 px-1.5 font-medium border-amber-500/50 text-amber-700 dark:text-amber-300 bg-amber-500/10 flex items-center gap-0.5"
														title="Billed under Net Scheme (Cash Discount, 0 Free Items)"
													>
														<Zap className="size-2.5 fill-amber-500 text-amber-500" />
														Net Scheme
													</Badge>
												)}
												{order.items.some(
													(i) => (i.freeQuantity && i.freeQuantity > 0) || i.subLabel?.includes("Free Bonus")
												) && (
													<Badge
														variant="outline"
														className="text-xs py-0 px-1.5 font-medium border-emerald-500/50 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 flex items-center gap-0.5"
														title="Includes free units"
													>
														<Gift className="size-2.5 text-emerald-600" />
														Free units
													</Badge>
												)}
											</div>
										</TableCell>

										<TableCell className="px-3 text-right tabular-nums">{order.totalQuantity}</TableCell>
										<TableCell className="px-3 py-3 text-right tabular-nums">
											<div className="flex flex-col items-end gap-1">
												<span className="font-semibold">Rs. {(order.netBill ?? order.totalAmount).toLocaleString()}</span>
												{order.status === "Completed" && <ProfitValue query={profits} invoice={order.invoiceNumber} />}
												{order.bankAccountName && (
													<span className="flex items-center gap-1 text-xs text-muted-foreground" title={order.bankAccountName}>
														<Landmark className="size-3" /><span className="max-w-36 truncate">{order.bankAccountName}</span>
													</span>
												)}
												{order.paymentProofUrl && (
													<Button variant="link" className="h-auto gap-1 p-0 text-xs" onClick={() => setSelectedProofOrder(order)}>
														<Paperclip className="size-3" />Payment slip
													</Button>
												)}
											</div>
										</TableCell>
										{/* Status */}
										<TableCell className="py-2.5 px-2.5 text-center">
											{getStatusBadge(order.status)}
										</TableCell>

										<TableCell className="py-3 pr-5 pl-3">
											<div className="flex items-center justify-end gap-1">
												<Button variant="outline" size="sm" onClick={() => onViewInvoice(order)}>
													<Printer />Bill
												</Button>
												<Button variant="ghost" size="icon" aria-label={"Share " + order.id + " on WhatsApp"}
													title="Share on WhatsApp" onClick={() => handleDirectWhatsApp(order)}>
													<MessageCircle className="text-emerald-600 dark:text-emerald-400" />
												</Button>
												<DropdownMenu>
													<DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={"Actions for " + order.id} />}>
														<Ellipsis />
													</DropdownMenuTrigger>
													<DropdownMenuContent align="end" className="w-48">
														<DropdownMenuItem onClick={() => downloadSaleInvoicePdf(order)}>
															<FileDown />Download PDF
														</DropdownMenuItem>
														{!isStaff && (
															<DropdownMenuItem onClick={() => onEditOrder?.(order)}><Pencil />Edit order</DropdownMenuItem>
														)}
														{canProcessReturn && (
															<DropdownMenuItem render={<Link href={"/dashboard/sale-returns?orderId=" + encodeURIComponent(order.invoiceNumber)} />}>
																<RotateCcw />Sale return
															</DropdownMenuItem>
														)}
														{!isStaff && <>
															<DropdownMenuSeparator />
															<DropdownMenuItem variant="destructive" onClick={() => onDeleteOrder?.(order)}>
																<Trash2 />Delete order
															</DropdownMenuItem>
														</>}
													</DropdownMenuContent>
												</DropdownMenu>
											</div>
										</TableCell>
									</TableRow>
								);
							})
						) : (
							<TableRow>
								<TableCell colSpan={7} className="h-28 text-center text-muted-foreground text-xs">
									No orders match your current filters.
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
			</div>

			{/* FULL ENLARGED WHATSAPP SLIP MODAL */}
			{selectedProofOrder && selectedProofOrder.paymentProofUrl && (
				<div
					className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in"
					onClick={() => setSelectedProofOrder(null)}
				>
					<div
						className="bg-background rounded-2xl max-w-lg w-full max-h-[90vh] overflow-hidden shadow-2xl border flex flex-col"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="px-4 py-3 border-b flex items-center justify-between bg-muted/30">
							<div className="flex items-center gap-2">
								<Paperclip className="size-4 text-sky-600" />
								<div>
									<h3 className="font-heading font-bold text-xs text-foreground">
										WhatsApp Payment Proof: {selectedProofOrder.invoiceNumber}
									</h3>
									<span className="text-[10px] text-muted-foreground">
										Customer: {selectedProofOrder.customerName} ({selectedProofOrder.customerCity})
									</span>
								</div>
							</div>
							<button
								type="button"
								onClick={() => setSelectedProofOrder(null)}
								className="text-muted-foreground hover:text-foreground cursor-pointer p-1 rounded-md"
							>
								<X className="size-4" />
							</button>
						</div>
						<div className="p-3 overflow-auto flex items-center justify-center bg-black/5 dark:bg-black/40">
							<img
								src={selectedProofOrder.paymentProofUrl}
								alt="WhatsApp Payment Proof"
								className="max-h-[65vh] w-auto rounded-lg object-contain shadow-sm border"
							/>
						</div>
						<div className="px-4 py-2.5 border-t bg-muted/20 flex items-center justify-between text-xs">
							<span className="text-[11px] text-muted-foreground font-mono">
								Bill Total: Rs. {selectedProofOrder.netBill.toLocaleString()}
							</span>
							<a
								href={selectedProofOrder.paymentProofUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex items-center gap-1 text-primary hover:underline font-semibold text-xs"
							>
								<span>Open Original File</span>
								<ExternalLink className="size-3" />
							</a>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}

