"use client";

import { purchasePages } from "@/lib/api/purchase-pages"
import { ReportPager } from "@/components/report-pager"
import { SHOP_LABEL } from "@/lib/branch-config";
import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query-keys";
import {
	fetchNotifications,
	type LiveStockAlert,
	markAllNotificationsRead,
} from "@/lib/api/notifications/notifications-api";
import {
	Bell,
	CheckCheck,
	Trash2,
	ShoppingBag,
	AlertTriangle,
	CalendarCheck,
	BadgeDollarSign,
	Activity,
	Mail,
	Check,
	MailOpen,
	ArrowRight,
	RotateCw,
	Plus,
	ShoppingCart,
	Copy,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
	AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription,
	AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";

interface ReorderQueueItem {
	id: string;
	productId: string;
	branchId: string;
	requestedQty: number;
	productName: string;
	sku: string;
	bikeModel: string;
	costPrice: number;
	currentBranchStock: number;
	branchShortName: string;
	unit: string;
}

export type NotificationType = "orders" | "stock" | "attendance" | "pricing" | "system";

export interface NotificationItem {
	id: string;
	title: string;
	description: string;
	type: NotificationType;
	time: string;
	timestamp: string;
	branch?: string;
	read: boolean;
	actionUrl?: string;
	actionLabel?: string;
	urgent?: boolean;
}



type Section = "all" | "unread" | "reorder" | NotificationType;

const sections = {
	all: "All", unread: "Unread", stock: "Stock alerts", orders: "Orders",
	attendance: "Attendance", pricing: "Pricing", system: "System", reorder: "Reorder list",
};
const icons = { stock: AlertTriangle, orders: ShoppingBag, attendance: CalendarCheck, pricing: BadgeDollarSign, system: Activity };
const dateFormat = new Intl.DateTimeFormat("en-GB", {
	day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Karachi",
});

export function NotificationsView() {
	const queryClient = useQueryClient();
	const [selectedTab, setSelectedTab] = useState<Section>("all");
	const [stockPage, setStockPage] = useState(1);
	const [page, setPage] = useState(1);
	const [confirm, setConfirm] = useState<{ title: string; description: string; run: () => Promise<void> } | null>(null);
	const [busy, setBusy] = useState(false);
	const stock = selectedTab === "stock";
	const reorder = selectedTab === "reorder";
	const filters = {
		type: selectedTab === "all" || selectedTab === "unread" || stock || reorder ? undefined : selectedTab,
		unread: selectedTab === "unread",
		page,
		stockPage,
	};
	const inbox = useQuery({
		queryKey: queryKeys.notifications.list(filters),
		queryFn: () => fetchNotifications(filters),
		staleTime: 180000,
	});
	const [queuePage,setQueuePage]=useState(1)
	const queue = useQuery({
		queryKey: ["reorder-list",queuePage],
		queryFn: async (): Promise<{data: ReorderQueueItem[]; pagination:{page:number;totalPages:number;totalCount:number}}> => {
			const res = await fetch("/api/reorder-list?page="+queuePage);
			if (!res.ok) throw Error("Could not load reorder list");
			return res.json();
		},
		staleTime: 30000,
	});
	const reorderList = queue.data?.data ?? [];
	const notifData = inbox.data;
	const notifications = notifData?.data ?? [];
	const unreadCount = notifData?.unreadCount;
	const stockAlerts = notifData?.stockAlerts ?? [];
	const stockInfo = notifData?.stockPagination;
	const pages = notifData?.pagination.totalPages;
	const inboxPage = notifData?.pagination.page ?? page;
	const firstAlert = stockInfo ? (stockInfo.page - 1) * stockInfo.pageSize + 1 : 1;

	function openSection(section: Section) {
		setPage(1);
		setSelectedTab(section);
	}

	async function perform(action: () => Promise<unknown>) {
		if (busy) return;
		setBusy(true);
		try {
			await action();
			setConfirm(null);
		} catch {
			toast.add({title:"Action failed",description:"Please refresh and try again.",type:"error"});
		} finally {
			setBusy(false);
		}
	}

	async function changeNotification(action: "clear" | "delete" | "read", id?: string, isRead?: boolean) {
		const res = action === "read"
			? await fetch("/api/notifications", {
				method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify({id,isRead}),
			})
			: await fetch("/api/notifications?" + (action === "clear" ? "clearRead=true" : "id=" + encodeURIComponent(id!)), {method:"DELETE"});
		if (!res.ok) throw Error("Notification change failed");
		await queryClient.invalidateQueries({queryKey:queryKeys.notifications.all});
	}

	const handleAddToReorder = async (alertItem: LiveStockAlert) => {
		const suggestedQty = alertItem.stockQuantity < 0
			? Math.abs(alertItem.stockQuantity) + Math.max(10, alertItem.lowStockThreshold || 10)
			: Math.max(10, (alertItem.lowStockThreshold || 15) - alertItem.stockQuantity);
		try {
			const res = await fetch("/api/reorder-list", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					productId: alertItem.productId,
					branchId: alertItem.branchId,
					requestedQty: suggestedQty,
				}),
			});
			const json = await res.json();
			if (!res.ok || !json.success) throw Error("Reorder failed");
			if (res.ok && json.success) {
				queryClient.invalidateQueries({ queryKey: ["reorder-list"] });
				void queryClient.invalidateQueries({queryKey:queryKeys.notifications.all});
				toast.add({
					title: json.alreadyQueued ? "Already in Reorder List" : "Added to Vendor Reorder",
					description: json.message,
					type: "success",
				});
			}
		} catch {
			toast.add({ title: "Error", description: "Failed to add to reorder list.", type: "error" });
		}
	};

	const handleUpdateReorderQty = async (id: string, qty: number) => {
		if (qty < 1) return;
		const res = await fetch("/api/reorder-list", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ id, requestedQty: qty }),
		});
		if (!res.ok) throw Error("Reorder failed");
		await queryClient.invalidateQueries({ queryKey: ["reorder-list"] });
		void queryClient.invalidateQueries({queryKey:queryKeys.notifications.all});
	};

	const handleRemoveReorderItem = async (id: string) => {
		const res = await fetch(`/api/reorder-list?id=${encodeURIComponent(id)}`, { method: "DELETE" });
		if (!res.ok) throw Error("Reorder failed");
		await queryClient.invalidateQueries({ queryKey: ["reorder-list"] });
		void queryClient.invalidateQueries({queryKey:queryKeys.notifications.all});
	};

	const handleCopyReorderForVendor = async () => {
		const reorderList = await purchasePages<ReorderQueueItem>("/api/reorder-list")
		const lines = reorderList.map(
			(item, i) => `${i + 1}. ${item.productName} (${item.sku}) — Qty: ${item.requestedQty} ${item.unit} [${item.branchShortName}]`
		);
		const text = `Vendor Reorder List (${reorderList.length} items):\n` + lines.join("\n");
		await navigator.clipboard.writeText(text);
		toast.add({ title: "Copied", description: "Vendor reorder list copied for WhatsApp.", type: "success" });
	};

	const counts: Partial<Record<Section, number | undefined>> = {
		unread: unreadCount, stock: notifData?.stockAlertCount, reorder: queue.data?.pagination.totalCount,
	};
	const active = reorder ? queue : inbox;
	const empty = reorder ? !reorderList.length : stock ? !stockAlerts.length : !notifications.length;
	const refresh = () => { void queryClient.invalidateQueries({queryKey:queryKeys.notifications.all}); void queue.refetch(); };

	return (
		<main className="@container flex w-full min-w-0 flex-col gap-5 pb-8">
			<header className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
					<p className="mt-1 text-sm text-muted-foreground">
						{SHOP_LABEL} · {unreadCount == null ? "Shop updates" : unreadCount ? unreadCount + " unread" : "All caught up"}
					</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button size="sm" variant="outline" disabled={inbox.isFetching || queue.isFetching} onClick={refresh} aria-label="Refresh notifications" title="Refresh">
						<RotateCw className={inbox.isFetching || queue.isFetching ? "animate-spin" : ""} />
					</Button>
					{!stock && !reorder && <>
						<Button size="sm" variant="outline" disabled={busy || !unreadCount} onClick={() => perform(async () => {
							await markAllNotificationsRead();
							await queryClient.invalidateQueries({queryKey:queryKeys.notifications.all});
						})}><CheckCheck />Mark all as read</Button>
						<Button size="sm" variant="outline" disabled={busy || !notifData}
							onClick={() => setConfirm({title:"Clear read notifications?",description:"This permanently removes read notifications from every category. Unread messages and the reorder list will stay.",run:()=>changeNotification("clear")})}>
							<Trash2 />Clear read
						</Button>
					</>}
				</div>
			</header>

			<Card className="min-w-0 gap-0 py-0 shadow-xs">
				<div className="flex flex-wrap items-center gap-1 border-b bg-muted/25 p-2" role="group" aria-label="Notification views">
					{(Object.keys(sections) as Section[]).map(key => (
						<Button key={key} size="sm" variant={selectedTab===key ? "outline" : "ghost"}
							aria-pressed={selectedTab===key} onClick={()=>openSection(key)}
							className="text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-xs">
							{key === "reorder" && <ShoppingCart />}
							{sections[key]}
							{counts[key] !== undefined && <Badge variant={key==="unread" && counts[key] ? "default" : "secondary"}>{counts[key]}</Badge>}
						</Button>
					))}
				</div>

				{reorder && reorderList.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
					<div><h2 className="font-semibold">Vendor reorder list</h2>
						<p className="text-xs text-muted-foreground">Check quantities before copying the list or creating a purchase bill.</p>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button size="sm" variant="outline" disabled={busy} onClick={()=>perform(handleCopyReorderForVendor)}><Copy />Copy for vendor</Button>
						<Button size="sm" nativeButton={false} render={<Link href="/dashboard/purchases?fromReorder=true" />}><ShoppingCart />Create purchase bill</Button>
					</div>
				</div>}
				{stock && stockAlerts.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
					<div><h2 className="font-semibold">Stock alerts</h2>
						<p className="text-xs text-muted-foreground">{stockInfo && <>Showing {firstAlert}–{firstAlert + stockAlerts.length - 1} of {stockInfo.totalCount} products at or below their stock threshold.</>}</p></div>
					<Button size="sm" variant="outline" onClick={()=>openSection("reorder")}>Review reorder list <ArrowRight /></Button>
				</div>}
				{active.isLoading ? <div className="space-y-4 p-5" role="status" aria-label="Loading">
					{[1,2,3,4].map(n=><Skeleton key={n} className="h-14 w-full" />)}
				</div> : active.isError ? <div role="alert" className="space-y-3 p-10 text-center">
					<p>Could not load {sections[selectedTab].toLowerCase()}.</p><Button variant="outline" onClick={refresh}>Try again</Button>
				</div> : empty ? <div className="flex flex-col items-center gap-3 px-4 py-16 text-center">
					<Bell className="size-7 text-muted-foreground" />
					<p className="font-medium">{reorder ? "Your reorder list is empty" : stock ? "No low stock alerts" :
						selectedTab==="unread" ? "You’re all caught up" : "No notifications here yet"}</p>
					{selectedTab!=="all" && <Button variant="outline" size="sm" onClick={()=>openSection(reorder?"stock":"all")}>
						{reorder ? "Check stock alerts" : "All notifications"}
					</Button>}
				</div> : (
					<ul className="divide-y">
						{reorder ? reorderList.map(r=>(
							<li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
								<ProductDetails product={r} />
								<div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
									<span>Stock {r.currentBranchStock} {r.unit}</span>
									<span>Rs. {r.costPrice.toLocaleString()} each</span>
									<label className="flex items-center gap-2">Qty
										<Input key={r.requestedQty} type="number" min={1} step={1} defaultValue={r.requestedQty}
											className="w-20 text-right" aria-label={`Order quantity for ${r.productName}`}
											onKeyDown={e=>{if(e.key==="Enter") e.currentTarget.blur();}}
											onBlur={e=>{
												const input=e.currentTarget;
												const qty=input.valueAsNumber;
												if (!Number.isInteger(qty) || qty<1) input.value=String(r.requestedQty);
												else if(qty!==r.requestedQty) void handleUpdateReorderQty(r.id,qty).catch(()=>{
													input.value=String(r.requestedQty);
													toast.add({title:"Could not save quantity",type:"error"});
												});
											}} />
									</label>
									<Button variant="ghost" size="icon-sm" aria-label={`Remove ${r.productName}`} title="Remove from list"
										onClick={()=>setConfirm({title:"Remove from reorder list?",description:r.productName,run:()=>handleRemoveReorderItem(r.id)})}><Trash2 /></Button>
								</div>
							</li>
						)) : stock ? stockAlerts.map(s=>{
							const queued = s.queued;
							return <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
								<ProductDetails product={s} />
								<div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
									<Badge variant={s.stockQuantity<=0?"destructive":"secondary"}>
										{s.stockQuantity<0?"Negative stock":s.stockQuantity===0?"Out of stock":"Low stock"}
									</Badge>
									<Metric label="Available" value={s.stockQuantity+" "+s.unit} />
									<Metric label="Threshold" value={String(s.lowStockThreshold)} />
									<Metric label="Unit cost" value={"Rs. "+s.costPrice.toLocaleString()} />
									<Button size="sm" className="w-32" variant="outline" disabled={busy || queue.isLoading}
										onClick={()=>queued ? openSection("reorder") : perform(()=>handleAddToReorder(s))}>
										{queued ? <><Check />Queued</> : <><Plus />Add to list</>}
									</Button>
								</div>
							</li>;
						}) : notifications.map(n=>{
							const kind = n.type as NotificationType;
							const Icon = icons[kind] || Bell;
							const toggle = n.isRead ? "Mark unread" : "Mark read";
							return <li key={n.id} className="flex flex-wrap items-center gap-3 px-4 py-4 transition-colors hover:bg-muted/30 @min-[700px]:px-5">
								<div className="flex min-w-0 flex-1 basis-full items-start gap-3 @min-[700px]:basis-0">
									<div className="relative flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
										<Icon className="size-5" />
										{!n.isRead && <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-primary ring-2 ring-card"><span className="sr-only">Unread</span></span>}
									</div>
									<div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
										<div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
											{sections[kind] || "Shop"}<span>·</span>
											<time dateTime={n.time}>{n.time ? dateFormat.format(new Date(n.time)) : "Recent"}</time>
											{n.isUrgent && <Badge variant="destructive">Urgent</Badge>}
										</div>
										<h2 className={n.isRead ? "font-medium" : "font-semibold"}>{n.title}</h2>
										<p className="text-sm leading-relaxed text-muted-foreground">{n.description}</p>
									</div>
								</div>
								<div className="ml-auto flex flex-wrap items-center justify-end gap-1">
									{n.actionUrl && (/^\/(?!\/|\\)/.test(n.actionUrl) || n.actionUrl.startsWith("https://")) &&
										<Button size="sm" variant="outline" nativeButton={false} render={<Link href={n.actionUrl} />}>
											{n.actionLabel || "View"}<ArrowRight />
										</Button>}
									<Button size="icon-sm" variant="ghost" title={toggle} aria-label={toggle+" · "+n.title}
										disabled={busy} onClick={()=>perform(()=>changeNotification("read",n.id,!n.isRead))}>
										{n.isRead ? <Mail /> : <MailOpen />}
									</Button>
									<Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-destructive" title="Delete notification"
										aria-label={"Delete "+n.title} onClick={()=>setConfirm({title:"Delete notification?",description:n.title,run:()=>changeNotification("delete",n.id)})}>
										<Trash2 />
									</Button>
								</div>
							</li>;
						})}
					</ul>
				)}
				{stock && <ReportPager label="Stock alerts" info={stockInfo} onChange={setStockPage}/>}
				{reorder && <ReportPager label="Reorder list" info={queue.data?.pagination} onChange={setQueuePage}/>}
				{!stock && !reorder && pages != null && pages>1 && <footer className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-xs text-muted-foreground">
					<span>Page {inboxPage} of {pages} · {notifData?.pagination.totalCount} notifications</span>
					<div className="flex gap-2">
						<Button size="sm" variant="outline" disabled={inboxPage===1} onClick={()=>setPage(inboxPage-1)}>Previous</Button>
						<Button size="sm" variant="outline" disabled={inboxPage>=pages} onClick={()=>setPage(inboxPage+1)}>Next</Button>
					</div>
				</footer>}
			</Card>
			<AlertDialog open={!!confirm} onOpenChange={open=>{if(!open && !busy) setConfirm(null);}}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
						<AlertDialogDescription className="break-words">{confirm?.description}</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
						<AlertDialogAction variant="destructive" disabled={busy} onClick={()=>confirm && perform(confirm.run)}>Confirm</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</main>
	);
}

function ProductDetails({product}:{product:LiveStockAlert | ReorderQueueItem}) {
	return <div className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">
		<h3 className="font-semibold">{product.productName}</h3>
		<p className="mt-1 text-xs text-muted-foreground">{[product.sku,product.bikeModel,product.branchShortName].filter(Boolean).join(" · ")}</p>
	</div>;
}

function Metric({label,value}:{label:string;value:string}) {
	return <div className="min-w-16"><div className="text-muted-foreground">{label}</div><strong>{value}</strong></div>;
}
